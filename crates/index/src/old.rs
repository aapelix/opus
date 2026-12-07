//! 19th-century Finnish spelling -> modern spelling, word by word.
//!
//! Rules only *propose* spellings; one is accepted only if the word-form index knows it. A word no rule
//! can turn into a known form keeps its old shape (apart from w -> v), so nothing is invented.

use crate::{
    Index,
    harvest::{is_verb, possessive_stems},
};

const VOWELS: &str = "aeiouyäö";
const CLITICS: &[&str] = &[
    "kaan", "kään", "kin", "han", "hän", "pas", "päs", "pa", "pä", "ko", "kö",
];

/// Words whose modern shape no rule reaches, or whose old shape happens to be another modern word.
const FIXED: &[(&str, &str)] = &[
    ("ele", "älä"), // a proverb's "ele" is never the noun "ele"
    ("elä", "älä"),
    ("elkää", "älkää"),
    ("elköön", "älköön"),
    ("elkämme", "älkäämme"),
    ("ompi", "on"),
    ("onpi", "on"),
    ("kuki", "kukin"),
    ("miki", "mikin"),
    ("äiä", "äijä"),
    ("äiän", "äijän"),
    ("äitin", "äidin"),
    ("kewiät", "kevät"),
    ("warahin", "varahin"),
    ("mettä", "metsä"),
    ("kell'", "kellä"),
    ("sill'", "sillä"),
];

/// The index has no regular comparatives: korkeammalle is known if korkea is an adjective.
fn comparative(idx: &Index, w: &str) -> bool {
    ["mpi", "mman", "mpaa", "mpää", "mma", "mmä", "mmi", "mpa", "mpä", "mpi"]
        .iter()
        .filter_map(|m| w.rfind(m).filter(|&i| i > 2 && w.len() - i <= m.len() + 5))
        .any(|i| {
            let stem = &w[..i];
            let adj = |f: &str| {
                idx.lookup(f)
                    .iter()
                    .any(|&id| idx.rec(id).is_some_and(|r| r.pos & crate::parse::ADJ != 0))
            };
            // korkea-mpi, and vanha -> vanhe-mpi; the genitive gives the stem of the rest (kalliin -> kallii-mpi)
            adj(stem)
                || adj(&format!("{stem}n"))
                || stem
                    .strip_suffix('e')
                    .is_some_and(|s| adj(&format!("{s}a")) || adj(&format!("{s}ä")))
        })
}

fn vowel(c: char) -> bool {
    VOWELS.contains(c)
}

/// Dictionary entries of a form, also through possessive suffixes and clitics (talonsakin -> talo).
pub fn resolve(idx: &Index, w: &str) -> Vec<u32> {
    let direct = |w: &str| {
        let ids = idx.lookup(w);
        if !ids.is_empty() {
            return ids;
        }
        possessive_stems(w)
            .iter()
            .map(|s| idx.lookup(s))
            .find(|f| !f.is_empty())
            .unwrap_or_default()
    };
    let ids = direct(w);
    if !ids.is_empty() {
        return ids;
    }
    CLITICS
        .iter()
        .filter_map(|c| w.strip_suffix(c))
        .filter(|s| s.chars().count() >= 2)
        .map(direct)
        .find(|f| !f.is_empty())
        .unwrap_or_default()
}

/// Spellings one rule away, most trustworthy rule first.
fn variants(idx: &Index, w: &str) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    let c: Vec<char> = w.chars().collect();
    let last_vowel = |s: &str| s.chars().next_back().filter(|&x| vowel(x));

    // waikk' -> vaikka
    if let Some(s) = w.strip_suffix('\'') {
        let ends: &[&str] = if last_vowel(s).is_some() {
            &["", "a", "ä", "e", "n"] // en tunnu' -> tunnu, arwa' -> arvaa
        } else {
            &["a", "ä", "i", "e", "n"]
        };
        v.extend(ends.iter().map(|e| format!("{s}{e}")));
        return v;
    }
    // jotaki -> jotakin
    if w.ends_with("ki") {
        v.push(format!("{w}n"));
    }
    // menepi -> menee, saapi -> saa
    if let Some(s) = w.strip_suffix("pi") {
        if let Some(x) = last_vowel(s) {
            for form in [format!("{s}{x}"), s.to_string()] {
                let verb = |&id: &u32| idx.rec(id).is_some_and(|r| is_verb(&r));
                if idx.lookup(&form).iter().any(verb) {
                    v.push(form);
                }
            }
        }
    }
    for (from, to) in [
        ("llen", "lle"),    // joillen -> joille
        ("mma", "mme"),     // olemma -> olemme
        ("mmä", "mme"),
        ("nunna", "nut"),   // kuolnunna -> kuollut
        ("nynnä", "nyt"),   // särkenynnä -> särkenyt
        ("tonna", "ton"),     // paidatonna -> paidaton
        ("tönnä", "tön"),
        ("hia", "ita"),     // viisahia -> viisaita
        ("hiä", "itä"),
        ("hilla", "illa"),  // rikkahilla -> rikkailla
        ("hillä", "illä"),
    ] {
        if let Some(s) = w.strip_suffix(from) {
            v.push(format!("{s}{to}"));
        }
    }
    // tarpehia -> tarpeita, kankahat -> kankaat, kalliohon -> kallioon: h between vowels is lost
    for i in 3..c.len().saturating_sub(1) {
        if c[i] == 'h' && vowel(c[i - 1]) && vowel(c[i + 1]) {
            v.push(c[..i].iter().chain(&c[i + 1..]).collect());
        }
    }
    // elämätä -> elämää, rahata -> rahaa
    for e in ["ta", "tä"] {
        if let Some(s) = w.strip_suffix(e) {
            if let Some(x) = last_vowel(s).filter(|x| "aä".contains(*x)) {
                v.push(format!("{s}{x}"));
            }
        }
    }
    // leppiä, kaloa -> kalaa, juhloa -> juhlaa
    for (from, to) in [("oa", "aa"), ("öä", "ää"), ("eä", "ää")] {
        if let Some(s) = w.strip_suffix(from) {
            v.push(format!("{s}{to}"));
        }
    }
    let mut inside = |from: &str, to: &str| {
        for (i, _) in w.match_indices(from) {
            if i > 0 {
                v.push(format!("{}{to}{}", &w[..i], &w[i + from.len()..]));
            }
        }
    };
    for (from, to) in [
        ("ia", "ea"),   // sokia -> sokea, waikia -> vaikea
        ("iä", "eä"),
        ("ia", "ija"),  // sia -> sija, tekiä -> tekijä
        ("iä", "ijä"),
        ("iu", "eu"),
        ("ios", "ijos"),
        ("oinen", "onen"), // hewoinen -> hevonen
        ("oise", "ose"),
        ("oist", "ost"),
        ("one", "oine"), // toimonen, wähäpätönen -> vähäpätöinen
        ("öne", "öine"),
        ("ane", "aine"), // mukanen -> mukainen
        ("äne", "äine"),
        ("ase", "aise"),
        ("äse", "äise"),
        ("ua", "uva"),  // saua -> sauva
        ("uo", "uvo"),  // neuo -> neuvo
        ("yä", "yvä"),
        ("yö", "yvö"),
    ] {
        inside(from, to);
    }
    v
}

/// The modern spelling of one lower-case word.
pub fn word(idx: &Index, old: &str) -> String {
    if let Some((_, new)) = FIXED.iter().find(|(o, _)| *o == old) {
        return new.to_string();
    }
    let w = old.replace('w', "v");
    let w = match w.strip_suffix('\'') {
        Some(s) => format!("{}'", s.replace('\'', "")),
        None => w.replace('\'', ""),
    };
    let known = |w: &str| !resolve(idx, w).is_empty() || comparative(idx, w);
    if known(&w) {
        return w;
    }
    // sokiallenki: modernise "sokiallen", then add -kin back
    if let Some(s) = w.strip_suffix("ki").filter(|s| s.chars().count() >= 4) {
        let m = word(idx, s);
        if known(&m) {
            return format!("{m}kin");
        }
    }
    let first = variants(idx, &w);
    if let Some(x) = first.iter().find(|x| known(x)) {
        return x.clone();
    }
    if w.chars().count() >= 5 {
        for x in &first {
            if let Some(y) = variants(idx, x).into_iter().find(|y| known(y)) {
                return y;
            }
        }
    }
    w
}

/// A whole text, keeping punctuation and capitals.
pub fn text(idx: &Index, s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut cur = String::new();
    for c in s.chars().chain(std::iter::once('\n')) {
        if c.is_alphabetic() || (c == '\'' && !cur.is_empty()) {
            cur.push(c);
            continue;
        }
        if !cur.is_empty() {
            let new = word(idx, &cur.to_lowercase());
            if cur.starts_with(char::is_uppercase) {
                let mut ch = new.chars();
                out.extend(ch.next().into_iter().flat_map(char::to_uppercase));
                out.push_str(ch.as_str());
            } else {
                out.push_str(&new);
            }
            cur.clear();
        }
        out.push(c);
    }
    out.pop();
    out
}
