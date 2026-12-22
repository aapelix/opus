//! Fills in the page of statistics.

use engine::out::{esc, num, raw, spaced, tag};
use engine::pages::link;

use crate::stats::{Counts, Source, Stats, VOWELS};

fn spaces(n: usize) -> String {
	let mut s = String::new();
	spaced(&mut s, n);
	s
}

/// decimal writes one decimal and a comma, as Finnish does.
fn decimal(n: f64) -> String {
	format!("{n:.1}").replace('.', ",")
}

fn ratio(n: usize, of: usize) -> f64 {
	if of == 0 { 0.0 } else { n as f64 / of as f64 }
}

/// percent writes a share. One too small to show is "< 0,1 %".
fn percent(n: usize, total: usize) -> String {
	let p = 100.0 * ratio(n, total);
	if p > 0.0 && p < 0.05 { "< 0,1 %".into() } else { decimal(p) + " %" }
}

fn vowel(k: &str) -> bool {
	VOWELS.contains(k)
}

/// open and close go around the label of a bar.
type Label = fn(&mut String, &str);

fn plain(s: &mut String, k: &str) {
	tag(s, "<span class=\"k\">", k, "</span> ");
}

fn linked(s: &mut String, k: &str) {
	link(s, k, "\" class=\"k\">");
	s.push(' ');
}

fn letter(s: &mut String, k: &str) {
	if vowel(k) { tag(s, "<b class=\"k\">", k, "</b> ") } else { plain(s, k) }
}

fn bars(class: &str, counts: &[(String, usize)], label: Label, value: impl Fn(usize) -> String) -> String {
	let most = counts.iter().map(|c| c.1).max().unwrap_or(0);
	let mut s = ["<ol class=\"", class, "\">"].concat();
	for (k, n) in counts {
		raw(&mut s, &["<li title=\"", &spaces(*n), "\">"]);
		label(&mut s, k);
		let width = format!("{:.2}", 100.0 * ratio(*n, most));
		raw(&mut s, &["<span class=\"track\"><span class=\"fill\" style=\"--w:", &width, "%\"></span></span> <span class=\"v\">"]);
		tag(&mut s, "", &value(*n), "</span></li>");
	}
	s + "</ol>"
}

/// columns draws one for each length, from the first one used.
fn columns(lengths: &[usize], unit: &str) -> String {
	let (total, most) = (lengths.iter().sum(), *lengths.iter().max().unwrap());
	let from = lengths.iter().position(|&n| n > 0).unwrap_or(0);
	let n = lengths.len() - from;
	let mut s = format!("<figure class=\"columns\"><ol style=\"--n:{n}\">");
	for (i, &count) in lengths[from..].iter().enumerate() {
		let label = format!("{}{}", from + i, if i == n - 1 { "+" } else { "" });
		let mut title = String::new();
		esc(&mut title, &format!("{label} {unit}: {}", percent(count, total)));
		let height = format!("{:.2}", 100.0 * ratio(count, most));
		raw(&mut s, &["<li title=\"", &title, "\" aria-label=\"", &title, "\"><span class=\"fill\" style=\"--h:", &height, "%\"></span> "]);
		if i == 0 || i == n - 1 || (i + 1) % 5 == 0 {
			raw(&mut s, &["<span class=\"k\" aria-hidden=\"true\">", &label, "</span>"]);
		}
		s.push_str("</li>");
	}
	raw(&mut s, &["</ol><figcaption>", unit, "</figcaption></figure>"]);
	s
}

/// slots gives what goes where in tilastot.html.
pub fn slots(x: &Stats) -> Vec<(&'static str, String)> {
	let Source { sentences, words, chars } = x.all;
	let letters: usize = x.letter.iter().map(|c| c.1).sum();
	let vowels = ratio(x.letter.iter().filter(|c| vowel(&c.0)).map(|c| c.1).sum(), letters);
	let share = |of: usize| move |n| percent(n, of);
	let hundred = |n| if n * 2000 < words { "< 0,1".into() } else { decimal(100.0 * ratio(n, words)) };
	let consonant = x.letter.iter().find(|c| !vowel(&c.0)).unwrap();
	let rarest = x.letter.iter().rfind(|c| c.1 > 0).unwrap();
	let tiles = [
		("Yleisin kirjain", x.letter[0].0.clone(), percent(x.letter[0].1, letters) + " kirjaimista"),
		("Yleisin konsonantti", consonant.0.clone(), percent(consonant.1, letters) + " kirjaimista"),
		("Harvinaisin kirjain", rarest.0.clone(), spaces(rarest.1) + " kertaa"),
		("Vokaaleja", decimal(100.0 * vowels) + " %", "kaikista kirjaimista".into()),
		("Sanan pituus", decimal(ratio(chars, words)), "kirjainta keskimäärin".into()),
		("Lauseen pituus", decimal(ratio(words, sentences)), "sanaa keskimäärin".into()),
		("Yleisin sana", x.word[0].0.clone(), percent(x.word[0].1, words) + " sanoista"),
		("Sanakirjan sana", decimal(ratio(x.lemma_chars, x.lemmas)), "kirjainta keskimäärin".into()),
	];
	let mut tiled = String::new();
	for (label, value, note) in &tiles {
		raw(&mut tiled, &["<div><dt>", label, "</dt><dd class=\"big\">", value]);
		tag(&mut tiled, "</dd><dd>", note, "</dd></div>");
	}
	let mut sources = String::new();
	for (name, s) in &x.sources {
		raw(&mut sources, &["<tr><th scope=\"row\">", name, "</th>"]);
		for cell in [spaces(s.sentences), decimal(ratio(s.words, s.sentences)), decimal(ratio(s.chars, s.words))] {
			raw(&mut sources, &["<td>", &cell, "</td>"]);
		}
		sources.push_str("</tr>");
	}
	let mut records = String::new();
	for r in &x.records {
		raw(&mut records, &["<div><dt>", r.name, "</dt><dd>"]);
		link(&mut records, &r.word, "\">");
		records.push_str(" <span class=\"chip\">");
		num(&mut records, r.n);
		raw(&mut records, &[" ", r.unit, "</span></dd></div>"]);
	}
	let harmony: Counts = ["Vain takavokaaleja (a, o, u)", "Vain etuvokaaleja (ä, ö, y)", "Vain e ja i", "Sekä taka- että etuvokaaleja"]
		.iter()
		.zip(x.harmony)
		.map(|(k, n)| (k.to_string(), n))
		.collect();
	// The page's script compares a text with these.
	let finnish = format!(
		"{:.3} {:.3} {vowels:.4} {:.3} {} {} {}",
		ratio(chars, words),
		ratio(words, sentences),
		ratio(x.lemma_chars, x.lemmas),
		x.letter[0].0,
		x.word[0].0,
		x.start[0].0
	);
	vec![
		("sentences", spaces(sentences)),
		("tokens", spaces(words)),
		("lemmas", spaces(x.lemmas)),
		("tiles", tiled),
		("letters", bars("bars letters", &x.letter, letter, share(letters))),
		("words", bars("bars", &x.word, linked, share(words))),
		("firsts", bars("bars", &x.first, linked, share(sentences))),
		("ends", bars("bars", &x.end, plain, share(words))),
		("starts", bars("bars", &x.start[..20.min(x.start.len())], plain, share(x.lemmas))),
		("wordLengths", columns(&x.word_len, "kirjainta")),
		("lemmaLengths", columns(&x.lemma_len, "kirjainta")),
		("sentenceLengths", columns(&x.sentence_len, "sanaa")),
		("doubles", bars("bars", &x.double, plain, hundred)),
		("pairs", bars("bars", &x.pair, plain, hundred)),
		("harmony", bars("bars wide", &harmony, plain, share(x.lemmas))),
		("sources", sources),
		("records", records),
		("finnish", finnish),
	]
}
