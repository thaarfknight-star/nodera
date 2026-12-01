//! `nodera-render` — Data-driven theme tokens (Simple/Gradient × Dark/Light),
//! corrected Nodera isometric ribbon-N vector brand geometry, and Persian/Arabic
//! RTL BiDi + contextual shaping utilities.

pub mod brand;
pub mod rtl;
pub mod theme;

pub use brand::{brand_gradient_at, nodera_symbol_strokes, BrandPalette};
pub use rtl::{contains_rtl, shape_persian_for_display};
pub use theme::{ThemeConfig, ThemeMode, ThemeStyle, ThemeTokens};
