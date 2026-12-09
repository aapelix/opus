//! Rewrites a whole text with slang, dialect and idioms. Meant to be funny more than right.

use std::{
    collections::{HashMap, HashSet},
    ops::Range,
};

use serde::Serialize;

use crate::{
    Index,
    harvest::{Examples, is_verb},
    norm,
    parse::*,
    rewrite::{
        Analysis, Endings, Thesaurus, all_forms, analyse, analyse_possessive, is_empty_word,
        match_case, spell, words,
    },
    senses::{Sense, Senses},
    tell::Teller,
    wsd::tokens,
};

const IDIOM: u32 = 10;
const SLANG: u32 = 5;
const PLAIN: u32 = 1;
const MAX_OPTIONS: usize = 12;
/// With fewer options than this, further ones are looked for.
const FEW: usize = 3;

/// Too general to replace: they hold sentences together, and their slang means something else.
const KEEP: &[&str] = &[
    "olla",
    "voida",
    "saada",
    "tulla",
    "pitää",
    "täytyä",
    "alkaa",
    "jäädä",
    "kuulua",
    "tehdä",
    "ottaa",
    "antaa",
    "panna",
    "käydä",
    "mennä",
    "asettaa",
    "hyvin",
    "niin",
    "itse",
    "vain",
    "myös",
    "yksi",
    "kaksi",
    "kaikki",
    "moni",
    "muu",
    "sama",
    "ensimmäinen",
    "esimerkki",
];
/// Insults whose entries do not say they are insults.
const RUDE: &[&str] = &[
    "narttu",
    "ämmä",
    "akka",
    "huora",
    "lutka",
    "horo",
    "homo",
    "hintti",
    "neekeri",
    "ryssä",
    "mustalainen",
    "manne",
    "mutakuono",
    "vammainen",
    "mongoloidi",
    "retardi",
    "kana",
    "hurri",
    "suttura",
    "skitso",
    "syöpäinen",
    "vajakki",
    "uros",
    "sikiö",
];
/// Too far from what they are given as slang for.
const MISLEADING: &[&str] = &[
    "palveluspaikka",
    "savu",
    "päänsärky",
    "murre",
    "koukku",
    "hellapoliisi",
];
/// Words that stand for something to be filled in.
const SLOTS: &[&str] = &[
    "joku", "jokin", "jku", "jkin", "jk", "jnk", "jnkn", "jtk", "jstk", "jkn", "tms", "esim",
];

/// The verb of negation, which the tables do not inflect.
const NOT: &[&str] = &[
    "en",
    "et",
    "ei",
    "emme",
    "ette",
    "eivät",
    "enkä",
    "etkä",
    "eikä",
    "emmekä",
    "ettekä",
    "eivätkä",
    "älä",
    "älkää",
    "älköön",
    "älkäämme",
    "älkööt",
];

/// Verbs whose nominative is not an object.
const INTRANSITIVE: &[&str] = &[
    "olla",
    "tulla",
    "mennä",
    "nousta",
    "jäädä",
    "käydä",
    "alkaa",
    "lähteä",
    "päästä",
];

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Choice {
    pub text: String,
    /// how often to pick it, compared to the others
    pub weight: u32,
}
/// A stretch of the text, and what could be there instead.
#[derive(Serialize, Debug, Clone)]
pub struct Piece {
    pub text: String,
    pub options: Vec<Choice>,
}

enum Way {
    /// the first word inflects: "lasketella luikuria"
    Verb,
    /// the last word inflects, and adjectives with it: "heikompi astia"
    Noun,
    /// follows the word it is about: "hullu" + "kuin pullosta tullut"
    Simile,
    /// the second verb inflects: "juosta jolkottaa"
    Double,
    Fixed,
}
struct Idiom {
    phrase: Vec<String>,
    /// what has to follow the word for the idiom to mean the same
    then: Vec<String>,
    way: Way,
}

pub struct Funny {
    slang: HashMap<String, Vec<String>>,
    /// words explained with one word only, both ways round
    near: HashMap<String, Vec<String>>,
    idioms: HashMap<String, Vec<Idiom>>,
    /// first word -> the words after it, and what to say instead
    fixed: HashMap<String, Vec<(Vec<String>, String)>>,
    rude: HashSet<String>,
}

fn is_slot(idx: &Index, w: &str) -> bool {
    SLOTS.contains(&w)
        || w.starts_with("jokin")
        || w.starts_with("joku")
        || w.starts_with("jonk")
        || w.starts_with("jota")
        || w.starts_with("jost")
        || w.starts_with("joss")
        || w.starts_with("joll")
        || w.starts_with("jolt")
        || w.starts_with("johon")
        || w.starts_with("joksi")
        || idx
            .lookup(w)
            .iter()
            .any(|&id| idx.rec(id).is_some_and(|r| SLOTS.contains(&r.lemma)))
}
fn pos_of(idx: &Index, lemma: &str) -> u16 {
    idx.by_lemma(lemma)
        .into_iter()
        .filter_map(|id| idx.rec(id))
        .fold(0, |p, r| p | r.pos)
}
fn without_brackets(s: &str) -> String {
    let mut depth = 0;
    s.chars()
        .filter(|c| {
            depth += (*c == '(') as i32;
            let keep = depth <= 0;
            depth -= (*c == ')') as i32;
            keep
        })
        .collect()
}
fn explanations(gloss: &str) -> Vec<Vec<String>> {
    let plain = without_brackets(gloss)
        .replace(" tai ", ",")
        .replace(" eli ", ",");
    let mut out: Vec<Vec<String>> = plain
        .split([',', ';', '.', '/', ':'])
        // a question or an exclamation is not a part of a sentence
        .filter(|c| !c.contains(['!', '?']))
        .map(tokens)
        .filter(|w| !w.is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}
fn insulting(s: &Sense) -> bool {
    s.register
        .iter()
        .any(|r| r == "halventava" || r == "alatyyli")
}

fn idiom(idx: &Index, phrase: &str, about: &str, then: &[String]) -> Option<Idiom> {
    idiom_in(idx, phrase, about, then, 6)
}
fn idiom_in(
    idx: &Index,
    phrase: &str,
    about: &str,
    then: &[String],
    longest: usize,
) -> Option<Idiom> {
    if idx.by_lemma(about).is_empty() {
        return None;
    }
    let phrase = without_brackets(phrase);
    if phrase.contains(['[', '~', '/', ',', '!', '?', ':', '"', '.', '…']) {
        return None;
    }
    let mut phrase: Vec<String> = phrase.split_whitespace().map(str::to_string).collect();
    if !(1..=longest).contains(&phrase.len()) || phrase.iter().any(|w| is_slot(idx, &norm(w))) {
        return None;
    }
    if !phrase[0].chars().skip(1).any(char::is_uppercase) {
        phrase[0] = norm(&phrase[0]);
    }
    let (pos, first) = (pos_of(idx, about), pos_of(idx, &phrase[0]));
    let last = pos_of(idx, &phrase[phrase.len() - 1]);
    let way = if pos & VERB != 0 {
        (first & VERB != 0).then_some(Way::Verb)?
    } else if !then.is_empty() {
        return None;
    } else if phrase[0] == about && phrase.get(1).is_some_and(|w| w == "kuin") {
        Way::Simile
    } else if phrase.get(1).is_some_and(|w| w == "kuin") {
        return None;
    } else if pos == SUBST {
        (last & SUBST != 0 && first & VERB == 0).then_some(Way::Noun)?
    } else if pos == ADV {
        (first & (VERB | NEG) == 0 && phrase[0] != "ei").then_some(Way::Fixed)?
    } else {
        return None;
    };
    Some(Idiom {
        phrase,
        then: then.to_vec(),
        way,
    })
}

impl Funny {
    pub fn new(idx: &Index, senses: &Senses) -> Funny {
        let mut f = Funny {
            slang: HashMap::new(),
            near: HashMap::new(),
            idioms: HashMap::new(),
            fixed: HashMap::new(),
            rude: RUDE
                .iter()
                .chain(MISLEADING)
                .map(|s| s.to_string())
                .collect(),
        };
        let mut seen = HashSet::new();
        for id in 0..idx.len() as u32 {
            let lemma = idx.rec(id).map_or("", |r| r.lemma);
            for w in senses.get(id as usize) {
                let mut defs = w.senses.iter().filter(|s| s.kind == "def");
                if defs.next().is_some_and(insulting)
                    || defs.any(|s| s.register.iter().any(|r| r == "halventava"))
                {
                    f.rude.insert(norm(lemma));
                }
                for s in w.senses.iter().filter(|s| s.kind == "def" && !insulting(s)) {
                    let funny = [
                        "arkikieli",
                        "slangi",
                        "murre",
                        "leikkimielinen",
                        "ylätyyli",
                        "vanhentunut",
                    ];
                    if !s.register.iter().any(|r| funny.contains(&r.as_str())) {
                        if let [e] = &explanations(&s.text)[..]
                            && let [other] = &e[..]
                        {
                            let own = norm(lemma);
                            f.near.entry(own.clone()).or_default().push(other.clone());
                            f.near.entry(other.clone()).or_default().push(own);
                        }
                        continue;
                    }
                    for e in explanations(&s.text) {
                        if let [plain] = &e[..] {
                            let words = f.slang.entry(plain.clone()).or_default();
                            if !words.iter().any(|x| x == lemma) {
                                words.push(lemma.to_string());
                            }
                        }
                    }
                }
                for i in &w.idioms {
                    if !seen.insert(norm(&i.phrase))
                        || i.phrase == "tulla mieleen"
                        || i.gloss.contains("alatyyl")
                        || i.gloss.contains("halvent")
                    {
                        continue;
                    }
                    for e in explanations(&i.gloss) {
                        if e.len() > 3 || e.iter().any(|w| is_slot(idx, w)) {
                            continue;
                        }
                        let mut then = &e[1..];
                        // "kuunnella tarkasti" is near enough to "kuunnella"
                        if then.iter().all(|w| pos_of(idx, w) == ADV) {
                            then = &[];
                        }
                        if KEEP.contains(&e[0].as_str()) && then.is_empty() {
                            continue;
                        }
                        if let Some(x) = idiom(idx, &i.phrase, &e[0], then) {
                            f.idioms.entry(e[0].clone()).or_default().push(x);
                        }
                    }
                }
            }
        }
        for line in include_str!("idioms.txt").lines() {
            f.learn(idx, line);
        }
        f
    }

    /// A line of idioms.txt. False if there is nothing to be done with it.
    fn learn(&mut self, idx: &Index, line: &str) -> bool {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            return true;
        }
        if let Some(pair) = line.strip_prefix("~ ") {
            let phrase: Vec<String> = pair.split_whitespace().map(str::to_string).collect();
            if phrase.len() != 2 || phrase.iter().any(|w| pos_of(idx, w) & VERB == 0) {
                return false;
            }
            let about = phrase[0].clone();
            let (then, way) = (vec![], Way::Double);
            self.idioms
                .entry(about)
                .or_default()
                .push(Idiom { phrase, then, way });
            return true;
        }
        let Some((left, right)) = line.split_once(" | ") else {
            return false;
        };
        if let Some(left) = left.strip_prefix("= ") {
            // the negation of each person, and the possessive suffix that goes with it
            let persons = [
                ("en", Some("ni")),
                ("et", Some("si")),
                ("ei", None),
                ("emme", Some("mme")),
                ("ette", Some("nne")),
                ("eivät", None),
            ];
            let persons = if left.contains("EI3") {
                &persons[2..3]
            } else if left.contains("EI") {
                &persons[..]
            } else {
                &[("", None)]
            };
            for (ei, own) in persons {
                let left = left.replace("EI3", ei).replace("EI", ei);
                let mut words = left.split_whitespace().map(str::to_string);
                let first = words.next().unwrap_or_default();
                let mut right = right.replace("EI3", ei).replace("EI", ei);
                // "en näe nenääni pidemmälle"
                if let Some(own) = own {
                    let said: Vec<String> = right
                        .split(' ')
                        .map(|w| in_person(idx, w, own).unwrap_or_else(|| w.to_string()))
                        .collect();
                    right = said.join(" ");
                }
                self.fixed
                    .entry(first)
                    .or_default()
                    .push((words.collect(), right));
            }
            return true;
        }
        let left = tokens(left);
        let Some(i) = idiom_in(idx, right, &left[0], &left[1..], 9) else {
            return false;
        };
        self.idioms.entry(left[0].clone()).or_default().push(i);
        true
    }

    fn say(
        &self,
        t: &Thesaurus,
        idx: &Index,
        i: &Idiom,
        word: &str,
        about: &str,
        a: &Analysis,
        not: Option<&str>,
    ) -> Option<String> {
        let mut p = i.phrase.clone();
        match i.way {
            Way::Fixed => {}
            Way::Double => {
                let second = t.inflect(idx, &p[1], VERB, a).into_iter().next()?;
                // "istua nökötti", but not "istua nököttämään" or "istua nököttänyt"
                if personal(a.tags[0].0) {
                    p[1] = second;
                } else {
                    p = vec![second];
                }
            }
            Way::Simile => p[0] = norm(word),
            Way::Verb => {
                let verb = p[0].clone();
                p[0] = if verb == about {
                    norm(word)
                } else {
                    let f = t.inflect(idx, &verb, VERB, a).into_iter().next()?;
                    match f.as_str() {
                        "olee" => "on".to_string(),
                        "olevat" if a.tags[0].0 == "pres.3pl" => "ovat".to_string(),
                        _ => f,
                    }
                };
                // "heitti lusikan nurkkaan", "heitä lusikka nurkkaan", "ei heittänyt lusikkaa"
                if !INTRANSITIVE.contains(&verb.as_str()) {
                    let case = object_case(a.tags[0].0, not.is_some());
                    let nominal = |w: &String| {
                        analyse(idx, w).iter().any(|x| {
                            x.tags.iter().any(|t| t.0.starts_with("pcp"))
                                || idx.rec(x.id).is_some_and(|r| r.pos & (SUBST | ADJ) != 0)
                        })
                    };
                    // the object up to its noun, all in the new case, or none of it
                    let mut new = Vec::new();
                    for k in 1..p.len() {
                        let Some((f, noun, genitive)) = as_object(idx, &p[k], case) else {
                            break;
                        };
                        new.push(f);
                        if noun {
                            // "patologin pöydälle" is no object, but a genitive before a noun
                            if genitive && p.get(k + 1).is_some_and(nominal) {
                                new.clear();
                            }
                            break;
                        }
                    }
                    for (k, f) in new.into_iter().enumerate() {
                        p[k + 1] = f;
                    }
                }
                // "menettää päänsä ja rakastua": both verbs take the form
                for k in 2..p.len() {
                    if p[k - 1] == "ja" && pos_of(idx, &p[k]) & VERB != 0 {
                        p[k] = t.inflect(idx, &p[k], VERB, a).into_iter().next()?;
                    }
                }
                // "en auta" is of the first person, though "auta" alone is of the second
                // ("enkä" is "en" and "kä")
                let person = match not.map(|w| w.trim_end_matches("kä")) {
                    Some("en") => "1sg",
                    Some("et" | "älä") => "2sg",
                    Some("emme" | "älkäämme") => "1pl",
                    Some("ette" | "älkää") => "2pl",
                    Some(_) => "3",
                    None => a.tags[0].0.rsplit('.').next().unwrap_or(""),
                };
                let own = match person {
                    "1sg" => Some("ni"),
                    "2sg" => Some("si"),
                    "1pl" => Some("mme"),
                    "2pl" => Some("nne"),
                    _ => None,
                };
                if let Some(own) = own {
                    for w in &mut p[1..] {
                        if let Some(s) = in_person(idx, w, own) {
                            *w = s;
                        }
                    }
                }
            }
            Way::Noun => {
                let n = p.len() - 1;
                p[n] = t.inflect(idx, &p[n], SUBST, a).into_iter().next()?;
                let bare = Analysis {
                    id: a.id,
                    tags: a.tags.clone(),
                    endings: Endings::default(),
                };
                // from the noun leftwards, while they agree: "seitsemän päivän urakan"
                for w in p[..n].iter_mut().rev() {
                    match agree(t, idx, w, &bare) {
                        Some(f) => *w = f,
                        None => break,
                    }
                }
            }
        }
        Some(match_case(word, &p.join(" ")))
    }

    /// Adds a synonym to the options, if it will do.
    #[allow(clippy::too_many_arguments)]
    fn offer(
        &self,
        t: &Thesaurus,
        idx: &Index,
        lemma: &str,
        word: &str,
        pos: u16,
        a: &Analysis,
        synonym: &str,
        weight: u32,
        options: &mut Vec<Choice>,
    ) {
        if self.rude.contains(&norm(synonym))
            || synonym.chars().any(|c| c.is_uppercase() || c == '-')
            || norm(synonym).ends_with(lemma)
        {
            return;
        }
        if let Some(f) = t.inflect(idx, synonym, pos, a).into_iter().next()
            && norm(&f) != norm(word)
        {
            add(options, match_case(word, &f), weight);
        }
    }

    /// Places in the text that have something to say instead, in order.
    fn swaps(
        &self,
        t: &Thesaurus,
        idx: &Index,
        examples: &Examples,
        text: &str,
    ) -> Vec<(Range<usize>, Vec<Choice>)> {
        let mut out = Vec::new();
        let mut done = 0;
        let mut cache: HashMap<&str, Vec<Analysis>> = HashMap::new();
        let spans = words(text);
        for &(a, b) in &spans {
            cache
                .entry(&text[a..b])
                .or_insert_with(|| analyse(idx, &text[a..b]));
        }
        for (k, &(a, b)) in spans.iter().enumerate() {
            if a < done {
                continue; // in the idiom before
            }
            let word = &text[a..b];
            // a name
            let starts =
                k == 0 || text[spans[k - 1].1..a].contains(['.', '!', '?', '\n', ':', '"', '”']);
            if word.starts_with(char::is_uppercase)
                && !starts
                && word.chars().any(char::is_lowercase)
            {
                continue;
            }
            // whether the words after this are these; where they end
            let follows = |then: &[String]| -> Option<usize> {
                let next = spans.get(k + 1..k + 1 + then.len())?;
                let same = next
                    .iter()
                    .zip(then)
                    .all(|(s, w)| norm(&text[s.0..s.1]) == *w);
                let to = next.last().map_or(b, |s| s.1);
                (same && !text[a..to].contains(['.', ',', ';', '!', '?', '\n'])).then_some(to)
            };
            let mut end = b;
            let mut options: Vec<Choice> = Vec::new();
            for (then, instead) in self.fixed.get(&norm(word)).into_iter().flatten() {
                let Some(to) = follows(then).filter(|&to| to >= end) else {
                    continue;
                };
                if to > end {
                    options.clear();
                    end = to;
                }
                let mut s = match_case(word, instead);
                if text[to..].starts_with(',') || !text[to..].starts_with(' ') {
                    s = s.trim_end_matches(',').to_string();
                }
                add(&mut options, s, IDIOM);
            }
            let found = &cache[word];
            let Some((lemma, readings)) = to_be(&norm(word))
                .map(|tag| {
                    let a = Analysis {
                        id: 0,
                        tags: vec![(tag, "")],
                        endings: Endings::default(),
                    };
                    ("olla".to_string(), vec![a])
                })
                .or_else(|| likeliest(idx, examples, found))
            else {
                if !options.is_empty() {
                    out.push((a..end, options));
                    done = end;
                }
                continue;
            };
            let clause = clause_around(text, &spans, k);
            let at = |j: usize| &cache[&text[spans[j].0..spans[j].1]];
            let finite = clause.clone().filter(|&j| j != k).any(|j| {
                at(j).iter().any(|x| {
                    idx.rec(x.id).is_some_and(|r| r.pos & NEG != 0)
                        || x.tags.iter().all(|t| {
                            t.1.is_empty()
                                && ["pres.", "past.", "cond.", "pot.", "imp."]
                                    .iter()
                                    .any(|p| t.0.starts_with(p))
                        })
                })
            });
            // "merkitä vasat ja erottaa": the same form as the verb it is joined to
            let joined = k > clause.start
                && matches!(
                    norm(&text[spans[k - 1].0..spans[k - 1].1]).as_str(),
                    "ja" | "tai" | "sekä"
                )
                && (clause.start..k - 1).rev().find_map(|j| {
                    let verbs: Vec<_> = at(j)
                        .iter()
                        .filter(|x| idx.rec(x.id).is_some_and(|r| is_verb(&r)))
                        .collect();
                    (!verbs.is_empty()).then(|| verbs.iter().all(|x| x.tags == [("inf1", "")]))
                }) == Some(true);
            // "ei heittänyt": its object is in the partitive
            let not = (clause.start..k).rev().find_map(|j| {
                let w = norm(&text[spans[j].0..spans[j].1]);
                let neg = NOT.contains(&w.as_str())
                    || at(j)
                        .iter()
                        .any(|x| idx.rec(x.id).is_some_and(|r| r.pos & NEG != 0));
                neg.then_some(w)
            });
            let readings: Vec<Analysis> = readings
                .into_iter()
                .map(|r| settle(r, finite || joined))
                .collect();

            let predicate = spans.get(k + 1).is_none_or(|s| {
                let gap = &text[b..s.0];
                gap != " "
                    || matches!(
                        &text[s.0..s.1],
                        "ja" | "mutta" | "koska" | "kun" | "että" | "eikä" | "tai"
                    )
            });
            for i in self.idioms.get(&lemma).into_iter().flatten() {
                // "kuin" would come between an adjective and its noun
                if matches!(i.way, Way::Simile) && !predicate {
                    continue;
                }
                let Some(to) = follows(&i.then).filter(|&to| to >= end) else {
                    continue;
                };
                for r in &readings {
                    if let Some(s) = self.say(t, idx, i, word, &lemma, r, not.as_deref()) {
                        // more of the text explained is a better match
                        if to > end {
                            options.clear();
                            end = to;
                        }
                        add(&mut options, s, IDIOM);
                        break;
                    }
                }
            }
            if end == b && !KEEP.contains(&lemma.as_str()) {
                for r in &readings {
                    let pos = idx.rec(r.id).map_or(0, |r| r.pos);
                    // "viime vuonna": the synonym would have to agree, and there is no telling how
                    if pos & ADJ != 0 && all_forms(idx, r.id).len() < 2 {
                        continue;
                    }
                    let slang = self
                        .slang
                        .get(&lemma)
                        .into_iter()
                        .flatten()
                        .map(|s| (s, SLANG));
                    let plain = t
                        .synonyms
                        .get(&r.id)
                        .into_iter()
                        .flatten()
                        .map(|s| (s, PLAIN));
                    let near = self
                        .near
                        .get(&lemma)
                        .into_iter()
                        .flatten()
                        .map(|s| (s, PLAIN));
                    for (s, weight) in slang.chain(plain).chain(near) {
                        self.offer(t, idx, &lemma, word, pos, r, s, weight, &mut options);
                    }
                    // rather something further off than the same thing every time
                    if options.len() < FEW {
                        for s in t
                            .synonyms
                            .get(&r.id)
                            .into_iter()
                            .flatten()
                            .chain(self.slang.get(&lemma).into_iter().flatten())
                        {
                            let of = idx.by_lemma(s);
                            let further = of.iter().filter_map(|id| t.synonyms.get(id)).flatten();
                            for x in further.chain(self.slang.get(&norm(s)).into_iter().flatten()) {
                                if options.len() < FEW {
                                    self.offer(
                                        t,
                                        idx,
                                        &lemma,
                                        word,
                                        pos,
                                        r,
                                        x,
                                        PLAIN,
                                        &mut options,
                                    );
                                }
                            }
                        }
                    }
                }
            }
            options.retain(|o| norm(&o.text) != norm(&text[a..end]));
            // a varied few rather than all of the first kind
            options.sort_by_key(|o| std::cmp::Reverse(o.weight));
            options.truncate(MAX_OPTIONS);
            if !options.is_empty() {
                out.push((a..end, options));
                done = end;
            }
        }
        out
    }

    /// The text told again. Put together, the pieces' first options are one way to tell it; `seed`
    /// decides the order things are told in.
    pub fn rewrite(
        &self,
        t: &Thesaurus,
        idx: &Index,
        examples: &Examples,
        text: &str,
        seed: u64,
    ) -> Vec<Piece> {
        let swaps = self.swaps(t, idx, examples, text);
        Teller::new(t, idx, examples, seed).tell(text, swaps)
    }
}

/// Person and tense of a form of "olla", which the tables do not have.
fn to_be(w: &str) -> Option<&'static str> {
    Some(match w {
        "olen" => "pres.1sg",
        "olet" => "pres.2sg",
        "on" => "pres.3sg",
        "olemme" => "pres.1pl",
        "olette" => "pres.2pl",
        "ovat" => "pres.3pl",
        "olin" => "past.1sg",
        "olit" => "past.2sg",
        "oli" => "past.3sg",
        "olimme" => "past.1pl",
        "olitte" => "past.2pl",
        "olivat" => "past.3pl",
        "olisin" => "cond.1sg",
        "olisit" => "cond.2sg",
        "olisi" => "cond.3sg",
        "olisimme" => "cond.1pl",
        "olisivat" => "cond.3pl",
        _ => return None,
    })
}

fn add(options: &mut Vec<Choice>, text: String, weight: u32) {
    if options.iter().all(|o| o.text != text) {
        options.push(Choice { text, weight });
    }
}

/// "päästään" -> "päästäni"
fn in_person(idx: &Index, w: &str, possessive: &'static str) -> Option<String> {
    // "nauroi katketakseen" -> "nauroin katketakseni"
    if let Some(verb) = w.strip_suffix("kseen")
        && analyse(idx, verb)
            .iter()
            .any(|a| a.tags.contains(&("inf1", "")))
    {
        return Some(format!("{verb}kse{possessive}"));
    }
    // "seinään" is into a wall, not his wall
    if analyse(idx, w)
        .iter()
        .any(|a| a.endings.possessive.is_none())
    {
        return None;
    }
    let a = analyse_possessive(idx, w, None)
        .into_iter()
        .find(|a| a.endings.possessive == Some("nsa"))?;
    let all = all_forms(idx, a.id);
    let (tag, form) = all.iter().find(|(t, _)| *t == a.tags[0])?;
    let endings = Endings {
        possessive: Some(possessive),
        ..a.endings
    };
    spell(&all, *tag, form, endings)
}

/// "heikompi" or "siunattu" in front of a noun, in the noun's form. None if it does not agree
/// with the noun: "Suomen kesä".
fn agree(t: &Thesaurus, idx: &Index, w: &str, a: &Analysis) -> Option<String> {
    let case = a.tags.first()?.0;
    let pos = pos_of(idx, w);
    if pos & (ADJ | PRON) != 0 {
        return t.inflect(idx, w, pos & (ADJ | PRON), a).into_iter().next();
    }
    if pos != 0 {
        return None;
    }
    let found = analyse(idx, w);
    // heikompi: the dictionary has it as a form of "heikko"
    if w.ends_with("mpi") && found.is_empty() && !idx.lookup(w).is_empty() {
        let spec = Spec {
            tn: 16,
            av: b'H',
            flags: 0,
        };
        let all = crate::forms::forms(&idx.tables, w, spec);
        return all.into_iter().find(|x| x.0 == case).map(|x| x.1);
    }
    // a participle: siunattu, siunatun
    for x in found {
        if let Some(pcp) = x
            .tags
            .iter()
            .find(|t| t.0.starts_with("pcp") && t.1 == "nom.sg")
        {
            let all = all_forms(idx, x.id);
            if let Some((_, f)) = all.iter().find(|(t, _)| t.0 == pcp.0 && t.1 == case) {
                return Some(f.clone());
            }
        }
    }
    None
}

/// A form of a person, in the active: "puhuin", "puhuisitte".
fn personal(tag: &str) -> bool {
    let finite = ["pres.", "past.", "cond.", "pot."]
        .iter()
        .any(|m| tag.starts_with(m));
    finite && !tag.ends_with("pass")
}

/// The case of a whole object after this form of a verb.
fn object_case(tag: &str, negated: bool) -> &'static str {
    // "kylmää pierua päästämätön", "kuvettaan kaivamatta"
    if negated || tag == "pcp.neg" || tag == "inf3.abe" {
        "par"
    } else if tag.contains("pass") || matches!(tag, "imp.2sg" | "imp.1pl" | "imp.2pl") {
        "nom"
    } else {
        "gen"
    }
}

const CASES: [&str; 6] = ["nom.sg", "gen.sg", "par.sg", "nom.pl", "gen.pl", "par.pl"];

/// A word of an idiom's object in `case`: "pitkä korsi", "pitkän korren" or "pitkää kortta". Also
/// whether it is the noun, after which the object ends, and whether it was only a genitive. None
/// if it is no part of an object.
fn as_object(idx: &Index, w: &str, case: &str) -> Option<(String, bool, bool)> {
    // a plural object is the same in the genitive: "ottaa jalat alleen", "otti jalat alleen"
    let to = |number: &str| {
        let c = if case == "gen" && number == "pl" {
            "nom"
        } else {
            case
        };
        CASES.into_iter().find(|t| *t == format!("{c}.{number}"))
    };
    // heikompi, heikomman: the tables do not have the comparatives
    for end in ["mpi", "mman", "mmän"] {
        if let Some(stem) = w.strip_suffix(end)
            && analyse(idx, w).is_empty()
            && !idx.lookup(w).is_empty()
        {
            let spec = Spec {
                tn: 16,
                av: b'H',
                flags: 0,
            };
            let all = crate::forms::forms(&idx.tables, &format!("{stem}mpi"), spec);
            let f = all.into_iter().find(|x| Some(x.0) == to("sg"))?;
            return Some((f.1, false, end != "mpi"));
        }
    }
    let found = analyse(idx, w);
    // "läpi sormien": not a hole
    if found.iter().any(|r| {
        idx.rec(r.id)
            .is_some_and(|r| r.pos & (ADV | PREP | POSTP) != 0)
    }) {
        return None;
    }
    // "kätensä" is as much a nominative as a genitive
    let tags = || {
        found
            .iter()
            .flat_map(|r| &r.tags)
            .map(|t| if t.1.is_empty() { t.0 } else { t.1 })
    };
    let genitive = tags().any(|t| t == "gen.sg") && !tags().any(|t| t.starts_with("nom."));
    for r in found {
        let Some(rec) = idx.rec(r.id) else { continue };
        for tag in &r.tags {
            let pcp = tag.0.starts_with("pcp");
            let form = if pcp { tag.1 } else { tag.0 };
            if !pcp && rec.pos & (SUBST | ADJ) == 0
                || !["nom.sg", "gen.sg", "nom.pl"].contains(&form)
            {
                continue;
            }
            let Some(new) = to(&form[4..]) else { continue };
            let new_tag = if pcp { (tag.0, new) } else { (new, "") };
            let all = all_forms(idx, r.id);
            let Some((_, f)) = all.iter().find(|(t, _)| *t == new_tag) else {
                continue;
            };
            let f = spell(&all, new_tag, f, r.endings)?;
            let noun = !pcp && rec.pos & ADJ == 0;
            return Some((f, noun, genitive));
        }
    }
    None
}

/// The words between the commas.
fn clause_around(text: &str, spans: &[(usize, usize)], k: usize) -> Range<usize> {
    let broken =
        |i: usize| text[spans[i].1..spans[i + 1].0].contains([',', '.', '!', '?', ';', ':', '\n']);
    let (mut from, mut to) = (k, k);
    while from > 0 && !broken(from - 1) {
        from -= 1;
    }
    while to + 1 < spans.len() && !broken(to) {
        to += 1;
    }
    from..to + 1
}

/// "antaa" is "gives" unless the clause has its verb already: then it is "to give".
fn settle(a: Analysis, has_finite: bool) -> Analysis {
    let mut tags = a.tags.clone();
    // "kävellen" is the potential only in old books
    tags.sort_by_key(|t| t.0.starts_with("pot."));
    if tags.contains(&("inf1", "")) && tags.contains(&("pres.3sg", "")) {
        tags.sort_by_key(|t| (t.0 == "inf1") != has_finite);
    }
    Analysis { tags, ..a }
}

/// What the word most probably is a form of: whatever the corpus has clearly more examples of.
fn likeliest(
    idx: &Index,
    examples: &Examples,
    found: &[Analysis],
) -> Option<(String, Vec<Analysis>)> {
    if found.iter().any(|a| is_empty_word(idx, a.id)) {
        return None;
    }
    // "nuorin" is not "nuorin silmin", "menestynein" not "menestynein askelin"
    // and "kävellen" not "kävellen (lienen kävellyt)": the potential is rare too
    let rare = |a: &Analysis| {
        a.tags
            .iter()
            .all(|t| t.0 == "ins.pl" || t.1 == "ins.pl" || t.0.starts_with("pot."))
    };
    let common: Vec<Analysis> = found.iter().filter(|a| !rare(a)).cloned().collect();
    if common.is_empty() {
        // more likely a superlative the tables do not have: "nuorin"
        return None;
    }
    let found = &common[..];
    let mut by: Vec<(usize, String)> = Vec::new();
    for r in found.iter().filter_map(|a| idx.rec(a.id)) {
        // "seisoi" is of "seisoa" and of "seistä", which are one verb
        let l = norm(r.lemma).replace("seistä", "seisoa");
        if by.iter().all(|x| x.1 != l) {
            by.push((examples.get(&l).len(), l));
        }
    }
    by.sort_by(|a, b| b.cmp(a));
    if by.len() > 1 && by[0].0 < 2 * by[1].0 + 1 {
        return None;
    }
    let lemma = by.into_iter().next()?.1;
    let of = |a: &&Analysis| {
        idx.rec(a.id)
            .is_some_and(|r| norm(r.lemma).replace("seistä", "seisoa") == lemma)
    };
    let mut readings: Vec<Analysis> = found.iter().filter(of).cloned().collect();
    readings.sort_by_key(|a| idx.rec(a.id).is_some_and(|r| !is_verb(&r)));
    Some((lemma, readings))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_with_slang_and_inflected_idioms() {
        let dir = std::env::temp_dir().join(format!("sana-funny-{}", std::process::id()));
        crate::build(
            "auto\t\tsubstantiivi\t1\n\
             hävetä\t\tverbi\t75*E\n\
             jolkottaa\t\tverbi\t53*C\n\
             juosta\t\tverbi\t70\n\
             kaara\t\tsubstantiivi\t9\n\
             korsi\t\tsubstantiivi\t28*K\n\
             lasketella\t\tverbi\t67*C\n\
             luikuri\t\tsubstantiivi\t6\n\
             onnistua\t\tverbi\t52\n\
             paljon\t\tadverbi\t99\n\
             pitkä\t\tadjektiivi\t10\n\
             rotisko\t\tsubstantiivi\t2\n\
             valehdella\t\tverbi\t67*F\n\
             vetää\t\tverbi\t53*F\n",
            &dir,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        let jsonl = dir.join("w.jsonl");
        std::fs::write(
            &jsonl,
            r#"{"word":"kaara","senses":[{"kind":"def","text":"(yl.) auto, ajoneuvo","register":["slangi"]}]}
{"word":"rotisko","senses":[{"kind":"def","text":"auto","register":["halventava"]}]}
{"word":"korsi","senses":[],"idioms":[{"phrase":"vetää pitkän korren","gloss":"onnistua"}]}
{"word":"luikuri","senses":[],"idioms":[{"phrase":"lasketella luikuria","gloss":"valehdella"},{"phrase":"lasketella auto","gloss":"hävetä"},{"phrase":"puhua jollekulle","gloss":"valehdella"}]}
"#,
        )
        .unwrap();
        crate::senses::build(&[jsonl.as_path()], &idx, &dir).unwrap();
        let senses = Senses::open(&dir).unwrap();
        let t = Thesaurus::new(&idx, &senses);
        let f = Funny::new(&idx, &senses);
        let text = "Valehtelin autostani! Virtasen Auto, valehtelimme. Hävettiin, häpeät.";
        let got = f.swaps(&t, &idx, &Examples::default(), text);
        let new: Vec<_> = got.iter().map(|p| p.1[0].text.as_str()).collect();
        assert_eq!(
            new,
            [
                "Laskettelin luikuria",
                "kaarastani",
                "laskettelimme luikuria",
                "Lasketeltiin auto",
                "laskettelet auton"
            ]
        );
        // "juosta jolkottaa" only where a person does it
        let text = "Juoksin. Lähdin juoksemaan.";
        let got = f.swaps(&t, &idx, &Examples::default(), text);
        let new: Vec<_> = got.iter().map(|p| p.1[0].text.as_str()).collect();
        assert_eq!(new, ["Juosta jolkotin", "jolkottamaan"]);
        // the object of an idiom in the case the verb wants
        let text = "Onnistuin. Onnistu! En onnistunut. Onnistuttiin.";
        let got = f.swaps(&t, &idx, &Examples::default(), text);
        let new: Vec<_> = got.iter().map(|p| p.1[0].text.as_str()).collect();
        assert_eq!(
            new,
            [
                "Vedin pitkän korren",
                "Vedä pitkä korsi",
                "vetänyt pitkää kortta",
                "Vedettiin pitkä korsi"
            ]
        );
        // no insults
        let mut all = got.iter().flat_map(|p| &p.1);
        assert!(all.all(|o| !norm(&o.text).contains("rotisko")));
    }

    #[test]
    #[ignore = "needs data/; lists the lines of idioms.txt that do nothing"]
    fn idioms_are_usable() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../data");
        let idx = Index::open(&dir).unwrap();
        let mut f = Funny::new(&idx, &Senses::open(&dir).unwrap());
        let bad: Vec<_> = include_str!("idioms.txt")
            .lines()
            .filter(|l| !f.learn(&idx, l))
            .collect();
        assert!(bad.is_empty(), "{bad:#?}");
    }
}

#[cfg(test)]
mod sweep {
    use super::*;
    #[test]
    #[ignore = "needs data/ and the harvest corpus"]
    fn unattested() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let dir = root.join("data");
        let idx = Index::open(&dir).unwrap();
        let senses = Senses::open(&dir).unwrap();
        let examples = Examples::load(&dir.join("examples.jsonl")).unwrap();
        let t = Thesaurus::new(&idx, &senses);
        let f = Funny::new(&idx, &senses);
        let corpus = root.join("scripts/harvest/all.clean.jsonl");
        let counts = crate::harmony::counts(&[&corpus]).unwrap();
        let text = std::fs::read_to_string(std::env::var("SWEEP").unwrap()).unwrap();
        if std::env::var("ALL").is_ok() {
            for line in text.lines() {
                for (r, opts) in f.swaps(&t, &idx, &examples, line) {
                    let o: Vec<_> = opts.iter().map(|c| c.text.as_str()).collect();
                    println!("{} => {}", &line[r], o.join(" | "));
                }
            }
            return;
        }
        let mut seen = HashSet::new();
        for line in text.lines() {
            for (r, opts) in f.swaps(&t, &idx, &examples, line) {
                for o in &opts {
                    for w in o.text.split(|c: char| !c.is_alphabetic() && c != '\'') {
                        let n = norm(w);
                        if n.chars().count() > 3
                            && !counts.contains_key(&n)
                            && seen.insert(n.clone())
                        {
                            // how common the word is in its other forms
                            let common: u32 = crate::rewrite::analyse(&idx, &n)
                                .iter()
                                .flat_map(|a| all_forms(&idx, a.id))
                                .map(|(_, f)| counts.get(&norm(&f)).copied().unwrap_or(0))
                                .sum();
                            println!("{common}\t{n}\t{}\t{}", &line[r.clone()], o.text);
                        }
                    }
                }
            }
        }
    }
}
