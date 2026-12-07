//! Takes compounds apart so that a word without a definition can be explained by its parts.

use crate::{
    Index, norm,
    parse::{ABBR, ADJ, NEG, SUBST, VERB},
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Part {
    /// the part as written inside the compound, e.g. "hevos"
    pub surface: String,
    /// the dictionary word it comes from, e.g. "hevonen"
    pub lemma: String,
}

/// Shortest parts accepted when the split is our own guess.
const GUESS: usize = 4;
/// Shortest parts accepted when the split was stored by `build`.
const STORED: (usize, usize) = (2, 3);
const MAX_PARTS: usize = 4;
/// Words that are nearly always a derivational ending when a guess finds them at the end.
const ENDINGS: [&str; 5] = ["ismi", "isti", "nisti", "otus", "into"];

impl Index {
    /// Parts of a word that is in the dictionary.
    pub fn parts_of_entry(&self, id: u32) -> Option<Vec<Part>> {
        let r = self.rec(id)?;
        if r.pos & ABBR != 0 {
            return None;
        }
        if r.cut > 0 {
            let front = norm(r.lemma.get(..r.cut)?);
            let head = norm(r.lemma.get(r.cut..)?);
            // the stored head is the longest *inflected* one, so "lääkepuru|kumi" is
            // better cut as "lääke|purukumi" when its front is not a word
            let w = norm(r.lemma);
            return self
                .join_parts(&front, &head, STORED, SUBST | ADJ | VERB, true, 2)
                .or_else(|| self.guess(&w, SUBST | ADJ, true, 2))
                .or_else(|| self.join_parts(&front, &head, STORED, SUBST | ADJ, true, MAX_PARTS));
        }
        // no stored split: only nouns, since a derivation like "latinainen" is easily
        // mistaken for a compound ("lati" + "nainen")
        if r.pos != SUBST {
            return None;
        }
        self.guess(&norm(r.lemma), SUBST, true, MAX_PARTS)
    }

    /// Parts of a word that is not in the dictionary; the last part may be inflected.
    pub fn parts_of_unknown(&self, word: &str) -> Option<Vec<Part>> {
        let w = norm(word);
        if !self.lookup(&w).is_empty() {
            return None;
        }
        self.guess(&w, SUBST | ADJ, false, MAX_PARTS)
    }

    /// Tries every split, longest head first.
    fn guess(&self, w: &str, pos: u16, base_form: bool, max: usize) -> Option<Vec<Part>> {
        if w.contains(char::is_whitespace) {
            return None;
        }
        let seams = w.char_indices().skip(1);
        let mut seams = seams.filter(|(i, _)| !ENDINGS.contains(&&w[*i..]));
        seams.find_map(|(i, _)| {
            self.join_parts(&w[..i], &w[i..], (GUESS, GUESS), pos, base_form, max)
        })
    }

    fn join_parts(
        &self,
        front: &str,
        head: &str,
        (min_front, min_head): (usize, usize),
        pos: u16,
        base_form: bool,
        max: usize,
    ) -> Option<Vec<Part>> {
        let front = front.trim_end_matches('-');
        if max < 2 || front.chars().count() < min_front || head.chars().count() < min_head {
            return None;
        }
        let ids = if base_form {
            self.by_lemma(head)
        } else {
            self.lookup(head)
        };
        let lemma = self.pick(
            ids.into_iter()
                .filter(|&id| self.rec(id).is_some_and(|r| r.pos == 0 || r.pos & pos != 0)),
        )?;
        let mut parts = match self.modifier(front) {
            Some(lemma) => vec![Part {
                surface: front.to_string(),
                lemma,
            }],
            None => self.modifier_parts(front, max - 1)?,
        };
        parts.push(Part {
            surface: head.to_string(),
            lemma,
        });
        Some(parts)
    }

    /// A modifier that is itself a compound missing from the dictionary.
    fn modifier_parts(&self, w: &str, max: usize) -> Option<Vec<Part>> {
        if max < 2 {
            return None;
        }
        w.char_indices().skip(1).find_map(|(i, _)| {
            let (a, b) = (w[..i].trim_end_matches('-'), &w[i..]);
            if a.chars().count() < GUESS || b.chars().count() < GUESS {
                return None;
            }
            let last = Part {
                surface: b.to_string(),
                lemma: self.modifier(b)?,
            };
            let mut parts = match self.modifier(a) {
                Some(lemma) => vec![Part {
                    surface: a.to_string(),
                    lemma,
                }],
                None => self.modifier_parts(a, max - 1)?,
            };
            parts.push(last);
            Some(parts)
        })
    }

    /// The word a non-final part comes from: a base form, a genitive, or the -s of a -nen word
    /// ("hevos" from hevonen, "kehittämis" from the infinitive of kehittää).
    fn modifier(&self, w: &str) -> Option<String> {
        if let Some(l) = self.pick(
            self.by_lemma(w)
                .into_iter()
                .filter(|&id| self.rec(id).is_some_and(|r| r.pos & (VERB | NEG) == 0)),
        ) {
            return Some(l);
        }
        if let Some(stem) = w.strip_suffix('s') {
            let nen = format!("{stem}nen");
            let infinitive = |&id: &u32| {
                self.paradigm(id)
                    .is_some_and(|(_, f)| f.iter().any(|(t, f)| *t == "inf4" && norm(f) == nen))
            };
            let verbs = self.lookup(&nen).into_iter().filter(infinitive);
            let ids = self.by_lemma(&nen).into_iter().chain(verbs);
            if let Some(l) = self.pick(ids) {
                return Some(l);
            }
        }
        self.pick(self.lookup(w).into_iter().filter(|&id| {
            self.paradigm(id).is_some_and(|(r, forms)| {
                r.pos & (VERB | NEG) == 0
                    && forms
                        .iter()
                        .any(|(tag, f)| matches!(*tag, "gen.sg" | "gen.pl") && norm(f) == w)
            })
        }))
    }

    /// First usable word; abbreviations and proper names make nonsense parts.
    fn pick(&self, mut ids: impl Iterator<Item = u32>) -> Option<String> {
        ids.find_map(|id| {
            let r = self.rec(id)?;
            let plain = r.pos & ABBR == 0 && !r.lemma.contains(char::is_uppercase);
            plain.then(|| r.lemma.to_string())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn show(p: Option<Vec<Part>>) -> String {
        p.unwrap_or_default()
            .iter()
            .map(|p| format!("{}={}", p.surface, p.lemma))
            .collect::<Vec<_>>()
            .join(" + ")
    }

    #[test]
    fn splits_compounds() {
        let dir = std::env::temp_dir().join(format!("sana-index-compound-{}", std::process::id()));
        crate::build(
            "auto\t\tsubstantiivi\t1\n\
             hevonen\t\tsubstantiivi\t38\n\
             hevostalli\t\tsubstantiivi\t\n\
             talli\t\tsubstantiivi\t5\n\
             talo\t\tsubstantiivi\t1\n\
             talonmies\t\tsubstantiivi\t\n\
             mies\t\tsubstantiivi\t42\n\
             xyzmies\t\tsubstantiivi\t\n",
            &dir,
        )
        .unwrap();
        let ix = Index::open(&dir).unwrap();
        let entry = |w: &str| show(ix.parts_of_entry(ix.by_lemma(w)[0]));
        assert_eq!(entry("hevostalli"), "hevos=hevonen + talli=talli");
        assert_eq!(entry("talonmies"), "talon=talo + mies=mies");
        assert_eq!(entry("xyzmies"), "");
        assert_eq!(entry("talo"), "");

        let unknown = |w: &str| show(ix.parts_of_unknown(w));
        assert_eq!(unknown("autotalli"), "auto=auto + talli=talli");
        assert_eq!(unknown("autotallissa"), "auto=auto + tallissa=talli");
        assert_eq!(
            unknown("Hevostallitalo"),
            "hevostalli=hevostalli + talo=talo"
        );
        assert_eq!(unknown("talo"), "");
        assert_eq!(unknown("ääääää"), "");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
