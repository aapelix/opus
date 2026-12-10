//! Which sense of a word does a sentence use? No downloads: everything is learned from the corpus.
//!
//! Each sense is the bag of words in its definition, domain labels and Wiktionary examples. A sentence goes
//! to the sense it resembles most, by shared words (Lesk) and by how similar the words are in meaning. The
//! similarities come from the corpus itself: words that keep the same company get similar vectors. How much
//! each kind of likeness counts, and how far to trust the result, is learned from Wiktionary's examples,
//! whose sense is known. Unless the answer is very likely right, it is "don't know".

use crate::{
    Index, grammar, norm,
    old::resolve,
    senses::{Sense, Senses, kotus_pos},
};
use std::collections::{HashMap, HashSet};

const DIM: usize = 128;
const EPOCHS: usize = 4;
const CONTEXTS: usize = 5;
const NEGATIVES: usize = 5;
const NEAR: usize = 3;
/// A sense is given only if it is at least this likely to be right; `test` shows what that costs and buys.
const SURE: f32 = 0.9;
/// The vectors are mostly Wikipedia's, so they know 19th-century prose less well.
const SURE_OLD: f32 = 0.93;
/// What counts against a sense that is not the first, or is dated, slang or figurative.
const RARER: f32 = 0.5;
const MARKED: f32 = 0.7;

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
    /// Skip-gram with negative sampling; the context of a word is the rest of its sentence.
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
        let sum: f32 = df.iter().map(|&d| d as f32).sum();
        // how often a word takes part: the commonest are mostly skipped
        let keep: Vec<f32> = df
            .iter()
            .map(|&d| (1e-4 * sum / (d as f32).max(1.0)).sqrt().min(1.0))
            .collect();
        let mut noise: Vec<u32> = Vec::new();
        let smooth: f32 = df.iter().map(|&d| (d as f32).powf(0.75)).sum();
        for (w, &d) in df.iter().enumerate() {
            let k = ((d as f32).powf(0.75) / smooth * 4e6).ceil() as usize;
            noise.extend(std::iter::repeat_n(w as u32, k));
        }
        let mut rng = Rng(0x9E3779B97F4A7C15);
        let mut vec: Vec<f32> = (0..n * DIM)
            .map(|_| (rng.unit() - 0.5) / DIM as f32)
            .collect();
        let mut out = vec![0f32; n * DIM];
        let (mut left, mut step) = (Vec::new(), [0f32; DIM]);
        let steps = (EPOCHS * bags.len()) as f32;
        for e in 0..EPOCHS {
            for (i, b) in bags.iter().enumerate() {
                let rate = 0.03 * (1.0 - (e * bags.len() + i) as f32 / steps).max(0.01);
                left.clear();
                left.extend(b.iter().filter(|&&w| rng.unit() < keep[w as usize]));
                if left.len() < 2 {
                    continue;
                }
                for x in 0..left.len() {
                    let v: &mut [f32; DIM] = row(&mut vec, left[x]);
                    for _ in 0..CONTEXTS.min(left.len() - 1) {
                        let mut y = rng.below(left.len() - 1);
                        y += (y >= x) as usize;
                        step.fill(0.0);
                        for k in 0..=NEGATIVES {
                            let (w, label) = match k {
                                0 => (left[y], 1.0),
                                _ => (noise[rng.below(noise.len())], 0.0),
                            };
                            if k > 0 && w == left[y] {
                                continue;
                            }
                            let o: &mut [f32; DIM] = row(&mut out, w);
                            let g = rate * (label - sigmoid(dot(v, o)));
                            for d in 0..DIM {
                                step[d] += g * o[d];
                                o[d] += g * v[d];
                            }
                        }
                        for d in 0..DIM {
                            v[d] += step[d];
                        }
                    }
                }
            }
        }
        // what all words share says nothing about any of them
        let mut mean = vec![0f32; DIM];
        for (w, v) in vec.chunks_mut(DIM).enumerate() {
            unit(v);
            if df[w] < 3 {
                v.fill(0.0); // hardly seen: its vector is noise
            }
            for (m, x) in mean.iter_mut().zip(v.iter()) {
                *m += x / n as f32;
            }
        }
        unit(&mut mean);
        for v in vec.chunks_mut(DIM) {
            let d = dot(v, &mean);
            for (x, m) in v.iter_mut().zip(&mean) {
                *x -= d * m;
            }
            unit(v);
        }
        Space { idf, vec }
    }
    /// Whether a word is rare enough to say anything.
    pub fn tells(&self, w: u32) -> bool {
        self.idf[w as usize] > 2.0
    }
    fn of(&self, w: u32) -> &[f32] {
        &self.vec[w as usize * DIM..][..DIM]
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

/// xorshift: the same harvest twice gives the same file
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 32
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.next() * n as u64) >> 32) as usize
    }
    fn unit(&mut self) -> f32 {
        self.next() as f32 / 4294967296.0
    }
}
fn row(m: &mut [f32], w: u32) -> &mut [f32; DIM] {
    (&mut m[w as usize * DIM..][..DIM]).try_into().unwrap()
}
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut s = [0f32; 8];
    for (x, y) in a.chunks_exact(8).zip(b.chunks_exact(8)) {
        for i in 0..8 {
            s[i] += x[i] * y[i];
        }
    }
    s.iter().sum()
}
fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + (-x).exp())
}
fn unit(v: &mut [f32]) {
    let n = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if n > 0.0 {
        v.iter_mut().for_each(|x| *x /= n);
    }
}

/// A definition, the entries it is under, and the parts of speech (`grammar` classes) it can be of.
pub struct Def {
    pub sense: Sense,
    pub under: Vec<u32>,
    pub classes: u8,
}
/// The definitions of a lemma, all its homonyms and parts of speech together.
pub fn definitions(idx: &Index, senses: &Senses, lemma: &str) -> Vec<Def> {
    let mut defs: Vec<Def> = Vec::new();
    for id in idx.by_lemma(lemma) {
        let entry = grammar::classes(idx.rec(id).map_or(0, |r| r.pos));
        for w in senses.get(id as usize) {
            let own = grammar::classes(kotus_pos(&w.pos));
            let classes = match own & entry {
                0 if own != 0 => own,
                0 => entry,
                both => both,
            };
            for s in w.senses.into_iter().filter(|s| s.kind == "def") {
                match defs.iter_mut().find(|d| d.sense.text == s.text) {
                    Some(d) => {
                        d.under.push(id);
                        d.classes |= classes;
                    }
                    None => defs.push(Def {
                        sense: s,
                        under: vec![id],
                        classes,
                    }),
                }
            }
        }
    }
    defs
}

/// A sense as the model sees it.
#[derive(Clone)]
pub struct SenseBag {
    pub key: String,
    gloss: Vec<u32>,
    examples: Vec<u32>,
    vec: Vec<f32>,
    gloss_vec: Vec<f32>,
    examples_vec: Vec<f32>,
    /// dated, slang or figurative: not what an unmarked sentence means by default
    marked: bool,
}

/// A sentence as the model sees it.
pub struct Context {
    bag: Vec<u32>,
    vec: Vec<f32>,
    /// of the words within `NEAR` of the word itself
    near_vec: Vec<f32>,
}
impl Context {
    pub fn new(space: &Space, lem: &mut Lemmas, target: u32, text: &str) -> Context {
        let bag = lem.bag(text);
        let near = near(lem, target, text);
        Context {
            vec: space.mean(&bag, target),
            near_vec: space.mean(&near, target),
            bag,
        }
    }
    /// A whole article, as the background of each sentence in it.
    pub fn of_bag(space: &Space, target: u32, bag: Vec<u32>) -> Context {
        let vec = space.mean(&bag, target);
        Context {
            near_vec: vec.clone(),
            vec,
            bag,
        }
    }
}
fn near(lem: &mut Lemmas, target: u32, text: &str) -> Vec<u32> {
    let toks: Vec<Vec<u32>> = tokens(text).iter().map(|t| lem.of(t).to_vec()).collect();
    let Some(at) = toks.iter().position(|t| t.contains(&target)) else {
        return vec![];
    };
    let mut out: Vec<u32> = toks[at.saturating_sub(NEAR)..(at + NEAR + 1).min(toks.len())]
        .concat()
        .into_iter()
        .filter(|&w| w != target)
        .collect();
    out.sort_unstable();
    out.dedup();
    out
}

pub fn sense_bags(space: &Space, lem: &mut Lemmas, target: u32, defs: &[Def]) -> Vec<SenseBag> {
    defs.iter()
        .map(|s| sense_bag(space, lem, target, &s.sense, None))
        .collect()
}
fn sense_bag(
    space: &Space,
    lem: &mut Lemmas,
    target: u32,
    s: &Sense,
    without: Option<usize>,
) -> SenseBag {
    let gloss = lem.bag(&format!("{} {}", s.text, s.domain.join(" ")));
    let mut examples = Vec::new();
    for (i, x) in s.examples.iter().enumerate() {
        // the same quotation is sometimes given twice
        if without.is_none_or(|k| k != i && s.examples[k].text != x.text) {
            examples.extend(lem.bag(&x.text.replace("**", "")));
        }
    }
    examples.sort_unstable();
    examples.dedup();
    let mut all = [&gloss[..], &examples[..]].concat();
    all.sort_unstable();
    all.dedup();
    SenseBag {
        key: key(&s.text),
        vec: space.mean(&all, target),
        gloss_vec: space.mean(&gloss, target),
        examples_vec: space.mean(&examples, target),
        gloss,
        examples,
        marked: s.figurative || !s.register.is_empty(),
    }
}

const F: usize = 7;
fn features(space: &Space, c: &Context, s: &SenseBag, target: u32) -> [f32; F] {
    let shared = |a: &[u32], b: &[u32]| -> f32 {
        a.iter()
            .filter(|w| **w != target && b.binary_search(w).is_ok())
            .map(|&w| space.idf[w as usize])
            .sum::<f32>()
            .min(15.0)
    };
    // the best word for word likeness: one telling word in a long sentence drowns in the mean
    let telling = |w: &&u32| **w != target && space.tells(**w);
    let mut like: Vec<f32> = Vec::new();
    for &w in c.bag.iter().filter(telling) {
        let own = s.gloss.iter().chain(&s.examples).filter(telling);
        like.push(
            own.map(|&x| dot(space.of(w), space.of(x)))
                .fold(0.0, f32::max),
        );
    }
    like.sort_by(|a, b| b.total_cmp(a));
    [
        dot(&c.vec, &s.vec),
        dot(&c.vec, &s.gloss_vec),
        dot(&c.vec, &s.examples_vec),
        dot(&c.near_vec, &s.vec),
        shared(&c.bag, &s.gloss) / 10.0,
        shared(&c.bag, &s.examples) / 10.0,
        like.iter().take(3).sum::<f32>() / 3.0,
    ]
}

/// One sentence with a known sense: the features of each candidate, and which is right.
struct Known {
    lemma: u32,
    x: Vec<[f32; F]>,
    right: usize,
}

const G: usize = 7;
#[derive(Clone, Copy)]
pub struct Model {
    /// how much each feature speaks for a sense
    w: [f32; F],
    /// how far the best sense is to be trusted
    g: [f32; G],
}
/// How likely each sense is; `against` is what counts against each beforehand.
fn probs(w: &[f32; F], x: &[[f32; F]], against: &[f32]) -> Vec<f32> {
    let s: Vec<f32> = x
        .iter()
        .enumerate()
        .map(|(i, f)| {
            f.iter().zip(w).map(|(a, b)| a * b).sum::<f32>() - against.get(i).unwrap_or(&0.0)
        })
        .collect();
    let top = s.iter().copied().fold(f32::MIN, f32::max);
    let e: Vec<f32> = s.iter().map(|v| (v - top).exp()).collect();
    let sum: f32 = e.iter().sum();
    e.iter().map(|v| v / sum).collect()
}
impl Model {
    /// Best sense, and how likely it is right.
    fn best(&self, x: &[[f32; F]], against: &[f32]) -> (usize, f32) {
        let (i, t) = trust(&self.w, x, against);
        (i, sigmoid(t.iter().zip(&self.g).map(|(a, b)| a * b).sum()))
    }
    /// The sense a sentence surely uses, and how surely. `article` is what the rest of the article is about.
    pub fn choose(
        &self,
        space: &Space,
        senses: &[&SenseBag],
        c: &Context,
        article: Option<&Context>,
        target: u32,
        modern: bool,
    ) -> Option<(usize, f32)> {
        if senses.len() < 2 {
            return (!senses.is_empty()).then_some((0, f32::INFINITY));
        }
        let of = |c: &Context| -> Vec<[f32; F]> {
            senses
                .iter()
                .map(|s| features(space, c, s, target))
                .collect()
        };
        let x = of(c);
        // the first sense listed is usually the everyday one
        let against: Vec<f32> = senses
            .iter()
            .enumerate()
            .map(|(i, s)| RARER * (i > 0) as u8 as f32 + MARKED * (modern && s.marked) as u8 as f32)
            .collect();
        let (i, p) = self.best(&x, &against);
        // but being listed first does not make it sure
        let (j, q) = self.best(&x, &[]);
        let p = p.min(q);
        if i != j || p < if modern { SURE } else { SURE_OLD } {
            return None;
        }
        if let Some(a) = article
            && probs(&self.w, &of(a), &[])[i] < 1.0 / senses.len() as f32
        {
            return None;
        }
        Some((i, p))
    }
    fn train(known: &[&Known]) -> Model {
        let n = known.len() as f32;
        let mut w = [0f32; F];
        let (mut m, mut v) = ([0f32; F], [0f32; F]);
        for t in 1..=400 {
            let mut g = [0f32; F];
            for k in known {
                for (j, (p, x)) in probs(&w, &k.x, &[]).iter().zip(&k.x).enumerate() {
                    let e = (j == k.right) as u8 as f32 - p;
                    for d in 0..F {
                        g[d] += e * x[d] / n;
                    }
                }
            }
            for d in 0..F {
                g[d] -= 1e-4 * w[d];
            }
            adam(&mut w, &g, &mut m, &mut v, t);
        }
        let ts: Vec<([f32; G], f32)> = known
            .iter()
            .map(|k| {
                let (i, t) = trust(&w, &k.x, &[]);
                (t, (i == k.right) as u8 as f32)
            })
            .collect();
        let mut g = [0f32; G];
        let (mut m, mut v) = ([0f32; G], [0f32; G]);
        for t in 1..=600 {
            let mut d = [0f32; G];
            for (x, y) in &ts {
                let e = y - sigmoid(x.iter().zip(&g).map(|(a, b)| a * b).sum());
                for i in 0..G {
                    d[i] += e * x[i] / n;
                }
            }
            adam(&mut g, &d, &mut m, &mut v, t);
        }
        Model { w, g }
    }
}
/// Best sense, and what tells whether to believe it.
fn trust(w: &[f32; F], x: &[[f32; F]], against: &[f32]) -> (usize, [f32; G]) {
    let p = probs(w, x, against);
    let i = (0..p.len()).max_by(|&a, &b| p[a].total_cmp(&p[b])).unwrap();
    let next = (0..p.len())
        .filter(|&j| j != i)
        .map(|j| p[j])
        .fold(1e-6, f32::max);
    (
        i,
        [
            1.0,
            (p[i] / next).ln().min(8.0),
            p[i],
            x[i][0],
            x[i][4] + x[i][5],
            x[i][6],
            (p.len() as f32).ln(),
        ],
    )
}
fn adam<const N: usize>(
    w: &mut [f32; N],
    g: &[f32; N],
    m: &mut [f32; N],
    v: &mut [f32; N],
    t: i32,
) {
    for d in 0..N {
        m[d] = 0.9 * m[d] + 0.1 * g[d];
        v[d] = 0.99 * v[d] + 0.01 * g[d] * g[d];
        let (a, b) = (
            m[d] / (1.0 - 0.9f32.powi(t)),
            v[d] / (1.0 - 0.99f32.powi(t)),
        );
        w[d] += 0.05 * a / (b.sqrt() + 1e-8);
    }
}

/// Wiktionary's own examples, each with its own words taken out of its sense.
fn known(idx: &Index, senses: &Senses, space: &Space, lem: &mut Lemmas) -> Vec<Known> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for id in 0..idx.len() as u32 {
        let r = idx.rec(id).unwrap();
        let lemma = r.lemma;
        // the old and dialect dictionaries' examples are dialect transcriptions and old spelling,
        // and many of their senses are examples without a definition: they teach the model nothing
        if !seen.insert(norm(lemma)) || matches!(r.source, crate::parse::VKS | crate::parse::SMS) {
            continue;
        }
        let defs = definitions(idx, senses, lemma);
        if defs.len() < 2 {
            continue;
        }
        let target = lem.first[id as usize];
        // every sense loses an example, not only the right one, or the model would learn to prefer those
        // with few
        let base: Vec<SenseBag> = defs
            .iter()
            .map(|d| {
                sense_bag(
                    space,
                    lem,
                    target,
                    &d.sense,
                    Some(d.sense.examples.len() / 2),
                )
            })
            .collect();
        for (i, d) in defs.iter().enumerate() {
            for (k, x) in d.sense.examples.iter().enumerate() {
                let mut bags = base.clone();
                bags[i] = sense_bag(space, lem, target, &d.sense, Some(k));
                let c = Context::new(space, lem, target, &x.text.replace("**", ""));
                out.push(Known {
                    lemma: target,
                    x: bags
                        .iter()
                        .map(|b| features(space, &c, b, target))
                        .collect(),
                    right: i,
                });
            }
        }
    }
    out
}

/// The model, and how it does on words it was not trained on.
pub fn learn(idx: &Index, senses: &Senses, space: &Space, lem: &mut Lemmas) -> (Model, String) {
    const FOLDS: u32 = 5;
    let ks = known(idx, senses, space, lem);
    let fold = |k: &Known| (k.lemma.wrapping_mul(2654435761) >> 16) % FOLDS;
    let mut got: Vec<(f32, bool)> = Vec::new();
    for f in 0..FOLDS {
        let train: Vec<&Known> = ks.iter().filter(|k| fold(k) != f).collect();
        let m = Model::train(&train);
        for k in ks.iter().filter(|k| fold(k) == f) {
            let (i, p) = m.best(&k.x, &[]);
            got.push((p, i == k.right));
        }
    }
    let n = got.len() as f32;
    let chance: f32 = ks.iter().map(|k| 1.0 / k.x.len() as f32).sum();
    let mut s = format!(
        "sense test on {n} Wiktionary examples: guessing {:.1} %",
        100.0 * chance / n
    );
    for (name, least) in [
        ("best guess for all", 0.0),
        ("sure", SURE),
        ("sure, old text", SURE_OLD),
    ] {
        let sel: Vec<_> = got.iter().filter(|g| g.0 >= least).collect();
        s += &format!(
            "\n  {name}: {:.1} % right, {:.0} % of examples",
            100.0 * sel.iter().filter(|g| g.1).count() as f32 / sel.len() as f32,
            100.0 * sel.len() as f32 / n
        );
    }
    (Model::train(&ks.iter().collect::<Vec<_>>()), s)
}
