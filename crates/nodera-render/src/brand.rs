//! Official Nodera brand palette and corrected isometric ribbon-N vector paths.
//!
//! Geometry note (verified against `Brand_Sheet/NODERA-Brand-Sheet.png`):
//! The provided `SVG/NODERA-symbol.svg` only drew 3 diagonal+right-up strokes and
//! omitted the 3 descending left legs that complete the symmetric isometric "N".
//! `nodera_symbol_strokes()` restores the complete 4-rib isometric N silhouette
//! directly as lightweight vector polylines (zero raster PNG embedded).

pub struct BrandPalette;

impl BrandPalette {
    pub const ELECTRIC_CYAN: [u8; 4] = [0, 229, 229, 255]; // #00E5E5
    pub const SIGNAL_BLUE: [u8; 4] = [22, 139, 255, 255]; // #168BFF
    pub const DIGITAL_VIOLET: [u8; 4] = [139, 92, 246, 255]; // #8B5CF6
    pub const NEON_MAGENTA: [u8; 4] = [217, 70, 239, 255]; // #D946EF
    pub const NEAR_BLACK: [u8; 4] = [5, 6, 9, 255]; // #050609
    pub const SOFT_WHITE: [u8; 4] = [244, 247, 251, 255]; // #F4F7FB
}

/// Sample the official Nodera brand gradient:
/// `#D946EF (0%) -> #8B5CF6 (48%) -> #00E5E5 (100%)`.
pub fn brand_gradient_at(t: f32) -> [u8; 4] {
    let t = t.clamp(0.0, 1.0);
    let lerp = |a: [u8; 4], b: [u8; 4], u: f32| -> [u8; 4] {
        [
            (a[0] as f32 + (b[0] as f32 - a[0] as f32) * u).round() as u8,
            (a[1] as f32 + (b[1] as f32 - a[1] as f32) * u).round() as u8,
            (a[2] as f32 + (b[2] as f32 - a[2] as f32) * u).round() as u8,
            255,
        ]
    };
    if t <= 0.48 {
        lerp(
            BrandPalette::NEON_MAGENTA,
            BrandPalette::DIGITAL_VIOLET,
            t / 0.48,
        )
    } else {
        lerp(
            BrandPalette::DIGITAL_VIOLET,
            BrandPalette::ELECTRIC_CYAN,
            (t - 0.48) / 0.52,
        )
    }
}

/// Normalized `[0..1, 0..1]` polyline strokes for the complete NODERA isometric N
/// matching `NODERA-Brand-Sheet.png` (minimum display size: 24 px).
pub fn nodera_symbol_strokes() -> &'static [&'static [(f32, f32)]] {
    &[
        // Outer top rib: top-left -> upper-right -> right-up tip
        &[(0.16, 0.22), (0.64, 0.40), (0.64, 0.16)],
        // Second rib: left-down outer leg -> top-left -> mid-right -> right-up tip
        &[(0.16, 0.88), (0.16, 0.34), (0.74, 0.56), (0.74, 0.12)],
        // Third rib: inner left leg -> mid-left -> lower-right -> outer right tip
        &[(0.27, 0.82), (0.27, 0.47), (0.84, 0.69), (0.84, 0.08)],
        // Bottom accent rib: inner-most left foot -> bottom-right foot
        &[(0.38, 0.76), (0.38, 0.60), (0.84, 0.79)],
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gradient_hits_official_stops() {
        assert_eq!(brand_gradient_at(0.0), BrandPalette::NEON_MAGENTA);
        assert_eq!(brand_gradient_at(0.48), BrandPalette::DIGITAL_VIOLET);
        assert_eq!(brand_gradient_at(1.0), BrandPalette::ELECTRIC_CYAN);
    }
}
