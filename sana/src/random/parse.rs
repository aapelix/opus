//! Takes plain sentences apart: what each word is, which of them is the verb
//! of a clause and what the verb has with it. It gives up on a sentence that it
//! is not sure of.

use std::collections::HashMap;

use engine::dict::{Analysis, Index};
use engine::morph::*;
use engine::random::COMPLEMENTS;
use engine::text::{norm, starts_upper, unique, words};

/// What a verb can have with it: a total object, a partial one or none, words
/// in some cases, another verb, or a clause.
pub const TOTAL: usize = 1;
pub const PARTIAL: usize = 1 << 1;
pub const ALONE: usize = 1 << 2;
const INTO: usize = 1 << 3;
const FROM: usize = 1 << 4;
const ONTO: usize = 1 << 5;
const OFF: usize = 1 << 6;
const BECOMING: usize = 1 << 7;
const BEING: usize = 1 << 8;
const DO: usize = 1 << 9;
const TO_DO: usize = 1 << 10;
const FROM_DOING: usize = 1 << 11;
const DOING: usize = 1 << 12;
const THAT: usize = 1 << 13;
const ASK: usize = 1 << 14;
/// These tell of the verb: it has a subject, or is in the first or second
/// person, the passive or a command.
pub const SUBJECT: usize = 1 << 15;
pub const PERSON: usize = 1 << 16;
pub const PASSIVE: usize = 1 << 17;
pub const COMMAND: usize = 1 << 18;
const _: () = assert!(COMPLEMENTS == INTO | FROM | ONTO | OFF | BECOMING | BEING | DO | TO_DO | FROM_DOING | DOING | THAT | ASK);

/// A word is taken to be of the entry that is this many times as common as the
/// others it could be of.
const SURE: usize = 20;

const NOT: [(&str, F); 12] = [
	("en", PRES_1SG),
	("et", PRES_2SG),
	("ei", PRES_3SG),
	("emme", PRES_1PL),
	("ette", PRES_2PL),
	("eivät", PRES_3PL),
	("enkä", PRES_1SG),
	("etkä", PRES_2SG),
	("eikä", PRES_3SG),
	("emmekä", PRES_1PL),
	("ettekä", PRES_2PL),
	("eivätkä", PRES_3PL),
];
/// PLAIN are verbs that stay as they are, as no other verb is used like them.
const PLAIN: [&str; 20] = [
	"olla",
	"voida",
	"saada",
	"tulla",
	"pitää",
	"täytyä",
	"saattaa",
	"taitaa",
	"mahtaa",
	"näyttää",
	"tuntua",
	"kannattaa",
	"sattua",
	"tehdä",
	"käydä",
	"tarvita",
	"sopia",
	"suhtautua",
	"kohdella",
	"käyttäytyä",
];
/// The subject of these is in the genitive.
const NEEDED: [&str; 4] = ["pitää", "täytyä", "kannattaa", "sopia"];
/// KEPT are nouns and adjectives that stay as they are, as they are more like
/// pronouns or adverbs, or need a genitive.
const KEPT: &str = "aika kerta osa puoli mieli apu lisä tapa kohta määrä joukko hetki suhde syy mahdollisuus vuoro loppu alku muoto nimi \
	kello ikä oma eri koko ensi viime itse pelkkä sellainen tällainen tuollainen millainen toinen viimeinen seuraava ainoa \
	valmis täysi vuorokausi keskiaika pari numero prosentti aste kerros edellinen ensimmäinen samanlainen erilainen yksi \
	kaltainen mukainen mittainen muotoinen pituinen tyyppinen kokoinen näköinen oloinen värinen ikäinen levyinen korkuinen \
	hintainen laatuinen painoinen arvoinen tapainen luonteinen moinen henkinen kuuluinen vastainen aikainen peräinen niminen \
	luokka tuhat miljoona paksuinen sävyinen suuruinen syvyinen suuntainen puoleinen kestoinen vuotinen jäseninen \
	kyseinen erinäinen kantoinen vele para latvia veljes akka eukko koltta ainu pakana kiina yhteys vastuu huoli pakko ämmä siitin";
const MANY: [&str; 10] = ["paljon", "vähän", "enemmän", "vähemmän", "lisää", "tarpeeksi", "hieman", "runsaasti", "liikaa", "monta"];
/// VERY are adverbs that stand before an adjective.
const VERY: [&str; 16] = [
	"erittäin",
	"hyvin",
	"melko",
	"todella",
	"liian",
	"niin",
	"aivan",
	"varsin",
	"hieman",
	"kovin",
	"oikein",
	"täysin",
	"melkoisen",
	"erityisen",
	"aika",
	"tosi",
];
/// STUCK go with a few words only.
const STUCK: [&str; 13] =
	["kimppuun", "ohi", "vastaan", "kohtaan", "ennallaan", "hengissä", "yhteen", "irti", "kiinni", "luota", "naimisiin", "naimisissa", "pien"];
/// WHEN start a clause that needs another.
const WHEN: [&str; 7] = ["koska", "kun", "jos", "vaikka", "että", "jotta", "kunnes"];
const JOINTS: [&str; 9] = ["ja", "tai", "mutta", "vaan", "sekä", "eli", "joten", "vai", "sillä"];
const ASKING: [&str; 14] =
	["mitä", "mikä", "miten", "missä", "mistä", "mihin", "miksi", "milloin", "kuka", "kenen", "ketä", "kuinka", "minne", "kumpi"];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
	Noun,
	Adjective,
	Verb,
	/// Plain is one of PLAIN.
	Plain,
	Not,
	Name,
	Pronoun,
	Number,
	/// Kept is a noun or adjective that stays.
	Kept,
	Before,
	After,
	Adverb,
	Other,
}

pub struct Token<'a> {
	/// gap is what stands between the word and the one before it.
	pub gap: &'a str,
	pub text: &'a str,
	pub key: String,
	pub kind: Kind,
	pub lemma: &'static str,
	pub tags: Vec<Tag>,
	pub endings: Endings,
	pub group: Option<usize>,
	cases: u32,
}

impl Token<'_> {
	fn is(&self, f: F) -> bool {
		self.tags.contains(&tag(f))
	}
	fn participle(&self, f: F) -> Option<Tag> {
		self.tags.iter().copied().find(|t| t.form == f && [NOM_SG, NOM_PL].contains(&t.case)).or(self.is(f).then_some(tag(f)))
	}
	fn verb(&self) -> bool {
		matches!(self.kind, Kind::Verb | Kind::Plain)
	}
	fn has(&self, cases: &[F]) -> bool {
		cases.iter().any(|c| self.cases >> c.number() & 1 == 1)
	}
	/// goes_with is true of a word that agrees with the next one.
	fn goes_with(&self, next: &Token) -> bool {
		matches!(self.kind, Kind::Adjective | Kind::Pronoun | Kind::Number | Kind::Kept) && next.gap == " " && self.cases & next.cases != 0
	}
}

/// Act is a verb of a clause, the form it is in and what it has.
#[derive(Clone, Copy)]
pub struct Act {
	pub at: usize,
	pub tag: Tag,
	pub takes: usize,
}

#[derive(Default)]
pub struct Clause {
	/// acts are the verbs that have a meaning of their own.
	pub acts: Vec<Act>,
	/// unsure is true if a word could be an object or belong with the next.
	pub unsure: bool,
	pub unsuited: bool,
	person: usize,
	subject: bool,
}

pub struct Lexis<'a> {
	pub ix: &'a Index,
	pub counts: &'a [usize],
	/// names has the forms of names, in lower case.
	pub names: &'a HashMap<String, Vec<F>>,
	pub groups: &'a HashMap<String, usize>,
	/// proper tells how many times a word is written small and as a name.
	pub proper: &'a HashMap<String, [usize; 2]>,
}

fn bits(tags: &[Tag]) -> u32 {
	tags.iter().filter(|t| t.case == NONE && (NOM_SG..=ACC_SG).contains(&t.form)).fold(0, |b, t| b | 1 << t.form.number())
}

/// kept is true of words that no random word stands for.
pub fn kept(lemma: &str) -> bool {
	KEPT.split(' ').any(|k| k == lemma) || lemma.ends_with("empi")
}

impl Lexis<'_> {
	/// tokens tells what each word is, if all are known for sure.
	pub fn tokens<'t>(&self, text: &'t str) -> Option<Vec<Token<'t>>> {
		let spans = words(text);
		let mut at = 0;
		let mut out = Vec::with_capacity(spans.len());
		for (from, to) in spans {
			let gap = &text[at..from];
			if !["", " ", ", "].contains(&gap) || gap.is_empty() != out.is_empty() {
				return None;
			}
			out.push(self.token(gap, &text[from..to])?);
			at = to;
		}
		self.pair(&mut out)?;
		// "Hän meni kauppaan ja." was cut short.
		if out.last().is_some_and(|x| self.ix.pos_of(x.lemma) & CONJ != 0) {
			return None;
		}
		[".", "!", "?"].contains(&&text[at..]).then_some(out)
	}

	/// pair reads each word with those next to it, as "iso" is an adjective in
	/// "liian iso" and in "iso talo". It gives up on those that do not agree.
	fn pair(&self, t: &mut [Token]) -> Option<()> {
		const PLAIN: [F; 6] = [NOM_SG, NOM_PL, PAR_SG, PAR_PL, GEN_SG, GEN_PL];
		for i in (0..t.len()).rev() {
			let very = i > 0 && t[i].gap == " " && VERY.contains(&&*t[i - 1].key);
			let next = t.get(i + 1).filter(|n| n.gap == " " && matches!(n.kind, Kind::Noun | Kind::Adjective | Kind::Kept));
			let agrees = next.is_some_and(|n| n.cases & t[i].cases != 0);
			// "Vihainen äidille" is fine, but "vihaisille äitiä" is not.
			let bare = t[i].has(&PLAIN);
			let odd = !bare && t[i].kind == Kind::Adjective && !t[i].has(&[ESS_SG, ESS_PL, TRA_SG, TRA_PL]);
			let alone = !agrees && next.is_some_and(|n| odd || bare && n.has(&PLAIN));
			// "Vanhan" needs a noun, or another adjective after a comma or "ja".
			let bound =
				t[i].kind == Kind::Adjective && t[i].cases != 0 && !t[i].has(&[NOM_SG, NOM_PL, PAR_SG, PAR_PL, ESS_SG, ESS_PL, TRA_SG, TRA_PL]);
			let more = t.get(i + 1).is_some_and(|n| n.gap == ", " || JOINTS.contains(&&*n.key));
			if bound && !agrees && !more || t[i].kind == Kind::Adjective && t.get(i + 1).is_some_and(|n| n.kind == Kind::After) {
				return None;
			}
			// "Monella eri tavalla", not "monella eri tavoilla".
			if t[i].key == "eri" && i > 0 && t.get(i + 1).is_some_and(|n| t[i - 1].cases != 0 && t[i - 1].cases & n.cases == 0) {
				return None;
			}
			let counted = next.is_some_and(|n| n.has(&[PAR_SG, PAR_PL]));
			// "Suurin" looks like "suurin joukoin".
			if t[i].is(INS_PL) {
				if t[i].kind != Kind::Adjective || !next.is_some_and(|n| n.has(&[NOM_SG])) {
					return None;
				}
				t[i].cases = 1 << NOM_SG.number();
				t[i].tags = vec![tag(INS_PL)];
				continue;
			}
			let either = t[i].kind == Kind::Noun && self.ix.pos_of(t[i].lemma) & ADJ != 0;
			if either && alone {
				return None;
			}
			// "Hän on vanha" but "hän on Matin vanha tuttu".
			let of = i > 0 && t[i - 1].has(&[GEN_SG, GEN_PL]);
			let is = t[..i].iter().rposition(Token::verb).is_some_and(|k| t[k].lemma == "olla");
			let head = i > 0 && t[i - 1].goes_with(&t[i]);
			let told = t[i].has(&[NOM_SG, NOM_PL, PAR_PL]) && !of && !head && is;
			if either && (very || agrees || told) {
				t[i].kind = Kind::Adjective;
			}
			// "Vuonna" needs a number or a word such as "ensi".
			if t[i].key == "vuonna" && !(i > 0 && t[i - 1].goes_with(&t[i])) {
				return None;
			}
			// "Yli miljardia" needs a number.
			if ["yli", "alle"].contains(&&*t[i].key) && counted {
				return None;
			}
			// "Lasi vettä" needs a word such as "lasi".
			if t[i].kind == Kind::Noun && t[i].has(&[NOM_SG, NOM_PL]) && counted {
				return None;
			}
			if very && t[i].kind == Kind::Noun || t[i].kind == Kind::Adjective && alone {
				return None;
			}
		}
		Some(())
	}

	fn token<'t>(&self, gap: &'t str, text: &'t str) -> Option<Token<'t>> {
		let key = norm(text).into_owned();
		let mut out = Token { gap, text, key, kind: Kind::Other, lemma: "", tags: Vec::new(), endings: Endings::default(), group: None, cases: 0 };
		if starts_upper(text) {
			let name = self.names.get(&out.key);
			if let Some(cases) = name.filter(|_| !gap.is_empty() || self.ix.lookup(&out.key).is_empty()) {
				out.kind = Kind::Name;
				out.tags = cases.iter().map(|&f| tag(f)).collect();
				out.cases = bits(&out.tags);
				return Some(out);
			}
			if !gap.is_empty() || name.is_some() || self.proper.get(&out.key).is_some_and(|n| n[1] > n[0]) {
				return None;
			}
		}
		if NOT.iter().any(|n| n.0 == out.key) {
			out.kind = Kind::Not;
			return Some(out);
		}
		let found = self.ix.analyse(&out.key);
		// "Hyvin" is not a form of "hyvä" here.
		let still = |a: &&Analysis| self.ix.rec(a.id).is_some_and(|r| r.lemma == out.key && r.pos & (SUBST | ADJ | VERB | PRON | NUM) == 0);
		let of = found.iter().find(still).map(|a| vec![a]).or_else(|| self.meant(&found))?;
		let first = of.first()?;
		let lemma = self.ix.rec(first.id)?.lemma;
		if of.iter().any(|a| a.endings != first.endings) {
			return None;
		}
		out.lemma = lemma;
		out.endings = first.endings;
		out.tags = unique(of.iter().flat_map(|a| a.tags.clone()).collect());
		out.group = self.groups.get(lemma).copied();
		out.kind = self.kind(lemma, &out)?;
		if matches!(out.kind, Kind::Noun | Kind::Adjective) && !out.tags.iter().all(|t| bits(&[*t]) != 0 || t.case != NONE) {
			return None;
		}
		// "Pituudeltaan" is used with a few words only.
		if out.kind == Kind::Noun && !out.endings.possessive.is_empty() && (out.is(ABL_SG) || out.is(ABL_PL)) {
			out.kind = Kind::Kept;
		}
		if !matches!(out.kind, Kind::Before | Kind::After | Kind::Adverb | Kind::Other) {
			out.cases = bits(&out.tags);
		}
		Some(out)
	}

	/// meant finds the one word that a form is of.
	fn meant<'f>(&self, found: &'f [Analysis]) -> Option<Vec<&'f Analysis>> {
		let lemma = |a: &Analysis| self.ix.rec(a.id).map(|r| r.lemma);
		let count = |a: &Analysis| self.counts[a.id as usize];
		let best = found.iter().max_by_key(|a| count(a))?;
		let rivals = found.iter().filter(|a| lemma(a) != lemma(best)).map(count).max();
		(rivals.is_none_or(|n| n * SURE <= count(best))).then(|| found.iter().filter(|a| lemma(a) == lemma(best)).collect())
	}

	fn kind(&self, lemma: &str, t: &Token) -> Option<Kind> {
		let pos = self.ix.pos_of(lemma);
		if lemma.starts_with(char::is_uppercase) || pos & (NEG | ABBR) != 0 {
			return if pos & CONJ != 0 { Some(Kind::Other) } else { None };
		}
		if PLAIN.contains(&lemma) {
			return Some(Kind::Plain);
		}
		if pos & NUM != 0 {
			return Some(Kind::Number);
		}
		if kept(lemma) || t.group.is_some() {
			return Some(Kind::Kept);
		}
		Some(match pos {
			VERB => Kind::Verb,
			SUBST => Kind::Noun,
			ADJ => Kind::Adjective,
			_ if pos == SUBST | ADJ => Kind::Noun,
			_ if pos & PRON != 0 => Kind::Pronoun,
			_ if pos & PREP != 0 => Kind::Before,
			_ if pos & POSTP != 0 => Kind::After,
			_ if pos & (SUBST | ADJ | VERB) != 0 => return None,
			ADV => Kind::Adverb,
			_ => Kind::Other,
		})
	}
}

/// finite gives the form of a verb that can be the only one of its clause.
fn finite(t: &Token) -> Option<F> {
	t.tags.iter().map(|t| t.form).find(|f| f.finite())
}

/// clauses cuts a sentence into clauses, each with one finite verb.
pub fn clauses(t: &[Token]) -> Option<Vec<Clause>> {
	let sure = |x: &Token| x.kind == Kind::Not || x.verb() && !x.is(INF1) && finite(x).is_some();
	let mut cuts = vec![0];
	cuts.extend((1..t.len()).filter(|&i| t[i].gap == ", "));
	cuts.push(t.len());
	let mut parts = Vec::new();
	for w in cuts.windows(2) {
		let mut from = w[0];
		for i in w[0] + 1..w[1] {
			let joint = JOINTS.contains(&&*t[i].key) || t[i].key.ends_with("kä") && t[i].kind == Kind::Not;
			if joint && t[from..i].iter().any(sure) && t[i..w[1]].iter().any(sure) {
				parts.push((from, i));
				from = i;
			}
		}
		parts.push((from, w[1]));
	}
	let mut out: Vec<Clause> = Vec::new();
	for (n, &(from, to)) in parts.iter().enumerate() {
		let next = parts.get(n + 1).map(|p| &t[p.0]);
		let link = match next {
			Some(x) if ["että", "ettei", "etteivät", "etten"].contains(&&*x.key) => THAT,
			Some(x) if ASKING.contains(&&*x.key) || ["mikä", "kuka", "kumpi"].contains(&x.lemma) || x.endings.clitic == "ko" => ASK,
			_ => 0,
		};
		let mut c = clause(t, from, to, link)?;
		// "Kissa söi ja nukkui" has one subject.
		let shares = out.last().is_some_and(|p| p.subject && p.person == c.person) && JOINTS.contains(&&*t[from].key);
		c.subject |= shares;
		if shares {
			c.acts.iter_mut().for_each(|a| a.takes |= SUBJECT);
		}
		out.push(c);
	}
	(out.len() > 1 || !WHEN.contains(&&*t[0].key)).then_some(out)
}

/// Found is what the words around a verb are.
#[derive(Default)]
struct Found {
	/// noms are the nominatives: where, and if in the plural.
	noms: Vec<(usize, bool)>,
	total: bool,
	partial: bool,
	with: usize,
	/// joined is where the second of "kissa ja koira" is.
	joined: Option<usize>,
	unsure: bool,
	unsuited: bool,
}

fn clause(t: &[Token], from: usize, to: usize, link: usize) -> Option<Clause> {
	let mut c = Clause::default();
	let not = (from..to).find(|&i| t[i].kind == Kind::Not);
	let mut verbs: Vec<usize> = (from..to).filter(|&i| t[i].verb()).collect();
	let mut take = |i: usize| {
		let at = verbs.iter().position(|&v| v == i).unwrap();
		verbs.remove(at);
	};
	// The verb that tells the person, and its form.
	let (mut head, mut form, person) = if let Some(n) = not {
		let person = NOT.iter().find(|x| x.0 == t[n].key)?.1;
		let i = (n + 1..to).find(|&i| t[i].verb())?;
		let form = [IMP_2SG, COND_3SG].into_iter().find(|&f| t[i].is(f)).map(tag).or(t[i].participle(PCP_PAST_ACT))?;
		(i, form, person)
	} else {
		let all: Vec<usize> = (from..to).filter(|&i| t[i].verb() && finite(&t[i]).is_some()).collect();
		let sure: Vec<usize> = all.iter().copied().filter(|&i| !t[i].is(INF1)).collect();
		let i = match (&sure[..], &all[..]) {
			([i], _) | ([], [i, ..]) => *i,
			([], []) => {
				let i = (from..to).find(|&i| t[i].verb() && (t[i].is(IMP_2SG) || t[i].is(IMP_2PL)))?;
				if i != from {
					return None;
				}
				i
			}
			_ => return None,
		};
		let f = finite(&t[i]).or([IMP_2SG, IMP_2PL].into_iter().find(|&f| t[i].is(f)))?;
		(i, tag(f), f)
	};
	take(head);
	let mut plain = t[head].kind == Kind::Plain;
	let being = t[head].lemma == "olla";
	let mut done = false;
	if being && let Some(i) = (head + 1..to).find(|&i| t[i].verb()) {
		let person = [PCP_PAST_ACT, PCP_PAST_PASS].into_iter().find_map(|f| t[i].participle(f));
		if let Some(p) = person {
			take(i);
			(head, form, plain, done) = (i, p, t[i].kind == Kind::Plain, true);
		}
	}
	let passive = person.person() == Some(6) || form.form == PCP_PAST_PASS;
	let command = !done && not.is_none() && [IMP_2SG, IMP_2PL].contains(&form.form);
	let third = !passive && !command && matches!(person.person(), Some(2 | 5));
	c.person = person.person().unwrap_or(9) % 7;
	let needed = NEEDED.contains(&t[head].lemma);

	// A second verb, as in "alkoi sataa" and "meni nukkumaan".
	let mut second = None;
	if let Some(&i) = verbs.first() {
		let forms = [(INF1, DO), (INF3_ILL, TO_DO), (INF3_ELA, FROM_DOING), (INF3_INE, DOING)];
		let (f, how) = forms.into_iter().find(|&(f, _)| t[i].is(f))?;
		if verbs.len() > 1 || i < head {
			return None;
		}
		second = Some((i, tag(f), how));
	}
	let mut x = around(t, from, to, being && !done && second.is_none(), not.is_some());
	// "On helppo tehdä" is said with a few words only.
	x.unsuited |= being && !done && second.is_some_and(|s| [DO, TO_DO].contains(&s.2));
	// "On yhteydessä taloon" is said with a few words only.
	x.unsuited |= being && !done && x.with & (INTO | FROM | OFF | BECOMING) != 0;
	// "Pöydällä ei ole kissaa", not "kissa".
	x.unsuited |= not.is_some() && t[head].lemma == "olla" && matches!(x.noms[..], [n] if n.0 > head);
	x.unsuited |= t[from..to].iter().any(|w| STUCK.contains(&&*w.key));
	if second.is_some_and(|s| (head + 1..s.0).any(|i| t[i].has(&[GEN_SG, PAR_SG, PAR_PL, ACC_SG, NOM_PL])) && !needed) {
		x.unsure = true;
	}

	let plural = person.person() == Some(5);
	if third {
		// The subject is the first that agrees with the verb.
		let own = x.noms.iter().position(|n| n.1 == plural).or(x.noms.iter().position(|_| plural));
		if needed {
			x.total |= !x.noms.is_empty();
		} else {
			// "Peipot on heimo" is about their name.
			x.unsuited |= !plural && x.noms.len() > 1 && x.noms[0].1;
			// "Kaikki kissa juoksivat".
			x.unsuited |= plural && x.joined.is_none() && !x.noms.is_empty() && x.noms.iter().all(|n| !n.1);
			// "Kissa ja koira juoksee".
			x.unsuited |= !plural && x.joined.is_some_and(|i| i < head);
			// "Tutki kaikki talot" has lost its subject.
			x.unsuited |= head == 0 && t[0].endings.clitic.is_empty();
			own.map(|i| x.noms.remove(i));
			c.subject = own.is_some();
			x.unsure |= x.noms.iter().any(|n| !n.1) || x.noms.len() > 1;
			x.total |= !x.noms.is_empty();
		}
	} else if passive || command {
		x.unsure |= x.noms.len() > 1;
		x.total |= !x.noms.is_empty();
	} else {
		const PERSONS: [&str; 6] = ["minä", "sinä", "", "me", "te", ""];
		let own = PERSONS[person.person()? % 6];
		x.noms.retain(|n| t[n.0].key != own);
		x.unsure |= x.noms.iter().any(|n| !n.1) || x.noms.len() > 1;
		x.total |= !x.noms.is_empty();
	}
	c.unsure = x.unsure;
	c.unsuited = x.unsuited || needed && second.is_none();

	let voice = if passive {
		PASSIVE
	} else if command {
		COMMAND
	} else if !third {
		PERSON
	} else if c.subject {
		SUBJECT
	} else {
		0
	};
	let object = [(x.total, TOTAL), (x.partial, PARTIAL)].iter().filter(|o| o.0).fold(0, |a, o| a | o.1);
	let rest = object | x.with | link | if object | link == 0 { ALONE } else { 0 };
	if !plain {
		let takes = voice | second.map_or(rest, |s| s.2);
		c.acts.push(Act { at: head, tag: form, takes });
	}
	if let Some((i, tag, _)) = second
		&& t[i].kind == Kind::Verb
	{
		// Who does it is told by the first verb.
		let who = if needed { 0 } else { voice & (SUBJECT | PASSIVE | PERSON) };
		c.acts.push(Act { at: i, tag, takes: rest | who });
	}
	c.unsuited |= third && !needed && !c.subject && !plain;
	Some(c)
}

/// around reads the words of a clause that are not verbs. being is true if the
/// clause has only "olla".
fn around(t: &[Token], from: usize, to: usize, being: bool, not: bool) -> Found {
	let mut x = Found::default();
	let (mut before, mut like, mut counted, mut many) = (false, false, false, false);
	let mut last: Option<(usize, u32)> = None;
	for i in from..to {
		let w = &t[i];
		let next = t[..to].get(i + 1);
		if w.kind == Kind::Before {
			before = next.is_some_and(|n| n.cases != 0);
		}
		like |= w.key == "kuin";
		many |= MANY.contains(&&*w.key);
		if w.cases == 0 || w.verb() {
			continue;
		}
		if next.is_some_and(|n| w.goes_with(n)) {
			continue;
		}
		// "kaksi taloa" is one thing.
		let number = w.kind == Kind::Number && w.has(&[NOM_SG]) && next.is_some_and(|n| n.has(&[PAR_SG]));
		let of_number = std::mem::replace(&mut counted, number);
		if of_number && w.has(&[PAR_SG]) {
			continue;
		}
		if many && w.has(&[PAR_SG, PAR_PL]) {
			many = false;
			// "paljon taloa" needs a word such as "vesi".
			x.unsuited |= w.has(&[PAR_SG]);
			x.unsure = true;
			continue;
		}
		let nominal = next.filter(|n| n.gap == " " && n.cases != 0);
		if std::mem::take(&mut before) && !w.has(&[GEN_SG, GEN_PL]) || next.is_some_and(|n| n.kind == Kind::After) {
			continue;
		}
		if std::mem::take(&mut like) {
			x.unsuited |= w.has(&[GEN_SG]) && nominal.is_none() || being && w.has(&[PAR_SG]);
			continue;
		}
		if w.kind == Kind::Kept && w.group.is_some() && !w.has(&[NOM_SG, NOM_PL]) {
			continue;
		}
		// "insinööri Matti" is one person, and few words do so.
		let named = w.has(&[NOM_SG, NOM_PL]) && nominal.is_some_and(|n| n.has(&[NOM_SG, NOM_PL]) && n.kind != Kind::Pronoun);
		if named || nominal.is_some_and(|n| w.cases & n.cases & !(1 << GEN_SG.number() | 1 << GEN_PL.number()) != 0) {
			x.unsuited = true;
		}
		// The second of "kissa ja koira" is as the first.
		let joined = i > from && last.is_some_and(|l| l.1 & w.cases != 0 && (l.0 + 1..i).any(|k| ["ja", "tai", "sekä"].contains(&&*t[k].key)));
		if w.has(&[GEN_SG, GEN_PL]) && w.cases.count_ones() == 1 {
			match nominal {
				Some(n) if n.has(&[NOM_SG, NOM_PL, PAR_SG, PAR_PL, GEN_SG, GEN_PL]) => {
					// "jonka mies osti" and "jonka mies nukkui".
					x.unsure |= ["joka", "mikä"].contains(&w.lemma);
				}
				Some(_) => x.unsure = true,
				None if w.has(&[GEN_SG]) => x.total = true,
				None => x.unsure = true,
			}
			continue;
		}
		if w.cases.count_ones() > 1 {
			x.unsure = true;
			continue;
		}
		last = Some((i, w.cases));
		if joined {
			x.joined = w.has(&[NOM_SG, NOM_PL]).then_some(i).or(x.joined);
			continue;
		}
		if w.has(&[NOM_SG, NOM_PL]) {
			x.noms.push((i, w.has(&[NOM_PL])));
		}
		x.total |= w.has(&[ACC_SG, ACC_PL]);
		if w.has(&[PAR_SG, PAR_PL]) {
			x.partial = true;
			// "Talo on vettä" but not "Vesi on taloa".
			x.unsuited |= being && w.has(&[PAR_SG]) && (!not || w.kind == Kind::Adjective) && w.kind != Kind::Pronoun;
		}
		for (cases, how) in [
			([ILL_SG, ILL_PL], INTO),
			([ELA_SG, ELA_PL], FROM),
			([ALL_SG, ALL_PL], ONTO),
			([ABL_SG, ABL_PL], OFF),
			([TRA_SG, TRA_PL], BECOMING),
			([ESS_SG, ESS_PL], BEING),
		] {
			if w.has(&cases) {
				x.with |= how;
			}
		}
	}
	x
}
