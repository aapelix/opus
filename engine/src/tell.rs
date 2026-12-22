//! Makes a text funny: swaps its words and adds remarks.

use crate::App;
use crate::ask::Asked;
use crate::dict::{Analysis, Map};
use crate::funny::Swap;
use crate::lines::*;
use crate::morph::*;
use crate::scene::{Scene, Thing, sentences};
use crate::text::{after_first, lower_first, sort, starts_upper, upper_first};
use crate::words::{self, Lexicon};

/// Piece is a part of the new text. Its options are what could stand there,
/// and at which one does; after the last comes the text as it was.
#[derive(Default)]
pub struct Piece {
	pub text: String,
	pub options: Vec<String>,
	pub at: usize,
}

struct Pick<'a> {
	line: &'a Line,
	spec: usize,
	topic: Option<u8>,
}

struct Teller<'a> {
	app: &'a App,
	own: Vec<Lexicon>,
	rest: Vec<Lexicon>,
	amount: i64,
	tone: Traits,
	clean: bool,
	strict: bool,
	seed: u64,
	used: Vec<&'static str>,
	seen: Map<u32, usize>,
	told: Vec<u32>,
	topic_use: [usize; Traits::BITS as usize],
	/// chosen holds the option last taken for each word.
	chosen: Map<String, String>,
	met: Map<String, usize>,
	again: usize,
	calm: bool,
}

/// Around holds the remarks around a sentence.
#[derive(Default)]
struct Around {
	intro: Option<Piece>,
	before: Option<Piece>,
	after: Option<Piece>,
}

fn line_id(s: &str) -> u32 {
	s.bytes().fold(2166136261, |h, b| (h ^ b as u32).wrapping_mul(16777619))
}

fn plain(s: &str) -> Piece {
	Piece { text: s.to_string(), ..Piece::default() }
}

/// lower_start puts a piece in lower case, unless it starts with an acronym.
fn lower_start(p: &mut Piece) {
	for s in p.options.iter_mut().chain([&mut p.text]) {
		if !starts_upper(after_first(s)) {
			*s = lower_first(s);
		}
	}
}

/// tell gives the pieces of the new text, and what was told, to be told less
/// in the next one.
pub fn tell(app: &App, q: &Asked) -> (Vec<Piece>, Vec<u32>) {
	let mut r = Teller {
		app,
		own: Vec::new(),
		rest: Vec::new(),
		amount: q.amount.clamp(-2, 2),
		tone: 0,
		clean: q.rude < 0,
		strict: false,
		seed: q.seed,
		used: Vec::new(),
		seen: Map::default(),
		told: Vec::new(),
		topic_use: [0; _],
		chosen: Map::default(),
		met: Map::default(),
		again: 0,
		calm: false,
	};
	for (i, &id) in q.seen.iter().take(400).enumerate() {
		r.seen.entry(id).or_insert(i + 1);
	}
	r.choose(q);
	let scenes = sentences(&q.text).into_iter().map(|s| app.scene(s, r.tone)).collect();
	(r.tell(scenes), r.told)
}

impl<'a> Teller<'a> {
	fn random(&mut self, n: usize) -> usize {
		self.seed = self.seed.wrapping_add(0x9e3779b97f4a7c15);
		let mut z = self.seed;
		z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
		z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
		((z ^ (z >> 31)) % n.max(1) as u64) as usize
	}

	fn shuffled(&mut self, n: usize) -> Vec<usize> {
		let mut out: Vec<usize> = (0..n).collect();
		for i in 0..n {
			let j = self.random(i + 1);
			out[i] = i;
			out.swap(i, j);
		}
		out
	}

	/// level picks by the amount asked for, the least first.
	fn level<T: Copy>(&self, of: [T; 5]) -> T {
		of[(self.amount + 2) as usize]
	}

	fn choose(&mut self, q: &Asked) {
		let tone = q.tone.clamp(-2, 2);
		let at = self.random(100) as i64;
		if tone < 0 && at < 40 - tone * 30 || tone == 0 && at < 30 {
			self.tone = RELAXED;
		} else if tone > 0 && at < 40 + tone * 30 || tone == 0 && at >= 80 {
			self.tone = FORMAL;
		}
		let crude = q.rude > 0 || q.rude == 0 && self.random(5) == 0;
		self.strict = tone == 2;
		let lexicon = |i| self.app.words.lexicon(i);
		let shared = lexicon(words::SHARED);
		if q.rude > 0 {
			self.own.push(lexicon(words::RUDE));
		}
		match self.tone {
			RELAXED => self.own.push(lexicon(words::RELAXED)),
			FORMAL => self.own.push(lexicon(words::FORMAL)),
			_ => {}
		}
		if self.own.is_empty() {
			self.own.push(shared)
		} else {
			self.rest.push(shared)
		}
		if crude {
			self.tone |= RUDE;
			if q.rude == 0 {
				self.rest.push(lexicon(words::RUDE));
			}
		}
	}

	fn tell(&mut self, mut scenes: Vec<Scene<'a>>) -> Vec<Piece> {
		let past = scenes.iter().filter(|s| s.has(PAST)).count();
		if past * 2 > scenes.iter().filter(|s| s.has(PAST | NOW)).count() {
			scenes.iter_mut().for_each(Scene::recall);
		}
		if scenes.iter().any(|s| s.has(COMMAND)) {
			for s in &mut scenes {
				if s.tokens.first().is_some_and(|t| t.found.iter().any(|a| a.is(IMP_2SG))) {
					s.set(COMMAND, true);
					s.set(STATEMENT | PAST | NOW, false);
				}
			}
		}
		let mut text = self.together(&scenes);
		for s in &mut scenes {
			s.set(SELF, text.has(SELF));
		}
		let top = text.weight.iter().copied().max().unwrap_or(0);
		for (t, &n) in text.weight.iter().enumerate() {
			if n > 0 && n + 1 < top {
				text.traits &= !(1 << t);
			}
		}
		let traits = text.traits;
		text.things.retain(|x| x.topics.iter().any(|t| traits >> t & 1 == 1));

		let open: Vec<usize> = (0..scenes.len()).filter(|&i| scenes[i].whole).collect();
		let mut parts: Vec<Around> = scenes.iter().map(|_| Around::default()).collect();
		if !open.is_empty() {
			self.comment(&scenes, &mut parts, &open);
			self.introduce(&scenes, &mut parts, &open);
		}
		let end = if open.len() > 2 && (self.random(4) as i64) < 1 + self.amount { self.added("loppu", &text) } else { None };
		let mut out = Vec::new();
		for (s, p) in scenes.iter().zip(parts) {
			self.perform(s, p, &mut out);
		}
		if let Some(end) = end {
			if let Some(last) = out.last_mut().filter(|p| p.options.is_empty()) {
				last.text.truncate(last.text.trim_end_matches([' ', '\n', '\t', '\r']).len());
			}
			let gap = if scenes.iter().any(|s| s.trail.contains("\n\n")) { "\n\n" } else { " " };
			out.extend([plain(gap), end]);
		}
		out.retain(|p| !p.text.is_empty() || !p.options.is_empty());
		out
	}

	/// together makes one scene of many.
	fn together(&self, scenes: &[Scene<'a>]) -> Scene<'a> {
		let mut out = Scene {
			lead: "",
			text: String::new(),
			trail: "",
			tokens: Vec::new(),
			traits: 0,
			things: Vec::new(),
			deeds: Vec::new(),
			whole: false,
			known: Vec::new(),
			weight: [0; _],
		};
		for s in scenes {
			out.traits |= s.traits;
			out.weight.iter_mut().zip(s.weight).for_each(|(a, b)| *a += b);
			out.things.extend_from_slice(&s.things);
			out.deeds.extend_from_slice(&s.deeds);
		}
		out.set(SHORT, scenes.len() < 3);
		out.set(LONG, scenes.len() > 5);
		out
	}

	/// slot gives a word for a hole and how well it fits.
	fn slot(&mut self, h: &Hole, s: &Scene) -> Option<(String, usize)> {
		let cased = |w: &str, big: bool| if big { upper_first(w) } else { w.to_string() };
		match h {
			Hole::Ways(ways) => Some((ways[self.random(ways.len())].to_string(), 0)),
			Hole::Range(from, to) => {
				let mut n = String::new();
				crate::out::num(&mut n, from + self.random(to - from + 1));
				Some((n, 0))
			}
			Hole::Deed { form, big } => {
				let all = self.app.ix.all_forms(*s.deeds.first()?);
				all.first(tag((*form)?)).map(|w| (cased(w, *big), 2))
			}
			Hole::Noun { topic, form, big } => {
				let mut fits = s.things.iter().filter(|x| topic.is_none_or(|t| x.topics.contains(&t)));
				fits.find_map(|x| x.forms.first(tag(*form))).map(|w| (cased(w, *big), 2 + topic.is_some() as usize))
			}
		}
	}

	fn fill(&mut self, l: &Line, s: &Scene) -> String {
		let mut out = l.parts[0].to_string();
		for (h, after) in l.holes.iter().zip(&l.parts[1..]) {
			out.push_str(&self.slot(h, s).unwrap_or_default().0);
			out.push_str(after);
		}
		out
	}

	/// suits reports whether a line goes with a scene, and how well.
	fn suits(&mut self, l: &'a Line, s: &Scene) -> Option<Pick<'a>> {
		let known = &self.app.lines;
		let asks = |t: u8| l.tags.contains(&(t, true));
		let people = || {
			asks(known.person) || asks(known.family) || l.holes.iter().any(|h| matches!(h, Hole::Noun { topic, .. } if *topic == Some(known.person)))
		};
		let real = !s.text.is_empty();
		if real && s.has(1 << known.death) && !asks(known.death) && people() {
			return None;
		}
		let mut p = Pick { line: l, spec: 0, topic: None };
		for &(t, yes) in &l.tags {
			if s.has(1 << t) != yes {
				return None;
			}
			if yes && known.known >> t & 1 == 1 {
				(p.spec, p.topic) = (p.spec + 3, Some(t));
			} else if yes {
				p.spec += 1;
			}
		}
		if real && s.has(QUESTION | COMMAND) && l.tags.is_empty() && l.holes.is_empty() || l.text.ends_with(" mutta") && s.text.contains(" mutta ") {
			return None;
		}
		for h in &l.holes {
			p.spec += self.slot(h, s)?.1;
			if let Hole::Noun { topic: Some(t), .. } = h {
				p.topic = Some(*t);
			}
		}
		Some(p)
	}

	/// picks gives the lines of a section that go with a scene: those not told
	/// before or, if there are none, those told longest ago.
	fn picks(&mut self, section: &str, s: &Scene) -> Vec<Pick<'a>> {
		let (mut fresh, mut old) = (Vec::new(), Vec::new());
		for l in self.app.lines.section(section) {
			if self.used.contains(&l.text) {
				continue;
			}
			if let Some(p) = self.suits(l, s) {
				match self.seen.get(&line_id(l.text)) {
					Some(&n) => old.push((usize::MAX - n, p)),
					None => fresh.push(p),
				}
			}
		}
		if !fresh.is_empty() || ["paluu", "ennen", "pila"].contains(&section) {
			return fresh;
		}
		sort(&mut old, |a, b| a.0.cmp(&b.0));
		old.truncate(old.len().div_ceil(2));
		old.into_iter().map(|x| x.1).collect()
	}

	fn weight(&self, p: &Pick) -> usize {
		if self.calm {
			return 2 + p.spec;
		}
		(1 + p.spec) * (1 + p.spec) * 12 / (1 + 2 * p.topic.map_or(0, |t| self.topic_use[t as usize]))
	}

	/// draw takes up to n lines at random, those that fit well more often.
	fn draw(&mut self, mut ps: Vec<Pick<'a>>, n: usize) -> Vec<Pick<'a>> {
		let mut out = Vec::new();
		while out.len() < n && !ps.is_empty() {
			let total = ps.iter().map(|p| self.weight(p)).sum();
			let mut left = self.random(total);
			let mut i = 0;
			while left >= self.weight(&ps[i]) {
				left -= self.weight(&ps[i]);
				i += 1;
			}
			out.push(ps.remove(i));
		}
		out
	}

	fn take(&mut self, p: &Pick) {
		self.used.push(p.line.text);
		self.told.push(line_id(p.line.text));
		if let Some(t) = p.topic {
			self.topic_use[t as usize] += 1;
		}
	}

	fn added(&mut self, section: &str, s: &Scene) -> Option<Piece> {
		self.calm = section == "loppu" || section == "johdanto";
		let ps = self.picks(section, s);
		let ps = self.draw(ps, 4);
		self.calm = false;
		let options = ps.iter().map(|x| self.fill(x.line, s)).collect();
		self.take(ps.first()?);
		Some(Piece { options, ..Piece::default() })
	}

	/// comment puts remarks after the sentences that they go best with.
	fn comment(&mut self, scenes: &[Scene<'a>], parts: &mut [Around], open: &[usize]) {
		let n = open.len();
		let mut budget = (n * self.level([0, 15, 30, 50, 80]) + self.random(60)) / 100;
		if self.amount >= 0 {
			budget = budget.max(1);
		}
		if self.amount < -1 {
			return;
		}
		// taken has a place before the first and after the last.
		let mut taken = vec![false; n + 2];
		if n >= 5 && self.amount >= 0 && self.random(7) == 0 {
			budget = budget.saturating_sub(self.gag(scenes, parts, open, &mut taken));
		}
		let mut places: Vec<(usize, usize)> = Vec::with_capacity(n);
		for (at, &i) in open.iter().enumerate() {
			let best = self.picks("jälkeen", &scenes[i]).iter().map(|p| p.spec).max().unwrap_or(0);
			places.push((best * 4 + self.random(8), at));
		}
		sort(&mut places, |a, b| b.0.cmp(&a.0));
		for (_, at) in places {
			if budget == 0 {
				break;
			}
			if taken[at + 1] || n > 3 && self.amount < 2 && (taken[at] || taken[at + 2]) {
				continue;
			}
			let i = open[at];
			let mut before = false;
			let mut got = None;
			if at >= 2 && self.random(4) == 0 {
				let mut about = self.together(&scenes[open[0]..=open[at - 1]]);
				about.traits = about.traits & self.app.lines.known | scenes[i].traits & !self.app.lines.known;
				about.things.retain(|x: &Thing| !scenes[i].things.iter().any(|y| x.lemma == y.lemma));
				got = self.added("paluu", &about);
			} else if at > 0 && self.random(5) == 0 {
				got = self.added("ennen", &scenes[i]);
				before = got.is_some();
			}
			if got.is_none() {
				got = self.added("jälkeen", &scenes[i]);
			}
			if got.is_some() {
				*(if before { &mut parts[i].before } else { &mut parts[i].after }) = got;
				taken[at + 1] = true;
				budget -= 1;
			}
		}
	}

	/// gag tells a joke in stages through the text, and gives how many more
	/// remarks than one it took.
	fn gag(&mut self, scenes: &[Scene<'a>], parts: &mut [Around], open: &[usize], taken: &mut [bool]) -> usize {
		let n = open.len();
		let from = self.random((n / 3).max(1));
		let first = &scenes[open[from]];
		let ps = self.picks("pila", first);
		let ps = self.draw(ps, 1);
		let Some(p) = ps.first() else { return 0 };
		let text = self.fill(p.line, first);
		let stages: Vec<&str> = text.split(" || ").collect();
		if stages.len() > n - from {
			return 0;
		}
		self.take(p);
		for (k, stage) in stages.iter().enumerate() {
			let at = if k == 0 { from } else { from + k * (n - 1 - from) / (stages.len() - 1) };
			parts[open[at]].after = Some(Piece { options: vec![stage.to_string()], ..Piece::default() });
			taken[at + 1] = true;
		}
		stages.len() - 1
	}

	fn introduce(&mut self, scenes: &[Scene<'a>], parts: &mut [Around], open: &[usize]) {
		let mut left = (open.len() * (1 + self.amount.max(0) as usize) + self.random(6)) / 7;
		if self.amount < 0 {
			return;
		}
		for k in self.shuffled(open.len()) {
			let i = open[k];
			if left == 0 {
				return;
			}
			let busy = parts[i].before.is_some() || parts[i].after.is_some() && open.len() > 2;
			if !scenes[i].has(STATEMENT) || busy || !scenes[i].starts_plainly() {
				continue;
			}
			if let Some(p) = self.added("johdanto", &scenes[i]) {
				parts[i].intro = Some(p);
				left -= 1;
			}
		}
	}

	fn perform(&mut self, s: &Scene, p: Around, out: &mut Vec<Piece>) {
		let mut body = self.reword(s);
		if p.intro.is_some()
			&& !s.tokens.is_empty()
			&& !self.app.is_name(s, 0)
			&& let Some(first) = body.iter_mut().find(|p| !p.text.is_empty() || !p.options.is_empty())
		{
			lower_start(first);
		}
		out.push(plain(s.lead));
		for x in [p.before, p.intro].into_iter().flatten() {
			out.extend([x, plain(" ")]);
		}
		out.append(&mut body);
		if let Some(x) = p.after {
			out.extend([plain(" "), x]);
		}
		out.push(plain(s.trail));
	}

	/// reword swaps some of the words of a sentence.
	fn reword(&mut self, s: &Scene) -> Vec<Piece> {
		let dark = s.has(1 << self.app.lines.death).then(|| self.app.words.lexicon(words::DARK));
		let found = self.app.swaps(&s.text, &self.own, &self.rest, dark, self.clean, &s.known);
		let on = self.taken(s, &found);
		let mut out = Vec::new();
		let mut at = 0;
		for (x, on) in found.into_iter().zip(on) {
			self.keep(s, &mut at, x.from, &mut out);
			if let Some(k) = s.tokens.iter().position(|t| t.from == x.from)
				&& let Some(again) = self.mentioned(s, k)
			{
				out.extend([again, plain(" ")]);
			}
			if let Some(k) = on {
				self.told.push(line_id(&x.keys[k]));
			}
			out.push(Piece { text: s.text[x.from..x.to].to_string(), at: on.unwrap_or(x.options.len()), options: x.options });
			at = x.to;
		}
		self.keep(s, &mut at, s.text.len(), &mut out);
		out
	}

	/// taken gives the option taken for each swap, if any.
	fn taken(&mut self, s: &Scene, found: &[Swap]) -> Vec<Option<usize>> {
		let mut on: Vec<Option<usize>> = vec![None; found.len()];
		let some = self.random(2);
		let n = s.tokens.len();
		let mut left = self.level([some, 1, 1 + n / 5, 1 + n / 3, n]);
		let mut order = self.shuffled(found.len());
		sort(&mut order, |&a, &b| (found[a].own == 0).cmp(&(found[b].own == 0)));
		for i in order {
			let x = &found[i];
			let touches = |a: usize, b: usize| s.text[found[a].to..found[b].from].trim().is_empty();
			let near = i > 0 && on[i - 1].is_some() && touches(i - 1, i) || i + 1 < found.len() && on[i + 1].is_some() && touches(i, i + 1);
			let mut at = self.chosen.get(&x.lemma).and_then(|c| x.keys.iter().position(|k| k == c));
			if x.dark > 0 && (at.is_none() || x.deed) {
				at = self.option(x);
			} else if at.is_none() && left > 0 && (self.amount > 1 || !near) {
				let mut chance = self.level([50, 55, 65, 80, 100]);
				if x.own == 0 && self.strict {
					chance /= 5;
				}
				if self.random(100) < chance {
					at = self.option(x);
					left -= at.is_some() as usize;
				}
			}
			if let Some(k) = at {
				self.chosen.insert(x.lemma.clone(), x.keys[k].clone());
			}
			on[i] = at;
		}
		on
	}

	/// keep passes text on as it is, but may add to a word that comes again.
	fn keep(&mut self, s: &Scene, at: &mut usize, to: usize, out: &mut Vec<Piece>) {
		if to <= *at {
			return;
		}
		for (k, t) in s.tokens.iter().enumerate() {
			if t.from < *at || t.to > to {
				continue;
			}
			if let Some(again) = self.mentioned(s, k) {
				out.extend([plain(&s.text[*at..t.from]), again, plain(" ")]);
				*at = t.from;
			}
		}
		out.push(plain(&s.text[*at..to]));
		*at = to;
	}

	fn option(&mut self, x: &Swap) -> Option<usize> {
		let long = |i: usize| x.keys[i].bytes().filter(|&b| b == b' ').count() > 2;
		let all = x.own == 0 || x.dark > 0 || !self.strict && self.random(3) == 0;
		let n = if all { x.options.len() } else { x.own };
		let fresh: Vec<usize> =
			(0..n).filter(|&i| self.seen.get(&line_id(&x.keys[i])).is_none_or(|&at| at > if long(i) { 60 } else { 12 })).collect();
		if !fresh.is_empty() {
			return Some(fresh[self.random(fresh.len())]);
		}
		let at = self.random(n);
		(x.dark > 0 || !long(at) && self.random(2) != 0).then_some(at)
	}

	/// mentioned gives an adjective such as "sama" for a thing that comes up
	/// again.
	fn mentioned(&mut self, s: &Scene, k: usize) -> Option<Piece> {
		if self.amount < 0 {
			return None;
		}
		let t = &s.tokens[k];
		let (lemma, readings) = self.app.meant(&t.key, &t.found)?;
		if lemma == "olla" || !s.things.iter().any(|x| x.lemma == lemma) {
			return None;
		}
		let met = self.met.entry(lemma).or_default();
		*met += 1;
		if *met < 2 || self.again >= 2 || k < 1 || &s.text[s.tokens[k - 1].to..t.from] != " " || self.random(2) == 0 {
			return None;
		}
		let before = &s.tokens[k - 1].found;
		let ix = &self.app.ix;
		let leads = |a: &Analysis| {
			ix.rec(a.id).is_none_or(|r| r.has(ADJ | PRON | NUM)) || a.tags.iter().any(|t| t.form == GEN_SG || t.form == GEN_PL || t.form.pcp())
		};
		if !readings[0].endings.possessive.is_empty() || before.is_empty() || before.iter().any(leads) {
			return None;
		}
		let lines = self.app.lines.section("toisto");
		let form = Analysis { id: 0, tags: vec![readings[0].tags[0]], endings: Endings::default() };
		let mut options = Vec::new();
		for i in self.shuffled(lines.len()) {
			if lines[i].tags.first().is_none_or(|t| self.tone & !RUDE == 1 << t.0) {
				options.extend(self.app.agree(lines[i].text, &form));
			}
		}
		if options.is_empty() {
			return None;
		}
		self.again += 1;
		Some(Piece { options, ..Piece::default() })
	}
}
