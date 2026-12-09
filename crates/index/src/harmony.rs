//! Learns which words take endings against their vowels: "toimenpide" is "toimenpiteessä", not
//! "toimenpiteessa". The answer is written to harmony.txt, which `forms::harmony_of` reads.

use std::{
    collections::HashMap,
    io::{BufRead, BufReader},
    path::Path,
};

use crate::{
    Index,
    forms::{forms_in, harmony_of, is_back},
    norm,
};

/// Times a way of writing must be seen, in how many forms at least, and how many times more often
/// than the other way.
const SEEN: u32 = 2;
const FORMS: u32 = 2;
const MORE: u32 = 3;

/// How often each word is written in sentences files of `{"text": ...}` lines.
pub fn counts(files: &[impl AsRef<Path>]) -> anyhow::Result<HashMap<String, u32>> {
    #[derive(serde::Deserialize)]
    struct Line {
        text: String,
    }
    let mut out: HashMap<String, u32> = HashMap::new();
    for f in files {
        for line in BufReader::new(std::fs::File::open(f)?).lines() {
            let Ok(l) = serde_json::from_str::<Line>(&line?) else {
                continue;
            };
            for w in l.text.split(|c: char| !c.is_alphabetic() && c != '\'') {
                if w.chars().count() > 3 {
                    *out.entry(w.to_lowercase()).or_default() += 1;
                }
            }
        }
    }
    Ok(out)
}

fn flip(c: char) -> char {
    match c {
        'a' => 'ä',
        'o' => 'ö',
        'u' => 'y',
        'ä' => 'a',
        'ö' => 'o',
        'y' => 'u',
        c => c,
    }
}

/// Words that are written the other way round than their vowels say: (word, back, seen so, seen
/// the other way).
pub fn learn(idx: &Index, counts: &HashMap<String, u32>) -> Vec<(String, bool, u32, u32)> {
    let mut out = Vec::new();
    let mut done = std::collections::HashSet::new();
    // back as far as the examples tell, which is not far
    let mut unseen: Vec<String> = Vec::new();
    for id in 0..idx.len() as u32 {
        let Some(r) = idx.rec(id) else { continue };
        // a compound goes by its last part, unless it only looks like one: "ravin" + "teli"
        let compound = r.cut > 0 && is_back(r.lemma) != harmony_of(&r.lemma[r.cut..]);
        let (pre, head) = if compound {
            r.lemma.split_at(r.cut)
        } else {
            ("", &r.lemma[r.cut..])
        };
        let key = format!("{pre}{head}");
        // abbreviations are said by their letters: "AD:tä"
        if head.chars().any(char::is_uppercase) || !done.insert(key.clone()) {
            continue;
        }
        let guess = if compound {
            harmony_of(head)
        } else {
            is_back(head)
        };
        // "mesikkä" shows its vowels itself
        if !guess && head.contains(['ä', 'ö']) {
            continue;
        }
        let (mut so, mut other, mut forms) = (0, 0, 0);
        for s in r.specs.iter().filter(|s| s.tn != 0 && s.tn < 99) {
            let whole = |b| {
                let f = forms_in(&idx.tables, head, *s, b);
                f.into_iter()
                    .map(|(t, f)| (t, format!("{pre}{f}")))
                    .collect::<Vec<_>>()
            };
            let (a, b) = (whole(guess), whole(!guess));
            for ((_, x), (_, y)) in a.iter().zip(&b) {
                // the other way must be nothing but the other vowels, and no word of its own:
                // "tyllä" is not "tylli"
                let only_vowels = x.chars().count() == y.chars().count()
                    && x.chars()
                        .zip(y.chars())
                        .all(|(c, d)| c == d || flip(c) == d);
                let own = |w: &str| idx.lookup(&norm(w)).iter().all(|&o| o == id);
                if x != y && only_vowels && own(y) {
                    so += counts.get(&norm(x)).copied().unwrap_or(0);
                    let n = counts.get(&norm(y)).copied().unwrap_or(0);
                    other += n;
                    forms += u32::from(n > 0);
                }
            }
        }
        if other >= SEEN && forms >= FORMS && other > MORE * so {
            out.push((key, !guess, other, so));
        } else if guess && so == 0 && !compound {
            unseen.push(key);
        }
    }
    // "punaviini" takes ä, so "palmuviini" does too, though it is too rare to tell
    let neutral = |w: &str| !w.contains(['a', 'o', 'u', 'ä', 'ö', 'y']);
    let tails: Vec<String> = out
        .iter()
        .filter(|w| !w.1)
        .filter_map(|(w, ..)| {
            let at = w.char_indices().map(|(i, _)| i).filter(|&i| i >= 3);
            // the longest that is a word after a word: puna + viini, not punav + iini
            at.map(|i| (&w[..i], &w[i..]))
                .find(|(x, t)| {
                    t.chars().count() >= 4
                        && neutral(t)
                        && !idx.by_lemma(t).is_empty()
                        && !idx.lookup(x).is_empty()
                })
                .map(|(_, t)| t.to_string())
        })
        .collect();
    for w in unseen {
        if let Some(t) = tails.iter().find(|t| w.ends_with(t.as_str())) {
            let front = &w[..w.len() - t.len()];
            if front.chars().count() >= 3 && !out.iter().any(|x| x.0 == w) {
                out.push((w, false, 0, 0));
            }
        }
    }
    out.sort();
    out
}
