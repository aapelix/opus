use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::{BufWriter, Write},
    path::Path,
};

use fst::{
    Automaton, IntoStreamer, Map, MapBuilder, Streamer,
    automaton::{Levenshtein, Str},
};
use memmap2::Mmap;

use crate::{
    forms::{Out, STEM, Tables, forms},
    parse::{ADJ, Entry, Spec, is_prefix, may_inflect, parse},
};

pub mod browse;
pub mod compound;
pub mod forms;
pub mod funny;
pub mod grammar;
pub mod harmony;
pub mod harvest;
pub mod inflect;
pub mod old;
pub mod parse;
pub mod rewrite;
pub mod rhymes;
pub mod senses;
pub mod syllables;
pub mod tell;
pub mod wsd;

pub fn norm(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .replace(['\u{2010}', '\u{2011}'], "-")
}
pub fn entry_forms(t: &Tables, lemma: &str, cut: usize, specs: &[Spec; 3], front: Spec) -> Out {
    let (pre, head) = lemma.split_at(cut);
    // "ravinteli" is not "ravin" + "teli"
    let back = forms::listed_harmony(lemma).unwrap_or_else(|| forms::harmony_of(head));
    let mut head_forms: Out = Vec::new();
    for s in specs.iter().filter(|s| s.tn != 0) {
        head_forms.extend(forms::forms_in(t, head, *s, back));
    }
    let mut out: Out = Vec::new();
    if front.tn != 0 && !pre.is_empty() {
        let front_forms = forms(t, pre, front);
        for (tag, hf) in &head_forms {
            for (tag2, ff) in &front_forms {
                if tag2 == tag {
                    out.push((*tag, format!("{ff}{hf}")));
                }
            }
        }
    } else {
        for (tag, f) in head_forms {
            out.push((tag, format!("{pre}{f}")));
        }
    }
    if out.is_empty() {
        out.push(("nom.sg", lemma.to_string()));
    }
    out
}

fn real_type(tn: u8) -> bool {
    !(tn == 0 || tn == 50 || tn == 51 || tn >= 99)
}

type Row = (usize, [Spec; 3], Spec);

/// Whether a compound of part of speech `pos` can end in a word of `head`: verb in verb,
/// noun or adjective in noun or adjective (pois+vietellä, not kiu+kota).
fn same_class(pos: u16, head: u16) -> bool {
    use parse::{NUM, PRON, SUBST, VERB};
    let nominal = SUBST | ADJ | NUM | PRON;
    pos == 0 || pos & VERB != 0 && head & VERB != 0 || pos & nominal != 0 && head & nominal != 0
}

/// How each entry inflects (compound cut, specs, front) and every (form, entry id) pair.
fn analyse(
    entries: &[Entry],
    tables: &Tables,
    kotus_forms: &HashSet<&str>,
) -> (Vec<Row>, Vec<(String, u32)>, usize, usize) {
    let mut typed: HashMap<&str, usize> = HashMap::new();
    for (i, e) in entries.iter().enumerate() {
        if real_type(e.specs[0].tn) {
            typed.entry(e.lemma).or_insert(i);
        }
    }
    let known_front = |f: &str| kotus_forms.contains(norm(f).trim_end_matches('-'));
    // Kotus heads first: a longer head from the extra sources would turn este+rata into est+erata.
    // A head from them, or a compound from them, needs a front Kotus knows: ajan+kohtainen,
    // juhannus+kukka, not ahdaskatse+inen or kom+ura.
    let resolve = |e: &Entry| -> Option<(usize, [Spec; 3])> {
        let n = e.lemma.chars().count();
        for extra in [false, true] {
            for (k, (cut, _)) in e.lemma.char_indices().enumerate().skip(1) {
                if n - k < 2 {
                    break;
                }
                if let Some(&h) = typed.get(&e.lemma[cut..])
                    && (entries[h].source != 0) == extra
                    && (!(extra || e.source != 0) || known_front(&e.lemma[..cut]))
                    && (e.source == 0 || same_class(e.pos, entries[h].pos))
                {
                    return Some((cut, entries[h].specs));
                }
            }
        }
        None
    };

    let mut rows: Vec<(usize, [Spec; 3], Spec)> = Vec::with_capacity(entries.len());
    let (mut n_compound, mut n_unresolved) = (0, 0);
    for e in entries {
        let untyped = matches!(e.specs[0].tn, 0 | 50 | 51);
        if untyped && may_inflect(e.pos) && !is_prefix(e.lemma) {
            match resolve(e) {
                Some((cut, specs)) => {
                    n_compound += 1;
                    let front = if e.specs[0].tn == 51 {
                        typed
                            .get(&e.lemma[..cut])
                            .map(|&h| entries[h].specs[0])
                            .unwrap_or_default()
                    } else {
                        Spec::default()
                    };
                    rows.push((cut, specs, front));
                }
                None => {
                    n_unresolved += 1;
                    rows.push((0, [Spec::default(); 3], Spec::default()));
                }
            }
        } else {
            rows.push((0, e.specs, Spec::default()));
        }
    }

    let lemmas: HashSet<String> = entries.iter().map(|e| norm(e.lemma)).collect();
    let mut pairs: Vec<(String, u32)> = Vec::with_capacity(entries.len() * 20);
    for (id, e) in entries.iter().enumerate() {
        if is_prefix(e.lemma) {
            continue;
        }
        pairs.push((norm(e.lemma), id as u32));
        let (cut, specs, front) = &rows[id];
        let fs = entry_forms(&tables, e.lemma, *cut, specs, *front);
        if e.pos & ADJ != 0
            && let Some(c) = inflect::comparison(&fs, e.lemma, *cut, specs)
        {
            // vanhempi and aikaisemmin are words of their own
            let own = |f: &str| lemmas.contains(&norm(f));
            for f in c.all_forms(&tables, own) {
                pairs.push((norm(&f), id as u32));
            }
        }
        for (tag, f) in fs {
            if tag != STEM {
                pairs.push((norm(&f), id as u32));
            }
        }
    }
    pairs.sort_unstable();
    pairs.dedup();
    (rows, pairs, n_compound, n_unresolved)
}

pub fn build(src: &str, dir: &Path) -> anyhow::Result<String> {
    let (mut entries, bad) = parse(src);
    let tables = Tables::new();

    // an extra word that is already a form of a Kotus word (pidetty, palvelut, korkein) would
    // take that form's readings away from the Kotus word
    let extra = |e: &Entry| e.source != 0;
    let mut n_shadowed = 0;
    let mut kotus_pairs = Vec::new();
    if entries.iter().any(extra) {
        let kotus: Vec<Entry> = entries.iter().filter(|e| !extra(e)).copied().collect();
        kotus_pairs = analyse(&kotus, &tables, &HashSet::new()).1;
    }
    let kotus_forms: HashSet<&str> = kotus_pairs.iter().map(|(f, _)| f.as_str()).collect();
    if !kotus_forms.is_empty() {
        let before = entries.len();
        entries.retain(|e| !extra(e) || !kotus_forms.contains(norm(e.lemma).as_str()));
        n_shadowed = before - entries.len();
    }
    let (rows, pairs, n_compound, n_unresolved) = analyse(&entries, &tables, &kotus_forms);

    std::fs::create_dir_all(dir)?;
    let mut lem: Vec<(String, u32)> = entries
        .iter()
        .enumerate()
        .filter(|(_, e)| !is_prefix(e.lemma))
        .map(|(id, e)| (norm(e.lemma), id as u32))
        .collect();
    lem.sort_unstable();
    lem.dedup_by(|later, earlier| later.0 == earlier.0);
    let mut lb = MapBuilder::new(BufWriter::new(File::create(dir.join("lemmas.fst"))?))?;
    for (k, id) in &lem {
        lb.insert(k.as_bytes(), u64::from(*id))?;
    }
    lb.finish()?;

    let mut postings: Vec<u8> = vec![0];
    let mut mb = MapBuilder::new(BufWriter::new(File::create(dir.join("forms.fst"))?))?;
    let (mut i, mut n_forms, mut n_amb) = (0, 0usize, 0usize);
    while i < pairs.len() {
        let mut j = i + 1;
        while j < pairs.len() && pairs[j].0 == pairs[i].0 {
            j += 1;
        }
        let v = if j - i == 1 {
            (u64::from(pairs[i].1) << 1) | 1
        } else {
            n_amb += 1;
            let off = postings.len() as u64;
            let ids = &pairs[i..j.min(i + 255)];
            postings.push(ids.len() as u8);
            for (_, id) in ids {
                postings.extend_from_slice(&id.to_le_bytes());
            }
            off << 1
        };
        mb.insert(pairs[i].0.as_bytes(), v)?;
        n_forms += 1;
        i = j;
    }
    mb.finish()?;
    File::create(dir.join("postings.bin"))?.write_all(&postings)?;

    let mut blob: Vec<u8> = Vec::new();
    let mut offs: Vec<u32> = Vec::with_capacity(entries.len());
    for (e, (cut, specs, front)) in entries.iter().zip(&rows) {
        offs.push(blob.len() as u32);
        blob.extend_from_slice(&(e.lemma.len() as u16).to_le_bytes());
        blob.extend_from_slice(e.lemma.as_bytes());
        blob.extend_from_slice(&e.pos.to_le_bytes());
        blob.push(e.homonym);
        blob.push(*cut as u8);
        for s in specs.iter().chain(std::iter::once(front)) {
            blob.extend_from_slice(&[s.tn, s.av, s.flags]);
        }
        blob.push(e.labels);
        blob.push(e.source);
    }
    let mut w = BufWriter::new(File::create(dir.join("entries.bin"))?);
    w.write_all(&(entries.len() as u32).to_le_bytes())?;
    for o in &offs {
        w.write_all(&o.to_le_bytes())?;
    }
    w.write_all(&blob)?;
    w.flush()?;

    Ok(format!(
        "{} entries ({} compounds resolved, {} unresolved, {} odd fields, {} extra words dropped \
         as forms of Kotus words), {} forms ({} ambiguous)",
        entries.len(),
        n_compound,
        n_unresolved,
        bad.len(),
        n_shadowed,
        n_forms,
        n_amb
    ))
}

pub struct Index {
    forms: Map<Mmap>,
    lemmas: Map<Mmap>,
    postings: Mmap,
    entries: Mmap,
    n: usize,
    pub tables: Tables,
}
pub struct Rec<'a> {
    pub lemma: &'a str,
    pub pos: u16,
    pub homonym: u8,
    pub cut: usize,
    pub specs: [Spec; 3],
    pub front: Spec,
    /// bits of parse::LABELS
    pub labels: u8,
    /// index into parse::SOURCES, 0 for Kotus
    pub source: u8,
}
pub struct Hit {
    pub id: u32,
    pub lemma: String,
    /// the form that was found, the lemma itself if that explains the hit
    pub form: String,
}

/// Levenshtein distance in characters.
fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.chars().enumerate() {
        let mut diagonal = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let change = diagonal + usize::from(x != *y);
            diagonal = row[j + 1];
            row[j + 1] = change.min(diagonal + 1).min(row[j] + 1);
        }
    }
    row[b.len()]
}

fn map(p: &Path) -> anyhow::Result<Mmap> {
    // SAFETY: the files are written once by `build` and never modified while mapped.
    Ok(unsafe { Mmap::map(&File::open(p)?)? })
}
fn u16_at(b: &[u8], at: usize) -> usize {
    u16::from_le_bytes([b[at], b[at + 1]]) as usize
}
fn u32_at(b: &[u8], at: usize) -> usize {
    u32::from_le_bytes(b[at..at + 4].try_into().unwrap()) as usize
}

impl Index {
    pub fn open(dir: &Path) -> anyhow::Result<Index> {
        let entries = map(&dir.join("entries.bin"))?;
        let n = u32_at(&entries, 0);
        Ok(Index {
            lemmas: Map::new(map(&dir.join("lemmas.fst"))?)?,
            forms: Map::new(map(&dir.join("forms.fst"))?)?,
            postings: map(&dir.join("postings.bin"))?,
            entries,
            n,
            tables: Tables::new(),
        })
    }

    pub fn len(&self) -> usize {
        self.n
    }
    pub fn rec(&self, id: u32) -> Option<Rec<'_>> {
        let id = id as usize;
        if id >= self.n {
            return None;
        }
        let b = &self.entries[..];
        let mut p = 4 + self.n * 4 + u32_at(b, 4 + id * 4);
        let len = u16_at(b, p);
        let lemma = std::str::from_utf8(&b[p + 2..p + 2 + len]).ok()?;
        p += 2 + len;
        let mut specs = [Spec::default(); 3];
        for (k, s) in specs.iter_mut().enumerate() {
            let q = p + 4 + k * 3;
            *s = Spec {
                tn: b[q],
                av: b[q + 1],
                flags: b[q + 2],
            };
        }
        let q = p + 4 + 9;
        let front = Spec {
            tn: b[q],
            av: b[q + 1],
            flags: b[q + 2],
        };
        Some(Rec {
            lemma,
            pos: u16_at(b, p) as u16,
            homonym: b[p + 2],
            cut: b[p + 3] as usize,
            specs,
            front,
            labels: b[q + 3],
            source: b[q + 4],
        })
    }

    fn ids(&self, v: u64) -> Vec<u32> {
        if v & 1 == 1 {
            return vec![(v >> 1) as u32];
        }
        let p = (v >> 1) as usize;
        (0..self.postings[p] as usize)
            .map(|i| u32_at(&self.postings, p + 1 + i * 4) as u32)
            .collect()
    }
    fn push_hits(&self, form: &str, v: u64, out: &mut Vec<Hit>) {
        for id in self.ids(v) {
            if out.iter().all(|h| h.id != id) {
                if let Some(r) = self.rec(id) {
                    if out.iter().all(|h| h.lemma != r.lemma) {
                        out.push(Hit {
                            id,
                            lemma: r.lemma.to_string(),
                            form: if norm(r.lemma) == form {
                                r.lemma.to_string()
                            } else {
                                form.to_string()
                            },
                        });
                    }
                }
            }
        }
    }

    /// The words that `q` is a form of, one per lemma.
    pub fn exact(&self, q: &str) -> Vec<Hit> {
        let key = norm(q);
        let mut hits = Vec::new();
        if let Some(v) = self.forms.get(key.as_bytes()) {
            self.push_hits(&key, v, &mut hits);
            hits.sort_by_key(|h| norm(&h.lemma) != key);
            return hits;
        }
        // talossani, talossakin
        for a in rewrite::analyse(self, &key) {
            if let Some(r) = self.rec(a.id)
                && hits.iter().all(|h: &Hit| h.lemma != r.lemma)
            {
                hits.push(Hit {
                    id: a.id,
                    lemma: r.lemma.to_string(),
                    form: key.clone(),
                });
            }
        }
        hits
    }

    pub fn search(&self, q: &str) -> (Vec<Hit>, &'static str) {
        let key = norm(q);
        if key.is_empty() {
            return (Vec::new(), "");
        }
        let mut hits = self.exact(&key);
        let mut s = self
            .forms
            .search(Str::new(&key).starts_with())
            .into_stream();
        while let Some((k, v)) = s.next() {
            if hits.len() >= 20 {
                break;
            }
            self.push_hits(&String::from_utf8_lossy(k), v, &mut hits);
        }
        if !hits.is_empty() {
            for h in &mut hits {
                // the lemma begins with the search, no need for an inflected form
                if norm(&h.lemma).starts_with(&key) {
                    h.form.clone_from(&h.lemma);
                }
            }
            return (hits, "");
        }
        let chars = key.chars().count();
        if chars >= 3 {
            if let Ok(lev) = Levenshtein::new(&key, if chars >= 6 { 2 } else { 1 }) {
                let mut found = Vec::new();
                let mut s = self.forms.search(lev).into_stream();
                while let Some((k, v)) = s.next() {
                    let form = String::from_utf8_lossy(k).into_owned();
                    let inflected = !self.lemmas.contains_key(k);
                    found.push((distance(&key, &form), inflected, form, v));
                }
                // closest first, and lemmas before other forms
                found.sort();
                for (_, _, form, v) in found {
                    if hits.len() >= 20 {
                        break;
                    }
                    self.push_hits(&form, v, &mut hits);
                }
                hits.truncate(20);
            }
            if !hits.is_empty() {
                return (hits, "Meinaakko tätä?");
            }
        }
        (hits, "Ei tuloksia.")
    }
    pub fn paradigm(&self, id: u32) -> Option<(Rec<'_>, Out)> {
        let r = self.rec(id)?;
        let out = entry_forms(&self.tables, r.lemma, r.cut, &r.specs, r.front);
        Some((r, out))
    }
    pub fn suggest(&self, q: &str, n: usize) -> Vec<String> {
        let key = norm(q);
        if key.chars().count() < 2 {
            return vec![];
        }
        let mut found: Vec<(usize, String, u64)> = Vec::new();
        let mut s = self
            .lemmas
            .search(Str::new(&key).starts_with())
            .into_stream();
        while let Some((k, v)) = s.next() {
            let k = String::from_utf8_lossy(k).into_owned();
            found.push((k.chars().count(), k, v));
            if found.len() >= 5000 {
                break;
            }
        }
        found.sort();
        found
            .into_iter()
            .take(n)
            .filter_map(|(_, _, id)| self.rec(id as u32).map(|r| r.lemma.to_string()))
            .collect()
    }
    pub fn by_lemma(&self, lemma: &str) -> Vec<u32> {
        let key = norm(lemma);
        let Some(first) = self.lemmas.get(key.as_bytes()) else {
            return vec![];
        };
        let mut ids = vec![first as u32];
        while let Some(r) = self.rec(ids[ids.len() - 1] + 1) {
            if norm(r.lemma) != key {
                break;
            }
            ids.push(ids[ids.len() - 1] + 1);
        }
        ids
    }
    /// The entries `form` is a form of, for reading text. Only the most trusted source that has
    /// one counts: Kotus, then Wiktionary, then the old and dialect dictionaries, whose words count
    /// only in their base form (else dialectal jonkki would take jonkin from the pronoun jokin).
    pub fn lookup(&self, form: &str) -> Vec<u32> {
        let key = norm(form);
        let rank = |id: u32| match self.rec(id) {
            Some(r) if r.source == 0 => Some(0),
            Some(r) if r.source == parse::WIKT => Some(1),
            Some(r) if norm(r.lemma) == key => Some(2),
            _ => None,
        };
        let ids: Vec<(u32, Option<u8>)> = self.lookup_all(form).into_iter().map(|i| (i, rank(i))).collect();
        let best = ids.iter().filter_map(|(_, r)| *r).min();
        ids.into_iter()
            .filter(|(_, r)| best.is_some() && *r == best)
            .map(|(i, _)| i)
            .collect()
    }
    /// Every entry `form` is a form of, the extra sources' words included.
    pub fn lookup_all(&self, form: &str) -> Vec<u32> {
        self.forms
            .get(norm(form).as_bytes())
            .map(|v| self.ids(v))
            .unwrap_or_default()
    }
    pub fn is_extra(&self, id: u32) -> bool {
        self.rec(id).is_some_and(|r| r.source != 0)
    }

    pub fn split_compound(&self, word: &str) -> Option<Vec<String>> {
        const MOD: usize = 4;
        const HEAD: usize = 4;
        let w = norm(word);
        if w.is_empty() || !self.lookup(&w).is_empty() {
            return None;
        }
        if let Some((_, last)) = w.rsplit_once('-') {
            if last.chars().count() < HEAD {
                return None;
            }
            return if self.lookup(last).is_empty() {
                self.split_compound(last)
            } else {
                Some(vec![last.to_string()])
            };
        }
        let c: Vec<char> = w.chars().collect();
        let n = c.len();
        if n < MOD + HEAD {
            return None;
        }
        let mut memo = std::collections::HashMap::new();
        let mut known = |i: usize, j: usize| -> bool {
            *memo
                .entry((i, j))
                .or_insert_with(|| !self.lookup(&c[i..j].iter().collect::<String>()).is_empty())
        };
        let mut pre: Vec<Option<(usize, usize)>> = vec![None; n + 1];
        pre[0] = Some((0, 0));
        for i in MOD..=n {
            for k in 0..=i - MOD {
                if let Some((p, _)) = pre[k] {
                    if known(k, i) && pre[i].map_or(true, |(q, _)| p + 1 < q) {
                        pre[i] = Some((p + 1, k));
                    }
                }
            }
        }
        let mut best: Option<(usize, usize)> = None; // (parts, head start)
        for j in MOD..=n - HEAD {
            if let Some((p, _)) = pre[j] {
                if known(j, n) && best.map_or(true, |(q, _)| p + 1 < q) {
                    best = Some((p + 1, j));
                }
            }
        }
        let (_, j) = best?;
        let mut parts = vec![c[j..].iter().collect::<String>()];
        let mut i = j;
        while i > 0 {
            let (_, k) = pre[i]?;
            parts.push(c[k..i].iter().collect());
            i = k;
        }
        parts.reverse();
        Some(parts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_match_search_also_returns_prefix_matches() {
        let dir = std::env::temp_dir().join(format!(
            "sana-index-search-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&dir).unwrap();
        let source = "talo\t\tsubstantiivi\n\
                      talous\t\tsubstantiivi\n\
                      talonmies\t\tsubstantiivi\n\
                      talonjohto\t\tsubstantiivi\n\
                      aatelis-\t\t\n\
                      ala-\t\t\n";
        build(source, &dir).unwrap();
        let index = Index::open(&dir).unwrap();

        let (hits, note) = index.search("talo");
        let lemmas: Vec<_> = hits.iter().map(|hit| hit.lemma.as_str()).collect();
        assert_eq!(note, "");
        assert_eq!(lemmas.first(), Some(&"talo"));
        for expected in ["talous", "talonmies", "talonjohto"] {
            assert!(
                lemmas.contains(&expected),
                "missing {expected} in {lemmas:?}"
            );
        }
        let exact = index.exact("Talo");
        assert_eq!(exact.len(), 1);
        assert_eq!(exact[0].form, "talo");

        // one letter off talous, two off talo
        let (hits, note) = index.search("talobs");
        assert_eq!(note, "Meinaakko tätä?");
        let lemmas: Vec<_> = hits.iter().map(|hit| hit.lemma.as_str()).collect();
        assert_eq!(lemmas, ["talous", "talo"]);
        assert_eq!(distance("käsi", "kasi"), 1);
        assert_eq!(distance("talo", "talous"), 2);

        assert!(index.search("aatelis-").0.is_empty());
        assert!(index.suggest("aatelis", 10).is_empty());
        assert!(index.search("ala-").0.is_empty());
        assert!(index.suggest("ala", 10).is_empty());

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn labels_column_is_kept_and_extra_words_inflect() {
        let dir = std::env::temp_dir().join(format!("sana-index-labels-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let source = "talo\t\tsubstantiivi\t1\n\
                      kappale\t\tsubstantiivi\t48\tvanh., murt., wikt\n\
                      hakata\t\tverbi\t73*A\tsl., nonsense\n";
        build(source, &dir).unwrap();
        let index = Index::open(&dir).unwrap();
        let labels: Vec<(u8, u8)> = (0..3)
            .map(|i| index.rec(i).map(|r| (r.labels, r.source)).unwrap())
            .collect();
        assert_eq!(labels, [(0, 0), (1 | 4, parse::WIKT), (16, 0)]);
        assert_eq!(index.rec(2).unwrap().specs[0].av, b'A');
        assert_eq!(index.exact("kappaleita")[0].lemma, "kappale");
        assert_eq!(index.exact("hakkaan")[0].lemma, "hakata");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn extra_words_give_way_to_kotus() {
        let dir = std::env::temp_dir().join(format!("sana-index-extra-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let source = "talo\t\tsubstantiivi\t1\n\
                      että\t\tkonjunktio\t\n\
                      talot\t\tsubstantiivi\t1\twikt\n\
                      esi\t\tsubstantiivi\t27*F\twikt\n";
        build(source, &dir).unwrap();
        let index = Index::open(&dir).unwrap();
        // talot is a form of talo, so not a word of its own
        assert!(index.by_lemma("talot").is_empty());
        let esi = index.by_lemma("esi")[0];
        let etta = index.by_lemma("että")[0];
        // että is also a form of esi, but text reads it as the Kotus word
        assert_eq!(index.lookup_all("että").len(), 2);
        assert_eq!(index.lookup("että"), [etta]);
        assert_eq!(index.lookup("edessä"), [esi]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn dialect_words_count_in_text_only_as_themselves() {
        let dir = std::env::temp_dir().join(format!("sana-index-dialect-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let source = "talo\t\tsubstantiivi\t1\n\
                      ahdaskatseinen\t\tadjektiivi\t\n\
                      kulla\t\tsubstantiivi\t9\tmurt., sms\n\
                      inen\t\tsubstantiivi\t38\tmurt., sms\n\
                      taloinen\t\tadjektiivi\t\n";
        build(source, &dir).unwrap();
        let index = Index::open(&dir).unwrap();
        let kulla = index.by_lemma("kulla")[0];
        assert_eq!(index.rec(kulla).unwrap().source, parse::SMS);
        // pages find it by any form, text only by its base form
        assert_eq!(index.lookup_all("kullan"), [kulla]);
        assert!(index.lookup("kullan").is_empty());
        assert_eq!(index.lookup("kulla"), [kulla]);
        // a dialect head needs a known front: talo+inen, not ahdaskatse+inen
        let taloinen = index.rec(index.by_lemma("taloinen")[0]).unwrap();
        assert_eq!(taloinen.cut, "talo".len());
        assert_eq!(index.rec(index.by_lemma("ahdaskatseinen")[0]).unwrap().cut, 0);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

