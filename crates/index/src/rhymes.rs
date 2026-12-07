//! Riimit: words that sound the same from the vowel of some syllable to the end.

use std::collections::{HashMap, HashSet};

use crate::{Index, harvest::Examples, norm, parse::is_prefix, syllables::vowel};

/// With at least this many example sentences a word is taken to be a common one.
const COMMON: usize = 3;
/// Most words to give for each number of syllables.
const MAX: usize = 100;

struct Word {
    id: u32,
    syllables: Vec<Box<str>>,
    /// how many of the syllables are in the last part of a compound
    head: usize,
    common: bool,
}

/// Words that share this many syllables.
#[derive(Debug, PartialEq, Eq)]
pub struct Group {
    pub syllables: usize,
    pub words: Vec<String>,
}

pub struct Rhymes {
    words: Vec<Word>,
    /// words of one syllable by how it ends
    one: HashMap<String, Vec<u32>>,
    /// longer words by how their last two syllables end
    two: HashMap<String, Vec<u32>>,
}

/// A syllable without the consonants it starts with.
fn rime(s: &str) -> Option<&str> {
    s.find(vowel).map(|i| &s[i..])
}

/// The last `n` syllables without the consonants they start with.
fn key(s: &[Box<str>], n: usize) -> Option<String> {
    let tail = &s[s.len().checked_sub(n)?..];
    let (first, rest) = tail.split_first()?;
    let mut out = rime(first)?.to_string();
    for s in rest {
        out.push('·');
        out.push_str(s);
    }
    Some(out)
}

/// How many syllables at the end rhyme. 0 if none, or if even the consonants before are the
/// same, which is repeating and not rhyming: talo, kivitalo.
fn rhyming(a: &[Box<str>], b: &[Box<str>]) -> usize {
    let same = a
        .iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    // past the equal syllables one more must differ, but only at its start
    let i = same + 1;
    if i > a.len() || i > b.len() {
        return 0;
    }
    let end = rime(&a[a.len() - i]);
    if end.is_some() && end == rime(&b[b.len() - i]) {
        i
    } else {
        0
    }
}

fn read(ix: &Index, id: u32) -> Option<(Vec<Box<str>>, usize)> {
    let (s, head) = ix.syllables_and_head(id)?;
    let s = s
        .iter()
        .map(|s| norm(s).replace(['-', '\'', '’', ' '], "").into())
        .collect();
    Some((s, head))
}

impl Rhymes {
    pub fn new(ix: &Index, examples: &Examples) -> Rhymes {
        let mut out = Rhymes {
            words: Vec::new(),
            one: HashMap::new(),
            two: HashMap::new(),
        };
        let mut seen = HashSet::new();
        for id in 0..ix.len() as u32 {
            let Some(r) = ix.rec(id) else { continue };
            if is_prefix(r.lemma) || r.lemma.contains(' ') || !seen.insert(norm(r.lemma)) {
                continue;
            }
            let Some((syllables, head)) = read(ix, id) else {
                continue;
            };
            let n = syllables.len().min(2);
            let Some(k) = key(&syllables, n) else {
                continue;
            };
            let by_end = if n == 1 { &mut out.one } else { &mut out.two };
            by_end.entry(k).or_default().push(out.words.len() as u32);
            out.words.push(Word {
                id,
                syllables,
                head,
                common: examples.get(r.lemma).len() >= COMMON,
            });
        }
        out
    }

    /// Rhymes of a dictionary word, those with the most syllables in common first.
    pub fn of(&self, ix: &Index, id: u32) -> Vec<Group> {
        let Some((s, head)) = read(ix, id) else {
            return vec![];
        };
        let two = key(&s, 2).and_then(|k| self.two.get(&k));
        // the end of a longer word has no stress, unless it is a word itself: kesä|yö
        let one = key(&s, 1)
            .filter(|_| head == 1)
            .and_then(|k| self.one.get(&k));
        let mut found: Vec<(usize, &Word)> = [two, one]
            .into_iter()
            .flatten()
            .flatten()
            .map(|&i| &self.words[i as usize])
            .map(|w| (rhyming(&s, &w.syllables), w))
            // a compound only if its last part does not rhyme alone, and is not that of this word
            .filter(|(n, w)| {
                let compound = w.head < w.syllables.len();
                *n > 0 && (!compound || *n > w.head && w.head != head)
            })
            .collect();
        // compounds not known to be such: ikäraja when raja is there too
        let lemma = |w: &Word| ix.rec(w.id).map(|r| norm(r.lemma)).unwrap_or_default();
        let all: HashSet<(usize, String)> = found.iter().map(|(n, w)| (*n, lemma(w))).collect();
        found.retain(|(n, w)| {
            let l = lemma(w);
            !l.char_indices().skip(3).any(|(i, _)| {
                all.contains(&(*n, l[i..].to_string())) && !ix.lookup(&l[..i]).is_empty()
            })
        });
        // of those just as good, those as long as the word fit a verse best
        found.sort_by_key(|(n, w)| {
            (
                std::cmp::Reverse(*n),
                !w.common,
                w.syllables.len().abs_diff(s.len()),
                w.id,
            )
        });
        found
            .chunk_by(|a, b| a.0 == b.0)
            .map(|g| Group {
                syllables: g[0].0,
                words: g
                    .iter()
                    .take(MAX)
                    .filter_map(|(_, w)| Some(ix.rec(w.id)?.lemma.to_string()))
                    .collect(),
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn n(a: &str, b: &str) -> usize {
        let cut = |w: &str| w.split('·').map(Box::from).collect::<Vec<Box<str>>>();
        rhyming(&cut(a), &cut(b))
    }

    #[test]
    fn counts_rhyming_syllables() {
        assert_eq!(n("ta·lo", "va·lo"), 2);
        assert_eq!(n("yö", "työ"), 1);
        assert_eq!(n("o·pet·ta·ja", "lo·pet·ta·ja"), 4);
        assert_eq!(n("ta·lo", "ki·vi·ta·lo"), 0);
        assert_eq!(n("ta·lo", "ta·lo"), 0);
        // a closed syllable is not an open one, and ä is not a
        assert_eq!(n("ta·lo", "tal·lo"), 0);
        assert_eq!(n("ka·la", "kä·lä"), 0);
    }

    #[test]
    fn finds_rhymes() {
        let dir = std::env::temp_dir().join(format!("sana-index-rhymes-{}", std::process::id()));
        crate::build(
            "jalo\t\tadjektiivi\t1\nkivi\t\tsubstantiivi\t7\nkivitalo\t\tsubstantiivi\t\n\
             talo\t\tsubstantiivi\t1\ntyö\t\tsubstantiivi\t19\nvalo\t\tsubstantiivi\t1\n\
             kivivalo\t\tsubstantiivi\t\nyö\t\tsubstantiivi\t19\n",
            &dir,
        )
        .unwrap();
        std::fs::write(dir.join("examples.jsonl"), "").unwrap();
        let ix = Index::open(&dir).unwrap();
        let examples = Examples::load(&dir.join("examples.jsonl")).unwrap();
        let rhymes = Rhymes::new(&ix, &examples);
        let of = |w: &str| -> Vec<(usize, Vec<String>)> {
            let groups = rhymes.of(&ix, ix.by_lemma(w)[0]);
            groups.into_iter().map(|g| (g.syllables, g.words)).collect()
        };
        let words = |w: &[&str]| w.iter().map(|w| w.to_string()).collect::<Vec<_>>();
        assert_eq!(of("talo"), [(2, words(&["jalo", "valo"]))]);
        assert_eq!(of("kivitalo"), [(2, words(&["jalo", "valo"]))]);
        assert_eq!(of("yö"), [(1, words(&["työ"]))]);
        assert!(of("kivi").is_empty());
        assert!(of("kivivalo")[0].1.contains(&"talo".to_string()));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
