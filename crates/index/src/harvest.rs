use crate::{
    Index, Rec,
    grammar::{self, Grammar},
    norm, old,
    senses::Senses,
    wsd::{self, Context, Def, Lemmas, Space, tokens},
};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::{
    fs::File,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
struct Sent {
    text: String,
    source: String,
    kind: String,
    #[serde(default)]
    chair: bool,
    #[serde(default)]
    url: Option<String>,
}

/// The order examples are shown in, and so which ones survive when there are too many.
const RANK: [&str; 5] = ["kivi", "sananlasku", "eduskunta", "wikipedia", "finlex"];
fn rank(kind: &str) -> usize {
    RANK.iter().position(|k| *k == kind).unwrap_or(RANK.len())
}
fn is_old(kind: &str) -> bool {
    matches!(kind, "kivi" | "sananlasku")
}

/// Examples kept per sense (and for the sentences whose sense stays unknown).
const PER_SENSE: usize = 8;
const PER_UNKNOWN: usize = 12;
/// The same for words that have no definitions at all.
const PER_UNDEFINED: usize = 5;
/// Sentences per word and source that get a sense; the best of them are kept.
const POOL: usize = 40;
/// One sentence in this many teaches the grammar.
const LESSON: usize = 8;
/// Sentences it takes to know what an article is about.
const ARTICLE: usize = 4;
const RECOGNISED: f32 = 0.7;
const RECOGNISED_OLD: f32 = 0.5;

pub struct Stats {
    pub sentences: usize,
    pub finnish: usize,
    pub lemmas: usize,
    pub weak_only: usize,
    pub with_sense: usize,
    pub without_sense: usize,
    pub test: String,
}

struct Kept {
    text: String,
    original: Option<String>,
    source: String,
    url: Option<String>,
    rank: usize,
    bag: Vec<u32>,
}
struct Cand {
    score: i32,
    id: usize,
    weak: bool,
    surface: String,
    /// the entries this form can belong to: kuudella is the number kuusi, never the tree
    ids: Vec<u32>,
}

pub fn run(idx: &Index, senses: &Senses, inputs: &[PathBuf], out: &Path) -> anyhow::Result<Stats> {
    let mut kept: Vec<Kept> = Vec::new();
    let mut best: BTreeMap<String, Vec<Vec<Cand>>> = BTreeMap::new(); // lemma -> source rank -> candidates
    let mut lem = Lemmas::new(idx);
    let mut grammar = Grammar::default();
    let mut seen = 0;

    let mut lines = Vec::new();
    for p in inputs {
        lines.push(BufReader::new(File::open(p)?).lines());
    }
    for line in lines.into_iter().flatten() {
        let mut s: Sent = serde_json::from_str(&line?)?;
        seen += 1;
        let old = is_old(&s.kind);
        let mut original = None;
        if s.kind == "sananlasku" {
            let modern = old::text(idx, &s.text);
            // w -> v alone is not worth showing twice
            if modern != s.text.replace('w', "v").replace('W', "V") {
                original = Some(s.text);
            }
            s.text = modern;
        }
        let toks = tokens(&s.text);
        let mut known = 0;
        let mut lemmas: Vec<(String, bool, String, Vec<u32>)> = Vec::new();
        for (pos, t) in toks.iter().enumerate() {
            let mut ids = idx.lookup(t);
            let mut weak = false;
            let mut names_lemma = true;
            if ids.is_empty() {
                if let Some(found) = possessive_stems(t)
                    .iter()
                    .map(|st| idx.lookup(st))
                    .find(|f| !f.is_empty())
                {
                    ids = found;
                }
            }
            if ids.is_empty() && old {
                ids = old::resolve(idx, &old::word(idx, t));
            }
            if ids.is_empty() {
                match idx.split_compound(t) {
                    Some(parts) => {
                        let head = parts.last().unwrap();
                        weak = true;
                        ids = idx.lookup(head);
                        ids.retain(|&i| {
                            idx.rec(i)
                                .map_or(false, |r| !is_verb(&r) && r.lemma.chars().count() >= 5)
                        });
                        names_lemma = pos > 0 && !ids.is_empty();
                    }
                    None => continue,
                }
            }
            known += 1;
            if !names_lemma {
                continue;
            }
            let set: HashSet<&str> = ids
                .iter()
                .filter_map(|&i| idx.rec(i))
                .map(|r| r.lemma)
                .collect();
            if set.len() == 1 {
                let lemma = set.into_iter().next().unwrap().to_string();
                lemmas.push((lemma, weak, t.clone(), ids));
            }
        }
        let least = if old { RECOGNISED_OLD } else { RECOGNISED };
        if toks.is_empty() || (known as f32) / (toks.len() as f32) < least {
            continue;
        }
        lemmas.sort();
        lemmas.dedup_by(|a, b| a.0 == b.0);

        let words = s.text.split_whitespace().count() as i32;
        let mut score = 100 - (words - 11).abs() * 3;
        if s.chair {
            score -= 30;
        }
        let id = kept.len();
        if id % LESSON == 0 {
            grammar.read(idx, &s.text);
        }
        let rank = rank(&s.kind);
        kept.push(Kept {
            bag: lem.bag(&s.text),
            text: s.text,
            original,
            source: s.source,
            url: s.url,
            rank,
        });
        for (l, weak, surface, ids) in lemmas {
            let pools = best.entry(l).or_default();
            pools.resize_with(RANK.len() + 1, Vec::new);
            let v = &mut pools[rank];
            let score = score - if weak { 12 } else { 0 };
            if v.len() == POOL && v[POOL - 1].score >= score {
                continue;
            }
            v.push(Cand {
                score,
                id,
                weak,
                surface,
                ids,
            });
            v.sort_by(|a, b| b.score.cmp(&a.score).then(a.id.cmp(&b.id)));
            v.truncate(POOL);
        }
    }

    // The definitions are text about words too.
    let mut bags: Vec<Vec<u32>> = kept.iter().map(|k| k.bag.clone()).collect();
    for id in 0..idx.len() {
        for w in senses.get(id) {
            for s in w.senses.iter().filter(|s| s.kind == "def") {
                bags.push(lem.bag(&format!("{} {}", w.word, s.text)));
            }
        }
    }
    let space = Space::train(idx.len(), &bags);
    drop(bags);
    let (model, test) = wsd::learn(idx, senses, &space, &mut lem);
    let mut articles: HashMap<&str, Vec<usize>> = HashMap::new();
    for (i, k) in kept.iter().enumerate() {
        if k.rank == rank("wikipedia") {
            articles.entry(&k.source).or_default().push(i);
        }
    }

    let mut w = BufWriter::new(File::create(out)?);
    let (mut weak_only, mut with_sense, mut without_sense) = (0, 0, 0);
    for (lemma, pools) in &best {
        let target = idx.by_lemma(lemma).first().copied().unwrap_or(u32::MAX);
        let defs = wsd::definitions(idx, senses, lemma);
        let bags = wsd::sense_bags(&space, &mut lem, target, &defs);
        let mut count = vec![0; defs.len()];
        let mut unknown = 0;
        weak_only += pools.iter().flatten().all(|c| c.weak) as usize;
        // Display order, so each sense fills up with its highest-ranked sources first; within one source
        // the surest come first, then (always, when there is only one sense) the best-scored.
        let mut placed: Vec<(&Cand, Option<usize>, f32)> = Vec::new();
        let sayings: Vec<Vec<u32>> = idx
            .by_lemma(lemma)
            .iter()
            .flat_map(|&id| senses.get(id as usize))
            .flat_map(|w| w.idioms)
            .map(|i| {
                let mut b = lem.bag(&i.phrase);
                b.retain(|&w| w != target && space.tells(w));
                b
            })
            .filter(|b| !b.is_empty())
            .collect();
        for c in pools.iter().flatten() {
            let k = &kept[c.id];
            let mut fits = candidates(idx, &mut grammar, &defs, c, &k.text);
            // a saying means what it means, whatever its words do
            let said = |s: &Vec<u32>| s.iter().all(|w| k.bag.binary_search(w).is_ok());
            if is_name(lemma, &c.surface, &k.text) || defs.len() > 1 && sayings.iter().any(said) {
                fits.clear();
            }
            let chosen = match fits.len() {
                0 => None,
                1 => Some((0, f32::INFINITY)),
                _ => {
                    let article = articles
                        .get(k.source.as_str())
                        .filter(|a| a.len() >= ARTICLE);
                    let article = article.map(|a| {
                        let mut bag: Vec<u32> = a
                            .iter()
                            .flat_map(|&i| kept[i].bag.iter().copied())
                            .collect();
                        bag.extend(lem.bag(&k.source));
                        bag.sort_unstable();
                        bag.dedup();
                        Context::of_bag(&space, target, bag)
                    });
                    let context = Context::new(&space, &mut lem, target, &k.text);
                    let some: Vec<_> = fits.iter().map(|&i| &bags[i]).collect();
                    // dated and figurative senses are as likely as any in a 19th-century text
                    let modern = k.rank > rank("sananlasku");
                    model.choose(&space, &some, &context, article.as_ref(), target, modern)
                }
            };
            placed.push(match chosen {
                Some((i, p)) => (c, Some(fits[i]), p),
                None => (c, None, 0.0),
            });
        }
        placed.sort_by(|a, b| {
            let r = |x: &Cand| kept[x.id].rank;
            r(a.0).cmp(&r(b.0)).then(b.2.total_cmp(&a.2))
        });
        for (c, sense, _) in placed {
            let k = &kept[c.id];
            let (n, cap) = match sense {
                Some(i) => (&mut count[i], PER_SENSE),
                None if defs.is_empty() => (&mut unknown, PER_UNDEFINED),
                None => (&mut unknown, PER_UNKNOWN),
            };
            if *n >= cap {
                continue;
            }
            *n += 1;
            match sense {
                Some(_) => with_sense += 1,
                None => without_sense += 1,
            }
            let mut line = serde_json::json!({
                "lemma": lemma,
                "text": highlight(&k.text, &c.surface),
                "original": k.original,
                "source": k.source,
                "url": k.url,
                "sense": sense.map(|i| &bags[i].key),
            });
            line.as_object_mut().unwrap().retain(|_, v| !v.is_null());
            writeln!(w, "{line}")?;
        }
    }
    w.flush()?;
    Ok(Stats {
        sentences: seen,
        finnish: kept.len(),
        lemmas: best.len(),
        weak_only,
        with_sense,
        without_sense,
        test,
    })
}

/// The definitions a sentence can illustrate, going by the form of the word and the grammar around it.
fn candidates(idx: &Index, g: &mut Grammar, defs: &[Def], c: &Cand, text: &str) -> Vec<usize> {
    let under = |d: &Def| d.under.iter().any(|e| c.ids.contains(e));
    let mut fits: Vec<usize> = (0..defs.len()).filter(|&i| under(&defs[i])).collect();
    let defined = |id: u32| defs.iter().any(|d| d.under.contains(&id));
    // the parts of speech of each entry: those it has definitions for, if any
    let entries: Vec<(u32, u8)> = c
        .ids
        .iter()
        .map(|&id| {
            let own = defs.iter().filter(|d| d.under.contains(&id));
            match own.fold(0, |all, d| all | d.classes) {
                0 => (id, grammar::classes(idx.rec(id).map_or(0, |r| r.pos))),
                all => (id, all),
            }
        })
        .collect();
    let mut all: Vec<u8> = entries.iter().map(|e| e.1).collect();
    all.extend(fits.iter().map(|&i| defs[i].classes));
    let mut class = u8::MAX;
    if all.iter().any(|x| *x != all[0]) && !all.contains(&0) {
        match g.class(idx, text, &c.surface, &entries) {
            Some(x) => class = x,
            None => return vec![],
        }
        let entry = |id: &u32| entries.iter().any(|e| e.0 == *id && e.1 & class != 0);
        fits.retain(|&i| defs[i].classes & class != 0 && defs[i].under.iter().any(entry));
    }
    // "erityisesti metsäkuusi": the wider sense just before it is right too
    let narrows = |i: usize| {
        let t = defs[i].sense.text.trim_start_matches('(').to_lowercase();
        ["erityisesti ", "etenkin ", "varsinkin "]
            .iter()
            .any(|w| t.starts_with(w))
    };
    let all = fits.clone();
    fits.retain(|&i| i == 0 || !narrows(i) || !all.contains(&(i - 1)));
    // it may as well be the homonym that has no definition
    let blank = |e: &(u32, u8)| !defined(e.0) && (class == u8::MAX || e.1 & class != 0);
    if entries.iter().any(blank) {
        fits.clear();
    }
    fits
}

/// Kuusi in the middle of a sentence is someone's name.
fn is_name(lemma: &str, surface: &str, text: &str) -> bool {
    if lemma.starts_with(char::is_uppercase) {
        return false;
    }
    let Some(at) = text
        .split(|c: char| !(c.is_alphabetic() || c == '-'))
        .find(|w| norm(w.trim_matches('-')) == surface)
    else {
        return false;
    };
    let before = text[..at.as_ptr() as usize - text.as_ptr() as usize].trim_end();
    at.trim_matches('-').starts_with(char::is_uppercase)
        && before.ends_with(|c: char| c.is_alphanumeric() || ",;)".contains(c))
}

#[derive(Deserialize, Clone, Debug)]
pub struct CorpusEx {
    pub text: String,
    /// the text as printed, when the spelling shown has been modernised
    #[serde(default)]
    pub original: Option<String>,
    pub source: String,
    #[serde(default)]
    pub url: Option<String>,
    /// `wsd::key` of the sense it illustrates
    #[serde(default)]
    pub sense: Option<String>,
}
#[derive(Deserialize)]
struct Line {
    lemma: String,
    #[serde(flatten)]
    example: CorpusEx,
}

#[derive(Default)]
pub struct Examples {
    /// those of one lemma together
    all: Vec<CorpusEx>,
    /// where each lemma starts in `all`, and the lemma as written
    lemmas: Vec<(u32, String)>,
    by_lemma: std::collections::HashMap<String, std::ops::Range<usize>>,
}

fn highlight(text: &str, surface: &str) -> String {
    let mut start = None;
    let mut spans = Vec::new();
    for (i, c) in text
        .char_indices()
        .chain(std::iter::once((text.len(), ' ')))
    {
        match (start, c.is_alphabetic() || c == '-') {
            (None, true) => start = Some(i),
            (Some(a), false) => {
                spans.push((a, i));
                start = None;
            }
            _ => {}
        }
    }
    for (a, b) in spans {
        let w = &text[a..b];
        let t = w.trim_matches('-');
        if !t.is_empty() && norm(t) == surface {
            let at = a + (w.len() - w.trim_start_matches('-').len());
            return format!("{}**{}**{}", &text[..at], t, &text[at + t.len()..]);
        }
    }
    text.to_string()
}
pub(crate) fn is_verb(r: &Rec) -> bool {
    r.specs.iter().any(|s| (52..=78).contains(&s.tn))
}
pub(crate) fn possessive_stems(t: &str) -> Vec<String> {
    let mut v = Vec::new();
    for suf in ["ni", "si", "mme", "nne"] {
        if let Some(s) = t.strip_suffix(suf) {
            v.push(s.to_string());
        }
    }
    for suf in ["nsa", "nsä"] {
        if let Some(s) = t.strip_suffix(suf) {
            v.push(s.to_string());
            v.push(format!("{s}n")); // taloonsa <- taloon
        }
    }
    for suf in ["an", "än"] {
        if let Some(s) = t.strip_suffix(suf) {
            if s.ends_with(|c| "aeiouyäö".contains(c)) {
                v.push(s.to_string()); // kotoaan <- kotoa
            }
        }
    }
    v
}

impl Examples {
    pub fn load(path: &Path) -> anyhow::Result<Examples> {
        let mut m: BTreeMap<String, (String, Vec<CorpusEx>)> = Default::default();
        for line in BufReader::new(File::open(path)?).lines() {
            let l: Line = serde_json::from_str(&line?)?;
            // the file is already in display order
            let e = m.entry(norm(&l.lemma)).or_insert((l.lemma, vec![]));
            e.1.push(l.example);
        }
        let mut out = Examples::default();
        for (key, (lemma, xs)) in m {
            let from = out.all.len();
            out.lemmas.push((from as u32, lemma));
            out.all.extend(xs);
            out.by_lemma.insert(key, from..out.all.len());
        }
        Ok(out)
    }

    pub fn get(&self, lemma: &str) -> &[CorpusEx] {
        self.by_lemma
            .get(&norm(lemma))
            .map_or(&[], |r| &self.all[r.clone()])
    }

    /// The `i`th example of all, and the word it belongs to.
    pub fn at(&self, i: usize) -> (&str, &CorpusEx) {
        let l = self.lemmas.partition_point(|x| x.0 as usize <= i) - 1;
        (&self.lemmas[l].1, &self.all[i])
    }
    pub fn iter(&self) -> impl Iterator<Item = (&str, &CorpusEx)> {
        (0..self.all.len()).map(|i| self.at(i))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        assert!(is_name("kuusi", "kuusi", "Sen kirjoitti Matti Kuusi."));
        assert!(!is_name("kuusi", "kuusi", "Kuusi humisi."));
        assert!(!is_name("kuusi", "kuusi", "Hän sanoi: \"Kuusi humisi.\""));
        assert!(!is_name("kuusi", "kuusi", "Siellä humisi kuusi."));
        assert!(!is_name("Suomi", "suomi", "Se on Suomi."));
    }
}
