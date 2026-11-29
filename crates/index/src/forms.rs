use crate::parse::{GRAD_OPT, PLURAL, Spec};

fn pairs(av: u8) -> &'static [(&'static str, &'static str)] {
    match av {
        b'A' => &[("kk", "k")],
        b'B' => &[("pp", "p")],
        b'C' => &[("tt", "t")],
        b'D' => &[("k", "")],
        b'E' => &[("p", "v")],
        b'F' => &[("t", "d")],
        b'G' => &[("nk", "ng")],
        b'H' => &[("mp", "mm")],
        b'I' => &[("lt", "ll")],
        b'J' => &[("nt", "nn")],
        b'K' => &[("rt", "rr")],
        b'L' => &[("lk", "lj"), ("rk", "rj")],
        b'M' => &[("uk", "uv"), ("yk", "yv")],
        _ => &[],
    }
}

fn replace_last(word: &str, pats: &[(&str, &str)]) -> String {
    let ch: Vec<char> = word.chars().collect();
    let mut best: Option<(usize, usize, &str)> = None;
    for &(from, to) in pats {
        let p: Vec<char> = from.chars().collect();
        if p.is_empty() || ch.len() < p.len() {
            continue;
        }
        for i in (0..=ch.len() - p.len()).rev() {
            if ch[i..i + p.len()] != p[..] {
                continue;
            }
            if p.len() == 1 && ((i > 0 && ch[i - 1] == p[0]) || ch.get(i + 1) == Some(&p[0])) {
                continue;
            }
            if best.map_or(true, |(b, _, _)| i > b) {
                best = Some((i, p.len(), to));
            }
            break;
        }
    }
    match best {
        None => word.to_string(),
        Some((i, n, to)) => {
            let head: String = ch[..i].iter().collect();
            let tail: String = ch[i + n..].iter().collect();
            format!("{head}{to}{tail}")
        }
    }
}

pub fn weaken(w: &str, av: u8) -> String {
    replace_last(w, pairs(av))
}
pub fn strengthen(w: &str, av: u8) -> String {
    let rev: Vec<(&str, &str)> = pairs(av)
        .iter()
        .filter(|p| !p.1.is_empty())
        .map(|&(s, k)| (k, s))
        .collect();
    replace_last(w, &rev)
}
pub fn is_back(word: &str) -> bool {
    for c in word.chars().rev() {
        match c {
            'a' | 'o' | 'u' => return true,
            'ä' | 'ö' | 'y' => return false,
            _ => {}
        }
    }
    false
}

#[derive(Clone, Copy, PartialEq)]
enum G {
    Keep,
    Weak,
    Strong,
}
pub struct Tr {
    g: G,
    simp: bool,
    strip: usize,
    add: String,
}
impl Tr {
    fn new(src: &str) -> Tr {
        let mut s = src.trim();
        let g = if let Some(r) = s.strip_prefix('~') {
            s = r;
            G::Weak
        } else if let Some(r) = s.strip_prefix('^') {
            s = r;
            G::Strong
        } else {
            G::Keep
        };
        let simp = if let Some(r) = s.strip_prefix('$') {
            s = r;
            true
        } else {
            false
        };
        let n = s.bytes().take_while(u8::is_ascii_digit).count();
        Tr {
            g,
            simp,
            strip: s[..n].parse().expect("template needs a strip count"),
            add: s[n..].to_string(),
        }
    }
    fn list(src: &str) -> Vec<Tr> {
        src.split(',').map(Tr::new).collect()
    }

    pub fn apply(&self, lemma: &str, av: u8, back: bool) -> String {
        let mut base = match self.g {
            G::Keep => lemma.to_string(),
            G::Weak => weaken(lemma, av),
            G::Strong => strengthen(lemma, av),
        };
        if self.simp {
            for (f, t) in [("uo", "o"), ("yö", "ö"), ("ie", "e")] {
                if let Some(st) = base.strip_suffix(f) {
                    base = format!("{st}{t}");
                    break;
                }
            }
        }
        let mut b: Vec<char> = base.chars().collect();
        b.truncate(b.len().saturating_sub(self.strip));
        for c in self.add.chars() {
            match c {
                'A' => b.push(if back { 'a' } else { 'ä' }),
                'O' => b.push(if back { 'o' } else { 'ö' }),
                'U' => b.push(if back { 'u' } else { 'y' }),
                'V' => {
                    if let Some(&v) = b.iter().rev().find(|c| "aeiouyäöå".contains(**c)) {
                        b.push(v)
                    }
                }
                c => b.push(c),
            }
        }
        b.into_iter().collect()
    }
}

const NOUNS: &str = "\
1|0|~0|0A|=|0i|~0i|0jen|0jA|0ihin
2|0|~0|0A|=|0i|~0i|0jen,0iden,0itten|0jA,0itA|0ihin
3|0|~0|0tA|=|0i|~0i|0iden,0itten|0itA|0ihin
4|0|~0|0A|=|0i|~0i|0jen|0jA|0ihin
5|0|~0|0A|=|1ei|~1ei|0en|1ejA|1eihin
6|0|~0|0A|=|1ei|~1ei|1eiden,1eitten,0en|1eitA|1eihin
7|1e|~1e|1eA|=|0|~0|0en|0A|0in
8|0|~0|0A|=|0i|~0i|0jen|0jA|0ihin
9|0|~0|0A|=|1oi|~1oi|1ojen|1oja|1oihin
10|0|~0|0A|=|1i|~1i|1ien|1iA|1iin
12|0|~0|0A|=|1Oi|~1Oi|1Oiden,1Oitten|1OitA|1Oihin
17|0|0|0tA|0seen|1i|1i|1iden,1itten|1itA|1isiin
18|0|0|0tA|0hVn|1i|1i|1iden,1itten|1itA|1ihin
19|0|0|0tA|0hVn|$0i|$0i|$0iden,$0itten|$0itA|$0ihin
38|3se|3se|3stA|=|3si|3si|3sten,3sien|3siA|3siin
39|1kse|1kse|0tA|=|1ksi|1ksi|0ten,1ksien|1ksiA|1ksiin
40|1te|1de|1ttA|=|1ksi|1ksi|1ksien|1ksiA|1ksiin
41|^1A|^1A|0tA|^1Aseen|^1i|^1i|^1iden,^1itten,0ten|^1itA|^1isiin
48|^0e|^0e|0ttA|^0eseen|^0i|^0i|^0iden,^0itten|^0itA|^0isiin
";

pub struct Noun {
    sgs: Tr,
    sgw: Tr,
    par: Vec<Tr>,
    ill: Option<Vec<Tr>>,
    pls: Tr,
    plw: Tr,
    genpl: Vec<Tr>,
    parpl: Vec<Tr>,
    illpl: Vec<Tr>,
}
pub struct Tables {
    nouns: Vec<Option<Noun>>,
}
impl Tables {
    pub fn new() -> Tables {
        let mut nouns: Vec<Option<Noun>> = (0..102).map(|_| None).collect();
        for row in NOUNS.lines() {
            let c: Vec<&str> = row.split('|').collect();
            let tn: usize = c[0].parse().unwrap();
            nouns[tn] = Some(Noun {
                sgs: Tr::new(c[1]),
                sgw: Tr::new(c[2]),
                par: Tr::list(c[3]),
                ill: (c[4] != "=").then(|| Tr::list(c[4])),
                pls: Tr::new(c[5]),
                plw: Tr::new(c[6]),
                genpl: Tr::list(c[7]),
                parpl: Tr::list(c[8]),
                illpl: Tr::list(c[9]),
            });
        }
        Tables { nouns }
    }
}

pub type Out = Vec<(&'static str, String)>;

fn attach(stem: &str, end: &str, back: bool) -> String {
    Tr::new(&format!("0{end}")).apply(stem, 0, back)
}
fn noun_forms(t: &Noun, lemma: &str, av: u8, out: &mut Out) {
    let b = is_back(lemma);
    let (sgs, sgw) = (t.sgs.apply(lemma, av, b), t.sgw.apply(lemma, av, b));
    out.push(("nom.sg", lemma.to_string()));
    out.push(("gen.sg", attach(&sgw, "n", b)));
    for p in &t.par {
        out.push(("par.sg", p.apply(lemma, av, b)));
    }
    out.push(("ess.sg", attach(&sgs, "nA", b)));
    out.push(("tra.sg", attach(&sgw, "ksi", b)));
    out.push(("ine.sg", attach(&sgw, "ssA", b)));
    out.push(("ela.sg", attach(&sgw, "stA", b)));
    match &t.ill {
        None => out.push(("ill.sg", attach(&sgs, "Vn", b))),
        Some(l) => {
            for x in l {
                out.push(("ill.sg", x.apply(lemma, av, b)))
            }
        }
    }
    out.push(("ade.sg", attach(&sgw, "llA", b)));
    out.push(("abl.sg", attach(&sgw, "ltA", b)));
    out.push(("all.sg", attach(&sgw, "lle", b)));
    out.push(("abe.sg", attach(&sgw, "ttA", b)));
    out.push(("nom.pl", attach(&sgw, "t", b)));

    let (pls, plw) = (t.pls.apply(lemma, av, b), t.plw.apply(lemma, av, b));
    for x in &t.genpl {
        out.push(("gen.pl", x.apply(lemma, av, b)));
    }
    for x in &t.parpl {
        out.push(("par.pl", x.apply(lemma, av, b)));
    }
    out.push(("ess.pl", attach(&pls, "nA", b)));
    out.push(("tra.pl", attach(&plw, "ksi", b)));
    out.push(("ine.pl", attach(&plw, "ssA", b)));
    out.push(("ela.pl", attach(&plw, "stA", b)));
    for x in &t.illpl {
        out.push(("ill.pl", x.apply(lemma, av, b)));
    }
    out.push(("ade.pl", attach(&plw, "llA", b)));
    out.push(("abl.pl", attach(&plw, "ltA", b)));
    out.push(("all.pl", attach(&plw, "lle", b)));
    out.push(("abe.pl", attach(&plw, "ttA", b)));
    out.push(("ins.pl", attach(&plw, "n", b)));
}

pub fn forms(t: &Tables, lemma: &str, s: Spec) -> Out {
    let mut out: Out = Vec::new();
    let avs: &[u8] = if s.flags & GRAD_OPT != 0 {
        &[s.av, 0]
    } else {
        &[s.av]
    };
    match t.nouns.get(s.tn as usize).and_then(|n| n.as_ref()) {
        Some(n) => {
            for &av in avs {
                noun_forms(n, lemma, av, &mut out)
            }
        }
        None => out.push(("nom.sg", lemma.to_string())),
    }
    if s.flags & PLURAL != 0 {
        out.retain(|(tag, _)| tag.ends_with(".pl"));
    }
    out
}
