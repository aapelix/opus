use crate::{Index, Rec, norm};
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::{fs::File, path::Path};

#[derive(Deserialize)]
struct Sent {
    text: String,
    source: String,
    kind: String,
    #[serde(default)]
    chair: bool,
    #[serde(default)]
    url: Option<String>,
}

const POLITICAL: &[&str] = &[
    "hallitus",
    "oppositio",
    "puolue",
    "ministeri",
    "pääministeri",
    "kansanedustaja",
    "vaali",
    "edustaja",
    "puhemies",
    "eduskunta",
    "perussuomalaiset",
    "kokoomus",
    "demari",
    "vihreät",
    "vasemmisto",
    "vasemmisto-oppositio",
];

const KEEP: usize = 4;
const RECOGNISED: f32 = 0.7;

fn tokens(s: &str) -> Vec<String> {
    s.split(|c: char| !(c.is_alphabetic() || c == '-'))
        .map(|w| w.trim_matches('-'))
        .filter(|w| !w.is_empty())
        .map(norm)
        .collect()
}

pub struct Stats {
    pub sentences: usize,
    pub finnish: usize,
    pub lemmas: usize,
    pub weak_only: usize,
}

pub fn run(idx: &Index, sentences: &Path, out: &Path) -> anyhow::Result<Stats> {
    let mut kept: Vec<(String, String, Option<String>)> = Vec::new(); // (text, source, url)
    let mut best: BTreeMap<String, Vec<(i32, usize, bool, String)>> = BTreeMap::new();
    let (mut seen, mut finnish) = (0, 0);

    for line in BufReader::new(File::open(sentences)?).lines() {
        let s: Sent = serde_json::from_str(&line?)?;
        seen += 1;
        let toks = tokens(&s.text);
        let mut known = 0;
        let mut lemmas: Vec<(String, bool, String)> = Vec::new();
        for (pos, t) in toks.iter().enumerate() {
            let mut ids = idx.lookup(t);
            let mut weak = false;
            let mut names_lemma = true;
            if ids.is_empty() {
                if let Some(found) = possessive_stems(t)
                    .iter()
                    .map(|st| idx.lookup(st))
                    .find(|f| !f.is_empty())
                {
                    ids = found;
                }
            }
            if ids.is_empty() {
                match idx.split_compound(t) {
                    Some(parts) => {
                        let head = parts.last().unwrap();
                        weak = true;
                        ids = idx.lookup(head);
                        ids.retain(|&i| {
                            idx.rec(i)
                                .map_or(false, |r| !is_verb(&r) && r.lemma.chars().count() >= 5)
                        });
                        names_lemma = pos > 0 && !ids.is_empty();
                    }
                    None => continue,
                }
            }
            known += 1;
            if !names_lemma {
                continue;
            }
            let set: HashSet<&str> = ids
                .iter()
                .filter_map(|&i| idx.rec(i))
                .map(|r| r.lemma)
                .collect();
            if set.len() == 1 {
                lemmas.push((set.into_iter().next().unwrap().to_string(), weak, t.clone()));
            }
        }
        if toks.is_empty() || (known as f32) / (toks.len() as f32) < RECOGNISED {
            continue;
        }
        finnish += 1;
        lemmas.sort();
        lemmas.dedup_by(|a, b| a.0 == b.0);

        let words = s.text.split_whitespace().count() as i32;
        let mut score = 100 - (words - 11).abs() * 3;
        score += match (s.kind.as_str(), s.chair) {
            ("finlex", _) => 10,
            ("eduskunta", false) => 15,
            ("eduskunta", true) => -15,
            ("wikipedia", _) => 0,
            _ => -10,
        };
        if lemmas
            .iter()
            .any(|(l, _, _)| POLITICAL.contains(&norm(l).as_str()))
        {
            score -= 25;
        }
        let id = kept.len();
        kept.push((s.text, s.source, s.url));
        for (l, weak, surface) in lemmas {
            let v = best.entry(l).or_default();
            v.push((score - if weak { 12 } else { 0 }, id, weak, surface));
            v.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
            v.truncate(KEEP);
        }
    }

    let mut w = BufWriter::new(File::create(out)?);
    let mut weak_only = 0;
    for (lemma, v) in &best {
        weak_only += v.iter().all(|e| e.2) as usize;
        for (_, id, weak, surface) in v {
            let (text, source, url) = &kept[*id];
            let text = highlight(text, surface);
            writeln!(
                w,
                "{}",
                serde_json::json!({"lemma": lemma, "text": text, "source": source, "url": url, "weak": weak})
            )?;
        }
    }
    Ok(Stats {
        sentences: seen,
        finnish,
        lemmas: best.len(),
        weak_only,
    })
}

#[derive(Deserialize, Clone, Debug)]
pub struct CorpusEx {
    pub text: String,
    pub source: String,
    #[serde(default)]
    pub url: Option<String>,
}
#[derive(Deserialize)]
struct Line {
    lemma: String,
    text: String,
    source: String,
    #[serde(default)]
    url: Option<String>,
}

#[derive(Default)]
pub struct Examples(std::collections::HashMap<String, Vec<CorpusEx>>);

fn highlight(text: &str, surface: &str) -> String {
    let mut start = None;
    let mut spans = Vec::new();
    for (i, c) in text
        .char_indices()
        .chain(std::iter::once((text.len(), ' ')))
    {
        match (start, c.is_alphabetic() || c == '-') {
            (None, true) => start = Some(i),
            (Some(a), false) => {
                spans.push((a, i));
                start = None;
            }
            _ => {}
        }
    }
    for (a, b) in spans {
        let w = &text[a..b];
        let t = w.trim_matches('-');
        if !t.is_empty() && norm(t) == surface {
            let at = a + (w.len() - w.trim_start_matches('-').len());
            return format!("{}**{}**{}", &text[..at], t, &text[at + t.len()..]);
        }
    }
    text.to_string()
}
fn is_verb(r: &Rec) -> bool {
    r.specs.iter().any(|s| (52..=78).contains(&s.tn))
}
fn possessive_stems(t: &str) -> Vec<String> {
    let mut v = Vec::new();
    for suf in ["ni", "si", "mme", "nne"] {
        if let Some(s) = t.strip_suffix(suf) {
            v.push(s.to_string());
        }
    }
    for suf in ["nsa", "nsä"] {
        if let Some(s) = t.strip_suffix(suf) {
            v.push(s.to_string());
            v.push(format!("{s}n")); // taloonsa <- taloon
        }
    }
    for suf in ["an", "än"] {
        if let Some(s) = t.strip_suffix(suf) {
            if s.ends_with(|c| "aeiouyäö".contains(c)) {
                v.push(s.to_string()); // kotoaan <- kotoa
            }
        }
    }
    v
}

impl Examples {
    pub fn load(path: &Path) -> anyhow::Result<Examples> {
        let mut m: std::collections::HashMap<String, Vec<CorpusEx>> = Default::default();
        for line in BufReader::new(File::open(path)?).lines() {
            let l: Line = serde_json::from_str(&line?)?;
            m.entry(norm(&l.lemma)).or_default().push(CorpusEx {
                text: l.text,
                source: l.source,
                url: l.url,
            });
        }
        for examples in m.values_mut() {
            examples.sort_by_key(|example| {
                if example.source.starts_with("Finlex") {
                    0
                } else if example.source.starts_with("Eduskunnan") {
                    1
                } else if example.source.starts_with("Wikipedia") {
                    2
                } else {
                    3
                }
            });
        }
        Ok(Examples(m))
    }

    pub fn get(&self, lemma: &str) -> &[CorpusEx] {
        self.0.get(&norm(lemma)).map(Vec::as_slice).unwrap_or(&[])
    }
}
