//! Rule-based CCTV Camera Selection Engine + User Preference Learning (Milestone 3).
//!
//! Combines semantic zone classification (`SpaceKind`), geometric dimensions (`area_m2`,
//! `max_span_m`), IEC 62676-4 DORI target, and saved user corrections (`UserCameraPreference`)
//! to pick the exact catalog camera model (`Dome 5MP/8MP`, `Bullet 5MP/8MP Fixed/Motorized`)
//! with a concise bilingual reason (`reason_fa` / `reason_en`).

use crate::model::{DoriLevel, LensType, RecommendedCameraKind, SpaceKind, UserCameraPreference};
use crate::visibility::CameraProfile;
use serde::{Deserialize, Serialize};

/// Deterministic output of the camera selection engine for a zone or doorway.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CameraDecision {
    pub kind: RecommendedCameraKind,
    pub resolution_mp: u8,
    pub lens_type: LensType,
    pub stencil_id: String,
    pub fov_deg: f64,
    pub range_m: f64,
    pub resolution_px: u32,
    pub poe_watts: f64,
    pub bitrate_mbps: f64,
    pub reason_en: String,
    pub reason_fa: String,
    pub from_user_preference: bool,
}

impl CameraDecision {
    /// Convert this decision into an optical `CameraProfile` for ray-casting coverage & DORI math.
    pub fn to_profile(&self, mount_height_m: f64) -> CameraProfile {
        CameraProfile {
            kind: self.kind,
            fov_deg: self.fov_deg,
            range_m: self.range_m,
            mount_height_m: mount_height_m.clamp(2.2, 12.0),
            resolution_px: self.resolution_px,
            poe_watts: self.poe_watts,
            bitrate_mbps: self.bitrate_mbps,
        }
    }
}

/// Real optical & electrical specifications for each catalog camera stencil ID.
/// `(kind, resolution_mp, lens_type, fov_deg, range_m, resolution_px, poe_watts, bitrate_mbps)`
pub type StencilOpticalSpec = (RecommendedCameraKind, u8, LensType, f64, f64, u32, f64, f64);

pub fn specs_for_stencil(stencil_id: &str) -> Option<StencilOpticalSpec> {
    // Returns (kind, mp, lens, fov_deg, range_m, resolution_px, poe_watts, bitrate_mbps)
    Some(match stencil_id {
        "cam_dome_5mp" => (
            RecommendedCameraKind::Dome,
            5,
            LensType::Fixed,
            103.0,
            20.0,
            2592,
            7.0,
            4.0,
        ),
        "cam_dome_8mp" => (
            RecommendedCameraKind::Dome,
            8,
            LensType::Fixed,
            108.0,
            25.0,
            3840,
            9.0,
            6.0,
        ),
        "cam_bullet_5mp_fixed" => (
            RecommendedCameraKind::Bullet,
            5,
            LensType::Fixed,
            84.0,
            30.0,
            2592,
            8.0,
            4.0,
        ),
        "cam_bullet_5mp_motorized" => (
            RecommendedCameraKind::Bullet,
            5,
            LensType::Motorized,
            72.0,
            50.0,
            2592,
            12.0,
            4.5,
        ),
        "cam_bullet_8mp_fixed" => (
            RecommendedCameraKind::Bullet,
            8,
            LensType::Fixed,
            88.0,
            35.0,
            3840,
            10.0,
            6.0,
        ),
        "cam_bullet_8mp_motorized" => (
            RecommendedCameraKind::Bullet,
            8,
            LensType::Motorized,
            74.0,
            60.0,
            3840,
            14.0,
            6.5,
        ),
        "cam_fisheye" => (
            RecommendedCameraKind::Fisheye360,
            8,
            LensType::Fixed,
            360.0,
            12.0,
            3840,
            12.0,
            6.0,
        ),
        "cam_turret" => (
            RecommendedCameraKind::Turret,
            5,
            LensType::Fixed,
            98.0,
            25.0,
            2592,
            8.0,
            4.0,
        ),
        "cam_lpr" => (
            RecommendedCameraKind::Lpr,
            8,
            LensType::Motorized,
            42.0,
            45.0,
            3840,
            18.0,
            6.5,
        ),
        "cam_ptz" => (
            RecommendedCameraKind::Ptz,
            8,
            LensType::Motorized,
            58.0,
            120.0,
            3840,
            25.0,
            6.5,
        ),
        _ => return None,
    })
}

fn build_decision(
    stencil_id: &str,
    reason_en: String,
    reason_fa: String,
    from_user_preference: bool,
) -> CameraDecision {
    let (kind, mp, lens, fov, range, res_px, poe, bitrate) = specs_for_stencil(stencil_id)
        .unwrap_or((
            RecommendedCameraKind::Dome,
            5,
            LensType::Fixed,
            103.0,
            20.0,
            2592,
            7.0,
            4.0,
        ));
    CameraDecision {
        kind,
        resolution_mp: mp,
        lens_type: lens,
        stencil_id: stencil_id.to_string(),
        fov_deg: fov,
        range_m: range,
        resolution_px: res_px,
        poe_watts: poe,
        bitrate_mbps: bitrate,
        reason_en,
        reason_fa,
        from_user_preference,
    }
}

/// Deterministic camera selection engine:
/// 1. Applies learned user preference for `space_kind` if present.
/// 2. Otherwise applies architectural & optical rules:
///    - Dome: interior rooms, corridors, low ceilings, discreet indoor spaces
///    - Bullet Fixed: standard entrances, short/medium outdoor & open spaces
///    - Bullet Motorized: long sightlines (>= 16m), large yards, parking lots, long walls
///    - 8MP vs 5MP: based on DORI detail (face/plate/Identification/Recognition) or long distance
pub fn decide_camera_for_zone(
    space_kind: SpaceKind,
    area_m2: f64,
    max_span_m: f64,
    target_dori: DoriLevel,
    user_prefs: &[UserCameraPreference],
) -> CameraDecision {
    // 1. Check learned user preferences first.
    if let Some(pref) = user_prefs.iter().find(|p| p.space_kind == space_kind) {
        if specs_for_stencil(&pref.preferred_stencil_id).is_some() {
            return build_decision(
                &pref.preferred_stencil_id,
                format!(
                    "Selected {} from your saved preference for {:?} zones",
                    pref.preferred_stencil_id, space_kind
                ),
                format!(
                    "انتخاب بر اساس ترجیح ذخیره‌شده شما برای این نوع فضا ({} بار اصلاح ثبت‌شده)",
                    pref.correction_count.max(1)
                ),
                true,
            );
        }
    }

    let needs_high_detail = matches!(
        target_dori,
        DoriLevel::Identification | DoriLevel::Recognition
    );
    let is_long_throw = max_span_m >= 16.0 || area_m2 >= 140.0;

    match space_kind {
        SpaceKind::Room => {
            if needs_high_detail || max_span_m >= 12.0 {
                build_decision(
                    "cam_dome_8mp",
                    "8MP Dome: indoor room with higher detail or longer viewing span".into(),
                    "دام ۸ مگاپیکسل: فضای داخلی با نیاز به جزئیات بالاتر یا طول دید بیشتر".into(),
                    false,
                )
            } else {
                build_decision(
                    "cam_dome_5mp",
                    "5MP Dome: compact indoor room, discreet ceiling mount with wide 103° FOV"
                        .into(),
                    "دام ۵ مگاپیکسل: اتاق داخلی با ظاهر مخفی‌تر، سقف استاندارد و زاویه دید عریض"
                        .into(),
                    false,
                )
            }
        }
        SpaceKind::Corridor => {
            if max_span_m >= 14.0 || needs_high_detail {
                build_decision(
                    "cam_dome_8mp",
                    "8MP Dome: long interior corridor needing clear face detail along depth".into(),
                    "دام ۸ مگاپیکسل: راهروی داخلی کشیده با نیاز به جزئیات واضح در طول مسیر".into(),
                    false,
                )
            } else {
                build_decision(
                    "cam_dome_5mp",
                    "5MP Dome: interior corridor with low ceiling and discreet dome housing".into(),
                    "دام ۵ مگاپیکسل: راهروی داخلی با سقف کوتاه و ظاهر مخفی‌تر".into(),
                    false,
                )
            }
        }
        SpaceKind::ServerRoom => build_decision(
            "cam_dome_8mp",
            "8MP Dome: monitoring/server room requiring high-detail recognition".into(),
            "دام ۸ مگاپیکسل: اتاق سرور/مانیتورینگ با نیاز به تشخیص دقیق چهره و تجهیزات".into(),
            false,
        ),
        SpaceKind::Entrance => {
            if is_long_throw {
                build_decision(
                    "cam_bullet_8mp_motorized",
                    "8MP Motorized Bullet: wide/deep entrance needing tuned zoom for face/plate ID"
                        .into(),
                    "بولت ۸ مگاپیکسل موتورایز: ورودی عریض با فاصله بالا و نیاز به زوم دقیق چهره/پلاک"
                        .into(),
                    false,
                )
            } else {
                build_decision(
                    "cam_bullet_8mp_fixed",
                    "8MP Fixed Bullet: entrance choke point requiring sharp face/entry detail"
                        .into(),
                    "بولت ۸ مگاپیکسل لنز ثابت: ورودی اصلی با نیاز به وضوح بالا برای تشخیص چهره"
                        .into(),
                    false,
                )
            }
        }
        SpaceKind::Parking => {
            if is_long_throw || max_span_m >= 14.0 {
                build_decision(
                    "cam_bullet_8mp_motorized",
                    "8MP Motorized Bullet: parking bay/ramp needing long-range zoom and plate clarity"
                        .into(),
                    "بولت ۸ مگاپیکسل موتورایز: پارکینگ با دید طولانی و نیاز به زوم دقیق برای پلاک و خودرو"
                        .into(),
                    false,
                )
            } else {
                build_decision(
                    "cam_bullet_5mp_fixed",
                    "5MP Fixed Bullet: compact parking area with medium sightline".into(),
                    "بولت ۵ مگاپیکسل لنز ثابت: پارکینگ با فاصله دید متوسط و پوشش مستقیم".into(),
                    false,
                )
            }
        }
        SpaceKind::Exterior => {
            if is_long_throw {
                if needs_high_detail || max_span_m >= 24.0 {
                    build_decision(
                        "cam_bullet_8mp_motorized",
                        "8MP Motorized Bullet: large exterior yard/long wall needing long-range optical zoom"
                            .into(),
                        "بولت ۸ مگاپیکسل موتورایز: محوطه بزرگ یا دیوار طولانی با نیاز به زوم و جزئیات بالا"
                            .into(),
                        false,
                    )
                } else {
                    build_decision(
                        "cam_bullet_5mp_motorized",
                        "5MP Motorized Bullet: wide exterior yard needing adjustable zoom framing"
                            .into(),
                        "بولت ۵ مگاپیکسل موتورایز: محوطه باز با فاصله زیاد و نیاز به تنظیم دقیق زاویه زوم"
                            .into(),
                        false,
                    )
                }
            } else {
                build_decision(
                    "cam_bullet_5mp_fixed",
                    "5MP Fixed Bullet: standard outdoor yard perimeter with weatherproof IP67 body"
                        .into(),
                    "بولت ۵ مگاپیکسل لنز ثابت: محوطه بیرونی با فاصله استاندارد و بدنه مقاوم IP67"
                        .into(),
                    false,
                )
            }
        }
        SpaceKind::Hall => {
            if max_span_m >= 20.0 {
                build_decision(
                    "cam_bullet_8mp_motorized",
                    "8MP Motorized Bullet: large open hall with long sightline requiring optical zoom"
                        .into(),
                    "بولت ۸ مگاپیکسل موتورایز: سالن بزرگ با عمق دید بالا و نیاز به تنظیم دقیق زوم"
                        .into(),
                    false,
                )
            } else if area_m2 >= 140.0 {
                build_decision(
                    "cam_bullet_5mp_fixed",
                    "5MP Fixed Bullet: open hall with medium-long straight sightlines".into(),
                    "بولت ۵ مگاپیکسل لنز ثابت: سالن باز با دید مستقیم متوسط".into(),
                    false,
                )
            } else {
                build_decision(
                    "cam_dome_5mp",
                    "5MP Dome: indoor hall with wide 103° coverage and clean ceiling aesthetic"
                        .into(),
                    "دام ۵ مگاپیکسل: سالن داخلی با پوشش عریض و ظاهر یکپارچه سقفی".into(),
                    false,
                )
            }
        }
    }
}
