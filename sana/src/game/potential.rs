//! Turns "Hän ehkä tulee." to "Hän tullee." It gives up on a sentence that it
//! is not sure of.

use engine::dict::Index;
use engine::morph::*;
use engine::text::{lower_first, norm, strip, unique, upper_first};

const MAYBE: [&str; 6] = ["ehkä", "kai", "kenties", "luultavasti", "todennäköisesti", "varmaankin"];
/// TIED are words that an adverb after them belongs to.
const TIED: [&str; 11] = ["totta", "hyvin", "erittäin", "melko", "varsin", "mitä", "tai", "ja", "ellei", "jos", "vaan"];
const MIGHT: [&str; 2] = ["saattaa", "taitaa"];
const NOT: [&str; 6] = ["en", "et", "ei", "emme", "ette", "eivät"];
/// SURE are words that no doubt goes with.
const SURE: [&str; 9] = ["varmasti", "ilmeisesti", "tietenkin", "tietysti", "varmaan", "valitettavasti", "toivottavasti", "nähtävästi", "onneksi"];
/// NAMES are names that the dictionary knows as other words.
const NAMES: [&str; 3] = ["tom", "ken", "jumala"];
/// UNFIT are words that start a clause, which needs a comma, tell a habit, or
/// forbid.
const UNFIT: [&str; 22] = [
	"että",
	"ettei",
	"etten",
	"mitä",
	"mikä",
	"joka",
	"jotka",
	"jossa",
	"jota",
	"kun",
	"jos",
	"koska",
	"vaikka",
	"kuka",
	"missä",
	"aina",
	"usein",
	"älä",
	"älkää",
	"älköön",
	"älkööt",
	"älkäämme",
];
const OWNER: [&str; 6] = ["minun", "sinun", "hänen", "meidän", "teidän", "heidän"];
const LIENEE: [&str; 7] = ["lienen", "lienet", "lienee", "lienemme", "lienette", "lienevät", "lienee"];
const PASSIVE: usize = 6;

/// Word is a word of a sentence and the forms it can be.
struct Word {
	text: String,
	forms: Vec<(u32, F)>,
}

impl Word {
	fn is(&self, f: F) -> bool {
		self.forms.iter().any(|x| x.1 == f)
	}

	fn finite(&self) -> bool {
		self.forms.iter().any(|x| x.1.finite())
	}

	fn one_of(&self, ix: &Index, lemmas: &[&str]) -> bool {
		self.forms.iter().any(|x| ix.rec(x.0).is_some_and(|r| lemmas.contains(&r.lemma)))
	}

	/// subject is false of adverbs, which have no other form.
	fn subject(&self, ix: &Index) -> bool {
		self.forms.iter().any(|x| x.1 == NOM_SG && !texts(ix, x.0, GEN_SG).is_empty())
	}

	fn participle(&self) -> bool {
		self.is(PCP_PAST_ACT) || self.is(PCP_PAST_PASS)
	}

	/// verb gives the one finite form in the present or past that the word is.
	/// The third person of many verbs is also their infinitive.
	fn verb(&self) -> Option<(u32, F)> {
		let &(id, f) = self.forms.iter().find(|x| x.1.finite())?;
		let same = |x: &(u32, F)| *x == (id, f) || x.1.command() || x.1.potential() || x.0 == id && x.1 == INF1 && f == PRES_3SG;
		((PRES_1SG..=PAST_PASS).contains(&f) && self.forms.iter().all(same)).then_some((id, f))
	}

	/// infinitive gives the entry of a word that can only be an infinitive.
	fn infinitive(&self) -> Option<u32> {
		let id = self.forms.iter().find(|x| x.1 == INF1)?.0;
		self.forms.iter().all(|x| x.0 == id && [INF1, PRES_3SG].contains(&x.1)).then_some(id)
	}
}

fn texts(ix: &Index, id: u32, f: F) -> Vec<String> {
	unique(ix.all_forms(id).of(tag(f)).map(str::to_string).collect())
}

/// done gives the participles that follow "lienee".
fn done(ix: &Index, id: u32, person: usize) -> Vec<String> {
	match person {
		PASSIVE => texts(ix, id, PCP_PAST_PASS),
		3.. => texts(ix, id, PCP_PAST_ACT).iter().map(|s| [strip(s, 2), "eet"].concat()).collect(),
		_ => texts(ix, id, PCP_PAST_ACT),
	}
}

/// agrees is false when many do something but the verb is in the singular.
fn agrees(words: &[Word], verb: usize, f: F) -> bool {
	let many = |w: &Word| w.is(NOM_PL) || w.text == "ja";
	!(f == PRES_3SG || f == PAST_3SG) || !words[..verb].iter().any(many)
}

/// Change is what takes the place of some of the words: one of the texts.
type Change = Vec<(usize, Vec<String>)>;

fn gone() -> Vec<String> {
	vec![String::new()]
}

/// might changes "saattaa tulla".
fn might(ix: &Index, words: &[Word]) -> Option<Change> {
	let i = words.iter().position(|w| w.verb().is_some_and(|v| MIGHT.contains(&ix.rec(v.0).unwrap().lemma)))?;
	let f = words[i].verb()?.1;
	let person = f.person()?;
	if !agrees(words, i, f) {
		return None;
	}
	let j = (i + 1..words.len().min(i + 4)).find(|&j| words[j].is(INF1))?;
	let id = words[j].infinitive()?;
	let clear = |(k, w): (usize, &Word)| k == i || w.is(INF1) || !w.finite();
	let hedged = |w: &Word| NOT.contains(&&*w.text) || MAYBE.contains(&&*w.text);
	// "saattaa istua ja lukea" has two verbs to change.
	let joined = words[j..].windows(2).any(|w| ["ja", "tai", "sekä", "vai"].contains(&&*w[0].text)) && words[j + 1..].iter().any(|w| w.is(INF1));
	if joined || !words.iter().enumerate().all(clear) || words.iter().any(hedged) {
		return None;
	}
	// "Sen saattaa rikkoa" is what anyone can do, and it has no potential.
	let subject = |(k, w): (usize, &Word)| k != i && k != j && w.subject(ix);
	if f == PRES_3SG || f == PAST_3SG {
		let be = ix.rec(id)?.lemma == "olla";
		if !be && !words.iter().enumerate().any(subject) {
			return None;
		}
	}
	if !f.past() {
		return Some(vec![(i, texts(ix, id, POT_1SG.plus(person))), (j, gone())]);
	}
	let double = words.get(j + 1).is_some_and(Word::participle);
	(!double).then(|| vec![(i, vec![LIENEE[person].into()]), (j, done(ix, id, person))])
}

/// maybe changes "ehkä tulee" and "ei ehkä tule".
fn maybe(ix: &Index, words: &[Word]) -> Option<Change> {
	let mut hedges = (0..words.len()).filter(|&i| MAYBE.contains(&&*words[i].text));
	let i = hedges.next().filter(|_| hedges.next().is_none())?;
	let tied = i > 0 && TIED.contains(&&*words[i - 1].text);
	if tied || words.iter().any(|w| w.one_of(ix, &MIGHT)) {
		return None;
	}
	let near = |k: usize| i == 0 || i.abs_diff(k) == 1;
	if let Some(k) = words.iter().position(|w| NOT.contains(&&*w.text)) {
		let j = (k + 1..words.len().min(k + 4)).find(|&j| words[j].is(IMP_2SG) || words[j].is(PCP_PAST_ACT))?;
		let w = &words[j];
		let id = w.forms[0].0;
		let other = words.iter().enumerate().any(|(n, w)| n != j && w.finite());
		if other || !(near(k) || near(j)) || w.forms.iter().any(|x| x.0 != id) {
			return None;
		}
		if w.is(PCP_PAST_ACT) && !w.is(IMP_2SG) {
			let double = words.get(j + 1).is_some_and(Word::participle);
			return (!double).then(|| vec![(i, gone()), (j, vec![["liene ", &w.text].concat()])]);
		}
		let bare = texts(ix, id, POT_1SG).iter().map(|s| strip(s, 1).to_string()).collect();
		return Some(vec![(i, gone()), (j, bare)]);
	}
	let mut verbs = (0..words.len()).filter(|&k| words[k].finite());
	let k = verbs.next().filter(|_| verbs.next().is_none())?;
	let (id, f) = words[k].verb()?;
	let person = f.person()?;
	let be = ix.rec(id)?.lemma == "olla";
	if !agrees(words, k, f) || !near(k) || be && f.past() && words.iter().any(Word::participle) {
		return None;
	}
	let said =
		if f.past() { done(ix, id, person).iter().map(|p| [LIENEE[person], " ", p].concat()).collect() } else { texts(ix, id, POT_1SG.plus(person)) };
	Some(vec![(i, gone()), (k, said)])
}

/// read takes a plain sentence apart.
fn read(ix: &Index, text: &str) -> Option<Vec<Word>> {
	let body = text.strip_suffix('.')?;
	if body.contains(|c: char| !(c.is_alphabetic() || c == ' ' || c == '-')) {
		return None;
	}
	let words: Vec<_> = body.split(' ').map(norm).collect();
	// "meidän puolue" is spoken Finnish for "meidän puolueemme".
	let unowned = |w: &str| {
		w == "kanssa" || ix.analyse(w).iter().any(|a| a.endings.possessive.is_empty() && ix.rec(a.id).is_some_and(|r| ix.pos_of(r.lemma) == SUBST))
	};
	if words.iter().any(|w| UNFIT.contains(&&**w)) || words.windows(2).any(|w| OWNER.contains(&&*w[0]) && unowned(&w[1])) {
		return None;
	}
	let mut out = Vec::new();
	for (i, w) in body.split(' ').enumerate() {
		let known = ix.analyse(w);
		let bare = known.iter().all(|a| a.endings.clitic.is_empty());
		let forms = known.iter().filter(|_| bare).flat_map(|a| a.tags.iter().map(|t| (a.id, t.form))).collect();
		// A name keeps its capital letter.
		let common = i == 0 && known.iter().any(|a| ix.rec(a.id).is_some_and(|r| r.lemma.starts_with(char::is_lowercase)));
		out.push(Word { text: if common { lower_first(w) } else { w.to_string() }, forms });
	}
	Some(out)
}

/// potential gives the ways to say a sentence in the potential mood.
pub fn potential(ix: &Index, text: &str) -> Option<Vec<String>> {
	let words = read(ix, text)?;
	let change = might(ix, &words).or_else(|| maybe(ix, &words))?;
	let mut out = vec![String::new()];
	for (i, w) in words.into_iter().enumerate() {
		let said = change.iter().find(|c| c.0 == i).map_or(vec![w.text], |c| c.1.clone());
		let join = |o: &String, s: &String| [&**o, if o.is_empty() || s.is_empty() { "" } else { " " }, s].concat();
		out = out.iter().flat_map(|o| said.iter().map(move |s| join(o, s))).collect();
	}
	(!out.is_empty()).then(|| out.iter().map(|s| upper_first(s) + ".").collect())
}

/// doubt adds a word such as "ehkä" or "saattaa" to a sentence that is sure.
pub fn doubt(ix: &Index, text: &str, way: u64) -> Option<String> {
	let mut words = read(ix, text)?;
	if words.iter().any(|w| NOT.contains(&&*w.text) || SURE.contains(&&*w.text)) {
		return None;
	}
	let k = words.iter().position(Word::finite)?;
	let (id, f) = words[k].verb()?;
	// People know what they do themselves.
	if [PRES_1SG, PRES_1PL, PAST_1SG, PAST_1PL].contains(&f) {
		return None;
	}
	let plain = |text: String| Word { text, forms: Vec::new() };
	if way.is_multiple_of(2) {
		let might = *ix.by_lemma(MIGHT[(way / 2 % 4 / 3) as usize]).first()?;
		words[k] = plain([&*texts(ix, might, f)[0], " ", &texts(ix, id, INF1)[0]].concat());
	} else {
		let at = match way / 2 % 3 {
			0 if !words[0].one_of(ix, &NAMES) => 0,
			_ if k + 1 == words.len() => k,
			_ => k + 1,
		};
		words.insert(at, plain(MAYBE[(way / 6) as usize % MAYBE.len()].into()));
	}
	Some(upper_first(&words.iter().map(|w| &*w.text).collect::<Vec<_>>().join(" ")) + ".")
}

#[cfg(test)]
mod tests {
	use super::*;
	use crate::files::Dict;

	const WORDS: &str = "Hakusana
saattaa\t\tverbi\t56*C
taitaa\t\tverbi\t54*F
olla\t\tverbi\t67
tulla\t\tverbi\t67
nukkua\t\tverbi\t52*A
unohtaa\t\tverbi\t53*F
rikkoa\t\tverbi\t52*A
ehkä\t\tadverbi\t99
kai\t\tadverbi\t99
kenties\t\tadverbi\t99
todennäköisesti\t\tadverbi\t99
varmaankin\t\tadverbi\t99
luultavasti\t\tadverbi\t99
totta\t\tadverbi\t99
helposti\t\tadverbi\t99
sairas\t\tadjektiivi\t41
vieras\t\tsubstantiivi\t41
kala\t\tsubstantiivi\t9
";

	fn index(name: &str) -> Index {
		let dir = std::env::temp_dir().join(format!("sana-{name}-{}", std::process::id()));
		std::fs::create_dir_all(&dir).unwrap();
		let words = dir.join("words.tsv");
		std::fs::write(&words, WORDS).unwrap();
		crate::lexicon::build(&[words.to_str().unwrap().to_string()], &dir).unwrap();
		let ix = Dict::open(&dir).unwrap().index();
		std::fs::remove_dir_all(dir).unwrap();
		ix
	}

	#[test]
	fn sentences() {
		let ix = index("sentences");
		for (text, want) in [
			("Vieras ehkä tulee.", Some("Vieras tullee.")),
			("Ehkä vieras on sairas.", Some("Vieras lienee sairas.")),
			("Vieraat saattoivat unohtaa kalan.", Some("Vieraat lienevät unohtaneet kalan.")),
			("Kala saatettiin unohtaa.", Some("Kala lienee unohdettu.")),
			("Saatan nukkua.", Some("Nukkunen.")),
			("Vieras saattaa olla sairas.", Some("Vieras lienee sairas.")),
			("Vieras ei ehkä tule.", Some("Vieras ei tulle.")),
			("Vieras ei luultavasti tullut.", Some("Vieras ei liene tullut.")),
			("Kalan saattaa rikkoa helposti.", None),
			("Älä ehkä tule.", None),
			("Totta kai vieras tulee.", None),
			("Vieras tulee.", None),
		] {
			assert_eq!(potential(&ix, text).map(|v| v[0].clone()).as_deref(), want, "{text}");
		}
	}

	#[test]
	fn doubts_can_be_told() {
		let ix = index("doubts");
		for way in 0..40 {
			let text = doubt(&ix, "Vieras unohti kalan.", way).unwrap();
			let said = potential(&ix, &text).map(|v| v[0].clone());
			assert_eq!(said.as_deref(), Some("Vieras lienee unohtanut kalan."), "{text}");
		}
	}
}
