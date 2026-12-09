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
        b'L' => &[("lk", "lj"), ("rk", "rj"), ("hk", "hj")],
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

fn vowel(c: char) -> bool {
    "aeiouyäöå".contains(c)
}
pub fn weaken(w: &str, av: u8) -> String {
    // poika, pojan, but taika, taian
    if av == b'D'
        && (w.ends_with("poika") || w.ends_with("aika") && !w.ends_with("taika"))
        && let Some(st) = w.strip_suffix("ika")
    {
        return format!("{st}ja");
    }
    replace_last(w, pairs(av))
}
pub fn strengthen(w: &str, av: u8) -> String {
    if av == b'D' {
        // the k was before the last vowel: hylä(tä), hylkä(än); maa(ta), maka(an)
        let mut ch: Vec<char> = w.chars().collect();
        if let Some(i) = ch.iter().rposition(|&c| vowel(c)) {
            ch.insert(i, 'k');
        }
        return ch.into_iter().collect();
    }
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
        let kept = lemma.chars().count().saturating_sub(self.strip);
        let mut base = match self.g {
            G::Keep => lemma.to_string(),
            G::Weak => weaken(lemma, av),
            // the stem only: the last t of "startata" is not the one to double
            G::Strong => strengthen(&lemma.chars().take(kept).collect::<String>(), av),
        };
        // where a k has dropped out
        let gap = (self.g == G::Weak && av == b'D' && base.chars().count() < lemma.chars().count())
            .then(|| lemma.chars().zip(base.chars()).position(|(l, b)| l != b))
            .flatten();
        if self.g != G::Strong {
            let n = base.chars().count().saturating_sub(self.strip);
            base = base.chars().take(n).collect();
        }
        if self.simp {
            for (f, t) in [("uo", "o"), ("yö", "ö"), ("ie", "e")] {
                if let Some(st) = base.strip_suffix(f) {
                    base = format!("{st}{t}");
                    break;
                }
            }
        }
        let mut b: Vec<char> = base.chars().collect();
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
        // vaa'an, rei'issä, but koon
        if let Some(i) = gap.filter(|&i| i >= 2)
            && vowel(b[i - 2])
            && vowel(b[i - 1])
            && b.get(i) == Some(&b[i - 1])
        {
            b.insert(i, '\'');
        }
        b.into_iter().collect()
    }
}

const VERBS: &str = "\
52|~1|1V|1|~1i|1i|1i|1nUt|~1tAAn|~1tt|1|1essA
53|~1|0|1|~2i|2i|1i|1nUt|~2etAAn|~2ett|1|1essA
54|~1|0|1|3si|3si|1i|1nUt|~2etAAn|~2ett|1|1essA
55|~1|0|1|~2i|2i|1i|1nUt|~2etAAn|~2ett|1|1essA
56|~1|0|1|~2Oi|2Oi|1i|1nUt|~2etAAn|~2ett|1|1essA
57|~1|0|1|~2Oi|2Oi|1i|1nUt|~2etAAn|~2ett|1|1essA
58|~1|1V|1|~2i|2i|2i|1nUt|~1tAAn|~1tt|1|2iessA
59|~1|1V|1|3si|3si|2i|1nUt|~1tAAn|~1tt|1|2iessA
60|~1|1V|1|~2i|2i|2i|1nUt|~1tAAn|~1tt|1|2iessA
61|~1|1V|1|~1|1|1|1nUt|~1tAAn|~1tt|1|1essA
62|2|2|2|2|2|2|2nUt|0An|2t|2|1essA
63|2|2|2|3i|3i|3i|2nUt|0An|2t|2|1essA
64|2|2|2|$2i|$2i|$2i|2nUt|0An|2t|2|1essA
65|2|2|2|3vi|3vi|3vi|2nUt|0An|2t|2|1essA
66|^2e|^2eV|^2e|^2i|^2i|^2i|2sUt|1AAn|1|2|1essA
67|^2e|^2eV|^2e|^2i|^2i|^2i|1Ut|1AAn|2t|2|1essA
68|2|2|2|2|2|2|2nUt|0An|2t|2|1essA
69|1se|1seV|1se|1si|1si|1si|2nnUt|1AAn|1t|1|1essA
70|3kse|3kseV|3kse|3ksi|3ksi|3ksi|2sUt|1AAn|1|2|1essA
71|3e|3keV|3ke|3i|3ki|3ki|2nUt|1AAn|2t|2|1essA
72|^2ne|^2neV|^2ne|^2ni|^2ni|^2ni|2nnUt|1AAn|1t|1|1essA
73|^2A|^2A|^2A|^2si|^2si|^2i|2nnUt|1AAn|1t|1|1essA
74|^2A|^2AA|^2A|^2si|^2si|^2Ai|2nnUt|1AAn|1t|1|1essA
75|^2A|^2AA|^2A|^2si|^2si|^2Ai|2nnUt|1AAn|1t|1|1essA
76|~1|0|1|3si|3si|1i|1nUt|~2etAAn|~2ett|1|1essA
";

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
11|0|0|0A|=|1i,1Oi|1i,1Oi|1ien,1Oiden,1Oitten|1iA,1OitA|1iin,1Oihin
12|0|~0|0A|=|1Oi|~1Oi|1Oiden,1Oitten|1OitA|1Oihin
13|0|~0|0A|=|1Oi|~1Oi|1Ojen|1OjA|1Oihin
14|0|~0|0A|=|1Oi|~1Oi|~1Oiden,~1Oitten|~1OitA|~1Oihin
15|0|0|0A|=|2ei|2ei|2eiden,2eitten|2eitA|2eisiin,2eihin
16|1A|~1A|1AA|=|0|~0|0en|0A|0in
17|0|0|0tA|0seen|1i|1i|1iden,1itten|1itA|1isiin
18|0|0|0tA|0hVn|1i|1i|1iden,1itten|1itA|1ihin
19|0|0|0tA|0hVn|$0i|$0i|$0iden,$0itten|$0itA|$0ihin
20|0|0|0tA|0seen|1i|1i|1iden,1itten|1itA|1isiin
21|0|0|0ta|0hen|0i|0i|0iden,0itten|0ita|0ihin
22|0'|0'|0'ta|0'hen|0'i|0'i|0'iden,0'itten|0'ita|0'ihin
23|1e|1e|1tA|=|0|0|0en|0A|0in
24|1e|1e|1tA|=|0|0|0en|0A|0in
25|1e|~1e|1eA|=|0|~0|0en|0A|0in
26|1e|1e|1tA|=|0|0|0en|0A|0in
27|2te|2de|2ttA|=|0|0|0en|0A|0in
28|2te|2ne|2ttA|=|0|0|0en|0A|0in
29|1e|1e|3stA|=|0|0|0en,3sten|0A|0in
30|1e|1e|3stA|=|0|0|0en|0A|0in
31|3hte|3hde|3htA|=|0|0|0en|0A|0in
32|^0e|^0e|0tA|=|^0i|^0i|0ten,^0ien|^0iA|^0iin
33|^1me|^1me|0tA|=|^1mi|^1mi|^1mien,0ten|^1miA|^1miin
34|^2OmA|^2OmA|0tA|=|^2Omi|^2Omi|^2Omien|^2OmiA|^2Omiin
35|^2imA|^2imA|0tA|=|^2imi|^2imi|^2imien|^2imiA|^2imiin
36|2impA|2immA|0tA|=|2impi|2immi|2impien|2impiA|2impiin
37|2empA|2emmA|0tA|=|2empi|2emmi|2empien|2empiA|2empiin
38|3se|3se|3stA|=|3si|3si|3sten,3sien|3siA|3siin
39|1kse|1kse|0tA|=|1ksi|1ksi|0ten,1ksien|1ksiA|1ksiin
40|1te|1de|1ttA|=|1ksi|1ksi|1ksien|1ksiA|1ksiin
41|^1V|^1V|0tA|^1Vseen|^1i|^1i|^1iden,^1itten,0ten|^1itA|^1isiin
42|1he|1he|0tA|=|1hi|1hi|0ten,1hien|1hiA|1hiin
43|^1e|^1e|0tA|=|^1i|^1i|^1iden,^1itten|^1itA|^1isiin
44|2AA|2AA|0tA|2AAseen|2Ai|2Ai|2Aiden,2Aitten|2AitA|2Aisiin
45|2ante|2anne|1ttA|=|2ansi|2ansi|2ansien|2ansiA|2ansiin
46|2ante|2anne|0tA|=|2ansi|2ansi|2ansien|2ansiA|2ansiin
47|2ee|2ee|0tA|2eeseen|2ei|2ei|2eiden,2eitten|2eitA|2eisiin
48|^0e|^0e|0ttA|^0eseen|^0i|^0i|^0iden,^0itten|^0itA|^0isiin
49|^0e|^0e|0tA|=|^0i|^0i|^0ien,0ten|^0iA|^0iin
";

pub struct Verb {
    pw: Tr,
    p3: Tr,
    a: Tr,
    iw: Tr,
    is: Tr,
    cs: Tr,
    nu: Tr,
    pp: Tr,
    x: Tr,
    ik: Tr,
    i2: Tr,
}
pub struct Noun {
    sgs: Tr,
    sgw: Tr,
    par: Vec<Tr>,
    ill: Option<Vec<Tr>>,
    pls: Vec<Tr>,
    plw: Vec<Tr>,
    genpl: Vec<Tr>,
    parpl: Vec<Tr>,
    illpl: Vec<Tr>,
}
pub struct Tables {
    nouns: Vec<Option<Noun>>,
    verbs: Vec<Option<Verb>>,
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
                pls: Tr::list(c[5]),
                plw: Tr::list(c[6]),
                genpl: Tr::list(c[7]),
                parpl: Tr::list(c[8]),
                illpl: Tr::list(c[9]),
            });
        }
        let mut verbs: Vec<Option<Verb>> = (0..102).map(|_| None).collect();
        for row in VERBS.lines() {
            let c: Vec<&str> = row.split('|').collect();
            let tn: usize = c[0].parse().unwrap();
            let t = |i: usize| Tr::new(c[i]);
            verbs[tn] = Some(Verb {
                pw: t(1),
                p3: t(2),
                a: t(3),
                iw: t(4),
                is: t(5),
                cs: t(6),
                nu: t(7),
                pp: t(8),
                x: t(9),
                ik: t(10),
                i2: t(11),
            });
        }
        Tables { nouns, verbs }
    }
}

pub type Out = Vec<(&'static str, String)>;

/// Tag of what possessive suffixes go on when there is no singular: housu(ni). Not a word.
pub const STEM: &str = "stem";

fn attach(stem: &str, end: &str, back: bool) -> String {
    Tr::new(&format!("0{end}")).apply(stem, 0, back)
}
fn noun_forms(t: &Noun, lemma: &str, av: u8, b: bool, out: &mut Out) {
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

    for x in &t.genpl {
        out.push(("gen.pl", x.apply(lemma, av, b)));
    }
    for x in &t.parpl {
        out.push(("par.pl", x.apply(lemma, av, b)));
    }
    for x in &t.illpl {
        out.push(("ill.pl", x.apply(lemma, av, b)));
    }
    for (pls, plw) in t.pls.iter().zip(&t.plw) {
        let (pls, plw) = (pls.apply(lemma, av, b), plw.apply(lemma, av, b));
        out.push(("ess.pl", attach(&pls, "nA", b)));
        out.push(("tra.pl", attach(&plw, "ksi", b)));
        out.push(("ine.pl", attach(&plw, "ssA", b)));
        out.push(("ela.pl", attach(&plw, "stA", b)));
        out.push(("ade.pl", attach(&plw, "llA", b)));
        out.push(("abl.pl", attach(&plw, "ltA", b)));
        out.push(("all.pl", attach(&plw, "lle", b)));
        out.push(("abe.pl", attach(&plw, "ttA", b)));
        out.push(("ins.pl", attach(&plw, "n", b)));
    }
}

/// Loans that end in a consonant inflect as if there was an i: blues, bluesin.
fn loan(tn: usize, lemma: &str) -> bool {
    (tn == 5 || tn == 6) && !lemma.ends_with(vowel) && !plural_only(tn, 0, lemma)
}
/// The dictionary form is a plural: housut. The inflection type is that of the singular.
fn plural_only(tn: usize, av: u8, lemma: &str) -> bool {
    const SINGULAR: [&str; 4] = ["kredit", "crossfit", "tilsit", "sanskrit"];
    lemma.ends_with('t')
        && match tn {
            5 => av != 0 || lemma.ends_with("it") && !SINGULAR.contains(&lemma),
            22 | 43 | 44 | 46 | 47 => false,
            _ => true,
        }
}
/// The singular that a plural would be of: housu, vaate.
fn singular(t: &Noun, tn: usize, lemma: &str, av: u8, b: bool) -> Option<String> {
    let weak = lemma.strip_suffix('t')?;
    let mut tries = Vec::new();
    for base in [strengthen(weak, av), weak.to_string()] {
        let cut = |n: usize, add: &str| {
            let kept = base.chars().count().saturating_sub(n);
            base.chars()
                .take(kept)
                .chain(add.chars())
                .collect::<String>()
        };
        // housu, saksi, vaate, ratas, avajainen, hius, hohdin
        let ends = [
            (0, ""),
            (1, "i"),
            (1, ""),
            (1, "s"),
            (2, "nen"),
            (3, "s"),
            (2, "n"),
        ];
        for (n, add) in ends {
            tries.push(cut(n, add));
            tries.push(weaken(&cut(n, add), av));
        }
    }
    let end = match tn {
        7 | 16 | 23..=31 => "i",
        38 => "nen",
        39..=42 => "s",
        _ => "",
    };
    tries
        .into_iter()
        .filter(|s| s.ends_with(end))
        .find(|s| attach(&t.sgw.apply(s, av, b), "t", b) == lemma)
}

pub const PRES: [&str; 7] = [
    "pres.1sg",
    "pres.2sg",
    "pres.3sg",
    "pres.1pl",
    "pres.2pl",
    "pres.3pl",
    "pres.pass",
];
pub const PAST: [&str; 7] = [
    "past.1sg",
    "past.2sg",
    "past.3sg",
    "past.1pl",
    "past.2pl",
    "past.3pl",
    "past.pass",
];
pub const COND: [&str; 7] = [
    "cond.1sg",
    "cond.2sg",
    "cond.3sg",
    "cond.1pl",
    "cond.2pl",
    "cond.3pl",
    "cond.pass",
];
pub const POT: [&str; 7] = [
    "pot.1sg", "pot.2sg", "pot.3sg", "pot.1pl", "pot.2pl", "pot.3pl", "pot.pass",
];
pub const IMP: [&str; 6] = [
    "imp.2sg", "imp.3sg", "imp.1pl", "imp.2pl", "imp.3pl", "imp.pass",
];

const SG: [&str; 12] = [
    "nom.sg", "gen.sg", "par.sg", "ess.sg", "tra.sg", "ine.sg", "ela.sg", "ill.sg", "ade.sg",
    "abl.sg", "all.sg", "abe.sg",
];
const PL: [&str; 12] = [
    "nom.pl", "gen.pl", "par.pl", "ess.pl", "tra.pl", "ine.pl", "ela.pl", "ill.pl", "ade.pl",
    "abl.pl", "all.pl", "abe.pl",
];

const PRONOUNS: &str = "\
minä|minä minun minua minuna minuksi minussa minusta minuun minulla minulta minulle minutta||minut|
sinä|sinä sinun sinua sinuna sinuksi sinussa sinusta sinuun sinulla sinulta sinulle sinutta||sinut|
hän|hän hänen häntä hänenä häneksi hänessä hänestä häneen hänellä häneltä hänelle hänettä||hänet|
me|me meidän meitä meinä meiksi meissä meistä meihin meillä meiltä meille meittä||meidät|
te|te teidän teitä teinä teiksi teissä teistä teihin teillä teiltä teille teittä||teidät|
he|he heidän heitä heinä heiksi heissä heistä heihin heillä heiltä heille heittä||heidät|
tämä|tämä tämän tätä tänä täksi tässä tästä tähän tällä tältä tälle tämättä|nämä näiden/näitten näitä näinä näiksi näissä näistä näihin näillä näiltä näille näittä||
tuo|tuo tuon tuota tuona tuoksi tuossa tuosta tuohon tuolla tuolta tuolle tuotta|nuo noiden/noitten noita noina noiksi noissa noista noihin noilla noilta noille noitta||
se|se sen sitä sinä siksi siinä siitä siihen sillä siltä sille sittä|ne niiden/niitten niitä niinä niiksi niissä niistä niihin niillä niiltä niille niittä||
kuka|kuka kenen ketä kenenä keneksi kenessä kenestä keneen kenellä keneltä kenelle kenettä|ketkä keiden/keitten keitä keinä keiksi keissä keistä keihin keillä keiltä keille keittä|kenet|
mikä|mikä minkä mitä minä miksi missä mistä mihin millä miltä mille mittä|mitkä - mitä - - - - - - - - -||
joka|joka jonka jota jona joksi jossa josta johon jolla jolta jolle jotta|jotka joiden/joitten joita joina joiksi joissa joista joihin joilla joilta joille joitta||
";

fn pronoun(lemma: &str, out: &mut Out) {
    let Some(line) = PRONOUNS
        .lines()
        .find(|l| l.split('|').next() == Some(lemma))
    else {
        return;
    };
    let c: Vec<&str> = line.split('|').collect();
    let mut put = |tags: &[&'static str], col: &str| {
        for (t, cell) in tags.iter().zip(col.split(' ')) {
            for f in cell.split('/').filter(|f| !f.is_empty() && *f != "-") {
                out.push((*t, f.to_string()));
            }
        }
    };
    put(&SG, c[1]);
    put(&PL, c[2]);
    put(&["acc.sg"], c[3]);
    put(&["acc.pl"], c[4]);
}

fn past_passive_grade(w: &str) -> u8 {
    let c: Vec<char> = w.chars().collect();
    let n = c.len();
    if n < 4 || c[n - 2] != 't' {
        return 0;
    }
    match c[n - 3] {
        't' => b'C',                                                 // sanottu -> sanotun
        'l' => b'I',                                                 // tultu   -> tullun
        'n' => b'J',                                                 // menty   -> mennyn
        'r' => b'K',                                                 // purtu   -> purrun
        'a' | 'e' | 'i' | 'o' | 'u' | 'y' | 'ä' | 'ö' | 'h' => b'F', // saatu -> saadun, tehty -> tehdyn
        _ => 0,                                                      // juostu -> juostun
    }
}
/// Inflected participles and verbal nouns of a verb, as (form of the verb, case, word).
pub fn participles(t: &Tables, verb: &Out) -> Vec<(&'static str, &'static str, String)> {
    const KINDS: [(&str, u8, Option<u8>); 6] = [
        ("pcp.pres.act", 10, Some(0)),  // sanova
        ("pcp.pres.pass", 10, Some(0)), // sanottava
        ("pcp.past.act", 47, Some(0)),  // sanonut
        ("pcp.past.pass", 1, None),     // sanottu
        ("pcp.neg", 34, Some(b'C')),    // sanomaton
        ("inf4", 38, Some(0)),          // sanominen
    ];
    let mut out = Vec::new();
    for (tag, tn, av) in KINDS {
        let mut words: Vec<&String> = verb.iter().filter(|x| x.0 == tag).map(|x| &x.1).collect();
        words.dedup();
        for w in words {
            let av = av.unwrap_or_else(|| past_passive_grade(w));
            let fs = forms(t, w, Spec { tn, av, flags: 0 });
            out.extend(fs.into_iter().map(|(case, f)| (tag, case, f)));
        }
    }
    out
}
fn derived(t: &Tables, out: &mut Out) {
    let add = participles(t, out);
    out.extend(add.into_iter().map(|(_, _, f)| ("derived", f)));
}
fn defective(tn: usize, l: &str, b: bool, out: &mut Out) {
    out.push(("inf1", l.to_string()));
    out.push(("pres.3sg", l.to_string()));
    let stem = l
        .strip_suffix("aa")
        .or_else(|| l.strip_suffix("ää"))
        .unwrap_or(l);
    if tn == 77 {
        out.push(("past.3sg", format!("{stem}i")));
    }
    out.push(("cond.3sg", attach(stem, "Aisi", b)));
}

fn verb_forms(v: &Verb, l: &str, av: u8, b: bool, out: &mut Out) {
    let ap = |t: &Tr| t.apply(l, av, b);
    let at = |s: &str, e: &str| attach(s, e, b);
    let (pw, p3, a, iw, is) = (ap(&v.pw), ap(&v.p3), ap(&v.a), ap(&v.iw), ap(&v.is));
    let (cs, nu, pp, x, ik, i2) = (
        ap(&v.cs),
        ap(&v.nu),
        ap(&v.pp),
        ap(&v.x),
        ap(&v.ik),
        ap(&v.i2),
    );
    let pe = format!(
        "{}e",
        nu.chars()
            .take(nu.chars().count().saturating_sub(2))
            .collect::<String>()
    );

    let mut put = |tags: &[&'static str], f: Vec<String>| {
        for (t, f) in tags.iter().zip(f) {
            out.push((*t, f));
        }
    };
    let six = |s: &str, s3: String, s3pl: String| {
        vec![
            format!("{s}n"),
            format!("{s}t"),
            s3,
            format!("{s}mme"),
            format!("{s}tte"),
            s3pl,
        ]
    };
    let mut f = six(&pw, p3.clone(), at(&a, "vAt"));
    f.push(pp);
    put(&PRES, f);
    let mut f = six(&iw, is.clone(), at(&is, "vAt"));
    f.push(format!("{x}iin"));
    put(&PAST, f);
    let mut f = vec![
        format!("{cs}sin"),
        format!("{cs}sit"),
        format!("{cs}si"),
        format!("{cs}simme"),
        format!("{cs}sitte"),
        at(&cs, "sivAt"),
    ];
    f.push(at(&x, "Aisiin"));
    put(&COND, f);
    let mut f = vec![
        format!("{pe}n"),
        format!("{pe}t"),
        format!("{pe}e"),
        format!("{pe}mme"),
        format!("{pe}tte"),
        at(&pe, "vAt"),
    ];
    f.push(at(&x, "Aneen"));
    put(&POT, f);
    put(
        &IMP,
        vec![
            pw,
            at(&ik, "kOOn"),
            at(&ik, "kAAmme"),
            at(&ik, "kAA"),
            at(&ik, "kOOt"),
            at(&x, "AkOOn"),
        ],
    );
    put(
        &[
            "inf1",
            "inf2.ine",
            "inf2.ins",
            "inf2.pass",
            "inf3.ine",
            "inf3.ela",
            "inf3.ill",
            "inf3.ade",
            "inf3.abe",
            "inf3.ins",
            "inf4",
            "pcp.pres.act",
            "pcp.pres.pass",
            "pcp.past.act",
            "pcp.past.pass",
            "pcp.agent",
            "pcp.neg",
        ],
        vec![
            l.to_string(),
            i2.clone(),
            format!("{}en", i2.trim_end_matches("essa").trim_end_matches("essä")),
            at(&x, "AessA"),
            at(&a, "mAssA"),
            at(&a, "mAstA"),
            at(&a, "mAAn"),
            at(&a, "mAllA"),
            at(&a, "mAttA"),
            at(&a, "mAn"),
            at(&a, "minen"),
            at(&a, "vA"),
            at(&x, "AvA"),
            nu,
            at(&x, "U"),
            at(&a, "mA"),
            at(&a, "mAtOn"),
        ],
    );
}
/// Whether a word takes a, o and u in its endings. Most words show it in their vowels, but
/// "toimenpide" is "toimen" + "pide" and takes ä: those are listed in harmony.txt.
pub fn harmony_of(lemma: &str) -> bool {
    listed_harmony(lemma).unwrap_or_else(|| is_back(lemma))
}
/// What harmony.txt says of a word, if anything.
pub fn listed_harmony(lemma: &str) -> Option<bool> {
    static LISTED: std::sync::LazyLock<std::collections::HashMap<&str, bool>> =
        std::sync::LazyLock::new(|| {
            include_str!("harmony.txt")
                .lines()
                .filter(|l| !l.starts_with('#'))
                .filter_map(|l| l.split_once(' '))
                .map(|(w, v)| (w, v == "a"))
                .collect()
        });
    // too rare in the examples to tell, and no compound: not "ravin" + "teli"
    const BY_HAND: &[(&str, bool)] = &[("ravinteli", true)];
    LISTED
        .get(lemma)
        .or_else(|| BY_HAND.iter().find(|x| x.0 == lemma).map(|x| &x.1))
        .copied()
}

pub fn forms(t: &Tables, lemma: &str, s: Spec) -> Out {
    forms_in(t, lemma, s, harmony_of(lemma))
}
/// The forms with back (`b`) or front vowels in the endings.
pub fn forms_in(t: &Tables, lemma: &str, s: Spec, b: bool) -> Out {
    let mut out: Out = Vec::new();
    let avs: &[u8] = if s.flags & GRAD_OPT != 0 {
        &[s.av, 0]
    } else {
        &[s.av]
    };
    let tn = s.tn as usize;
    if tn == 101 {
        pronoun(lemma, &mut out);
        if out.is_empty() {
            out.push(("nom.sg", lemma.to_string()));
        }
    } else if tn == 77 || tn == 78 {
        defective(tn, lemma, b, &mut out);
    } else if let Some(v) = t.verbs.get(tn).and_then(|v| v.as_ref()) {
        for &av in avs {
            verb_forms(v, lemma, av, b, &mut out);
        }
        if lemma == "olla" {
            for (tag, f) in &mut out {
                let own = match *tag {
                    "pres.3sg" => "on",
                    "pres.3pl" => "ovat",
                    "pot.1sg" => "lienen",
                    "pot.2sg" => "lienet",
                    "pot.3sg" => "lienee",
                    "pot.1pl" => "lienemme",
                    "pot.2pl" => "lienette",
                    "pot.3pl" => "lienevät",
                    _ => continue,
                };
                *f = own.to_string();
            }
        }
        // seisoin, seisoi, seisova: only the infinitives and the passive are of "seistä"
        if let Some(pre) = lemma.strip_suffix("seistä")
            && let Some(v) = t.verbs.get(52).and_then(|v| v.as_ref())
        {
            let mut o = Out::new();
            verb_forms(v, &format!("{pre}seisoa"), 0, true, &mut o);
            for (tag, f) in &mut out {
                let own =
                    tag.starts_with("inf1") || tag.starts_with("inf2") || tag.contains("pass");
                if let Some(x) = o.iter().find(|x| x.0 == *tag).filter(|_| !own) {
                    *f = x.1.clone();
                }
            }
        }
        derived(t, &mut out);
    } else {
        match t.nouns.get(tn).and_then(|n| n.as_ref()) {
            Some(n) => {
                for &av in avs {
                    if plural_only(tn, av, lemma) {
                        let Some(one) = singular(n, tn, lemma, av, b) else {
                            out.push(("nom.pl", lemma.to_string()));
                            continue;
                        };
                        let mut all = Out::new();
                        noun_forms(n, &one, av, b, &mut all);
                        out.push((STEM, n.sgs.apply(&one, av, b)));
                        out.extend(all.into_iter().filter(|x| x.0.ends_with(".pl")));
                    } else if loan(tn, lemma) {
                        noun_forms(n, &format!("{lemma}i"), av, b, &mut out);
                        for x in out.iter_mut().filter(|x| x.0 == "nom.sg") {
                            x.1 = lemma.to_string();
                        }
                    } else {
                        noun_forms(n, lemma, av, b, &mut out);
                        // kynsi, kynnen, but korsi, korren and jälsi, jällen
                        if tn == 28
                            && let Some(stem) = lemma.strip_suffix("si")
                            && let Some(c) = stem.chars().last().filter(|&c| c != 'n')
                        {
                            let weak = format!("{stem}n");
                            for (_, f) in &mut out {
                                if let Some(rest) = f.strip_prefix(&weak) {
                                    *f = format!("{stem}{c}{rest}");
                                }
                            }
                        }
                        // paras, parhaan
                        if let Some(pre) = lemma.strip_suffix("paras") {
                            for (_, f) in &mut out {
                                for (from, to) in [("paraa", "parhaa"), ("parai", "parhai")] {
                                    if let Some(rest) = f.strip_prefix(&format!("{pre}{from}")) {
                                        *f = format!("{pre}{to}{rest}");
                                    }
                                }
                            }
                        }
                        // a short vowel stays in the plural: pro, proiden (but maa, maiden)
                        let mut end = lemma.chars().rev();
                        if tn == 18
                            && end.next().is_some_and(vowel)
                            && end.next().is_some_and(|c| !vowel(c))
                        {
                            let short = &lemma
                                [..lemma.len() - lemma.chars().last().map_or(0, char::len_utf8)];
                            for (tag, f) in &mut out {
                                if tag.ends_with(".pl")
                                    && *tag != "nom.pl"
                                    && let Some(rest) = f.strip_prefix(short)
                                {
                                    *f = format!("{lemma}{rest}");
                                }
                            }
                        }
                    }
                }
            }
            None => out.push(("nom.sg", lemma.to_string())),
        }
    }
    if s.flags & PLURAL != 0 {
        out.retain(|(tag, _)| tag.ends_with(".pl"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inflects_by_type() {
        let t = Tables::new();
        for (lemma, tn, av, tag, form) in [
            ("nukkua", 52, b'A', "pres.1sg", "nukun"),
            ("nukkua", 52, b'A', "pres.3sg", "nukkuu"),
            ("liukua", 52, b'D', "pres.1sg", "liu'un"),
            ("viedä", 64, 0, "past.3sg", "vei"),
            ("lyödä", 64, 0, "past.3sg", "löi"),
            ("juoda", 64, 0, "past.3sg", "joi"),
            ("myydä", 63, 0, "past.3sg", "myi"),
            ("jäädä", 63, 0, "past.3sg", "jäi"),
            ("saada", 63, 0, "past.3sg", "sai"),
            ("hylätä", 73, b'D', "pres.1sg", "hylkään"),
            ("maata", 73, b'D', "past.3sg", "makasi"),
            ("koota", 74, b'D', "pres.1sg", "kokoan"),
            ("paeta", 72, b'D', "pres.3sg", "pakenee"),
            ("olla", 67, 0, "pres.3sg", "on"),
            ("seistä", 66, 0, "past.3sg", "seisoi"),
            ("seistä", 66, 0, "pres.pass", "seistään"),
            ("pro", 18, 0, "gen.pl", "proiden"),
            ("paras", 41, 0, "gen.sg", "parhaan"),
            ("korsi", 28, b'K', "gen.sg", "korren"),
            ("korsi", 28, b'K', "par.sg", "kortta"),
            ("jälsi", 28, b'I', "nom.pl", "jället"),
            ("kynsi", 28, b'J', "gen.sg", "kynnen"),
            ("paras", 41, 0, "par.pl", "parhaita"),
            ("paras", 41, 0, "par.sg", "parasta"),
            ("toimenpide", 48, b'F', "par.sg", "toimenpidettä"),
            ("maa", 18, 0, "gen.pl", "maiden"),
            ("kaunis", 41, 0, "gen.sg", "kauniin"),
            ("kirves", 41, 0, "ill.sg", "kirveeseen"),
            ("hidas", 41, b'F', "gen.sg", "hitaan"),
            ("ruis", 41, b'D', "gen.sg", "rukiin"),
            ("varas", 41, b'D', "par.pl", "varkaita"),
            ("koe", 48, b'D', "gen.sg", "kokeen"),
            ("lahje", 48, b'L', "gen.sg", "lahkeen"),
            ("tytär", 32, b'C', "gen.sg", "tyttären"),
            ("ydin", 33, b'F', "gen.sg", "ytimen"),
            ("soitin", 33, b'C', "par.pl", "soittimia"),
            ("kannel", 49, b'J', "gen.sg", "kantelen"),
            ("aika", 9, b'D', "gen.sg", "ajan"),
            ("poika", 10, b'D', "ine.pl", "pojissa"),
            ("taika", 9, b'D', "gen.sg", "taian"),
            ("vaaka", 9, b'D', "gen.sg", "vaa'an"),
            ("reikä", 10, b'D', "ine.pl", "rei'issä"),
            ("koko", 1, b'D', "gen.sg", "koon"),
            ("blues", 5, 0, "gen.sg", "bluesin"),
            ("internet", 5, 0, "ine.sg", "internetissä"),
            ("housut", 1, 0, "nom.pl", "housut"),
            ("housut", 1, 0, "par.pl", "housuja"),
            ("sakset", 7, 0, "ine.pl", "saksissa"),
            ("häät", 18, 0, "ill.pl", "häihin"),
            ("tikkaat", 41, b'A', "par.pl", "tikkaita"),
            ("hohtimet", 33, b'F', "ade.pl", "hohtimilla"),
            ("avajaiset", 38, 0, "ine.pl", "avajaisissa"),
            ("urut", 1, b'D', "par.pl", "urkuja"),
        ] {
            let fs = forms(&t, lemma, Spec { tn, av, flags: 0 });
            let got: Vec<_> = fs.iter().filter(|f| f.0 == tag).map(|f| &f.1).collect();
            assert!(
                got.iter().any(|f| *f == form),
                "{lemma} {tag}: {got:?}, not {form}"
            );
        }
    }

    #[test]
    fn verbs_with_a_weak_infinitive_have_strong_persons() {
        let t = Tables::new();
        for (lemma, tn, av, pres, past, passive) in [
            ("ajatella", 67, b'C', "ajattelen", "ajatteli", "ajatellaan"),
            (
                "valehdella",
                67,
                b'F',
                "valehtelen",
                "valehteli",
                "valehdellaan",
            ),
            (
                "rangaista",
                66,
                b'G',
                "rankaisen",
                "rankaisi",
                "rangaistaan",
            ),
            ("startata", 73, b'C', "starttaan", "starttasi", "startataan"),
            ("kävellä", 67, 0, "kävelen", "käveli", "kävellään"),
        ] {
            let fs = forms(&t, lemma, Spec { tn, av, flags: 0 });
            let get = |tag| &fs.iter().find(|f| f.0 == tag).unwrap().1;
            assert_eq!(get("pres.1sg"), pres);
            assert_eq!(get("past.3sg"), past);
            assert_eq!(get("pres.pass"), passive);
        }
    }
}
