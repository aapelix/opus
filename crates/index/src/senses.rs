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
    /// the English explanation, from en.wiktionary
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub en: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub proverb: bool,
    /// "enwikt" for en.wiktionary, else fi.wiktionary
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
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
        ..Idiom::default()
    })
}

/// What two spellings of a saying have in common: case, punctuation, word order, "olla" and
/// "jonkun" and the like do not matter.
fn saying_key(phrase: &str) -> String {
    let mut words = crate::wsd::tokens(phrase);
    words.retain(|w| w != "olla" && !w.starts_with("jonk") && !w.starts_with("jolle"));
    words.sort_unstable();
    words.join(" ")
}

/// Whether two sayings differ so little that they are one: "vetää herne nenään", "vetää herne nenäänsä".
fn same_saying(a: &[char], b: &[char]) -> bool {
    let longest = a.len().max(b.len());
    let most = longest / 8;
    if most == 0 || a.len().abs_diff(b.len()) > most {
        return false;
    }
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let new = (diagonal + usize::from(x != y)).min(row[j].min(row[j + 1]) + 1);
            diagonal = std::mem::replace(&mut row[j + 1], new);
        }
    }
    row[b.len()] <= most
}

/// The phrase as `same_saying` compares it.
fn letters(phrase: &str) -> Vec<char> {
    crate::wsd::tokens(phrase).join(" ").chars().collect()
}

/// Adds sayings from elsewhere (scripts/kaikki.py sayings) to the pages of their words in the built
/// data. A saying that is there already gets only the English explanation, if it has none at all.
pub fn add_sayings(jsonl: &Path, idx: &Index, dir: &Path) -> anyhow::Result<Added> {
    let mut slot: Vec<Vec<Wikt>> = {
        let old = Senses::open(dir)?;
        (0..idx.len()).map(|id| old.get(id)).collect()
    };
    // so that a new run replaces what the last one added
    for w in slot.iter_mut().flatten() {
        w.idioms.retain(|i| i.source.is_none());
        w.idioms.iter_mut().for_each(|i| i.en.clear());
    }
    let mut known: HashMap<String, Vec<(usize, usize, usize)>> = HashMap::new();
    let mut spelled: Vec<(Vec<char>, String)> = Vec::new();
    for (id, ws) in slot.iter().enumerate() {
        for (k, w) in ws.iter().enumerate() {
            for (n, i) in w.idioms.iter().enumerate() {
                let key = saying_key(&i.phrase);
                spelled.push((letters(&i.phrase), key.clone()));
                known.entry(key).or_default().push((id, k, n));
            }
        }
    }
    let mut added = Added::default();
    // proverbs of Lönnrot's and the Bible's, among the example sentences
    let examples = dir.join("examples.jsonl");
    let quoted: std::collections::HashSet<String> = match examples.exists() {
        true => crate::harvest::Examples::load(&examples)?
            .iter()
            .filter(|(_, x)| x.source.starts_with("Elias Lönnrot") || x.source.starts_with("Raamattu 1776"))
            .map(|(_, x)| saying_key(&x.text))
            .collect(),
        false => Default::default(),
    };
    let mut seen = std::collections::HashSet::new();
    for line in BufReader::new(File::open(jsonl)?).lines() {
        let i: Idiom = serde_json::from_str(&line?)?;
        let key = saying_key(&i.phrase);
        let old = known.get(&key).or_else(|| {
            let l = letters(&i.phrase);
            let (_, near) = spelled.iter().find(|(s, _)| same_saying(s, &l))?;
            known.get(near)
        });
        if let Some(at) = old {
            added.known += 1;
            for &(id, k, n) in at {
                let old = &mut slot[id][k].idioms[n];
                if old.gloss.is_empty() {
                    old.en = i.en.clone();
                }
            }
            continue;
        }
        if quoted.contains(&key) {
            added.known += 1;
            continue;
        }
        if !seen.insert(key) {
            continue;
        }
        let home = |l: String, slot: &[Vec<Wikt>]| {
            let mut ids = idx.by_lemma(&l).into_iter().map(|id| id as usize);
            ids.find(|&id| !slot[id].is_empty())
        };
        let mut homes: Vec<usize> = saying_lemmas(idx, &i.phrase)
            .into_iter()
            .filter_map(|l| home(l, &slot))
            .collect();
        if homes.is_empty() {
            // its longest word, though that has many readings
            let mut words = crate::wsd::tokens(&i.phrase);
            words.sort_by_key(|w| std::cmp::Reverse(w.chars().count()));
            homes.extend(words.iter().find_map(|w| {
                let mut ids = idx.lookup(w).into_iter();
                ids.find_map(|id| home(idx.rec(id)?.lemma.to_string(), &slot))
            }));
        }
        for &id in &homes {
            slot[id][0].idioms.push(i.clone());
        }
        match homes.len() {
            0 => added.homeless.push(i.phrase),
            _ if i.proverb => added.proverbs += 1,
            _ => added.idioms += 1,
        }
    }
    write(&slot, dir)?;
    Ok(added)
}

/// What `add_sayings` did.
#[derive(Default)]
pub struct Added {
    pub idioms: usize,
    pub proverbs: usize,
    pub known: usize,
    /// those with no word to list them under
    pub homeless: Vec<String>,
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
    write(&slot, dir)?;
    Ok(built)
}

fn write(slot: &[Vec<Wikt>], dir: &Path) -> anyhow::Result<()> {
    let n = slot.len();
    let mut blob = Vec::new();
    let mut offs = Vec::with_capacity(n);
    for s in slot {
        offs.push(blob.len() as u32);
        if !s.is_empty() {
            blob.extend(serde_json::to_vec(s)?);
        }
    }
    let base = (4 + 4 * n) as u32;
    // a running server has the old file mapped
    let tmp = dir.join("senses.bin.tmp");
    let mut w = BufWriter::new(File::create(&tmp)?);
    w.write_all(&(n as u32).to_le_bytes())?;
    for o in &offs {
        w.write_all(&(base + o).to_le_bytes())?;
    }
    w.write_all(&blob)?;
    w.flush()?;
    std::fs::rename(tmp, dir.join("senses.bin"))?;
    Ok(())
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

    #[test]
    fn adds_only_new_sayings() {
        let dir = std::env::temp_dir().join(format!("sana-index-sayings-{}", std::process::id()));
        crate::build("selkä\t\tsubstantiivi\t10\nsaada\t\tverbi\t63\n", &dir).unwrap();
        let idx = Index::open(&dir).unwrap();
        let wikt = dir.join("w.jsonl");
        std::fs::write(&wikt, r#"{"word":"selkä","senses":[],"idioms":[{"phrase":"olla selkä seinää vasten"},{"phrase":"saada kipeästi selkään","gloss":"hävitä"}]}"#).unwrap();
        build(&[wikt.as_path()], &idx, &dir).unwrap();
        let new = dir.join("s.jsonl");
        std::fs::write(
            &new,
            r#"{"phrase":"selkä seinää vasten","en":"back to the wall","source":"enwikt"}
{"phrase":"saada kipeästi selkäänsä","en":"to get beaten","source":"enwikt"}
{"phrase":"kova selkä","en":"a hard back","proverb":true,"source":"enwikt"}"#,
        )
        .unwrap();
        // the second run changes nothing
        for _ in 0..2 {
            let a = add_sayings(&new, &idx, &dir).unwrap();
            assert_eq!((a.idioms, a.proverbs, a.known), (0, 1, 2));
        }
        let senses = Senses::open(&dir).unwrap();
        let w = senses.get(idx.by_lemma("selkä")[0] as usize);
        let all: Vec<_> = w[0].idioms.iter().map(|i| (&*i.phrase, &*i.en)).collect();
        assert_eq!(
            all,
            [
                ("olla selkä seinää vasten", "back to the wall"),
                ("saada kipeästi selkään", ""),
                ("kova selkä", "a hard back"),
            ]
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
}
