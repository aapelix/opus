mod browse;
mod etym;
mod examples;
mod files;
mod game;
mod harvest;
mod lexicon;
mod names;
mod numbers;
mod page;
mod random;
mod rhymes;
mod sayings;
mod senses;
mod site;
mod stats;
mod swedish;
mod syllables;
mod tables;
mod timeline;
mod words;

use std::path::Path;
use std::process::exit;

use files::{Dict, Res};

const USAGE: &str = "usage:
  sana export <data> <dist>
  sana build <tsv...> <data>
  sana inflect <data>
  sana build-senses <jsonl...> <data>
  sana add-sayings <sayings.jsonl> <data>
  sana build-etym <etym.jsonl> <data>
  sana harvest <data> <sentences.jsonl...> <examples.jsonl>
  sana harmony <data> <sentences.jsonl...>
  sana readings <data> <sentences.jsonl...>
  sana modernise <data>
  sana lookup <data>";

fn each_line(f: impl Fn(&str)) -> Res<()> {
	for line in std::io::stdin().lines() {
		f(&line?);
	}
	Ok(())
}

fn run(args: &[String]) -> Res<()> {
	let Some((cmd, rest)) = args.split_first() else { return Err(USAGE.into()) };
	match (cmd.as_str(), rest) {
		("export", [data, dist]) => site::export(Path::new(data), Path::new(dist)),
		("build", [files @ .., dir]) if !files.is_empty() => lexicon::build(files, Path::new(dir)),
		("inflect", [dir]) => lexicon::inflect(Path::new(dir)),
		("build-senses", [files @ .., dir]) if !files.is_empty() => sayings::build(files, Path::new(dir)),
		("add-sayings", [file, dir]) => sayings::add(file, Path::new(dir)),
		("build-etym", [file, dir]) => etym::build(Path::new(file), Path::new(dir)),
		("harvest", [dir, files @ .., out]) if !files.is_empty() => harvest::run(Path::new(dir), files, out),
		("harmony", [dir, files @ ..]) if !files.is_empty() => harvest::harmony(Path::new(dir), files),
		("readings", [dir, files @ ..]) if !files.is_empty() => harvest::readings(Path::new(dir), files),
		("modernise", [dir]) => {
			let ix = Dict::open(Path::new(dir))?.index();
			each_line(|l| println!("{l}\n  -> {}", harvest::modernise(&ix, l, false)))
		}
		("lookup", [dir]) => {
			let ix = Dict::open(Path::new(dir))?.index();
			each_line(|l| println!("{l}\t{}", ix.exact(l).iter().map(|h| h.lemma).collect::<Vec<_>>().join(",")))
		}
		_ => Err(USAGE.into()),
	}
}

fn main() {
	let args: Vec<String> = std::env::args().skip(1).collect();
	if let Err(e) = run(&args) {
		eprintln!("{e}");
		exit(1);
	}
}
