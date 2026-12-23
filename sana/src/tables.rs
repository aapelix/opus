//! The inflection tables of a word's page.

use engine::dict::Rec;
use engine::morph::*;
use engine::text::{strip, unique};

type Cell = Vec<String>;

pub struct Table {
	pub title: &'static str,
	pub cols: &'static [&'static str],
	pub rows: Vec<(&'static str, Vec<String>)>,
}

pub struct Panel {
	pub label: &'static str,
	pub tables: Vec<Table>,
}

const CASES: [&str; 12] = [
	"nominatiivi",
	"genetiivi",
	"partitiivi",
	"essiivi",
	"translatiivi",
	"inessiivi",
	"elatiivi",
	"illatiivi",
	"adessiivi",
	"ablatiivi",
	"allatiivi",
	"abessiivi",
];
const PERSONS: [&str; 7] = ["minä", "sinä", "hän", "me", "te", "he", "passiivi"];
const COMMANDED: [&str; 6] = ["sinä", "hän", "me", "te", "he", "passiivi"];
const TENSES: [&str; 4] = ["preesens", "imperfekti", "perfekti", "pluskvamperfekti"];
const OWNERS: [&str; 5] = ["ni", "si", "nsa", "mme", "nne"];
const NOT: [&str; 7] = ["en", "et", "ei", "emme", "ette", "eivät", "ei"];

/// OLLA is "olla" in each mood and person.
const OLLA: [[&str; 6]; 4] = [
	["olen", "olet", "on", "olemme", "olette", "ovat"],
	["olin", "olit", "oli", "olimme", "olitte", "olivat"],
	["olisin", "olisit", "olisi", "olisimme", "olisitte", "olisivat"],
	["lienen", "lienet", "lienee", "lienemme", "lienette", "lienevät"],
];
/// MOODS are the first forms of each.
const MOODS: [F; 4] = [PRES_1SG, PAST_1SG, COND_1SG, POT_1SG];
const PRESENT: usize = 0;
const PAST: usize = 1;
const CONDITIONAL: usize = 2;
const POTENTIAL: usize = 3;
const PASSIVE: usize = 6;

/// table leaves out empty rows, and is none if all are empty.
fn table(title: &'static str, cols: &'static [&'static str], rows: impl IntoIterator<Item = (&'static str, Vec<Cell>)>) -> Option<Table> {
	let rows = rows.into_iter().filter(|r| r.1.iter().any(|c| !c.is_empty()));
	let rows: Vec<_> = rows.map(|(label, cells)| (label, cells.iter().map(|c| c.join(", ")).collect())).collect();
	(!rows.is_empty()).then_some(Table { title, cols, rows })
}

fn all(forms: &Forms, f: F) -> Cell {
	unique(forms.of(tag(f)).map(str::to_string).collect())
}

/// ends drops n letters from each text of a form and adds an ending.
fn ends(forms: &Forms, f: F, n: usize, end: &str) -> Cell {
	forms.of(tag(f)).map(|s| [strip(s, n), end].concat()).collect()
}

fn after(first: &str, v: Cell) -> Cell {
	unique(v.into_iter().map(|s| [first, " ", &s].concat()).collect())
}

fn possessive(forms: &Forms, f: F, owner: &str) -> Cell {
	unique(forms.of(tag(f)).filter_map(|s| with_possessive(forms, tag(f), s, owner)).collect())
}

/// comitative is always plural and has a possessive suffix. "Toisensa" and
/// "kumpikin" have none. Both parts of a word may take it: "isoineveljineen".
fn comitative(forms: &Forms, owner: &str, both: bool) -> Cell {
	let end = ["ne", if owner == "nsa" { "en" } else { owner }].concat();
	let stems = forms.of(tag(ESS_PL)).filter_map(|s| s.strip_suffix("na").or(s.strip_suffix("nä")));
	let part = |s: &str| if both { s.replace("ina", "ine").replace("inä", "ine") } else { s.to_string() };
	unique(stems.map(|s| part(s) + &end).collect())
}

fn participles(forms: &Forms, person: usize) -> Cell {
	match person {
		PASSIVE => ends(forms, PCP_PAST_PASS, 0, ""),
		3.. => ends(forms, PCP_PAST_ACT, 2, "eet"),
		_ => ends(forms, PCP_PAST_ACT, 0, ""),
	}
}

fn perfect(forms: &Forms, mood: usize, person: usize) -> Cell {
	after(OLLA[mood][if person == PASSIVE { 2 } else { person }], participles(forms, person))
}

fn negative(forms: &Forms, mood: usize, person: usize) -> Cell {
	let (f, n) = match (mood, person) {
		(PAST, _) => return after(NOT[person], participles(forms, person)),
		(_, PASSIVE) => (MOODS[mood].plus(PASSIVE), 2),
		(PRESENT, _) => (IMP_2SG, 0),
		(CONDITIONAL, _) => (COND_3SG, 0),
		_ => (POT_1SG, 1),
	};
	after(NOT[person], ends(forms, f, n, ""))
}

fn negative_perfect(forms: &Forms, mood: usize, person: usize) -> Cell {
	let be = match (mood, person) {
		(PRESENT, _) => "ole",
		(PAST, 3..PASSIVE) => "olleet",
		(PAST, _) => "ollut",
		(CONDITIONAL, _) => "olisi",
		_ => "liene",
	};
	after(&[NOT[person], " ", be].concat(), participles(forms, person))
}

fn noun_table(forms: &Forms, both: bool) -> Option<Table> {
	let mut rows: Vec<_> = CASES.iter().enumerate().map(|(i, c)| (*c, vec![all(forms, NOM_SG.plus(i)), all(forms, NOM_PL.plus(i))])).collect();
	rows.push(("instruktiivi", vec![Cell::new(), all(forms, INS_PL)]));
	if forms.first(tag(ESS_PL)).is_some() && forms.first(tag(ACC_SG)).is_none() {
		rows.push(("komitatiivi", vec![Cell::new(), comitative(forms, "nsa", both)]));
	}
	rows.push(("akkusatiivi", vec![all(forms, ACC_SG), all(forms, ACC_PL)]));
	table("", &["yksikkö", "monikko"], rows)
}

fn comparison_table(lemma: &str, c: Comparison) -> Option<Table> {
	let rows = [("adjektiivi", vec![vec![lemma.to_string()], c.better, c.best]), ("adverbi", vec![c.adverb, c.more, c.most])];
	table("Vertailu", &["positiivi", "komparatiivi", "superlatiivi"], rows)
}

fn possessive_tables(forms: &Forms, both: bool) -> Vec<Table> {
	const COLS: [&str; 5] = ["minun", "sinun", "hänen, heidän", "meidän", "teidän"];
	let of = |first: F| CASES.iter().enumerate().map(move |(i, c)| (*c, OWNERS.iter().map(|o| possessive(forms, first.plus(i), o)).collect()));
	let last = ("komitatiivi", OWNERS.iter().map(|o| comitative(forms, o, both)).collect());
	[table("Yksikkö", &COLS, of(NOM_SG)), table("Monikko", &COLS, of(NOM_PL).chain([last]))].into_iter().flatten().collect()
}

fn by_person(title: &'static str, cols: &'static [&'static str], f: impl Fn(usize) -> Vec<Cell>) -> Option<Table> {
	table(title, cols, PERSONS.iter().enumerate().map(|(p, name)| (*name, f(p))))
}

fn one(title: &'static str, rows: impl IntoIterator<Item = (&'static str, Cell)>) -> Option<Table> {
	table(title, &[""], rows.into_iter().map(|(label, c)| (label, vec![c])))
}

/// moods makes the tables of what now and before give for a mood and person,
/// and of the commands.
fn moods(now: impl Fn(usize, usize) -> Cell, before: impl Fn(usize, usize) -> Cell, command: impl Fn(usize) -> Cell) -> [Option<Table>; 4] {
	const COLS: [&str; 2] = ["preesens", "perfekti"];
	let mood = |title, m| by_person(title, &COLS, |p| vec![now(m, p), before(m, p)]);
	[
		by_person("Indikatiivi", &TENSES, |p| vec![now(PRESENT, p), now(PAST, p), before(PRESENT, p), before(PAST, p)]),
		mood("Konditionaali", CONDITIONAL),
		mood("Potentiaali", POTENTIAL),
		one("Imperatiivi", COMMANDED.iter().enumerate().map(|(p, name)| (*name, command(p)))),
	]
}

fn negative_tables(forms: &Forms) -> Vec<Table> {
	let command = |p| {
		let (f, n) = match p {
			0 => (IMP_2SG, 0),
			5 => (IMP_PASS, 2),
			_ => (IMP_3SG, 2),
		};
		after(["älä", "älköön", "älkäämme", "älkää", "älkööt", "älköön"][p], ends(forms, f, n, ""))
	};
	moods(|m, p| negative(forms, m, p), |m, p| negative_perfect(forms, m, p), command).into_iter().flatten().collect()
}

fn verb_tables(forms: &Forms) -> Vec<Table> {
	let get = |f| all(forms, f);
	let fifth = forms.of(tag(INF3_INE)).map(|s| [strip(s, 3), if s.ends_with('a') { "isillaan" } else { "isillään" }].concat());
	let infinitives = one(
		"Infinitiivit",
		[
			("1. infinitiivi", get(INF1)),
			("1. pitkä muoto (hän)", unique(ends(forms, INF1, 0, "kseen"))),
			("2. inessiivi", get(INF2_INE)),
			("2. instruktiivi", get(INF2_INS)),
			("2. passiivi", get(INF2_PASS)),
			("3. inessiivi", get(INF3_INE)),
			("3. elatiivi", get(INF3_ELA)),
			("3. illatiivi", get(INF3_ILL)),
			("3. adessiivi", get(INF3_ADE)),
			("3. abessiivi", get(INF3_ABE)),
			("3. instruktiivi", get(INF3_INS)),
			("4. infinitiivi", get(INF4)),
			("5. infinitiivi (hän)", fifth.collect()),
		],
	);
	let participles = one(
		"Partisiipit",
		[
			("nykyisyys, aktiivi", get(PCP_PRES_ACT)),
			("nykyisyys, passiivi", get(PCP_PRES_PASS)),
			("menneisyys, aktiivi", get(PCP_PAST_ACT)),
			("menneisyys, passiivi", get(PCP_PAST_PASS)),
			("agenttipartisiippi", get(PCP_AGENT)),
			("kielteinen partisiippi", get(PCP_NEG)),
		],
	);
	let now = |m: usize, p| get(MOODS[m].plus(p));
	moods(now, |m, p| perfect(forms, m, p), |p| get(IMP_2SG.plus(p))).into_iter().chain([infinitives, participles]).flatten().collect()
}

pub fn panels(tables: &Tables, r: &Rec) -> Vec<Panel> {
	if r.has(NEG) {
		let rows = PERSONS.into_iter().zip(negations(r.lemma)).map(|(person, form)| (person, vec![form]));
		return one("Persoonamuodot", rows).into_iter().map(|t| Panel { label: t.title, tables: vec![t] }).collect();
	}
	let forms = &tables.entry(r.lemma, r.cut, &r.specs, r.front);
	if forms.len() <= 1 {
		return Vec::new();
	}
	let mut out = Vec::new();
	if r.is_verb() {
		out.extend(verb_tables(forms).into_iter().map(|t| Panel { label: t.title, tables: vec![t] }));
		out.push(Panel { label: "Kielteiset", tables: negative_tables(forms) });
	} else {
		let both = r.front.tn != 0 || is_agreeing(r.lemma);
		out.push(Panel { label: "Sijamuodot", tables: noun_table(forms, both).into_iter().collect() });
		if r.has(ADJ)
			&& let Some(c) = compare(forms, r.lemma, r.cut, &r.specs)
		{
			out.push(Panel { label: "Vertailu", tables: comparison_table(r.lemma, c).into_iter().collect() });
		}
		if r.pos == 0 || r.has(SUBST) {
			out.push(Panel { label: "Omistusmuodot", tables: possessive_tables(forms, both) });
		}
	}
	out.retain(|p| !p.tables.is_empty());
	out
}
