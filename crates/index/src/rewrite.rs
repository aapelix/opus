//! Other ways to say what a text says: synonyms in the form the original word is in, idioms that mean
//! the same, and examples.

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::{
    Index,
    forms::{STEM, forms, is_back, participles},
    harvest::{Examples, is_verb, possessive_stems},
    norm,
    parse::*,
    senses::Senses,
    wsd::tokens,
};

/// A form of a word: "ine.sg" of a noun, "past.3sg" of a verb, or a participle and the case it is in.
pub(crate) type Tag = (&'static str, &'static str);
pub(crate) type Forms = Vec<(Tag, String)>;

const MAX_SYNONYMS: usize = 12;
const MAX_IDIOMS: usize = 5;
const MAX_EXAMPLES: usize = 3;
/// Longest explanation, in meaningful words, that is taken to be a way to say the idiom plainly.
const MAX_CLAUSE: usize = 4;

pub(crate) struct Saying {
    pub phrase: String,
    gloss: String,
    lemma: String,
    /// alternative explanations, each a list of words, each word the lemmas it can be of
    clauses: Vec<Clause>,
}

struct Clause {
    words: Vec<HashSet<String>>,
    /// the first word is in its dictionary form: "hävetä paljon" is about "hävetä", but
    /// "naisen itsetyydytys" not about "nainen"
    headed: bool,
}

pub struct Thesaurus {
    /// both ways round: a word's own list first, then the words that list it
    pub(crate) synonyms: HashMap<u32, Vec<String>>,
    pub(crate) sayings: Vec<Saying>,
    /// lemma -> (saying, clause) explained with it
    meaning: HashMap<String, Vec<(usize, usize)>>,
    /// lemma -> sayings on its page
    pub(crate) of_word: HashMap<String, Vec<usize>>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Synonym {
    pub lemma: String,
    /// what to put in the text; several when the original's form is ambiguous
    pub forms: Vec<String>,
    /// "slangia", "halventava" and the like
    pub register: Vec<String>,
}
#[derive(Serialize, Debug)]
pub struct Reading {
    pub lemma: String,
    pub def: String,
    pub synonyms: Vec<Synonym>,
}
#[derive(Serialize, Debug)]
pub struct IdiomHit {
    pub phrase: String,
    pub gloss: String,
    pub lemma: String,
}
#[derive(Serialize, Debug)]
pub struct ExampleHit {
    pub text: String,
    pub source: String,
    pub url: Option<String>,
}
#[derive(Serialize, Debug)]
pub struct Suggestions {
    pub readings: Vec<Reading>,
    /// idioms that mean what the text says
    pub idioms: Vec<IdiomHit>,
    /// other idioms with the word in them
    pub sayings: Vec<IdiomHit>,
    pub examples: Vec<ExampleHit>,
}
/// A word worth underlining; places are in UTF-16 units, as JavaScript counts.
#[derive(Serialize, Debug, PartialEq)]
pub struct Mark {
    pub start: usize,
    pub end: usize,
    pub synonyms: bool,
    pub idioms: bool,
}

/// Endings a form carries on top of its case or person.
#[derive(Clone, Copy, Default, PartialEq)]
pub(crate) struct Endings {
    pub possessive: Option<&'static str>,
    pub clitic: Option<&'static str>,
}

#[derive(Clone)]
pub(crate) struct Analysis {
    pub id: u32,
    pub tags: Vec<Tag>,
    pub endings: Endings,
}

pub(crate) fn all_forms(idx: &Index, id: u32) -> Forms {
    let Some((r, out)) = idx.paradigm(id) else {
        return vec![];
    };
    let mut all: Forms = out
        .into_iter()
        .filter(|(t, _)| *t != "derived")
        .map(|(t, f)| ((t, ""), f))
        .collect();
    if is_verb(&r) {
        let (pre, head) = r.lemma.split_at(r.cut);
        for s in r.specs.iter().filter(|s| s.tn != 0) {
            let verb = forms(&idx.tables, head, *s);
            let pcps = participles(&idx.tables, &verb);
            all.extend(
                pcps.into_iter()
                    .map(|(t, case, f)| ((t, case), format!("{pre}{f}"))),
            );
        }
    }
    all
}

fn drop_chars(s: &str, n: usize) -> &str {
    s.char_indices()
        .rev()
        .nth(n - 1)
        .map_or("", |(i, _)| &s[..i])
}
/// Whether the word's endings have back vowels, told by a form whose ending shows it: "toimenpide"
/// does not, but "toimenpiteessä" does.
fn back_in(all: &Forms, form: &str) -> bool {
    ["ine.sg", "ess.sg", "inf1", "ine.pl", "pres.pass"]
        .iter()
        .find_map(|tag| all.iter().find(|(t, _)| t.0 == *tag && t.1.is_empty()))
        .map_or_else(|| is_back(form), |(_, f)| is_back(f))
}
fn harmony(back_vowels: bool, back: &str) -> String {
    if back_vowels {
        back.to_string()
    } else {
        back.replace('a', "ä").replace('o', "ö")
    }
}

/// "talossa" -> "talossani". `all` has the word's other forms: some endings go on another stem.
pub(crate) fn with_possessive(all: &Forms, tag: Tag, form: &str, suffix: &str) -> Option<String> {
    let case = tag.0.split_once('.').filter(|_| tag.1.is_empty())?.0;
    let stem = match tag.0 {
        // katu, kadun, kadut -> katuni
        "nom.sg" | "gen.sg" | "nom.pl" => match all.iter().find(|(t, _)| t.0 == "ess.sg") {
            Some((_, ess)) => drop_chars(ess, 2).to_string(),
            None => all.iter().find(|(t, _)| t.0 == STEM)?.1.clone(),
        },
        _ => match case {
            "ill" | "gen" => form.strip_suffix('n')?.to_string(),
            "tra" => format!("{}e", form.strip_suffix('i')?),
            "par" | "ess" | "ine" | "ela" | "ade" | "abl" | "all" | "abe" => form.to_string(),
            _ => return None,
        },
    };
    if suffix != "nsa" {
        return Some(format!("{stem}{suffix}"));
    }
    let mut rev = stem.chars().rev();
    let (last, before) = (rev.next()?, rev.next()?);
    let lengthens = !matches!(case, "nom" | "gen" | "ill") && last != before;
    Some(if lengthens {
        format!("{stem}{last}n") // talossaan, but kirjaansa
    } else {
        format!("{stem}{}", harmony(back_in(all, form), "nsa"))
    })
}
/// Every way to write a form with these endings.
pub(crate) fn spell(all: &Forms, tag: Tag, form: &str, e: Endings) -> Option<String> {
    let mut out = match e.possessive {
        Some(p) => with_possessive(all, tag, form, p)?,
        None => form.to_string(),
    };
    if let Some(c) = e.clitic {
        let c = harmony(back_in(all, &out), c);
        out.push_str(&c);
    }
    Some(out)
}

fn possessive_of(stemmed: &str) -> Option<&'static str> {
    ["ni", "si", "mme", "nne"]
        .into_iter()
        .find(|s| stemmed.ends_with(s))
        .or_else(|| {
            ["nsa", "nsä", "an", "än", "en"]
                .iter()
                .any(|s| stemmed.ends_with(s))
                .then_some("nsa")
        })
}

fn analyse_bare(idx: &Index, w: &str, clitic: Option<&'static str>) -> Vec<Analysis> {
    let mut out = Vec::new();
    for id in idx.lookup(w) {
        let mut tags: Vec<Tag> = all_forms(idx, id)
            .into_iter()
            .filter(|(_, f)| norm(f) == w)
            .map(|(t, _)| t)
            .collect();
        tags.dedup();
        if !tags.is_empty() {
            let endings = Endings {
                possessive: None,
                clitic,
            };
            out.push(Analysis { id, tags, endings });
        }
    }
    if !out.is_empty() {
        return out;
    }
    analyse_possessive(idx, w, clitic)
}
/// Only as a form with a possessive suffix, even if it can be something else.
pub(crate) fn analyse_possessive(
    idx: &Index,
    w: &str,
    clitic: Option<&'static str>,
) -> Vec<Analysis> {
    let mut out = Vec::new();
    let Some(suffix) = possessive_of(w) else {
        return out;
    };
    let mut ids: Vec<u32> = Vec::new();
    let mut stems = possessive_stems(w);
    if let Some(s) = w.strip_suffix("en") {
        stems.push(s.to_string()); // talolleen
    }
    for s in stems {
        let tries = [
            s.clone(),
            format!("{s}n"),
            format!("{s}na"),
            format!("{s}nä"),
            s.strip_suffix('e')
                .map_or(String::new(), |x| format!("{x}i")), // taloksensa
        ];
        for id in tries.iter().flat_map(|t| idx.lookup(t)) {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
    }
    let endings = Endings {
        possessive: Some(suffix),
        clitic,
    };
    for id in ids {
        let all = all_forms(idx, id);
        let bare = Endings {
            clitic: None,
            ..endings
        };
        let mut tags: Vec<Tag> = all
            .iter()
            .filter(|(t, f)| {
                spell(&all, *t, f, bare).is_some_and(|s| norm(&s) == w || long_third(&s, w))
            })
            .map(|(t, _)| *t)
            .collect();
        tags.dedup();
        if !tags.is_empty() {
            out.push(Analysis { id, tags, endings });
        }
    }
    out
}
/// "talossansa" is as good as "talossaan".
fn long_third(short: &str, w: &str) -> bool {
    let stem = w.strip_suffix("nsa").or_else(|| w.strip_suffix("nsä"));
    stem.is_some_and(|s| !s.is_empty() && drop_chars(short, 2) == s)
}

pub(crate) fn analyse(idx: &Index, word: &str) -> Vec<Analysis> {
    let w = norm(word);
    let found = analyse_bare(idx, &w, None);
    if !found.is_empty() {
        return found;
    }
    for c in ["kin", "kaan", "ko", "han", "pa"] {
        for form in [c.to_string(), c.replace('a', "ä").replace('o', "ö")] {
            if let Some(stem) = w.strip_suffix(form.as_str()).filter(|s| s.len() > 1) {
                let found = analyse_bare(idx, stem, Some(c));
                if !found.is_empty() {
                    return found;
                }
            }
        }
    }
    vec![]
}

/// Words that mean nothing much alone.
pub(crate) fn is_empty_word(idx: &Index, id: u32) -> bool {
    idx.rec(id).is_none_or(|r| {
        r.pos & (PRON | CONJ | NEG | PREP | POSTP) != 0
            || matches!(r.lemma, "olla" | "jokin" | "joku")
    })
}
/// Lemmas a word can be a form of; none if it is an empty word.
fn lemmas(idx: &Index, word: &str) -> HashSet<String> {
    let ids: Vec<u32> = analyse(idx, word).into_iter().map(|a| a.id).collect();
    if ids.iter().any(|&id| is_empty_word(idx, id)) {
        return HashSet::new();
    }
    ids.into_iter()
        .filter_map(|id| idx.rec(id))
        .map(|r| norm(r.lemma))
        .collect()
}

/// "piilottaa tai vaieta (kuv.), unohtaa" -> piilottaa | vaieta | unohtaa
fn clauses(idx: &Index, gloss: &str) -> Vec<Clause> {
    let mut plain = String::new();
    let mut depth = 0;
    for c in gloss.chars() {
        match c {
            '(' => depth += 1,
            ')' => depth -= 1,
            c if depth <= 0 => plain.push(c),
            _ => {}
        }
    }
    for w in [" tai ", " eli ", " ja "] {
        plain = plain.replace(w, ",");
    }
    let mut out = Vec::new();
    for c in plain.split([',', ';', '.', ':', '/']) {
        let words = tokens(c);
        // an explanation of when to say it, not of what it means
        if words.iter().any(|w| {
            matches!(
                w.as_str(),
                "sanotaan" | "käytetään" | "joka" | "jossa" | "jota" | "kun"
            )
        }) {
            continue;
        }
        let words: Vec<_> = words
            .into_iter()
            .map(|w| (lemmas(idx, &w), w))
            .filter(|(l, _)| !l.is_empty())
            .collect();
        if (1..=MAX_CLAUSE).contains(&words.len()) {
            out.push(Clause {
                headed: words[0].0.contains(&words[0].1),
                words: words.into_iter().map(|w| w.0).collect(),
            });
        }
    }
    out
}

/// Byte ranges of the words.
pub(crate) fn words(text: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut start = None;
    for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
        match (start, c.is_alphabetic() || c == '-') {
            (None, true) if c != '-' => start = Some(i),
            (Some(a), false) => {
                out.push((a, a + text[a..i].trim_end_matches('-').len()));
                start = None;
            }
            _ => {}
        }
    }
    out
}

pub(crate) fn match_case(original: &str, new: &str) -> String {
    let caps = original.chars().filter(|c| c.is_alphabetic()).count() > 1
        && original.chars().all(|c| !c.is_lowercase());
    if caps {
        return new.to_uppercase();
    }
    let mut c = new.chars();
    match c.next() {
        Some(f) if original.starts_with(char::is_uppercase) => f.to_uppercase().chain(c).collect(),
        _ => new.to_string(),
    }
}

impl Thesaurus {
    pub fn new(idx: &Index, senses: &Senses) -> Thesaurus {
        let mut t = Thesaurus {
            synonyms: HashMap::new(),
            sayings: Vec::new(),
            meaning: HashMap::new(),
            of_word: HashMap::new(),
        };
        let mut seen: HashMap<String, usize> = HashMap::new();
        let mut reverse: Vec<(u32, String)> = Vec::new();
        for id in 0..idx.len() as u32 {
            let lemma = idx.rec(id).map_or("", |r| r.lemma);
            for w in senses.get(id as usize) {
                for (_, list) in w.related.iter().filter(|(name, _)| name == "Synonyymit") {
                    for s in list {
                        let s = s.trim();
                        if s.is_empty() || s.contains([':', '&', '(', '[', '{', '/', '~']) {
                            continue;
                        }
                        t.synonyms.entry(id).or_default().push(s.to_string());
                        reverse.extend(idx.by_lemma(s).into_iter().map(|o| (o, lemma.to_string())));
                    }
                }
                for i in w.idioms.into_iter().filter(|i| !i.phrase.contains('~')) {
                    let at = *seen.entry(norm(&i.phrase)).or_insert_with(|| {
                        let at = t.sayings.len();
                        let clauses = clauses(idx, &i.gloss);
                        for (k, c) in clauses.iter().enumerate() {
                            for l in c.words.iter().flatten() {
                                t.meaning.entry(l.clone()).or_default().push((at, k));
                            }
                        }
                        t.sayings.push(Saying {
                            phrase: i.phrase,
                            gloss: i.gloss,
                            lemma: lemma.to_string(),
                            clauses,
                        });
                        at
                    });
                    let of = t.of_word.entry(norm(lemma)).or_default();
                    if !of.contains(&at) {
                        of.push(at);
                    }
                }
            }
        }
        for (id, s) in reverse {
            t.synonyms.entry(id).or_default().push(s);
        }
        t
    }

    /// The forms of `synonym` that can stand where a word of part of speech `pos` was.
    pub(crate) fn inflect(
        &self,
        idx: &Index,
        synonym: &str,
        pos: u16,
        a: &Analysis,
    ) -> Vec<String> {
        // a compound the dictionary lacks inflects like its last part
        let (pre, ids) = match idx.by_lemma(synonym) {
            ids if !ids.is_empty() => (String::new(), ids),
            _ => {
                let Some(last) = idx.parts_of_unknown(synonym).and_then(|mut p| p.pop()) else {
                    return vec![];
                };
                match synonym.strip_suffix(last.lemma.as_str()) {
                    Some(pre) => (pre.to_string(), idx.by_lemma(&last.lemma)),
                    None => return vec![],
                }
            }
        };
        let mut out: Vec<String> = Vec::new();
        for id in ids {
            let Some(r) = idx.rec(id) else { continue };
            if r.pos != 0 && pos != 0 && r.pos & pos == 0 {
                continue;
            }
            let all = all_forms(idx, id);
            for tag in &a.tags {
                let form = all.iter().find(|(t, _)| t == tag);
                let Some(s) = form.and_then(|(t, f)| spell(&all, *t, f, a.endings)) else {
                    continue;
                };
                let s = format!("{pre}{s}");
                if out.len() < 3 && !out.contains(&s) {
                    out.push(s);
                }
            }
        }
        out
    }

    fn readings(&self, idx: &Index, senses: &Senses, word: &str) -> Vec<Reading> {
        let mut out: Vec<Reading> = Vec::new();
        for a in analyse(idx, word) {
            if is_empty_word(idx, a.id) {
                continue;
            }
            let Some(r) = idx.rec(a.id) else { continue };
            let mut synonyms: Vec<Synonym> = Vec::new();
            for s in self.synonyms.get(&a.id).into_iter().flatten() {
                if norm(s) == norm(r.lemma) || synonyms.iter().any(|x| x.lemma == *s) {
                    continue;
                }
                let forms: Vec<String> = self
                    .inflect(idx, s, r.pos, &a)
                    .into_iter()
                    .filter(|f| norm(f) != norm(word))
                    .map(|f| match_case(word, &f))
                    .collect();
                if !forms.is_empty() {
                    let first = idx
                        .by_lemma(s)
                        .into_iter()
                        .flat_map(|id| senses.get(id as usize))
                        .flat_map(|w| w.senses)
                        .find(|d| d.kind == "def" && !d.text.is_empty());
                    synonyms.push(Synonym {
                        lemma: s.clone(),
                        forms,
                        register: first.map_or(vec![], |d| d.register),
                    });
                }
            }
            synonyms.sort_by_key(|s| !s.register.is_empty());
            synonyms.truncate(MAX_SYNONYMS);
            let def = senses
                .get(a.id as usize)
                .into_iter()
                .flat_map(|w| w.senses)
                .find(|s| s.kind == "def" && !s.text.is_empty())
                .map_or(String::new(), |s| s.text);
            // homonyms that differ in nothing shown are one
            if out
                .iter()
                .any(|o| o.lemma == r.lemma && o.def == def && o.synonyms == synonyms)
            {
                continue;
            }
            out.push(Reading {
                lemma: r.lemma.to_string(),
                def,
                synonyms,
            });
        }
        out.sort_by_key(|r| r.synonyms.is_empty());
        out
    }

    /// Sayings whose explanation is what the sentence says, with this word in it; the best first.
    fn meaning_of(&self, word: &HashSet<String>, sentence: &[HashSet<String>]) -> Vec<usize> {
        let mut found: Vec<(usize, usize, usize)> = Vec::new(); // words missing, words, saying
        for &(i, k) in word.iter().filter_map(|l| self.meaning.get(l)).flatten() {
            let Clause { words, headed } = &self.sayings[i].clauses[k];
            let said = |c: &HashSet<String>| sentence.iter().any(|s| !s.is_disjoint(c));
            let missing = words.iter().filter(|c| !said(c)).count();
            let close = missing == 1 && words.len() == 2 && *headed && !words[0].is_disjoint(word);
            if missing == 0 || close {
                found.push((missing, usize::MAX - words.len(), i));
            }
        }
        found.sort_unstable();
        let mut seen = HashSet::new();
        found.retain(|f| seen.insert(f.2));
        found.into_iter().take(MAX_IDIOMS).map(|f| f.2).collect()
    }

    pub fn marks(&self, idx: &Index, senses: &Senses, text: &str) -> Vec<Mark> {
        let mut out = Vec::new();
        let mut cache: HashMap<&str, (bool, HashSet<String>)> = HashMap::new();
        let (mut at, mut at16) = (0, 0);
        for sentence in text.split_inclusive(['.', '!', '?', '\n']) {
            let spans = words(sentence);
            for &(a, b) in &spans {
                let w = &sentence[a..b];
                cache.entry(w).or_insert_with(|| {
                    let r = self.readings(idx, senses, w);
                    (r.iter().any(|r| !r.synonyms.is_empty()), lemmas(idx, w))
                });
            }
            let bags: Vec<_> = spans
                .iter()
                .map(|&(a, b)| cache[&sentence[a..b]].1.clone())
                .collect();
            let from = at;
            for (&(a, b), bag) in spans.iter().zip(&bags) {
                let w = &sentence[a..b];
                let synonyms = cache[w].0;
                let idioms = !self.meaning_of(bag, &bags).is_empty();
                at16 += text[at..from + a].encode_utf16().count();
                let start = at16;
                at16 += w.encode_utf16().count();
                at = from + b;
                if synonyms || idioms {
                    out.push(Mark {
                        start,
                        end: at16,
                        synonyms,
                        idioms,
                    });
                }
            }
            let end = from + sentence.len();
            at16 += text[at..end].encode_utf16().count();
            at = end;
        }
        out
    }

    pub fn suggest(
        &self,
        idx: &Index,
        senses: &Senses,
        examples: &Examples,
        sentence: &str,
        word: &str,
    ) -> Suggestions {
        let bags: Vec<_> = words(sentence)
            .iter()
            .map(|&(a, b)| lemmas(idx, &sentence[a..b]))
            .collect();
        let own = lemmas(idx, word);
        let hit = |i: usize| {
            let s = &self.sayings[i];
            IdiomHit {
                phrase: s.phrase.clone(),
                gloss: s.gloss.clone(),
                lemma: s.lemma.clone(),
            }
        };
        let readings = self.readings(idx, senses, word);
        let meant = self.meaning_of(&own, &bags);
        let mut names: Vec<String> = readings.iter().map(|r| norm(&r.lemma)).collect();
        let mut seen = HashSet::new();
        names.retain(|n| seen.insert(n.clone()));
        let mut sayings: Vec<usize> = Vec::new();
        for &i in names.iter().filter_map(|n| self.of_word.get(n)).flatten() {
            if sayings.len() < MAX_IDIOMS && !meant.contains(&i) && !sayings.contains(&i) {
                sayings.push(i);
            }
        }
        // the examples that share most words with the sentence
        let around: HashSet<&String> = bags
            .iter()
            .flatten()
            .filter(|l| !own.contains(*l))
            .collect();
        let mut xs: Vec<_> = names
            .iter()
            .flat_map(|n| examples.get(n))
            .map(|x| {
                let common = tokens(&x.text)
                    .iter()
                    .filter(|w| lemmas(idx, w).iter().any(|l| around.contains(l)))
                    .count();
                (std::cmp::Reverse(common), x)
            })
            .collect();
        xs.sort_by_key(|x| x.0);
        Suggestions {
            readings,
            idioms: meant.into_iter().map(hit).collect(),
            sayings: sayings.into_iter().map(hit).collect(),
            examples: xs
                .into_iter()
                .take(MAX_EXAMPLES)
                .map(|(_, x)| ExampleHit {
                    text: x.text.clone(),
                    source: x.source.clone(),
                    url: x.url.clone(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set_up(name: &str) -> (Index, Senses, Thesaurus) {
        let dir = std::env::temp_dir().join(format!("sana-rewrite-{name}-{}", std::process::id()));
        crate::build(
            "asunto\t\tsubstantiivi\t1*J\n\
             katu\t\tsubstantiivi\t1*F\n\
             häpeä\t\tsubstantiivi\t12\n\
             kertoa\t\tverbi\t52*K\n\
             koti\t\tsubstantiivi\t5*F\n\
             kylä\t\tsubstantiivi\t10\n\
             sanoa\t\tverbi\t52\n\
             talo\t\tsubstantiivi\t1\n\
             valehdella\t\tverbi\t67*F\n",
            &dir,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        let jsonl = dir.join("w.jsonl");
        std::fs::write(
            &jsonl,
            r#"{"word":"talo","senses":[],"related":[["Synonyymit",["katu","kylä","Luokka:Talot"]]]}
{"word":"sanoa","senses":[],"related":[["Synonyymit",["kertoa","talo"]]]}
{"word":"katu","senses":[],"idioms":[{"phrase":"puhua palturia","gloss":"(ark.) valehdella"}]}
"#,
        )
        .unwrap();
        crate::senses::build(&[jsonl.as_path()], &idx, &dir).unwrap();
        let senses = Senses::open(&dir).unwrap();
        let t = Thesaurus::new(&idx, &senses);
        (idx, senses, t)
    }

    #[test]
    fn synonyms_take_the_form_of_the_original() {
        let (idx, senses, t) = set_up("forms");
        let first = |w: &str| -> Vec<String> {
            let r = t.readings(&idx, &senses, w);
            r.into_iter()
                .flat_map(|r| r.synonyms)
                .map(|s| s.forms.join("/"))
                .collect()
        };
        assert_eq!(first("talossa"), ["kadussa", "kylässä"]);
        assert_eq!(first("Talossa"), ["Kadussa", "Kylässä"]);
        assert_eq!(first("TALO"), ["KATU", "KYLÄ"]);
        assert_eq!(first("talossani"), ["kadussani", "kylässäni"]);
        assert_eq!(first("taloni"), ["katuni", "kyläni"]);
        assert_eq!(first("talossaan"), ["kadussaan", "kylässään"]);
        assert_eq!(first("taloonsa"), ["katuunsa", "kyläänsä"]);
        assert_eq!(first("talolleen"), ["kadulleen", "kylälleen"]);
        assert_eq!(first("talossako"), ["kadussako", "kylässäkö"]);
        assert_eq!(first("talossanikin"), ["kadussanikin", "kylässänikin"]);
        // a noun is no synonym for a verb
        assert_eq!(first("sanoi"), ["kertoi"]);
        assert_eq!(first("sanoneet"), ["kertoneet"]);
        // and the other way round
        assert_eq!(first("kylässä"), ["talossa"]);
    }

    #[test]
    fn marks_count_like_javascript() {
        let (idx, senses, t) = set_up("marks");
        let m = t.marks(&idx, &senses, "😀 Talo. Älä\nvalehtele! Talo");
        let mark = |start, end, synonyms| Mark {
            start,
            end,
            synonyms,
            idioms: !synonyms,
        };
        assert_eq!(
            m,
            [mark(3, 7, true), mark(13, 22, false), mark(24, 28, true)]
        );
    }
}
