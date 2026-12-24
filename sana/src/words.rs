//! Lays out words.bin: the synonyms and sayings, the funny texts and the
//! suggestions, for engine::words to read.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};

use engine::dict::{Index, KOTUS};
use engine::morph::*;
use engine::text::{after_first, norm, runes, take, tokens};
use engine::words::{Way, best};

use crate::examples::Examples;
use crate::files::Writer;
use crate::names;
use crate::senses::Senses;

const IDIOMS: &str = include_str!("../text/idioms.txt");
const DARK: &str = include_str!("../text/dark.txt");

/// Clause is a part of a definition: the lemmas each of its words can be, and
/// whether it starts with a base form.
struct Clause {
	words: Vec<Vec<Cow<'static, str>>>,
	headed: bool,
}

struct Saying<'a> {
	phrase: &'a str,
	gloss: &'a str,
	lemma: &'static str,
	clauses: Vec<Clause>,
}

#[derive(Default)]
struct Thesaurus<'a> {
	synonyms: BTreeMap<u32, Vec<&'a str>>,
	sayings: Vec<Saying<'a>>,
	/// meaning has the sayings and clauses a lemma is in, in turn.
	meaning: BTreeMap<String, Vec<u32>>,
	of_word: BTreeMap<String, Vec<u32>>,
}

fn clauses(ix: &Index, gloss: &str) -> Vec<Clause> {
	const MOST: usize = 4;
	const SKIP: [&str; 6] = ["sanotaan", "käytetään", "joka", "jossa", "jota", "kun"];
	let mut depth = 0;
	let open = |c: &char| {
		depth += (*c == '(') as i32 - (*c == ')') as i32;
		depth <= 0 && *c != ')'
	};
	let plain: String = gloss.chars().filter(open).collect();
	let plain = plain.replace(" tai ", ",").replace(" eli ", ",").replace(" ja ", ",");
	let mut out = Vec::new();
	for c in plain.split([',', ';', '.', ':', '/']) {
		let words: Vec<_> = tokens(c).collect();
		if words.iter().any(|w| SKIP.contains(&&**w)) {
			continue;
		}
		let (firsts, sets): (Vec<_>, Vec<_>) = words.iter().map(|w| (w, ix.lemmas(w))).filter(|x| !x.1.is_empty()).unzip();
		if (1..=MOST).contains(&sets.len()) {
			out.push(Clause { headed: sets[0].contains(firsts[0]), words: sets });
		}
	}
	out
}

impl<'a> Thesaurus<'a> {
	fn build(ix: &Index, senses: &'a Senses) -> Thesaurus<'a> {
		let mut t = Thesaurus::default();
		let (mut seen, mut reverse) = (HashMap::new(), Vec::new());
		for (id, w) in senses.iter().enumerate().flat_map(|(id, ws)| ws.iter().map(move |w| (id as u32, w))) {
			let lemma = ix.rec(id).unwrap().lemma;
			for s in w.related.iter().filter(|r| r.0 == "Synonyymit").flat_map(|r| &r.1).map(|s| s.trim()) {
				if !s.is_empty() && !s.contains([':', '&', '(', '[', '{', '/', '~']) {
					t.synonyms.entry(id).or_default().push(s);
					reverse.extend(ix.by_lemma(s).into_iter().map(|o| (o, lemma)));
				}
			}
			for i in w.idioms.iter().filter(|i| !i.phrase.contains('~')) {
				let at = *seen.entry(norm(&i.phrase)).or_insert_with(|| t.say(ix, &i.phrase, &i.gloss, lemma));
				let own = t.of_word.entry(norm(lemma).into_owned()).or_default();
				if !own.contains(&at) {
					own.push(at);
				}
			}
		}
		for (id, lemma) in reverse {
			t.synonyms.entry(id).or_default().push(lemma);
		}
		t
	}

	fn say(&mut self, ix: &Index, phrase: &'a str, gloss: &'a str, lemma: &'static str) -> u32 {
		let at = self.sayings.len() as u32;
		let clauses = clauses(ix, gloss);
		for (k, c) in clauses.iter().enumerate() {
			for l in c.words.iter().flatten() {
				self.meaning.entry(l.to_string()).or_default().extend([at, k as u32]);
			}
		}
		self.sayings.push(Saying { phrase, gloss, lemma, clauses });
		at
	}

	fn write(&self, w: &mut Writer, mark: &mut impl FnMut(&mut Writer)) {
		mark(w);
		w.u32(self.synonyms.len());
		let at = w.reserve(2 * self.synonyms.len());
		for (i, (id, v)) in self.synonyms.iter().enumerate() {
			w.put(at + 8 * i, *id as usize);
			w.mark(at + 8 * i + 4);
			w.strs(v);
		}
		let place: HashMap<&str, usize> = self.meaning.keys().enumerate().map(|(i, k)| (&**k, i)).collect();
		mark(w);
		w.u32(self.sayings.len());
		let at = w.reserve(self.sayings.len());
		for (i, s) in self.sayings.iter().enumerate() {
			w.mark(at + 4 * i);
			[s.phrase, s.gloss, s.lemma].iter().for_each(|x| w.str(x));
			w.num(s.clauses.len());
			for c in &s.clauses {
				w.num(2 * c.words.len() + c.headed as usize);
				for set in &c.words {
					w.nums(&set.iter().map(|l| place[&**l] as u32).collect::<Vec<_>>());
				}
			}
		}
		mark(w);
		w.table(&self.meaning, |w, v| {
			w.num(v.len() / 2);
			v.iter().for_each(|&n| w.num(n as usize));
		});
		mark(w);
		w.table(&self.of_word, |w, v| w.nums(v));
	}
}

struct Idiom {
	phrase: Vec<String>,
	then: Vec<String>,
	like: String,
	way: Way,
	rude: bool,
}

struct Fixed {
	then: Vec<String>,
	instead: String,
	rude: bool,
}

#[derive(Default)]
struct Lexicon {
	idioms: BTreeMap<String, Vec<Idiom>>,
	fixed: BTreeMap<String, Vec<Fixed>>,
}

fn rude(s: &str) -> bool {
	const PARTS: [&str; 11] = ["perse", "persi", "pask", "pieru", "piere", "helvet", "perkel", "saatan", "jumalaut", "turpa", "munassa"];
	let s = s.to_ascii_lowercase();
	let starts = |i: usize| i == 0 || !s.as_bytes()[i - 1].is_ascii_alphanumeric();
	PARTS.iter().any(|p| s.contains(p)) || ["kus", "piru"].iter().any(|p| s.match_indices(p).any(|x| starts(x.0)))
}

pub fn is_slot(ix: &Index, w: &str) -> bool {
	const SLOTS: [&str; 12] = ["joku", "jokin", "jku", "jkin", "jk", "jnk", "jnkn", "jtk", "jstk", "jkn", "tms", "esim"];
	const STARTS: [&str; 10] = ["jokin", "joku", "jonk", "jota", "jost", "joss", "joll", "jolt", "johon", "joksi"];
	SLOTS.contains(&w)
		|| STARTS.iter().any(|p| w.starts_with(p))
		|| ix.lookup(w).into_iter().any(|id| ix.rec(id).is_some_and(|r| SLOTS.contains(&r.lemma)))
}

fn strings<'a>(v: impl IntoIterator<Item = &'a str>) -> Vec<String> {
	v.into_iter().map(str::to_string).collect()
}

/// idiom reads a phrase that says a word, and how it follows the word's form.
fn idiom(ix: &Index, phrase: &str, about: &str, then: &[String]) -> Option<Idiom> {
	const LONGEST: usize = 9;
	if ix.by_lemma(about).is_empty() {
		return None;
	}
	let mut depth = 0;
	let open = |c: &char| {
		depth += (*c == '(') as i32;
		let plain = depth <= 0;
		depth -= (*c == ')') as i32;
		plain
	};
	let phrase: String = phrase.chars().filter(open).collect();
	let mut p = strings(phrase.split_whitespace());
	if phrase.contains(|c| "[~/,!?:\".…".contains(c)) || !(1..=LONGEST).contains(&p.len()) || p.iter().any(|w| is_slot(ix, &norm(w))) {
		return None;
	}
	if !after_first(&p[0]).contains(char::is_uppercase) {
		p[0] = norm(&p[0]).into_owned();
	}
	let end = &p[p.len() - 1];
	let (pos, first) = (ix.pos_of(about), ix.pos_of(&p[0]));
	let last = match ix.pos_of(end) {
		0 => ix.pos_of(ix.split(end).1),
		n => n,
	};
	let participle = || ix.analyse(end).iter().any(|a| a.tags.iter().any(|t| t.form.pcp() && t.case == NOM_SG));
	let like = p.get(1).is_some_and(|w| w == "kuin");
	let way = if pos & VERB != 0 {
		(first & VERB != 0).then_some(Way::Verb)
	} else if !then.is_empty() {
		None
	} else if like {
		(p[0] == about).then_some(Way::Simile)
	} else if pos & ADJ != 0 && (last & ADJ != 0 || participle()) {
		Some(Way::Noun)
	} else if pos == SUBST {
		(last & SUBST != 0 && first & VERB == 0).then_some(Way::Noun)
	} else if pos == ADV {
		(first & (VERB | NEG) == 0 && p[0] != "ei").then_some(Way::Fixed)
	} else {
		None
	}?;
	Some(Idiom { phrase: p, then: then.to_vec(), like: String::new(), way, rude: false })
}

impl Lexicon {
	fn read(ix: &Index, text: &str) -> Lexicon {
		let mut l = Lexicon::default();
		for line in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
			if l.learn(ix, line).is_none() {
				eprintln!("can't use: {line}");
			}
		}
		l
	}

	fn learn(&mut self, ix: &Index, line: &str) -> Option<()> {
		if let Some(pair) = line.strip_prefix("~ ") {
			let p = strings(pair.split_whitespace());
			if p.len() != 2 || p.iter().any(|w| ix.pos_of(w) & VERB == 0) {
				return None;
			}
			let same = self.idioms.entry(p[0].clone()).or_default();
			same.push(Idiom { phrase: p, then: Vec::new(), like: String::new(), way: Way::Double, rude: false });
			return Some(());
		}
		let (left, right) = line.split_once(" | ")?;
		if let Some(left) = left.strip_prefix("= ") {
			self.learn_fixed(ix, left, right);
			return Some(());
		}
		let mut words = tokens(left).map(Cow::into_owned);
		let (about, then) = (words.next()?, words.collect::<Vec<_>>());
		let (own, like) = right.split_once('=').map_or((None, right), |(own, like)| (Some(own), like));
		let mut i = idiom(ix, like, &about, &then)?;
		i.rude = rude(line);
		if let Some(own) = own {
			(i.phrase, i.like) = (vec![own.to_string()], like.to_string());
		}
		self.idioms.entry(about).or_default().push(i);
		Some(())
	}

	/// learn_fixed fills in "EI", the negation, in each person, and "EI3" in
	/// the third.
	fn learn_fixed(&mut self, ix: &Index, left: &str, right: &str) {
		const PERSONS: [(&str, &str); 6] = [("en", "ni"), ("et", "si"), ("ei", ""), ("emme", "mme"), ("ette", "nne"), ("eivät", "")];
		let persons = if left.contains("EI3") {
			&PERSONS[2..3]
		} else if left.contains("EI") {
			&PERSONS[..]
		} else {
			&[("", "")]
		};
		for (no, own) in persons {
			let fill = |s: &str| s.replace("EI3", no).replace("EI", no);
			let left = fill(left);
			let mut words = left.split_whitespace();
			let first = words.next().unwrap_or("").to_string();
			let mut instead = fill(right);
			if !own.is_empty() {
				let said: Vec<_> = instead.split(' ').map(|w| ix.in_person(w, own).unwrap_or_else(|| w.to_string())).collect();
				instead = said.join(" ");
			}
			self.fixed.entry(first).or_default().push(Fixed { then: strings(words), rude: rude(&instead), instead });
		}
	}

	fn write(&self, w: &mut Writer) {
		let at = w.reserve(2);
		w.mark(at);
		w.table(&self.idioms, |w, v| {
			w.num(v.len());
			for i in v {
				w.num(2 * i.way as usize + i.rude as usize);
				w.strs(&i.phrase);
				w.strs(&i.then);
				w.str(&i.like);
			}
		});
		w.mark(at + 4);
		w.table(&self.fixed, |w, v| {
			w.num(v.len());
			for x in v {
				w.num(x.rude as usize);
				w.strs(&x.then);
				w.str(&x.instead);
			}
		});
	}
}

/// weights says how common each entry is.
fn weights(ix: &Index, senses: &Senses, ex: &Examples) -> Vec<u16> {
	let weigh = |(id, ws): (usize, &Vec<crate::senses::Wikt>)| {
		let r = ix.rec(id as u32).unwrap();
		let said: usize = ws.iter().map(|w| 2 * w.idioms.len() + w.related.iter().map(|r| r.1.len()).sum::<usize>()).sum();
		(ex.of(r.lemma).len() + if r.source == KOTUS { 5 } else { 0 } + said).min(u16::MAX as usize) as u16
	};
	senses.iter().enumerate().map(weigh).collect()
}

/// tops gives the suggestions for the starts that many words have.
fn tops(ix: &Index, weights: &[u16]) -> BTreeMap<String, Vec<u32>> {
	const MANY: usize = 500;
	let mut count: HashMap<String, usize> = HashMap::new();
	ix.complete("", &mut |key, _| {
		for p in (2..=runes(key)).map(|n| take(key, n)) {
			match count.get_mut(p) {
				Some(n) => *n += 1,
				None => _ = count.insert(p.to_string(), 1),
			}
		}
	});
	let weight = |id: u32| weights[id as usize];
	count.into_iter().filter(|x| x.1 > MANY).map(|(p, _)| (p.clone(), best(ix, &p, weight))).collect()
}

pub fn build(ix: &Index, senses: &Senses, ex: &Examples) -> Vec<u8> {
	let mut w = Writer::default();
	let mut next = w.reserve(12);
	let mut mark = |w: &mut Writer| {
		w.mark(next);
		next += 4;
	};
	let weights = weights(ix, senses, ex);
	mark(&mut w);
	w.0.extend(weights.iter().flat_map(|n| n.to_le_bytes()));
	mark(&mut w);
	w.0.extend(fst::Set::from_iter(names::all(ix, ex)).unwrap().as_fst().as_bytes());
	mark(&mut w);
	w.table(&tops(ix, &weights), |w, v| w.nums(v));
	Thesaurus::build(ix, senses).write(&mut w, &mut mark);
	let mut parts = IDIOMS.split("\n[");
	let shared = parts.next().unwrap();
	let styles: Vec<_> = parts.map(|p| p.split_once(']').unwrap()).collect();
	let style = |name| styles.iter().find(|s| s.0 == name).unwrap().1;
	for text in [shared, DARK, style("rento"), style("juhlava"), style("törkeä")] {
		mark(&mut w);
		Lexicon::read(ix, text).write(&mut w);
	}
	w.0
}
