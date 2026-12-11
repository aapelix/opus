//! Every example sentence and idiom of the dictionary in one searchable list.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    hash::{DefaultHasher, Hash, Hasher},
};

use crate::{Index, harvest::Examples, norm, senses::Senses, wsd::tokens};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Idiom,
    Proverb,
    Kivi,
    Wiktionary,
    Parliament,
    Law,
    Wikipedia,
}
impl Kind {
    /// In the order the list is in when sorted by source.
    pub const ALL: [Kind; 7] = [
        Kind::Idiom,
        Kind::Proverb,
        Kind::Kivi,
        Kind::Wiktionary,
        Kind::Parliament,
        Kind::Law,
        Kind::Wikipedia,
    ];
    fn of_source(s: &str) -> Kind {
        match s {
            s if s.starts_with("Aleksis Kivi") => Kind::Kivi,
            s if s.starts_with("Elias Lönnrot") || s.starts_with("Raamattu 1776") => Kind::Proverb,
            s if s.starts_with("Eduskun") => Kind::Parliament,
            s if s.starts_with("Finlex") => Kind::Law,
            _ => Kind::Wikipedia,
        }
    }
    fn dated(self) -> bool {
        self != Kind::Wikipedia // a year there is part of an article's title
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sort {
    Source,
    Alphabet,
    Shortest,
    Longest,
    Newest,
    Oldest,
}

/// Something Wiktionary gave; corpus sentences stay in `Examples`.
struct Own {
    text: String,
    gloss: String,
    en: String,
    source: String,
    lemma: String,
}
enum At {
    Own(u32),
    Corpus(u32),
}
struct Item {
    kind: Kind,
    at: At,
}

pub struct Found<'a> {
    pub kind: Kind,
    /// with `**` around the words searched for
    pub text: String,
    pub gloss: &'a str,
    /// English explanation
    pub en: &'a str,
    pub source: &'a str,
    pub url: Option<&'a str>,
    pub original: Option<&'a str>,
    /// the dictionary word it is an example of
    pub lemma: &'a str,
}
pub struct Page<'a> {
    pub items: Vec<Found<'a>>,
    /// how many there are in all, of the kind asked for
    pub total: usize,
    /// matches of each kind, in the order of `Kind::ALL`
    pub counts: [usize; 7],
}

pub struct Browse {
    items: Vec<Item>,
    own: Vec<Own>,
    /// sorted words and where the items each occurs in start in `postings`
    words: Vec<(Box<str>, u32)>,
    postings: Vec<u32>,
    alphabet: Vec<u32>,
    length: Vec<u32>,
    newest: Vec<u32>,
    oldest: Vec<u32>,
}

struct Set(Vec<u64>);
impl Set {
    fn empty(n: usize) -> Set {
        Set(vec![0; n.div_ceil(64)])
    }
    fn add(&mut self, i: u32) {
        self.0[i as usize / 64] |= 1 << (i % 64);
    }
    fn has(&self, i: u32) -> bool {
        self.0[i as usize / 64] >> (i % 64) & 1 == 1
    }
}

fn plain(s: &str) -> String {
    s.replace("**", "")
}

/// yyyymmdd of the date or year in a source, 0 if there is none.
fn date(source: &str) -> u32 {
    let full = source.split([' ', '(', ')', ',']).find_map(|w| {
        let mut p = w.split('.').map(|x| x.parse::<u32>().ok());
        match (p.next()??, p.next()??, p.next()??) {
            (d @ 1..=31, m @ 1..=12, y @ 1500..=2100) => Some(y * 10000 + m * 100 + d),
            _ => None,
        }
    });
    let year = || {
        source
            .split(|c: char| !c.is_ascii_digit())
            .filter(|w| w.len() == 4)
            .filter_map(|w| w.parse::<u32>().ok())
            .rfind(|y| (1500..=2100).contains(y))
    };
    full.or_else(|| year().map(|y| y * 10000)).unwrap_or(0)
}

/// Finnish alphabetical order: å, ä and ö come last, in that order.
fn collate(s: &str) -> String {
    s.chars()
        .skip_while(|c| !c.is_alphanumeric())
        .take(40)
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'å' => '{',
            'ä' => '|',
            'ö' => '}',
            c => c,
        })
        .collect()
}

enum Term {
    /// any of these forms
    Word(BTreeSet<String>),
    /// `sana*`
    Prefix(String),
    /// `"sana sana"`, lower case
    Phrase(String),
}
impl Term {
    fn matches(&self, word: &str) -> bool {
        match self {
            Term::Word(f) => f.contains(word),
            Term::Prefix(p) => word.starts_with(p.as_str()),
            Term::Phrase(p) => tokens(p).iter().any(|t| t == word),
        }
    }
}

/// Words are looked for in all their inflected forms; quotes ask for exactly that.
fn parse_query(idx: &Index, q: &str) -> Vec<Term> {
    let q: String = q.replace(['”', '“', '»'], "\"").chars().take(200).collect();
    let mut out = Vec::new();
    for (i, piece) in q.split('"').enumerate() {
        if i % 2 == 1 {
            if !tokens(piece).is_empty() {
                out.push(Term::Phrase(norm(piece)));
            }
            continue;
        }
        for w in piece.split_whitespace() {
            let stem = w.strip_suffix('*');
            for t in tokens(w) {
                if stem.is_some() {
                    out.push(Term::Prefix(t));
                    continue;
                }
                let mut forms = BTreeSet::from([t.clone()]);
                for id in idx.lookup(&t) {
                    if let Some((_, fs)) = idx.paradigm(id) {
                        forms.extend(fs.iter().map(|(_, f)| norm(f)));
                    }
                }
                out.push(Term::Word(forms));
            }
        }
    }
    out.truncate(8);
    out
}

fn mark(text: &str, terms: &[Term]) -> String {
    let mut out = String::with_capacity(text.len() + 8);
    let mut rest = text;
    let part = |c: char| c.is_alphabetic() || c == '-';
    while let Some(a) = rest.find(part) {
        let b = rest[a..].find(|c| !part(c)).map_or(rest.len(), |n| a + n);
        out.push_str(&rest[..a]);
        let w = &rest[a..b];
        let hit = tokens(w).iter().any(|t| terms.iter().any(|q| q.matches(t)));
        out.push_str(&if hit {
            format!("**{w}**")
        } else {
            w.to_string()
        });
        rest = &rest[b..];
    }
    out + rest
}

impl Browse {
    pub fn new(idx: &Index, senses: &Senses, examples: &Examples) -> Browse {
        let mut by_kind: [Vec<At>; 7] = Default::default();
        let mut own: Vec<Own> = Vec::new();
        let mut idioms: HashMap<String, usize> = HashMap::new();
        // the same sentence is an example of many words
        let mut seen = std::collections::HashSet::new();
        let mut fresh = |text: &str| {
            let mut h = DefaultHasher::new();
            norm(text).hash(&mut h);
            seen.insert(h.finish())
        };
        for id in 0..idx.len() {
            let wikt = senses.get(id);
            if wikt.is_empty() {
                continue;
            }
            let lemma = idx.rec(id as u32).map_or("", |r| r.lemma);
            let mut example = |text: &str, source: &str| {
                let text = plain(text);
                if fresh(&text) {
                    by_kind[Kind::Wiktionary as usize].push(At::Own(own.len() as u32));
                    own.push(Own {
                        text,
                        gloss: String::new(),
                        en: String::new(),
                        source: source.to_string(),
                        lemma: lemma.to_string(),
                    });
                }
            };
            for w in &wikt {
                for x in w.senses.iter().flat_map(|s| &s.examples) {
                    example(&x.text, &x.source);
                }
                let of_idioms = w.idioms.iter().flat_map(|i| &i.examples);
                for x in of_idioms.chain(&w.quotes) {
                    example(&x.text, x.source.as_deref().unwrap_or(""));
                }
            }
            for i in wikt.iter().flat_map(|w| &w.idioms) {
                let at = *idioms.entry(norm(&i.phrase)).or_insert_with(|| {
                    let kind = if i.proverb { Kind::Proverb } else { Kind::Idiom };
                    by_kind[kind as usize].push(At::Own(own.len() as u32));
                    own.push(Own {
                        text: i.phrase.clone(),
                        gloss: String::new(),
                        en: i.en.clone(),
                        source: match i.source {
                            Some(_) => "Englanninkielinen Wikisanakirja".to_string(),
                            None => String::new(),
                        },
                        lemma: lemma.to_string(),
                    });
                    own.len() - 1
                });
                if own[at].gloss.is_empty() {
                    own[at].gloss = i.gloss.clone();
                }
            }
        }
        let said: std::collections::HashSet<_> = idioms.keys().map(|p| tokens(p)).collect();
        for (i, (_, x)) in examples.iter().enumerate() {
            let kind = Kind::of_source(&x.source);
            // proverbs Wiktionary has too
            if kind == Kind::Proverb && said.contains(&tokens(&plain(&x.text))) {
                continue;
            }
            if fresh(&plain(&x.text)) {
                by_kind[kind as usize].push(At::Corpus(i as u32));
            }
        }
        let items: Vec<Item> = Kind::ALL
            .into_iter()
            .zip(by_kind)
            .flat_map(|(kind, ats)| ats.into_iter().map(move |at| Item { kind, at }))
            .collect();

        let mut b = Browse {
            items,
            own,
            words: vec![],
            postings: vec![],
            alphabet: vec![],
            length: vec![],
            newest: vec![],
            oldest: vec![],
        };
        let mut words: BTreeMap<Box<str>, Vec<u32>> = BTreeMap::new();
        let (mut alpha, mut len, mut dates) = (Vec::new(), Vec::new(), Vec::new());
        for i in 0..b.items.len() as u32 {
            let f = b.item(i, examples);
            let text = plain(&f.text);
            for t in tokens(&text).into_iter().chain(tokens(f.gloss)) {
                let v = words.entry(t.into()).or_default();
                if v.last() != Some(&i) {
                    v.push(i);
                }
            }
            alpha.push(collate(&text));
            len.push(text.chars().count());
            dates.push(if f.kind.dated() { date(f.source) } else { 0 });
        }
        for (w, v) in words {
            b.words.push((w, b.postings.len() as u32));
            b.postings.extend(v);
        }
        let order = || (0..alpha.len() as u32).collect::<Vec<_>>();
        b.alphabet = order();
        b.alphabet
            .sort_by(|&x, &y| alpha[x as usize].cmp(&alpha[y as usize]));
        b.length = order();
        b.length.sort_by_key(|&i| len[i as usize]);
        // undated ones last either way
        b.newest = order();
        b.newest
            .sort_by_key(|&i| std::cmp::Reverse(dates[i as usize]));
        b.oldest = order();
        b.oldest.sort_by_key(|&i| dates[i as usize].wrapping_sub(1));
        b
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    fn item<'a>(&'a self, i: u32, examples: &'a Examples) -> Found<'a> {
        let it = &self.items[i as usize];
        match it.at {
            At::Own(k) => {
                let o = &self.own[k as usize];
                Found {
                    kind: it.kind,
                    text: o.text.clone(),
                    gloss: &o.gloss,
                    en: &o.en,
                    source: &o.source,
                    url: None,
                    original: None,
                    lemma: &o.lemma,
                }
            }
            At::Corpus(k) => {
                let (lemma, x) = examples.at(k as usize);
                Found {
                    kind: it.kind,
                    text: x.text.clone(),
                    gloss: "",
                    en: "",
                    source: &x.source,
                    url: x.url.as_deref(),
                    original: x.original.as_deref(),
                    lemma,
                }
            }
        }
    }

    fn postings(&self, w: usize) -> &[u32] {
        let end = self
            .words
            .get(w + 1)
            .map_or(self.postings.len(), |x| x.1 as usize);
        &self.postings[self.words[w].1 as usize..end]
    }
    fn add_word(&self, word: &str, set: &mut Set) {
        if let Ok(w) = self.words.binary_search_by(|x| (*x.0).cmp(word)) {
            self.postings(w).iter().for_each(|&i| set.add(i));
        }
    }

    fn matching(&self, terms: &[Term], examples: &Examples) -> Option<Set> {
        let mut all: Option<Set> = None;
        let mut and = |s: Set| match &mut all {
            Some(a) => a.0.iter_mut().zip(s.0).for_each(|(x, y)| *x &= y),
            None => all = Some(s),
        };
        for t in terms {
            let mut s = Set::empty(self.items.len());
            match t {
                Term::Word(forms) => forms.iter().for_each(|f| self.add_word(f, &mut s)),
                Term::Prefix(p) => {
                    let from = self.words.partition_point(|x| &*x.0 < p.as_str());
                    let hits = self.words[from..]
                        .iter()
                        .take_while(|x| x.0.starts_with(p.as_str()));
                    for w in from..from + hits.count() {
                        self.postings(w).iter().for_each(|&i| s.add(i));
                    }
                }
                Term::Phrase(p) => {
                    // all its words first, then the text itself
                    let words = tokens(p)
                        .into_iter()
                        .map(|t| Term::Word([t].into()))
                        .collect::<Vec<_>>();
                    let near = self.matching(&words, examples)?;
                    for i in (0..self.items.len() as u32).filter(|&i| near.has(i)) {
                        let f = self.item(i, examples);
                        if norm(&plain(&f.text)).contains(p) || norm(f.gloss).contains(p) {
                            s.add(i);
                        }
                    }
                }
            }
            and(s);
        }
        all
    }

    /// `kinds`: which to list; none for all of them.
    #[allow(clippy::too_many_arguments)]
    pub fn page<'a>(
        &'a self,
        idx: &Index,
        examples: &'a Examples,
        q: &str,
        kinds: &[Kind],
        sort: Sort,
        skip: usize,
        take: usize,
    ) -> Page<'a> {
        let terms = parse_query(idx, q);
        // a query with nothing to look for in it, such as "?", finds nothing
        let set = match terms.is_empty() && !q.trim().is_empty() {
            true => Some(Set::empty(self.items.len())),
            false => self.matching(&terms, examples),
        };
        let found = |i: &u32| set.as_ref().is_none_or(|s| s.has(*i));
        let mut counts = [0; 7];
        for i in (0..self.items.len() as u32).filter(found) {
            counts[self.items[i as usize].kind as usize] += 1;
        }
        let wanted = |i: &u32| {
            found(i) && (kinds.is_empty() || kinds.contains(&self.items[*i as usize].kind))
        };
        let list: Box<dyn Iterator<Item = u32>> = match sort {
            Sort::Source => Box::new(0..self.items.len() as u32),
            Sort::Alphabet => Box::new(self.alphabet.iter().copied()),
            Sort::Shortest => Box::new(self.length.iter().copied()),
            Sort::Longest => Box::new(self.length.iter().rev().copied()),
            Sort::Newest => Box::new(self.newest.iter().copied()),
            Sort::Oldest => Box::new(self.oldest.iter().copied()),
        };
        let items = list
            .filter(wanted)
            .skip(skip)
            .take(take)
            .map(|i| {
                let mut f = self.item(i, examples);
                f.text = mark(&plain(&f.text), &terms);
                f
            })
            .collect();
        Page {
            items,
            total: match kinds {
                [] => counts.iter().sum(),
                _ => kinds.iter().map(|&k| counts[k as usize]).sum(),
            },
            counts,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_dates() {
        assert_eq!(
            date("Eduskunnan täysistunto 24.10.2025 (PTK 102/2025 vp)"),
            20251024
        );
        assert_eq!(date("Aleksis Kivi: Seitsemän veljestä (1870)"), 18700000);
        assert_eq!(date("Ps. 25:3"), 0);
    }

    #[test]
    fn finds_inflected_forms_phrases_and_prefixes() {
        let dir = std::env::temp_dir().join(format!("sana-index-browse-{}", std::process::id()));
        crate::build("talo\t\tsubstantiivi\t1\nkissa\t\tsubstantiivi\t9\n", &dir).unwrap();
        std::fs::write(dir.join("w.jsonl"), r#"{"word":"talo","senses":[],"idioms":[{"phrase":"tulla taloksi","gloss":"asettua"}]}"#).unwrap();
        std::fs::write(
            dir.join("e.jsonl"),
            r#"{"lemma":"talo","text":"Kissa on **talossa**.","source":"Wikipedia: Kissa"}
{"lemma":"kissa","text":"**Kissa** on talossa.","source":"Wikipedia: Kissa"}
{"lemma":"kissa","text":"Iso **kissa** nukkui.","source":"Aleksis Kivi: X (1870)"}"#,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        crate::senses::build(&[dir.join("w.jsonl").as_path()], &idx, &dir).unwrap();
        let senses = Senses::open(&dir).unwrap();
        let ex = Examples::load(&dir.join("e.jsonl")).unwrap();
        let b = Browse::new(&idx, &senses, &ex);
        assert_eq!(b.len(), 3);
        let find = |q: &str, k: &[Kind]| -> Vec<String> {
            let p = b.page(&idx, &ex, q, k, Sort::Source, 0, 10);
            p.items.into_iter().map(|f| f.text).collect()
        };
        assert_eq!(
            find("talo", &[]),
            ["tulla **taloksi**", "Kissa on **talossa**."]
        );
        assert_eq!(find("kissa talo", &[]), ["**Kissa** on **talossa**."]);
        assert_eq!(find("\"talo\"", &[]).len(), 0);
        assert_eq!(find("\"kissa on\"", &[]), ["**Kissa** **on** talossa."]);
        assert_eq!(find("nuk*", &[]), ["Iso kissa **nukkui**."]);
        assert_eq!(find("asettua", &[]), ["tulla taloksi"]);
        assert_eq!(find("", &[Kind::Kivi]), ["Iso kissa nukkui."]);
        assert_eq!(find("?", &[]).len(), 0);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
