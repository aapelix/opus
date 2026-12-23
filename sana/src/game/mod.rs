//! Makes Pähkinä: a small game for each day. sana/web/js/game.js plays them.

pub mod pools;
mod potential;

use std::collections::{BTreeSet, HashSet};

use engine::dict::Index;
use engine::morph::*;
use engine::text::{lower_first, match_case, norm, runes, take, tokens, unique};
use serde::Serialize;

use crate::browse::{BOOK, LAW, PARLIAMENT, PROVERB, WIKIPEDIA, plain};
use crate::examples::Examples;
use crate::files::{Dict, each};
use crate::senses::Senses;
use crate::stats::Modern;
use pools::{Day, PARTS, Pools, Quote, Word, deal, draw, grim, letter_set, mix};

/// CYCLES is how many times each mode comes before the days start over.
const CYCLES: u64 = 66;
const OPEN: u16 = SUBST | ADJ | VERB | ADV;

/// Game is what the page needs for one day.
#[derive(Default, Serialize)]
pub struct Game {
	/// way is how it is played: "rounds", "guess" or "hive".
	way: &'static str,
	title: &'static str,
	help: &'static str,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	rounds: Vec<Round>,
	/// word is what to guess, or the letters of a hive, the middle one first.
	#[serde(skip_serializing_if = "String::is_empty")]
	word: String,
	/// words are those of a hive that most know, and rare the others.
	#[serde(skip_serializing_if = "Vec::is_empty")]
	words: Vec<String>,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	rare: Vec<String>,
}

/// Round asks for one thing: to pick one of the options, to put the tiles in
/// order, or else to write.
#[derive(Default, Serialize)]
struct Round {
	ask: String,
	#[serde(skip_serializing_if = "String::is_empty")]
	note: String,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	options: Vec<String>,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	tiles: Vec<String>,
	/// answers are all right, and the first is the one to show.
	answers: Vec<String>,
	/// source and url tell where a text is from, once the round is over.
	#[serde(skip_serializing_if = "String::is_empty")]
	source: String,
	#[serde(skip_serializing_if = "String::is_empty")]
	url: String,
	/// lemma is a word to look up once the round is over.
	#[serde(skip_serializing_if = "String::is_empty")]
	lemma: String,
}

struct Mode {
	title: &'static str,
	help: &'static str,
	make: fn(&Pools, &Index, Day) -> Game,
}

const MODES: [Mode; 11] = [
	Mode {
		title: "Arvaa sana",
		help: "Sana on perusmuodossa. Vihreä kirjain on oikealla paikalla. Keltainen kirjain on sanassa, mutta eri kohdassa.",
		make: guess,
	},
	Mode {
		title: "Seitsemän kirjainta",
		help: "Keksi vähintään neljän kirjaimen sanoja perusmuodossa. Keskimmäinen kirjain on joka sanassa, ja samaa kirjainta saa käyttää monta kertaa. Ainakin yhdessä sanassa on jokainen kirjain. Lopeta, kun siltä tuntuu.",
		make: hive,
	},
	Mode { title: "Mistä lainaus on?", help: "Päättele, mistä teksti on peräisin. Joka kohdassa on yksi yritys.", make: sources },
	Mode {
		title: "Muuta potentiaaliin",
		help: "Kirjoita koko lause niin, että verbi on potentiaalissa ja epävarmuutta ilmaiseva sana jää pois. Hän ehkä tulee → Hän tullee. Hän saattoi tulla → Hän lienee tullut. Yrityksiä on kolme.",
		make: potentials,
	},
	Mode { title: "Mikä sana?", help: "Valitse selitystä vastaava sana. Joka kohdassa on yksi yritys.", make: named },
	Mode { title: "Mitä se tarkoittaa?", help: "Valitse sanan selitys. Joka kohdassa on yksi yritys.", make: meanings },
	Mode { title: "Kokoa sana", help: "Järjestä kirjaimet sanaksi. Sana on perusmuodossa. Yrityksiä on kolme.", make: scrambled },
	Mode { title: "Kokoa sanonta", help: "Järjestä sanat sanonnaksi. Yrityksiä on kolme.", make: sayings },
	Mode { title: "Yhteinen osa", help: "Keksi sana, joka sopii jokaisen yhdyssanan puuttuvaksi osaksi. Yrityksiä on kolme.", make: shared },
	Mode { title: "Taivuta sana", help: "Kirjoita sana pyydetyssä muodossa. Yrityksiä on kolme.", make: inflected },
	Mode { title: "Täytä aukko", help: "Valitse lauseesta puuttuva sana. Joka kohdassa on yksi yritys.", make: gaps },
];

fn shuffled(mut v: Vec<String>, seed: u64) -> Vec<String> {
	let mut n = seed;
	v.sort();
	v.sort_by_cached_key(|_| {
		n = mix(n + 1);
		n
	});
	v
}

/// tiles puts the parts of an answer in another order.
fn tiles(parts: Vec<String>, seed: u64) -> Vec<String> {
	(0..).map(|i| shuffled(parts.clone(), seed + i)).find(|v| *v != parts).unwrap()
}

/// rounds takes the first n rounds that work out.
fn rounds(all: impl Iterator<Item = Round>, n: usize) -> Game {
	Game { way: "rounds", rounds: all.take(n).collect(), ..Game::default() }
}

/// choice asks to pick the right one of four.
fn choice(ask: String, right: String, others: Vec<String>, seed: u64) -> Round {
	let options = shuffled([vec![right.clone()], others].concat(), seed);
	Round { ask, options, answers: vec![right], ..Round::default() }
}

fn guess(p: &Pools, _: &Index, day: Day) -> Game {
	let n = 4 + (mix(day.seed) % 5) as usize;
	let fit = p.common(|w| runes(w.lemma) == n && w.pos & OPEN != 0);
	let word = deal(fit, day, |w| w.lemma)[0].lemma.to_string();
	Game { way: "guess", word, ..Game::default() }
}

fn hive(p: &Pools, _: &Index, day: Day) -> Game {
	let fit = p.common(|w| letter_set(w.lemma).count_ones() == 7);
	for w in deal(fit, day, |w| letter_set(w.lemma).to_string()) {
		let set = letter_set(w.lemma);
		let mut letters: Vec<String> = w.lemma.chars().map(String::from).collect();
		letters.sort();
		letters.dedup();
		for middle in shuffled(letters.clone(), day.seed) {
			let bit = letter_set(&middle);
			let fits = p.all.iter().filter(|x| x.letters & !set == 0 && x.letters & bit != 0 && runes(&x.word) >= 4);
			let (known, rare): (Vec<_>, Vec<_>) = fits.partition(|x| x.known);
			if (12..=40).contains(&known.len()) {
				letters.retain(|l| *l != middle);
				let word = middle + &shuffled(letters, day.seed).concat();
				let [words, rare] = [known, rare].map(|v| v.iter().map(|x| x.word.clone()).collect());
				return Game { way: "hive", word, words, rare, ..Game::default() };
			}
		}
	}
	unreachable!("no letters make enough words")
}

/// without leaves out what stands between two marks.
fn without(s: &str, from: &str, to: &str) -> String {
	match s.split_once(from).and_then(|(a, rest)| Some((a, rest.split_once(to)?.1))) {
		Some((a, b)) => [a, b].concat(),
		None => s.to_string(),
	}
}

/// book gives a name such as "Aleksis Kivi: Seitsemän veljestä (1870)" without
/// who speaks, an author's full name and the number of volumes.
fn book(source: &str) -> String {
	let source = source.find("), ").map_or(source, |i| &source[..i + 1]);
	match source.split_once(": ") {
		Some((author, title)) => [&*without(author, " (", ")"), ": ", &without(title, " (of", ")")].concat(),
		None => source.to_string(),
	}
}

fn source_name(q: &Quote) -> String {
	match q.kind {
		PARLIAMENT => "Eduskunnan täysistunto".into(),
		LAW => "Suomen laki".into(),
		WIKIPEDIA => "Wikipedia".into(),
		PROVERB => "Vanha sananlasku".into(),
		_ => book(&q.ex.source),
	}
}

fn sources(p: &Pools, _: &Index, day: Day) -> Game {
	const KINDS: [usize; 5] = [BOOK, PARLIAMENT, LAW, WIKIPEDIA, PROVERB];
	let of = |kind, seed| draw(p.quotes.iter().filter(move |q| q.kind == kind), seed, |q| &q.text)[0];
	let round = |i| {
		let seed = mix(day.seed + i);
		let mut kinds = KINDS;
		kinds.sort_by_key(|&k| mix(seed + k as u64));
		let q = of(kinds[0], seed);
		let others = kinds[1..4].iter().map(|&k| source_name(of(k, seed + 1))).collect();
		Round { source: q.ex.source.to_string(), url: q.ex.url.to_string(), ..choice(q.text.clone(), source_name(q), others, seed) }
	};
	rounds((0..).map(round), 5)
}

fn potentials(p: &Pools, _: &Index, day: Day) -> Game {
	let round =
		|d: &pools::Doubt| Round { ask: d.text.clone(), answers: d.said.clone(), source: d.source.clone(), url: d.url.clone(), ..Round::default() };
	rounds(deal(&p.doubts, day, |d| &d.text).into_iter().map(round), 3)
}

/// explained makes rounds of a word with a meaning and three others of its
/// class.
fn explained(p: &Pools, day: Day, round: impl Fn(&Word, Vec<&Word>, u64) -> Round) -> Game {
	let all = deal(p.known(|w| w.meaning.is_some() && w.pos & OPEN != 0), day, |w| w.lemma);
	let one = |(i, w): (usize, &&Word)| {
		let seed = mix(day.seed + i as u64);
		let fit = p.known(|x| x.pos & OPEN == w.pos & OPEN && x.lemma != w.lemma && x.meaning.is_some() && !alike(w, x));
		let mut others = draw(fit, seed, |x| x.lemma);
		let mut told = HashSet::new();
		others.retain(|x| told.insert(&x.meaning));
		others.truncate(3);
		(others.len() == 3).then(|| round(w, others, seed))
	};
	rounds(all.iter().enumerate().filter_map(one), 5)
}

/// alike is true of words that mean the same or tell of each other.
fn alike(a: &Word, b: &Word) -> bool {
	let tells = |a: &Word, b: &Word| a.synonyms.iter().any(|s| s == b.lemma) || a.meaning.as_ref().is_some_and(|m| m.contains(b.lemma));
	a.meaning == b.meaning || tells(a, b) || tells(b, a)
}

fn named(p: &Pools, _: &Index, day: Day) -> Game {
	explained(p, day, |w, others, seed| {
		let others = others.iter().map(|o| o.lemma.to_string()).collect();
		Round { lemma: w.lemma.into(), ..choice(w.meaning.clone().unwrap(), w.lemma.into(), others, seed) }
	})
}

fn meanings(p: &Pools, _: &Index, day: Day) -> Game {
	explained(p, day, |w, others, seed| {
		let others = others.iter().filter_map(|o| o.meaning.clone()).collect();
		Round { lemma: w.lemma.into(), ..choice(w.lemma.into(), w.meaning.clone().unwrap(), others, seed) }
	})
}

fn scrambled(p: &Pools, _: &Index, day: Day) -> Game {
	let sorted = |w: &str| {
		let mut v: Vec<char> = w.chars().collect();
		v.sort_unstable();
		v
	};
	let round = |w: &Word| {
		let (set, own) = (letter_set(w.lemma), sorted(w.lemma));
		let same = p.all.iter().filter(|x| x.letters == set && x.word != w.lemma && !grim(&x.word) && sorted(&x.word) == own);
		let answers = [w.lemma.to_string()].into_iter().chain(same.map(|x| x.word.clone())).collect();
		let tiles = tiles(w.lemma.chars().map(String::from).collect(), day.seed ^ set as u64);
		Round { ask: w.meaning.clone().unwrap(), tiles, answers, lemma: w.lemma.into(), ..Round::default() }
	};
	let fit = |w: &Word| (6..=9).contains(&runes(w.lemma)) && w.meaning.is_some() && w.pos & OPEN != 0;
	rounds(deal(p.common(fit), day, |w| w.lemma).into_iter().map(round), 4)
}

fn sayings(p: &Pools, ix: &Index, day: Day) -> Game {
	let round = |s: &pools::Saying| {
		let phrase = lower_first(&s.phrase);
		let words: Vec<_> = phrase.split(' ').map(str::to_string).collect();
		let kind = if s.proverb { "Sananlasku" } else { "Sanonta" };
		let note = format!("{kind}, jonka ensimmäinen sana on ”{}”", words[0]);
		let mut answers = vec![phrase.clone()];
		let forms = |w: &str| ix.analyse(w).iter().flat_map(|a| a.tags.clone()).collect::<Vec<_>>();
		let alike = |a: &str, b: &str| forms(a).iter().any(|t| forms(b).contains(t));
		// "kuin yö ja päivä" is also "kuin päivä ja yö".
		if let Some(i) = words.iter().position(|w| w == "ja").filter(|&i| i > 0 && i + 1 < words.len() && alike(&words[i - 1], &words[i + 1])) {
			let mut other = words.clone();
			other.swap(i - 1, i + 1);
			answers.push(other.join(" "));
		}
		// "vanha koira ei uusia temppuja opi" is also "vanha koira ei opi uusia temppuja".
		let last = &words[words.len() - 1];
		let moves = ix.analyse(last).iter().filter_map(|a| ix.rec(a.id)).any(|r| ix.pos_of(r.lemma) & (VERB | ADJ | ADV) != 0);
		if moves && !phrase.contains(',') {
			let from = words.iter().rposition(|w| w == "ja" || w == "kuin").map_or(1, |i| i + 2);
			for i in from..words.len() - 1 {
				let mut other = words.clone();
				other[i..].rotate_right(1);
				answers.push(other.join(" "));
			}
		}
		Round { ask: s.gloss.clone(), note, tiles: tiles(words, day.seed ^ phrase.len() as u64), answers, ..Round::default() }
	};
	rounds(deal(&p.sayings, day, |s| &s.phrase).into_iter().map(round), 3)
}

fn shared(p: &Pools, ix: &Index, day: Day) -> Game {
	let round = |c: &pools::Compound| {
		let mut rest: Vec<String> = Vec::new();
		for r in shuffled(c.rest.iter().map(|r| r.to_string()).collect(), day.seed) {
			if rest.len() < PARTS && !rest.iter().any(|x| take(x, 3) == take(&r, 3)) {
				rest.push(r);
			}
		}
		// Other words that make a compound with every part are right too.
		let others: Vec<&str> = if c.first {
			p.known(|_| true).map(|w| w.lemma).filter(|w| rest.iter().all(|r| p.starting(&[w, &**r].concat()).next().is_some())).collect()
		} else {
			let class = ix.pos_of(c.part);
			// "putkia" may be of "putki" or "putka", so it proves neither.
			let word = |form: &str| {
				let all: BTreeSet<&str> =
					ix.lookup(form).into_iter().filter_map(|id| ix.rec(id)).filter(|e| e.pos & class != 0).map(|e| e.lemma).collect();
				if all.len() == 1 { all.into_iter().next() } else { None }
			};
			let ends = |r: &String| p.starting(r).filter_map(|w| word(&w[r.len()..])).collect::<HashSet<_>>();
			let sets: Vec<_> = rest.iter().map(ends).collect();
			p.known(|_| true).map(|w| w.lemma).filter(|w| sets.iter().all(|s| s.contains(w))).collect()
		};
		let answers = [c.part].into_iter().chain(others.into_iter().filter(|w| *w != c.part)).map(str::to_string).collect();
		let gap = |r: &String| if c.first { ["…", r].concat() } else { [r, "…"].concat() };
		(rest.len() == PARTS).then(|| Round {
			ask: rest.iter().map(gap).collect::<Vec<_>>().join(", "),
			answers,
			lemma: c.part.into(),
			..Round::default()
		})
	};
	let mut all = deal(&p.compounds, day, |c| c.part);
	all.dedup_by_key(|c| c.part);
	rounds(all.into_iter().filter_map(round), 4)
}

const NOUN_FORMS: [(F, &str); 11] = [
	(PAR_SG, "yksikön partitiivi"),
	(ILL_SG, "yksikön illatiivi"),
	(ESS_SG, "yksikön essiivi"),
	(TRA_SG, "yksikön translatiivi"),
	(ABE_SG, "yksikön abessiivi"),
	(GEN_PL, "monikon genetiivi"),
	(PAR_PL, "monikon partitiivi"),
	(ILL_PL, "monikon illatiivi"),
	(ELA_PL, "monikon elatiivi"),
	(ADE_PL, "monikon adessiivi"),
	(ALL_PL, "monikon allatiivi"),
];
const VERB_FORMS: [(F, &str); 11] = [
	(PRES_1SG, "preesens, minä"),
	(PAST_1SG, "imperfekti, minä"),
	(PAST_3PL, "imperfekti, he"),
	(PAST_PASS, "imperfektin passiivi"),
	(COND_3SG, "konditionaali, hän"),
	(POT_3SG, "potentiaali, hän"),
	(POT_PASS, "potentiaalin passiivi"),
	(IMP_3SG, "imperatiivi, hän"),
	(IMP_2PL, "imperatiivi, te"),
	(INF3_ILL, "3. infinitiivin illatiivi"),
	(PCP_PAST_ACT, "NUT-partisiippi"),
];

fn inflected(p: &Pools, ix: &Index, day: Day) -> Game {
	let round = |w: &&Word| {
		let verb = w.pos == VERB;
		let forms = if verb { &VERB_FORMS } else { &NOUN_FORMS };
		let (f, note) = forms[(mix(day.seed ^ letter_set(w.lemma) as u64) % forms.len() as u64) as usize];
		let ids = ix.by_lemma(w.lemma);
		let answers: Vec<_> = ids.iter().flat_map(|&id| ix.all_forms(id).of(tag(f)).map(str::to_string).collect::<Vec<_>>()).collect();
		// The dictionary lacks some plurals of long words, such as "taulukoiden"
		// and "tohtoreja", and has wrong forms of "ainoa" and "hapan".
		let parts = w.lemma.split(|c| !"aeiouyäö".contains(c)).filter(|v| !v.is_empty()).count();
		let long = parts > 2 && w.lemma.ends_with(['a', 'ä', 'o', 'ö', 'i']);
		let unsure = ["ainoa", "hapan"].contains(&w.lemma) || long && [GEN_PL, PAR_PL].contains(&f);
		let fit = !unsure && !answers.is_empty() && answers.iter().all(|a| a != w.lemma);
		fit.then(|| Round { ask: w.lemma.into(), note: note.into(), answers: unique(answers), lemma: w.lemma.into(), ..Round::default() })
	};
	let of = |pos| deal(p.common(move |w| w.pos == pos), day, |w| w.lemma);
	let mut out = rounds(of(SUBST).iter().filter_map(round), 2).rounds;
	out.extend(rounds(of(VERB).iter().filter_map(round), 2).rounds);
	out.extend(rounds(of(ADJ).iter().filter_map(round), 1).rounds);
	out.sort_by_cached_key(|r| mix(day.seed ^ letter_set(&r.ask) as u64));
	Game { way: "rounds", rounds: out, ..Game::default() }
}

/// gap leaves out the word between stars. The other options are words of the
/// same class in the same form.
fn gap(p: &Pools, ix: &Index, q: &Quote, seed: u64) -> Option<Round> {
	let parts: Vec<_> = q.text.split("**").collect();
	let [before, word, after] = parts[..] else { return None };
	let known = ix.analyse(word);
	let a = known.iter().find(|a| ix.rec(a.id).is_some_and(|r| norm(r.lemma) == norm(&q.ex.lemma)))?;
	let bare = a.endings.possessive.is_empty() && a.endings.clitic.is_empty();
	let pos = ix.pos_of(&q.ex.lemma);
	let joined = before.ends_with('-') || after.starts_with(|c: char| c == '-' || c.is_alphabetic());
	let (last, next) = (tokens(before).last(), tokens(after).next());
	// The first word may be a name, and so may one after a foreign word.
	let named = last.as_ref().is_none_or(|w| ix.analyse(w).is_empty());
	if !bare || joined || named || ![SUBST, ADJ, VERB].contains(&pos) || known.len() > 1 {
		return None;
	}
	// "tuottaa" is an infinitive and a third person, so the others have to be too.
	let form = |w: &&Word| {
		let all = ix.all_forms(ix.by_lemma(w.lemma)[0]);
		let f = all.first(a.tags[0])?;
		a.tags.iter().all(|&t| all.of(t).any(|x| x == f)).then(|| match_case(word, f))
	};
	// A word that is known to stand here could be right too.
	let suits = |f: &String| last.as_ref().is_some_and(|w| p.together(w, &norm(f))) || next.as_ref().is_some_and(|w| p.together(&norm(f), w));
	let own = p.common(|w| w.lemma == &*q.ex.lemma).next()?;
	let fit = draw(p.common(|w| w.pos == pos && w.lemma != own.lemma && !alike(w, own)), seed, |w| w.lemma);
	let others: Vec<_> = fit.iter().filter_map(form).filter(|f| f != word && !suits(f) && !grim(f)).take(3).collect();
	let ask = [before, "___", after].concat();
	(others.len() == 3 && !plain(&ask).contains(word)).then(|| Round {
		source: q.ex.source.to_string(),
		url: q.ex.url.to_string(),
		lemma: q.ex.lemma.to_string(),
		..choice(ask, word.into(), others, seed)
	})
}

fn gaps(p: &Pools, ix: &Index, day: Day) -> Game {
	let all = deal(&p.gaps, day, |q| &q.text);
	rounds(all.iter().enumerate().filter_map(|(i, q)| gap(p, ix, q, mix(day.seed + i as u64))), 5)
}

/// order gives the mode of each day. Each cycle has every mode once, and none
/// comes twice in a row.
fn order() -> Vec<usize> {
	let mut out: Vec<usize> = Vec::new();
	for c in 0..CYCLES {
		let mut modes: Vec<_> = (0..MODES.len()).collect();
		modes.sort_by_key(|&m| mix(mix(c + 1) + m as u64));
		if out.last() == modes.first() {
			modes.swap(0, 1);
		}
		out.extend(modes);
	}
	out
}

/// days makes the games. The worker counts the days and takes them in turn.
pub fn days(dict: Dict, senses: &Senses, ex: &Examples, modern: &[Modern], counts: &[usize]) -> Vec<Game> {
	let pools = Pools::new(dict, senses, ex, modern, counts);
	let order = order();
	let make = |ix: &mut Index, i: usize| {
		let (m, cycle) = (order[i], (i / MODES.len()) as u64);
		let mode = &MODES[m];
		let day = Day { seed: mix(i as u64 + 1), mode: m as u64, cycle };
		Game { title: mode.title, help: mode.help, ..(mode.make)(&pools, ix, day) }
	};
	each(order.len(), || dict.index(), make)
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn modes_take_turns() {
		let all = order();
		assert_eq!(all.len(), CYCLES as usize * MODES.len());
		assert!(all.windows(2).all(|w| w[0] != w[1]));
	}

	#[test]
	fn shuffling_keeps_all() {
		let v: Vec<_> = ["a", "a", "b", "c"].map(String::from).into();
		let mut got = shuffled(v.clone(), 7);
		got.sort();
		assert_eq!(got, v);
	}
}
