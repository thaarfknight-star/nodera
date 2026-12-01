use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum DigitStyle {
    #[default]
    Latin,
    Persian,
}

const PERSIAN_DIGITS: [char; 10] = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/// Convert ASCII digits to Persian numerals (or vice versa) according to user setting.
pub fn format_digits(input: &str, style: DigitStyle) -> String {
    match style {
        DigitStyle::Latin => input
            .chars()
            .map(|c| match c {
                '۰'..='۹' => char::from(b'0' + (c as u32 - '۰' as u32) as u8),
                '٠'..='٩' => char::from(b'0' + (c as u32 - '٠' as u32) as u8),
                other => other,
            })
            .collect(),
        DigitStyle::Persian => input
            .chars()
            .map(|c| match c {
                '0'..='9' => PERSIAN_DIGITS[(c as u8 - b'0') as usize],
                other => other,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_between_persian_and_latin_digits() {
        assert_eq!(
            format_digits("Switch 24P - 42U", DigitStyle::Persian),
            "Switch ۲۴P - ۴۲U"
        );
        assert_eq!(format_digits("رک ۴۲U", DigitStyle::Latin), "رک 42U");
    }
}
