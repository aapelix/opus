use crate::{Index, harvest::CorpusEx};
use anyhow::Context;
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
    /// part of speech, for matching and telling senses apart: pages show the Kotus one
    #[serde(default)]
    pub pos: String,
    #[serde(default)]
    pub r#type: Option<u32>,
    pub senses: Vec<Sense>,
    #[serde(default)]
    pub related: Vec<(String, Vec<String>)>,
    #[serde(default)]
    pub idioms: Vec<Idiom>,
    /// dated quotations, mostly old literary Finnish
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub quotes: Vec<IdiomEx>,
    /// "vks" or "sms" for Kotus's dictionaries of old and dialectal Finnish, else Wiktionary
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}
/// What `build` attached.
#[derive(Default)]
pub struct Built {
    pub by_type: usize,
    pub by_word: usize,
    pub dropped: usize,
    pub sayings: usize,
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

/// A Wiktionary part of speech as Kotus ones.
pub(crate) fn kotus_pos(wikt: &str) -> u16 {
    use crate::parse::*;
    match wikt {
        "subst" => SUBST,
        "adj" => ADJ,
        "verb" => VERB | NEG,
        "adv" | "part" => ADV,
        "pron" => PRON,
        "num" => NUM,
        "interj" => INTERJ,
        "prep" | "postp" => PREP | POSTP,
        "conj" => CONJ,
        "abbr" => ABBR,
        _ => 0,
    }
}
/// Whether a Wiktionary part of speech can be the Kotus one.
fn same_pos(wikt: &str, kotus: u16) -> bool {
    kotus & kotus_pos(wikt) != 0
}

/// Entry for a record whose inflection type is missing or not the one Kotus gives.
/// `ids` are the entries spelled like it, in homonym order.
fn best_entry(idx: &Index, w: &Wikt, ids: &[usize], slot: &[Vec<Wikt>]) -> Option<usize> {
    if let [only] = ids {
        // a different inflection of another part of speech is another word: "omata" is also
        // a sumo throw
        let kotus = idx.rec(*only as u32)?.pos;
        let noun = |p: &str| {
            same_pos("subst", kotus) && p == "adj" || same_pos("adj", kotus) && p == "subst"
        };
        let fits = w.r#type.is_none() || kotus == 0 || same_pos(&w.pos, kotus) || noun(&w.pos);
        return fits.then_some(*only);
    }
    let fits: Vec<usize> = ids
        .iter()
        .copied()
        .filter(|&id| idx.rec(id as u32).is_some_and(|r| same_pos(&w.pos, r.pos)))
        .collect();
    // homonyms alike in everything: rather one that has no definition yet
    let empty = fits.iter().find(|&&id| slot[id].is_empty());
    empty.or(fits.first()).copied()
}

/// A multi-word page that is a saying rather than a term ("musta porvari") or a name.
fn is_saying(w: &Wikt) -> bool {
    const LABELS: [&str; 4] = ["idiomi", "sanonta", "fraasi", "idiomaattinen"];
    matches!(
        w.pos.as_str(),
        "verb" | "interj" | "fraasi" | "idiomi" | "sanonta"
    ) || w
        .senses
        .iter()
        .any(|s| s.figurative || s.domain.iter().any(|d| LABELS.contains(&d.as_str())))
}

fn as_idiom(w: &Wikt) -> Option<Idiom> {
    let defs = || w.senses.iter().filter(|s| s.kind == "def");
    let gloss: Vec<&str> = defs().take(2).map(|s| s.text.as_str()).collect();
    (!gloss.is_empty()).then(|| Idiom {
        phrase: w.word.clone(),
        gloss: gloss.join("; "),
        examples: defs()
            .flat_map(|s| &s.examples)
            .take(2)
            .map(|x| IdiomEx {
                text: x.text.clone(),
                source: Some(x.source.clone()).filter(|s| !s.is_empty()),
            })
            .collect(),
    })
}

/// The words a saying is listed under: those with one reading that carry meaning.
fn saying_lemmas(idx: &Index, phrase: &str) -> Vec<String> {
    use crate::parse::{CONJ, NEG, PRON};
    let mut out: Vec<String> = Vec::new();
    for t in crate::wsd::tokens(phrase) {
        let mut found: Vec<String> = Vec::new();
        let mut empty = false;
        for r in idx.lookup(&t).into_iter().filter_map(|id| idx.rec(id)) {
            empty |= r.pos & (CONJ | NEG | PRON) != 0 || r.lemma == "olla";
            if !found.iter().any(|f| f == r.lemma) {
                found.push(r.lemma.to_string());
            }
        }
        if let ([one], false) = (&found[..], empty) {
            if !out.contains(one) {
                out.push(one.clone());
            }
        }
    }
    out
}

pub fn build(jsonls: &[&Path], idx: &Index, dir: &Path) -> anyhow::Result<Built> {
    let mut by_key: HashMap<(String, u32), Vec<usize>> = HashMap::new();
    let mut by_lemma: HashMap<String, Vec<usize>> = HashMap::new();
    for id in 0..idx.len() {
        let r = idx.rec(id as u32).context("broken entry")?;
        let key = (r.lemma.to_lowercase(), u32::from(r.specs[0].tn));
        by_key.entry(key).or_default().push(id);
        by_lemma.entry(r.lemma.to_string()).or_default().push(id);
    }
    let mut slot: Vec<Vec<Wikt>> = vec![vec![]; idx.len()];
    let mut built = Built::default();
    let (mut rest, mut sayings) = (Vec::new(), Vec::new());
    let lines = jsonls
        .iter()
        .map(|p| Ok(BufReader::new(File::open(p)?).lines()))
        .collect::<std::io::Result<Vec<_>>>()?;
    for line in lines.into_iter().flatten() {
        let w: Wikt = serde_json::from_str(&line?)?;
        let typed = w
            .r#type
            .and_then(|t| by_key.get(&(w.word.to_lowercase(), t)));
        if let Some(ids) = typed {
            for &id in ids {
                slot[id].push(w.clone());
                built.by_type += 1;
            }
        } else if by_lemma.contains_key(&w.word) {
            rest.push(w);
        } else if w.word.contains(' ') && is_saying(&w) {
            sayings.push(w);
        }
    }
    // after the exact matches, so that it is known which homonyms are still empty
    for w in rest {
        match best_entry(idx, &w, &by_lemma[&w.word], &slot) {
            Some(id) => {
                slot[id].push(w);
                built.by_word += 1;
            }
            None => built.dropped += 1,
        }
    }
    // idioms listed without an explanation may have a page of their own
    let pages: HashMap<String, Idiom> = sayings
        .iter()
        .filter_map(|w| Some((w.word.to_lowercase(), as_idiom(w)?)))
        .collect();
    for i in slot.iter_mut().flatten().flat_map(|w| &mut w.idioms) {
        if i.gloss.is_empty() {
            if let Some(p) = pages.get(&i.phrase.to_lowercase()) {
                i.gloss = p.gloss.clone();
            }
        }
    }
    for w in &sayings {
        let Some(idiom) = as_idiom(w) else { continue };
        for l in saying_lemmas(idx, &w.word) {
            let ids = by_lemma.get(&l).map_or(&[][..], |v| v);
            let known = ids
                .iter()
                .flat_map(|&id| &slot[id])
                .flat_map(|w| &w.idioms)
                .any(|i| i.phrase.eq_ignore_ascii_case(&idiom.phrase));
            let home = ids.iter().copied().find(|&id| !slot[id].is_empty());
            if let (false, Some(id)) = (known, home) {
                slot[id][0].idioms.push(idiom.clone());
                built.sayings += 1;
            }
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
    Ok(built)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attaches_to_the_right_homonym() {
        let dir = std::env::temp_dir().join(format!("sana-index-senses-{}", std::process::id()));
        crate::build(
            "aina\t1\tadverbi\t99\n\
             aina\t2\tsubstantiivi\t9\n\
             kävely\t\tsubstantiivi\t2\n\
             omata\t\tverbi\t73\n\
             viedä\t\tverbi\t64\n",
            &dir,
        )
        .unwrap();
        let idx = Index::open(&dir).unwrap();
        let rec = |word: &str, pos: &str, ty: &str, text: &str| {
            format!(
                r#"{{"word":"{word}","pos":"{pos}","type":{ty},"senses":[{{"kind":"def","text":"{text}"}}]}}"#
            )
        };
        let jsonl = dir.join("wikt.jsonl");
        let lines = [
            rec("aina", "adv", "null", "ikuisesti"),
            rec("aina", "subst", "9", "paula"),
            rec("kävely", "subst", "1", "lenkki"),
            rec("omata", "subst", "9", "sumopainin heitto"),
            rec("viedä", "verb", "64", "kuljettaa"),
            rec("viedä kävely", "verb", "null", "sanonta"),
        ];
        std::fs::write(&jsonl, lines.join("\n")).unwrap();
        build(&[jsonl.as_path()], &idx, &dir).unwrap();

        let senses = Senses::open(&dir).unwrap();
        let defs = |word: &str| -> Vec<String> {
            idx.by_lemma(word)
                .into_iter()
                .map(|id| {
                    let w = senses.get(id as usize);
                    let t: Vec<_> = w
                        .iter()
                        .flat_map(|w| &w.senses)
                        .map(|s| s.text.as_str())
                        .collect();
                    t.join("|")
                })
                .collect()
        };
        assert_eq!(defs("aina"), ["ikuisesti", "paula"]);
        assert_eq!(defs("kävely"), ["lenkki"]);
        assert_eq!(defs("omata"), [""]);
        let idioms = &senses.get(idx.by_lemma("viedä")[0] as usize)[0].idioms;
        assert_eq!(idioms[0].phrase, "viedä kävely");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
