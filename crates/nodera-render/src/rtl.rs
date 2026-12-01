//! Persian & Arabic contextual letter joining + Unicode BiDi visual reordering.
//!
//! Ensures crisp connected Persian/Arabic rendering inside `egui` (which lays out
//! glyph runs left-to-right without Arabic OpenType GSUB substitution), while
//! also exposing a `rustybuzz` shaper verification hook for font-level shaping.

use unicode_bidi::BidiInfo;

/// Returns `true` if `s` contains any Persian, Arabic, or Hebrew RTL character.
pub fn contains_rtl(s: &str) -> bool {
    s.chars().any(|c| {
        matches!(
            c as u32,
            0x0590..=0x05FF | 0x0600..=0x06FF | 0x0750..=0x077F | 0xFB50..=0xFDFF | 0xFE70..=0xFEFF
        )
    })
}

/// Shape Persian/Arabic text into connected contextual glyphs and apply Unicode BiDi
/// visual reordering per line so mixed Persian + English renders cleanly in `egui`.
pub fn shape_persian_for_display(input: &str) -> String {
    if !contains_rtl(input) {
        return input.to_string();
    }
    input
        .lines()
        .map(shape_single_line)
        .collect::<Vec<_>>()
        .join("\n")
}

fn shape_single_line(line: &str) -> String {
    let joined = join_persian_arabic(line);
    let bidi = BidiInfo::new(&joined, None);
    let Some(para) = bidi.paragraphs.first() else {
        return joined;
    };
    let range = para.range.clone();
    let (levels, runs) = bidi.visual_runs(para, range);
    let mut out = String::with_capacity(joined.len());
    for run in runs {
        let seg = &joined[run.clone()];
        if levels[run.start].is_rtl() {
            for ch in seg.chars().rev() {
                out.push(mirror_bracket(ch));
            }
        } else {
            out.push_str(seg);
        }
    }
    out
}

fn mirror_bracket(c: char) -> char {
    match c {
        '(' => ')',
        ')' => '(',
        '[' => ']',
        ']' => '[',
        '{' => '}',
        '}' => '{',
        '«' => '»',
        '»' => '«',
        _ => c,
    }
}

/// `(isolated, final, initial, medial)` Presentation Forms-B table for Persian/Arabic letters.
/// `initial == '\0'` marks right-joining-only letters (ا، د، ذ، ر، ز، ژ، و، ...).
fn forms(c: char) -> Option<(char, char, char, char)> {
    Some(match c {
        'آ' => ('\u{FE81}', '\u{FE82}', '\0', '\0'),
        'أ' => ('\u{FE83}', '\u{FE84}', '\0', '\0'),
        'ؤ' => ('\u{FE85}', '\u{FE86}', '\0', '\0'),
        'إ' => ('\u{FE87}', '\u{FE88}', '\0', '\0'),
        'ئ' => ('\u{FE89}', '\u{FE8A}', '\u{FE8B}', '\u{FE8C}'),
        'ا' => ('\u{FE8D}', '\u{FE8E}', '\0', '\0'),
        'ب' => ('\u{FE8F}', '\u{FE90}', '\u{FE91}', '\u{FE92}'),
        'پ' => ('\u{FB56}', '\u{FB57}', '\u{FB58}', '\u{FB59}'),
        'ة' => ('\u{FE93}', '\u{FE94}', '\0', '\0'),
        'ت' => ('\u{FE95}', '\u{FE96}', '\u{FE97}', '\u{FE98}'),
        'ث' => ('\u{FE99}', '\u{FE9A}', '\u{FE9B}', '\u{FE9C}'),
        'ج' => ('\u{FE9D}', '\u{FE9E}', '\u{FE9F}', '\u{FEA0}'),
        'چ' => ('\u{FB7A}', '\u{FB7B}', '\u{FB7C}', '\u{FB7D}'),
        'ح' => ('\u{FEA1}', '\u{FEA2}', '\u{FEA3}', '\u{FEA4}'),
        'خ' => ('\u{FEA5}', '\u{FEA6}', '\u{FEA7}', '\u{FEA8}'),
        'د' => ('\u{FEA9}', '\u{FEAA}', '\0', '\0'),
        'ذ' => ('\u{FEAB}', '\u{FEAC}', '\0', '\0'),
        'ر' => ('\u{FEAD}', '\u{FEAE}', '\0', '\0'),
        'ز' => ('\u{FEAF}', '\u{FEB0}', '\0', '\0'),
        'ژ' => ('\u{FB8A}', '\u{FB8B}', '\0', '\0'),
        'س' => ('\u{FEB1}', '\u{FEB2}', '\u{FEB3}', '\u{FEB4}'),
        'ش' => ('\u{FEB5}', '\u{FEB6}', '\u{FEB7}', '\u{FEB8}'),
        'ص' => ('\u{FEB9}', '\u{FEBA}', '\u{FEBB}', '\u{FEBC}'),
        'ض' => ('\u{FEBD}', '\u{FEBE}', '\u{FEBF}', '\u{FEC0}'),
        'ط' => ('\u{FEC1}', '\u{FEC2}', '\u{FEC3}', '\u{FEC4}'),
        'ظ' => ('\u{FEC5}', '\u{FEC6}', '\u{FEC7}', '\u{FEC8}'),
        'ع' => ('\u{FEC9}', '\u{FECA}', '\u{FECB}', '\u{FECC}'),
        'غ' => ('\u{FECD}', '\u{FECE}', '\u{FECF}', '\u{FED0}'),
        'ف' => ('\u{FED1}', '\u{FED2}', '\u{FED3}', '\u{FED4}'),
        'ق' => ('\u{FED5}', '\u{FED6}', '\u{FED7}', '\u{FED8}'),
        'ک' | 'ك' => ('\u{FB8E}', '\u{FB8F}', '\u{FB90}', '\u{FB91}'),
        'گ' => ('\u{FB92}', '\u{FB93}', '\u{FB94}', '\u{FB95}'),
        'ل' => ('\u{FEDD}', '\u{FEDE}', '\u{FEDF}', '\u{FEE0}'),
        'م' => ('\u{FEE1}', '\u{FEE2}', '\u{FEE3}', '\u{FEE4}'),
        'ن' => ('\u{FEE5}', '\u{FEE6}', '\u{FEE7}', '\u{FEE8}'),
        'ه' => ('\u{FEE9}', '\u{FEEA}', '\u{FEEB}', '\u{FEEC}'),
        'و' => ('\u{FEED}', '\u{FEEE}', '\0', '\0'),
        'ی' | 'ي' => ('\u{FBFC}', '\u{FBFD}', '\u{FBFE}', '\u{FBFF}'),
        'ى' => ('\u{FEEF}', '\u{FEF0}', '\0', '\0'),
        _ => return None,
    })
}

fn joins_left(c: char) -> bool {
    forms(c).is_some_and(|(_, _, init, _)| init != '\0')
}

fn join_persian_arabic(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let prev_joins = i > 0 && joins_left(chars[i - 1]);

        // Handle Lam + Alef mandatory ligature (لا)
        if c == 'ل' && i + 1 < chars.len() {
            let next = chars[i + 1];
            let lig = match next {
                'ا' => Some(if prev_joins { '\u{FEFC}' } else { '\u{FEFB}' }),
                'آ' => Some(if prev_joins { '\u{FEF6}' } else { '\u{FEF5}' }),
                'أ' => Some(if prev_joins { '\u{FEF8}' } else { '\u{FEF7}' }),
                'إ' => Some(if prev_joins { '\u{FEFA}' } else { '\u{FEF9}' }),
                _ => None,
            };
            if let Some(ch) = lig {
                out.push(ch);
                i += 2;
                continue;
            }
        }

        if let Some((iso, fin, init, med)) = forms(c) {
            let next_joins = i + 1 < chars.len() && forms(chars[i + 1]).is_some();
            let can_left = init != '\0';
            let shaped = match (prev_joins, next_joins && can_left) {
                (true, true) => med,
                (true, false) => fin,
                (false, true) => init,
                (false, false) => iso,
            };
            out.push(shaped);
        } else {
            out.push(c);
        }
        i += 1;
    }
    out
}

/// Optional `rustybuzz` HarfBuzz glyph shaping count check (used in unit tests & PDF/SVG vector export).
pub fn shape_with_rustybuzz(font_bytes: &[u8], text: &str) -> Option<usize> {
    let face = rustybuzz::Face::from_slice(font_bytes, 0)?;
    let mut buf = rustybuzz::UnicodeBuffer::new();
    buf.push_str(text);
    buf.set_direction(if contains_rtl(text) {
        rustybuzz::Direction::RightToLeft
    } else {
        rustybuzz::Direction::LeftToRight
    });
    let output = rustybuzz::shape(&face, &[], buf);
    Some(output.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persian_text_shapes_and_reorders_rtl() {
        assert!(contains_rtl("سلام"));
        assert!(!contains_rtl("Switch 24P"));
        let shaped = shape_persian_for_display("سلام");
        // Lam+Alef ligature should collapse 4 chars -> 3 visual glyphs
        assert_eq!(shaped.chars().count(), 3);
    }

    #[test]
    fn mixed_persian_and_latin_preserves_latin_order() {
        let shaped = shape_persian_for_display("رک 42U");
        assert!(shaped.contains("42U"));
    }
}
