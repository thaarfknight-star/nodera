//! Data-driven theme tokens for Nodera:
//! - Style 1: Simple / Flat (default: Dark + Signal Blue #168BFF, zero gradient cost)
//! - Style 2: Gradient (official brand gradient on key accents + optional soft glow)
//!
//! Both styles support Dark (#050609 / #F4F7FB) and Light (#F4F7FB / #050609) modes.

use serde::{Deserialize, Serialize};

use crate::brand::BrandPalette;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum ThemeStyle {
    #[default]
    Simple,
    Gradient,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThemeConfig {
    pub style: ThemeStyle,
    pub mode: ThemeMode,
    /// Accent color RGBA (defaults to Signal Blue #168BFF).
    pub accent_rgba: [u8; 4],
    /// Optional subtle glow on active elements in Gradient style.
    pub enable_glow: bool,
}

impl Default for ThemeConfig {
    fn default() -> Self {
        Self {
            style: ThemeStyle::Simple,
            mode: ThemeMode::Dark,
            accent_rgba: BrandPalette::SIGNAL_BLUE,
            enable_glow: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ThemeTokens {
    pub bg_app: [u8; 4],
    pub bg_canvas: [u8; 4],
    pub bg_panel: [u8; 4],
    pub bg_elevated: [u8; 4],
    pub border_subtle: [u8; 4],
    pub text_primary: [u8; 4],
    pub text_muted: [u8; 4],
    pub grid_minor: [u8; 4],
    pub grid_major: [u8; 4],
    pub accent: [u8; 4],
    pub selection: [u8; 4],
    pub use_gradient_accents: bool,
    pub enable_glow: bool,
    pub corner_radius: f32,
}

impl ThemeConfig {
    pub fn resolve(&self) -> ThemeTokens {
        let use_gradient = self.style == ThemeStyle::Gradient;
        match self.mode {
            ThemeMode::Dark => ThemeTokens {
                bg_app: BrandPalette::NEAR_BLACK,
                bg_canvas: [8, 10, 16, 255],
                bg_panel: [14, 17, 26, 255],
                bg_elevated: [22, 26, 39, 255],
                border_subtle: [42, 48, 68, 255],
                text_primary: BrandPalette::SOFT_WHITE,
                text_muted: [152, 162, 184, 255],
                grid_minor: [255, 255, 255, 12],
                grid_major: [255, 255, 255, 28],
                accent: self.accent_rgba,
                selection: if use_gradient {
                    BrandPalette::ELECTRIC_CYAN
                } else {
                    self.accent_rgba
                },
                use_gradient_accents: use_gradient,
                enable_glow: use_gradient && self.enable_glow,
                corner_radius: 8.0,
            },
            ThemeMode::Light => ThemeTokens {
                bg_app: BrandPalette::SOFT_WHITE,
                bg_canvas: [248, 250, 253, 255],
                bg_panel: [255, 255, 255, 255],
                bg_elevated: [238, 242, 249, 255],
                border_subtle: [212, 220, 234, 255],
                text_primary: BrandPalette::NEAR_BLACK,
                text_muted: [92, 102, 122, 255],
                grid_minor: [5, 6, 9, 14],
                grid_major: [5, 6, 9, 32],
                accent: self.accent_rgba,
                selection: self.accent_rgba,
                use_gradient_accents: use_gradient,
                enable_glow: false,
                corner_radius: 8.0,
            },
        }
    }
}
