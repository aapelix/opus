//! What the games are drawn from.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use engine::dict::{Index, KOTUS};
use engine::text::{is_word, norm, runes, starts_upper, strip, take, tokens};

use super::{CYCLES, potential};
use crate::browse::{BOOK, LAW, PARLIAMENT, PROVERB, TATOEBA, WIKIPEDIA, kind_of, plain};
use crate::examples::{Ex, Examples};
use crate::files::{Dict, chunks, digest, each};
use crate::senses::{Senses, Wikt};
use crate::stats::{ALPHABET, Modern};
use crate::words::is_slot;

/// A word this many times in the examples is one that everyone knows.
const COMMON: usize = 150;
/// A word this many times in the examples is one that most know.
const KNOWN: usize = 15;
/// PARTS is how many compounds a shared part is asked with.
pub const PARTS: usize = 4;

/// GRIM are the starts of words that don't suit a game.
const GRIM: [&str; 52] = [
	"abort",
	"ampu",
	"helvet",
	"hirte",
	"hitler",
	"holokaus",
	"homo",
	"insest",
	"juutal",
	"kidut",
	"kulli",
	"kuol",
	"kusi",
	"mulk",
	"mustalai",
	"natsi",
	"neeker",
	"orja",
	"pedof",
	"penis",
	"perkele",
	"perse",
	"pillu",
	"piru",
	"rotu",
	"ruumi",
	"ryss",
	"saatan",
	"seks",
	"surma",
	"syöpä",
	"syövä",
	"yhdyn",
	"masturb",
	"prostit",
	"emätin",
	"emätt",
	"vagin",
	"siitos",
	"siitt",
	"sukupuol",
	"sukuel",
	"klitor",
	"kiihot",
	"käsiseks",
	"kives",
	"keskitysleir",
	"tapet",
	"tappa",
	"tappo",
	"teloit",
	"terror",
];
/// FOUL are parts that a word may not have even in the middle.
const FOUL: [&str; 10] = ["huora", "huori", "itsemur", "itsetyyd", "murha", "pask", "porno", "raisk", "vittu", "väkival"];

pub fn grim(text: &str) -> bool {
	tokens(text).any(|w| GRIM.iter().any(|g| w.starts_with(g)) || FOUL.iter().any(|f| w.contains(f)))
}

/// Word is a word of today's Finnish.
pub struct Word {
	pub lemma: &'static str,
	pub pos: u16,
	/// n is how many times the examples have it, in any form.
	n: usize,
	pub meaning: Option<String>,
	pub synonyms: Vec<String>,
}

/// Any is a word that a hive takes.
pub struct Any {
	pub word: String,
	pub letters: u32,
	pub known: bool,
}

pub struct Quote<'a> {
	pub text: String,
	pub ex: &'a Ex,
	pub kind: usize,
}

/// Doubt is a sentence and the ways to say it in the potential mood.
pub struct Doubt {
	pub text: String,
	pub said: Vec<String>,
	pub source: String,
	pub url: String,
}

pub struct Saying {
	pub phrase: String,
	pub gloss: String,
	pub proverb: bool,
}

/// Compound is a part that many compounds share, and their other parts.
pub struct Compound {
	pub part: &'static str,
	pub first: bool,
	pub rest: Vec<&'static str>,
}

/// Partners gives the other parts of a part's compounds, when it is their
/// first part and when it is the last.
type Partners = HashMap<(&'static str, bool), BTreeSet<&'static str>>;

pub struct Pools<'a> {
	words: Vec<Word>,
	pub all: Vec<Any>,
	pub quotes: Vec<Quote<'a>>,
	/// gaps have the text with stars, to know which word to leave out.
	pub gaps: Vec<Quote<'a>>,
	pub doubts: Vec<Doubt>,
	pub sayings: Vec<Saying>,
	pub compounds: Vec<Compound>,
	pairs: Vec<u64>,
	seen: Vec<String>,
}

pub fn mix(n: u64) -> u64 {
	let n = (n ^ n >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
	let n = (n ^ n >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
	n ^ n >> 31
}

/// Day is what a day's game is drawn by.
#[derive(Clone, Copy)]
pub struct Day {
	pub seed: u64,
	pub mode: u64,
	/// cycle is how many times the mode has come before.
	pub cycle: u64,
}

fn hash(seed: u64, key: impl AsRef<str>) -> u64 {
	mix(seed ^ digest(key.as_ref().as_bytes()))
}

/// draw puts items in an order that comes from the seed and their keys.
pub fn draw<'a, T, K: AsRef<str>>(items: impl IntoIterator<Item = &'a T>, seed: u64, key: impl Fn(&'a T) -> K) -> Vec<&'a T> {
	let mut out: Vec<_> = items.into_iter().collect();
	out.sort_by_cached_key(|x| hash(seed, key(x)));
	out
}

/// deal is draw, but each item has a cycle when it comes first, so that it
/// does not come again soon. When the data changes a little, most days keep
/// their game.
pub fn deal<'a, T, K: AsRef<str>>(items: impl IntoIterator<Item = &'a T>, day: Day, key: impl Fn(&'a T) -> K) -> Vec<&'a T> {
	let mut out: Vec<_> = items.into_iter().collect();
	out.sort_by_cached_key(|x| (hash(mix(day.mode + 1), key(x)) % CYCLES != day.cycle, hash(day.seed, key(x))));
	out
}

pub fn letter_set(w: &str) -> u32 {
	w.chars().fold(0, |set, c| set | 1 << ALPHABET.chars().position(|a| a == c).unwrap_or(31))
}

/// counts tells how many times the examples have each entry, in any form. A
/// form of many entries counts for the one that has the most of its own.
fn counts(dict: Dict, ex: &Examples) -> Vec<usize> {
	let some = chunks(&ex.all);
	let count = |ix: &mut Index, i: usize| {
		let mut forms: HashMap<String, usize> = HashMap::new();
		for w in some[i].iter().flat_map(|x| x.text.split(|c| !is_word(c))).filter(|w| !w.is_empty()).map(norm) {
			match forms.get_mut(&*w) {
				Some(n) => *n += 1,
				None => _ = forms.insert(w.into_owned(), 1),
			}
		}
		forms.into_iter().map(|(w, n)| (ix.lookup(&w), n)).collect::<Vec<_>>()
	};
	let ix = dict.index();
	let lemma = |id: u32| ix.rec(id).map(|r| r.lemma);
	let all = each(some.len(), || dict.index(), count).into_iter().flatten();
	let (own, shared): (Vec<_>, Vec<_>) = all.partition(|(ids, _)| ids.iter().all(|&id| lemma(id) == lemma(ids[0])));
	let mut sure = vec![0; ix.n];
	for (id, n) in own.iter().flat_map(|(ids, n)| ids.iter().map(move |id| (id, n))) {
		sure[*id as usize] += n;
	}
	let mut out = sure.clone();
	for (ids, n) in shared {
		let most = ids.iter().map(|&id| sure[id as usize]).max();
		ids.iter().filter(|&&id| Some(sure[id as usize]) == most).for_each(|&id| out[id as usize] += n);
	}
	out
}

/// pairs has every two words that stand side by side in the examples.
fn pairs(ex: &Examples) -> Vec<u64> {
	let some = chunks(&ex.all);
	let of = |_: &mut (), i: usize| {
		let mut out = Vec::new();
		for x in some[i] {
			let words: Vec<_> = tokens(&x.text).collect();
			out.extend(words.windows(2).map(|w| pair(&w[0], &w[1])));
		}
		out
	};
	let mut out: Vec<u64> = each(some.len(), || (), of).into_iter().flatten().collect();
	out.sort_unstable();
	out.dedup();
	out
}

/// seen has every word of the examples, in order.
fn seen(ex: &Examples) -> Vec<String> {
	let some = chunks(&ex.all);
	let of = |_: &mut (), i: usize| some[i].iter().flat_map(|x| tokens(&x.text)).map(|w| w.into_owned()).collect::<BTreeSet<_>>();
	each(some.len(), || (), of).into_iter().flatten().collect::<BTreeSet<_>>().into_iter().collect()
}

fn pair(a: &str, b: &str) -> u64 {
	digest([a, " ", b].concat().as_bytes())
}

/// spelled writes out the short forms of the dictionary.
fn spelled(text: &str) -> String {
	const SHORT: [(&str, &str); 5] = [("t.", "tai"), ("yl.", "yleensä"), ("us.", "usein"), ("vars.", "varsinkin"), ("erit.", "erityisesti")];
	let full = |w: &str| {
		let bare = w.trim_start_matches('(');
		let long = SHORT.iter().find(|s| s.0 == bare).map_or(bare, |s| s.1);
		[&w[..w.len() - bare.len()], long].concat()
	};
	text.split(' ').map(full).collect::<Vec<_>>().join(" ")
}

/// meaning gives the first definition, if it is short and does not give the
/// word away.
fn meaning(lemma: &str, cut: usize, ws: &[Wikt]) -> Option<String> {
	let s = ws.iter().filter(|w| w.source.is_none()).flat_map(|w| &w.senses).find(|s| s.kind == "def" && !s.text.is_empty())?;
	let text = spelled(s.text.trim_end_matches('.'));
	let begins = |part: &str| runes(part) > 2 && tokens(&text).any(|w| w.starts_with(take(part, 3)));
	// "niittykullero" tells "kullero".
	let has = |w: &str| if runes(lemma) > 4 { w.contains(strip(lemma, 1)) } else { w.ends_with(lemma) };
	let given = begins(lemma) || begins(&lemma[..cut]) || begins(&lemma[cut..]) || tokens(&text).any(|w| has(&w));
	// "jk", "jtak" and "jnk" are short for "jokin" and its forms.
	let jokin = |w: &str| w.strip_prefix('j').is_some_and(|w| !w.starts_with(['a', 'e', 'i', 'o', 'u', 'y', 'ä', 'ö']));
	let short = tokens(&text).any(|w| jokin(&w) || w == "abstr");
	let odd = short || s.register.iter().any(|r| ["halventava", "vanhentunut", "murre"].contains(&&**r));
	let fit = (15..=110).contains(&runes(&text)) && !odd && !text.contains([':', '~', '*', '[', '=']) && !grim(&text);
	(fit && !given).then_some(text)
}

fn words(ix: &Index, senses: &Senses, count: impl Fn(&str) -> usize) -> Vec<Word> {
	let mut out: Vec<Word> = Vec::new();
	for r in (0..ix.n as u32).filter_map(|id| ix.rec(id)) {
		let fit = r.source == KOTUS && r.labels == 0 && r.lemma.chars().all(char::is_lowercase) && runes(r.lemma) > 2;
		if !fit || grim(r.lemma) || out.last().is_some_and(|w| w.lemma == r.lemma) {
			continue;
		}
		let ws: Vec<Wikt> = ix.by_lemma(r.lemma).into_iter().flat_map(|id| senses[id as usize].iter().cloned()).collect();
		let synonyms = ws.iter().flat_map(|w| &w.related).filter(|r| r.0 == "Synonyymit").flat_map(|r| r.1.clone()).collect();
		out.push(Word { lemma: r.lemma, pos: ix.pos_of(r.lemma), n: count(r.lemma), meaning: meaning(r.lemma, r.cut, &ws), synonyms });
	}
	out
}

/// whole is true of a sentence that makes sense alone.
fn whole(text: &str, least: usize, most: usize) -> bool {
	// A formula or a table is lost from ", ja."
	let holes = [", ja.", ",.", " ,", " .", ", ,"].iter().any(|h| text.contains(h));
	let clean = !holes && !text.contains(['"', '”', '»', '(', '[', '/', '…', '*', '‰']);
	(least..=most).contains(&runes(text)) && clean && starts_upper(text) && text.ends_with(['.', '!', '?']) && !grim(text)
}

/// names_law is true of a text that tells it is from a law.
fn names_law(text: &str) -> bool {
	tokens(text).zip(tokens(text).skip(1)).any(|(a, b)| ["tässä", "tämän"].contains(&&*a) && b.starts_with("lai"))
}

/// few keeps at most n quotes, the same ones each time.
fn few(mut v: Vec<Quote>, n: usize) -> Vec<Quote> {
	v.sort_by_cached_key(|q| mix(digest(plain(&q.text).as_bytes())));
	v.dedup_by(|a, b| plain(&a.text) == plain(&b.text));
	v.truncate(n);
	v
}

fn sayings(ix: &Index, senses: &Senses) -> Vec<Saying> {
	let mut out = BTreeMap::new();
	for i in senses.iter().flatten().flat_map(|w| &w.idioms) {
		let phrase = i.phrase.trim_end_matches(['.', '!']);
		let words: Vec<_> = tokens(phrase).collect();
		let clean =
			phrase.chars().all(|c| c.is_alphabetic() || " ,-".contains(c)) && !grim(phrase) && !grim(&i.gloss) && !i.gloss.contains(['*', '~']);
		// A comma in an idiom stands between two ways to say it.
		let clean = clean && (i.proverb || !phrase.contains(','));
		let fit = (4..=8).contains(&words.len()) && words.iter().all(|w| ix.listed(w) && !is_slot(ix, w));
		if clean && fit && (i.proverb || !i.gloss.is_empty()) && runes(&i.gloss) <= 140 {
			out.entry(norm(phrase).into_owned()).or_insert_with(|| Saying { phrase: phrase.into(), gloss: spelled(&i.gloss), proverb: i.proverb });
		}
	}
	out.into_values().collect()
}

fn partners(ix: &Index, keep: impl Fn(u32) -> bool) -> Partners {
	let mut out = Partners::new();
	for r in (0..ix.n as u32).filter(|&id| keep(id)).filter_map(|id| ix.rec(id)).filter(|r| r.source == KOTUS && r.cut > 0) {
		let (a, b) = r.lemma.split_at(r.cut);
		if r.lemma.chars().all(char::is_lowercase) && !grim(r.lemma) && !grim(b) && !ix.by_lemma(a).is_empty() && !ix.by_lemma(b).is_empty() {
			out.entry((a, true)).or_default().insert(b);
			out.entry((b, false)).or_default().insert(a);
		}
	}
	out
}

impl<'a> Pools<'a> {
	pub fn new(dict: Dict, senses: &Senses, ex: &'a Examples, modern: &[Modern]) -> Pools<'a> {
		let ix = &dict.index();
		let counts = counts(dict, ex);
		let count = |w: &str| ix.by_lemma(w).into_iter().map(|id| counts[id as usize]).max().unwrap_or(0);
		let words = words(ix, senses, count);
		let common: HashSet<_> = words.iter().filter(|w| w.n >= COMMON).map(|w| w.lemma).collect();
		let common = |w: &str| common.contains(w);

		let (mut quotes, mut gaps, mut doubts) = (BTreeMap::<_, Vec<_>>::new(), Vec::new(), Vec::new());
		for x in &ex.all {
			let (kind, text) = (kind_of(&x.source, &x.url), plain(&x.text));
			// Lönnrot also wrote of other things than proverbs.
			let kind = if kind == PROVERB && !x.source.contains("nalasku") { BOOK } else { kind };
			if grim(&x.source) {
				continue;
			}
			let quote = |text: String| Quote { text, ex: x, kind };
			if [BOOK, PARLIAMENT, LAW, WIKIPEDIA, PROVERB].contains(&kind) && whole(&text, 50, 180) && !names_law(&text) {
				quotes.entry(kind).or_default().push(quote(text.clone()));
			}
			if [WIKIPEDIA, TATOEBA].contains(&kind) && whole(&text, 50, 110) && tokens(&text).count() >= 8 && common(&norm(&x.lemma)) {
				gaps.push(quote(x.text.to_string()));
			}
			if [WIKIPEDIA, TATOEBA].contains(&kind) && whole(&text, 12, 60) && (3..=8).contains(&tokens(&text).count()) {
				doubts.push(quote(text));
			}
		}
		let doubts = few(doubts, usize::MAX);
		let some = chunks(&doubts);
		let everyday = |ix: &Index, w: &str| ix.lookup(w).into_iter().any(|id| counts[id as usize] >= COMMON);
		let turn = |ix: &mut Index, i: usize| {
			let doubt = |q: &Quote| {
				let as_is = potential::potential(ix, &q.text).map(|said| (q.text.clone(), said));
				let made = || {
					let text = potential::doubt(ix, &q.text, mix(digest(q.text.as_bytes())))?;
					Some((text.clone(), potential::potential(ix, &text)?))
				};
				let (text, said) = as_is.or_else(|| if q.kind == TATOEBA { made() } else { None })?;
				let source = [&*q.ex.source, if text == q.text { "" } else { ", muokattu" }].concat();
				let plain = tokens(&text).all(|w| everyday(ix, &w));
				plain.then(|| Doubt { text, said, source, url: q.ex.url.to_string() })
			};
			some[i].iter().filter_map(doubt).collect::<Vec<_>>()
		};
		let known = partners(ix, |id| counts[id as usize] >= KNOWN).into_iter();
		let mut compounds: Vec<_> = known
			.filter(|((part, _), rest)| rest.len() >= PARTS && common(part))
			.map(|((part, first), rest)| Compound { part, first, rest: rest.into_iter().collect() })
			.collect();
		compounds.sort_by_key(|c| (c.part, c.first));
		Pools {
			all: (modern.iter().filter(|m| !m.word.contains('-')))
				.map(|m| Any {
					word: m.word.clone(),
					letters: letter_set(&m.word),
					known: count(&m.word) >= KNOWN && !grim(&m.word) && !m.word.ends_with("seksi"),
				})
				.collect(),
			quotes: quotes.into_values().flat_map(|v| few(v, 4000)).collect(),
			gaps: few(gaps, 8000),
			doubts: each(some.len(), || dict.index(), turn).into_iter().flatten().collect(),
			sayings: sayings(ix, senses),
			compounds,
			pairs: pairs(ex),
			seen: seen(ex),
			words,
		}
	}

	/// known gives the words that most know and that fit.
	pub fn known(&self, fit: impl Fn(&Word) -> bool) -> impl Iterator<Item = &Word> {
		self.words.iter().filter(move |w| w.n >= KNOWN && fit(w))
	}

	/// common gives the words that everyone knows and that fit.
	pub fn common(&self, fit: impl Fn(&Word) -> bool) -> impl Iterator<Item = &Word> {
		self.known(move |w| w.n >= COMMON && fit(w))
	}

	/// starting gives the words of the examples that start with some letters.
	pub fn starting(&self, start: &str) -> impl Iterator<Item = &str> {
		let at = self.seen.partition_point(|w| &**w < start);
		self.seen[at..].iter().map(|w| &**w).take_while(move |w| w.starts_with(start))
	}

	/// together is true of two words that stand side by side in some example.
	pub fn together(&self, a: &str, b: &str) -> bool {
		self.pairs.binary_search(&pair(a, b)).is_ok()
	}
}
