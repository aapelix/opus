//! What Wiktionary and the old dictionaries say of each entry: senses.bin.

use std::path::Path;

use engine::data::Data;
use serde::{Deserialize, Serialize};

use crate::files::{Res, Writer, each, read, write};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Example {
	pub text: String,
	pub source: String,
	pub quote: bool,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Sense {
	pub kind: String,
	pub text: String,
	pub sub: bool,
	pub figurative: bool,
	pub register: Vec<String>,
	pub scope: Option<String>,
	pub domain: Vec<String>,
	pub note: Option<String>,
	pub tpl: Option<String>,
	pub base: Option<String>,
	pub examples: Vec<Example>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Wikt {
	pub word: String,
	pub pos: String,
	#[serde(rename = "type")]
	pub tn: Option<u32>,
	pub senses: Vec<Sense>,
	/// related holds kinds, such as "Synonyymit", with their words.
	pub related: Vec<(String, Vec<String>)>,
	pub idioms: Vec<Idiom>,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub quotes: Vec<Quote>,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub source: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Idiom {
	pub phrase: String,
	pub gloss: String,
	#[serde(skip_serializing_if = "String::is_empty")]
	pub en: String,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub proverb: bool,
	#[serde(skip_serializing_if = "Option::is_none")]
	pub source: Option<String>,
	pub examples: Vec<Quote>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Quote {
	pub text: String,
	pub source: Option<String>,
}

/// Senses are by the number of the entry.
pub type Senses = Vec<Vec<Wikt>>;

pub fn open(dir: &Path) -> Res<Senses> {
	let b = Data(read(dir.join("senses.bin"))?);
	let n = b.u32(0);
	let place = |i: usize| if i < n { b.u32(4 + 4 * i) } else { b.0.len() };
	let one = |_: &mut (), i: usize| match &b.0[place(i)..place(i + 1)] {
		[] => Ok(Vec::new()),
		b => serde_json::from_slice(b),
	};
	Ok(each(n, || (), one).into_iter().collect::<Result<_, _>>()?)
}

pub fn save(all: &Senses, dir: &Path) -> Res<()> {
	let mut w = Writer::default();
	w.u32(all.len());
	let places = w.reserve(all.len());
	for (i, x) in all.iter().enumerate() {
		w.mark(places + 4 * i);
		if !x.is_empty() {
			serde_json::to_writer(&mut w.0, x)?;
		}
	}
	write(dir.join("senses.bin"), &w.0)
}

/// key names a definition in the examples.
pub fn key(text: &str) -> String {
	let h = text.bytes().fold(0x811c_9dc5, |h: u32, b| (h ^ b as u32).wrapping_mul(0x0100_0193));
	format!("{h:08x}")
}

pub fn first(ws: &[Wikt]) -> Option<&Sense> {
	ws.iter().flat_map(|w| &w.senses).find(|s| s.kind == "def" && !s.text.is_empty())
}

/// firsts lays out first.bin, the first definition of each entry.
pub fn firsts(all: &Senses) -> Vec<u8> {
	let mut w = Writer::default();
	let places = w.reserve(all.len() + 1);
	for (i, ws) in all.iter().enumerate() {
		w.mark(places + 4 * i);
		if let Some(d) = first(ws) {
			w.str(&d.text);
			d.register.iter().for_each(|r| w.str(r));
		}
	}
	w.mark(places + 4 * all.len());
	w.0
}
