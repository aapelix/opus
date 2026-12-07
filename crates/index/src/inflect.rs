//! Forms that are made of other forms: with possessive suffixes, in the negative, compared.

use crate::{
    forms::{COND, IMP, Out, PAST, POT, PRES, Tables, forms},
    parse::Spec,
    rewrite::{Forms, with_possessive},
    syllables::count,
};

/// minun, sinun, hänen, meidän, teidän
pub const OWNERS: [&str; 5] = ["ni", "si", "nsa", "mme", "nne"];
const TO_BE_NOT: [&str; 7] = ["en", "et", "ei", "emme", "ette", "eivät", "ei"];

fn of<'a>(out: &'a Out, tag: &'a str) -> impl Iterator<Item = &'a str> {
    out.iter().filter(move |x| x.0 == tag).map(|x| x.1.as_str())
}
fn unique(mut v: Vec<String>) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    v.retain(|f| seen.insert(f.clone()));
    v
}
fn drop_end(s: &str, n: usize) -> String {
    let kept = s.chars().count().saturating_sub(n);
    s.chars().take(kept).collect()
}

/// A case with one of `OWNERS`: "ine.sg" and "ni" is talossani. The comitative is "com.pl".
pub fn possessive(out: &Out, tag: &'static str, owner: &str) -> Vec<String> {
    if tag == "com.pl" {
        let end = if owner == "nsa" { "en" } else { owner };
        return unique(comitative_stems(out).map(|s| format!("{s}{end}")).collect());
    }
    let all: Forms = out.iter().map(|(t, f)| ((*t, ""), f.clone())).collect();
    unique(
        of(out, tag)
            .filter_map(|f| with_possessive(&all, (tag, ""), f, owner))
            .collect(),
    )
}
/// taloine(en)
fn comitative_stems(out: &Out) -> impl Iterator<Item = String> {
    of(out, "ess.pl").map(|f| format!("{}ne", drop_end(f, 2)))
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Mood {
    Present,
    Past,
    Conditional,
    Potential,
}
use Mood::*;

fn plural_participle(p: &str) -> String {
    format!("{}eet", drop_end(p, 2)) // puhunut, puhuneet
}
fn participles(out: &Out, person: usize) -> Vec<String> {
    match person {
        6 => of(out, "pcp.past.pass").map(str::to_string).collect(),
        3..6 => of(out, "pcp.past.act").map(plural_participle).collect(),
        _ => of(out, "pcp.past.act").map(str::to_string).collect(),
    }
}
/// Puts a word or two before each form.
fn after(first: &str, v: Vec<String>) -> Vec<String> {
    unique(v.into_iter().map(|f| format!("{first} {f}")).collect())
}

/// "en puhu". Persons are in the order of `PRES`, the passive last.
pub fn negative(out: &Out, mood: Mood, person: usize) -> Vec<String> {
    let passive = person == 6;
    let of = |tag: &str, n: usize| of(out, tag).map(|f| drop_end(f, n)).collect();
    let v = match (mood, passive) {
        (Present, false) => of(IMP[0], 0),      // puhu
        (Present, true) => of(PRES[6], 2),      // puhuta(an)
        (Past, _) => participles(out, person),  // puhunut
        (Conditional, false) => of(COND[2], 0), // puhuisi
        (Conditional, true) => of(COND[6], 2),  // puhuttaisi(in)
        (Potential, false) => of(POT[0], 1),    // puhune(n)
        (Potential, true) => of(POT[6], 2),     // puhuttane(en)
    };
    after(TO_BE_NOT[person], v)
}

/// "olen puhunut", "olin puhunut", "olisin puhunut", "lienen puhunut".
pub fn perfect(t: &Tables, out: &Out, mood: Mood, person: usize) -> Vec<String> {
    let tags = match mood {
        Present => PRES,
        Past => PAST,
        Conditional => COND,
        Potential => POT,
    };
    // the passive is "on puhuttu"
    let tag = tags[if person == 6 { 2 } else { person }];
    let be = forms(
        t,
        "olla",
        Spec {
            tn: 67,
            av: 0,
            flags: 0,
        },
    );
    let Some(be) = be.iter().find(|x| x.0 == tag) else {
        return vec![];
    };
    after(&be.1, participles(out, person))
}
/// "en ole puhunut", "en ollut puhunut", "en olisi puhunut", "en liene puhunut".
pub fn negative_perfect(out: &Out, mood: Mood, person: usize) -> Vec<String> {
    let be = match mood {
        Present => "ole",
        Past if (3..6).contains(&person) => "olleet",
        Past => "ollut",
        Conditional => "olisi",
        Potential => "liene",
    };
    after(
        &format!("{} {be}", TO_BE_NOT[person]),
        participles(out, person),
    )
}
/// "älä puhu". In the order of `IMP`.
pub fn negative_imperative(out: &Out, person: usize) -> Vec<String> {
    const NOT: [&str; 6] = ["älä", "älköön", "älkäämme", "älkää", "älkööt", "älköön"];
    let (tag, n) = match person {
        0 => (IMP[0], 0),
        5 => (IMP[5], 2), // puhuttako(on)
        _ => (IMP[1], 2), // puhuko(on)
    };
    after(NOT[person], of(out, tag).map(|f| drop_end(f, n)).collect())
}
/// "puhuakseen"
pub fn long_infinitive(out: &Out) -> Vec<String> {
    unique(of(out, "inf1").map(|f| format!("{f}kseen")).collect())
}
/// "puhumaisillaan"
pub fn fifth_infinitive(out: &Out) -> Vec<String> {
    of(out, "inf3.ine")
        .map(|f| {
            let end = if f.ends_with('a') {
                "isillaan"
            } else {
                "isillään"
            };
            format!("{}{end}", drop_end(f, 3))
        })
        .collect()
}

pub struct Comparison {
    /// suurempi, suurin
    pub comparative: Vec<String>,
    pub superlative: Vec<String>,
    /// suuresti, suuremmin, suurimmin
    pub adverb: Vec<String>,
    pub adverb_comparative: Vec<String>,
    pub adverb_superlative: Vec<String>,
}

/// How an adjective compares. `None` when it does not.
pub fn comparison(out: &Out, lemma: &str, cut: usize, specs: &[Spec; 3]) -> Option<Comparison> {
    let head = lemma.get(cut..)?;
    if specs
        .iter()
        .any(|s| matches!(s.tn, 16 | 36 | 37 | 45 | 50..))
        || head == "paras"
    {
        return None;
    }
    let pre = &lemma[..cut];
    let irregular = match head {
        "hyvä" => Some([
            &["parempi"][..],
            &["paras"],
            &["hyvin"],
            &["paremmin"],
            &["parhaiten"],
        ]),
        "pitkä" => Some([
            &["pidempi", "pitempi"][..],
            &["pisin"],
            &["pitkästi"],
            &["pidemmin", "pitemmin"],
            &["pisimmin"],
        ]),
        _ => None,
    };
    if let Some(forms) = irregular {
        let [a, b, c, d, e] = forms.map(|v| v.iter().map(|f| format!("{pre}{f}")).collect());
        return Some(Comparison {
            comparative: a,
            superlative: b,
            adverb: c,
            adverb_comparative: d,
            adverb_superlative: e,
        });
    }
    let stems = unique(of(out, "gen.sg").map(|f| drop_end(f, 1)).collect());
    if stems.is_empty() {
        return None;
    }
    let mut c = Comparison {
        comparative: vec![],
        superlative: vec![],
        adverb: vec![],
        adverb_comparative: vec![],
        adverb_superlative: vec![],
    };
    for s in stems {
        let mut end = s.chars().rev();
        let (last, before) = (end.next()?, end.next()?);
        let vowel = |c| "aeiouyäö".contains(c);
        // vanha, vanhempi, but mukava, mukavampi
        let short =
            matches!(last, 'a' | 'ä') && !vowel(before) && count(s.get(cut..).unwrap_or(&s)) == 2;
        let more = if short {
            format!("{}e", drop_end(&s, 1))
        } else {
            s.clone()
        };
        let most = match (before, last) {
            ('i', 'i') => format!("{}e", drop_end(&s, 2)), // kaunii(n), kaunein
            (_, 'i') => format!("{}e", drop_end(&s, 1)),   // kilti(n), kiltein
            (_, 'e') if specs[0].tn == 27 => format!("{}s", drop_end(&s, 2)), // uude(n), uusin
            (_, 'a' | 'ä' | 'e') => drop_end(&s, 1),       // vanha(n), vanhin
            (b, l) if b == l => drop_end(&s, 1),
            _ => s.clone(), // helpo(n), helpoin
        };
        let sti = format!("{s}sti");
        c.comparative.push(format!("{more}mpi"));
        c.superlative.push(format!("{most}in"));
        c.adverb.push(sti);
        c.adverb_comparative.push(format!("{more}mmin"));
        c.adverb_superlative.push(format!("{most}immin"));
    }
    Some(c)
}

impl Comparison {
    /// Every inflected form of the compared adjective, and the compared adverbs, except of those
    /// that are in the dictionary.
    pub fn all_forms(&self, t: &Tables, known: impl Fn(&str) -> bool) -> Vec<String> {
        let mut out = Vec::new();
        for f in self.comparative.iter().filter(|f| !known(f)) {
            let spec = Spec {
                tn: 16,
                av: b'H',
                flags: 0,
            };
            out.extend(forms(t, f, spec).into_iter().map(|x| x.1));
        }
        for f in self.superlative.iter().filter(|f| !known(f)) {
            // "paras" is a word of its own
            if f.ends_with("in") {
                let spec = Spec {
                    tn: 36,
                    av: 0,
                    flags: 0,
                };
                out.extend(forms(t, f, spec).into_iter().map(|x| x.1));
            }
        }
        out.extend(self.adverb_comparative.iter().cloned());
        out.extend(self.adverb_superlative.iter().cloned());
        out.retain(|f| !known(f));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(tn: u8, av: u8) -> Spec {
        Spec { tn, av, flags: 0 }
    }
    fn of(lemma: &str, tn: u8, av: u8) -> Out {
        forms(&Tables::new(), lemma, spec(tn, av))
    }

    #[test]
    fn possessive_suffixes() {
        for (lemma, tn, av, tag, owner, form) in [
            ("talo", 1, 0, "nom.sg", "ni", "taloni"),
            ("talo", 1, 0, "ine.sg", "nsa", "talossaan"),
            ("talo", 1, 0, "com.pl", "nsa", "taloineen"),
            ("talo", 1, 0, "com.pl", "ni", "taloineni"),
            ("katu", 1, b'F', "gen.sg", "si", "katusi"),
            ("katu", 1, b'F', "ine.sg", "si", "kadullasi"),
            ("vesi", 27, 0, "nom.sg", "mme", "vetemme"),
            ("koira", 10, 0, "ill.sg", "nsa", "koiraansa"),
            ("koira", 10, 0, "tra.sg", "nne", "koiraksenne"),
            ("housut", 1, 0, "nom.pl", "ni", "housuni"),
            ("sakset", 7, 0, "nom.pl", "nsa", "saksensa"),
        ] {
            let tag = if form == "kadullasi" { "ade.sg" } else { tag };
            assert_eq!(possessive(&of(lemma, tn, av), tag, owner), [form]);
        }
    }

    #[test]
    fn negatives_and_perfects() {
        let o = of("puhua", 52, 0);
        assert_eq!(negative(&o, Present, 0), ["en puhu"]);
        assert_eq!(negative(&o, Present, 6), ["ei puhuta"]);
        assert_eq!(negative(&o, Past, 1), ["et puhunut"]);
        assert_eq!(negative(&o, Past, 5), ["eivät puhuneet"]);
        assert_eq!(negative(&o, Past, 6), ["ei puhuttu"]);
        assert_eq!(negative(&o, Conditional, 6), ["ei puhuttaisi"]);
        assert_eq!(negative(&o, Potential, 2), ["ei puhune"]);
        assert_eq!(negative(&o, Potential, 6), ["ei puhuttane"]);
        let t = Tables::new();
        assert_eq!(perfect(&t, &o, Present, 2), ["on puhunut"]);
        assert_eq!(perfect(&t, &o, Past, 3), ["olimme puhuneet"]);
        assert_eq!(perfect(&t, &o, Conditional, 6), ["olisi puhuttu"]);
        assert_eq!(perfect(&t, &o, Potential, 0), ["lienen puhunut"]);
        assert_eq!(negative_perfect(&o, Past, 4), ["ette olleet puhuneet"]);
        assert_eq!(negative_imperative(&o, 0), ["älä puhu"]);
        assert_eq!(negative_imperative(&o, 3), ["älkää puhuko"]);
        assert_eq!(negative_imperative(&o, 5), ["älköön puhuttako"]);
        assert_eq!(long_infinitive(&o), ["puhuakseen"]);
        assert_eq!(fifth_infinitive(&o), ["puhumaisillaan"]);
        let o = of("nukkua", 52, b'A');
        assert_eq!(negative(&o, Present, 0), ["en nuku"]);
        assert_eq!(negative(&o, Present, 6), ["ei nukuta"]);
        assert_eq!(negative(&of("tehdä", 71, 0), Present, 6), ["ei tehdä"]);
    }

    #[test]
    fn compares() {
        for (lemma, tn, av, more, most) in [
            ("suuri", 26, 0, "suurempi", "suurin"),
            ("vanha", 9, 0, "vanhempi", "vanhin"),
            ("mukava", 10, 0, "mukavampi", "mukavin"),
            ("kaunis", 41, 0, "kauniimpi", "kaunein"),
            ("helppo", 1, b'B', "helpompi", "helpoin"),
            ("kiltti", 5, b'C', "kiltimpi", "kiltein"),
            ("nopea", 15, 0, "nopeampi", "nopein"),
            ("vapaa", 17, 0, "vapaampi", "vapain"),
            ("punainen", 38, 0, "punaisempi", "punaisin"),
            ("uusi", 27, 0, "uudempi", "uusin"),
            ("halpa", 9, b'E', "halvempi", "halvin"),
            ("hyvä", 10, 0, "parempi", "paras"),
            ("lyhyt", 43, 0, "lyhyempi", "lyhyin"),
            ("rikas", 41, b'A', "rikkaampi", "rikkain"),
            ("lämmin", 35, b'H', "lämpimämpi", "lämpimin"),
        ] {
            let s = [spec(tn, av), Spec::default(), Spec::default()];
            let c = comparison(&of(lemma, tn, av), lemma, 0, &s).unwrap();
            assert_eq!((&c.comparative[0][..], &c.superlative[0][..]), (more, most));
        }
        let s = [spec(16, b'H'), Spec::default(), Spec::default()];
        assert!(comparison(&of("suurempi", 16, b'H'), "suurempi", 0, &s).is_none());
    }
}
