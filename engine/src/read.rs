//! Reads a text word by word: what each is a form of.

use crate::App;
use crate::dict::Map;
use crate::morph::*;
use crate::out::{field, json, list, num, raw};
use crate::text::{norm, short, utf16, words};

struct Reading {
	lemma: &'static str,
	pos: String,
	forms: Vec<String>,
}

const LONGEST: usize = 160;

const POS: [&str; 12] = [
	"substantiivi",
	"adjektiivi",
	"verbi",
	"adverbi",
	"interjektio",
	"pronomini",
	"numeraali",
	"konjunktio",
	"prepositio",
	"postpositio",
	"lyhenne",
	"kieltoverbi",
];

pub fn pos_names(pos: u16) -> String {
	let names: Vec<_> = POS.iter().enumerate().filter(|(i, _)| pos >> i & 1 == 1).map(|x| *x.1).collect();
	names.join(", ")
}

/// case_name names a form such as "ine.sg".
fn case_name(f: F) -> Option<String> {
	let (case, number) = f.name().split_once('.')?;
	let name = match case {
		"nom" => "nominatiivi",
		"gen" => "genetiivi",
		"par" => "partitiivi",
		"acc" => "akkusatiivi",
		"ess" => "essiivi",
		"tra" => "translatiivi",
		"ine" => "inessiivi",
		"ela" => "elatiivi",
		"ill" => "illatiivi",
		"ade" => "adessiivi",
		"abl" => "ablatiivi",
		"all" => "allatiivi",
		"abe" => "abessiivi",
		"ins" => return Some("instruktiivi".into()),
		_ => return None,
	};
	Some([name, if number == "sg" { ", yksikkö" } else { ", monikko" }].concat())
}

/// verb_name names a form of a verb, such as "past.3sg" or "inf3.ill".
fn verb_name(f: F) -> Option<String> {
	let (head, rest) = f.name().split_once('.').unwrap_or((f.name(), ""));
	let mood = match head {
		"pres" => "preesens, ",
		"past" => "imperfekti, ",
		"cond" => "konditionaali, ",
		"pot" => "potentiaali, ",
		"imp" => "imperatiivi, ",
		"pcp" => {
			let name = match rest {
				"pres.act" => "partisiippi, nykyisyys, aktiivi",
				"pres.pass" => "partisiippi, nykyisyys, passiivi",
				"past.act" => "partisiippi, menneisyys, aktiivi",
				"past.pass" => "partisiippi, menneisyys, passiivi",
				"agent" => "agenttipartisiippi",
				_ => "kielteinen partisiippi",
			};
			return Some(name.into());
		}
		_ => {
			let n = head.strip_prefix("inf")?;
			let of = match rest {
				"" => "",
				"pass" => ", passiivi",
				"ine" => "n inessiivi",
				"ela" => "n elatiivi",
				"ill" => "n illatiivi",
				"ade" => "n adessiivi",
				"abe" => "n abessiivi",
				_ => "n instruktiivi",
			};
			return Some([n, ". infinitiivi", of].concat());
		}
	};
	let who = match rest {
		"1sg" => "minä",
		"2sg" => "sinä",
		"3sg" => "hän",
		"1pl" => "me",
		"2pl" => "te",
		"3pl" => "he",
		_ => "passiivi",
	};
	Some([mood, who].concat())
}

/// form_name says in Finnish which form of lemma a word is: for example
/// "inessiivi, yksikkö" with "omistusliite -ni (minun)".
fn form_name(t: Tag, e: Endings, word: &str, lemma: &str) -> String {
	if e == Endings::default() && (t == tag(NOM_SG) || t == tag(INF1)) && word == norm(lemma) {
		return "perusmuoto".into();
	}
	let mut name = case_name(t.form).or_else(|| verb_name(t.form)).unwrap_or_else(|| t.form.name().into());
	if t.case != NONE
		&& t.case != NOM_SG
		&& let Some(c) = case_name(t.case)
	{
		raw(&mut name, &[", ", &c]);
	}
	if !e.possessive.is_empty() {
		let (own, who) = match e.possessive {
			"ni" => ("ni", "minun"),
			"si" => ("si", "sinun"),
			"mme" => ("mme", "meidän"),
			"nne" => ("nne", "teidän"),
			_ if word.contains(['ä', 'ö', 'y']) && !word.contains(['a', 'o', 'u']) => ("nsä", "hänen, heidän"),
			_ => ("nsa", "hänen, heidän"),
		};
		raw(&mut name, &[", omistusliite -", own, " (", who, ")"]);
	}
	if !e.clitic.is_empty() {
		let front = harmony(false, e.clitic);
		raw(&mut name, &[", liitepartikkeli -", if word.ends_with(&*front) { &front } else { e.clitic }]);
	}
	name
}

impl App {
	fn read_word(&self, key: &str) -> Vec<Reading> {
		let mut out: Vec<Reading> = Vec::new();
		let mut add = |id: u32, forms: Vec<(Tag, Endings)>| {
			let Some(r) = self.ix.rec(id) else { return };
			let pos = pos_names(r.pos);
			let i = out.iter().position(|x| x.lemma == r.lemma && x.pos == pos).unwrap_or_else(|| {
				out.push(Reading { lemma: r.lemma, pos, forms: Vec::new() });
				out.len() - 1
			});
			for (t, e) in forms {
				let name = form_name(t, e, key, r.lemma);
				if !out[i].forms.contains(&name) {
					out[i].forms.push(name);
				}
			}
		};
		let found = self.ix.analyse(key);
		for a in found.iter() {
			add(a.id, a.tags.iter().map(|&t| (t, a.endings)).collect());
		}
		if found.is_empty() {
			for id in self.ix.lookup(key) {
				let all = self.ix.all_forms(id);
				add(id, all.iter().filter(|x| norm(x.1) == key).map(|x| (x.0, Endings::default())).collect());
			}
		}
		out
	}

	/// read writes what is known of each word of a text for
	/// sana/web/js/read.js.
	pub fn read(&self, text: &str) -> String {
		let mut out = String::from("{\"words\":");
		let mut keys: Map<Box<str>, usize> = Map::default();
		let mut order = Vec::new();
		let (mut at, mut units) = (0, 0);
		list(&mut out, words(text), |out, (from, to)| {
			let key = norm(&text[from..to]);
			let i = keys.get(&*key).copied().unwrap_or_else(|| {
				let i = order.len();
				keys.insert(key.as_ref().into(), i);
				order.push(key.into_owned());
				i
			});
			let start = units + utf16(&text[at..from]);
			units = start + utf16(&text[from..to]);
			at = to;
			list(out, [start, units, i], num);
		});
		out.push_str(",\"found\":");
		list(&mut out, &order, |out, key| {
			raw(out, &["{"]);
			field(out, "\"word\"", key);
			out.push_str(",\"readings\":");
			let readings = self.read_word(key);
			list(out, &readings, |out, r| {
				out.push('{');
				field(out, "\"lemma\"", r.lemma);
				if !r.pos.is_empty() {
					field(out, ",\"pos\"", &r.pos);
				}
				if !r.forms.is_empty() {
					out.push_str(",\"forms\":");
					list(out, &r.forms, |out, f| json(out, f));
				}
				if let Some(d) = self.defs.of(&self.ix, r.lemma).filter(|d| !d.text.is_empty()) {
					field(out, ",\"def\"", &short(d.text, LONGEST));
				}
				out.push('}');
			});
			let parts = if readings.is_empty() { self.ix.parts_of_unknown(key) } else { Vec::new() };
			if !parts.is_empty() {
				out.push_str(",\"parts\":");
				list(out, &parts, |out, p| {
					out.push('{');
					field(out, "\"surface\"", &p.surface);
					field(out, ",\"lemma\"", p.lemma);
					match self.defs.of(&self.ix, p.lemma) {
						Some(d) => field(out, ",\"def\"", d.text),
						None => out.push_str(",\"def\":null"),
					}
					out.push('}');
				});
			}
			out.push('}');
		});
		out + "}"
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn names_forms() {
		let own = |possessive, clitic| Endings { possessive, clitic };
		let of = |f, c| Tag { form: f, case: c };
		for (t, e, word, lemma, want) in [
			(tag(NOM_SG), own("", ""), "talo", "talo", "perusmuoto"),
			(tag(NOM_SG), own("ni", ""), "taloni", "talo", "nominatiivi, yksikkö, omistusliite -ni (minun)"),
			(tag(INS_PL), own("", ""), "jalan", "jalka", "instruktiivi"),
			(tag(COND_1SG), own("", "ko"), "menisinkö", "mennä", "konditionaali, minä, liitepartikkeli -kö"),
			(tag(INF3_ILL), own("", ""), "syömään", "syödä", "3. infinitiivin illatiivi"),
			(of(PCP_PAST_PASS, NOM_SG), own("", ""), "luettu", "lukea", "partisiippi, menneisyys, passiivi"),
			(of(INF4, PAR_SG), own("", ""), "syömistä", "syödä", "4. infinitiivi, partitiivi, yksikkö"),
			(
				tag(ADE_SG),
				own("nsa", "kaan"),
				"äidilläänkään",
				"äiti",
				"adessiivi, yksikkö, omistusliite -nsä (hänen, heidän), liitepartikkeli -kään",
			),
		] {
			assert_eq!(form_name(t, e, word, lemma), want);
		}
	}
}
