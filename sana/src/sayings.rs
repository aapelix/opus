//! Attaches what Wiktionary says to the entries, and sayings to their words.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use engine::dict::{Index, Rec};
use engine::morph::*;
use engine::text::{runes, tokens, unique};

use crate::examples::{Examples, from_old_books};
use crate::files::{Dict, Res, lines, read};
use crate::senses::{self, Idiom, Quote, Senses, Wikt};

pub fn kotus_pos(wikt: &str) -> u16 {
	match wikt {
		"subst" => SUBST,
		"adj" => ADJ,
		"verb" => VERB | NEG,
		"adv" | "part" => ADV,
		"pron" => PRON,
		"num" => NUM,
		"interj" => INTERJ,
		"prep" | "postp" => PREP | POSTP,
		"conj" => CONJ,
		"abbr" => ABBR,
		_ => 0,
	}
}

fn best_entry(w: &Wikt, ids: &[(usize, Rec)], slots: &Senses) -> Option<usize> {
	let pos = kotus_pos(&w.pos);
	if let [(id, r)] = ids {
		let noun = SUBST | ADJ;
		let fits = w.tn.is_none() || r.pos == 0 || r.has(pos) || r.has(noun) && pos & noun != 0;
		return fits.then_some(*id);
	}
	let fits = || ids.iter().filter(|x| x.1.has(pos)).map(|x| x.0);
	fits().find(|&id| slots[id].is_empty()).or(fits().next())
}

fn is_saying(w: &Wikt) -> bool {
	const DOMAINS: [&str; 4] = ["idiomi", "sanonta", "fraasi", "idiomaattinen"];
	["verb", "interj", "fraasi", "idiomi", "sanonta"].contains(&&*w.pos)
		|| w.senses.iter().any(|s| s.figurative || s.domain.iter().any(|d| DOMAINS.contains(&&**d)))
}

fn as_idiom(w: &Wikt) -> Option<Idiom> {
	let defs = || w.senses.iter().filter(|s| s.kind == "def");
	let gloss: Vec<_> = defs().take(2).map(|s| &*s.text).collect();
	let quote = |x: &senses::Example| Quote { text: x.text.clone(), source: Some(x.source.clone()).filter(|s| !s.is_empty()) };
	let examples = defs().flat_map(|s| &s.examples).take(2).map(quote).collect();
	(!gloss.is_empty()).then(|| Idiom { phrase: w.word.clone(), gloss: gloss.join("; "), examples, ..Idiom::default() })
}

/// key is the same for sayings with the same words in another order.
fn key(phrase: &str) -> String {
	let mut words: Vec<_> = tokens(phrase).filter(|w| w != "olla" && !w.starts_with("jonk") && !w.starts_with("jolle")).collect();
	words.sort_unstable();
	words.join(" ")
}

fn letters(phrase: &str) -> Vec<char> {
	tokens(phrase).collect::<Vec<_>>().join(" ").chars().collect()
}

/// same is true of spellings that differ in at most an eighth of the letters.
fn same(a: &[char], b: &[char]) -> bool {
	let most = a.len().max(b.len()) / 8;
	if most == 0 || a.len().abs_diff(b.len()) > most {
		return false;
	}
	let mut row: Vec<usize> = (0..=b.len()).collect();
	for (i, x) in a.iter().enumerate() {
		let mut diagonal = std::mem::replace(&mut row[0], i + 1);
		for (j, y) in b.iter().enumerate() {
			let new = (diagonal + (x != y) as usize).min(row[j].min(row[j + 1]) + 1);
			diagonal = std::mem::replace(&mut row[j + 1], new);
		}
	}
	row[b.len()] <= most
}

/// lemmas gives the words of a phrase that can only be one, and mean something.
fn lemmas(ix: &Index, phrase: &str) -> Vec<&'static str> {
	let one = |t: std::borrow::Cow<str>| {
		let found: Vec<_> = ix.lookup(&t).into_iter().filter_map(|id| ix.rec(id)).collect();
		let first = found.first()?.lemma;
		let clear = found.iter().all(|r| r.lemma == first && !r.has(CONJ | NEG | PRON) && r.lemma != "olla");
		clear.then_some(first)
	};
	unique(tokens(phrase).filter_map(one).collect())
}

/// build writes senses.bin from the lines of Wiktionary and old dictionaries.
pub fn build(files: &[String], dir: &Path) -> Res<()> {
	let ix = Dict::open(dir)?.index();
	let mut by_type: HashMap<(String, u32), Vec<usize>> = HashMap::new();
	let mut by_lemma: HashMap<&str, Vec<usize>> = HashMap::new();
	for id in 0..ix.n {
		let r = ix.rec(id as u32).unwrap();
		by_type.entry((r.lemma.to_lowercase(), r.specs[0].tn as u32)).or_default().push(id);
		by_lemma.entry(r.lemma).or_default().push(id);
	}
	let mut slots: Senses = vec![Vec::new(); ix.n];
	let (mut typed, mut by_word, mut left, mut added) = (0, 0, 0, 0);
	let (mut rest, mut sayings) = (Vec::new(), Vec::new());
	for file in files {
		for line in lines(read(file)?) {
			let w: Wikt = serde_json::from_slice(line)?;
			if let Some(ids) = w.tn.and_then(|tn| by_type.get(&(w.word.to_lowercase(), tn))) {
				ids.iter().for_each(|&id| slots[id].push(w.clone()));
				typed += ids.len();
			} else if by_lemma.contains_key(&*w.word) {
				rest.push(w);
			} else if w.word.contains(' ') && is_saying(&w) {
				sayings.extend(as_idiom(&w));
			}
		}
	}
	for w in rest {
		let ids: Vec<_> = by_lemma[&*w.word].iter().map(|&id| (id, ix.rec(id as u32).unwrap())).collect();
		match best_entry(&w, &ids, &slots) {
			Some(id) => {
				slots[id].push(w);
				by_word += 1;
			}
			None => left += 1,
		}
	}
	let glosses: HashMap<_, _> = sayings.iter().map(|i| (i.phrase.to_lowercase(), &i.gloss)).collect();
	for i in slots.iter_mut().flatten().flat_map(|w| &mut w.idioms).filter(|i| i.gloss.is_empty()) {
		if let Some(gloss) = glosses.get(&i.phrase.to_lowercase()) {
			i.gloss = gloss.to_string();
		}
	}
	for idiom in &sayings {
		for l in lemmas(&ix, &idiom.phrase) {
			let ids = &by_lemma[l];
			let known = ids.iter().flat_map(|&id| &slots[id]).flat_map(|w| &w.idioms).any(|i| i.phrase.eq_ignore_ascii_case(&idiom.phrase));
			if let Some(&id) = ids.iter().find(|&&id| !known && !slots[id].is_empty()) {
				slots[id][0].idioms.push(idiom.clone());
				added += 1;
			}
		}
	}
	senses::save(&slots, dir)?;
	println!("{typed} Wiktionary entries attached by inflection type, {by_word} by word, {left} left out; {added} sayings added to words");
	Ok(())
}

/// add puts the sayings of another source in senses.bin, in place of those
/// added before.
pub fn add(file: &str, dir: &Path) -> Res<()> {
	let ix = Dict::open(dir)?.index();
	let mut slots = senses::open(dir)?;
	for w in slots.iter_mut().flatten() {
		w.idioms.retain(|i| i.source.is_none());
		w.idioms.iter_mut().for_each(|i| i.en.clear());
	}
	let mut known: HashMap<String, Vec<(usize, usize, usize)>> = HashMap::new();
	let mut spelled = Vec::new();
	for (id, ws) in slots.iter().enumerate() {
		for (k, w) in ws.iter().enumerate() {
			for (n, i) in w.idioms.iter().enumerate() {
				let key = key(&i.phrase);
				known.entry(key.clone()).or_default().push((id, k, n));
				spelled.push((letters(&i.phrase), key));
			}
		}
	}
	let path = dir.join("examples.jsonl");
	let ex = if path.exists() { Examples::read(read(path)?)? } else { Examples::default() };
	let quoted: HashSet<_> = ex.all.iter().filter(|x| from_old_books(&x.source)).map(|x| key(&x.text)).collect();
	let home = |slots: &Senses, l: &str| ix.by_lemma(l).into_iter().map(|id| id as usize).find(|&id| !slots[id].is_empty());
	let mut seen = HashSet::new();
	let (mut idioms, mut proverbs, mut old, mut homeless) = (0, 0, 0, Vec::new());
	for line in lines(read(file)?) {
		let i: Idiom = serde_json::from_slice(line)?;
		let key = key(&i.phrase);
		let places = known.get(&key).or_else(|| {
			let l = letters(&i.phrase);
			spelled.iter().find(|s| same(&s.0, &l)).map(|s| &known[&s.1])
		});
		if let Some(places) = places {
			old += 1;
			for &(id, k, n) in places {
				let o = &mut slots[id][k].idioms[n];
				if o.gloss.is_empty() {
					o.en = i.en.clone();
				}
			}
			continue;
		}
		if quoted.contains(&key) {
			old += 1;
			continue;
		}
		if !seen.insert(key) {
			continue;
		}
		let mut homes: Vec<_> = lemmas(&ix, &i.phrase).into_iter().filter_map(|l| home(&slots, l)).collect();
		if homes.is_empty() {
			let mut words: Vec<_> = tokens(&i.phrase).collect();
			words.sort_by_key(|w| std::cmp::Reverse(runes(w)));
			homes.extend(words.iter().flat_map(|w| ix.lookup(w)).filter_map(|id| home(&slots, ix.rec(id)?.lemma)).next());
		}
		match homes[..] {
			[] => homeless.push(i.phrase.clone()),
			_ if i.proverb => proverbs += 1,
			_ => idioms += 1,
		}
		homes.into_iter().for_each(|id| slots[id][0].idioms.push(i.clone()));
	}
	senses::save(&slots, dir)?;
	println!("{idioms} idioms and {proverbs} proverbs added, {old} already there, {} without a word: {}", homeless.len(), homeless.join(", "));
	Ok(())
}
