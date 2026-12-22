//! The Swedish of each word, from the Suomi–ruotsi-suursanakirja: sv.jsonl.

use std::collections::HashMap;
use std::path::Path;

use engine::text::norm;
use serde::Deserialize;

use crate::etym::Span;
use crate::files::{Res, lines, read};

#[derive(Deserialize)]
pub struct Article {
	pub id: String,
	pub words: Vec<String>,
	pub senses: Vec<Sense>,
	/// see has the words that say more.
	pub see: Vec<String>,
}

#[derive(Deserialize)]
pub struct Sense {
	pub text: Vec<Span>,
	pub examples: Vec<Pair>,
}

#[derive(Deserialize)]
pub struct Pair {
	pub fi: Vec<Span>,
	pub sv: Vec<Span>,
}

pub struct Swedish {
	all: Vec<Article>,
	by_word: HashMap<String, Vec<usize>>,
}

impl Swedish {
	pub fn open(dir: &Path) -> Res<Swedish> {
		let all = lines(read(dir.join("sv.jsonl"))?).map(serde_json::from_slice).collect::<Result<Vec<Article>, _>>()?;
		let mut by_word: HashMap<String, Vec<usize>> = HashMap::new();
		for (i, a) in all.iter().enumerate() {
			for w in &a.words {
				let same = by_word.entry(norm(w).into_owned()).or_default();
				if !same.contains(&i) {
					same.push(i);
				}
			}
		}
		Ok(Swedish { all, by_word })
	}

	pub fn of(&self, lemma: &str) -> Vec<&Article> {
		self.by_word.get(&*norm(lemma)).into_iter().flatten().map(|&i| &self.all[i]).collect()
	}
}
