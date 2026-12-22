//! Finds the words of a sentence that sayings and slang can stand for.

use std::rc::Rc;

use crate::App;
use crate::dict::{Analysis, splits};
use crate::morph::*;
use crate::text::*;
use crate::words::{Idiom, Lexicon, Way};

const MOST_OPTIONS: usize = 48;

pub const NEGATIONS: [&str; 17] = [
	"en",
	"et",
	"ei",
	"emme",
	"ette",
	"eivät",
	"enkä",
	"etkä",
	"eikä",
	"emmekä",
	"ettekä",
	"eivätkä",
	"älä",
	"älkää",
	"älköön",
	"älkäämme",
	"älkööt",
];

const INTRANSITIVE: [&str; 19] = [
	"olla",
	"tulla",
	"mennä",
	"nousta",
	"jäädä",
	"käydä",
	"alkaa",
	"lähteä",
	"päästä",
	"juosta",
	"hiihtää",
	"kävellä",
	"painella",
	"painua",
	"kulkea",
	"seistä",
	"istua",
	"nukkua",
	"maata",
];

/// Swap is a part of a text and what could stand for it. The first own options
/// are in the tone asked for and the next dark ones are for the dead.
pub struct Swap {
	pub from: usize,
	pub to: usize,
	pub lemma: String,
	pub options: Vec<String>,
	/// keys name the options however they are inflected.
	pub keys: Vec<String>,
	pub own: usize,
	pub dark: usize,
	pub deed: bool,
}

impl Swap {
	fn add(&mut self, to: usize, text: String, key: String) {
		if to > self.to {
			self.options.clear();
			self.keys.clear();
			self.to = to;
		}
		if !self.options.contains(&text) && self.options.len() < MOST_OPTIONS {
			self.options.push(text);
			self.keys.push(key);
		}
	}
}

type Found = Rc<[Analysis]>;

/// At is a word of a text.
struct At<'a> {
	text: &'a str,
	spans: &'a [(usize, usize)],
	found: &'a [Found],
	k: usize,
}

impl At<'_> {
	fn word(&self, k: usize) -> &str {
		&self.text[self.spans[k].0..self.spans[k].1]
	}

	/// before gives the word before it.
	fn before(&self) -> Option<usize> {
		self.k.checked_sub(1)
	}

	/// follows reports where the words of then end, if they come next.
	fn follows(&self, then: &[&str]) -> Option<usize> {
		let next = self.spans.get(self.k + 1..self.k + 1 + then.len())?;
		let to = next.last().unwrap_or(&self.spans[self.k]).1;
		let same = next.iter().zip(then).all(|(s, w)| norm(&self.text[s.0..s.1]) == *w);
		(same && !self.text[self.spans[self.k].0..to].contains(['.', ',', ';', '!', '?', '\n'])).then_some(to)
	}

	fn clause(&self) -> (usize, usize) {
		let broken = |i: usize| self.text[self.spans[i].1..self.spans[i + 1].0].contains([',', '.', '!', '?', ';', ':', '\n']);
		let (mut from, mut to) = (self.k, self.k);
		while from > 0 && !broken(from - 1) {
			from -= 1;
		}
		while to + 1 < self.spans.len() && !broken(to) {
			to += 1;
		}
		(from, to + 1)
	}
}

/// Context is what the clause around a word has.
#[derive(Default)]
struct Context {
	finite: bool,
	being: bool,
	not: Option<String>,
}

/// Sense is what a word means where it stands.
struct Sense {
	lemma: String,
	readings: Vec<Analysis>,
	context: Context,
	adjective: bool,
	after_adverb: bool,
}

pub fn finite(t: Tag) -> bool {
	t.case == NONE && t.form.finite()
}

pub fn to_be(w: &str) -> Option<F> {
	const FORMS: [(&str, F); 20] = [
		("olen", PRES_1SG),
		("olet", PRES_2SG),
		("on", PRES_3SG),
		("olemme", PRES_1PL),
		("olette", PRES_2PL),
		("ovat", PRES_3PL),
		("olin", PAST_1SG),
		("olit", PAST_2SG),
		("oli", PAST_3SG),
		("olimme", PAST_1PL),
		("olitte", PAST_2PL),
		("olivat", PAST_3PL),
		("olisin", COND_1SG),
		("olisit", COND_2SG),
		("olisi", COND_3SG),
		("olisimme", COND_1PL),
		("olisitte", COND_2PL),
		("olisivat", COND_3PL),
		("ollaan", PRES_PASS),
		("oltiin", PAST_PASS),
	];
	FORMS.iter().find(|f| f.0 == w).map(|f| f.1)
}

/// certain gives the finite form a word is in, if it can be nothing else.
pub fn certain(found: &[Analysis]) -> Option<F> {
	let mut out = None;
	for &t in found.iter().flat_map(|a| &a.tags) {
		if finite(t) {
			out = out.or(Some(t.form));
		} else if t.form != INS_PL && !t.form.command() && !t.form.potential() {
			return None;
		}
	}
	out
}

pub fn instructive(before: &[Analysis], now: &[Analysis]) -> bool {
	let plural = |found: &[Analysis]| found.iter().flat_map(|a| &a.tags).any(|t| t.form == INS_PL || t.case == INS_PL);
	plural(before) && plural(now)
}

fn seisoa(lemma: &str) -> String {
	norm(lemma).replace("seistä", "seisoa")
}

fn personal(f: F) -> bool {
	f.person().is_some_and(|p| p < 6)
}

fn object_case(f: F, negated: bool) -> F {
	if negated || f == PCP_NEG || f == INF3_ABE {
		return PAR_SG;
	}
	if f.name().contains("pass") || [IMP_2SG, IMP_1PL, IMP_2PL].contains(&f) { NOM_SG } else { GEN_SG }
}

/// owner is the possessive suffix that goes with a verb.
fn owner(f: F, not: Option<&str>) -> Option<&'static str> {
	let end = match not {
		Some(not) => match not.trim_end_matches("kä") {
			"en" => "1sg",
			"et" | "älä" => "2sg",
			"emme" | "älkäämme" => "1pl",
			"ette" | "älkää" => "2pl",
			_ => return None,
		},
		None => f.name().rsplit('.').next()?,
	};
	match end {
		"1sg" => Some("ni"),
		"2sg" => Some("si"),
		"1pl" => Some("mme"),
		"2pl" => Some("nne"),
		_ => None,
	}
}

/// closes reports whether a clause ends before rest.
fn closes(rest: &str) -> bool {
	if rest.is_empty() || rest.starts_with(['.', '!', '?', ';', '\n']) {
		return true;
	}
	let after = rest.strip_prefix(',');
	let r = after.unwrap_or(rest);
	r.starts_with(" ja ")
		|| r.starts_with(" mutta ")
		|| after.is_some() && ![" että ", " koska ", " joka ", " jotka "].iter().any(|p| r.starts_with(p))
}

/// settle puts the likely form of a word first.
fn settle(a: &mut Analysis, finite: bool) {
	sort(&mut a.tags, |a, b| a.form.potential().cmp(&b.form.potential()));
	if a.is(INF1) && a.is(PRES_3SG) {
		sort(&mut a.tags, |a, b| ((a.form == INF1) != finite).cmp(&((b.form == INF1) != finite)));
	}
}

struct Object {
	form: String,
	noun: bool,
	genitive: bool,
}

impl App {
	/// meant finds the one word a form most likely is of, and its readings.
	pub fn meant(&self, word: &str, found: &[Analysis]) -> Option<(String, Vec<Analysis>)> {
		if let Some(f) = to_be(&norm(word)) {
			return Some(("olla".into(), vec![Analysis { id: 0, tags: vec![tag(f)], endings: Endings::default() }]));
		}
		if found.iter().any(|a| self.is_empty_word(a.id)) {
			return None;
		}
		let rare = |t: &Tag| t.form == INS_PL || t.case == INS_PL || t.form.potential();
		let mut common: Vec<_> = found.iter().filter(|a| !a.tags.iter().all(rare)).filter_map(|a| Some((a, self.ix.rec(a.id)?))).collect();
		let mut by: Vec<(usize, String)> = Vec::new();
		for (_, r) in &common {
			let l = seisoa(r.lemma);
			if !by.iter().any(|c| c.1 == l) {
				by.push((self.ex.count(&l), l));
			}
		}
		sort(&mut by, |a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
		if by.len() > 1 && by[0].0 < 2 * by[1].0 + 1 {
			return None;
		}
		let lemma = by.into_iter().next()?.1;
		common.retain(|x| seisoa(x.1.lemma) == lemma);
		sort(&mut common, |a, b| b.1.is_verb().cmp(&a.1.is_verb()));
		Some((lemma, common.into_iter().map(|x| x.0.clone()).collect()))
	}

	/// split takes a word missing from the dictionary apart, if its end is a
	/// noun or adjective.
	fn split<'a>(&self, w: &'a str) -> (&'a str, &'a str) {
		if self.pos_of(w) != 0 {
			return ("", w);
		}
		splits(w).find(|(a, b)| a.len() > 2 && b.len() > 3 && self.pos_of(b) & (SUBST | ADJ) != 0).unwrap_or(("", w))
	}

	/// in_person turns "itsensä" to "itseni".
	fn in_person(&self, w: &str, possessive: &'static str) -> Option<String> {
		if let Some(verb) = w.strip_suffix("kseen")
			&& self.ix.analyse(verb).iter().any(|a| a.is(INF1))
		{
			return Some([verb, "kse", possessive].concat());
		}
		if self.ix.analyse(w).iter().any(|a| a.endings.possessive.is_empty()) {
			return None;
		}
		let found = self.ix.analyse_possessive(w, "");
		let a = found.iter().find(|a| a.endings.possessive == "nsa")?;
		let all = self.ix.all_forms(a.id);
		spell(&all, a.tags[0], all.first(a.tags[0])?, Endings { possessive, ..a.endings })
	}

	/// agree puts an adjective, or what is used as one, in the form of a.
	pub fn agree(&self, w: &str, a: &Analysis) -> Option<String> {
		let c = a.tags.first()?.form;
		let pos = self.pos_of(w);
		if pos & (ADJ | PRON) != 0 {
			return self.inflect(w, pos & (ADJ | PRON), a).into_iter().next();
		}
		if pos != 0 {
			return None;
		}
		let found = self.ix.analyse(w);
		if w.ends_with("mpi") && found.is_empty() && !self.ix.lookup(w).is_empty() {
			return self.better(w, c);
		}
		found.iter().find_map(|x| {
			let pcp = x.tags.iter().find(|t| t.form.pcp() && t.case == NOM_SG)?.form;
			self.ix.all_forms(x.id).first(Tag { form: pcp, case: c }).map(str::to_string)
		})
	}

	/// better inflects a comparative.
	fn better(&self, w: &str, f: F) -> Option<String> {
		self.ix.tables.plain(w, Spec { tn: 16, av: b'H', flags: 0 }).first(tag(f)).map(str::to_string)
	}

	/// object puts a word in the case c, which is singular.
	fn object(&self, w: &str, c: F) -> Option<Object> {
		let found = self.ix.analyse(w);
		for end in ["mpi", "mman", "mmän"] {
			if let Some(stem) = w.strip_suffix(end)
				&& found.is_empty()
				&& !self.ix.lookup(w).is_empty()
			{
				return Some(Object { form: self.better(&[stem, "mpi"].concat(), c)?, noun: false, genitive: end != "mpi" });
			}
		}
		let has = |a: &Analysis, pos| self.ix.rec(a.id).is_some_and(|r| r.has(pos));
		if found.iter().any(|a| has(a, ADV | PREP | POSTP)) {
			return None;
		}
		let case_of = |t: &Tag| if t.case == NONE { t.form } else { t.case };
		let any = |f: &[F]| found.iter().flat_map(|a| &a.tags).any(|t| f.contains(&case_of(t)));
		let genitive = any(&[GEN_SG]) && !any(&[NOM_SG, NOM_PL]);
		for a in found.iter() {
			let Some(r) = self.ix.rec(a.id) else { continue };
			for t in &a.tags {
				let pcp = t.form.pcp();
				let form = if pcp { t.case } else { t.form };
				if !pcp && !r.has(SUBST | ADJ) || ![NOM_SG, GEN_SG, NOM_PL].contains(&form) {
					continue;
				}
				let new = match form {
					NOM_PL if c == GEN_SG => NOM_PL,
					NOM_PL => c.plus(12),
					_ => c,
				};
				let new = if pcp { Tag { form: t.form, case: new } } else { tag(new) };
				let all = self.ix.all_forms(a.id);
				let Some(f) = all.first(new) else { continue };
				return Some(Object { form: spell(&all, new, f, a.endings)?, noun: !pcp && !r.has(ADJ), genitive });
			}
		}
		None
	}

	fn nominal(&self, w: &str) -> bool {
		self.ix.analyse(w).iter().any(|a| a.tags.iter().any(|t| t.form.pcp()) || self.ix.rec(a.id).is_some_and(|r| r.has(SUBST | ADJ)))
	}

	/// say puts an idiom in the form that word, a form of about, is in.
	fn say(&self, i: &Idiom, word: &str, about: &str, a: &Analysis, not: Option<&str>) -> Option<String> {
		if !i.like.is_empty() {
			// A new word inflects as one that is known.
			let model = Idiom { phrase: vec![i.like], then: Vec::new(), like: "", ..*i };
			let s = self.say(&model, &norm(word), about, a, not)?;
			let (mut like, mut own) = (i.like, i.phrase[0]);
			while runes(like) > 1 && !own.is_empty() && last(like) == last(own) {
				(like, own) = (strip(like, 1), strip(own, 1));
			}
			return Some(match_case(word, &[own, s.strip_prefix(like)?].concat()));
		}
		let form = a.tags[0].form;
		if matches!(i.way, Way::Verb | Way::Double) && form.pcp() && a.tags[0].case != NONE {
			return None;
		}
		let mut p: Vec<String> = i.phrase.iter().map(|s| s.to_string()).collect();
		let as_verb = |w: &str| self.inflect(w, VERB, a).into_iter().next();
		match i.way {
			Way::Double => {
				let second = as_verb(&p[1])?;
				if personal(form) { p[1] = second } else { p = vec![second] }
			}
			Way::Simile => p[0] = norm(word).into_owned(),
			Way::Verb => {
				let verb = i.phrase[0];
				p[0] = if verb == about { norm(word).into_owned() } else { as_verb(verb)? };
				match p[0].as_str() {
					"olee" if verb != about => p[0] = "on".into(),
					"olevat" if verb != about && form == PRES_3PL => p[0] = "ovat".into(),
					_ => {}
				}
				if !INTRANSITIVE.contains(&verb) {
					self.objects(&mut p, object_case(form, not.is_some()));
				}
				for k in 2..p.len() {
					if p[k - 1] == "ja" && self.pos_of(&p[k]) & VERB != 0 {
						p[k] = as_verb(&p[k])?;
					}
				}
				if let Some(own) = owner(form, not) {
					for w in &mut p[1..] {
						*w = self.in_person(w, own).unwrap_or_else(|| core::mem::take(w));
					}
				}
			}
			Way::Noun => self.noun_phrase(&mut p, a)?,
			Way::Fixed => {}
		}
		Some(match_case(word, &p.join(" ")))
	}

	/// objects puts the object of a verb in the case c.
	fn objects(&self, p: &mut [String], c: F) {
		let mut fresh = Vec::new();
		for k in 1..p.len() {
			let Some(o) = self.object(&p[k], c) else { break };
			fresh.push(o.form);
			if o.noun {
				if o.genitive && k + 1 < p.len() && self.nominal(&p[k + 1]) {
					return;
				}
				break;
			}
		}
		for (w, s) in p[1..].iter_mut().zip(fresh) {
			*w = s;
		}
	}

	fn noun_phrase(&self, p: &mut [String], a: &Analysis) -> Option<()> {
		let n = p.len() - 1;
		if n > 0 && !a.endings.possessive.is_empty() && a.tags.len() > 1 {
			return None;
		}
		let (start, base) = self.split(&p[n]);
		let v = if self.pos_of(base) & SUBST == 0 { self.agree(base, a) } else { self.inflect(base, SUBST, a).into_iter().next() };
		p[n] = [start, &v?].concat();
		let bare = Analysis { endings: Endings::default(), ..a.clone() };
		for w in p[..n].iter_mut().rev() {
			let (mut start, mut base) = ("", w.as_str());
			let mut s = self.agree(base, &bare);
			if s.is_none() {
				(start, base) = self.split(w);
				s = self.agree(base, &bare);
			}
			match s {
				Some(s) => *w = [start, &s].concat(),
				None if base.ends_with("nen") => return None,
				None => {}
			}
		}
		Some(())
	}

	/// counted reports whether a number comes next.
	fn counted(&self, rest: &str) -> bool {
		let Some(rest) = rest.strip_prefix(' ') else { return false };
		if rest.starts_with(|c: char| c.is_ascii_digit()) {
			return true;
		}
		let end = rest.find(|c| !is_word(c)).unwrap_or(rest.len());
		let w = rest[..end].trim_end_matches('-');
		!w.is_empty()
			&& !w.starts_with('-')
			&& self.ix.analyse(w).iter().any(|a| self.ix.rec(a.id).is_some_and(|r| r.has(NUM) && !r.has(PRON | SUBST)))
	}

	fn around(&self, at: &At) -> Context {
		let (from, to) = at.clause();
		let mut c = Context::default();
		let verbal = |t: &Tag| t.case == NONE && (t.form.finite() || t.form.potential() || t.form.command());
		c.finite = (from..to)
			.filter(|&j| j != at.k)
			.flat_map(|j| at.found[j].iter())
			.any(|x| self.ix.rec(x.id).is_some_and(|r| r.has(NEG)) || x.tags.iter().all(verbal));
		if at.k > from && !c.finite && ["ja", "tai", "sekä"].contains(&&*norm(at.word(at.k - 1))) {
			for j in (from..at.k - 1).rev() {
				let mut verbs = at.found[j].iter().filter(|x| self.ix.rec(x.id).is_some_and(|r| r.is_verb())).peekable();
				if verbs.peek().is_some() {
					c.finite = verbs.all(|x| x.tags == [tag(INF1)]);
					break;
				}
			}
		}
		c.not = (from..at.k).rev().map(|j| norm(at.word(j))).find(|w| NEGATIONS.contains(&&**w)).map(|w| w.into_owned());
		c.being = (from..at.k).any(|j| to_be(&norm(at.word(j))).is_some());
		c
	}

	/// role guesses the case of a word with a possessive suffix, in which many
	/// cases look the same.
	fn role(&self, at: &At) -> Option<F> {
		let k = at.k;
		if k + 1 < at.spans.len() && &at.text[at.spans[k].1..at.spans[k + 1].0] == " " {
			let word = norm(at.word(k + 1));
			let is = |person: usize| match to_be(&word) {
				Some(f) => f.person() == Some(person),
				None => at.found[k + 1].iter().flat_map(|a| &a.tags).any(|&t| finite(t) && t.form.person() == Some(person)),
			};
			if word == "ei" || is(2) {
				return Some(NOM_SG);
			}
			if word == "eivät" || is(5) {
				return Some(NOM_PL);
			}
			if at.found[k + 1].iter().any(|a| self.ix.rec(a.id).is_some_and(|r| r.has(POSTP | SUBST))) {
				return Some(GEN_SG);
			}
		}
		let f = (at.clause().0..k).rev().find_map(|j| certain(&at.found[j]))?;
		Some(if matches!(f.person(), Some(0 | 3)) { GEN_SG } else { NOM_SG })
	}

	fn sense(&self, at: &At, known: Option<F>) -> Option<Sense> {
		let (lemma, mut readings) = self.meant(at.word(at.k), &at.found[at.k])?;
		let context = self.around(at);
		for a in &mut readings {
			settle(a, context.finite);
			if let Some(f) = known.filter(|&f| a.is(f)) {
				a.tags = vec![tag(f)];
			}
			if !a.endings.possessive.is_empty()
				&& a.tags.len() > 1
				&& let Some(f) = self.role(at).filter(|&f| a.is(f))
			{
				a.tags = vec![tag(f)];
			}
		}
		let adverb = |k: usize| at.found[k].iter().any(|a| self.ix.rec(a.id).is_some_and(|r| r.has(ADV)));
		Some(Sense { adjective: self.pos_of(&lemma) & ADJ != 0, after_adverb: at.before().is_some_and(adverb), lemma, readings, context })
	}

	/// tied reports whether a verb belongs with a word that follows, as in
	/// "ottaa huomioon".
	fn tied(&self, at: &At, lemma: &str) -> bool {
		let rows = include_str!("../../internal/thesaurus/wrong.txt").lines();
		let Some(with) = rows.rev().filter_map(|l| l.split_once(' ')).find(|r| r.0 == lemma) else { return false };
		(at.k + 1..at.clause().1).any(|j| with.1.split_whitespace().any(|w| w == norm(at.word(j))))
	}

	fn add_fixed(&self, l: Lexicon, at: &At, clean: bool, swap: &mut Swap) {
		let word = at.word(at.k);
		for x in l.fixed(&norm(word)) {
			let Some(to) = at.follows(&x.then).filter(|&to| to >= swap.to && !(clean && x.rude)) else { continue };
			let mut s = match_case(word, x.instead);
			if !at.text[to..].starts_with(' ') {
				s.truncate(s.trim_end_matches(',').len());
			}
			swap.add(to, s, x.instead.to_string());
		}
	}

	fn add_idioms(&self, l: Lexicon, at: &At, sense: &Sense, clean: bool, swap: &mut Swap) {
		let word = at.word(at.k);
		let not = sense.context.not.as_deref();
		for i in l.idioms(&sense.lemma) {
			let Some(to) = at.follows(&i.then).filter(|&to| to >= swap.to && !(clean && i.rude)) else { continue };
			let simile = i.phrase.iter().any(|w| ["kuin", "niin"].contains(w));
			if simile && (!closes(&at.text[to..]) || not.is_some())
				|| i.way == Way::Noun && i.phrase.len() > 1 && sense.adjective && sense.after_adverb
				|| i.way == Way::Simile && (!sense.context.being || sense.after_adverb)
			{
				continue;
			}
			let Some(mut s) = sense.readings.iter().find_map(|r| self.say(&i, word, &sense.lemma, r, not)) else { continue };
			if let (Way::Double, Some(n)) = (i.way, s.rfind(' ')) {
				s = match_case(word, &s[n + 1..]);
			}
			swap.add(to, s, i.phrase.join(" "));
		}
	}

	fn swap(&self, at: &At, own: &[Lexicon], rest: &[Lexicon], dark: Option<Lexicon>, clean: bool, known: Option<F>) -> Option<Swap> {
		let (from, to) = at.spans[at.k];
		let word = at.word(at.k);
		let key = norm(word);
		let starts = at.before().is_none_or(|j| at.text[at.spans[j].1..from].contains(['.', '!', '?', '\n', ':', '"', '”']));
		if starts_upper(word) && !starts && word.contains(char::is_lowercase)
			|| starts && self.lines.of(&key).contains(&self.lines.name)
			|| self.counted(&at.text[to..])
			|| at.before().is_some_and(|j| instructive(&at.found[j], &at.found[at.k]))
		{
			return None;
		}
		let measured = at.before().is_some_and(|j| ["liian", "kovin", "niin", "yhtä", "näin"].contains(&&*norm(at.word(j))));
		let sense = self.sense(at, known);
		if sense.as_ref().is_some_and(|s| self.tied(at, &s.lemma)) {
			return None;
		}
		let lemma = sense.as_ref().map_or_else(|| key.to_string(), |s| s.lemma.clone());
		let deed = sense.as_ref().and_then(|s| self.ix.rec(s.readings[0].id)).is_some_and(|r| r.is_verb());
		let mut swap = Swap { from, to, lemma, options: Vec::new(), keys: Vec::new(), own: 0, dark: 0, deed };
		let add = |l: Lexicon, swap: &mut Swap| {
			if !measured {
				self.add_fixed(l, at, clean, swap);
			}
			if let Some(s) = &sense {
				self.add_idioms(l, at, s, clean, swap);
			}
		};
		own.iter().for_each(|&l| add(l, &mut swap));
		swap.own = swap.options.len();
		dark.iter().for_each(|&l| add(l, &mut swap));
		swap.dark = swap.options.len().saturating_sub(swap.own);
		rest.iter().for_each(|&l| add(l, &mut swap));
		let was = norm(&at.text[from..swap.to]);
		if let Some(i) = swap.options.iter().position(|o| norm(o) == was) {
			swap.options.remove(i);
			swap.keys.remove(i);
			swap.own -= (i < swap.own) as usize;
		}
		swap.own = swap.own.min(swap.options.len());
		(!swap.options.is_empty()).then_some(swap)
	}

	pub fn swaps(&self, text: &str, own: &[Lexicon], rest: &[Lexicon], dark: Option<Lexicon>, clean: bool, known: &[(usize, F)]) -> Vec<Swap> {
		let spans = words(text);
		let found: Vec<_> = spans.iter().map(|&(a, b)| self.ix.analyse(&text[a..b])).collect();
		let mut out: Vec<Swap> = Vec::new();
		for k in 0..spans.len() {
			if out.last().is_some_and(|s| spans[k].0 < s.to) {
				continue;
			}
			let at = At { text, spans: &spans, found: &found, k };
			let known = known.iter().find(|x| x.0 == spans[k].0).map(|x| x.1);
			out.extend(self.swap(&at, own, rest, dark, clean, known));
		}
		out
	}
}
