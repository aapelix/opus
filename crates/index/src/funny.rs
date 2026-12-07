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
            let persons = ["en", "et", "ei", "emme", "ette", "eivät"];
            let persons = if left.contains("EI") {
                &persons[..]
            } else {
                &[""]
            };
            for ei in persons {
                let left = left.replace("EI", ei);
                let mut words = left.split_whitespace().map(str::to_string);
                let first = words.next().unwrap_or_default();
                let way = (words.collect(), right.replace("EI", ei));
                self.fixed.entry(first).or_default().push(way);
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
    ) -> Option<String> {
        let mut p = i.phrase.clone();
        match i.way {
            Way::Fixed => {}
            Way::Double => p[1] = t.inflect(idx, &p[1], VERB, a).into_iter().next()?,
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
                // "heittää lusikka nurkkaan", but "heitti lusikan nurkkaan"
                if takes_genitive(a.tags[0].0) && !INTRANSITIVE.contains(&verb.as_str()) {
                    let gen_sg = Analysis {
                        id: a.id,
                        tags: vec![("gen.sg", "")],
                        endings: Endings::default(),
                    };
                    for w in &mut p[1..] {
                        let pos = pos_of(idx, w);
                        if pos & (SUBST | ADJ) == 0 || pos & (ADV | PREP | POSTP) != 0 {
                            break;
                        }
                        *w = t.inflect(idx, w, pos, &gen_sg).into_iter().next()?;
                        if pos & ADJ == 0 {
                            break;
                        }
                    }
                }
                let person = a.tags[0].0.rsplit('.').next().unwrap_or("");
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
                for w in &mut p[..n] {
                    if pos_of(idx, w) & ADJ != 0 {
                        *w = t.inflect(idx, w, ADJ, &bare).into_iter().next()?;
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
            let finite = clause.filter(|&j| j != k).any(|j| {
                cache[&text[spans[j].0..spans[j].1]].iter().any(|x| {
                    idx.rec(x.id).is_some_and(|r| r.pos & NEG != 0)
                        || x.tags.iter().all(|t| {
                            t.1.is_empty()
                                && ["pres.", "past.", "cond.", "pot."]
                                    .iter()
                                    .any(|p| t.0.starts_with(p))
                        })
                })
            });
            let readings: Vec<Analysis> = readings.into_iter().map(|r| settle(r, finite)).collect();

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
                    if let Some(s) = self.say(t, idx, i, word, &lemma, r) {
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

fn takes_genitive(tag: &str) -> bool {
    let personal = ["pres.", "past.", "cond.", "pot."]
        .iter()
        .any(|m| tag.starts_with(m));
    personal && !tag.ends_with("pass") || tag == "pcp.past.act"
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
    let mut by: Vec<(usize, String)> = Vec::new();
    for r in found.iter().filter_map(|a| idx.rec(a.id)) {
        let l = norm(r.lemma);
        if by.iter().all(|x| x.1 != l) {
            by.push((examples.get(&l).len(), l));
        }
    }
    by.sort_by(|a, b| b.cmp(a));
    if by.len() > 1 && by[0].0 < 2 * by[1].0 + 1 {
        return None;
    }
    let lemma = by.into_iter().next()?.1;
    let of = |a: &&Analysis| idx.rec(a.id).is_some_and(|r| norm(r.lemma) == lemma);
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
             kaara\t\tsubstantiivi\t9\n\
             lasketella\t\tverbi\t67*C\n\
             luikuri\t\tsubstantiivi\t6\n\
             paljon\t\tadverbi\t99\n\
             rotisko\t\tsubstantiivi\t2\n\
             valehdella\t\tverbi\t67*F\n",
            &dir,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        let jsonl = dir.join("w.jsonl");
        std::fs::write(
            &jsonl,
            r#"{"word":"kaara","senses":[{"kind":"def","text":"(yl.) auto, ajoneuvo","register":["slangi"]}]}
{"word":"rotisko","senses":[{"kind":"def","text":"auto","register":["halventava"]}]}
{"word":"luikuri","senses":[],"idioms":[{"phrase":"lasketella luikuria","gloss":"valehdella"},{"phrase":"lasketella auto","gloss":"hävetä"},{"phrase":"puhua jollekulle","gloss":"valehdella"}]}
"#,
        )
        .unwrap();
        crate::senses::build(&jsonl, &idx, &dir).unwrap();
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
