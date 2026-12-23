//! Builds the word index from the word lists: entries.bin, postings.bin and
//! the two transducers.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

use engine::dict::{KOTUS, Map};
use engine::morph::*;
use engine::text::{norm, runes};

use crate::files::{Dict, Res, Writer, chunks, each, write};

#[derive(Clone)]
struct Entry<'a> {
	lemma: &'a str,
	pos: u16,
	homonym: u8,
	specs: [Spec; 3],
	labels: u8,
	source: u8,
}

const LABELS: [&str; 7] = ["vanh.", "vanhahk.", "murt.", "ark.", "sl.", "harv.", "run."];
const SOURCES: [&str; 3] = ["wikt", "vks", "sms"];

fn pos_of(s: &str) -> u16 {
	let bit = |w| match w {
		"substantiivi" => SUBST,
		"adjektiivi" => ADJ,
		"verbi" => VERB,
		"adverbi" => ADV,
		"interjektio" => INTERJ,
		"pronomini" => PRON,
		"numeraali" => NUM,
		"konjunktio" | "alistuskonjunktio" | "rinnastuskonjunktio" => CONJ,
		"prepositio" => PREP,
		"postpositio" => POSTP,
		"lyhenne" => ABBR,
		"kieltoverbi" => NEG,
		_ => 0,
	};
	s.split(|c: char| !c.is_alphabetic()).map(bit).fold(0, |a, b| a | b)
}

/// brackets takes them off, if s has both.
fn brackets(s: &str) -> (&str, bool) {
	let inner = s.strip_prefix('(').and_then(|s| s.strip_suffix(')'));
	(inner.unwrap_or(s).trim(), inner.is_some())
}

/// spec reads a type such as "10", "(5*B)", "mon. 38" or "1*(F)".
fn spec(s: &str) -> Option<Spec> {
	let (s, rare) = brackets(s.trim());
	let plural = s.strip_prefix("mon.");
	let (tn, av) = plural.unwrap_or(s).split_once('*').unwrap_or((plural.unwrap_or(s), ""));
	let (av, may_stay) = brackets(av.trim());
	let av = match av.as_bytes() {
		[] => 0,
		[c @ b'A'..=b'M'] => *c,
		_ => return None,
	};
	let flags = rare as u8 + if may_stay && av != 0 { GRADE_MAY_STAY } else { 0 } + if plural.is_some() { PLURAL_ONLY } else { 0 };
	Some(Spec { tn: tn.trim().parse().ok()?, av, flags })
}

fn specs(s: &str) -> Option<[Spec; 3]> {
	const SPECIAL: u8 = 98;
	let mut out = [Spec::default(); 3];
	if s.is_empty() {
		return Some(out);
	}
	if !s.contains(|c: char| c.is_ascii_digit()) {
		out[0].tn = SPECIAL;
		return Some(out);
	}
	for (i, part) in s.split(',').enumerate() {
		*out.get_mut(i)? = spec(part)?;
	}
	Some(out)
}

/// parse reads tab separated lines and counts the fields it can't.
fn parse(src: &str) -> (Vec<Entry<'_>>, usize) {
	let mut bad = 0;
	let mut out = Vec::new();
	for (i, line) in src.trim_start_matches('\u{feff}').lines().enumerate() {
		let mut col = line.split('\t').map(str::trim).chain(std::iter::repeat(""));
		let mut next = || col.next().unwrap();
		let (lemma, homonym, pos, types, extra) = (next(), next(), next(), next(), next());
		if lemma.is_empty() || i == 0 && lemma == "Hakusana" {
			continue;
		}
		let of = |names: &[&str]| extra.split(',').filter_map(|t| names.iter().position(|n| *n == t.trim())).collect::<Vec<_>>();
		let specs = specs(types);
		bad += (pos_of(pos) == 0 && !pos.is_empty()) as usize + specs.is_none() as usize;
		out.push(Entry {
			lemma,
			pos: pos_of(pos),
			homonym: homonym.parse().unwrap_or(0),
			specs: specs.unwrap_or_default(),
			labels: of(&LABELS).into_iter().fold(0, |m, i| m | 1 << i),
			source: of(&SOURCES).first().map_or(KOTUS, |&i| i as u8 + 1),
		});
	}
	(out, bad)
}

const fn of(tn: u8, av: u8) -> Spec {
	Spec { tn, av, flags: 0 }
}

/// MENDED are types the word list has wrong or lacks.
const MENDED: [(&str, Spec); 21] = [
	("halveksunta", of(9, b'J')),
	("huuhdonta", of(9, b'J')),
	("hyväksyntä", of(9, b'J')),
	("väheksyntä", of(9, b'J')),
	("nivonta", of(9, b'J')),
	("hilsehtiä", of(61, b'F')),
	("kyse", of(48, 0)),
	("työkokeilija", of(12, 0)),
	("shinto", of(1, 0)),
	("elkeet", of(48, b'L')),
	("farmarit", of(6, 0)),
	("ikenet", of(32, b'D')),
	("kuteet", of(48, b'F')),
	("portaat", of(41, b'K')),
	("pukimet", of(33, b'D')),
	("ravit", of(5, 0)),
	("rohtimet", of(33, b'F')),
	("ryntäät", of(41, b'J')),
	("uutimet", of(33, b'F')),
	("veljekset", of(39, 0)),
	("vetimet", of(33, b'F')),
];

/// ENDS are the types of compounds that end in no entry of the word list.
const ENDS: [(&str, Spec); 13] = [
	("inen", of(38, 0)),
	("markkanen", of(38, 0)),
	("yliset", of(38, 0)),
	("isuus", of(40, 0)),
	("isyys", of(40, 0)),
	("vuotias", of(41, 0)),
	("raamattu", of(1, b'C')),
	("säädäntö", of(1, b'J')),
	("pirkko", of(1, b'A')),
	("pursu", of(1, 0)),
	("suhta", of(10, b'F')),
	("sälpä", of(10, b'E')),
	("liitäjä", of(10, 0)),
];

fn alone(spec: Spec) -> [Spec; 3] {
	[spec, Spec::default(), Spec::default()]
}

fn mend(e: &mut Entry) {
	if let Some((_, spec)) = MENDED.iter().find(|m| m.0 == e.lemma) {
		e.specs = alone(*spec);
	}
}

pub fn is_prefix(lemma: &str) -> bool {
	lemma.ends_with(['-', '\u{2010}', '\u{2011}'])
}

/// Form is a word form and an entry it is of. head is its first bytes, so that
/// most compare without a look at the text.
#[derive(Clone, Copy)]
struct Form {
	head: u64,
	at: u32,
	len: u32,
	id: u32,
}

/// Part is sorted forms, their texts in one string.
#[derive(Default)]
struct Part {
	text: String,
	forms: Vec<Form>,
}

fn head(b: &[u8]) -> u64 {
	let mut h = [0; 8];
	let n = b.len().min(8);
	h[..n].copy_from_slice(&b[..n]);
	u64::from_be_bytes(h)
}

impl Part {
	fn get(&self, f: &Form) -> &str {
		&self.text[f.at as usize..][..f.len as usize]
	}
	fn add(&mut self, form: &str, id: u32) {
		let form = norm(form);
		self.forms.push(Form { head: head(form.as_bytes()), at: self.text.len() as u32, len: form.len() as u32, id });
		self.text.push_str(&form);
	}
	fn sort(&mut self) {
		let text = &self.text;
		let get = |f: &Form| &text.as_bytes()[f.at as usize..][..f.len as usize];
		self.forms.sort_unstable_by(|a, b| a.head.cmp(&b.head).then_with(|| get(a).cmp(get(b))).then(a.id.cmp(&b.id)));
		self.forms.dedup_by(|a, b| a.id == b.id && a.head == b.head && get(a) == get(b));
	}
	fn has(&self, form: &str) -> bool {
		let h = head(form.as_bytes());
		self.forms.binary_search_by(|f| f.head.cmp(&h).then_with(|| self.get(f).cmp(form))).is_ok()
	}
}

/// Row is how an entry inflects: from its byte cut on by specs, and before it
/// by front.
#[derive(Default)]
struct Row {
	cut: usize,
	specs: [Spec; 3],
	front: Spec,
}

fn same_class(pos: u16, head: u16) -> bool {
	let nominal = SUBST | ADJ | NUM | PRON;
	pos == 0 || head == 0 || pos & head & VERB != 0 || pos & nominal != 0 && head & nominal != 0
}

/// NO_START is what compounds don't start with, though it is a word: "parsakaali"
/// is no "par" + "sakaali".
const NO_START: [&str; 7] = ["en", "et", "ken", "par", "rauhanen", "ta", "toi"];
/// NO_END is what they don't end in: "koululainen" is no "koulu" + "lainen".
const NO_END: [&str; 14] =
	["inen", "ellinen", "eminen", "iminen", "ininen", "lainen", "läinen", "tainen", "asana", "hissukka", "ismi", "kat", "taivot", "ula"];

type Typed = Map<String, Vec<usize>>;

/// Words is what compounds are taken apart with.
struct Words<'a> {
	entries: &'a [Entry<'a>],
	/// The words of Kotus with a type of their own, those of the others, and the
	/// plurals of the first, which "eduskuntavaalit" ends in.
	kotus: Typed,
	extra: Typed,
	plurals: Typed,
	/// The lemmas of Kotus that can start a compound.
	first: HashSet<String>,
	/// "Kielinen" and other ends of words that are no entries.
	nens: HashSet<String>,
	/// The forms of the words of Kotus.
	forms: &'a [Part],
	tables: Tables,
}

impl Words<'_> {
	fn new<'a>(entries: &'a [Entry<'a>], forms: &'a [Part]) -> Words<'a> {
		let mut w = Words {
			entries,
			kotus: Map::default(),
			extra: Map::default(),
			plurals: Map::default(),
			first: HashSet::new(),
			nens: HashSet::new(),
			forms,
			tables: Tables::new(),
		};
		for (i, e) in entries.iter().enumerate() {
			if !matches!(e.specs[0].tn, 0 | 50 | 51 | 99..) && runes(e.lemma) > 1 {
				let typed = if e.source == KOTUS { &mut w.kotus } else { &mut w.extra };
				typed.entry(e.lemma.to_string()).or_default().push(i);
				if e.source == KOTUS
					&& e.specs[0].tn < 50
					&& let Some(plural) = w.tables.plain(e.lemma, e.specs[0]).first(tag(NOM_PL))
				{
					w.plurals.entry(plural.to_string()).or_default().push(i);
				}
			}
			if e.source == KOTUS && e.pos != VERB && e.pos != INTERJ {
				w.first.insert(norm(e.lemma).trim_end_matches('-').to_string());
			}
		}
		let ends = |e: &Entry| w.nen(e).map(|cut| e.lemma[cut..].to_string());
		w.nens = entries.iter().filter(|e| e.source == KOTUS).filter_map(ends).collect();
		w
	}

	/// known reports whether w is a word or form of Kotus.
	fn known(&self, w: &str) -> bool {
		self.forms.iter().any(|p| p.has(norm(w).trim_end_matches('-')))
	}

	/// starts reports whether a compound can start with w: a lemma, a genitive,
	/// "ihmis" of "ihminen", or "haukkuma", "haukkuja" or "haukkumis" of
	/// "haukkua".
	fn starts(&self, w: &str) -> bool {
		let w = norm(w);
		let w = w.trim_end_matches('-');
		let nen = w.strip_suffix('s').map(|w| [w, "nen"].concat());
		let verb = ["ma", "mä", "ja", "jä", "mis"].iter().find_map(|end| w.strip_suffix(end));
		if NO_START.contains(&w) {
			return false;
		}
		self.first.contains(w)
			|| w.ends_with('n') && self.known(w)
			|| nen.is_some_and(|n| self.first.contains(&n))
			|| verb.is_some_and(|v| ["man", "män"].iter().any(|end| self.known(&[v, end].concat())))
	}

	/// compound reports whether w is a start of a compound and one more, such
	/// as "pakohuone".
	fn compound(&self, w: &str) -> bool {
		w.char_indices().skip(3).any(|(i, _)| runes(&w[i..]) > 2 && self.starts(&w[..i]) && (self.starts(&w[i..]) || self.compound(&w[i..])))
	}

	/// nen finds where "mielinen" starts in "ahdasmielinen", which is no word
	/// of its own but made of one.
	fn nen(&self, e: &Entry) -> Option<usize> {
		let made = |w: &str| ["", "i", "en"].iter().any(|end| self.known(&[w, end].concat()));
		let ends = |w: &str| if e.source == KOTUS { runes(w) > 5 && made(&w[..w.len() - 4]) } else { self.nens.contains(w) };
		e.lemma.strip_suffix("inen")?;
		let mut cuts = e.lemma.char_indices().skip(3).map(|x| x.0);
		cuts.find(|&i| {
			let (front, end) = e.lemma.split_at(i);
			end.len() > 4 && ends(end) && (self.starts(front) || self.compound(front))
		})
	}

	/// find finds the longest word that ends a compound, after one that passes.
	fn find(&self, e: &Entry, among: &Typed, least: usize, passes: impl Fn(&str) -> bool) -> Option<Row> {
		e.lemma.char_indices().skip(least).find_map(|(cut, _)| {
			let (front, head) = e.lemma.split_at(cut);
			let h = among.get(head)?.iter().map(|&h| &self.entries[h]).find(|h| same_class(e.pos, h.pos))?;
			if NO_START.contains(&front) || NO_END.contains(&head) || !passes(front) {
				return None;
			}
			let own = self.kotus.get(front).or_else(|| self.plurals.get(front)).filter(|_| e.specs[0].tn == 51);
			Some(Row { cut, specs: h.specs, front: own.map(|f| self.entries[f[0]].specs[0]).unwrap_or_default() })
		})
	}

	/// strict finds the word that ends a compound of known words.
	fn strict(&self, e: &Entry) -> Option<Row> {
		let of = |among| {
			let row = self.find(e, among, 3, |f| self.first.contains(&*norm(f)));
			row.or_else(|| self.find(e, among, 3, |f| self.starts(f))).or_else(|| self.find(e, among, 3, |f| self.compound(f)))
		};
		of(&self.kotus).or_else(|| of(&self.plurals)).or_else(|| Some(Row { cut: self.nen(e)?, specs: alone(ENDS[0].1), ..Row::default() }))
	}

	/// resolve finds the word that ends a compound, which it inflects as.
	fn resolve(&self, e: &Entry) -> Option<Row> {
		let known = |f: &str| e.source == KOTUS || self.known(f);
		let loose = |among| {
			let row = self.find(e, among, 1, |f| self.starts(f));
			// "C-kasetti" is no "C-k" + "asetti".
			let row = row.or_else(|| self.find(e, among, 3, |f| !f.contains('-') && known(f)));
			row.or_else(|| self.find(e, among, 1, known))
		};
		let row = self.strict(e).or_else(|| loose(&self.kotus)).or_else(|| loose(&self.plurals));
		row.or_else(|| self.find(e, &self.extra, 1, |f| self.known(f))).or_else(|| {
			let end = ENDS.iter().find(|end| e.lemma.ends_with(end.0))?;
			Some(Row { specs: alone(end.1), ..Row::default() })
		})
	}

	/// end finds where the end of a word with a type of its own starts, if that
	/// takes other vowels than the whole would: "kirje" of "ilmakirje". The
	/// words of Kotus with a type are no compounds: "prosentti" is not "pro" +
	/// "sentti".
	fn end(&self, e: &Entry) -> Option<Row> {
		if e.source == KOTUS || !(1..50).contains(&e.specs[0].tn) || !is_back(e.lemma) {
			return None;
		}
		self.strict(e).filter(|r| r.specs[0].tn == e.specs[0].tn && !self.tables.harmony(&e.lemma[r.cut..]))
	}
}

struct Analysed {
	rows: Vec<Row>,
	parts: Vec<Part>,
	compounds: usize,
	unresolved: usize,
}

fn analyse(entries: &[Entry], kotus: &[Part]) -> Analysed {
	let words = Words::new(entries, kotus);
	let (mut compounds, mut unresolved) = (0, 0);
	let mut rows = Vec::with_capacity(entries.len());
	for e in entries {
		let inflects = e.pos == 0 || e.pos & (SUBST | ADJ | VERB | PRON | NUM) != 0;
		if !matches!(e.specs[0].tn, 0 | 50 | 51) || !inflects || is_prefix(e.lemma) {
			let specs = if is_prefix(e.lemma) { Default::default() } else { e.specs };
			rows.push(words.end(e).unwrap_or(Row { specs, ..Row::default() }));
			continue;
		}
		let row = words.resolve(e);
		*if row.is_some() { &mut compounds } else { &mut unresolved } += 1;
		rows.push(row.unwrap_or_default());
	}
	let lemmas: HashSet<_> = entries.iter().map(|e| norm(e.lemma)).collect();
	let own = |f: &str| lemmas.contains(&norm(f));
	let all: Vec<_> = entries.iter().zip(&rows).enumerate().collect();
	let some = chunks(&all);
	let parts = each(some.len(), Tables::new, |t, i| {
		let mut out = Part::default();
		for (id, (e, r)) in some[i] {
			if !is_prefix(e.lemma) {
				forms_of(t, e, r, &own, &mut |f| out.add(f, *id as u32));
			}
		}
		out.sort();
		out
	});
	Analysed { rows, parts, compounds, unresolved }
}

fn forms_of(t: &Tables, e: &Entry, r: &Row, own: &dyn Fn(&str) -> bool, add: &mut dyn FnMut(&str)) {
	add(e.lemma);
	let forms = if r.front.tn == 0 { t.full(e.lemma, r.cut, &r.specs, r.front) } else { t.entry(e.lemma, r.cut, &r.specs, r.front) };
	forms.iter().filter(|f| f.0.form != STEM && f.0.case != STEM).for_each(|f| add(f.1));
	if e.pos & NEG != 0 {
		negations(e.lemma).iter().for_each(|f| add(f));
	}
	if e.pos & ADJ == 0 && e.lemma != "usea" {
		return;
	}
	let Some(c) = compare(&forms, e.lemma, r.cut, &r.specs) else { return };
	let mut new = |f: &str| {
		if !own(f) {
			add(f);
		}
	};
	for (degree, of) in [(&c.better, Tables::comparative as fn(&Tables, &str) -> Forms), (&c.best, Tables::superlative)] {
		degree.iter().filter(|s| !own(s)).for_each(|s| of(t, s).iter().for_each(|f| new(f.1)));
	}
	[c.adverb, c.more, c.most].iter().flatten().for_each(|s| new(s));
}

/// merge calls f with each form in order and the entries it is of.
fn merge(parts: &[Part], mut f: impl FnMut(&str, &[u32]) -> Res<()>) -> Res<()> {
	let mut heads: Vec<(&Part, &[Form])> = parts.iter().map(|p| (p, &p.forms[..])).filter(|p| !p.1.is_empty()).collect();
	let less = |a: &(&Part, &[Form]), b: &(&Part, &[Form])| {
		let (x, y) = (&a.1[0], &b.1[0]);
		x.head.cmp(&y.head).then_with(|| a.0.get(x).cmp(b.0.get(y))).then(x.id.cmp(&y.id))
	};
	// Kept in order, the next form last.
	heads.sort_unstable_by(|a, b| less(b, a));
	let mut form = "";
	let mut ids = Vec::new();
	while let Some((part, forms)) = heads.pop() {
		let next = part.get(&forms[0]);
		if next != form {
			if !ids.is_empty() {
				f(form, &ids)?;
			}
			form = next;
			ids.clear();
		}
		ids.push(forms[0].id);
		if forms.len() > 1 {
			let rest = (part, &forms[1..]);
			let at = heads.partition_point(|h| less(h, &rest) == Ordering::Greater);
			heads.insert(at, rest);
		}
	}
	if ids.is_empty() { Ok(()) } else { f(form, &ids) }
}

pub fn build(files: &[String], dir: &Path) -> Res<()> {
	let mut src = String::new();
	for p in files {
		src.push_str(&fs::read_to_string(p)?);
		if !src.ends_with('\n') {
			src.push('\n');
		}
	}
	let (mut entries, bad) = parse(&src);
	entries.iter_mut().for_each(mend);
	let all = entries.len();
	let kotus = kotus_forms(&entries);
	entries.retain(|e| e.source == KOTUS || !kotus.iter().any(|p| p.has(&norm(e.lemma))));
	fs::create_dir_all(dir)?;
	let mut lemmas = BTreeMap::new();
	for (id, e) in entries.iter().enumerate().filter(|(_, e)| !is_prefix(e.lemma)) {
		lemmas.entry(norm(e.lemma).into_owned()).or_insert(id as u64);
	}
	write(dir.join("lemmas.fst"), fst::Map::from_iter(lemmas)?.as_fst().as_bytes())?;
	println!("{bad} odd fields, {} extra words dropped as forms of Kotus words", all - entries.len());
	save(&entries, &kotus, dir)
}

/// inflect builds the index anew from its own entries, to go by changed tables.
pub fn inflect(dir: &Path) -> Res<()> {
	let ix = Dict::open(dir)?.index();
	let entry = |id| {
		let r = ix.rec(id).unwrap();
		let mut e = Entry { lemma: r.lemma, pos: r.pos, homonym: r.homonym, specs: r.specs, labels: r.labels, source: r.source };
		if r.cut > 0 {
			e.specs = Default::default();
			e.specs[0].tn = if r.front.tn == 0 { 50 } else { 51 };
		}
		mend(&mut e);
		e
	};
	let entries: Vec<_> = (0..ix.n as u32).map(entry).collect();
	save(&entries, &kotus_forms(&entries), dir)
}

/// kotus_forms gives the forms of the words of Kotus, which come first. The
/// words that are no compounds help to take apart those that are.
fn kotus_forms(entries: &[Entry]) -> Vec<Part> {
	let own = &entries[..entries.partition_point(|e| e.source == KOTUS)];
	analyse(own, &analyse(own, &[]).parts).parts
}

fn save(entries: &[Entry], kotus: &[Part], dir: &Path) -> Res<()> {
	let a = analyse(entries, kotus);

	// A form of one entry has its number; others say where the numbers are.
	const MOST: usize = 255;
	let mut postings = vec![0];
	let (mut forms, mut shared) = (0, 0);
	let mut out = fst::MapBuilder::memory();
	merge(&a.parts, |form, ids| {
		forms += 1;
		if let [id] = ids {
			return Ok(out.insert(form, (*id as u64) << 1 | 1)?);
		}
		shared += 1;
		out.insert(form, (postings.len() as u64) << 1)?;
		let ids = &ids[..ids.len().min(MOST)];
		postings.push(ids.len() as u8);
		postings.extend(ids.iter().flat_map(|id| id.to_le_bytes()));
		Ok(())
	})?;
	write(dir.join("forms.fst"), &out.into_inner()?)?;
	write(dir.join("postings.bin"), &postings)?;

	let mut w = Writer::default();
	w.u32(entries.len());
	let places = w.reserve(entries.len());
	let start = w.at();
	for (i, (e, r)) in entries.iter().zip(&a.rows).enumerate() {
		w.put(places + 4 * i, w.at() - start);
		w.0.extend((e.lemma.len() as u16).to_le_bytes());
		w.0.extend(e.lemma.as_bytes());
		w.0.extend(e.pos.to_le_bytes());
		w.0.extend([e.homonym, r.cut as u8]);
		w.0.extend(r.specs.iter().chain([&r.front]).flat_map(|s| [s.tn, s.av, s.flags]));
		w.0.extend([e.labels, e.source]);
	}
	write(dir.join("entries.bin"), &w.0)?;
	println!("{} entries ({} compounds resolved, {} unresolved), {forms} forms ({shared} ambiguous)", entries.len(), a.compounds, a.unresolved);
	Ok(())
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn takes_compounds_apart() {
		let src = "\
talvi\t\tsubstantiivi\t7
sota\t\tsubstantiivi\t10*F
isotaa\t\tverbi\t53
ruoka\t\tsubstantiivi\t10*D
lista\t\tsubstantiivi\t9
kalistaa\t\tverbi\t53
kala\t\tsubstantiivi\t9
paikka\t\tsubstantiivi\t9*A
mieli\t\tsubstantiivi\t26
ahdas\t\tadjektiivi\t41*F
pako\t\tsubstantiivi\t1*D
huone\t\tsubstantiivi\t48
peli\t\tsubstantiivi\t5
epeli\t\tsubstantiivi\t6
kirje\t\tsubstantiivi\t48
talvisota\t\tsubstantiivi\t50
ruokalista\t\tsubstantiivi\t50
kalapaikat\t\tsubstantiivi\t50
pakohuonepeli\t\tsubstantiivi\t50
ahdasmielinen\t\tadjektiivi\t50
ahdasmielisyys\t\tsubstantiivi\t50
kaksivuotias\t\tadjektiivi\t50
kalakirje\t\tsubstantiivi\t48\twikt
";
		let (entries, bad) = parse(src);
		assert_eq!(bad, 0);
		let a = analyse(&entries, &kotus_forms(&entries));
		for (word, form, tn) in [
			("talvi|sota", "talvisodan", 10),
			("ruoka|lista", "ruokalistan", 9),
			("kala|paikat", "kalapaikoissa", 9),
			("pakohuone|peli", "pakohuonepelin", 5),
			("ahdas|mielinen", "ahdasmielisiä", 38),
			("|ahdasmielisyys", "ahdasmielisyyttä", 40),
			("|kaksivuotias", "kaksivuotiaita", 41),
			("kala|kirje", "kalakirjettä", 48),
		] {
			let id = entries.iter().position(|e| e.lemma == word.replace('|', "")).unwrap();
			assert_eq!((a.rows[id].cut, a.rows[id].specs[0].tn), (word.find('|').unwrap(), tn), "{word}");
			assert!(a.parts.iter().any(|p| p.has(form)), "{form}");
		}
	}
}
