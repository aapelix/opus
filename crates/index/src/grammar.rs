//! Which part of speech is a word that could be several? "Kuusi veljestä" is the number, "kuusi humisi"
//! the tree.
//!
//! What surrounds a part of speech is learned from the words that can only be one: the number kuusi keeps
//! the company that viisi and seitsemän do, the tree that of mänty and koivu.

use crate::{
    Index, norm,
    parse::*,
    rewrite::{analyse, is_empty_word},
};
use std::collections::HashMap;

/// Classes told apart, as a set of bits.
pub const NOUN: u8 = 1;
pub const ADJECTIVE: u8 = 2;
pub const ACTION: u8 = 4;
pub const NUMBER: u8 = 8;
pub const PARTICLE: u8 = 16;
const ALL: [u8; 5] = [NOUN, ADJECTIVE, ACTION, NUMBER, PARTICLE];

/// Least lead of the best class over the next, as a logarithm.
const LEAD: f32 = 3.0;
/// A class seen fewer times in a form is not known well enough.
const SEEN: u32 = 150;

/// Classes of a Kotus part of speech.
pub fn classes(pos: u16) -> u8 {
    let mut c = 0;
    for (mask, class) in [
        (SUBST | ABBR, NOUN),
        (ADJ, ADJECTIVE),
        (VERB | NEG, ACTION),
        (NUM, NUMBER),
        (ADV | INTERJ | PRON | CONJ | PREP | POSTP, PARTICLE),
    ] {
        if pos & mask != 0 {
            c |= class;
        }
    }
    c
}

/// What a word looks like from beside it.
type Shape = u32;
const START: Shape = 0;
const END: Shape = 1;
const COMMA: Shape = 2;
const UNKNOWN: Shape = 3;
const NAME: Shape = 4;
const DIGITS: Shape = 5;

#[derive(Clone)]
struct Word {
    shape: Shape,
    /// (entry, class of the entry, the forms it can be of the entry)
    readings: Vec<(u32, u8, u32)>,
}

#[derive(Default)]
pub struct Grammar {
    names: HashMap<String, u32>,
    words: HashMap<String, Word>,
    /// (class, form, place, shape) -> times seen
    seen: HashMap<(u8, u32, u8, Shape), u32>,
    total: HashMap<(u8, u32), u32>,
}

/// A word, or a mark that separates clauses.
fn pieces(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut start = None;
    for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
        match (start, c.is_alphanumeric() || c == '-') {
            (None, true) => start = Some(i),
            (Some(a), false) => {
                out.push(text[a..i].trim_matches('-'));
                start = None;
            }
            _ => {}
        }
        if ",;:()–—.!?\"”".contains(c) {
            out.push(&text[i..i + c.len_utf8()]);
        }
    }
    out.retain(|w| !w.is_empty());
    out
}

impl Grammar {
    fn name(&mut self, s: &str) -> u32 {
        let n = self.names.len() as u32 + 10;
        *self.names.entry(s.to_string()).or_insert(n)
    }

    fn word(&mut self, idx: &Index, w: &str) -> &Word {
        let key = norm(w);
        if !self.words.contains_key(&key) {
            let found = analyse(idx, &key);
            let mut readings = Vec::new();
            let mut parts = Vec::new();
            let mut empty = false;
            for a in &found {
                let r = idx.rec(a.id).unwrap();
                let mut tags: Vec<String> =
                    a.tags.iter().map(|t| format!("{}{}", t.0, t.1)).collect();
                tags.sort();
                tags.dedup();
                let mut form = tags.join("/");
                if a.endings.possessive.is_some() {
                    form.push_str("+own");
                }
                let class = classes(r.pos);
                empty |= is_empty_word(idx, a.id);
                parts.push(format!("{class} {form}"));
                let ordinal = class == NUMBER
                    && (r.lemma.ends_with('s') && !r.lemma.ends_with("yks") && r.lemma != "kaks"
                        || r.lemma.ends_with("nen")
                        || r.lemma.ends_with("ka"));
                let class = if ordinal { 0 } else { class };
                readings.push((a.id, class, self.name(&form)));
            }
            parts.sort();
            parts.dedup();
            let shape = if empty {
                self.name(&key)
            } else if !parts.is_empty() && parts.len() <= 3 {
                self.name(&parts.join("|"))
            } else {
                UNKNOWN
            };
            self.words.insert(key.clone(), Word { shape, readings });
        }
        &self.words[&key]
    }

    fn shape(&mut self, idx: &Index, p: &[&str], at: isize) -> Shape {
        if at < 0 {
            return START;
        }
        let Some(w) = p.get(at as usize) else {
            return END;
        };
        let c = w.chars().next().unwrap();
        if !c.is_alphanumeric() {
            return if ".!?".contains(c) { END } else { COMMA };
        }
        if c.is_numeric() {
            return DIGITS;
        }
        let shape = self.word(idx, w).shape;
        if c.is_uppercase() && at > 0 {
            NAME
        } else {
            shape
        }
    }

    fn around(&mut self, idx: &Index, p: &[&str], at: usize) -> [Shape; 4] {
        let at = at as isize;
        [at - 2, at - 1, at + 1, at + 2].map(|i| self.shape(idx, p, i))
    }

    /// Learns from a sentence.
    pub fn read(&mut self, idx: &Index, text: &str) {
        let p = pieces(text);
        for at in 0..p.len() {
            if !p[at].starts_with(char::is_alphabetic)
                || at > 0 && p[at].starts_with(char::is_uppercase)
            {
                continue;
            }
            let r = &self.word(idx, p[at]).readings;
            let Some(&(_, class, form)) = r.first() else {
                continue;
            };
            if !class.is_power_of_two() || r.iter().any(|x| (x.1, x.2) != (class, form)) {
                continue;
            }
            for (place, shape) in self.around(idx, &p, at).into_iter().enumerate() {
                *self
                    .seen
                    .entry((class, form, place as u8, shape))
                    .or_default() += 1;
            }
            *self.total.entry((class, form)).or_default() += 1;
        }
    }

    /// The class the word has in this sentence, if it is clear. `entries` are the entries the word can
    /// belong to, with the classes each can have.
    pub fn class(
        &mut self,
        idx: &Index,
        text: &str,
        surface: &str,
        entries: &[(u32, u8)],
    ) -> Option<u8> {
        let p = pieces(text);
        let at = p.iter().position(|w| norm(w) == surface)?;
        let around = self.around(idx, &p, at);
        let readings = self.word(idx, surface).readings.clone();
        let mut scores: Vec<(f32, u8)> = Vec::new();
        for class in ALL {
            let mut best: Option<f32> = None;
            for &(id, has) in entries {
                let Some(&(_, _, form)) = readings.iter().find(|r| r.0 == id) else {
                    continue;
                };
                if has & class == 0 {
                    continue;
                }
                let total = *self.total.get(&(class, form)).unwrap_or(&0);
                if total < SEEN {
                    return None;
                }
                let s: f32 = around
                    .iter()
                    .enumerate()
                    .map(|(place, &shape)| {
                        let n = self.seen.get(&(class, form, place as u8, shape));
                        // the words next to it say more than those further off
                        let weight = if place == 1 || place == 2 { 1.0 } else { 0.5 };
                        let n = n.copied().unwrap_or(0) as f32;
                        weight * ((n + 0.3) / (total as f32 + 300.0)).ln()
                    })
                    .sum();
                best = Some(best.map_or(s, |b| b.max(s)));
            }
            scores.extend(best.map(|s| (s, class)));
        }
        scores.sort_by(|a, b| b.0.total_cmp(&a.0));
        let class = match scores[..] {
            [(_, only)] => return Some(only),
            [(a, class), (b, _), ..] if a - b >= LEAD => class,
            _ => return None,
        };
        // six of something, and spruces of nothing: neither is taken on likelihood alone
        let counts = scores.iter().any(|s| s.1 == NUMBER);
        (!counts || (class == NUMBER) == self.counted(idx, &p, at)).then_some(class)
    }

    /// Whether what follows a word is what would follow a number: kuusi (nuorta) veljestä, viisi kuusi.
    fn counted(&mut self, idx: &Index, p: &[&str], at: usize) -> bool {
        let is_number = |w: Option<&&str>| {
            w.is_some_and(|w| {
                w.starts_with(char::is_numeric)
                    || idx
                        .lookup(w)
                        .iter()
                        .any(|&id| idx.rec(id).is_some_and(|r| r.pos & NUM != 0))
            })
        };
        let partitive = |w: &str| {
            analyse(idx, w).iter().any(|a| {
                let t = |t: &(&str, &str)| t.0 == "par.sg" || t.1 == "par.sg";
                a.tags.iter().any(t)
            })
        };
        let next = p.get(at + 1);
        next.is_some_and(|w| partitive(w)) || is_number(next) || at > 0 && is_number(p.get(at - 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn six_or_spruce() {
        let dir = std::env::temp_dir().join(format!("sana-index-grammar-{}", std::process::id()));
        crate::build(
            "kuusi\t1\tsubstantiivi\t24\n\
             kuusi\t2\tnumeraali\t27\n\
             viisi\t\tnumeraali\t27\n\
             mänty\t\tsubstantiivi\t1*F\n\
             talo\t\tsubstantiivi\t1\n\
             palaa\t\tverbi\t53\n\
             kaatua\t\tverbi\t52\n",
            &dir,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        let mut g = Grammar::default();
        for _ in 0..200 {
            for s in ["Siinä paloi viisi taloa.", "Siellä kaatui mänty talolle."] {
                g.read(&idx, s);
            }
        }
        let ids = idx.by_lemma("kuusi");
        let entries = [(ids[0], NOUN), (ids[1], NUMBER)];
        let mut class = |s: &str| g.class(&idx, s, "kuusi", &entries);
        assert_eq!(class("Siinä paloi kuusi taloa."), Some(NUMBER));
        assert_eq!(class("Siellä kaatui kuusi talolle."), Some(NOUN));
        // likely but not certain is not enough
        assert_ne!(class("Siinä paloi kuusi talolle."), Some(NUMBER));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
