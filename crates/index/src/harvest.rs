use crate::{Index, norm};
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
}

pub fn run(idx: &Index, sentences: &Path, out: &Path) -> anyhow::Result<Stats> {
    let mut kept: Vec<(String, String)> = Vec::new();
    let mut best: BTreeMap<String, Vec<(i32, usize)>> = BTreeMap::new();
    let (mut seen, mut finnish) = (0, 0);

    for line in BufReader::new(File::open(sentences)?).lines() {
        let s: Sent = serde_json::from_str(&line?)?;
        seen += 1;
        let toks = tokens(&s.text);
        let mut known = 0;
        let mut lemmas: Vec<String> = Vec::new();
        for t in &toks {
            let ids = idx.lookup(t);
            if ids.is_empty() {
                continue;
            }
            known += 1;
            let set: HashSet<&str> = ids
                .iter()
                .filter_map(|&i| idx.rec(i))
                .map(|r| r.lemma)
                .collect();
            if set.len() == 1 {
                lemmas.push(set.into_iter().next().unwrap().to_string());
            }
        }
        if toks.is_empty() || (known as f32) / (toks.len() as f32) < RECOGNISED {
            continue;
        }
        finnish += 1;
        lemmas.sort();
        lemmas.dedup();

        let words = s.text.split_whitespace().count() as i32;
        let mut score = 100 - (words - 11).abs() * 3;
        score += match (s.kind.as_str(), s.chair) {
            ("eduskunta", false) => 10,
            ("eduskunta", true) => -15,
            _ => -10,
        };
        if lemmas.iter().any(|l| POLITICAL.contains(&norm(l).as_str())) {
            score -= 25;
        }
        let id = kept.len();
        kept.push((s.text, s.source));
        for l in lemmas {
            let v = best.entry(l).or_default();
            v.push((score, id));
            v.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
            v.truncate(KEEP);
        }
    }

    let mut w = BufWriter::new(File::create(out)?);
    for (lemma, v) in &best {
        for &(_, id) in v {
            let (text, source) = &kept[id];
            writeln!(
                w,
                "{}",
                serde_json::json!({"lemma": lemma, "text": text, "source": source})
            )?;
        }
    }
    Ok(Stats {
        sentences: seen,
        finnish,
        lemmas: best.len(),
    })
}

#[derive(Deserialize, Clone, Debug)]
pub struct CorpusEx {
    pub text: String,
    pub source: String,
}
#[derive(Deserialize)]
struct Line {
    lemma: String,
    text: String,
    source: String,
}

#[derive(Default)]
pub struct Examples(std::collections::HashMap<String, Vec<CorpusEx>>);

impl Examples {
    pub fn load(path: &Path) -> anyhow::Result<Examples> {
        let mut m: std::collections::HashMap<String, Vec<CorpusEx>> = Default::default();
        for line in BufReader::new(File::open(path)?).lines() {
            let l: Line = serde_json::from_str(&line?)?;
            m.entry(norm(&l.lemma)).or_default().push(CorpusEx {
                text: l.text,
                source: l.source,
            });
        }
        Ok(Examples(m))
    }

    pub fn get(&self, lemma: &str) -> &[CorpusEx] {
        self.0.get(&norm(lemma)).map(Vec::as_slice).unwrap_or(&[])
    }
}
