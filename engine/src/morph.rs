use std::borrow::Cow;

use crate::text::{last, lower, norm, runes, sort, strip, unique};

macro_rules! forms {
	($($id:ident $name:literal)*) => {
		#[allow(non_camel_case_types)]
		#[allow(dead_code)]
		enum N { $($id),* }
		const NAMES: &[&str] = &[$($name),*];
		$(#[allow(dead_code)] pub const $id: F = F(N::$id as u8);)*
	};
}

/// F names an inflected form, such as "ine.sg".
#[derive(Clone, Copy, PartialEq, PartialOrd)]
pub struct F(u8);

// The order matters: see the methods of F.
forms! {
	NONE ""
	NOM_SG "nom.sg" GEN_SG "gen.sg" PAR_SG "par.sg" ESS_SG "ess.sg" TRA_SG "tra.sg" INE_SG "ine.sg"
	ELA_SG "ela.sg" ILL_SG "ill.sg" ADE_SG "ade.sg" ABL_SG "abl.sg" ALL_SG "all.sg" ABE_SG "abe.sg"
	NOM_PL "nom.pl" GEN_PL "gen.pl" PAR_PL "par.pl" ESS_PL "ess.pl" TRA_PL "tra.pl" INE_PL "ine.pl"
	ELA_PL "ela.pl" ILL_PL "ill.pl" ADE_PL "ade.pl" ABL_PL "abl.pl" ALL_PL "all.pl" ABE_PL "abe.pl"
	INS_PL "ins.pl" ACC_PL "acc.pl" ACC_SG "acc.sg" STEM "stem"
	PRES_1SG "pres.1sg" PRES_2SG "pres.2sg" PRES_3SG "pres.3sg" PRES_1PL "pres.1pl" PRES_2PL "pres.2pl" PRES_3PL "pres.3pl" PRES_PASS "pres.pass"
	PAST_1SG "past.1sg" PAST_2SG "past.2sg" PAST_3SG "past.3sg" PAST_1PL "past.1pl" PAST_2PL "past.2pl" PAST_3PL "past.3pl" PAST_PASS "past.pass"
	COND_1SG "cond.1sg" COND_2SG "cond.2sg" COND_3SG "cond.3sg" COND_1PL "cond.1pl" COND_2PL "cond.2pl" COND_3PL "cond.3pl" COND_PASS "cond.pass"
	POT_1SG "pot.1sg" POT_2SG "pot.2sg" POT_3SG "pot.3sg" POT_1PL "pot.1pl" POT_2PL "pot.2pl" POT_3PL "pot.3pl" POT_PASS "pot.pass"
	IMP_2SG "imp.2sg" IMP_3SG "imp.3sg" IMP_1PL "imp.1pl" IMP_2PL "imp.2pl" IMP_3PL "imp.3pl" IMP_PASS "imp.pass"
	INF1 "inf1" INF2_INE "inf2.ine" INF2_INS "inf2.ins" INF2_PASS "inf2.pass"
	INF3_INE "inf3.ine" INF3_ELA "inf3.ela" INF3_ILL "inf3.ill" INF3_ADE "inf3.ade" INF3_ABE "inf3.abe" INF3_INS "inf3.ins"
	INF4 "inf4"
	PCP_PRES_ACT "pcp.pres.act" PCP_PRES_PASS "pcp.pres.pass" PCP_PAST_ACT "pcp.past.act" PCP_PAST_PASS "pcp.past.pass"
	PCP_AGENT "pcp.agent" PCP_NEG "pcp.neg"
}

impl F {
	pub fn name(self) -> &'static str {
		NAMES[self.0 as usize]
	}
	/// named finds the form with a name.
	pub fn named(s: &str) -> Option<F> {
		NAMES.iter().position(|&n| n == s).map(|i| F(i as u8))
	}
	pub fn number(self) -> usize {
		self.0 as usize
	}
	/// numbered undoes number.
	pub fn numbered(n: usize) -> F {
		F(n as u8)
	}
	/// plus is the form n after self.
	pub fn plus(self, n: usize) -> F {
		F(self.0 + n as u8)
	}
	fn plural(self) -> bool {
		(NOM_PL..=ACC_PL).contains(&self)
	}
	/// finite is true in the present, past and conditional.
	pub fn finite(self) -> bool {
		(PRES_1SG..=COND_PASS).contains(&self)
	}
	pub fn past(self) -> bool {
		(PAST_1SG..=PAST_PASS).contains(&self)
	}
	pub fn potential(self) -> bool {
		(POT_1SG..=POT_PASS).contains(&self)
	}
	pub fn command(self) -> bool {
		(IMP_2SG..=IMP_PASS).contains(&self)
	}
	pub fn pcp(self) -> bool {
		self >= PCP_PRES_ACT
	}
	/// person is the place of a verb form in its row: 0 for "minä" to 5 for
	/// "he" and 6 for the passive.
	pub fn person(self) -> Option<usize> {
		(PRES_1SG..=POT_PASS).contains(&self).then(|| (self.0 - PRES_1SG.0) as usize % 7)
	}
}

pub const SUBST: u16 = 1;
pub const ADJ: u16 = 1 << 1;
pub const VERB: u16 = 1 << 2;
pub const ADV: u16 = 1 << 3;
pub const INTERJ: u16 = 1 << 4;
pub const PRON: u16 = 1 << 5;
pub const NUM: u16 = 1 << 6;
pub const CONJ: u16 = 1 << 7;
pub const PREP: u16 = 1 << 8;
pub const POSTP: u16 = 1 << 9;
pub const ABBR: u16 = 1 << 10;
pub const NEG: u16 = 1 << 11;

pub const GRADE_MAY_STAY: u8 = 2;
pub const PLURAL_ONLY: u8 = 4;

/// Spec is an inflection type of Kotus: its number, the letter of its
/// consonant gradation and flags.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Spec {
	pub tn: u8,
	pub av: u8,
	pub flags: u8,
}

impl Spec {
	pub fn is_verb(&self) -> bool {
		(52..=78).contains(&self.tn)
	}
}

/// Tag names a form, and for a participle the case it is in.
#[derive(Clone, Copy, PartialEq)]
pub struct Tag {
	pub form: F,
	pub case: F,
}

pub const fn tag(form: F) -> Tag {
	Tag { form, case: NONE }
}

struct Item {
	tag: Tag,
	at: u32,
	end: u32,
}

/// Forms are the forms of a word, their texts one after another in one
/// string. Each starts with pre, the start of a compound that does not inflect.
#[derive(Default)]
pub struct Forms {
	pre: String,
	text: String,
	items: Vec<Item>,
}

impl Forms {
	pub fn new(pre: &str) -> Forms {
		Forms { pre: pre.to_string(), text: String::with_capacity(512), items: Vec::with_capacity(32) }
	}
	pub fn len(&self) -> usize {
		self.items.len()
	}
	pub fn text(&self, i: usize) -> &str {
		&self.text[self.items[i].at as usize..self.items[i].end as usize]
	}
	pub fn tag(&self, i: usize) -> Tag {
		self.items[i].tag
	}
	pub fn iter(&self) -> impl Iterator<Item = (Tag, &str)> {
		self.items.iter().map(|x| (x.tag, &self.text[x.at as usize..x.end as usize]))
	}
	/// of gives the texts of a form.
	pub fn of(&self, t: Tag) -> impl Iterator<Item = &str> {
		self.iter().filter(move |x| x.0 == t).map(|x| x.1)
	}
	pub fn first(&self, t: Tag) -> Option<&str> {
		self.of(t).next()
	}
	pub fn append(&mut self, more: Forms) {
		let by = self.text.len() as u32;
		self.text.push_str(&more.text);
		self.items.extend(more.items.iter().map(|x| Item { tag: x.tag, at: x.at + by, end: x.end + by }));
	}
	/// shrink gives back the room not used, for forms that are kept.
	pub fn shrink(&mut self) {
		self.text.shrink_to_fit();
		self.items.shrink_to_fit();
	}
	fn start(&mut self) -> usize {
		self.text.push_str(&self.pre);
		self.text.len()
	}
	/// end makes a form of what was written since start.
	fn end(&mut self, f: F, start: usize) {
		let at = (start - self.pre.len()) as u32;
		self.items.push(Item { tag: tag(f), at, end: self.text.len() as u32 });
	}
	pub fn add(&mut self, f: F, parts: &[&str]) {
		let s = self.start();
		parts.iter().for_each(|p| self.text.push_str(p));
		self.end(f, s);
	}
	/// put adds stem with an ending in which A, O and U follow vowel harmony.
	fn put(&mut self, f: F, stem: &str, ending: &str, back: bool) {
		let s = self.start();
		self.text.push_str(stem);
		attach(&mut self.text, s, ending, back);
		self.end(f, s);
	}
	fn made(&mut self, f: F, t: &Tr, w: &Word) {
		let s = self.start();
		t.apply(w, &mut self.text);
		self.end(f, s);
	}
	fn bare(&self, i: usize) -> &str {
		&self.text(i)[self.pre.len()..]
	}
	fn set(&mut self, i: usize, parts: &[&str]) {
		let at = self.text.len() as u32;
		self.start();
		parts.iter().for_each(|p| self.text.push_str(p));
		(self.items[i].at, self.items[i].end) = (at, self.text.len() as u32);
	}
	/// swap_start changes how each form after at starts, if it starts with from.
	fn swap_start(&mut self, at: usize, from: &str, to: &str) {
		for i in at..self.items.len() {
			if let Some(rest) = self.bare(i).strip_prefix(from) {
				let rest = rest.to_string();
				self.set(i, &[to, &rest]);
			}
		}
	}
	/// vary adds to each form after at that starts with from one that starts
	/// with to.
	fn vary(&mut self, at: usize, from: &str, to: &str) {
		for i in at..self.items.len() {
			if let Some(rest) = self.bare(i).strip_prefix(from) {
				let rest = rest.to_string();
				self.add(self.items[i].tag.form, &[to, &rest]);
			}
		}
	}
	/// lead puts one of the texts of a form after at before the others.
	fn lead(&mut self, at: usize, f: F, text: &str) {
		let mut of = (at..self.items.len()).filter(|&i| self.items[i].tag.form == f);
		if let Some(first) = of.next()
			&& let Some(i) = of.find(|&i| self.bare(i) == text)
		{
			self.items[first..=i].rotate_right(1);
		}
	}
	/// dedup takes out each form after at that is there twice.
	fn dedup(&mut self, at: usize) {
		let mut i = at;
		while i < self.items.len() {
			let twice = (at..i).any(|j| self.items[j].tag == self.items[i].tag && self.text(j) == self.text(i));
			if twice {
				self.items.remove(i);
			} else {
				i += 1;
			}
		}
	}
}

type Pairs = &'static [(&'static str, &'static str)];

fn gradation(av: u8) -> Pairs {
	match av {
		b'A' => &[("kk", "k")],
		b'B' => &[("pp", "p")],
		b'C' => &[("tt", "t")],
		b'D' => &[("k", "")],
		b'E' => &[("p", "v")],
		b'F' => &[("t", "d")],
		b'G' => &[("nk", "ng")],
		b'H' => &[("mp", "mm")],
		b'I' => &[("lt", "ll")],
		b'J' => &[("nt", "nn")],
		b'K' => &[("rt", "rr")],
		b'L' => &[("lk", "lj"), ("rk", "rj"), ("hk", "hj")],
		b'M' => &[("uk", "uv"), ("yk", "yv")],
		_ => &[],
	}
}

/// replace_last swaps the last of the pairs found in word. A lone letter does
/// not match half of a double one.
fn replace_last(word: &str, av: u8, strong: bool) -> Cow<'_, str> {
	let w = word.as_bytes();
	let mut best: Option<(usize, usize, &str)> = None;
	for &(a, b) in gradation(av) {
		let (from, to) = if strong { (b, a) } else { (a, b) };
		let p = from.as_bytes();
		for i in (0..(w.len() + 1).saturating_sub(p.len())).rev() {
			if !w[i..].starts_with(p) || p.len() == 1 && (i > 0 && w[i - 1] == p[0] || w.get(i + 1) == Some(&p[0])) {
				continue;
			}
			if best.is_none_or(|b| i > b.0) {
				best = Some((i, p.len(), to));
			}
			break;
		}
	}
	match best {
		Some((i, n, to)) => [&word[..i], to, &word[i + n..]].concat().into(),
		None => word.into(),
	}
}

pub fn vowel(c: char) -> bool {
	matches!(c, 'a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'ä' | 'ö' | 'å')
}

fn weaken(w: &str, av: u8) -> Cow<'_, str> {
	// "Kevätaika" is a time, "juhannustaika" is magic.
	let time =
		|w: &str| w.ends_with("aika") && (!w.ends_with("taika") || ["ajast", "kevät", "lyhyt", "evät"].iter().any(|t| w[..w.len() - 4].ends_with(t)));
	if av == b'D' && (w.ends_with("poika") || time(w)) {
		return [&w[..w.len() - 3], "ja"].concat().into();
	}
	replace_last(w, av, false)
}

fn strengthen(w: &str, av: u8) -> Cow<'_, str> {
	if av != b'D' {
		return replace_last(w, av, true);
	}
	match w.rfind(vowel) {
		Some(i) => [&w[..i], "k", &w[i..]].concat().into(),
		None => w.into(),
	}
}

pub fn is_back(w: &str) -> bool {
	// The y of "playboy" is said as an i.
	let w = w.strip_suffix('y').filter(|w| last(w).is_some_and(vowel)).unwrap_or(w);
	w.chars().rev().find(|c| "aouäöy".contains(*c)).is_some_and(|c| "aou".contains(c))
}

/// echo gives the vowel an ending such as -Vn repeats after w.
fn echo(w: &str) -> Option<char> {
	let mut end = w.strip_suffix('h').unwrap_or(w).chars().rev();
	let (z, y) = (end.next()?, end.next());
	match z {
		':' => y.map(letter),
		'y' if y.is_some_and(|c| "aeou".contains(c)) => Some('i'),
		'é' | 'è' => Some('e'),
		_ => w.chars().rev().find(|&c| vowel(c)),
	}
}

/// letter gives the last vowel in the name of a letter: "koo", "tee".
fn letter(c: char) -> char {
	match lower(c) {
		'a' | 'å' => 'a',
		'h' | 'k' | 'o' => 'o',
		'i' | 'j' => 'i',
		'q' | 'u' => 'u',
		'y' => 'y',
		'ä' | 'f' | 'l' | 'm' | 'n' | 'r' | 's' | 'x' | 'z' => 'ä',
		'ö' => 'ö',
		_ => 'e',
	}
}

/// spelled reports whether a word is said letter by letter, as "CD" is.
fn spelled(tn: usize, w: &str) -> bool {
	let end = w.rsplit('-').next().unwrap_or(w);
	(tn == 10 || tn == 18) && (last(end).is_some_and(char::is_uppercase) || ["atk", "tv", "www", "oy", "oyj", "ry", "v", "r", "s"].contains(&end))
}

#[derive(Clone, Copy, PartialEq)]
enum Grade {
	Keep,
	Weak,
	Strong,
}

/// Tr turns a word into a stem or form: "~2etAAn" takes the weak grade, drops
/// two letters and adds an ending. "^" takes the strong grade and "$" shortens
/// uo, yö and ie.
struct Tr {
	grade: Grade,
	simple: bool,
	drop: usize,
	add: &'static str,
}

impl Tr {
	fn new(s: &'static str) -> Tr {
		let (grade, s) = match s.as_bytes()[0] {
			b'~' => (Grade::Weak, &s[1..]),
			b'^' => (Grade::Strong, &s[1..]),
			_ => (Grade::Keep, s),
		};
		let (simple, s) = s.strip_prefix('$').map_or((false, s), |s| (true, s));
		Tr { grade, simple, drop: (s.as_bytes()[0] - b'0') as usize, add: &s[1..] }
	}

	fn list(s: &'static str) -> Vec<Tr> {
		s.split(',').map(Tr::new).collect()
	}

	fn apply(&self, w: &Word, out: &mut String) {
		let start = out.len();
		match self.grade {
			Grade::Keep => out.push_str(strip(w.lemma, self.drop)),
			Grade::Weak => out.push_str(strip(&w.weak, self.drop)),
			Grade::Strong => out.push_str(&strengthen(strip(w.lemma, self.drop), w.av)),
		}
		if self.simple {
			for (from, to) in [("uo", "o"), ("yö", "ö"), ("ie", "e")] {
				if out[start..].ends_with(from) {
					out.truncate(out.len() - from.len());
					out.push_str(to);
					break;
				}
			}
		}
		attach(out, start, self.add, w.back);
		if let (Grade::Weak, Some(gap)) = (self.grade, w.gap) {
			// "raa'an", "ko'oissa": a lost k leaves a mark between two of the same
			// vowel.
			let mut b = out[start..].char_indices().skip(gap - 1);
			let x = out[start..].chars().nth(gap.wrapping_sub(2));
			if let (Some((_, y)), Some((i, z)), next) = (b.next(), b.next(), b.next())
				&& (x.is_some_and(vowel) || z == 'i' || next.is_some_and(|n| n.1 == 'i'))
				&& vowel(y) && y == z
			{
				out.insert(start + i, '\'');
			}
		}
	}

	fn made(&self, w: &Word) -> String {
		let mut s = String::with_capacity(32);
		self.apply(w, &mut s);
		s
	}
}

/// attach adds an ending to the stem that starts at start. A, O and U follow
/// vowel harmony and V repeats the last vowel.
fn attach(out: &mut String, start: usize, ending: &str, back: bool) {
	for c in ending.chars() {
		out.push(match c {
			'A' => {
				if back {
					'a'
				} else {
					'ä'
				}
			}
			'O' => {
				if back {
					'o'
				} else {
					'ö'
				}
			}
			'U' => {
				if back {
					'u'
				} else {
					'y'
				}
			}
			'V' => match echo(&out[start..]) {
				Some(v) => v,
				None => continue,
			},
			c => c,
		});
	}
}

/// Word is what the forms of one word are made from.
struct Word<'a> {
	lemma: &'a str,
	weak: Cow<'a, str>,
	av: u8,
	back: bool,
	/// gap is where the weak grade lost a k, counted in letters.
	gap: Option<usize>,
}

impl<'a> Word<'a> {
	fn new(lemma: &'a str, av: u8, back: bool) -> Word<'a> {
		let weak = weaken(lemma, av);
		let gap = if av == b'D' && runes(&weak) < runes(lemma) {
			lemma.chars().zip(weak.chars()).position(|(a, b)| a != b).filter(|&g| g >= 1)
		} else {
			None
		};
		Word { lemma, weak, av, back, gap }
	}
}

struct Noun {
	strong: Vec<Tr>,
	weak: Vec<Tr>,
	par: Vec<Tr>,
	ill: Vec<Tr>,
	pl_strong: Vec<Tr>,
	pl_weak: Vec<Tr>,
	gen_pl: Vec<Tr>,
	par_pl: Vec<Tr>,
	ill_pl: Vec<Tr>,
}

const TYPES: usize = 102;

pub struct Tables {
	nouns: [Option<Noun>; TYPES],
	verbs: [Vec<Vec<Tr>>; TYPES],
	harmony: Vec<(&'static str, bool)>,
	/// The words that take both: "analyysia", "analyysiä".
	both: Vec<&'static str>,
}

fn rows(s: &'static str) -> impl Iterator<Item = (usize, Vec<&'static str>)> {
	s.lines().map(|l| {
		let c: Vec<&str> = l.split('|').collect();
		(c[0].bytes().fold(0, |n, d| 10 * n + (d - b'0') as usize), c)
	})
}

impl Tables {
	pub fn new() -> Tables {
		let mut t = Tables { nouns: [const { None }; TYPES], verbs: [const { Vec::new() }; TYPES], harmony: Vec::new(), both: Vec::new() };
		for (tn, c) in rows(include_str!("../text/nouns.txt")) {
			t.nouns[tn] = Some(Noun {
				strong: Tr::list(c[1]),
				weak: Tr::list(c[2]),
				par: Tr::list(c[3]),
				ill: if c[4] == "=" { Vec::new() } else { Tr::list(c[4]) },
				pl_strong: Tr::list(c[5]),
				pl_weak: Tr::list(c[6]),
				gen_pl: Tr::list(c[7]),
				par_pl: Tr::list(c[8]),
				ill_pl: Tr::list(c[9]),
			});
		}
		for (tn, c) in rows(include_str!("../text/verbs.txt")) {
			t.verbs[tn].push(c[1..].iter().map(|s| Tr::new(s)).collect());
		}
		let listed = [include_str!("../text/harmony.txt"), include_str!("../text/harmony-own.txt")];
		let listed = listed.into_iter().flat_map(str::lines).filter(|l| !l.starts_with('#'));
		for (w, vowels) in listed.filter_map(|l| l.split_once(' ')) {
			if vowels == "aä" { t.both.push(w) } else { t.harmony.push((w, vowels == "a")) }
		}
		sort(&mut t.harmony, |a, b| a.cmp(b));
		t
	}

	pub fn listed_harmony(&self, lemma: &str) -> Option<bool> {
		self.harmony.binary_search_by(|x| x.0.cmp(lemma)).ok().map(|i| self.harmony[i].1)
	}

	/// harmony is true of a word that takes back vowels.
	pub fn harmony(&self, lemma: &str) -> bool {
		self.listed_harmony(lemma).unwrap_or_else(|| is_back(lemma))
	}

	/// entry gives the forms of a dictionary entry whose first cut bytes do
	/// not inflect, or inflect as front does.
	pub fn entry(&self, lemma: &str, cut: usize, specs: &[Spec; 3], front: Spec) -> Forms {
		if let Some(out) = self.agreeing(lemma) {
			return out;
		}
		let (pre, head) = lemma.split_at(cut);
		let back = self.listed_harmony(lemma).unwrap_or_else(|| self.harmony(head));
		let double = front.tn != 0 && !pre.is_empty();
		let mut out = Forms::new(if double { "" } else { pre });
		for s in specs.iter().filter(|s| s.tn != 0) {
			self.forms(head, *s, back, &mut out);
			if self.both.contains(&head) {
				self.forms(head, *s, !back, &mut out);
				out.dedup(0);
			}
		}
		if double {
			let heads = out;
			let mut fronts = Forms::new("");
			self.forms(pre, front, self.harmony(pre), &mut fronts);
			out = Forms::new("");
			for (t, h) in heads.iter() {
				for f in fronts.of(t) {
					out.add(t.form, &[f, h]);
				}
			}
			// "Isoveljen" is as good as "isonveljen".
			if ["iso", "oma"].contains(&pre) {
				for (t, h) in heads.iter().filter(|x| x.0.form != NOM_SG) {
					out.add(t.form, &[pre, h]);
				}
			}
		}
		if out.items.is_empty() {
			out.pre.clear();
			out.add(NOM_SG, &[lemma]);
		}
		out
	}

	/// agreeing gives the forms of a word whose every part inflects, such as
	/// "kaksikymmentä".
	fn agreeing(&self, lemma: &str) -> Option<Forms> {
		let hour = ["aamu", "ilta"].into_iter().find(|h| lemma.starts_with(h)).unwrap_or("");
		let parts = parts(&lemma[hour.len()..])?;
		if parts.len() < 2 || !parts.iter().any(|p| p.joins) {
			return None;
		}
		let all: Vec<Forms> = parts.iter().map(|p| self.plain(p.word, Spec { tn: p.tn, av: p.av, flags: 0 })).collect();
		let head = parts.iter().rposition(|p| p.tn != 0)?;
		let plural = parts.iter().all(|p| [0, 16, 38, 45].contains(&p.tn));
		let mut out = Forms::new(hour);
		out.add(NOM_SG, &[&lemma[hour.len()..]]);
		for (t, _) in all[head].iter().filter(|x| x.0.form != NOM_SG && (plural || !x.0.form.plural())) {
			let texts: Vec<&str> = parts.iter().zip(&all).map(|(p, f)| if p.tn == 0 { Some(p.word) } else { f.first(t) }).collect::<Option<_>>()?;
			out.add(t.form, &texts);
		}
		out.dedup(0);
		Some(out)
	}

	/// full adds the cases of a verb's participles to the forms of an entry.
	pub fn full(&self, lemma: &str, cut: usize, specs: &[Spec; 3], front: Spec) -> Forms {
		let mut out = self.entry(lemma, cut, specs, front);
		if specs.iter().any(Spec::is_verb) {
			let (pre, head) = lemma.split_at(cut);
			let mut cases = Forms::new(pre);
			for s in specs.iter().filter(|s| s.tn != 0) {
				self.participles(&self.plain(head, *s), &mut cases);
			}
			out.append(cases);
		}
		out
	}

	pub fn plain(&self, lemma: &str, s: Spec) -> Forms {
		let mut out = Forms::new("");
		self.forms(lemma, s, self.harmony(lemma), &mut out);
		out
	}

	pub fn forms(&self, lemma: &str, s: Spec, back: bool, out: &mut Forms) {
		let from = out.len();
		// "Askele" is given the type of "askel".
		let tn = if s.tn == 49 && lemma.ends_with('e') { 48 } else { s.tn as usize };
		let grades = [s.av, 0];
		let grades = &grades[..1 + (s.flags & GRADE_MAY_STAY != 0) as usize];
		if let Some((base, clitic)) = ending(lemma) {
			let base = self.plain(base, s);
			return base.iter().for_each(|(t, x)| out.add(t.form, &[x, clitic]));
		}
		if let Some((base, own)) = owned(lemma).filter(|_| tn == 38) {
			let base = self.plain(&base, s);
			let all = base.iter().filter_map(|(t, x)| Some((t, with_possessive(&base, t, x, own)?)));
			return all.for_each(|(t, x)| out.add(t.form, &[&x]));
		}
		if tn == 101 {
			pronoun(lemma, out);
		} else if tn == 77 || tn == 78 {
			if !defective(tn, lemma, back, out) {
				return;
			}
		} else if let Some(rows) = self.verbs.get(tn).filter(|v| !v.is_empty()) {
			// These have one past only.
			let n = if lemma.ends_with("kaataa") || lemma == "entää" { 1 } else { rows.len() };
			for v in &rows[..n] {
				for &av in grades {
					verb_forms(v, &Word::new(lemma, av, back), out);
				}
			}
			if n > 1 {
				out.dedup(from);
			}
			self.verb_fixes(lemma, from, out);
		} else if let Some(n) = self.nouns.get(tn).and_then(Option::as_ref) {
			for &av in grades {
				if plural_only(tn, av, lemma) {
					let Some(one) = singular(n, tn, lemma, av, back) else {
						out.add(NOM_PL, &[lemma]);
						continue;
					};
					let w = Word::new(&one, av, back);
					out.made(STEM, &n.strong[0], &w);
					let at = out.len();
					noun_forms(n, &w, out);
					keep_plural(out, at);
				} else if spelled(tn, lemma) {
					spell_out(lemma, tn == 18, out);
				} else if let Some(base) = base(tn, lemma) {
					noun_forms(n, &Word::new(&base, av, back), out);
					for i in from..out.len() {
						if out.items[i].tag.form == NOM_SG {
							out.set(i, &[lemma]);
						}
					}
				} else {
					noun_forms(n, &Word::new(lemma, av, back), out);
					noun_fixes(tn, lemma, from, out);
				}
			}
		}
		if out.len() == from {
			out.add(NOM_SG, &[lemma]);
		}
		if s.flags & PLURAL_ONLY != 0 {
			keep_plural(out, from);
		}
	}

	fn verb_fixes(&self, lemma: &str, from: usize, out: &mut Forms) {
		if lemma == "olla" {
			for i in from..out.len() {
				let own = match out.items[i].tag.form {
					PRES_3SG => "on",
					PRES_3PL => "ovat",
					POT_1SG => "lienen",
					POT_2SG => "lienet",
					POT_3SG => "lienee",
					POT_1PL => "lienemme",
					POT_2PL => "lienette",
					POT_3PL => "lienevät",
					_ => continue,
				};
				out.set(i, &[own]);
			}
		}
		if let (Some(pre), Some(v)) = (lemma.strip_suffix("seistä"), self.verbs[52].first()) {
			let mut o = Forms::new("");
			verb_forms(v, &Word::new(&[pre, "seisoa"].concat(), 0, true), &mut o);
			for i in from..out.len() {
				let t = out.items[i].tag;
				let kept = (INF1..=INF2_PASS).contains(&t.form)
					|| matches!(t.form, PRES_PASS | PAST_PASS | COND_PASS | POT_PASS | IMP_PASS | PCP_PRES_PASS | PCP_PAST_PASS);
				if let (false, Some(x)) = (kept, o.first(t)) {
					out.set(i, &[x]);
				}
			}
		}
	}

	/// participles adds each case of each participle in verb, and of its fourth
	/// infinitive, to out.
	pub fn participles(&self, verb: &Forms, out: &mut Forms) {
		let kinds =
			[(PCP_PRES_ACT, 10, 0), (PCP_PRES_PASS, 10, 0), (PCP_PAST_ACT, 47, 0), (PCP_PAST_PASS, 1, b'?'), (PCP_NEG, 34, b'C'), (INF4, 38, 0)];
		for (kind, tn, av) in kinds {
			let mut before = None;
			for x in verb.of(tag(kind)) {
				if before == Some(x) {
					continue;
				}
				before = Some(x);
				let av = if av == b'?' { past_passive_grade(x) } else { av };
				let from = out.len();
				self.forms(x, Spec { tn, av, flags: 0 }, self.harmony(x), out);
				for i in &mut out.items[from..] {
					i.tag = Tag { form: kind, case: i.tag.form };
				}
			}
		}
	}
}

fn keep_plural(out: &mut Forms, from: usize) {
	let mut i = 0;
	out.items.retain(|x| {
		i += 1;
		i <= from || x.tag.form.plural()
	});
}

fn noun_forms(t: &Noun, w: &Word, out: &mut Forms) {
	let b = w.back;
	out.add(NOM_SG, &[w.lemma]);
	for (strong, weak) in t.strong.iter().zip(&t.weak) {
		let (strong, weak) = (strong.made(w), weak.made(w));
		out.put(GEN_SG, &weak, "n", b);
		out.put(ESS_SG, &strong, "nA", b);
		out.put(TRA_SG, &weak, "ksi", b);
		out.put(INE_SG, &weak, "ssA", b);
		out.put(ELA_SG, &weak, "stA", b);
		if t.ill.is_empty() {
			out.put(ILL_SG, &strong, "Vn", b);
		}
		out.put(ADE_SG, &weak, "llA", b);
		out.put(ABL_SG, &weak, "ltA", b);
		out.put(ALL_SG, &weak, "lle", b);
		out.put(ABE_SG, &weak, "ttA", b);
		out.put(NOM_PL, &weak, "t", b);
	}
	t.par.iter().for_each(|x| out.made(PAR_SG, x, w));
	t.ill.iter().for_each(|x| out.made(ILL_SG, x, w));
	t.gen_pl.iter().for_each(|x| out.made(GEN_PL, x, w));
	t.par_pl.iter().for_each(|x| out.made(PAR_PL, x, w));
	t.ill_pl.iter().for_each(|x| out.made(ILL_PL, x, w));
	let mut before = String::new();
	for (strong, weak) in t.pl_strong.iter().zip(&t.pl_weak) {
		let (strong, weak) = (strong.made(w), weak.made(w));
		out.put(ESS_PL, &strong, "nA", b);
		// "Laatikoina" and "laatikkoina", but only "laatikoissa".
		if weak == before {
			continue;
		}
		out.put(TRA_PL, &weak, "ksi", b);
		out.put(INE_PL, &weak, "ssA", b);
		out.put(ELA_PL, &weak, "stA", b);
		out.put(ADE_PL, &weak, "llA", b);
		out.put(ABL_PL, &weak, "ltA", b);
		out.put(ALL_PL, &weak, "lle", b);
		out.put(ABE_PL, &weak, "ttA", b);
		out.put(INS_PL, &weak, "n", b);
		before = weak;
	}
}

/// spell_out gives the forms of a word said letter by letter: "CD:n".
fn spell_out(lemma: &str, ta: bool, out: &mut Forms) {
	let stem = &[lemma, ":"].concat();
	let b = is_back(echo(stem).unwrap_or('e').encode_utf8(&mut [0; 4]));
	out.add(NOM_SG, &[lemma]);
	let own = if ta { ["tA", "hVn", "iden", "itA", "ihin"] } else { ["VV", "VVn", "ien", "iA", "iin"] };
	for (f, end) in [PAR_SG, ILL_SG, GEN_PL, PAR_PL, ILL_PL].into_iter().zip(own) {
		out.put(f, stem, end, b);
	}
	let ends = ["nA", "ksi", "ssA", "stA", "", "llA", "ltA", "lle", "ttA"];
	out.put(GEN_SG, stem, "n", b);
	out.put(NOM_PL, stem, "t", b);
	for (i, end) in ends.into_iter().enumerate().filter(|x| !x.1.is_empty()) {
		out.put(ESS_SG.plus(i), stem, end, b);
		out.put(ESS_PL.plus(i), stem, &["i", end].concat(), b);
	}
	out.put(INS_PL, stem, "in", b);
}

fn plural_only(tn: usize, av: u8, lemma: &str) -> bool {
	lemma.ends_with('t')
		&& match tn {
			5 => av != 0 || lemma.ends_with("it") && !["kredit", "crossfit", "tilsit", "sanskrit"].contains(&lemma),
			22 | 43 | 44 | 46 => false,
			47 => lemma.ends_with("eet"),
			_ => true,
		}
}

/// singular finds the word a plural such as "sakset" is of.
fn singular(t: &Noun, tn: usize, lemma: &str, av: u8, b: bool) -> Option<String> {
	let w = lemma.strip_suffix('t')?;
	match tn {
		27 | 28 => return Some([strip(w, 2), "si"].concat()),
		9 | 10 if av == b'D' && w.ends_with("ja") => return Some([strip(w, 2), "ika"].concat()),
		_ => {}
	}
	let end = match tn {
		7 | 16 | 23..=31 => "i",
		38 => "nen",
		39..=42 => "s",
		_ => "",
	};
	for base in [strengthen(w, av), w.into()] {
		for (n, add) in [(0, ""), (1, "i"), (1, ""), (1, "s"), (2, "nen"), (2, "s"), (3, "s"), (2, "n"), (2, "ut"), (2, "yt")] {
			let c = [strip(&base, n), add].concat();
			let weak = weaken(&c, av).into_owned();
			for s in [c, weak] {
				if s.ends_with(end) && t.weak[0].made(&Word::new(&s, av, b)) == w {
					return Some(s);
				}
			}
		}
	}
	None
}

/// Part is a piece of a word whose every part inflects: as it is written, what
/// it is a form of, and how that inflects. A word needs one that joins.
struct Part {
	written: &'static str,
	word: &'static str,
	tn: u8,
	av: u8,
	joins: bool,
}

const fn part(written: &'static str, word: &'static str, tn: u8, av: u8) -> Part {
	Part { written, word, tn, av, joins: false }
}

const fn joint(written: &'static str, word: &'static str, tn: u8, av: u8) -> Part {
	Part { joins: true, ..part(written, word, tn, av) }
}

const PARTS: [Part; 34] = [
	part("yksi", "yksi", 31, 0),
	part("kaksi", "kaksi", 31, 0),
	part("kolme", "kolme", 8, 0),
	part("neljä", "neljä", 10, 0),
	part("viisi", "viisi", 27, 0),
	part("kuusi", "kuusi", 27, 0),
	part("seitsemän", "seitsemän", 10, 0),
	part("kahdeksan", "kahdeksan", 10, 0),
	part("yhdeksän", "yhdeksän", 10, 0),
	joint("kymmenen", "kymmenen", 32, 0),
	part("sata", "sata", 9, b'F'),
	part("tuhat", "tuhat", 46, 0),
	part("puoli", "puoli", 26, 0),
	part("pari", "pari", 5, 0),
	joint("kymmentä", "kymmenen", 32, 0),
	joint("sataa", "sata", 9, b'F'),
	joint("tuhatta", "tuhat", 46, 0),
	joint("toista", "toista", 0, 0),
	part("ensimmäinen", "ensimmäinen", 38, 0),
	part("toinen", "toinen", 38, 0),
	part("yhdes", "yhdes", 45, 0),
	part("kahdes", "kahdes", 45, 0),
	part("kolmas", "kolmas", 45, 0),
	part("neljäs", "neljäs", 45, 0),
	part("viides", "viides", 45, 0),
	part("kuudes", "kuudes", 45, 0),
	part("seitsemäs", "seitsemäs", 45, 0),
	part("kahdeksas", "kahdeksas", 45, 0),
	part("yhdeksäs", "yhdeksäs", 45, 0),
	joint("kymmenes", "kymmenes", 45, 0),
	joint("sadas", "sadas", 45, 0),
	joint("tuhannes", "tuhannes", 45, 0),
	part("jompi", "jompi", 16, b'H'),
	joint("kumpi", "kumpi", 16, b'H'),
];

/// is_agreeing reports whether every part of a word inflects, as in
/// "kaksikymmentä".
pub fn is_agreeing(lemma: &str) -> bool {
	parts(lemma).is_some_and(|p| p.len() > 1)
}

/// parts takes a word apart, if it has nothing but PARTS.
fn parts(w: &str) -> Option<Vec<&'static Part>> {
	if w.is_empty() {
		return Some(Vec::new());
	}
	PARTS.iter().find_map(|p| {
		let mut rest = parts(w.strip_prefix(p.written)?)?;
		rest.insert(0, p);
		Some(rest)
	})
}

/// ending takes off what follows the endings of "kumpikin": "kummankin".
fn ending(lemma: &str) -> Option<(&str, &'static str)> {
	let inflects = |b: &str| b == "kumpi" || b == "mones" || b.ends_with("nen");
	["kin", "kaan", "ko", "kolmatta"].into_iter().find_map(|end| lemma.strip_suffix(end).filter(|b| inflects(b)).map(|b| (b, end)))
}

/// owned takes the possessive suffix off "toisensa": "toinen".
fn owned(lemma: &str) -> Option<(String, &'static str)> {
	["nsa", "ni", "si", "mme", "nne"].into_iter().find_map(|own| {
		let base = lemma.strip_suffix(own)?.strip_suffix("se")?;
		Some(([base, "nen"].concat(), own))
	})
}

/// base gives what a word inflects from, if not from its lemma.
fn base(tn: usize, lemma: &str) -> Option<String> {
	let brother = (tn == 7 && lemma.ends_with("veli")).then(|| [strip(lemma, 1), "ji"].concat());
	let three = (tn == 7 && lemma == "kolme").then(|| "kolmi".to_string());
	brother.or(three).or_else(|| longer(tn, lemma)).or_else(|| counted(lemma))
}

/// longer gives a loan word such as "blog" the i it takes before its endings.
fn longer(tn: usize, lemma: &str) -> Option<String> {
	((tn == 5 || tn == 6) && !last(lemma).is_some_and(vowel)).then(|| [lemma, "i"].concat())
}

/// counted gives what a numeral that ends in an extra n is inflected from.
fn counted(lemma: &str) -> Option<String> {
	// "Aamuseitsemän" is one too.
	let ends = |all: &[&str]| all.iter().any(|e| lemma.ends_with(e));
	let extra = if ends(&["seitsemän", "kahdeksan", "yhdeksän"]) {
		"n"
	} else if ends(&["kymmenen"]) {
		"en"
	} else {
		return None;
	};
	lemma.strip_suffix(extra).map(str::to_string)
}

fn noun_fixes(tn: usize, lemma: &str, from: usize, out: &mut Forms) {
	if let (28, Some(stem)) = (tn, lemma.strip_suffix("si"))
		&& let Some(c) = last(stem).filter(|&c| c != 'n')
	{
		let double: String = [stem, c.encode_utf8(&mut [0; 4])].concat();
		out.swap_start(from, &[stem, "n"].concat(), &double);
	}
	let own = |w: &str| lemma.strip_suffix(w);
	let start = |pre: &str, s: &str| [pre, s].concat();
	if let Some(pre) = own("paras") {
		out.swap_start(from, &start(pre, "paraa"), &start(pre, "parhaa"));
		out.swap_start(from, &start(pre, "parai"), &start(pre, "parhai"));
	}
	if lemma == "auer" {
		out.swap_start(from, "auere", "autere");
	}
	if lemma == "hapan" {
		out.swap_start(from, "happamee", "happamaa");
		out.swap_start(from, "happame", "happama");
		out.vary(from, "happama", "happame");
		out.swap_start(from, "happamea", "happamee");
	}
	if let Some(pre) = own("ruoka") {
		out.vary(from, &start(pre, "ruoa"), &start(pre, "ruua"));
		out.vary(from, &start(pre, "ruoi"), &start(pre, "ruui"));
	}
	if tn == 24 && own("meri").is_some() || tn == 26 && own("veri").is_some() {
		let i = (from..out.len()).find(|&i| out.items[i].tag.form == PAR_SG).unwrap();
		out.set(i, &[strip(lemma, 1), "ta"]);
	}
	if tn == 25 {
		for (word, first) in [("lumi", "lunta"), ("liemi", "lientä"), ("toimi", "tointa")] {
			if let Some(pre) = own(word) {
				out.lead(from, PAR_SG, &start(pre, first));
			}
		}
	}
	if lemma == "jumala" {
		out.add(GEN_PL, &["jumalten"]);
	}
	if let Some(pre) = own("vuosi") {
		out.add(ESS_SG, &[pre, "vuonna"]);
	}
	if tn == 23 && lemma == "moni" {
		out.add(PAR_SG, &["montaa"]);
	}
	if tn == 7 && lemma == "kaikki" {
		let i = (from..out.len()).find(|&i| out.items[i].tag.form == NOM_PL).unwrap();
		out.set(i, &["kaikki"]);
		out.add(GEN_PL, &["kaikkein"]);
	}
	if lemma == "kyse" {
		out.items.retain(|x| !x.tag.form.plural());
	}
	if tn == 6 && long_end(lemma) {
		let b = out.of(tag(PAR_PL)).next().is_some_and(is_back);
		out.lead(from, GEN_PL, &[lemma, "en"].concat());
		out.lead(from, PAR_PL, &[strip(lemma, 1), if b { "eja" } else { "ejä" }].concat());
	}
	let mut end = lemma.chars().rev();
	if tn == 18 && end.next().is_some_and(vowel) && end.next().is_some_and(|c| !vowel(c)) {
		for i in from..out.len() {
			let f = out.items[i].tag.form;
			if f.plural()
				&& f != NOM_PL
				&& let Some(rest) = out.bare(i).strip_prefix(strip(lemma, 1))
			{
				let rest = rest.to_string();
				out.set(i, &[lemma, &rest]);
			}
		}
	}
}

/// long_end is true of "bakteeri" and "hotelli", mostly "bakteereja" and not
/// "bakteereita", but not of "paperi".
fn long_end(lemma: &str) -> bool {
	let mut end = lemma.chars().rev().skip(1).map(vowel);
	end.next();
	!end.next().is_some_and(|v| v) || end.next().is_some_and(|v| v)
}

fn pronoun(lemma: &str, out: &mut Forms) {
	let rows = include_str!("../text/pronouns.txt").lines();
	let Some(row) = rows.filter_map(|l| l.split_once('|')).find(|r| r.0 == lemma) else { return };
	for (col, first) in row.1.split('|').zip([NOM_SG, NOM_PL, ACC_SG, ACC_PL]) {
		for (i, cell) in col.split(' ').enumerate() {
			for f in cell.split('/').filter(|f| !f.is_empty() && *f != "-") {
				out.add(first.plus(i), &[f]);
			}
		}
	}
}

fn past_passive_grade(w: &str) -> u8 {
	let mut c = w.chars().rev().skip(1);
	if runes(w) < 4 || c.next() != Some('t') {
		return 0;
	}
	match c.next() {
		Some('t') => b'C',
		Some('l') => b'I',
		Some('n') => b'J',
		Some('r') => b'K',
		Some('a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'ä' | 'ö' | 'h') => b'F',
		_ => 0,
	}
}

/// defective gives the few forms of "kumajaa", and none for "palata", which
/// has the type too for an old "palajaa".
fn defective(tn: usize, l: &str, b: bool, out: &mut Forms) -> bool {
	let Some(stem) = l.strip_suffix("aa").or(l.strip_suffix("ää")) else { return false };
	out.add(INF1, &[l]);
	out.add(PRES_3SG, &[l]);
	if tn == 77 {
		out.add(PAST_3SG, &[stem, "i"]);
	}
	out.put(COND_3SG, stem, "Aisi", b);
	true
}

/// negations gives the forms of "ei" and of words that end in it: "etten",
/// "eivätkä".
pub fn negations(lemma: &str) -> Vec<String> {
	let Some((pre, end)) = lemma.rsplit_once("ei") else { return Vec::new() };
	["en", "et", "ei", "emme", "ette", "eivät"].iter().map(|no| [pre, no, end].concat()).collect()
}

fn verb_forms(v: &[Tr], w: &Word, out: &mut Forms) {
	let stems: [String; 11] = core::array::from_fn(|i| v[i].made(w));
	let [pw, p3, a, iw, is, cs, nu, pp, x, ik, i2] = stems.each_ref().map(String::as_str);
	let pe = &[strip(nu, 2), "e"].concat();
	let b = w.back;
	let mut row = |first: F, forms: &[(&str, &str)]| {
		for (i, (stem, end)) in forms.iter().enumerate() {
			out.put(first.plus(i), stem, end, b);
		}
	};
	row(PRES_1SG, &[(pw, "n"), (pw, "t"), (p3, ""), (pw, "mme"), (pw, "tte"), (a, "vAt"), (pp, "")]);
	row(PAST_1SG, &[(iw, "n"), (iw, "t"), (is, ""), (iw, "mme"), (iw, "tte"), (is, "vAt"), (x, "iin")]);
	row(COND_1SG, &[(cs, "sin"), (cs, "sit"), (cs, "si"), (cs, "simme"), (cs, "sitte"), (cs, "sivAt"), (x, "Aisiin")]);
	row(POT_1SG, &[(pe, "n"), (pe, "t"), (pe, "e"), (pe, "mme"), (pe, "tte"), (pe, "vAt"), (x, "Aneen")]);
	row(IMP_2SG, &[(pw, ""), (ik, "kOOn"), (ik, "kAAmme"), (ik, "kAA"), (ik, "kOOt"), (x, "AkOOn")]);
	let ins = i2.trim_end_matches("essa").trim_end_matches("essä");
	row(
		INF1,
		&[
			(w.lemma, ""),
			(i2, ""),
			(ins, "en"),
			(x, "AessA"),
			(a, "mAssA"),
			(a, "mAstA"),
			(a, "mAAn"),
			(a, "mAllA"),
			(a, "mAttA"),
			(a, "mAn"),
			(a, "minen"),
			(a, "vA"),
			(x, "AvA"),
			(nu, ""),
			(x, "U"),
			(a, "mA"),
			(a, "mAtOn"),
		],
	);
}

#[derive(Clone, Copy, Default, PartialEq)]
pub struct Endings {
	pub possessive: &'static str,
	pub clitic: &'static str,
}

pub fn back_in(all: &Forms, form: &str) -> bool {
	let first = [INE_SG, ESS_SG, INF1, INE_PL, PRES_PASS].into_iter().find_map(|f| all.first(tag(f)));
	is_back(first.unwrap_or(form))
}

/// harmony gives an ending with front vowels, unless back.
pub fn harmony(back: bool, s: &str) -> Cow<'_, str> {
	if back { s.into() } else { s.replace('a', "ä").replace('o', "ö").into() }
}

pub fn with_possessive(all: &Forms, t: Tag, form: &str, suffix: &str) -> Option<String> {
	if t.case != NONE || t.form > ABE_PL {
		return None;
	}
	// What a case is, whatever its number.
	let c = if t.form > ABE_SG { F(t.form.0 - 12) } else { t.form };
	let stem: Cow<str> = match t.form {
		NOM_SG | GEN_SG | NOM_PL => match all.first(tag(ESS_SG)) {
			Some(s) => strip(s, 2).into(),
			None => all.first(tag(STEM))?.into(),
		},
		_ => match c {
			ILL_SG | GEN_SG => form.strip_suffix('n')?.into(),
			TRA_SG => [form.strip_suffix('i')?, "e"].concat().into(),
			PAR_SG | ESS_SG | INE_SG | ELA_SG | ADE_SG | ABL_SG | ALL_SG | ABE_SG => form.into(),
			_ => return None,
		},
	};
	if suffix != "nsa" {
		return Some([&stem, suffix].concat());
	}
	let mut end = stem.chars().rev();
	let (z, y) = (end.next()?, end.next()?);
	if !matches!(c, NOM_SG | GEN_SG | ILL_SG) && z != y {
		return Some([&*stem, z.encode_utf8(&mut [0; 4]), "n"].concat());
	}
	Some([&stem, harmony(back_in(all, form), "nsa").as_ref()].concat())
}

/// spell adds a possessive suffix and a clitic to a form of the word all are
/// the forms of.
pub fn spell(all: &Forms, t: Tag, form: &str, e: Endings) -> Option<String> {
	let mut out = match e.possessive {
		"" => form.to_string(),
		p => with_possessive(all, t, form, p)?,
	};
	if !e.clitic.is_empty() {
		let c = harmony(back_in(all, &out), e.clitic);
		out.push_str(&c);
	}
	Some(out)
}

/// Comparison holds the comparative and superlative of an adjective and the
/// adverbs made of all three degrees.
#[derive(Default)]
pub struct Comparison {
	pub better: Vec<String>,
	pub best: Vec<String>,
	pub adverb: Vec<String>,
	pub more: Vec<String>,
	pub most: Vec<String>,
}

/// compare makes the comparison of an adjective from its forms.
pub fn compare(out: &Forms, lemma: &str, cut: usize, specs: &[Spec; 3]) -> Option<Comparison> {
	let (pre, head) = (lemma.get(..cut)?, &lemma[cut..]);
	if head == "paras" || head.ends_with("vuotias") || specs.iter().any(|s| matches!(s.tn, 16 | 36 | 37 | 45) || s.tn >= 50) {
		return None;
	}
	let own = |v: &[&str]| v.iter().map(|s| [pre, s].concat()).collect();
	if head == "hyvä" {
		let (more, most) = (own(&["paremmin"]), own(&["parhaiten"]));
		return Some(Comparison { better: own(&["parempi"]), best: own(&["paras"]), adverb: own(&["hyvin"]), more, most });
	}
	if head == "pitkä" {
		let (more, most) = (own(&["pidemmin", "pitemmin"]), own(&["pisimmin"]));
		return Some(Comparison { better: own(&["pidempi", "pitempi"]), best: own(&["pisin"]), adverb: own(&["pitkästi"]), more, most });
	}
	let stems = unique(out.of(tag(GEN_SG)).map(|s| strip(s, 1)).collect());
	if stems.is_empty() || stems.iter().any(|s| s.chars().nth(1).is_none()) {
		return None;
	}
	let mut c = Comparison::default();
	for s in stems {
		let mut end = s.chars().rev();
		let (z, y) = (end.next()?, end.next()?);
		let short = matches!(z, 'a' | 'ä') && (!vowel(y) || y == 'å') && syllables(s.get(cut..).unwrap_or(s)).len() == 2;
		// "Raa'an" but "raaempi".
		let plain = s.replace('\'', "");
		let adverb = [s, "sti"].concat();
		let s = &*plain;
		let more = if short { [strip(s, 1), "e"].concat() } else { s.to_string() };
		let most = match (y, z) {
			('i', 'i') => [strip(s, 2), "e"].concat(),
			(_, 'i') => [strip(s, 1), "e"].concat(),
			(_, 'e') if specs[0].tn == 27 => [strip(s, 2), "s"].concat(),
			(_, 'a' | 'ä' | 'e') => strip(s, 1).to_string(),
			_ if y == z => strip(s, 1).to_string(),
			_ => s.to_string(),
		};
		c.better.push([&more, "mpi"].concat());
		c.best.push([&most, "in"].concat());
		c.adverb.push(adverb);
		c.more.push([&more, "mmin"].concat());
		c.most.push([&most, "immin"].concat());
	}
	Some(c)
}

impl Tables {
	pub fn comparative(&self, w: &str) -> Forms {
		self.plain(w, Spec { tn: 16, av: b'H', flags: 0 })
	}

	/// superlative gives the forms of "suurin", but only "paras" for "paras".
	pub fn superlative(&self, w: &str) -> Forms {
		if w.ends_with("in") { self.plain(w, Spec { tn: 36, av: 0, flags: 0 }) } else { Forms::default() }
	}

	/// compared reports whether w is a form of the comparative or superlative
	/// of an adjective.
	pub fn compared(&self, out: &Forms, lemma: &str, cut: usize, specs: &[Spec; 3], w: &str) -> bool {
		let has = |f: Forms| f.iter().any(|x| norm(x.1) == w);
		compare(out, lemma, cut, specs).is_some_and(|c| {
			c.adverb.iter().chain(&c.more).chain(&c.most).any(|s| norm(s) == w)
				|| c.better.iter().any(|s| has(self.comparative(s)))
				|| c.best.iter().any(|s| has(self.superlative(s)))
		})
	}
}

pub fn syllable_vowel(c: char) -> bool {
	vowel(c) || matches!(c, 'é' | 'è' | 'ê' | 'ü' | 'õ' | 'à' | 'á' | 'ô')
}

/// together reports whether the vowels at i and i+1 are in one syllable.
fn together(w: &[char], i: usize, first: bool) -> bool {
	let (a, b) = (w[i], w[i + 1]);
	if a == b {
		return true;
	}
	if w.get(i + 2) == Some(&b) {
		return false;
	}
	match (a, b) {
		('a' | 'e' | 'o' | 'u' | 'y' | 'ä' | 'ö', 'i') | ('a' | 'o', 'y') => true,
		('i', 'e') | ('u', 'o') | ('y', 'ö') => first,
		('a' | 'e' | 'i' | 'o', 'u') | ('e' | 'i' | 'ä' | 'ö', 'y') => {
			first || w.get(i + 2).is_none_or(|&c| syllable_vowel(c)) || w.get(i + 3).is_some_and(|&c| syllable_vowel(c))
		}
		_ => false,
	}
}

/// syllables cuts a word that is not a compound into syllables.
pub fn syllables(word: &str) -> Vec<&str> {
	let w: Vec<char> = word.chars().map(lower).collect();
	let next = |from: usize| (from..w.len()).find(|&i| syllable_vowel(w[i]));
	let mut places = word.char_indices().map(|x| x.0);
	let (mut out, mut from, mut passed) = (Vec::new(), 0, 0);
	let mut at = next(0);
	while let Some(i) = at {
		let pair = i + 1 < w.len() && syllable_vowel(w[i + 1]) && together(&w, i, out.is_empty());
		let end = i + 1 + pair as usize;
		at = next(end);
		if let Some(k) = at {
			let k = k - (k > end && w[k - 1].is_alphabetic()) as usize;
			let to = places.nth(k - passed).unwrap_or(word.len());
			passed = k + 1;
			out.push(&word[from..to]);
			from = to;
		}
	}
	out.push(&word[from..]);
	out
}

#[cfg(test)]
mod tests {
	use super::*;

	fn spec(tn: u8, av: char) -> Spec {
		Spec { tn, av: if av == ' ' { 0 } else { av as u8 }, flags: 0 }
	}

	fn named(s: &str) -> Tag {
		tag(F::named(s).unwrap())
	}

	#[test]
	fn inflects() {
		let t = Tables::new();
		for (lemma, tn, av, form, want) in [
			("nukkua", 52, 'A', "pres.1sg", "nukun"),
			("liukua", 52, 'D', "pres.1sg", "liu'un"),
			("viedä", 64, ' ', "past.3sg", "vei"),
			("juoda", 64, ' ', "past.3sg", "joi"),
			("myydä", 63, ' ', "past.3sg", "myi"),
			("hylätä", 73, 'D', "pres.1sg", "hylkään"),
			("maata", 73, 'D', "past.3sg", "makasi"),
			("koota", 74, 'D', "pres.1sg", "kokoan"),
			("paeta", 72, 'D', "pres.3sg", "pakenee"),
			("olla", 67, ' ', "pres.3sg", "on"),
			("seistä", 66, ' ', "past.3sg", "seisoi"),
			("seistä", 66, ' ', "pres.pass", "seistään"),
			("ajatella", 67, 'C', "pres.1sg", "ajattelen"),
			("ajatella", 67, 'C', "pres.pass", "ajatellaan"),
			("rangaista", 66, 'G', "past.3sg", "rankaisi"),
			("startata", 73, 'C', "pres.1sg", "starttaan"),
			("pro", 18, ' ', "gen.pl", "proiden"),
			("etsintä", 9, 'J', "gen.pl", "etsintöjen"),
			("seitsemän", 10, ' ', "nom.sg", "seitsemän"),
			("seitsemän", 10, ' ', "ela.sg", "seitsemästä"),
			("kahdeksan", 10, ' ', "par.sg", "kahdeksaa"),
			("iltakahdeksan", 10, ' ', "ela.sg", "iltakahdeksasta"),
			("kymmenen", 32, ' ', "par.sg", "kymmentä"),
			("kymmenen", 32, ' ', "ill.sg", "kymmeneen"),
			("paras", 41, ' ', "gen.sg", "parhaan"),
			("paras", 41, ' ', "par.sg", "parasta"),
			("korsi", 28, 'K', "gen.sg", "korren"),
			("korsi", 28, 'K', "par.sg", "kortta"),
			("toimenpide", 48, 'F', "par.sg", "toimenpidettä"),
			("maa", 18, ' ', "gen.pl", "maiden"),
			("kirves", 41, ' ', "ill.sg", "kirveeseen"),
			("hidas", 41, 'F', "gen.sg", "hitaan"),
			("ruis", 41, 'D', "gen.sg", "rukiin"),
			("lahje", 48, 'L', "gen.sg", "lahkeen"),
			("tytär", 32, 'C', "gen.sg", "tyttären"),
			("soitin", 33, 'C', "par.pl", "soittimia"),
			("kannel", 49, 'J', "gen.sg", "kantelen"),
			("aika", 9, 'D', "gen.sg", "ajan"),
			("poika", 10, 'D', "ine.pl", "pojissa"),
			("vaaka", 9, 'D', "gen.sg", "vaa'an"),
			("reikä", 10, 'D', "ine.pl", "rei'issä"),
			("koko", 1, 'D', "gen.sg", "koon"),
			("internet", 5, ' ', "ine.sg", "internetissä"),
			("housut", 1, ' ', "par.pl", "housuja"),
			("häät", 18, ' ', "ill.pl", "häihin"),
			("tikkaat", 41, 'A', "par.pl", "tikkaita"),
			("avajaiset", 38, ' ', "ine.pl", "avajaisissa"),
			("nykyvuodet", 27, ' ', "gen.pl", "nykyvuosien"),
			("kaksospojat", 10, 'D', "par.pl", "kaksospoikia"),
			("liittoutuneet", 47, ' ', "gen.pl", "liittoutuneiden"),
			("veli", 7, ' ', "gen.sg", "veljen"),
			("neljäs", 45, ' ', "gen.sg", "neljännen"),
			("vuosi", 27, ' ', "ess.sg", "vuonna"),
			("lumi", 25, ' ', "par.sg", "lunta"),
			("meri", 24, ' ', "par.sg", "merta"),
			("manner", 49, 'J', "gen.sg", "mantereen"),
			("askel", 49, ' ', "gen.sg", "askeleen"),
			("auer", 49, ' ', "gen.sg", "autereen"),
			("hapan", 33, 'B', "ill.sg", "happamaan"),
			("ori", 48, ' ', "gen.sg", "oriin"),
			("moni", 23, ' ', "par.sg", "montaa"),
			("ruoka", 10, 'D', "gen.sg", "ruuan"),
			("koko", 1, 'D', "ine.pl", "ko'oissa"),
			("ikä", 10, 'D', "ine.pl", "i'issä"),
			("kevätaika", 9, 'D', "gen.sg", "kevätajan"),
			("laatikko", 4, 'A', "par.pl", "laatikoita"),
			("sairaala", 14, ' ', "par.pl", "sairaaloita"),
			("cowboy", 21, ' ', "ill.sg", "cowboyhin"),
			("CD", 18, ' ', "ill.sg", "CD:hen"),
			("EU", 18, ' ', "ill.sg", "EU:hun"),
			("atk", 10, ' ', "gen.sg", "atk:n"),
			("jokin", 101, ' ', "ine.sg", "jossain"),
			("kumpikin", 16, 'H', "gen.sg", "kummankin"),
			("kulloinenkin", 38, ' ', "gen.sg", "kulloisenkin"),
			("toisensa", 38, ' ', "ine.pl", "toisissaan"),
			("tietää", 76, 'F', "pcp.past.act", "tiennyt"),
			("soutaa", 55, 'F', "past.3sg", "sousi"),
			("saartaa", 57, 'K', "past.3sg", "saarsi"),
		] {
			let forms = t.plain(lemma, spec(tn, av));
			assert!(forms.of(named(form)).any(|s| s == want), "{lemma} {form}");
		}
	}

	#[test]
	fn inflects_every_part() {
		let t = Tables::new();
		for (lemma, form, want) in [
			("kaksikymmentä", "gen.sg", "kahdenkymmenen"),
			("kaksitoista", "ine.sg", "kahdessatoista"),
			("kahdeskymmenes", "gen.sg", "kahdennenkymmenennen"),
			("kahdestoista", "ess.sg", "kahdentenatoista"),
			("jompikumpi", "gen.sg", "jommankumman"),
		] {
			let forms = t.entry(lemma, 0, &Default::default(), Spec::default());
			assert_eq!(forms.first(named(form)), Some(want));
		}
	}

	#[test]
	fn takes_vowels() {
		let t = Tables::new();
		let forms = t.entry("analyysi", 0, &[spec(5, ' '), Spec::default(), Spec::default()], Spec::default());
		assert_eq!(forms.of(named("par.sg")).collect::<Vec<_>>(), ["analyysiä", "analyysia"]);
		assert!(t.harmony("cowboy") && !t.harmony("aineyhdiste") && !t.harmony("ilmakirje".trim_start_matches("ilma")));
	}

	#[test]
	fn negates() {
		assert_eq!(negations("eikä"), ["enkä", "etkä", "eikä", "emmekä", "ettekä", "eivätkä"]);
	}

	#[test]
	fn possessives() {
		let t = Tables::new();
		for (lemma, tn, av, form, owner, want) in [
			("talo", 1, ' ', "nom.sg", "ni", "taloni"),
			("talo", 1, ' ', "ine.sg", "nsa", "talossaan"),
			("katu", 1, 'F', "gen.sg", "si", "katusi"),
			("katu", 1, 'F', "ade.sg", "si", "kadullasi"),
			("vesi", 27, ' ', "nom.sg", "mme", "vetemme"),
			("koira", 10, ' ', "ill.sg", "nsa", "koiraansa"),
			("koira", 10, ' ', "tra.sg", "nne", "koiraksenne"),
			("sakset", 7, ' ', "nom.pl", "nsa", "saksensa"),
		] {
			let (forms, tag) = (t.plain(lemma, spec(tn, av)), named(form));
			assert_eq!(with_possessive(&forms, tag, forms.first(tag).unwrap(), owner).as_deref(), Some(want));
		}
	}

	#[test]
	fn compares() {
		let t = Tables::new();
		for (lemma, tn, av, better, best) in [
			("suuri", 26, ' ', "suurempi", "suurin"),
			("vanha", 9, ' ', "vanhempi", "vanhin"),
			("mukava", 10, ' ', "mukavampi", "mukavin"),
			("kaunis", 41, ' ', "kauniimpi", "kaunein"),
			("helppo", 1, 'B', "helpompi", "helpoin"),
			("raaka", 9, 'D', "raaempi", "raain"),
			("kiltti", 5, 'C', "kiltimpi", "kiltein"),
			("vapaa", 17, ' ', "vapaampi", "vapain"),
			("uusi", 27, ' ', "uudempi", "uusin"),
			("hyvä", 10, ' ', "parempi", "paras"),
			("lämmin", 35, 'H', "lämpimämpi", "lämpimin"),
		] {
			let s = [spec(tn, av), Spec::default(), Spec::default()];
			let c = compare(&t.plain(lemma, s[0]), lemma, 0, &s).unwrap();
			assert_eq!((&*c.better[0], &*c.best[0]), (better, best));
		}
		let s = [spec(16, 'H'), Spec::default(), Spec::default()];
		assert!(compare(&t.plain("suurempi", s[0]), "suurempi", 0, &s).is_none());
	}

	#[test]
	fn splits_syllables() {
		for w in [
			"ta·vu·tus",
			"kie·li",
			"yö",
			"kant·taa",
			"myrs·ky",
			"ai·e",
			"hy·ee·na",
			"kau·an",
			"lii·an",
			"va·pa·us",
			"va·pau·den",
			"val·ti·o",
			"he·ro·ii·ni",
			"ra·kas·tau·tu·a",
			"stra·te·gi·a",
			"raa'·an",
			"i·de·oi·da",
		] {
			assert_eq!(syllables(&w.replace('·', "")).join("·"), w);
		}
	}
}
