//! Picks example sentences for each word, and the sense they use.

mod grammar;
mod harmony;
mod old;
mod readings;
mod senses;

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use engine::dict::Index;
use engine::text::{last, norm, runes, sort, starts_upper, tokens, words};
use serde::{Deserialize, Serialize};

use crate::files::{Dict, Res, lines, read, write};
use grammar::{Entry, Grammar, classes};
pub use harmony::learn as harmony;
pub use old::modernise;
pub use readings::print as readings;
use senses::{Bag, Def, Judge, Lemmas, Meaning, Model, Space, definitions, split_compound};

#[derive(Deserialize)]
struct Sentence<'a> {
	#[serde(borrow)]
	text: Cow<'a, str>,
	#[serde(borrow, default)]
	source: Cow<'a, str>,
	#[serde(borrow, default)]
	kind: Cow<'a, str>,
	/// chair is true of what the speaker of the parliament says.
	#[serde(default)]
	chair: bool,
	#[serde(borrow, default)]
	url: Cow<'a, str>,
}

/// KINDS are in the order they are shown in.
const KINDS: [&str; 7] = ["tatoeba", "kivi", "sananlasku", "eduskunta", "wikipedia", "kirja", "finlex"];
const TATOEBA: usize = 0;
const KIVI: usize = 1;
const SAYING: usize = 2;
const WIKIPEDIA: usize = 4;
const OLD: [&str; 3] = ["kivi", "sananlasku", "kirja"];

const PER_SENSE: usize = 8;
const PER_UNKNOWN: usize = 12;
const PER_UNDEFINED: usize = 5;
/// EVERYDAY is how many sentences of Tatoeba a sense has besides the others.
const EVERYDAY: usize = 2;
/// POOL is how many sentences of a kind are looked at for a word.
const POOL: usize = 40;
/// LESSON is how many sentences there are to each one the grammar reads.
const LESSON: usize = 8;
/// ARTICLE is how many sentences of an article tell what it is about.
const ARTICLE: usize = 4;

struct Kept {
	text: Cow<'static, str>,
	original: Option<Cow<'static, str>>,
	source: Cow<'static, str>,
	url: Cow<'static, str>,
	rank: usize,
	bag: Bag,
}

/// Found is a word of a sentence that can only have one lemma.
struct Found {
	lemma: &'static str,
	/// weak is true if only the end of a compound was found.
	weak: bool,
	surface: String,
	ids: Vec<u32>,
}

struct Candidate {
	score: i32,
	id: usize,
	word: Found,
}

#[derive(Serialize)]
struct Line<'a> {
	lemma: &'a str,
	#[serde(skip_serializing_if = "Option::is_none")]
	original: Option<&'a str>,
	#[serde(skip_serializing_if = "Option::is_none")]
	sense: Option<&'a str>,
	source: &'a str,
	text: String,
	#[serde(skip_serializing_if = "str::is_empty")]
	url: &'a str,
}

/// find gives the lemmas of a text, and none if it does not look Finnish.
fn find(ix: &Index, text: &str, old: bool) -> Option<Vec<Found>> {
	let (mut all, mut known) = (0, 0);
	let mut out = Vec::new();
	for (pos, t) in tokens(text).enumerate() {
		all += 1;
		let (mut ids, mut weak) = (old::direct(ix, &t), false);
		if ids.is_empty() && old {
			ids = old::resolve(ix, &old::word(ix, &t));
		}
		if ids.is_empty() {
			let Some(head) = split_compound(ix, &t).pop() else { continue };
			weak = true;
			if pos > 0 {
				ids = ix.lookup(head);
				ids.retain(|&id| ix.rec(id).is_some_and(|r| !r.is_verb() && runes(r.lemma) >= 5));
			}
		}
		known += 1;
		let mut lemmas = ids.iter().filter_map(|&id| ix.rec(id)).map(|r| r.lemma);
		if let Some(lemma) = lemmas.next()
			&& lemmas.all(|l| l == lemma)
		{
			out.push(Found { lemma, weak, surface: t.into_owned(), ids });
		}
	}
	let least = if old { 0.5 } else { 0.7 };
	if all == 0 || (known as f32 / all as f32) < least {
		return None;
	}
	out.sort_by(|a, b| (a.lemma, a.weak, &a.surface, &a.ids).cmp(&(b.lemma, b.weak, &b.surface, &b.ids)));
	out.dedup_by(|b, a| a.lemma == b.lemma);
	Some(out)
}

pub fn run(dir: &Path, inputs: &[String], out: &str) -> Res<()> {
	let (ix, senses) = (&Dict::open(dir)?.index(), &crate::senses::open(dir)?);
	let (lemmas, mut grammar) = (&Lemmas::new(ix), Grammar::new(ix));
	let mut all: Vec<Kept> = Vec::new();
	let mut best: BTreeMap<&str, [Vec<Candidate>; KINDS.len() + 1]> = BTreeMap::new();
	let mut count = 0;
	for input in inputs {
		for line in lines(read(input)?) {
			let s: Sentence = serde_json::from_slice(line)?;
			count += 1;
			let (mut text, mut original) = (s.text, None);
			if s.kind == "sananlasku" || s.kind == "kirja" {
				let old = std::mem::replace(&mut text, "".into());
				text = modernise(ix, &old, s.kind == "kirja").into();
				original = Some(old).filter(|t| t.replace('w', "v").replace('W', "V") != text);
			}
			let Some(found) = find(ix, &text, OLD.contains(&&*s.kind)) else { continue };
			let (id, rank) = (all.len(), KINDS.iter().position(|k| *k == s.kind).unwrap_or(KINDS.len()));
			if id % LESSON == 0 {
				grammar.read(&text);
			}
			let n = text.split_whitespace().count() as i32;
			let ideal = if rank == TATOEBA { 6 } else { 11 };
			let score = 100 - (n - ideal).abs() * 3 - if s.chair { 30 } else { 0 };
			for word in found {
				let pool = &mut best.entry(word.lemma).or_default()[rank];
				let score = score - if word.weak { 12 } else { 0 };
				let at = pool.partition_point(|c| c.score >= score);
				if at < POOL {
					pool.insert(at, Candidate { score, id, word });
					pool.truncate(POOL);
				}
			}
			all.push(Kept { bag: lemmas.bag(&text), text, original, source: s.source, url: s.url, rank });
		}
	}

	let glosses = senses.iter().flatten().flat_map(|w| w.senses.iter().filter(|s| s.kind == "def").map(|s| [&w.word, " ", &s.text].concat()));
	let glosses: Vec<Bag> = glosses.map(|t| lemmas.bag(&t)).collect();
	let space = &Space::train(ix.n, &all.iter().map(|k| &*k.bag).chain(glosses.iter().map(|b| &**b)).collect::<Vec<_>>());
	let judge = Judge { space, lemmas };
	let (model, report) = Model::learn(&judge, senses);
	let mut articles: HashMap<&str, Vec<&Kept>> = HashMap::new();
	for k in all.iter().filter(|k| k.rank == WIKIPEDIA) {
		articles.entry(&k.source).or_default().push(k);
	}

	let mut w = Vec::new();
	let (mut weak, mut with, mut without) = (0, 0, 0);
	for (lemma, pools) in &best {
		let ids = ix.by_lemma(lemma);
		let target = ids[0];
		let defs = definitions(ix, senses, lemma);
		let meanings: Vec<Meaning> = defs.iter().map(|d| judge.meaning(target, d.sense, None)).collect();
		let idioms = ids.iter().flat_map(|&id| &senses[id as usize]).flat_map(|w| &w.idioms);
		let telling = |b: Bag| b.into_iter().filter(|&w| w != target && space.tells(w)).collect::<Bag>();
		let sayings: Vec<Bag> = idioms.map(|i| telling(lemmas.bag(&i.phrase))).filter(|b| !b.is_empty()).collect();
		weak += pools.iter().flatten().all(|c| c.word.weak) as usize;
		let mut placed: Vec<(&Candidate, Option<usize>, f32)> = Vec::new();
		for c in pools.iter().flatten() {
			let k = &all[c.id];
			if is_name(lemma, &c.word.surface, &k.text) {
				continue;
			}
			let mut fits = candidates(ix, &mut grammar, &defs, &c.word, &k.text);
			if defs.len() > 1 && sayings.iter().any(|s| s.iter().all(|w| k.bag.binary_search(w).is_ok())) {
				fits.clear();
			}
			let chosen = match fits[..] {
				[] => None,
				[_] => Some((0, f32::INFINITY)),
				_ => {
					let article = articles.get(&*k.source).filter(|a| k.rank == WIKIPEDIA && a.len() >= ARTICLE).map(|a| {
						let mut bag: Bag = a.iter().flat_map(|k| &k.bag).copied().chain(lemmas.bag(&k.source)).collect();
						bag.sort_unstable();
						bag.dedup();
						judge.context_of(target, bag)
					});
					let some: Vec<_> = fits.iter().map(|&i| &meanings[i]).collect();
					model.choose(&judge, &some, &judge.context(target, &k.text), article.as_ref(), target, ![KIVI, SAYING].contains(&k.rank))
				}
			};
			placed.push((c, chosen.map(|x| fits[x.0]), chosen.map_or(0.0, |x| x.1)));
		}
		sort(&mut placed, |a, b| all[a.0.id].rank.cmp(&all[b.0.id].rank).then(b.2.total_cmp(&a.2)));
		let mut counts = vec![0; defs.len() + 1];
		let mut everyday: Vec<(Option<usize>, &Bag)> = Vec::new();
		for (c, sense, _) in placed {
			let k = &all[c.id];
			let limit = match sense {
				Some(_) => PER_SENSE,
				None if defs.is_empty() => PER_UNDEFINED,
				None => PER_UNKNOWN,
			};
			let n = &mut counts[sense.unwrap_or(defs.len())];
			let full = if k.rank == TATOEBA {
				everyday.iter().filter(|x| x.0 == sense).count() >= EVERYDAY || everyday.iter().any(|x| alike(x.1, &k.bag))
			} else {
				*n >= limit
			};
			if full {
				continue;
			}
			if k.rank == TATOEBA {
				everyday.push((sense, &k.bag))
			} else {
				*n += 1
			}
			*if sense.is_some() { &mut with } else { &mut without } += 1;
			let line = Line {
				lemma,
				original: k.original.as_deref(),
				sense: sense.map(|i| &*meanings[i].key),
				source: &k.source,
				text: highlight(&k.text, &c.word.surface),
				url: &k.url,
			};
			serde_json::to_writer(&mut w, &line)?;
			w.push(b'\n');
		}
	}
	write(out, &w)?;
	println!(
		"{count} sentences, {} Finnish, {} lemmas with an example ({weak} only via compound heads); {with} examples under a sense, {without} with the sense unknown\n{report}",
		all.len(),
		best.len(),
	);
	Ok(())
}

/// candidates gives the senses that the word can have by its grammar.
fn candidates(ix: &Index, grammar: &mut Grammar, defs: &[Def], word: &Found, text: &str) -> Vec<usize> {
	let mut fits: Vec<usize> = (0..defs.len()).filter(|&i| defs[i].under.iter().any(|e| word.ids.contains(e))).collect();
	let entry = |&id: &u32| {
		let own = defs.iter().filter(|d| d.under.contains(&id)).fold(0, |c, d| c | d.classes);
		Entry { id, classes: if own == 0 { classes(ix.rec(id).unwrap().pos) } else { own } }
	};
	let entries: Vec<Entry> = word.ids.iter().map(entry).collect();
	let all: Vec<u8> = entries.iter().map(|e| e.classes).chain(fits.iter().map(|&i| defs[i].classes)).collect();
	let mut class = u8::MAX;
	if all.iter().any(|&c| c != all[0]) && !all.contains(&0) {
		let Some(c) = grammar.class(text, &word.surface, &entries) else { return Vec::new() };
		class = c;
		let of = |id: &u32| entries.iter().any(|e| e.id == *id && e.classes & class != 0);
		fits.retain(|&i| defs[i].classes & class != 0 && defs[i].under.iter().any(of));
	}
	// A sense that narrows the one before it is no choice of its own.
	let narrows = |i: usize| {
		let t = defs[i].sense.text.trim_start_matches('(').to_lowercase();
		["erityisesti ", "etenkin ", "varsinkin "].iter().any(|s| t.starts_with(s))
	};
	let before = fits.clone();
	fits.retain(|&i| i == 0 || !narrows(i) || !before.contains(&(i - 1)));
	let undefined = |e: &Entry| !defs.iter().any(|d| d.under.contains(&e.id)) && (class == u8::MAX || e.classes & class != 0);
	if entries.iter().any(undefined) { Vec::new() } else { fits }
}

fn place(text: &str, surface: &str) -> Option<(usize, usize)> {
	words(text).into_iter().find(|&(from, to)| norm(&text[from..to]) == surface)
}

/// alike is true of sentences that share at least half of their words.
fn alike(a: &Bag, b: &Bag) -> bool {
	let both = a.iter().filter(|w| b.binary_search(w).is_ok()).count();
	2 * both >= a.len().min(b.len())
}

/// is_name is true of a capital letter in the middle of a sentence.
fn is_name(lemma: &str, surface: &str, text: &str) -> bool {
	let Some((from, _)) = place(text, surface).filter(|_| !starts_upper(lemma)) else { return false };
	let before = last(text[..from].trim_end_matches('-').trim_end());
	starts_upper(&text[from..]) && before.is_some_and(|c| c.is_alphanumeric() || ",;)".contains(c))
}

fn highlight(text: &str, surface: &str) -> String {
	place(text, surface).map_or(text.to_string(), |(from, to)| [&text[..from], "**", &text[from..to], "**", &text[to..]].concat())
}

#[cfg(test)]
mod tests {
	#[test]
	fn is_name() {
		for (lemma, text, want) in [
			("kuusi", "Sen kirjoitti Matti Kuusi.", true),
			("kuusi", "Kuusi humisi.", false),
			("kuusi", "Hän sanoi: \"Kuusi humisi.\"", false),
			("kuusi", "Siellä humisi kuusi.", false),
			("Suomi", "Se on Suomi.", false),
		] {
			assert_eq!(super::is_name(lemma, &lemma.to_lowercase(), text), want, "{text}");
		}
	}

	#[test]
	fn highlight() {
		assert_eq!(super::highlight("Iso -kissa- nukkui.", "kissa"), "Iso -**kissa**- nukkui.");
	}
}
