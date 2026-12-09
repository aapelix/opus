pub const RARE: u8 = 1;
pub const GRAD_OPT: u8 = 2;
pub const PLURAL: u8 = 4;
pub const SPECIAL: u8 = 98;

pub const SUBST: u16 = 1 << 0;
pub const ADJ: u16 = 1 << 1;
pub const VERB: u16 = 1 << 2;
pub const ADV: u16 = 1 << 3;
pub const INTERJ: u16 = 1 << 4;
pub const PRON: u16 = 1 << 5;
pub const NUM: u16 = 1 << 6;
pub const CONJ: u16 = 1 << 7;
pub const PREP: u16 = 1 << 8;
pub const POSTP: u16 = 1 << 9;
pub const ABBR: u16 = 1 << 10;
pub const NEG: u16 = 1 << 11;

/// Usage labels and the source mark, from the optional fifth column ("vanh., murt., sms").
pub const LABELS: [(&str, u8); 7] = [
    ("vanh.", 1 << 0),
    ("vanhahk.", 1 << 1),
    ("murt.", 1 << 2),
    ("ark.", 1 << 3),
    ("sl.", 1 << 4),
    ("harv.", 1 << 5),
    ("run.", 1 << 6),
];
/// Where a headword comes from when it is not Kotus's (source 0): English Wiktionary,
/// Vanhan kirjasuomen sanakirja, Suomen murteiden sanakirja.
pub const SOURCES: [&str; 4] = ["", "wikt", "vks", "sms"];
pub const WIKT: u8 = 1;
pub const VKS: u8 = 2;
pub const SMS: u8 = 3;

fn source_of(s: &str) -> u8 {
    s.split(',')
        .find_map(|t| SOURCES.iter().skip(1).position(|n| *n == t.trim()))
        .map_or(0, |i| i as u8 + 1)
}

fn label_mask(s: &str) -> u8 {
    s.split(',')
        .filter_map(|t| LABELS.iter().find(|(n, _)| *n == t.trim()))
        .fold(0, |m, (_, b)| m | b)
}

#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub struct Spec {
    pub tn: u8,
    pub av: u8,
    pub flags: u8,
}

#[derive(Clone, Copy)]
pub struct Entry<'a> {
    pub lemma: &'a str,
    pub pos: u16,
    pub homonym: u8,
    pub specs: [Spec; 3],
    pub labels: u8,
    /// index into SOURCES
    pub source: u8,
}

pub struct Bad<'a> {
    pub line: u32,
    pub lemma: &'a str,
    pub field: &'a str,
}

fn pos_mask(s: &str) -> u16 {
    s.split(|c: char| !c.is_alphabetic()).fold(0, |m, t| {
        m | match t {
            "substantiivi" => SUBST,
            "adjektiivi" => ADJ,
            "verbi" => VERB,
            "adverbi" => ADV,
            "interjektio" => INTERJ,
            "pronomini" => PRON,
            "numeraali" => NUM,
            "konjunktio" | "alistuskonjunktio" | "rinnastuskonjunktio" => CONJ,
            "prepositio" => PREP,
            "postpositio" => POSTP,
            "lyhenne" => ABBR,
            "kieltoverbi" => NEG,
            _ => 0,
        }
    })
}
pub fn may_inflect(pos: u16) -> bool {
    pos == 0 || pos & (SUBST | ADJ | VERB | PRON | NUM) != 0
}
pub fn is_prefix(lemma: &str) -> bool {
    lemma.ends_with(['-', '\u{2010}', '\u{2011}'])
}

fn parse_spec(part: &str) -> Option<Spec> {
    let mut p = part.trim();
    let mut flags = 0;
    if let Some(inner) = p.strip_prefix('(').and_then(|x| x.strip_suffix(')')) {
        p = inner.trim();
        flags |= RARE;
    }
    if let Some(rest) = p.strip_prefix("mon.") {
        p = rest.trim();
        flags |= PLURAL;
    }
    let (n, a) = p.split_once('*').unwrap_or((p, ""));
    let tn: u8 = n.trim().parse().ok()?;
    let a = a.trim();
    let (a, opt) = match a.strip_prefix('(').and_then(|x| x.strip_suffix(')')) {
        Some(inner) => (inner.trim(), GRAD_OPT),
        None => (a, 0),
    };
    let av = match a.as_bytes() {
        [] => 0,
        [c @ b'A'..=b'M'] => *c,
        _ => return None,
    };
    if av != 0 {
        flags |= opt;
    }
    Some(Spec { tn, av, flags })
}
fn parse_infl(s: &str) -> Option<[Spec; 3]> {
    let mut out = [Spec::default(); 3];
    if s.is_empty() {
        return Some(out);
    }
    if !s.bytes().any(|b| b.is_ascii_digit()) {
        out[0] = Spec {
            tn: SPECIAL,
            ..Default::default()
        };
        return Some(out);
    }
    for (i, part) in s.split(',').enumerate() {
        *out.get_mut(i)? = parse_spec(part)?;
    }
    Some(out)
}

pub fn parse(src: &str) -> (Vec<Entry<'_>>, Vec<Bad<'_>>) {
    let src = src.strip_prefix('\u{feff}').unwrap_or(src);
    let mut out = Vec::with_capacity(src.len() / 28);
    let mut bad = Vec::new();

    for (n, line) in src.lines().enumerate() {
        let mut c = line.split('\t');
        let lemma = c.next().unwrap_or("").trim();
        if lemma.is_empty() || (n == 0 && lemma == "Hakusana") {
            continue;
        }

        let homonym = c.next().and_then(|h| h.trim().parse().ok()).unwrap_or(0);
        let pos_raw = c.next().unwrap_or("").trim();
        let infl_raw = c.next().unwrap_or("").trim();
        let extra = c.next().unwrap_or("");
        let (labels, source) = (label_mask(extra), source_of(extra));

        let pos = pos_mask(pos_raw);
        if pos == 0 && !pos_raw.is_empty() {
            bad.push(Bad {
                line: n as u32 + 1,
                lemma,
                field: pos_raw,
            });
        }
        let specs = parse_infl(infl_raw).unwrap_or_else(|| {
            bad.push(Bad {
                line: n as u32 + 1,
                lemma,
                field: infl_raw,
            });
            Default::default()
        });
        out.push(Entry {
            lemma,
            pos,
            homonym,
            specs,
            labels,
            source,
        });
    }
    (out, bad)
}
