//! Shows from which dictionary the words of texts are read.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::path::Path;

use engine::dict::KOTUS;
use engine::text::tokens;
use serde::Deserialize;

use crate::files::{Dict, Res, lines, read};

#[derive(Deserialize)]
struct Text {
	text: String,
}

type Counted = (u64, String, String);

fn top(mut v: Vec<Counted>, n: usize) -> Vec<Counted> {
	v.sort_unstable_by_key(|x| Reverse(x.clone()));
	v.truncate(n);
	v
}

pub fn print(dir: &Path, files: &[String]) -> Res<()> {
	let ix = Dict::open(dir)?.index();
	let mut counts: HashMap<String, u64> = HashMap::new();
	for file in files {
		for l in lines(read(file)?) {
			let l: Text = serde_json::from_slice(l)?;
			tokens(&l.text).for_each(|t| *counts.entry(t.into_owned()).or_default() += 1);
		}
	}
	let lemmas = |ids: &[u32]| ids.iter().filter_map(|&id| ix.rec(id)).map(|r| r.lemma).collect::<Vec<_>>().join(",");
	let (mut old, mut only, mut both) = (Vec::new(), Vec::new(), Vec::new());
	let (mut read, mut kinds) = ([0; 4], [(0, 0); 3]);
	for (t, n) in counts {
		let (kotus, extra): (Vec<u32>, Vec<u32>) = ix.lookup_all(&t).into_iter().partition(|&id| ix.rec(id).unwrap().source == KOTUS);
		let kind = match (kotus.is_empty(), extra.is_empty()) {
			(true, true) => None,
			(false, true) => Some(0),
			(true, false) => Some(1),
			(false, false) => Some(2),
		};
		if let Some(k) = kind {
			kinds[k].0 += 1;
			kinds[k].1 += n;
		}
		let source = ix.lookup(&t).first().map_or(3, |&id| ix.rec(id).unwrap().source.min(2) as usize);
		read[source] += n;
		if source == 2 {
			old.push((n, t.clone(), String::new()));
		}
		match kind {
			Some(1) => only.push((n, t, lemmas(&extra))),
			Some(2) => both.push((n, t, lemmas(&kotus) + " | " + &lemmas(&extra))),
			_ => {}
		}
	}
	let share = |n: u64, of: u64| 100.0 * n as f64 / of as f64;
	let [kotus, wikt, vks, none] = read.map(|n| share(n, read.iter().sum()));
	println!("read by text analysis as Kotus {kotus:.2}%, Wiktionary {wikt:.2}%, VKS/SMS {vks:.2}%, unknown {none:.2}% of tokens");
	let old: Vec<_> = top(old, 40).into_iter().map(|x| format!("{} {}", x.1, x.0)).collect();
	println!("most frequent read as VKS/SMS words: {}", old.join(", "));
	let total = kinds.iter().map(|k| k.1).sum();
	for (name, (types, n)) in ["Kotus only", "extra only", "both"].iter().zip(kinds) {
		println!("{name}: {types} types, {n} tokens ({:.2}% of known tokens)", share(n, total));
	}
	for (title, v) in [("both (Kotus | extra)", both), ("extra only", only)] {
		println!("\nmost frequent, {title}:");
		top(v, 60).iter().for_each(|(n, t, l)| println!("{n:8} {t}: {l}"));
	}
	Ok(())
}
