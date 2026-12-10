//! Turns sentences about, puts in asides and ends them with proverbs, for `funny`.

use std::{collections::HashSet, ops::Range};

use crate::{
    Index,
    forms::is_back,
    funny::{Choice, Piece},
    harvest::Examples,
    norm,
    parse::*,
    rewrite::{Thesaurus, analyse, is_empty_word, words},
};

const OPENERS: &[&str] = &[
    "Usko tai älä, mutta",
    "Totuuden nimessä sanottakoon, että",
    "Kansa tietää kertoa, että",
    "Ei siinä mitään, mutta",
    "Sen verran voin paljastaa, että",
    "Kuulin luotettavalta taholta eli naapurin mummolta, että",
    "Ei mennyt niin kuin Strömsössä, vaan",
];
const PAST_OPENERS: &[&str] = &[
    "Kävi sitten niin hassusti, että",
    "Eipä aikaakaan, kun",
    "Niin siinä sitten kävi, että",
    "Olipa kerran päivä, jolloin",
];
const TAILS: &[&str] = &[
    "ja sillä siisti",
    "usko pois",
    "että sillä lailla",
    "voi veljet",
    "hyvä ihme sentään",
    "niin kuin tapana on",
    "kautta kiven ja kannon",
    "ei siinä sen kummempaa",
    "ja se on varma kuin aamen kirkossa",
    "vaikka voissa paistaisi",
    "ja piste",
    "herra paratkoon",
];
/// Words that start another clause.
const JOINTS: &[&str] = &[
    "ja", "mutta", "koska", "että", "kun", "jos", "vaikka", "sekä", "tai", "vaan", "joka", "jotka",
    "jossa", "jonka", "eikä", "kunnes", "jotta", "kuin", "eli", "sillä", "niin",
];
const QUESTIONS: &[&str] = &[
    "kuka", "mikä", "mitä", "missä", "mihin", "mistä", "miksi", "miten", "milloin", "kuinka",
    "onko", "kumpi", "kenen",
];
const NEGATIVE: &[&str] = &["en", "et", "ei", "emme", "ette", "eivät"];
const TO_BE: &[&str] = &[
    "olen", "olet", "on", "olemme", "olette", "ovat", "olin", "olit", "oli", "olimme", "olitte",
    "olivat",
];

/// A word, or the words an idiom is for.
#[derive(Clone)]
struct Unit {
    piece: Piece,
    /// first word as it was, in small letters
    key: String,
    /// what is between this and the next one
    gap: String,
}

#[derive(PartialEq, Clone, Copy)]
enum Verb {
    /// of the third person, with its tense and number
    Third { past: bool, plural: bool },
    /// that can be neither told of nor asked after: a negation, "olla", another person
    Other { past: bool },
}

pub struct Teller<'a> {
    t: &'a Thesaurus,
    idx: &'a Index,
    examples: &'a Examples,
    seed: u64,
    used: HashSet<String>,
}

impl<'a> Teller<'a> {
    pub fn new(t: &'a Thesaurus, idx: &'a Index, examples: &'a Examples, seed: u64) -> Self {
        Teller {
            t,
            idx,
            examples,
            seed,
            used: HashSet::new(),
        }
    }

    /// splitmix64
    fn random(&mut self, n: usize) -> usize {
        self.seed = self.seed.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.seed;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) % n.max(1) as u64) as usize
    }
    /// One of these not said yet, while there are any.
    fn pick(&mut self, from: &[&'static str]) -> &'static str {
        let new: Vec<_> = from
            .iter()
            .copied()
            .filter(|s| !self.used.contains(*s))
            .collect();
        let from = if new.is_empty() { from } else { &new[..] };
        let s = from[self.random(from.len())];
        self.used.insert(s.to_string());
        s
    }

    pub fn tell(mut self, text: &str, swaps: Vec<(Range<usize>, Vec<Choice>)>) -> Vec<Piece> {
        let mut out: Vec<Piece> = Vec::new();
        let mut swaps = swaps.into_iter().peekable();
        let mut since_proverb = 2;
        for s in sentences(text) {
            let mut own = Vec::new();
            while let Some(x) = swaps.next_if(|x| x.0.start < s.end) {
                own.push(x);
            }
            let (lead, units) = units(text, &s, own);
            out.push(plain(&lead));
            let original = text[s.clone()].trim();
            let end = original.chars().last().unwrap_or(' ');
            let quoted = original.contains(['"', '”', '(', ')', '«', ':', '/', '@']);
            // a greeting, a heading, a name
            if units.len() < 3 || quoted || !matches!(end, '.' | '!') {
                out.extend(join(units));
                continue;
            }
            out.extend(self.sentence(units));
            since_proverb += 1;
            if since_proverb >= 3 && self.random(2) == 0 {
                if let Some(options) = self.proverbs(original) {
                    // before the line ends
                    let after = out.pop().map_or(String::new(), |p| p.text);
                    let at = after.trim_end().len();
                    out.push(plain(&after[..at]));
                    out.push(plain(" "));
                    out.push(Piece {
                        text: String::new(),
                        options,
                    });
                    out.push(plain(&after[at..]));
                    since_proverb = 0;
                }
            }
        }
        out.retain(|p| !p.text.is_empty() || !p.options.is_empty());
        out
    }

    fn sentence(&mut self, mut units: Vec<Unit>) -> Vec<Piece> {
        let big = units[0].piece.text.starts_with(char::is_uppercase);
        if big && !self.is_name(&units[0]) {
            recase(&mut units[0].piece, false);
        }
        self.swap_clauses(&mut units);
        let (past, turned) = self.turn(&mut units);
        let mut out = Vec::new();
        match self.random(6) {
            // a sentence turned about starts well enough
            0..=2 if !turned => {
                let opener = if past && self.random(2) == 0 {
                    self.pick(PAST_OPENERS)
                } else {
                    self.pick(OPENERS)
                };
                out.push(added(opener));
                out.push(plain(" "));
            }
            3 => {
                let tail = format!(", {}", self.pick(TAILS));
                let last = units.len() - 1;
                let gap = std::mem::take(&mut units[last].gap);
                out.extend(join(units));
                out.push(added(&tail));
                out.push(plain(&gap));
                units = vec![];
            }
            _ => {}
        }
        out.extend(join(units));
        if big
            && let Some(first) = out
                .iter_mut()
                .find(|p| !p.text.is_empty() || !p.options.is_empty())
        {
            recase(first, true);
        }
        out
    }

    fn is_name(&self, u: &Unit) -> bool {
        let found = analyse(self.idx, &u.key);
        found.iter().all(|a| {
            self.idx
                .rec(a.id)
                .is_some_and(|r| r.lemma.starts_with(char::is_uppercase))
        }) && !TO_BE.contains(&u.key.as_str())
    }

    fn verb(&self, u: &Unit) -> Option<Verb> {
        let k = u.key.as_str();
        if NEGATIVE.contains(&k) {
            return Some(Verb::Other { past: false });
        }
        if TO_BE.contains(&k) {
            return Some(Verb::Other {
                past: k.starts_with("oli"),
            });
        }
        let found = analyse(self.idx, k);
        let mut tags = found.iter().map(|a| a.tags[0]);
        let first = tags.next()?;
        let finite = |t: (&str, &str)| {
            t.1.is_empty()
                && ["pres.", "past.", "cond."]
                    .iter()
                    .any(|m| t.0.starts_with(m))
        };
        if !finite(first) || !tags.all(finite) {
            return None;
        }
        // "juosta" is nobody's running
        if found.iter().flat_map(|a| &a.tags).any(|t| t.0 == "inf1") {
            return None;
        }
        // "voimme" is more likely "we can"
        let mut all = found.iter().flat_map(|a| &a.tags);
        let past = first.0.starts_with("past") && !all.any(|t| t.0.starts_with("pres"));
        Some(match first.0.split_once('.') {
            Some(("pres" | "past", "3sg")) => Verb::Third {
                past,
                plural: false,
            },
            Some(("pres" | "past", "3pl")) => Verb::Third { past, plural: true },
            _ => Verb::Other { past },
        })
    }

    fn is_subject(&self, units: &[Unit]) -> bool {
        (1..=3).contains(&units.len())
            && units.last().is_some_and(|u| {
                analyse(self.idx, &u.key).iter().any(|a| {
                    a.tags.iter().any(|t| matches!(t.0, "nom.sg" | "nom.pl"))
                        && self.idx.rec(a.id).is_some_and(|r| r.pos & SUBST != 0)
                })
            })
            && !units.iter().any(|u| {
                let found = analyse(self.idx, &u.key);
                !found.is_empty()
                    && found
                        .iter()
                        .all(|a| self.idx.rec(a.id).is_some_and(|r| r.pos & ADV != 0))
            })
    }

    /// "En tule, koska sataa." -> "Koska sataa, en tule."
    fn swap_clauses(&mut self, units: &mut Vec<Unit>) {
        let commas: Vec<usize> = (0..units.len() - 1)
            .filter(|&i| units[i].gap.contains(','))
            .collect();
        let [c] = commas[..] else { return };
        if self.random(3) == 0 || units[c].gap != ", " {
            return;
        }
        let sub = |u: &Unit| matches!(u.key.as_str(), "koska" | "kun" | "jos" | "vaikka");
        if sub(&units[c + 1]) == sub(&units[0]) {
            return;
        }
        let end = units.len() - 1;
        let gap = std::mem::replace(&mut units[end].gap, ", ".to_string());
        units[c].gap = gap;
        units.rotate_left(c + 1);
    }

    /// Changes the order of the first clause. Says whether it is about the past, and whether it was
    /// changed.
    fn turn(&mut self, units: &mut Vec<Unit>) -> (bool, bool) {
        let end = (0..units.len())
            .find(|&i| i > 0 && JOINTS.contains(&units[i].key.as_str()))
            .unwrap_or(units.len());
        let end = (0..end)
            .find(|&i| units[i].gap != " ")
            .map_or(end, |i| i + 1);
        let odd =
            |u: &Unit| JOINTS.contains(&u.key.as_str()) || QUESTIONS.contains(&u.key.as_str());
        let Some(v) = (0..end).find(|&i| self.verb(&units[i]).is_some()) else {
            return (false, false);
        };
        let verb = self.verb(&units[v]).unwrap();
        let (Verb::Third { past, .. } | Verb::Other { past }) = verb;
        if odd(&units[0]) || v > 3 {
            return (past, false);
        }
        let mut ways: Vec<u8> = vec![0];
        let subject = v > 0 && self.is_subject(&units[..v]);
        if subject && let Verb::Third { plural, .. } = verb {
            ways.push(1);
            // the answer is the rest of the sentence, so there has to be some
            if end - v >= 2 && !plural && !self.used.contains("mitä teki") {
                ways.push(2);
            }
        }
        if v == 1 && end == 3 && !subject && self.is_place(&units[2]) {
            ways = vec![3, 3, 0];
        }
        // leave some alone
        if self.random(4) == 0 {
            return (past, false);
        }
        match ways[self.random(ways.len())] {
            // "Pysäyttipä poliisi autoni."
            0 => {
                suffix(self.idx, &mut units[v].piece);
                // gaps stay where they are
                let gaps: Vec<String> = units[..=v].iter().map(|u| u.gap.clone()).collect();
                units[..=v].rotate_right(1);
                for (u, g) in units.iter_mut().zip(gaps) {
                    u.gap = g;
                }
            }
            // "Poliisi se pysäytti autoni."
            1 => {
                let Verb::Third { plural, .. } = verb else {
                    return (past, false);
                };
                let se = if plural { "ne" } else { "se" };
                units.insert(
                    v,
                    Unit {
                        piece: plain(se),
                        key: String::new(),
                        gap: " ".into(),
                    },
                );
            }
            // "Ja mitä teki poliisi? Pysäytti autoni."
            2 => {
                let did = if past {
                    "ja mitä teki"
                } else {
                    "ja mitä tekee"
                };
                self.used.insert("mitä teki".into()); // once is enough
                units[v - 1].gap = "? ".into();
                recase(&mut units[v].piece, true);
                units.insert(
                    0,
                    Unit {
                        piece: plain(did),
                        key: String::new(),
                        gap: " ".into(),
                    },
                );
            }
            // "Kaupassa kävin eilen."
            _ => {
                let gap = units[2].gap.clone();
                units.swap(0, 2);
                units[0].gap = " ".into();
                units[2].gap = gap;
            }
        }
        (past, true)
    }

    fn is_place(&self, u: &Unit) -> bool {
        let found = analyse(self.idx, &u.key);
        !found.is_empty()
            && found.iter().all(|a| {
                let case = a.tags[0].0.split('.').next().unwrap_or("");
                matches!(case, "ine" | "ela" | "ill" | "ade" | "abl" | "all")
            })
    }

    /// Wise words on the matter: the more words in common with the sentence, and the rarer, the better.
    fn proverbs(&mut self, sentence: &str) -> Option<Vec<Choice>> {
        let mut lemmas: Vec<String> = Vec::new();
        for (a, b) in words(sentence) {
            let found = analyse(self.idx, &sentence[a..b]);
            if found.is_empty() || found.iter().any(|a| is_empty_word(self.idx, a.id)) {
                continue;
            }
            for r in found.iter().filter_map(|a| self.idx.rec(a.id)) {
                let l = norm(r.lemma);
                if r.pos & (SUBST | ADJ | VERB) != 0
                    && !DULL.contains(&l.as_str())
                    && !lemmas.contains(&l)
                {
                    lemmas.push(l);
                }
            }
        }
        let mut found: Vec<(i32, String)> = Vec::new();
        for l in &lemmas {
            // nouns say best what a proverb is about
            let noun = self
                .idx
                .by_lemma(l)
                .iter()
                .any(|&id| self.idx.rec(id).is_some_and(|r| r.pos & SUBST != 0));
            let score = 1 + noun as i32;
            let mut note = |score: i32, s: String| match found.iter_mut().find(|f| f.1 == s) {
                Some(f) => f.0 += 2,
                None => found.push((score, s)),
            };
            for x in self.examples.get(l) {
                let text = x.text.replace("**", "");
                if text.chars().count() > 85 || text.contains(['"', '”', '»']) {
                    continue;
                }
                if x.source.starts_with("Elias Lönnrot") || x.source.starts_with("Raamattu 1776") {
                    note(score, text);
                } else if x.source.starts_with("Aleksis Kivi") && x.source.contains("), ") {
                    // a line somebody says, if it has two words in common
                    note(0, text);
                }
            }
            for s in self
                .t
                .of_word
                .get(l)
                .into_iter()
                .flatten()
                .map(|&i| &self.t.sayings[i])
            {
                let w: Vec<String> = s.phrase.split_whitespace().map(norm).collect();
                let infinitive = w.first().is_some_and(|w| {
                    self.idx
                        .by_lemma(w)
                        .iter()
                        .any(|&id| self.idx.rec(id).is_some_and(|r| r.pos & VERB != 0))
                });
                if w.len() >= 4
                    && !infinitive
                    && !s.phrase.contains(['(', '/', '[', '~', '\'', '"', '”', '“'])
                    && !s.phrase.contains("jo")
                {
                    let mut p = plain(s.phrase.trim_end_matches('.'));
                    recase(&mut p, true);
                    note(score, format!("{}.", p.text));
                }
            }
        }
        found.retain(|f| f.0 > 0 && !self.used.contains(&f.1));
        // among equals, others first than the last time
        let mut found: Vec<(i32, usize, String)> = found
            .into_iter()
            .map(|(n, s)| (-n, self.random(1 << 20), s))
            .collect();
        found.sort();
        found.truncate(6);
        let mut weight = 6;
        let mut out = Vec::new();
        for (_, _, s) in found {
            self.used.insert(s.clone());
            out.push(Choice { text: s, weight });
            weight -= 1;
        }
        (!out.is_empty()).then_some(out)
    }
}

/// Proverbs have these for other reasons than being about them.
const DULL: &[&str] = &[
    "olla", "tulla", "mennä", "saada", "pitää", "voida", "tehdä", "ottaa", "antaa", "sanoa",
    "panna", "hyvä", "paha", "oma", "iso", "pieni", "uusi", "vuosi", "asia", "käydä", "jäädä",
    "haluta",
];

fn plain(s: &str) -> Piece {
    Piece {
        text: s.to_string(),
        options: vec![],
    }
}
/// Something that was not there: the original is nothing.
fn added(s: &str) -> Piece {
    Piece {
        text: String::new(),
        options: vec![Choice {
            text: s.to_string(),
            weight: 1,
        }],
    }
}
fn join(units: Vec<Unit>) -> Vec<Piece> {
    units
        .into_iter()
        .flat_map(|u| [u.piece, plain(&u.gap)])
        .collect()
}

fn recase(p: &mut Piece, up: bool) {
    for s in p
        .options
        .iter_mut()
        .map(|o| &mut o.text)
        .chain([&mut p.text])
    {
        let mut c = s.chars();
        let Some(f) = c.next() else { continue };
        // an abbreviation stays
        if !up && c.clone().next().is_some_and(char::is_uppercase) {
            continue;
        }
        let f: String = if up {
            f.to_uppercase().collect()
        } else {
            f.to_lowercase().collect()
        };
        *s = f + c.as_str();
    }
}
/// "pysäytti" -> "pysäyttipä", "heitti veivinsä" -> "heittipä veivinsä"
fn suffix(idx: &Index, p: &mut Piece) {
    for s in p
        .options
        .iter_mut()
        .map(|o| &mut o.text)
        .chain([&mut p.text])
    {
        let mut at = s.find(' ').unwrap_or(s.len());
        // "juosta jolkotti" -> "juosta jolkottipa"
        let is_verb = |id| idx.rec(id).is_some_and(|r| r.pos & VERB != 0);
        if idx.by_lemma(&s[..at]).into_iter().any(is_verb) && s.matches(' ').count() == 1 {
            at = s.len();
        }
        let pa = if is_back(&s[..at]) { "pa" } else { "pä" };
        s.insert_str(at, pa);
    }
}

/// Where the sentences are, with the space after them.
fn sentences(text: &str) -> Vec<Range<usize>> {
    let mut out = Vec::new();
    let mut from = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        let next = chars.peek().map(|x| x.1);
        let ends =
            c == '\n' || matches!(c, '.' | '!' | '?') && next.is_none_or(char::is_whitespace);
        if !ends {
            continue;
        }
        let mut to = i + c.len_utf8();
        while let Some((j, w)) = chars.next_if(|x| x.1.is_whitespace()) {
            to = j + w.len_utf8();
        }
        out.push(from..to);
        from = to;
    }
    if from < text.len() {
        out.push(from..text.len());
    }
    out
}

/// What is before the first word, and the words.
fn units(
    text: &str,
    s: &Range<usize>,
    swaps: Vec<(Range<usize>, Vec<Choice>)>,
) -> (String, Vec<Unit>) {
    let spans: Vec<Range<usize>> = words(&text[s.clone()])
        .into_iter()
        .map(|(a, b)| a + s.start..b + s.start)
        .collect();
    let mut swaps = swaps.into_iter().peekable();
    let mut out: Vec<(Range<usize>, Vec<Choice>)> = Vec::new();
    for w in spans {
        if out.last().is_some_and(|o| w.start < o.0.end) {
            continue;
        }
        match swaps.next_if(|x| x.0.start == w.start) {
            Some(x) => out.push(x),
            None => out.push((w, vec![])),
        }
    }
    let Some(first) = out.first().map(|o| o.0.start) else {
        return (text[s.clone()].to_string(), vec![]);
    };
    let starts: Vec<usize> = out
        .iter()
        .map(|o| o.0.start)
        .skip(1)
        .chain([s.end])
        .collect();
    let units = out.into_iter().zip(starts).map(|((at, options), next)| {
        let t = &text[at.clone()];
        Unit {
            key: norm(t.split_whitespace().next().unwrap_or("")),
            piece: Piece {
                text: t.to_string(),
                options,
            },
            gap: text[at.end..next].to_string(),
        }
    });
    (text[s.start..first].to_string(), units.collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::senses::Senses;

    fn told(text: &str) -> HashSet<String> {
        let id = std::thread::current()
            .name()
            .unwrap_or("")
            .replace("::", "-");
        let dir = std::env::temp_dir().join(format!("sana-tell-{id}-{}", std::process::id()));
        crate::build(
            "auto\t\tsubstantiivi\t1\n\
             etsiä\t\tverbi\t61\n\
             koska\t\tkonjunktio\t99\n\
             poliisi\t\tsubstantiivi\t6\n\
             sanoa\t\tverbi\t52\n",
            &dir,
        )
        .unwrap();
        std::fs::write(dir.join("w.jsonl"), "").unwrap();
        let idx = Index::open(&dir).unwrap();
        crate::senses::build(&[dir.join("w.jsonl").as_path()], &idx, &dir).unwrap();
        let t = Thesaurus::new(&idx, &Senses::open(&dir).unwrap());
        let x = Examples::default();
        (0..300)
            .map(|seed| {
                let p = Teller::new(&t, &idx, &x, seed).tell(text, vec![]);
                p.iter()
                    .map(|p| p.options.first().map_or(&p.text, |o| &o.text).as_str())
                    .collect()
            })
            .collect()
    }

    #[test]
    fn turns_sentences_about() {
        let t = told("Poliisi sanoi auton.\nMoi!");
        for s in [
            "Poliisi sanoi auton.\nMoi!",
            "Sanoipa poliisi auton.\nMoi!",
            "Poliisi se sanoi auton.\nMoi!",
            "Ja mitä teki poliisi? Sanoi auton.\nMoi!",
            "Poliisi sanoi auton, ja sillä siisti.\nMoi!",
            "Usko tai älä, mutta poliisi sanoi auton.\nMoi!",
        ] {
            assert!(t.contains(s), "{s} not in {t:#?}");
        }
        assert!(t.iter().all(|s| s.ends_with("\nMoi!")));
    }

    #[test]
    fn swaps_clauses() {
        let t = told("Poliisi sanoi, koska etsin autoa.");
        assert!(t.contains("Koska etsin autoa, poliisi sanoi."), "{t:#?}");
    }
}
