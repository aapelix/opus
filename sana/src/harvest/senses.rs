//! Learns to tell which sense of a word a sentence uses, from vectors of
//! words and the examples of Wiktionary.

use std::array::from_fn;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use engine::dict::{Index, WIKT};
use engine::text::{norm, runes, tokens};

use super::grammar::{classes, ln};
use super::old::resolve;
use crate::browse::plain;
use crate::sayings::kotus_pos;
use crate::senses::{Sense, Senses, key};

const DIM: usize = 128;
const EPOCHS: usize = 4;
const CONTEXTS: usize = 5;
const NEGATIVES: usize = 5;
const NEAR: usize = 3;
/// SURE is how likely a sense must be to be chosen.
const SURE: f32 = 0.9;
const SURE_OLD: f32 = 0.93;
/// RARER is held against every sense but the first, and MARKED against
/// figurative and slang ones.
const RARER: f32 = 0.5;
const MARKED: f32 = 0.7;

type Vector = [f32; DIM];
pub type Bag = Vec<u32>;

/// Lemmas gives words as the numbers of their entries, one for each lemma.
pub struct Lemmas<'a> {
	ix: &'a Index,
	first: Vec<u32>,
	kept: RefCell<HashMap<String, Rc<[u32]>>>,
}

fn set(mut v: Bag) -> Bag {
	v.sort_unstable();
	v.dedup();
	v
}

/// split_compound finds the fewest words, of four letters or more, that make w.
pub fn split_compound<'a>(ix: &Index, w: &'a str) -> Vec<&'a str> {
	const LEAST: usize = 4;
	if w.is_empty() || !ix.lookup(w).is_empty() {
		return Vec::new();
	}
	if let Some((_, last)) = w.rsplit_once('-') {
		return match runes(last) {
			0..LEAST => Vec::new(),
			_ if ix.lookup(last).is_empty() => split_compound(ix, last),
			_ => vec![last],
		};
	}
	let at: Vec<usize> = w.char_indices().map(|x| x.0).chain([w.len()]).collect();
	let mut best: Vec<Option<(usize, usize)>> = vec![None; at.len()];
	best[0] = Some((0, 0));
	for i in LEAST..at.len() {
		for k in 0..=i - LEAST {
			if let Some((parts, _)) = best[k]
				&& best[i].is_none_or(|b| parts + 1 < b.0)
				&& !ix.lookup(&w[at[k]..at[i]]).is_empty()
			{
				best[i] = Some((parts + 1, k));
			}
		}
	}
	let mut out = Vec::new();
	let mut i = at.len() - 1;
	while let Some((_, k)) = best[i].filter(|_| i > 0) {
		out.push(&w[at[k]..at[i]]);
		i = k;
	}
	out.reverse();
	out
}

impl<'a> Lemmas<'a> {
	pub fn new(ix: &'a Index) -> Lemmas<'a> {
		let mut by = HashMap::new();
		let first = (0..ix.n as u32).map(|id| *by.entry(norm(ix.rec(id).unwrap().lemma)).or_insert(id)).collect();
		Lemmas { ix, first, kept: Default::default() }
	}

	fn of(&self, w: &str) -> Rc<[u32]> {
		if let Some(v) = self.kept.borrow().get(w) {
			return v.clone();
		}
		let mut ids = resolve(self.ix, w);
		if ids.is_empty() {
			ids = split_compound(self.ix, w).into_iter().flat_map(|p| self.ix.lookup(p)).collect();
		}
		let v = set(ids.iter().map(|&id| self.first[id as usize]).collect());
		let v: Rc<[u32]> = if v.len() > 4 { Rc::new([]) } else { v.into() };
		self.kept.borrow_mut().insert(w.to_string(), v.clone());
		v
	}

	pub fn bag(&self, text: &str) -> Bag {
		set(tokens(text).flat_map(|t| self.of(&t).to_vec()).collect())
	}

	/// near is the bag of the words next to target.
	fn near(&self, target: u32, text: &str) -> Bag {
		let ids: Vec<_> = tokens(text).map(|t| self.of(&t)).collect();
		let Some(at) = ids.iter().position(|v| v.contains(&target)) else { return Bag::new() };
		let some = &ids[at.saturating_sub(NEAR)..(at + NEAR + 1).min(ids.len())];
		set(some.iter().flat_map(|v| v.iter().copied()).filter(|&w| w != target).collect())
	}
}

struct Random(u64);

impl Random {
	fn next(&mut self) -> u64 {
		self.0 ^= self.0 << 13;
		self.0 ^= self.0 >> 7;
		self.0 ^= self.0 << 17;
		self.0.wrapping_mul(0x2545_f491_4f6c_dd1d) >> 32
	}
	fn below(&mut self, n: usize) -> usize {
		((self.next() * n as u64) >> 32) as usize
	}
	fn unit(&mut self) -> f32 {
		self.next() as f32 / 4_294_967_296.0
	}
}

fn dot(a: &Vector, b: &Vector) -> f32 {
	let mut s = [0.0; 8];
	for (a, b) in a.as_chunks::<8>().0.iter().zip(b.as_chunks::<8>().0) {
		s = from_fn(|i| s[i] + a[i] * b[i]);
	}
	s.iter().sum()
}

fn exp(x: f32) -> f32 {
	(x as f64).exp() as f32
}

fn sigmoid(x: f32) -> f32 {
	1.0 / (1.0 + exp(-x))
}

fn unit(v: &mut Vector) {
	let n = v.iter().map(|x| x * x).sum::<f32>().sqrt();
	if n > 0.0 {
		v.iter_mut().for_each(|x| *x /= n);
	}
}

/// Space has a vector for each word, and how rare it is.
pub struct Space {
	rare: Vec<f32>,
	of: Vec<Vector>,
}

impl Space {
	/// train makes words that share sentences point the same way.
	pub fn train(n: usize, bags: &[&[u32]]) -> Space {
		let mut df = vec![0f32; n];
		bags.iter().copied().flatten().for_each(|&w| df[w as usize] += 1.0);
		let pow75 = |d: f32| (d as f64).powf(0.75) as f32;
		let total = ln(bags.len() as f32);
		let rare = df.iter().map(|&d| if d > 0.0 { (total - ln(d) - 2.5).max(0.0) } else { 0.0 }).collect();
		let sum: f32 = df.iter().sum();
		let smooth: f32 = df.iter().map(|&d| pow75(d)).sum();
		let keep: Vec<f32> = df.iter().map(|d| (1e-4 * sum / d.max(1.0)).sqrt().min(1.0)).collect();
		let share = |d: f32| (pow75(d) / smooth * 4e6).ceil() as usize;
		let noise: Vec<u32> = df.iter().enumerate().flat_map(|(w, &d)| std::iter::repeat_n(w as u32, share(d))).collect();
		let mut r = Random(0x9e37_79b9_7f4a_7c15);
		let mut of: Vec<Vector> = (0..n).map(|_| from_fn(|_| (r.unit() - 0.5) / DIM as f32)).collect();
		let mut out = vec![[0f32; DIM]; n];
		let steps = (EPOCHS * bags.len()) as f32;
		let mut left = Vec::new();
		for (i, b) in (0..EPOCHS).flat_map(|_| bags).enumerate() {
			let rate = 0.03 * (1.0 - i as f32 / steps).max(0.01);
			left.clear();
			left.extend(b.iter().map(|&w| w as usize).filter(|&w| r.unit() < keep[w]));
			for x in 0..left.len() {
				let v = &mut of[left[x]];
				for _ in 0..CONTEXTS.min(left.len() - 1) {
					let y = r.below(left.len() - 1);
					let y = left[y + (y >= x) as usize];
					let mut step = [0.0; DIM];
					for k in 0..=NEGATIVES {
						let w = if k == 0 { y } else { noise[r.below(noise.len())] as usize };
						if k > 0 && w == y {
							continue;
						}
						let o = &mut out[w];
						let g = rate * ((k == 0) as u8 as f32 - sigmoid(dot(v, o)));
						for d in 0..DIM {
							step[d] += g * o[d];
							o[d] += g * v[d];
						}
					}
					v.iter_mut().zip(step).for_each(|(v, s)| *v += s);
				}
			}
		}
		// What all words have in common tells nothing.
		let mut mean = [0.0; DIM];
		for (v, d) in of.iter_mut().zip(&df) {
			unit(v);
			if *d < 3.0 {
				*v = [0.0; DIM];
			}
			mean.iter_mut().zip(&*v).for_each(|(m, x)| *m += x / n as f32);
		}
		unit(&mut mean);
		for v in &mut of {
			let d = dot(v, &mean);
			v.iter_mut().zip(mean).for_each(|(x, m)| *x -= d * m);
			unit(v);
		}
		Space { rare, of }
	}

	/// tells is true of words rare enough to tell of what a text is about.
	pub fn tells(&self, w: u32) -> bool {
		self.rare[w as usize] > 2.0
	}

	fn mean(&self, bag: &[u32], skip: u32) -> Vector {
		let mut out = [0.0; DIM];
		for &w in bag.iter().filter(|&&w| w != skip) {
			let f = self.rare[w as usize];
			out.iter_mut().zip(&self.of[w as usize]).for_each(|(o, x)| *o += x * f);
		}
		unit(&mut out);
		out
	}
}

/// Def is a definition, the entries it is under and what it can be.
pub struct Def<'a> {
	pub sense: &'a Sense,
	pub under: Vec<u32>,
	pub classes: u8,
}

pub fn definitions<'a>(ix: &Index, senses: &'a Senses, lemma: &str) -> Vec<Def<'a>> {
	let mut defs: Vec<Def> = Vec::new();
	for id in ix.by_lemma(lemma) {
		let entry = classes(ix.rec(id).unwrap().pos);
		for w in &senses[id as usize] {
			let own = classes(kotus_pos(&w.pos));
			let classes = [own & entry, own, entry].into_iter().find(|&c| c != 0).unwrap_or(0);
			for sense in w.senses.iter().filter(|s| s.kind == "def") {
				match defs.iter_mut().find(|d| d.sense.text == sense.text) {
					Some(d) => {
						d.under.push(id);
						d.classes |= classes;
					}
					None => defs.push(Def { sense, under: vec![id], classes }),
				}
			}
		}
	}
	defs
}

/// Meaning is what a sense is compared by.
#[derive(Clone)]
pub struct Meaning {
	pub key: String,
	gloss: Bag,
	examples: Bag,
	all_vec: Vector,
	gloss_vec: Vector,
	examples_vec: Vector,
	marked: bool,
}

/// Context is the words of a text, and those next to the word looked at.
pub struct Context {
	bag: Bag,
	vec: Vector,
	near: Vector,
}

/// Judge has what is needed to compare texts with senses.
pub struct Judge<'a> {
	pub space: &'a Space,
	pub lemmas: &'a Lemmas<'a>,
}

const N: usize = 7;
type Features = [f32; N];

struct Known {
	lemma: u32,
	x: Vec<Features>,
	right: usize,
}

impl Judge<'_> {
	pub fn context(&self, target: u32, text: &str) -> Context {
		let bag = self.lemmas.bag(text);
		Context { vec: self.space.mean(&bag, target), near: self.space.mean(&self.lemmas.near(target, text), target), bag }
	}

	pub fn context_of(&self, target: u32, bag: Bag) -> Context {
		let vec = self.space.mean(&bag, target);
		Context { bag: set(bag), vec, near: vec }
	}

	/// meaning leaves out the example that is to be guessed.
	pub fn meaning(&self, target: u32, s: &Sense, without: Option<usize>) -> Meaning {
		let gloss = self.lemmas.bag(&[&s.text, " ", &s.domain.join(" ")].concat());
		let out = without.and_then(|i| s.examples.get(i)).map(|x| &x.text);
		let examples = s.examples.iter().filter(|x| Some(&x.text) != out).flat_map(|x| self.lemmas.bag(&plain(&x.text)));
		let examples = set(examples.collect());
		let all = set([&gloss[..], &examples].concat());
		Meaning {
			key: key(&s.text),
			all_vec: self.space.mean(&all, target),
			gloss_vec: self.space.mean(&gloss, target),
			examples_vec: self.space.mean(&examples, target),
			marked: s.figurative || !s.register.is_empty(),
			gloss,
			examples,
		}
	}

	fn features(&self, c: &Context, m: &Meaning, target: u32) -> Features {
		let s = self.space;
		let shared = |own: &Bag| {
			let both = c.bag.iter().filter(|&&w| w != target && own.binary_search(&w).is_ok());
			both.fold(0.0, |sum: f32, &w| sum + s.rare[w as usize]).min(15.0)
		};
		let telling = |w: &&u32| **w != target && s.tells(**w);
		let own: Vec<_> = m.gloss.iter().chain(&m.examples).filter(telling).map(|&w| &s.of[w as usize]).collect();
		let like = |w: &u32| own.iter().fold(0.0, |best: f32, x| best.max(dot(&s.of[*w as usize], x)));
		let mut like: Vec<f32> = c.bag.iter().filter(telling).map(like).collect();
		like.sort_by(|a, b| b.total_cmp(a));
		[
			dot(&c.vec, &m.all_vec),
			dot(&c.vec, &m.gloss_vec),
			dot(&c.vec, &m.examples_vec),
			dot(&c.near, &m.all_vec),
			shared(&m.gloss) / 10.0,
			shared(&m.examples) / 10.0,
			like.iter().take(3).fold(0.0, |a, b| a + b) / 3.0,
		]
	}

	/// known has the examples of Wiktionary, whose sense is known.
	fn known(&self, senses: &Senses) -> Vec<Known> {
		let ix = self.lemmas.ix;
		let (mut done, mut out) = (HashSet::new(), Vec::new());
		for id in 0..ix.n as u32 {
			let r = ix.rec(id).unwrap();
			if !done.insert(norm(r.lemma)) || r.source > WIKT {
				continue;
			}
			let defs = definitions(ix, senses, r.lemma);
			if defs.len() < 2 {
				continue;
			}
			// The others leave one out too, so that the right one does not
			// stand out by having fewer.
			let mut all: Vec<_> = defs.iter().map(|d| self.meaning(id, d.sense, Some(d.sense.examples.len() / 2))).collect();
			for (right, d) in defs.iter().enumerate() {
				let own = all[right].clone();
				for (k, x) in d.sense.examples.iter().enumerate() {
					all[right] = self.meaning(id, d.sense, Some(k));
					let c = self.context(id, &plain(&x.text));
					out.push(Known { lemma: id, x: all.iter().map(|m| self.features(&c, m, id)).collect(), right });
				}
				all[right] = own;
			}
		}
		out
	}
}

/// Model weighs the features, and then how far to trust the best guess.
pub struct Model {
	weights: Features,
	trust: Features,
}

fn weigh(a: &Features, b: &Features) -> f32 {
	a.iter().zip(b).fold(0.0, |s, (a, b)| s + a * b)
}

fn chances(w: &Features, x: &[Features], against: &[f32]) -> Vec<f32> {
	let mut s: Vec<f32> = x.iter().enumerate().map(|(i, f)| weigh(f, w) - against.get(i).unwrap_or(&0.0)).collect();
	let top = s.iter().copied().fold(f32::MIN, f32::max);
	s.iter_mut().for_each(|v| *v = exp(*v - top));
	let sum: f32 = s.iter().sum();
	s.iter_mut().for_each(|v| *v /= sum);
	s
}

/// guess gives the likeliest sense and what tells how sure it is.
fn guess(w: &Features, x: &[Features], against: &[f32]) -> (usize, Features) {
	let p = chances(w, x, against);
	let i = (0..p.len()).fold(0, |i, j| if p[j] >= p[i] { j } else { i });
	let next = p.iter().enumerate().filter(|x| x.0 != i).fold(1e-6, |n: f32, x| n.max(*x.1));
	(i, [1.0, ln(p[i] / next).min(8.0), p[i], x[i][0], x[i][4] + x[i][5], x[i][6], ln(p.len() as f32)])
}

/// Adam takes steps towards the best weights.
#[derive(Default)]
struct Adam {
	m: Features,
	v: Features,
	left: (f32, f32),
}

impl Adam {
	fn new() -> Adam {
		Adam { left: (1.0, 1.0), ..Adam::default() }
	}
	fn step(&mut self, w: &mut Features, g: &Features) {
		self.left = (self.left.0 * 0.9, self.left.1 * 0.99);
		for d in 0..N {
			self.m[d] = 0.9 * self.m[d] + 0.1 * g[d];
			self.v[d] = 0.99 * self.v[d] + 0.01 * g[d] * g[d];
			let (a, b) = (self.m[d] / (1.0 - self.left.0), self.v[d] / (1.0 - self.left.1));
			w[d] += 0.05 * a / (b.sqrt() + 1e-8);
		}
	}
}

impl Model {
	fn train(known: &[&Known]) -> Model {
		let n = known.len() as f32;
		let (mut weights, mut adam) = (Features::default(), Adam::new());
		for _ in 0..400 {
			let mut g = Features::default();
			for k in known {
				for (j, p) in chances(&weights, &k.x, &[]).into_iter().enumerate() {
					let e = (j == k.right) as u8 as f32 - p;
					(0..N).for_each(|d| g[d] += e * k.x[j][d] / n);
				}
			}
			(0..N).for_each(|d| g[d] -= 1e-4 * weights[d]);
			adam.step(&mut weights, &g);
		}
		let guesses: Vec<_> = known
			.iter()
			.map(|k| {
				let (i, x) = guess(&weights, &k.x, &[]);
				(x, (i == k.right) as u8 as f32)
			})
			.collect();
		let (mut trust, mut adam) = (Features::default(), Adam::new());
		for _ in 0..600 {
			let mut g = Features::default();
			for (x, y) in &guesses {
				let e = y - sigmoid(weigh(x, &trust));
				(0..N).for_each(|d| g[d] += e * x[d] / n);
			}
			adam.step(&mut trust, &g);
		}
		Model { weights, trust }
	}

	/// learn also tests the model on examples it has not seen.
	pub fn learn(judge: &Judge, senses: &Senses) -> (Model, String) {
		const FOLDS: usize = 5;
		let all = judge.known(senses);
		let fold = |k: &Known| (k.lemma.wrapping_mul(2_654_435_761) >> 16) as usize % FOLDS;
		let models =
			crate::files::each(FOLDS + 1, || (), |_, f| Model::train(&all.iter().filter(|k| f == FOLDS || fold(k) != f).collect::<Vec<_>>()));
		let tested: Vec<_> = all
			.iter()
			.map(|k| {
				let (i, p) = models[fold(k)].best(&k.x, &[]);
				(p, i == k.right)
			})
			.collect();
		let n = tested.len() as f32;
		let chance = all.iter().fold(0.0, |s, k| s + 1.0 / k.x.len() as f32);
		let mut report = format!("sense test on {n} Wiktionary examples: guessing {:.1} %", 100.0 * chance / n);
		for (name, least) in [("best guess for all", 0.0), ("sure", SURE), ("sure, old text", SURE_OLD)] {
			let some = tested.iter().filter(|x| x.0 >= least);
			let (count, right) = (some.clone().count() as f32, some.filter(|x| x.1).count() as f32);
			report += &format!("\n  {name}: {:.1} % right, {:.0} % of examples", 100.0 * right / count, 100.0 * count / n);
		}
		(models.into_iter().last().unwrap(), report)
	}

	fn best(&self, x: &[Features], against: &[f32]) -> (usize, f32) {
		let (i, t) = guess(&self.weights, x, against);
		(i, sigmoid(weigh(&t, &self.trust)))
	}

	/// choose gives the sense that c uses, if it is sure. The article that c
	/// is from must not speak against it.
	pub fn choose(&self, judge: &Judge, all: &[&Meaning], c: &Context, article: Option<&Context>, target: u32, modern: bool) -> Option<(usize, f32)> {
		let of = |c: &Context| all.iter().map(|m| judge.features(c, m, target)).collect::<Vec<_>>();
		let x = of(c);
		let against = |(i, m): (usize, &&Meaning)| if i > 0 { RARER } else { 0.0 } + if modern && m.marked { MARKED } else { 0.0 };
		let against: Vec<f32> = all.iter().enumerate().map(against).collect();
		let ((i, p), (j, q)) = (self.best(&x, &against), self.best(&x, &[]));
		let p = p.min(q);
		if i != j || p < if modern { SURE } else { SURE_OLD } {
			return None;
		}
		let fits = |a| chances(&self.weights, &of(a), &[])[i] >= 1.0 / all.len() as f32;
		article.is_none_or(fits).then_some((i, p))
	}
}
