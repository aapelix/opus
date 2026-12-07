//! Tavutus: cutting Finnish words into syllables.

use crate::{Index, norm};

pub(crate) fn vowel(c: char) -> bool {
    matches!(
        c,
        'a' | 'e'
            | 'i'
            | 'o'
            | 'u'
            | 'y'
            | 'ä'
            | 'ö'
            | 'å'
            | 'é'
            | 'è'
            | 'ê'
            | 'ü'
            | 'õ'
            | 'à'
            | 'á'
            | 'ô'
    )
}

/// Whether the vowels at `i` and `i + 1` belong to one syllable.
fn together(w: &[char], i: usize, first: bool) -> bool {
    let (a, b) = (w[i], w[i + 1]);
    let next = |k: usize| w.get(i + k).copied();
    if a == b {
        return true;
    }
    // hero-iini, not heroi-ini
    if next(2) == Some(b) {
        return false;
    }
    match (a, b) {
        ('a' | 'e' | 'o' | 'u' | 'y' | 'ä' | 'ö', 'i') => true,
        // loans: spray, cowboy
        ('a' | 'o', 'y') => true,
        ('i', 'e') | ('u', 'o') | ('y', 'ö') => first,
        ('a' | 'e' | 'i' | 'o', 'u') | ('e' | 'i' | 'ä' | 'ö', 'y') => {
            // past the first syllable only when nothing closes it: va-pau-den but va-pa-us
            let open = next(2).is_none_or(vowel) || next(3).is_some_and(vowel);
            first || open
        }
        _ => false,
    }
}

/// Syllables of a word that is not a compound: a syllable starts at the last consonant before
/// a vowel, and between vowels that do not make a diphthong.
fn simple(word: &str, out: &mut Vec<String>) {
    let orig: Vec<char> = word.chars().collect();
    let w: Vec<char> = orig
        .iter()
        .map(|c| c.to_lowercase().next().unwrap_or(*c))
        .collect();
    let mut cuts = vec![0];
    let mut i = w.iter().position(|&c| vowel(c)).unwrap_or(w.len());
    while i < w.len() {
        let first = cuts.len() == 1;
        i += if i + 1 < w.len() && vowel(w[i + 1]) && together(&w, i, first) {
            2
        } else {
            1
        };
        let Some(k) = w[i..].iter().position(|&c| vowel(c)) else {
            break;
        };
        // an apostrophe closes the syllable it follows
        let onset = k > 0 && w[i + k - 1].is_alphabetic();
        cuts.push(i + k - usize::from(onset));
        i += k;
    }
    cuts.push(w.len());
    out.extend(
        cuts.windows(2)
            .map(|c| orig[c[0]..c[1]].iter().collect::<String>()),
    );
}

/// How many syllables a word that is not a compound has.
pub(crate) fn count(word: &str) -> usize {
    let mut out = Vec::new();
    simple(word, &mut out);
    out.len()
}

impl Index {
    /// Byte offsets where a new part of a compound starts.
    fn seams(&self, word: &str, id: Option<u32>, depth: usize) -> Vec<usize> {
        let mut out = Vec::new();
        let Some(id) = id.filter(|_| depth < 4) else {
            return out;
        };
        let mut at = 0;
        if let Some(parts) = self.parts_of_entry(id) {
            for p in &parts {
                at += word[at..].len() - word[at..].trim_start_matches('-').len();
                if !norm(&word[at..]).starts_with(&p.surface) {
                    break;
                }
                let len: usize = word[at..]
                    .chars()
                    .take(p.surface.chars().count())
                    .map(char::len_utf8)
                    .sum();
                out.push(at);
                // the part may be a compound too: posti|auto|reitti
                let part = &word[at..at + len];
                let inner = self.by_lemma(&p.lemma).first().copied();
                let stem = norm(&p.lemma);
                for s in self.seams(&stem, inner, depth + 1) {
                    if part.is_char_boundary(s) && norm(part).get(..s) == stem.get(..s) {
                        out.push(at + s);
                    }
                }
                at += len;
            }
        } else if let Some(r) = self.rec(id).filter(|r| r.cut > 0) {
            // a modifier that is no word by itself (bio|rytmi): the longest head that is one
            let head = word
                .char_indices()
                .skip(1)
                .map(|(i, _)| i)
                .take_while(|&i| i < r.cut)
                .find(|&i| word[i..].chars().count() > 4 && !self.by_lemma(&word[i..]).is_empty());
            out.push(head.unwrap_or(r.cut));
        }
        out.retain(|&s| s > 0 && s < word.len() && word.is_char_boundary(s));
        out.sort_unstable();
        out.dedup();
        out
    }

    /// Syllables of a dictionary word, as written; `None` when it is not made of letters.
    pub fn syllables(&self, id: u32) -> Option<Vec<String>> {
        self.syllables_and_head(id).map(|(s, _)| s)
    }

    /// Syllables, and how many of them are in the last part of a compound.
    pub(crate) fn syllables_and_head(&self, id: u32) -> Option<(Vec<String>, usize)> {
        let r = self.rec(id)?;
        let word = r.lemma.replace(['\u{2010}', '\u{2011}'], "-");
        if word
            .chars()
            .any(|c| !(c.is_alphabetic() || "-'’ ".contains(c)))
            || r.pos & crate::parse::ABBR != 0
        {
            return None;
        }
        let same = word.len() == r.lemma.len();
        let mut cuts = if same {
            self.seams(&word, Some(id), 0)
        } else {
            vec![]
        };
        // hyphens and spaces stay at the end of the part before them
        cuts.extend(word.match_indices(['-', ' ']).map(|(i, _)| i + 1));
        cuts.extend([0, word.len()]);
        cuts.sort_unstable();
        cuts.dedup();
        let mut out = Vec::new();
        let mut head = 0;
        for c in cuts.windows(2) {
            let before = out.len();
            simple(&word[c[0]..c[1]], &mut out);
            head = out.len() - before;
        }
        Some((out, head))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cut(w: &str) -> String {
        let mut v = Vec::new();
        simple(w, &mut v);
        v.join("·")
    }

    #[test]
    fn syllables_of_simple_words() {
        for w in [
            "ta·vu·tus",
            "kie·li",
            "yö",
            "ve·si",
            "kant·taa",
            "myrs·ky",
            "ai·e",
            "hy·ee·na",
            "kau·an",
            "lii·an",
            "va·pa·us",
            "va·pau·den",
            "val·ti·o",
            "kie·li·en",
            "he·ro·ii·ni",
            "ra·kas·tau·tu·a",
            "stra·te·gi·a",
            "e·lekt·ro·ni",
            "raa'·an",
            "Suo·mi",
            "i·de·oi·da",
        ] {
            assert_eq!(cut(&w.replace('·', "")), w);
        }
    }

    #[test]
    fn compounds_break_at_the_seam() {
        let dir = std::env::temp_dir().join(format!("sana-index-syllables-{}", std::process::id()));
        crate::build(
            "auto\t\tsubstantiivi\t1\nlinja\t\tsubstantiivi\t9\nlinja-auto\t\tsubstantiivi\t\n\
             kello\t\tsubstantiivi\t1\naika\t\tsubstantiivi\t9*D\nkelloaika\t\tsubstantiivi\t\n",
            &dir,
        )
        .unwrap();
        let ix = Index::open(&dir).unwrap();
        let of = |w: &str| ix.syllables(ix.by_lemma(w)[0]).unwrap().join("·");
        assert_eq!(of("kelloaika"), "kel·lo·ai·ka");
        assert_eq!(of("linja-auto"), "lin·ja-·au·to");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
