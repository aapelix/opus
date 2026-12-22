//! Reads a sentence for what the funny texts need to know of it.

use std::rc::Rc;

use crate::App;
use crate::dict::Analysis;
use crate::funny::{NEGATIONS, certain, finite, instructive, to_be};
use crate::lines::*;
use crate::morph::*;
use crate::text::{last, norm, starts_upper, words};

pub struct Token {
	pub from: usize,
	pub to: usize,
	pub key: String,
	pub found: Rc<[Analysis]>,
}

#[derive(Clone)]
pub struct Thing<'a> {
	pub lemma: String,
	pub topics: &'a [u8],
	pub forms: Rc<Forms>,
}

pub struct Scene<'a> {
	pub lead: &'a str,
	pub text: String,
	pub trail: &'a str,
	pub tokens: Vec<Token>,
	pub traits: Traits,
	pub things: Vec<Thing<'a>>,
	pub deeds: Vec<u32>,
	pub whole: bool,
	/// known are verbs whose form the other sentences tell, by where they start.
	pub known: Vec<(usize, F)>,
	/// weight counts the words of each topic.
	pub weight: [u16; Traits::BITS as usize],
}

const JOINTS: [&str; 18] = [
	"ja",
	"mutta",
	"koska",
	"että",
	"kun",
	"jos",
	"vaikka",
	"sekä",
	"tai",
	"vaan",
	"kunnes",
	"jotta",
	"eli",
	"sillä",
	"eikä",
	"enkä",
	"emmekä",
	"eivätkä",
];

const GREETINGS: [&str; 17] = [
	"hei",
	"moi",
	"moikka",
	"terve",
	"heippa",
	"huomenta",
	"iltaa",
	"päivää",
	"anteeksi",
	"kiitos",
	"kiitti",
	"joo",
	"juu",
	"no",
	"hyvä",
	"hyvää",
	"rakas",
];

const PLAIN_DEEDS: [&str; 11] = ["olla", "voida", "pitää", "täytyä", "saada", "tulla", "alkaa", "jäädä", "haluta", "aikoa", "taitaa"];

const DEADLY: [&str; 26] = [
	"syöpä",
	"keuhkosyöpä",
	"rintasyöpä",
	"sydänkohtaus",
	"sydäninfarkti",
	"infarkti",
	"aivoinfarkti",
	"flunssa",
	"korona",
	"influenssa",
	"kuume",
	"keuhkokuume",
	"tauti",
	"sairaus",
	"vanhuus",
	"nälkä",
	"jano",
	"nauru",
	"häpeä",
	"tylsyys",
	"suru",
	"ikävä",
	"kylmyys",
	"kateus",
	"myrkytys",
	"vamma",
];

/// sentences cuts a text after each full stop and line, with the space that
/// follows.
pub fn sentences(text: &str) -> Vec<&str> {
	let mut out = Vec::new();
	let mut from = 0;
	for (i, c) in text.char_indices() {
		if i < from || !['\n', '.', '!', '?', '…'].contains(&c) {
			continue;
		}
		let at = i + c.len_utf8();
		let rest = text[at..].trim_start();
		let to = text.len() - rest.len();
		if c != '\n' && !text[at..to].contains('\n') {
			let next = rest.chars().next();
			if to == at && next.is_some() || next.is_some_and(|n| n.is_lowercase() || n.is_ascii_digit()) {
				continue;
			}
		}
		out.push(&text[from..to]);
		from = to;
	}
	if from < text.len() {
		out.push(&text[from..]);
	}
	out
}

pub fn bits(t: Traits) -> impl Iterator<Item = u8> {
	(0..Traits::BITS as u8).filter(move |&i| t >> i & 1 == 1)
}

impl Scene<'_> {
	pub fn has(&self, t: Traits) -> bool {
		self.traits & t != 0
	}
	pub fn set(&mut self, t: Traits, on: bool) {
		if on { self.traits |= t } else { self.traits &= !t }
	}
	pub fn word(&self, i: usize) -> &str {
		&self.text[self.tokens[i].from..self.tokens[i].to]
	}
	/// starts_plainly is true unless it starts with a greeting or such.
	pub fn starts_plainly(&self) -> bool {
		self.tokens.first().is_some_and(|t| !JOINTS.contains(&&*t.key) && !GREETINGS.contains(&&*t.key))
	}

	fn clause(&self, i: usize) -> (usize, usize) {
		let broken = |k: usize| {
			let next = &self.tokens[k + 1];
			self.text[self.tokens[k].to..next.from].contains([',', '.', '!', '?', ';', ':', '–', '\n']) || JOINTS.contains(&&*next.key)
		};
		let (mut from, mut to) = (i, i);
		while from > 0 && !broken(from - 1) {
			from -= 1;
		}
		while to + 1 < self.tokens.len() && !broken(to) {
			to += 1;
		}
		(from, to + 1)
	}

	/// finite gives the finite form that word i is in, if it is the verb of
	/// its clause.
	pub fn finite(&self, i: usize) -> Option<F> {
		let t = &self.tokens[i];
		if let Some(k) = self.known.iter().find(|k| k.0 == t.from) {
			return Some(k.1);
		}
		let no = t.key.strip_suffix("kä").unwrap_or(&t.key);
		let no = no.strip_suffix("kö").unwrap_or(no);
		let no = NEGATIONS[..6].iter().position(|n| *n == no).map(|at| PRES_1SG.plus(at));
		if let Some(f) = to_be(&t.key).or(no) {
			return Some(f);
		}
		if i > 0 && instructive(&self.tokens[i - 1].found, &t.found) {
			return None;
		}
		if let Some(f) = certain(&t.found) {
			return Some(f);
		}
		let mut out = None;
		for a in t.found.iter() {
			if let Some(x) = a.tags.iter().find(|&&t| finite(t)) {
				if a.tags.iter().any(|t| t.form == INF1) {
					return None;
				}
				out = Some(x.form);
			}
		}
		let (from, to) = self.clause(i);
		let verb = |u: &Token| to_be(&u.key).is_some() || NEGATIONS.contains(&&*u.key) || certain(&u.found).is_some();
		out.filter(|_| !(from..to).any(|k| k != i && verb(&self.tokens[k])))
	}

	/// recall takes a verb that could be in the present or past as past.
	pub fn recall(&mut self) {
		for i in 0..self.tokens.len() {
			let Some(f) = self.finite(i).filter(|&f| (PRES_1SG..PAST_1SG).contains(&f)) else { continue };
			let past = f.plus(7);
			if self.tokens[i].found.iter().any(|a| a.is(f) && a.is(past)) {
				self.known.push((self.tokens[i].from, past));
			}
		}
	}
}

impl App {
	pub fn scene<'a>(&'a self, text: &'a str, tone: Traits) -> Scene<'a> {
		let body = text.trim();
		let at = text.len() - text.trim_start().len();
		let mut s = Scene {
			lead: &text[..at],
			text: body.to_string(),
			trail: &text[at + body.len()..],
			tokens: Vec::new(),
			traits: 0,
			things: Vec::new(),
			deeds: Vec::new(),
			whole: false,
			known: Vec::new(),
			weight: [0; Traits::BITS as usize],
		};
		self.look(&mut s, tone);
		if self.cause(&mut s) {
			self.look(&mut s, tone);
		}
		s
	}

	fn look<'a>(&'a self, s: &mut Scene<'a>, tone: Traits) {
		(s.things, s.deeds, s.weight) = (Vec::new(), Vec::new(), [0; _]);
		s.tokens = words(&s.text)
			.into_iter()
			.map(|(from, to)| Token { from, to, key: norm(&s.text[from..to]).into_owned(), found: self.ix.analyse(&s.text[from..to]) })
			.collect();
		let end = last(&s.text).unwrap_or(' ');
		s.whole = s.tokens.len() > 1 && ['.', '!', '?', '…'].contains(&end) && !s.text.contains(['"', '”', '«', '»', '@', '/']);
		s.set(QUESTION, end == '?');
		s.set(SHOUT, end == '!');
		for i in 0..s.tokens.len() {
			let about = self.topics_of(s, i);
			s.traits |= about;
			bits(about).for_each(|t| s.weight[t as usize] += 1);
		}
		let verb = (0..s.tokens.len()).find_map(|i| s.finite(i));
		if let Some(f) = verb {
			s.set(PAST, f.past());
		}
		s.set(NOW, verb.is_some() && !s.has(PAST));
		let command = self.command(s);
		s.set(COMMAND, command);
		let own = self.mentions_self(s);
		s.set(SELF, own);
		s.traits |= tone;
		s.set(STATEMENT, verb.is_some() && !s.has(QUESTION | COMMAND));
	}

	fn command(&self, s: &Scene) -> bool {
		let Some(first) = s.tokens.first().filter(|_| !self.is_name(s, 0)) else { return false };
		if s.tokens.iter().any(|t| !t.found.is_empty() && t.found.iter().all(|a| a.tags[0].form == IMP_2PL)) {
			return true;
		}
		if first.key.starts_with("älä") || first.key.starts_with("älk") {
			return true;
		}
		if first.found.is_empty() || !first.found.iter().all(|a| a.tags.iter().any(|t| t.form == IMP_2SG)) {
			return false;
		}
		first.found.iter().flat_map(|a| &a.tags).all(|t| t.form.command()) || !(1..s.tokens.len()).any(|i| s.finite(i).is_some())
	}

	/// topic_word gives the word that tells the topic of an entry: itself or
	/// the end of a compound.
	fn topic_word(&self, id: u32, lemma: &str) -> String {
		if !self.lines.topics.contains_key(lemma) {
			let parts = self.ix.parts_of_entry(id);
			if let Some(p) = parts.last().filter(|_| parts.len() > 1) {
				return norm(p.lemma).into_owned();
			}
		}
		lemma.to_string()
	}

	/// topics_of finds what word i is about, and notes what it does or is.
	fn topics_of<'a>(&'a self, s: &mut Scene<'a>, i: usize) -> Traits {
		let t = &s.tokens[i];
		if self.is_name(s, i) || t.found.iter().any(|a| self.ix.rec(a.id).is_some_and(|r| r.has(NUM))) {
			return 0;
		}
		let of = |w: &str| self.lines.of(w).iter().fold(0, |b, t| b | 1 << t);
		let mut about = of(&t.key);
		if i > 0 && instructive(&s.tokens[i - 1].found, &t.found) {
			return about;
		}
		let Some((lemma, readings)) = self.meant(&t.key, &t.found) else { return about };
		let id = readings[0].id;
		let known = self.topic_word(id, &lemma);
		about |= of(&known);
		let Some(r) = self.ix.rec(id).filter(|_| lemma != "olla") else { return about };
		if r.is_verb() {
			if !PLAIN_DEEDS.contains(&&*lemma) {
				s.deeds.push(id);
			}
		} else if r.has(SUBST)
			&& let Some(t) = self.lines.topics.get(&*known).filter(|t| !t.things.is_empty())
			&& !s.things.iter().any(|x| x.lemma == lemma)
		{
			s.things.push(Thing { lemma, topics: &t.things, forms: self.ix.all_forms(id) });
		}
		about
	}

	pub fn is_name(&self, s: &Scene, i: usize) -> bool {
		let t = &s.tokens[i];
		if !starts_upper(s.word(i)) {
			return false;
		}
		if i > 0 && !s.text[s.tokens[i - 1].to..t.from].contains(['.', '!', '?', ':']) {
			return true;
		}
		let named = |w: &str| self.lines.of(w).contains(&self.lines.name);
		if named(&t.key) {
			return !t.found.iter().any(|a| a.is(IMP_2SG)) || (i + 1..s.tokens.len()).any(|k| s.finite(k).is_some());
		}
		if t.found.is_empty() {
			let k = &*t.key;
			return to_be(k).is_none() && !NEGATIONS.contains(&k) && !self.lines.topics.contains_key(k) && self.ix.lookup(k).is_empty();
		}
		t.found.iter().any(|a| self.ix.rec(a.id).is_some_and(|r| named(&norm(r.lemma))))
	}

	fn mentions_self(&self, s: &Scene) -> bool {
		(0..s.tokens.len()).any(|i| {
			s.finite(i).is_some_and(|f| matches!(f.person(), Some(0 | 3)))
				|| s.tokens[i].found.iter().any(|a| {
					["ni", "mme"].contains(&a.endings.possessive)
						|| self.ix.rec(a.id).is_some_and(|r| r.has(PRON) && ["minä", "me"].contains(&r.lemma))
				})
		})
	}

	/// cause turns what someone died of so that a saying for dying fits before
	/// it: "kuoli syöpään" to "kuoli syövän takia". It reports a change.
	fn cause(&self, s: &mut Scene) -> bool {
		if !s.has(1 << self.lines.death) {
			return false;
		}
		for i in 1..s.tokens.len() {
			let before = &s.tokens[i - 1];
			if !self.meant(&before.key, &before.found).is_some_and(|m| ["kuolla", "menehtyä"].contains(&&*m.0)) {
				continue;
			}
			let t = &s.tokens[i];
			for a in t.found.iter().filter(|a| a.tags[0].form == ILL_SG) {
				let Some(r) = self.ix.rec(a.id) else { continue };
				let deadly = DEADLY.contains(&&*norm(r.lemma));
				let (to, after) = if deadly { (GEN_SG, " takia") } else { (INE_SG, "") };
				let all = self.ix.all_forms(a.id);
				let Some(f) = all.first(tag(to)) else { continue };
				let Some(w) = spell(&all, tag(to), f, a.endings) else { return false };
				s.text = [&s.text[..t.from], &w, after, &s.text[t.to..]].concat();
				return true;
			}
		}
		false
	}
}
