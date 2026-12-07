use crate::harvest::CorpusEx;
use memmap2::Mmap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::{fs::File, path::Path};

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Example {
    pub text: String,
    #[serde(default, deserialize_with = "null_to_default")]
    pub source: String,
    #[serde(default)]
    pub quote: bool,
}

fn null_to_default<'de, D>(d: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    Ok(Option::<String>::deserialize(d)?.unwrap_or_default())
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Sense {
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub sub: bool,
    #[serde(default)]
    pub figurative: bool,
    #[serde(default)]
    pub register: Vec<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub domain: Vec<String>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub tpl: Option<String>,
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub examples: Vec<Example>,
    /// corpus sentences `wsd` put under this sense; filled in when a page is made
    #[serde(skip)]
    pub corpus: Vec<CorpusEx>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Wikt {
    pub word: String,
    #[serde(default)]
    pub r#type: Option<u32>,
    pub senses: Vec<Sense>,
    #[serde(default)]
    pub related: Vec<(String, Vec<String>)>,
    #[serde(default)]
    pub idioms: Vec<Idiom>,
}
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Idiom {
    pub phrase: String,
    #[serde(default)]
    pub gloss: String,
    #[serde(default)]
    pub examples: Vec<IdiomEx>,
}
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct IdiomEx {
    pub text: String,
    #[serde(default)]
    pub source: Option<String>,
}

pub fn build(
    jsonl: &Path,
    lemmas_and_types: &[(String, u32)],
    dir: &Path,
) -> anyhow::Result<usize> {
    let mut by_key: HashMap<(String, u32), Vec<usize>> = HashMap::new();
    let mut by_lemma: HashMap<&str, Vec<usize>> = HashMap::new();
    for (id, (l, t)) in lemmas_and_types.iter().enumerate() {
        by_key.entry((l.to_lowercase(), *t)).or_default().push(id);
        by_lemma.entry(l.as_str()).or_default().push(id);
    }
    let mut slot: Vec<Vec<Wikt>> = (0..lemmas_and_types.len()).map(|_| vec![]).collect();
    let mut hit = 0;
    for line in BufReader::new(File::open(jsonl)?).lines() {
        let w: Wikt = serde_json::from_str(&line?)?;
        let ids: Vec<usize> = match w.r#type {
            Some(t) => by_key
                .get(&(w.word.to_lowercase(), t))
                .cloned()
                .unwrap_or_default(),
            None => match by_lemma.get(w.word.as_str()) {
                Some(v) if v.len() == 1 => v.clone(),
                _ => vec![],
            },
        };
        for id in ids {
            slot[id].push(w.clone());
            hit += 1;
        }
    }
    let n = slot.len();
    let mut blob = Vec::new();
    let mut offs = Vec::with_capacity(n);
    for s in &slot {
        offs.push(blob.len() as u32);
        if !s.is_empty() {
            blob.extend(serde_json::to_vec(s)?);
        }
    }
    let base = (4 + 4 * n) as u32;
    let mut w = BufWriter::new(File::create(dir.join("senses.bin"))?);
    w.write_all(&(n as u32).to_le_bytes())?;
    for o in &offs {
        w.write_all(&(base + o).to_le_bytes())?;
    }
    w.write_all(&blob)?;
    Ok(hit)
}

pub struct Senses {
    m: Mmap,
    n: usize,
}
impl Senses {
    pub fn open(dir: &Path) -> anyhow::Result<Senses> {
        let m = unsafe { Mmap::map(&File::open(dir.join("senses.bin"))?)? };
        let n = u32::from_le_bytes(m[0..4].try_into()?) as usize;
        Ok(Senses { m, n })
    }
    fn off(&self, i: usize) -> usize {
        u32::from_le_bytes(self.m[4 + 4 * i..8 + 4 * i].try_into().unwrap()) as usize
    }
    pub fn get(&self, id: usize) -> Vec<Wikt> {
        if id >= self.n {
            return vec![];
        }
        let (a, b) = (
            self.off(id),
            if id + 1 < self.n {
                self.off(id + 1)
            } else {
                self.m.len()
            },
        );
        if a == b {
            return vec![];
        }
        serde_json::from_slice(&self.m[a..b]).unwrap_or_default()
    }
}
