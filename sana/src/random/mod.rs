//! Lays out random.bin for engine::random: the words, names and sentences to
//! draw from. A sentence is one of the examples whose words are left out, and
//! any word that fits in the same form can take their places.

mod parse;

use std::collections::HashMap;

use engine::dict::{Index, KOTUS};
use engine::morph::*;
use engine::random::*;
use engine::text::{lower_first, norm, runes, starts_upper, upper_first, words};

use crate::browse::{PARLIAMENT, TATOEBA, WIKIPEDIA, kind_of, plain};
use crate::examples::{Ex, Examples};
use crate::files::{Dict, Writer, chunks, digest, each};
use crate::game::pools::{KNOWN, grim, mix, whole};
use parse::*;

const NAMES: &str = include_str!("../../text/names.txt");
const GROUPS: &str = include_str!("../../text/groups.txt");
/// OTHER_NAMES are names in the examples that are not Finnish.
const OTHER_NAMES: [&str; 8] = ["tom", "mary", "john", "bob", "bill", "jack", "ann", "jim"];
/// A sentence has words that are at least this many times in the examples.
const COMMON: usize = 60;
/// So many of the names are known to all.
const KNOWN_NAMES: usize = 200;
/// USES is how many times a verb must be in the examples to learn its use.
const USES: usize = 30;
/// SENTENCES is the most there are of each length.
const SENTENCES: usize = 12_000;

fn sections(text: &'static str) -> impl Iterator<Item = (&'static str, Vec<&'static str>)> {
	text.split("\n[").skip(1).filter_map(|s| s.split_once(']')).map(|(name, s)| (name, s.split_whitespace().collect()))
}

fn groups() -> Vec<Vec<&'static str>> {
	GROUPS.lines().filter(|l| !l.starts_with('#')).map(|l| l.split(' ').collect()).collect()
}

/// name_forms gives the forms of a name from NOM_SG to ABE_SG, or none if its
/// ending does not tell how it inflects.
fn name_forms(ix: &Index, name: &str) -> Option<Vec<String>> {
	let mut end = name.chars().rev();
	let (z, y, x) = (end.next()?, end.next()?, end.next()?);
	let (tn, av) = match (x, y, z) {
		('n', 'e', 'n') => (38, 0),
		(_, _, 's') => return None,
		(_, _, z) if !vowel(z) => (5, 0),
		(_, 'k', _) if x == 'k' => (0, b'A'),
		(_, 'p', _) if x == 'p' => (0, b'B'),
		(_, 't', _) if x == 't' => (0, b'C'),
		(x, 'k' | 'p' | 't', _) if x != 's' => return None,
		(_, y, 'i' | 'e' | 'u' | 'y') if vowel(y) => return None,
		_ => (0, 0),
	};
	let tn = match z {
		_ if tn > 0 => tn,
		'a' | 'ä' => 10,
		'i' => 5,
		'e' => 8,
		_ => 1,
	};
	let all = ix.tables.plain(name, Spec { tn, av, flags: 0 });
	(0..12).map(|i| all.first(tag(NOM_SG.plus(i))).map(upper_first)).collect()
}

/// Use counts how a verb is used.
#[derive(Clone, Default)]
struct Use {
	n: usize,
	has: [usize; TAKES],
}

impl Use {
	/// takes tells what the verb can have with it: what it often does. What it
	/// nearly always has is there again, moved by MUST.
	fn takes(&self) -> usize {
		let part = |bits: usize| (0..TAKES).filter(|i| bits >> i & 1 == 1).map(|i| self.has[i]).sum::<usize>() * 100 / self.n;
		let object = part(TOTAL | PARTIAL);
		let fits = |&bit: &usize| {
			let least = match bit {
				TOTAL | PARTIAL if object < 40 => 101,
				PARTIAL | PERSON | PASSIVE | COMMAND => 0,
				// "Rakastaa" has only partial ones.
				TOTAL => object / 4,
				ALONE => 35,
				SUBJECT => 25,
				_ => 15,
			};
			self.has[bit.trailing_zeros() as usize] >= 3 && part(bit) >= least
		};
		let all = |f: &dyn Fn(&usize) -> bool| (0..TAKES).map(|i| 1 << i).filter(|b| f(b)).sum::<usize>();
		all(&fits) | all(&|&bit| bit & COMPLEMENTS != 0 && part(bit) >= 50) << MUST
	}
}

/// proper finds the words that the examples mostly write as names, in any
/// place but the first of a sentence.
fn proper(ex: &Examples) -> HashMap<String, [usize; 2]> {
	let some = chunks(&ex.all);
	let count = |_: &mut (), i: usize| {
		let mut out: HashMap<String, [usize; 2]> = HashMap::new();
		for x in some[i] {
			for (from, to) in words(&x.text).into_iter().skip(1) {
				let w = &x.text[from..to];
				out.entry(norm(w).into_owned()).or_default()[starts_upper(w) as usize] += 1;
			}
		}
		out
	};
	let mut all: HashMap<String, [usize; 2]> = HashMap::new();
	for (w, n) in each(some.len(), || (), count).into_iter().flatten() {
		let sum = all.entry(w).or_default();
		(0..2).for_each(|i| sum[i] += n[i]);
	}
	all
}

/// Entry is a word of today: its first entry, its classes and how many times
/// it is in the examples.
struct Entry {
	id: u32,
	lemma: &'static str,
	pos: u16,
	n: usize,
}

/// entries gives the words of today that suit all, each once.
fn entries(ix: &Index, counts: &[usize]) -> Vec<Entry> {
	let mut out: Vec<Entry> = Vec::new();
	for id in 0..ix.n as u32 {
		let r = ix.rec(id).unwrap();
		let small = r.lemma.chars().all(|c| c.is_lowercase() || c == '-') && !r.lemma.starts_with('-') && runes(r.lemma) > 1;
		if small && r.source == KOTUS && r.labels == 0 && !grim(r.lemma) && out.last().is_none_or(|x| x.lemma != r.lemma) {
			let n = ix.by_lemma(r.lemma).into_iter().map(|id| counts[id as usize]).max().unwrap_or(0);
			out.push(Entry { id, lemma: r.lemma, pos: ix.pos_of(r.lemma), n });
		}
	}
	out
}

/// inflects is true of a word that has every case.
fn inflects(ix: &Index, id: u32) -> bool {
	let all = ix.all_forms(id);
	let first = |f| all.first(tag(f));
	[GEN_SG, PAR_SG, ILL_SG, GEN_PL].iter().all(|&f| first(f).is_some()) && first(NOM_SG) != first(NOM_PL)
}

/// people is true of words for groups of people, whom chance could insult.
fn people(lemma: &str) -> bool {
	const PARTS: &str = "lainen läinen maalai juutal muslim romaani arab somali romani kristitty hindu neekeri lesbo homo vammai pakolai maahanmuut \
		alkuasuk intiaan eskimo katoli buddh islam profeet jumal jeesus kristus paavi piisp saamel ortodok luteril uskov invalid \
		protestant pakan alkuperäiskans mongol osman kurd tataar serb slaav britti kasakka";
	PARTS.split(' ').any(|p| lemma.contains(p))
}

/// Made is a sentence to fill: how many words it has, and its parts.
struct Made {
	words: usize,
	body: Vec<u8>,
	key: u64,
}

/// make turns a sentence into one to fill, if every verb in it is used as it
/// often is.
fn make(lexis: &Lexis, takes: &HashMap<&str, usize>, text: &str) -> Option<Made> {
	let t = lexis.tokens(text)?;
	let all = clauses(&t)?;
	let mut acts: HashMap<usize, Act> = HashMap::new();
	for c in &all {
		if c.unsuited || c.unsure && !c.acts.is_empty() {
			return None;
		}
		for a in &c.acts {
			if !suits(*takes.get(t[a.at].lemma)?, a.takes) {
				return None;
			}
			acts.insert(a.at, *a);
		}
	}
	let mut w = Writer::default();
	let mut parts = Vec::new();
	let mut literal = String::new();
	let (mut open, mut n) = (0, 0);
	for (i, x) in t.iter().enumerate() {
		literal += x.gap;
		let slot = match x.kind {
			Kind::Noun => Some((NOUN, x.tags.clone())),
			Kind::Adjective => Some((ADJECTIVE, x.tags.clone())),
			Kind::Name => Some((NAME, x.tags.clone())),
			Kind::Verb => Some((ACT, vec![acts.get(&i)?.tag])),
			_ if x.group.is_some() && grouped(x) => Some((GROUP, x.tags.clone())),
			Kind::Adverb if manner(&x.key) && t.get(i + 1).is_none_or(|n| n.kind != Kind::Adjective) => Some((MANNER, Vec::new())),
			_ => None,
		};
		let Some((kind, tags)) = slot else {
			literal += &if i == 0 && x.kind != Kind::Name { lower_first(x.text) } else { x.text.to_string() };
			continue;
		};
		if kind != GROUP {
			open += 1;
		}
		if !literal.is_empty() {
			parts.push(text_part(&std::mem::take(&mut literal)));
		}
		let mut p = Writer::default();
		p.num(kind);
		if kind == GROUP {
			p.num(x.group?);
		}
		if kind == ACT {
			p.num(acts[&i].takes);
		}
		p.nums(&tags.iter().flat_map(|t| [t.form.number() as u32, t.case.number() as u32]).collect::<Vec<_>>());
		let place = |all: &[&str], s: &str| all.iter().position(|x| *x == s);
		p.num(place(&SUFFIXES, x.endings.possessive)? + 8 * place(&CLITICS, x.endings.clitic)?);
		parts.push(p.0);
		n += 1;
	}
	literal += &text[text.len() - 1..];
	parts.push(text_part(&literal));
	if open < 2 || n * 3 < t.len() {
		return None;
	}
	w.num(parts.len());
	parts.iter().for_each(|p| w.0.extend(p));
	Some(Made { words: t.len(), key: digest(&w.0), body: w.0 })
}

/// grouped is true if the others of a group stand in this form too: "viikolla"
/// is not used as "vuonna" is.
fn grouped(t: &Token) -> bool {
	const TIMES: [&str; 9] = ["sekunti", "minuutti", "tunti", "päivä", "viikko", "kuukausi", "vuosi", "vuosikymmen", "vuosisata"];
	!TIMES.contains(&t.lemma) || t.tags.iter().all(|t| [PAR_SG, PAR_PL].contains(&t.form))
}

/// manner is true of an adverb that tells how something is done, and not how
/// sure or common it is.
fn manner(w: &str) -> bool {
	const OTHERS: &str = "varmasti erityisesti todennäköisesti ilmeisesti mahdollisesti yleisesti tavallisesti luultavasti pahasti vahvasti \
		valitettavasti toivottavasti jatkuvasti lopullisesti nykyisesti todellisesti alkuperäisesti merkittävästi huomattavasti \
		selvästi vastaavasti kohtalaisesti suhteellisesti satunnaisesti vuotuisesti oletettavasti nähtävästi käytännöllisesti \
		ehdottomasti täydellisesti osittaisesti ihmeellisesti useasti tiettävästi monesti";
	w.ends_with("sti") && OTHERS.split(' ').all(|o| o != w)
}

fn text_part(s: &str) -> Vec<u8> {
	let mut w = Writer::default();
	w.num(TEXT);
	w.str(s);
	w.0
}

/// Out writes the lists, each in its place.
struct Out {
	w: Writer,
	start: usize,
}

impl Out {
	fn numbers(&mut self, p: Pool, v: impl IntoIterator<Item = usize>) {
		self.w.mark(self.start + 4 * p.place());
		let at = self.w.reserve(1);
		let mut n = 0;
		for x in v {
			self.w.u32(x);
			n += 1;
		}
		assert!(n > 0, "nothing to draw from");
		self.w.put(at, n);
	}

	fn items(&mut self, p: Pool, v: &[Vec<u8>]) {
		self.w.mark(self.start + 4 * p.place());
		assert!(!v.is_empty() || matches!(p, Pool::Rare(_)), "nothing to draw from");
		self.w.u32(v.len());
		let at = self.w.reserve(v.len());
		for (i, b) in v.iter().enumerate() {
			self.w.mark(at + 4 * i);
			self.w.0.extend(b);
		}
	}
}

fn written(f: impl FnOnce(&mut Writer)) -> Vec<u8> {
	let mut w = Writer::default();
	f(&mut w);
	w.0
}

/// Source is what the sentences are made from.
struct Source<'a> {
	dict: Dict,
	ex: &'a Examples,
	counts: &'a [usize],
	names: HashMap<String, Vec<F>>,
	groups: HashMap<String, usize>,
	proper: HashMap<String, [usize; 2]>,
}

impl Source<'_> {
	fn lexis<'a>(&'a self, ix: &'a Index) -> Lexis<'a> {
		Lexis { ix, counts: self.counts, names: &self.names, groups: &self.groups, proper: &self.proper }
	}

	/// uses learns from every example how each verb is used.
	fn uses(&self) -> HashMap<&'static str, Use> {
		let some = chunks(&self.ex.all);
		let learn = |ix: &mut Index, i: usize| {
			let lexis = self.lexis(ix);
			let mut uses: HashMap<&'static str, Use> = HashMap::new();
			for x in some[i] {
				let text = plain(&x.text);
				let Some(t) = lexis.tokens(&text) else { continue };
				for a in clauses(&t).into_iter().flatten().filter(|c| !c.unsure && !c.unsuited).flat_map(|c| c.acts) {
					let u = uses.entry(t[a.at].lemma).or_default();
					u.n += 1;
					(0..TAKES).filter(|b| a.takes >> b & 1 == 1).for_each(|b| u.has[b] += 1);
				}
			}
			uses
		};
		let mut uses: HashMap<&'static str, Use> = HashMap::new();
		for (lemma, u) in each(some.len(), || self.dict.index(), learn).into_iter().flatten() {
			let sum = uses.entry(lemma).or_default();
			sum.n += u.n;
			sum.has.iter_mut().zip(u.has).for_each(|(a, b)| *a += b);
		}
		uses
	}

	/// sentences makes those to fill, in a mixed order and none twice.
	fn sentences(&self, takes: &HashMap<&str, usize>) -> Vec<Made> {
		let some = chunks(&self.ex.all);
		let fits = |x: &&Ex| [WIKIPEDIA, TATOEBA, PARLIAMENT].contains(&kind_of(&x.source, &x.url));
		let turn = |ix: &mut Index, i: usize| {
			let lexis = self.lexis(ix);
			let texts = some[i].iter().filter(fits).map(|x| plain(&x.text)).filter(|s| whole(s, 12, 140));
			texts.filter_map(|s| make(&lexis, takes, &s)).collect::<Vec<_>>()
		};
		let mut made: Vec<_> = each(some.len(), || self.dict.index(), turn).into_iter().flatten().collect();
		made.sort_by_key(|m| (mix(m.key), m.key));
		made.dedup_by_key(|m| m.key);
		made
	}
}

/// classes writes the words and names to draw alone.
fn classes(out: &mut Out, entries: &[Entry], names: &HashMap<&str, Vec<&str>>) {
	for (c, pos) in [SUBST, ADJ, VERB, ADV, PRON, NUM, INTERJ].into_iter().enumerate() {
		let of = |known: bool| entries.iter().filter(move |e| e.pos & pos != 0 && (e.n >= KNOWN) == known).map(|e| e.id as usize);
		out.numbers(Pool::Known(c), of(true));
		out.numbers(Pool::Rare(c), of(false));
	}
	for (c, class) in CLASSES.iter().enumerate().skip(OF_ENTRIES) {
		let all: Vec<_> = names[class].iter().map(|n| written(|w| w.str(n))).collect();
		let known = if *class == "kunta" { all.len() } else { KNOWN_NAMES };
		out.items(Pool::Known(c), &all[..known]);
		out.items(Pool::Rare(c), &all[known..]);
	}
}

/// cased tells which cases each form of a name can be.
fn cased(forms: impl Iterator<Item = Vec<String>>) -> HashMap<String, Vec<F>> {
	let mut names: HashMap<String, Vec<F>> = HashMap::new();
	for (i, s) in forms.flat_map(|f| f.into_iter().enumerate()) {
		let cases = names.entry(norm(&s).into_owned()).or_default();
		if !cases.contains(&NOM_SG.plus(i)) {
			cases.push(NOM_SG.plus(i));
		}
	}
	names
}

/// group gives the entries of the words of a group.
fn group(ix: &Index, words: &[&str]) -> Vec<u32> {
	let pos = ix.rec(ix.by_lemma(words[0])[0]).unwrap().pos;
	words.iter().filter_map(|w| ix.by_lemma(w).into_iter().find(|&id| ix.rec(id).unwrap().pos == pos)).collect()
}

pub fn build(dict: Dict, ex: &Examples, counts: &[usize]) -> Vec<u8> {
	let ix = &dict.index();
	let entries = entries(ix, counts);
	let mut w = Writer::default();
	let start = w.reserve(Pool::COUNT);
	let mut out = Out { w, start };
	let listed: HashMap<_, _> = sections(NAMES).collect();
	classes(&mut out, &entries, &listed);

	let first = ["mies", "nainen"].into_iter().flat_map(|c| listed[c].iter().take(KNOWN_NAMES)).filter(|n| !n.contains('-'));
	let names: Vec<_> = first.filter_map(|n| name_forms(ix, &norm(n))).collect();
	out.items(Pool::Names, &names.iter().map(|f| written(|w| w.strs(f))).collect::<Vec<_>>());
	let groups = groups();
	out.items(Pool::Groups, &groups.iter().map(|g| written(|w| w.nums(&group(ix, g)))).collect::<Vec<_>>());

	let others = OTHER_NAMES.iter().filter_map(|n| name_forms(ix, n));
	let source = Source {
		dict,
		ex,
		counts,
		names: cased(names.iter().cloned().chain(others)),
		groups: groups.iter().enumerate().flat_map(|(i, g)| g.iter().map(move |w| (w.to_string(), i))).collect(),
		proper: proper(ex),
	};
	// "Italia" is a language too, but mostly a country.
	let named = |id: u32| {
		let all = ix.all_forms(id);
		let forms = (0..12).filter_map(|i| source.proper.get(all.first(tag(NOM_SG.plus(i)))?));
		let [small, big] = forms.fold([0, 0], |a, n| [a[0] + n[0], a[1] + n[1]]);
		big * 2 > small
	};
	let free = |e: &&Entry| !people(e.lemma) && !named(e.id) && !source.groups.contains_key(e.lemma) && inflects(ix, e.id) && !kept(e.lemma);
	let common = |pos: u16| entries.iter().filter(move |e| e.pos == pos && e.n >= COMMON);
	out.numbers(Pool::Nouns, common(SUBST).filter(free).map(|e| e.id as usize));
	out.numbers(Pool::Adjectives, common(ADJ).filter(free).map(|e| e.id as usize));
	out.items(Pool::Manners, &common(ADV).filter(|e| manner(e.lemma)).map(|e| written(|w| w.str(e.lemma))).collect::<Vec<_>>());

	let uses = source.uses();
	let verbs: Vec<_> = common(VERB).filter_map(|e| Some((e, uses.get(e.lemma).filter(|u| u.n >= USES)?.takes()))).collect();
	out.numbers(Pool::Verbs, verbs.iter().map(|v| v.0.id as usize));
	out.numbers(Pool::Takes, verbs.iter().map(|v| v.1));
	let made = source.sentences(&verbs.iter().map(|v| (v.0.lemma, v.1)).collect());
	for (i, fits) in [3..=5, 6..=8, 9..=16].into_iter().enumerate() {
		let some: Vec<_> = made.iter().filter(|m| fits.contains(&m.words)).take(SENTENCES).map(|m| m.body.clone()).collect();
		out.items(Pool::Sentences(i), &some);
	}
	out.w.0
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn verbs_take_what_they_often_have() {
		let mut u = Use { n: 100, ..Use::default() };
		let mut has = |bit: usize, n: usize| u.has[bit.trailing_zeros() as usize] = n;
		has(PARTIAL, 5);
		has(ALONE, 95);
		has(SUBJECT, 90);
		has(1 << 3, 70);
		let takes = u.takes();
		assert!(suits(takes, ALONE | SUBJECT | 1 << 3));
		assert!(!suits(takes, PARTIAL | SUBJECT | 1 << 3));
		// It nearly always has the case that is missing here.
		assert!(!suits(takes, ALONE | SUBJECT));
	}

	#[test]
	fn names_have_every_class() {
		let listed: HashMap<_, _> = sections(NAMES).collect();
		assert!(CLASSES[OF_ENTRIES..].iter().all(|c| listed[c].len() > KNOWN_NAMES));
		assert!(groups().iter().all(|g| g.len() > 1));
	}
}
