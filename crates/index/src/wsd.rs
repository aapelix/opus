//! Which sense of a word does a sentence use? Lesk with word vectors, no model, no downloads.
//!
//! Each sense is the bag of words in its definition, domain labels and Wiktionary examples. A sentence goes
//! to the sense it resembles most, by shared words (Lesk) and by how similar the words are in meaning. The
//! similarities come from the corpus itself: words that keep the same company get similar vectors
//! (random indexing). When two senses come out too close, the answer is "don't know".

use crate::{
    Index, norm,
    old::resolve,
    senses::{Sense, Senses},
};
use std::collections::{HashMap, HashSet};

const DIM: usize = 1024;
const NONZERO: u64 = 8;
const LESK: f32 = 0.01;
const FIRST: f32 = 0.03;
const MARKED: f32 = 0.04;
/// Least lead over the runner-up. The first sense listed is usually the everyday one and wins narrowly;
/// any other has to win clearly, or every rare sense fills up with stray sentences about the common one.
/// `evaluate` shows what the values cost and buy.
const LEAD_FIRST: f32 = 0.02;
const LEAD_OTHER: f32 = 0.12;
/// The vectors are mostly Wikipedia's, so they know 19th-century prose less well.
const LEAD_OTHER_OLD: f32 = 0.2;

pub fn sure(sense: usize, lead: f32, modern: bool) -> bool {
    lead >= match (sense, modern) {
        (0, _) => LEAD_FIRST,
        (_, true) => LEAD_OTHER,
        (_, false) => LEAD_OTHER_OLD,
    }
}

/// Stable name of a sense, so examples survive a rebuild of senses.bin.
pub fn key(text: &str) -> String {
    let h = text.bytes().fold(0x811c9dc5u32, |h, b| {
        (h ^ b as u32).wrapping_mul(0x01000193)
    });
    format!("{h:08x}")
}

pub fn tokens(s: &str) -> Vec<String> {
    s.split(|c: char| !(c.is_alphabetic() || c == '-'))
        .map(|w| w.trim_matches('-'))
        .filter(|w| !w.is_empty())
        .map(norm)
        .collect()
}

/// Lemma numbers of a word: the first entry id with that lemma, so homonyms share one.
pub struct Lemmas<'a> {
    idx: &'a Index,
    first: Vec<u32>,
    cache: HashMap<String, Vec<u32>>,
}
impl<'a> Lemmas<'a> {
    pub fn new(idx: &'a Index) -> Self {
        let mut first: Vec<u32> = Vec::with_capacity(idx.len());
        let mut by: HashMap<String, u32> = HashMap::new();
        for id in 0..idx.len() as u32 {
            let l = norm(idx.rec(id).unwrap().lemma);
            first.push(*by.entry(l).or_insert(id));
        }
        Lemmas {
            idx,
            first,
            cache: HashMap::new(),
        }
    }
    pub fn of(&mut self, w: &str) -> &[u32] {
        if !self.cache.contains_key(w) {
            let mut ids = resolve(self.idx, w);
            if ids.is_empty() {
                // a compound is about all its parts
                for p in self.idx.split_compound(w).unwrap_or_default() {
                    ids.extend(self.idx.lookup(&p));
                }
            }
            let mut v: Vec<u32> = ids.iter().map(|&i| self.first[i as usize]).collect();
            v.sort_unstable();
            v.dedup();
            if v.len() > 4 {
                v.clear(); // too ambiguous to say anything
            }
            self.cache.insert(w.to_string(), v);
        }
        &self.cache[w]
    }
    pub fn bag(&mut self, text: &str) -> Vec<u32> {
        let mut out: Vec<u32> = tokens(text)
            .iter()
            .flat_map(|t| self.of(t).to_vec())
            .collect();
        out.sort_unstable();
        out.dedup();
        out
    }
}

pub struct Space {
    idf: Vec<f32>,
    vec: Vec<f32>,
}
impl Space {
    pub fn train(n: usize, bags: &[Vec<u32>]) -> Space {
        let mut df = vec![0u32; n];
        for &w in bags.iter().flatten() {
            df[w as usize] += 1;
        }
        let total = (bags.len() as f32).ln();
        let idf: Vec<f32> = df
            .iter()
            .map(|&d| {
                if d == 0 {
                    0.0
                } else {
                    (total - (d as f32).ln() - 2.5).max(0.0)
                }
            })
            .collect();
        let sig: Vec<[(usize, f32); NONZERO as usize]> = (0..n as u64)
            .map(|w| {
                let mut x = w.wrapping_add(1).wrapping_mul(0x9E3779B97F4A7C15);
                std::array::from_fn(|_| {
                    x ^= x >> 30;
                    x = x.wrapping_mul(0xBF58476D1CE4E5B9);
                    x ^= x >> 27;
                    x = x.wrapping_add(0x9E3779B97F4A7C15);
                    ((x >> 8) as usize % DIM, if x & 1 == 0 { 1.0 } else { -1.0 })
                })
            })
            .collect();
        let mut vec = vec![0f32; n * DIM];
        let mut sum = [0f32; DIM];
        for b in bags {
            sum.fill(0.0);
            for &w in b {
                for (d, s) in sig[w as usize] {
                    sum[d] += s * idf[w as usize];
                }
            }
            for &w in b {
                let v = &mut vec[w as usize * DIM..][..DIM];
                for (a, s) in v.iter_mut().zip(&sum) {
                    *a += s;
                }
                for (d, s) in sig[w as usize] {
                    v[d] -= s * idf[w as usize];
                }
            }
        }
        // what all words share says nothing about any of them
        let mut mean = vec![0f32; DIM];
        for v in vec.chunks_mut(DIM) {
            unit(v);
            for (m, x) in mean.iter_mut().zip(v.iter()) {
                *m += x / n as f32;
            }
        }
        unit(&mut mean);
        for v in vec.chunks_mut(DIM) {
            let dot: f32 = v.iter().zip(&mean).map(|(a, b)| a * b).sum();
            for (x, m) in v.iter_mut().zip(&mean) {
                *x -= dot * m;
            }
            unit(v);
        }
        Space { idf, vec }
    }
    fn mean(&self, bag: &[u32], skip: u32) -> Vec<f32> {
        let mut out = vec![0f32; DIM];
        for &w in bag.iter().filter(|&&w| w != skip) {
            let v = &self.vec[w as usize * DIM..][..DIM];
            for (a, x) in out.iter_mut().zip(v) {
                *a += x * self.idf[w as usize];
            }
        }
        unit(&mut out);
        out
    }
}
fn unit(v: &mut [f32]) {
    let n = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if n > 0.0 {
        v.iter_mut().for_each(|x| *x /= n);
    }
}

pub struct SenseBag {
    pub key: String,
    bag: Vec<u32>,
    vec: Vec<f32>,
    /// dated, slang or figurative: not what an unmarked modern sentence means by default
    marked: bool,
}

fn sense_text(s: &Sense, without: Option<usize>) -> String {
    let mut t = format!("{} {}", s.text, s.domain.join(" "));
    for (i, x) in s.examples.iter().enumerate() {
        if Some(i) != without {
            t.push(' ');
            t.push_str(&x.text.replace("**", ""));
        }
    }
    t
}

/// The definitions of a lemma, all its homonyms and parts of speech together, and the entries each is under.
pub fn definitions(idx: &Index, senses: &Senses, lemma: &str) -> (Vec<Sense>, Vec<Vec<u32>>) {
    let (mut defs, mut under): (Vec<Sense>, Vec<Vec<u32>>) = Default::default();
    for id in idx.by_lemma(lemma) {
        for s in senses.get(id as usize).into_iter().flat_map(|w| w.senses) {
            if s.kind != "def" {
                continue;
            }
            match defs.iter().position(|d| d.text == s.text) {
                Some(i) => under[i].push(id),
                None => {
                    defs.push(s);
                    under.push(vec![id]);
                }
            }
        }
    }
    (defs, under)
}

pub fn sense_bags(space: &Space, lem: &mut Lemmas, target: u32, defs: &[Sense]) -> Vec<SenseBag> {
    defs.iter()
        .map(|s| sense_bag(space, lem, target, s, None))
        .collect()
}
fn sense_bag(
    space: &Space,
    lem: &mut Lemmas,
    target: u32,
    s: &Sense,
    without: Option<usize>,
) -> SenseBag {
    let bag = lem.bag(&sense_text(s, without));
    SenseBag {
        key: key(&s.text),
        vec: space.mean(&bag, target),
        bag,
        marked: s.figurative || !s.register.is_empty(),
    }
}

/// Best sense and its lead over the next one.
pub fn choose(
    space: &Space,
    senses: &[&SenseBag],
    sent: &[u32],
    target: u32,
    modern: bool,
) -> Option<(usize, f32)> {
    if senses.len() < 2 {
        return (!senses.is_empty()).then_some((0, f32::INFINITY));
    }
    let v = space.mean(sent, target);
    let mut scores: Vec<(f32, usize)> = senses
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let cos: f32 = v.iter().zip(&s.vec).map(|(a, b)| a * b).sum();
            let shared: f32 = sent
                .iter()
                .filter(|w| **w != target && s.bag.binary_search(w).is_ok())
                .map(|&w| space.idf[w as usize])
                .sum();
            let mut x = cos + LESK * shared;
            // the first sense listed is usually the everyday one
            if i == 0 {
                x += FIRST;
            }
            if modern && s.marked {
                x -= MARKED;
            }
            (x, i)
        })
        .collect();
    scores.sort_by(|a, b| b.0.total_cmp(&a.0));
    Some((scores[0].1, scores[0].0 - scores[1].0))
}

/// Leave-one-out test on Wiktionary's own examples, whose sense is known.
pub fn evaluate(idx: &Index, senses: &Senses, space: &Space, lem: &mut Lemmas) -> String {
    let mut seen = HashSet::new();
    let mut got: Vec<(usize, f32, bool)> = Vec::new(); // (chosen sense, lead, right)
    let (mut chance, mut first) = (0f32, 0usize);
    for id in 0..idx.len() as u32 {
        let lemma = idx.rec(id).unwrap().lemma;
        if !seen.insert(norm(lemma)) {
            continue;
        }
        let (defs, _) = definitions(idx, senses, lemma);
        if defs.len() < 2 {
            continue;
        }
        let target = lem.first[id as usize];
        let base = sense_bags(space, lem, target, &defs);
        for (i, d) in defs.iter().enumerate() {
            for (k, x) in d.examples.iter().enumerate() {
                let mut bags: Vec<SenseBag> = Vec::new();
                for (j, b) in base.iter().enumerate() {
                    bags.push(if j == i {
                        sense_bag(space, lem, target, d, Some(k))
                    } else {
                        SenseBag {
                            key: String::new(),
                            bag: b.bag.clone(),
                            vec: b.vec.clone(),
                            marked: b.marked,
                        }
                    });
                }
                let sent = lem.bag(&x.text.replace("**", ""));
                let bags: Vec<&SenseBag> = bags.iter().collect();
                if let Some((best, lead)) = choose(space, &bags, &sent, target, true) {
                    got.push((best, lead, best == i));
                    chance += 1.0 / defs.len() as f32;
                    first += (i == 0) as usize;
                }
            }
        }
    }
    let n = got.len() as f32;
    let mut s = format!(
        "sense test on {n} Wiktionary examples: guessing {:.1} %, always the first sense {:.1} %",
        100.0 * chance / n,
        100.0 * first as f32 / n
    );
    let mut row = |name: &str, f: &dyn Fn(usize, f32) -> bool| {
        let sel: Vec<_> = got.iter().filter(|g| f(g.0, g.1)).collect();
        let right = sel.iter().filter(|g| g.2).count() as f32;
        s += &format!(
            "\n  {name}: {:.1} % right, {:.0} % of examples",
            100.0 * right / sel.len() as f32,
            100.0 * sel.len() as f32 / n
        );
    };
    row("best guess for all", &|_, _| true);
    row("sure", &|i, l| sure(i, l, true));
    row("sure, first sense", &|i, l| i == 0 && sure(i, l, true));
    row("sure, other sense", &|i, l| i > 0 && sure(i, l, true));
    s
}
