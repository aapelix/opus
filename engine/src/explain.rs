//! Explains a word in any form: "talossanikin" is talo + ssa + ni + kin.

use crate::dict::{Index, Rec, WIKT};
use crate::morph::*;
use crate::text::{last, norm, runes, sort, strip, unique};

/// Piece is a part of a form and what it means, if it means something.
#[derive(Clone, PartialEq)]
pub struct Piece {
	pub text: String,
	pub means: String,
}

/// Reading is a way to make a form of an entry. Its first piece is the lemma,
/// or a form that can't be cut.
pub struct Reading {
	pub id: u32,
	pub pieces: Vec<Piece>,
}

/// The names of the cases in the order of F, each with what it answers.
const CASES: [(&str, &str); 12] = [
	("nominatiivi", "kuka? mikä?"),
	("genetiivi", "kenen? minkä?"),
	("partitiivi", "ketä? mitä?"),
	("essiivi", "minä? millaisena?"),
	("translatiivi", "miksi? millaiseksi?"),
	("inessiivi", "missä?"),
	("elatiivi", "mistä?"),
	("illatiivi", "mihin?"),
	("adessiivi", "millä?"),
	("ablatiivi", "miltä?"),
	("allatiivi", "mille?"),
	("abessiivi", "mitä ilman?"),
];
/// The endings of the cases from the essive on. The illative has many.
const ENDS: [&str; 9] = ["na", "ksi", "ssa", "sta", "", "lla", "lta", "lle", "tta"];
const WHO: [&str; 6] = ["minä", "sinä", "hän", "me", "te", "he"];
const PERSONS: [&str; 6] = ["n", "t", "", "mme", "tte", "vat"];
const OWNERS: [(&str, &str); 5] = [("ni", "minun"), ("si", "sinun"), ("nsa", "hänen tai heidän"), ("mme", "meidän"), ("nne", "teidän")];
/// The clitics in groups, the last in a word first.
const CLITICS: [&[(&str, &str)]; 3] = [
	&[("han", "pehmentää tai muistuttaa"), ("s", "tuttavallinen sävy")],
	&[("ko", "kysymys"), ("pa", "painottaa")],
	&[("kin", "myös"), ("kaan", "myöskään")],
];
const DONE: &str = "partisiippi: joka on tehty";
const PLURAL: &str = "monikko";
/// The most letters a form may have after what it shares with a listed one.
const LONGEST_END: usize = 10;

fn piece(text: &str, means: impl Into<String>) -> Piece {
	Piece { text: text.to_string(), means: means.into() }
}

/// cut takes an ending off, with back or front vowels.
fn cut<'a>(w: &'a str, end: &str) -> Option<(&'a str, &'a str)> {
	let at = w.len().checked_sub(harmony(w.ends_with(end), end).len())?;
	let (stem, tail) = w.split_at_checked(at)?;
	(tail == end || tail == harmony(false, end)).then_some((stem, tail))
}

/// passive takes off a passive ending, which may start with one t or two.
fn passive<'a>(w: &'a str, end: &str) -> Option<&'a str> {
	let (stem, tail) = cut(w, end)?;
	Some(if stem.ends_with('t') { &w[stem.len() - 1..] } else { tail })
}

/// clitics gives each way to take clitics off, none first.
fn clitics(w: &str) -> Vec<(&str, Vec<Piece>)> {
	let mut out = vec![(w, Vec::new())];
	for (i, group) in CLITICS.iter().enumerate() {
		for k in 0..out.len() {
			let (w, after) = out[k].clone();
			for (end, means) in *group {
				if let Some((stem, tail)) = cut(w, end).filter(|x| runes(x.0) > 1) {
					out.push((stem, [vec![piece(tail, format!("liite: {means}"))], after.clone()].concat()));
				}
			}
		}
		if i == 1 {
			// An s is only after another clitic: "onkos".
			out.retain(|(_, p)| p.first().is_none_or(|p| p.text != "s"));
		}
	}
	out
}

/// owner reads the possessive suffix that w has after stem.
fn owner(w: &str, stem: &str, short: bool) -> Option<Piece> {
	let end = w.strip_prefix(stem)?;
	let own = |who: &str| piece(end, format!("omistusliite: {who}"));
	if let Some(o) = OWNERS.iter().find(|o| o.0 == end || end == "nsä" && o.0 == "nsa") {
		return Some(own(o.1));
	}
	let (vowel, before) = (last(stem)?, last(strip(stem, 1)));
	(short && before != Some(vowel) && end.strip_suffix('n').is_some_and(|e| e.chars().eq([vowel]))).then(|| own(OWNERS[2].1))
}

fn case(i: usize) -> String {
	[CASES[i].0, ": ", CASES[i].1].concat()
}

/// case_of cuts a form in a case, which lacks its last n before a possessive
/// suffix. It gives what the form means without an ending, or its endings.
fn case_of(all: &Forms, f: F, form: &str, owned: bool) -> Option<(String, Vec<Piece>)> {
	let n = f.number() - NOM_SG.number();
	let (plural, i) = (n >= 12, n % 12);
	let bare = |name: &str| Some((name.to_string(), Vec::new()));
	match f {
		NOM_SG => return bare("nominatiivi"),
		GEN_SG if owned => return bare("genetiivi"),
		NOM_PL if owned => return bare("monikon nominatiivi"),
		NOM_PL => return Some((String::new(), vec![piece(cut(form, "t")?.1, PLURAL)])),
		ACC_SG | ACC_PL => return Some((String::new(), vec![piece(cut(form, "t")?.1, "akkusatiivi: kenet?")])),
		_ => {}
	}
	let whole = |means: String, tail: &str| Some((String::new(), vec![piece(tail, means)]));
	let several = |stem: &str, tail: &str, means: String| {
		let mark = stem.strip_suffix(['i', 'j']).map(|s| piece(&stem[s.len()..], PLURAL));
		Some((String::new(), mark.into_iter().chain([piece(tail, means)]).collect()))
	};
	if f == INS_PL {
		let (stem, tail) = cut(form, "n")?;
		return several(stem, tail, "instruktiivi: miten?".into());
	}
	let (stem, tail) = match (i, plural) {
		// "Meidän".
		(1, false) => cut(form, "dan").filter(|x| x.0.ends_with("ei")).or_else(|| cut(form, "n"))?,
		(1, true) => ["tten", "den", "ten", "en", "n"].iter().find_map(|e| cut(form, if owned { strip(e, 1) } else { e }))?,
		(2, false) => {
			let long = all.of(tag(NOM_SG)).any(|s| cut(form, "tta").is_some_and(|x| x.0 == s));
			cut(form, if long { "tta" } else { "ta" }).or_else(|| cut(form, "a"))?
		}
		(2, true) => cut(form, "ta").filter(|x| x.0.ends_with('i')).or_else(|| cut(form, "a"))?,
		(7, _) => {
			let stems = all.of(tag(if plural { ESS_PL } else { ESS_SG })).map(|s| strip(s, 2));
			let tail = stems.filter_map(|s| form.strip_prefix(s)).find(|t| !t.is_empty())?;
			(&form[..form.len() - tail.len()], tail)
		}
		(4, _) if owned => cut(form, "kse")?,
		_ => cut(form, ENDS.get(i - 3)?)?,
	};
	if plural { several(stem, tail, case(i)) } else { whole(case(i), tail) }
}

/// verb_of cuts a finite form or infinitive as case_of does.
fn verb_of(all: &Forms, f: F, form: &str) -> Option<(String, Vec<Piece>)> {
	let one = |tail: &str, means: &str| Some((String::new(), vec![piece(tail, means)]));
	let two = |tail: &str, means: &str, mark: &str, first: &str| {
		let (stem, tail) = cut(form, tail)?;
		Some((String::new(), vec![piece(cut(stem, mark)?.1, first), piece(tail, means)]))
	};
	match f {
		IMP_2SG => return Some(("käsky: sinä tai kielteinen preesens: en, et, ei".into(), Vec::new())),
		IMP_3SG => return one(cut(form, "koon")?.1, "käsky: hän"),
		IMP_1PL => return one(cut(form, "kaamme")?.1, "käsky: me"),
		IMP_2PL => return one(cut(form, "kaa")?.1, "käsky: te"),
		IMP_3PL => return one(cut(form, "koot")?.1, "käsky: he"),
		IMP_PASS => return one(passive(form, "takoon")?, "käsky: passiivi"),
		INF1 => return Some(("perusmuoto".into(), Vec::new())),
		INF2_INE => return two("ssa", "inessiivi: milloin?", "e", "2. infinitiivi"),
		INF2_INS => return two("n", "instruktiivi: miten?", "e", "2. infinitiivi"),
		INF2_PASS => {
			let (stem, tail) = cut(form, "ssa")?;
			return Some((String::new(), vec![piece(passive(stem, "tae")?, "2. infinitiivi, passiivi"), piece(tail, "inessiivi: milloin?")]));
		}
		_ => {}
	}
	let third = [(INF3_INE, "ssa", 5), (INF3_ELA, "sta", 6), (INF3_ILL, "an", 7), (INF3_ADE, "lla", 8), (INF3_ABE, "tta", 11)];
	if let Some((_, end, i)) = third.iter().find(|x| x.0 == f) {
		return two(end, &case(*i), "ma", "3. infinitiivi");
	}
	if f == INF3_INS {
		return two("n", "instruktiivi", "ma", "3. infinitiivi");
	}
	let p = f.person()?;
	if p == 6 {
		return match f {
			PRES_PASS => one(&form[strip(form, 4).len()..], "passiivi, preesens"),
			PAST_PASS => one(passive(form, "tiin")?, "passiivi, imperfekti"),
			COND_PASS => one(passive(form, "taisiin")?, "passiivi, konditionaali"),
			_ => one(passive(form, "taneen")?, "passiivi, potentiaali"),
		};
	}
	let present = (PRES_1SG..PAST_1SG).contains(&f);
	if present && p == 2 {
		return Some(("hän, preesens".into(), Vec::new()));
	}
	let (stem, tail) = cut(form, PERSONS[p])?;
	if present {
		return one(tail, &[WHO[p], ", preesens"].concat());
	}
	let (mark, name) = if f.past() {
		// "Haluta" has "si", but "nousta" only "i".
		let long = all.first(tag(INF1)).and_then(|s| cut(s, "ta")).is_some_and(|x| last(x.0).is_some_and(vowel));
		let si = cut(stem, "si").filter(|x| long && !x.0.ends_with('t'));
		(si.or_else(|| cut(stem, "i"))?.1, "imperfekti")
	} else if f.potential() {
		(&stem[strip(stem, if p == 2 { 3 } else { 2 }).len()..], "potentiaali: ehkä")
	} else {
		(cut(stem, "isi")?.1, "konditionaali")
	};
	if p == 2 {
		return one(mark, &[name, ", hän"].concat());
	}
	Some((String::new(), vec![piece(mark, name), piece(tail, WHO[p])]))
}

/// Match looks for the ways to make a word of an entry.
struct Match<'a> {
	w: &'a str,
	id: u32,
	lemma: &'a str,
	out: &'a mut Vec<Reading>,
}

impl Match<'_> {
	/// push adds a reading with the endings of made, which come before those of
	/// the form itself. A form that can't be cut is shown whole.
	fn push(&mut self, made: &[Piece], form: &str, cut: Option<(String, Vec<Piece>)>, name: &str, own: Option<Piece>) {
		let mut pieces = match cut {
			Some((means, ends)) => {
				let mut p = vec![piece(self.lemma, "")];
				p.extend_from_slice(made);
				if made.is_empty() {
					p[0].means = means;
				}
				p.extend(ends);
				p
			}
			None => vec![piece(form, name)],
		};
		pieces.extend(own);
		self.out.push(Reading { id: self.id, pieces });
	}

	fn nominal(&mut self, all: &Forms, made: &[Piece]) {
		for (t, form) in all.iter().filter(|x| x.0.case == NONE && x.0.form < STEM) {
			let form = &*norm(form);
			let n = t.form.number() - NOM_SG.number();
			let name = if n < 24 { [if n >= 12 { "monikon " } else { "" }, CASES[n % 12].0].concat() } else { String::new() };
			if form == self.w {
				self.push(made, form, case_of(all, t.form, form, false), &name, None);
			}
			if let Some((stem, short)) = possessive_stem(all, t, form)
				&& let Some(own) = owner(self.w, &norm(&stem), short)
			{
				let mut ends = case_of(all, t.form, &stem, true);
				if t.form == PAR_SG
					&& made.iter().any(|p| p.means == DONE)
					&& let Some((_, ends)) = &mut ends
				{
					ends[0].means = "partitiivi: tekemisen jälkeen".into();
				}
				self.push(made, &stem, ends, &name, Some(own));
			}
			if t.form == ESS_PL {
				let stem = strip(form, 2);
				if let Some(own) = owner(self.w, &[stem, "ne"].concat(), true) {
					let ends = vec![piece("i", PLURAL), piece("ne", "komitatiivi: minkä kanssa?")];
					self.push(made, form, stem.ends_with('i').then_some((String::new(), ends)), "komitatiivi", Some(own));
				}
			}
		}
	}

	fn verb(&mut self, all: &Forms) {
		for (t, form) in all.iter().filter(|x| x.0.case == NONE && !x.0.form.pcp() && x.0.form >= PRES_1SG && x.0.form != INF4) {
			let form = &*norm(form);
			if form == self.w {
				self.push(&[], form, verb_of(all, t.form, form), "", None);
			}
			if let Some((means, end)) = negated(t.form, form, self.w) {
				self.push(&[], form, Some((String::new(), vec![piece(end, means)])), "", None);
			}
			let with = |stem: &str| owner(self.w, stem, true);
			if matches!(t.form, INF2_INE | INF3_ADE | INF3_ABE)
				&& let Some(own) = with(form)
			{
				self.push(&[], form, verb_of(all, t.form, form), "", Some(own));
			}
			let end = harmony(form.ends_with('a'), "maisilla");
			let (stem, end, means) = match t.form {
				INF1 => (form, "kse", "1. infinitiivin pitkä muoto: jotta"),
				INF3_INE => (strip(form, 5), &*end, "5. infinitiivi: juuri tekemässä"),
				_ => continue,
			};
			if let Some(own) = with(&[stem, end].concat()) {
				self.push(&[], form, Some((String::new(), vec![piece(end, means)])), "", Some(own));
			}
		}
	}
}

/// negated tells what w is, if it is what is left of a form after "ei":
/// "käytetään" but "ei käytetä".
fn negated<'a>(f: F, form: &str, w: &'a str) -> Option<(&'static str, &'a str)> {
	let (n, end, means) = match f {
		PRES_PASS => (2, "", "passiivin kielteinen preesens: ei"),
		COND_PASS => (2, "taisi", "passiivin kielteinen konditionaali: ei"),
		POT_PASS => (2, "tane", "passiivin kielteinen potentiaali: ei"),
		IMP_PASS => (2, "tako", "passiivin kielteinen käsky: älköön"),
		IMP_3SG => (2, "ko", "kielteinen käsky: älköön, älkää"),
		POT_3SG => (1, "", "kielteinen potentiaali: ei"),
		_ => return None,
	};
	if strip(form, n) != w {
		return None;
	}
	Some((
		means,
		if end.is_empty() {
			&w[strip(w, 2).len()..]
		} else if end == "ko" {
			cut(w, end)?.1
		} else {
			passive(w, end)?
		},
	))
}

/// alike saves making forms of x that can't be w.
fn alike(x: &str, w: &str) -> bool {
	w.starts_with(&*norm(strip(x, 3)))
}

const PCP: [(F, u8, &[&str], &str); 7] = [
	(PCP_PRES_ACT, 10, &["va"], "partisiippi: joka tekee"),
	(PCP_PRES_PASS, 10, &["ttava", "tava"], "partisiippi: jota tehdään tai pitää tehdä"),
	(PCP_PAST_ACT, 47, &["nut", "nyt"], "partisiippi: joka on tehnyt"),
	(PCP_PAST_PASS, 1, &["ttu", "tty", "tu", "ty"], DONE),
	(PCP_AGENT, 10, &["ma"], "partisiippi: jonkun tekemä"),
	(PCP_NEG, 34, &["maton"], "partisiippi: jota ei ole tehty"),
	(INF4, 38, &["minen"], "teonnimi: tekeminen"),
];

impl Index {
	/// readings gives the ways to make w of the entries that keep takes.
	pub fn readings(&self, w: &str, keep: impl Fn(&Rec) -> bool) -> Vec<Reading> {
		let w = norm(w);
		let mut out = Vec::new();
		if w.contains(char::is_whitespace) {
			return out;
		}
		for (stem, clitics) in clitics(&w) {
			let from = out.len();
			for id in self.near_entries(stem) {
				if let Some(r) = self.rec(id).filter(&keep) {
					self.match_entry(&r, Match { w: stem, id, lemma: r.lemma, out: &mut out });
				}
			}
			for r in &mut out[from..] {
				r.pieces.extend_from_slice(&clitics);
			}
		}
		out
	}

	/// near_entries gives the entries that w may be an unlisted form of.
	fn near_entries(&self, w: &str) -> Vec<u32> {
		let mut ids = self.lookup_all(w);
		for n in 1..=LONGEST_END.min(runes(w).saturating_sub(2)) {
			let stem = strip(w, n);
			for end in ["", "a", "ä", "e", "i", "n", "s", "t", "u", "y", "ut", "yt", "nen", "en", "jen", "na", "nä"] {
				ids.extend(self.lookup_all(&[stem, end].concat()));
			}
		}
		unique(ids)
	}

	fn match_entry(&self, r: &Rec, mut m: Match) {
		if r.has(NEG) {
			let person = negations(r.lemma).iter().position(|f| f == m.w);
			return person.into_iter().for_each(|p| m.push(&[], m.w, None, WHO[p], None));
		}
		let t = &self.tables;
		let all = self.all_forms(m.id);
		if r.is_verb() {
			m.verb(&all);
			for (kind, tn, ends, means) in PCP {
				for x in unique(all.of(tag(kind)).filter(|x| alike(x, m.w)).collect()) {
					let av = match kind {
						PCP_PAST_PASS => past_passive_grade(x),
						PCP_NEG => b'C',
						_ => 0,
					};
					let end = ends.iter().find_map(|e| cut(x, e)).map_or(&x[strip(x, 3).len()..], |x| x.1);
					let (spec, made) = (Spec { tn, av, flags: 0 }, [piece(end, means)]);
					let forms = t.plain(x, spec);
					m.nominal(&forms, &made);
					if kind != INF4 && kind != PCP_AGENT {
						self.compared(&mut m, &forms, (x, 0, &[spec, Spec::default(), Spec::default()]), &made);
					}
				}
			}
			return;
		}
		if matches!(r.specs[0].tn, 0 | 99) {
			// "Kanssani" and "mukaansa" are made of words with no other forms.
			let lemma = norm(r.lemma);
			let stem = lemma.strip_suffix('n').unwrap_or(&lemma);
			if r.has(ADV | PREP | POSTP)
				&& let Some(own) = owner(m.w, stem, stem == lemma)
			{
				m.push(&[], stem, Some(Default::default()), "", Some(own));
			}
			let tn = match r.lemma {
				l if r.has(NUM) && l.ends_with('s') => 45,
				l if l.ends_with("nen") => 38,
				l if l.ends_with("as") || l.ends_with("äs") => 41,
				_ if all.len() > 1 => return m.nominal(&all, &[]),
				_ if lemma == m.w => return m.push(&[], m.w, Some(Default::default()), "", None),
				_ => return,
			};
			return m.nominal(&t.plain(r.lemma, Spec { tn, ..Spec::default() }), &[]);
		}
		m.nominal(&all, &[]);
		if r.has(ADJ | PRON) {
			self.compared(&mut m, &all, (r.lemma, r.cut, &r.specs), &[]);
		}
	}

	/// compared looks for the word among the degrees of an adjective or
	/// participle.
	fn compared(&self, m: &mut Match, all: &Forms, (lemma, cut_at, specs): (&str, usize, &[Spec; 3]), made: &[Piece]) {
		let w = m.w;
		let Some(c) = compare(all, lemma, cut_at, specs) else { return };
		for (words, end, means) in [(&c.adverb, "sti", "miten?"), (&c.more, "mmin", "miten? vertailu"), (&c.most, "immin", "miten? eniten")] {
			for s in words.iter().filter(|s| norm(s) == w) {
				m.push(made, s, cut(s, end).map(|x| (String::new(), vec![piece(x.1, means)])), means, None);
			}
		}
		let t = &self.tables;
		for x in c.better.iter().filter(|x| alike(x, w)) {
			m.nominal(&t.comparative(x), &[made, &[piece("mpi", "vertailu: enemmän")]].concat());
		}
		for x in c.best.iter().filter(|x| alike(x, w)) {
			m.nominal(&t.superlative(x), &[made, &[piece("in", "vertailu: eniten")]].concat());
		}
	}

	/// known gives the entries w is some form of, those with the fewest pieces
	/// first, and old ones only if no other is.
	pub fn known(&self, w: &str) -> Vec<u32> {
		let mut ways = self.readings(w, |_| true);
		sort(&mut ways, |a, b| a.pieces.len().cmp(&b.pieces.len()));
		let mut found = unique(ways.iter().map(|r| r.id).collect());
		let new = |id: &u32| self.rec(*id).is_some_and(|r| r.source <= WIKT);
		if found.iter().any(new) {
			found.retain(new);
		}
		found
	}

	/// explain gives the ways to make w of a lemma. Those with the same pieces
	/// are one, which tells what each may mean.
	pub fn explain(&self, lemma: &str, w: &str) -> Vec<Vec<Piece>> {
		let mut out: Vec<Vec<Piece>> = Vec::new();
		for r in self.readings(w, |r| norm(r.lemma) == norm(lemma)) {
			let same = out.iter_mut().find(|p| p.iter().map(|x| &x.text).eq(r.pieces.iter().map(|x| &x.text)));
			let Some(p) = same else {
				out.push(r.pieces);
				continue;
			};
			for (a, b) in p.iter_mut().zip(r.pieces) {
				if !b.means.is_empty() && !a.means.split(" tai ").any(|x| x == b.means) && a.means != b.means {
					a.means = if a.means.is_empty() { b.means } else { [&a.means, " tai ", &b.means].concat() };
				}
			}
		}
		out
	}
}
