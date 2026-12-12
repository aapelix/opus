use std::{
    collections::HashSet,
    hash::{DefaultHasher, Hash, Hasher},
    sync::{Arc, LazyLock, Mutex},
};

use askama::Template;
use askama_web::WebTemplate;
use axum::{
    Json, Router,
    extract::{Path, Query, Request, State},
    http::{
        HeaderValue, StatusCode,
        header::{self, CACHE_CONTROL},
    },
    middleware::{self, Next},
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, post},
};
use sana_index::{
    Index,
    browse::{Browse, Found, Kind, Sort},
    compound::Part,
    forms::{Out, Tables},
    funny::{Funny, Piece},
    harvest::{CorpusEx, Examples},
    inflect::{self, Comparison, Mood},
    parse,
    rewrite::{Mark, Suggestions, Thesaurus},
    rhymes::{Group, Rhymes},
    senses::{self, Senses},
    wsd,
};
use serde::{Deserialize, Serialize};
use tower_http::{
    compression::CompressionLayer, services::ServeDir, set_header::SetResponseHeaderLayer,
};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

const ASSETS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/assets");

/// Changes whenever the stylesheet, script or font does, so they can be cached for long.
static ASSET_V: LazyLock<String> = LazyLock::new(|| {
    let mut h = DefaultHasher::new();
    for f in ["site.css", "site.js", "scene.js", "fonts/KatagamiSans.woff2"] {
        std::fs::read(std::path::Path::new(ASSETS).join(f))
            .unwrap_or_default()
            .hash(&mut h);
    }
    format!("{:x}", h.finish())[..10].to_string()
});
pub fn asset_v() -> &'static str {
    &ASSET_V
}

pub mod template_filters {
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
            .replace('\'', "&#39;")
    }
    #[askama::filter_fn]
    pub fn hl(
        s: impl std::fmt::Display,
        _: &dyn askama::Values,
    ) -> askama::Result<askama::filters::Safe<String>> {
        let t = esc(&s.to_string());
        let mut out = String::with_capacity(t.len() + 16);
        let mut open = false;
        for (i, part) in t.split("**").enumerate() {
            if i > 0 {
                out.push_str(if open { "</b>" } else { "<b class=\"hit\">" });
                open = !open;
            }
            out.push_str(part);
        }
        if open {
            out.push_str("</b>");
        }
        Ok(askama::filters::Safe(out))
    }
}

#[derive(Template, WebTemplate)]
#[template(path = "index.html")]
struct IndexPage {
    q: &'static str,
    page: &'static str,
    daily: Option<Daily>,
}
#[derive(Clone)]
struct Daily {
    phrase: String,
    gloss: String,
    /// where a proverb is from, shown when there is no gloss
    source: String,
    lemma: String,
}

#[derive(Template, WebTemplate)]
#[template(path = "about.html")]
struct AboutPage {
    q: &'static str,
    page: &'static str,
}

#[derive(Template, WebTemplate)]
#[template(path = "write.html")]
struct WritePage {
    q: &'static str,
    page: &'static str,
}

#[derive(Template, WebTemplate)]
#[template(path = "write_manual.html")]
struct WriteManualPage {
    q: &'static str,
    page: &'static str,
}

#[derive(Template, WebTemplate)]
#[template(path = "missing.html")]
struct MissingPage {
    q: &'static str,
    page: &'static str,
}

#[derive(Template, WebTemplate)]
#[template(path = "search.html")]
struct SearchPage {
    q: String,
    page: &'static str,
    note: &'static str,
    hits: Vec<HitView>,
    /// the query taken apart, when it is a compound missing from the dictionary
    parts: Vec<PartView>,
}

#[derive(Template, WebTemplate)]
#[template(path = "word.html")]
struct WordPage {
    q: String,
    page: &'static str,
    lemma: String,
    /// the inflected form that was searched for, or empty
    form: String,
    /// "ta·vu·tus", empty for a word of one syllable
    syllables: String,
    entries: Vec<EntryView>,
    /// the word taken apart, when none of its entries has a definition
    parts: Vec<PartView>,
    /// sentences whose sense is not known
    corpus: Vec<CorpusEx>,
    rhymes: Vec<Group>,
}
struct HitView {
    lemma: String,
    /// the form that was found, the lemma itself if that explains the hit
    form: String,
    pos: String,
    def: String,
}
struct PartView {
    surface: String,
    lemma: String,
    def: Option<String>,
}
struct EntryView {
    pos: String,
    types: String,
    /// usage labels such as "vanhentunut"
    labels: Vec<&'static str>,
    /// where the headword comes from when it is not Kotus's: (name, link)
    source: Option<(&'static str, &'static str)>,
    /// inflection tables, a tab each
    panels: Vec<Panel>,
    wikt: Vec<senses::Wikt>,
}
struct Panel {
    label: &'static str,
    tables: Vec<VTable>,
}
struct VTable {
    title: &'static str,
    cols: Vec<&'static str>,
    rows: Vec<VRow>,
}
struct VRow {
    label: &'static str,
    cells: Vec<String>,
}

/// The first definition of any entry of the word.
fn first_def(ix: &AppState, lemma: &str) -> Option<String> {
    ix.index
        .by_lemma(lemma)
        .into_iter()
        .flat_map(|id| ix.senses.get(id as usize))
        .flat_map(|w| w.senses)
        .find(|s| s.kind == "def" && !s.text.is_empty())
        .map(|s| s.text)
}
/// At most `n` characters, cut at a word.
fn short(s: &str, n: usize) -> String {
    if s.chars().count() <= n {
        return s.to_string();
    }
    let cut: String = s.chars().take(n).collect();
    let cut = cut.rsplit_once(' ').map_or(cut.as_str(), |(a, _)| a);
    format!("{}…", cut.trim_end_matches([',', ';', ':', ' ']))
}

fn part_views(ix: &AppState, parts: Option<Vec<Part>>) -> Vec<PartView> {
    parts
        .unwrap_or_default()
        .into_iter()
        .map(|p| {
            let def = first_def(ix, &p.lemma);
            PartView {
                surface: p.surface,
                lemma: p.lemma,
                def,
            }
        })
        .collect()
}

fn urlenc(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b == b'-' {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

fn table(
    title: &'static str,
    cols: &[&'static str],
    rows: impl IntoIterator<Item = (&'static str, Vec<Vec<String>>)>,
) -> VTable {
    let rows = rows.into_iter().map(|(label, cells)| VRow {
        label,
        cells: cells.iter().map(|c| c.join(", ")).collect(),
    });
    VTable {
        title,
        cols: cols.to_vec(),
        rows: rows
            .filter(|r| r.cells.iter().any(|c| !c.is_empty()))
            .collect(),
    }
}
fn not_empty(tables: Vec<VTable>) -> Vec<VTable> {
    tables.into_iter().filter(|t| !t.rows.is_empty()).collect()
}
fn all(forms: &Out, tag: &str) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    for (_, f) in forms.iter().filter(|(t, _)| *t == tag) {
        if !v.contains(f) {
            v.push(f.clone());
        }
    }
    v
}

fn noun_tables(forms: &Out) -> Vec<VTable> {
    let get = |tag: &str| all(forms, tag);
    let mut rows: Vec<_> = CASES
        .iter()
        .map(|(sg, pl, name)| (*name, vec![get(sg), get(pl)]))
        .collect();
    rows.push(("instruktiivi", vec![vec![], get("ins.pl")]));
    if !get("ess.pl").is_empty() && get("acc.sg").is_empty() {
        let com = inflect::possessive(forms, "com.pl", "nsa");
        rows.push(("komitatiivi", vec![vec![], com]));
    }
    rows.push(("akkusatiivi", vec![get("acc.sg"), get("acc.pl")]));
    not_empty(vec![table("", &["yksikkö", "monikko"], rows)])
}
fn comparison_table(lemma: &str, c: &Comparison) -> VTable {
    table(
        "Vertailu",
        &["positiivi", "komparatiivi", "superlatiivi"],
        [
            (
                "adjektiivi",
                vec![
                    vec![lemma.to_string()],
                    c.comparative.clone(),
                    c.superlative.clone(),
                ],
            ),
            (
                "adverbi",
                vec![
                    c.adverb.clone(),
                    c.adverb_comparative.clone(),
                    c.adverb_superlative.clone(),
                ],
            ),
        ],
    )
}
/// taloni, talosi...
fn possessive_tables(forms: &Out) -> Vec<VTable> {
    let cols = ["minun", "sinun", "hänen, heidän", "meidän", "teidän"];
    let of = |tag| {
        inflect::OWNERS
            .iter()
            .map(|o| inflect::possessive(forms, tag, o))
            .collect::<Vec<_>>()
    };
    let sg = CASES.iter().map(|(sg, _, name)| (*name, of(*sg)));
    let pl = CASES.iter().map(|(_, pl, name)| (*name, of(*pl)));
    not_empty(vec![
        table("Yksikkö", &cols, sg),
        table("Monikko", &cols, pl.chain([("komitatiivi", of("com.pl"))])),
    ])
}
const PERSONS: [&str; 7] = ["minä", "sinä", "hän", "me", "te", "he", "passiivi"];
const COMMANDED: [&str; 6] = ["sinä", "hän", "me", "te", "he", "passiivi"];
const TENSES: [&str; 4] = ["preesens", "imperfekti", "perfekti", "pluskvamperfekti"];

fn negative_tables(forms: &Out) -> Vec<VTable> {
    let no = |m, p| inflect::negative(forms, m, p);
    let no_perfect = |m, p| inflect::negative_perfect(forms, m, p);
    let mood = |title, m| {
        let rows = (0..7).map(|p| (PERSONS[p], vec![no(m, p), no_perfect(m, p)]));
        table(title, &["preesens", "perfekti"], rows)
    };
    let indicative = (0..7).map(|p| {
        let cells = vec![
            no(Mood::Present, p),
            no(Mood::Past, p),
            no_perfect(Mood::Present, p),
            no_perfect(Mood::Past, p),
        ];
        (PERSONS[p], cells)
    });
    not_empty(vec![
        table("Indikatiivi", &TENSES, indicative),
        mood("Konditionaali", Mood::Conditional),
        mood("Potentiaali", Mood::Potential),
        table(
            "Imperatiivi",
            &[""],
            (0..6).map(|p| (COMMANDED[p], vec![inflect::negative_imperative(forms, p)])),
        ),
    ])
}
fn verb_tables(tables: &Tables, forms: &Out) -> Vec<VTable> {
    use sana_index::forms::{COND, IMP, PAST, POT, PRES};
    let get = |tag: &str| all(forms, tag);
    let perfect = |m, p| inflect::perfect(tables, forms, m, p);
    let mood = |title, tags: [&'static str; 7], m| {
        let rows = (0..7).map(|p| (PERSONS[p], vec![get(tags[p]), perfect(m, p)]));
        table(title, &["preesens", "perfekti"], rows)
    };
    let indicative = (0..7).map(|p| {
        let cells = vec![
            get(PRES[p]),
            get(PAST[p]),
            perfect(Mood::Present, p),
            perfect(Mood::Past, p),
        ];
        (PERSONS[p], cells)
    });
    let one = |title, rows: &[(&'static str, Vec<String>)]| {
        table(
            title,
            &[""],
            rows.iter().map(|(l, c)| (*l, vec![c.clone()])),
        )
    };
    not_empty(vec![
        table("Indikatiivi", &TENSES, indicative),
        mood("Konditionaali", COND, Mood::Conditional),
        mood("Potentiaali", POT, Mood::Potential),
        one(
            "Imperatiivi",
            &std::array::from_fn::<_, 6, _>(|p| (COMMANDED[p], get(IMP[p]))),
        ),
        one(
            "Infinitiivit",
            &[
                ("1. infinitiivi", get("inf1")),
                ("1. pitkä muoto (hän)", inflect::long_infinitive(forms)),
                ("2. inessiivi", get("inf2.ine")),
                ("2. instruktiivi", get("inf2.ins")),
                ("2. passiivi", get("inf2.pass")),
                ("3. inessiivi", get("inf3.ine")),
                ("3. elatiivi", get("inf3.ela")),
                ("3. illatiivi", get("inf3.ill")),
                ("3. adessiivi", get("inf3.ade")),
                ("3. abessiivi", get("inf3.abe")),
                ("3. instruktiivi", get("inf3.ins")),
                ("4. infinitiivi", get("inf4")),
                ("5. infinitiivi (hän)", inflect::fifth_infinitive(forms)),
            ],
        ),
        one(
            "Partisiipit",
            &[
                ("nykyisyys, aktiivi", get("pcp.pres.act")),
                ("nykyisyys, passiivi", get("pcp.pres.pass")),
                ("menneisyys, aktiivi", get("pcp.past.act")),
                ("menneisyys, passiivi", get("pcp.past.pass")),
                ("agenttipartisiippi", get("pcp.agent")),
                ("kielteinen partisiippi", get("pcp.neg")),
            ],
        ),
    ])
}

#[derive(Deserialize)]
struct WordQuery {
    /// the inflected form that was searched for
    muoto: Option<String>,
}

async fn word(
    State(ix): State<Arc<AppState>>,
    Path(lemma): Path<String>,
    Query(p): Query<WordQuery>,
) -> Result<WordPage, Redirect> {
    let mut entries = Vec::new();
    let mut shown = String::new();
    let examples = ix.examples.get(&lemma);
    let mut shown_senses = HashSet::new();
    for id in ix.index.by_lemma(&lemma) {
        let Some((r, forms)) = ix.index.paradigm(id) else {
            continue;
        };
        if shown.is_empty() {
            shown = r.lemma.to_string();
        }
        let is_verb = r.specs.iter().any(|s| (52..=78).contains(&s.tn));
        let mut panels = Vec::new();
        if forms.len() <= 1 {
        } else if is_verb {
            for t in verb_tables(&ix.index.tables, &forms) {
                panels.push(Panel {
                    label: t.title,
                    tables: vec![t],
                });
            }
            panels.push(Panel {
                label: "Kielteiset",
                tables: negative_tables(&forms),
            });
        } else {
            panels.push(Panel {
                label: "Sijamuodot",
                tables: noun_tables(&forms),
            });
            if r.pos & parse::ADJ != 0
                && let Some(c) = inflect::comparison(&forms, r.lemma, r.cut, &r.specs)
            {
                panels.push(Panel {
                    label: "Vertailu",
                    tables: not_empty(vec![comparison_table(r.lemma, &c)]),
                });
            }
            if r.pos == 0 || r.pos & parse::SUBST != 0 {
                panels.push(Panel {
                    label: "Omistusmuodot",
                    tables: possessive_tables(&forms),
                });
            }
        }
        panels.retain(|p| !p.tables.is_empty());
        let types = r
            .specs
            .iter()
            .filter(|s| s.tn != 0)
            .map(|s| {
                format!(
                    "{}{}",
                    s.tn,
                    if s.av != 0 {
                        format!("*{}", s.av as char)
                    } else {
                        String::new()
                    }
                )
            })
            .collect::<Vec<_>>()
            .join(", ");
        let mut wikt = ix.senses.get(id as usize);
        for s in wikt
            .iter_mut()
            .flat_map(|w| &mut w.senses)
            .filter(|s| s.kind == "def")
        {
            let key = wsd::key(&s.text);
            let of = |x: &&CorpusEx| x.sense.as_deref() == Some(key.as_str());
            s.corpus = examples.iter().filter(of).cloned().collect();
            shown_senses.insert(key);
        }
        entries.push(EntryView {
            pos: pos_names(r.pos),
            types,
            labels: label_names(r.labels),
            source: source_name(r.source),
            panels,
            wikt,
        });
    }
    if entries.is_empty() {
        return Err(Redirect::to(&format!("/s?q={}", urlenc(&lemma))));
    }
    let parts = if entries.iter().all(|e| e.wikt.is_empty()) {
        let ids = ix.index.by_lemma(&lemma);
        let split = ids.into_iter().find_map(|id| ix.index.parts_of_entry(id));
        part_views(&ix, split)
    } else {
        vec![]
    };
    let syllables = ix
        .index
        .by_lemma(&lemma)
        .first()
        .and_then(|&id| ix.index.syllables(id))
        .filter(|s| s.len() > 1)
        .map(|s| s.join("·").replace("-·", "-").replace(" ·", " "))
        .unwrap_or_default();
    let corpus = examples
        .iter()
        .filter(|x| x.sense.as_ref().is_none_or(|k| !shown_senses.contains(k)))
        .cloned()
        .collect();
    let rhymes = ix
        .index
        .by_lemma(&lemma)
        .first()
        .map(|&id| ix.rhymes.of(&ix.index, id))
        .unwrap_or_default();
    // only a real form of this word
    let form = p
        .muoto
        .filter(|f| {
            let hits = ix.index.exact(f);
            hits.iter().any(|h| h.lemma == shown && h.form != h.lemma)
        })
        .unwrap_or_default();
    Ok(WordPage {
        q: shown.clone(),
        page: "word",
        form,
        lemma: shown,
        syllables,
        entries,
        parts,
        corpus,
        rhymes,
    })
}

/// Of the singular, of the plural, name.
const CASES: [(&str, &str, &str); 12] = [
    ("nom.sg", "nom.pl", "nominatiivi"),
    ("gen.sg", "gen.pl", "genetiivi"),
    ("par.sg", "par.pl", "partitiivi"),
    ("ess.sg", "ess.pl", "essiivi"),
    ("tra.sg", "tra.pl", "translatiivi"),
    ("ine.sg", "ine.pl", "inessiivi"),
    ("ela.sg", "ela.pl", "elatiivi"),
    ("ill.sg", "ill.pl", "illatiivi"),
    ("ade.sg", "ade.pl", "adessiivi"),
    ("abl.sg", "abl.pl", "ablatiivi"),
    ("all.sg", "all.pl", "allatiivi"),
    ("abe.sg", "abe.pl", "abessiivi"),
];

#[derive(Deserialize)]
struct Params {
    q: Option<String>,
}

async fn index(State(ix): State<Arc<AppState>>) -> IndexPage {
    IndexPage {
        q: "",
        page: "home",
        daily: daily(&ix),
    }
}

/// A saying that changes once a day: an idiom with its meaning one day,
/// a proverb from Lönnrot or the 1776 Bible with its source the next.
fn daily(ix: &AppState) -> Option<Daily> {
    let day = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs()
        / 86_400;
    let mut kept = ix.daily.lock().ok()?;
    if let Some((d, x)) = &*kept
        && *d == day
    {
        return Some(x.clone());
    }
    let pick = |kind: Kind| {
        let page = |skip| {
            ix.browse
                .page(&ix.index, &ix.examples, "", &[kind], Sort::Source, skip, 1)
        };
        let total = page(0).total;
        if total == 0 {
            return None;
        }
        // a short one, near a spot that moves through the list
        (0..40u64).find_map(|i| {
            let at = ((day / 2 + i) * 7919 % total as u64) as usize;
            let f = page(at).items.into_iter().next()?;
            let phrase = f.text.replace("**", "");
            let fits = match kind {
                Kind::Idiom => {
                    !f.gloss.is_empty()
                        && phrase.chars().count() <= 48
                        && f.gloss.chars().count() <= 140
                }
                _ => (24..=90).contains(&phrase.chars().count()),
            };
            fits.then(|| Daily {
                phrase,
                gloss: f.gloss.to_string(),
                source: f.source.to_string(),
                lemma: f.lemma.to_string(),
            })
        })
    };
    let (first, other) = match day % 2 {
        0 => (Kind::Idiom, Kind::Proverb),
        _ => (Kind::Proverb, Kind::Idiom),
    };
    let found = pick(first).or_else(|| pick(other))?;
    *kept = Some((day, found.clone()));
    Some(found)
}

async fn about() -> AboutPage {
    AboutPage {
        q: "",
        page: "about",
    }
}
async fn missing() -> Response {
    let page = MissingPage {
        q: "",
        page: "missing",
    };
    (StatusCode::NOT_FOUND, page).into_response()
}
async fn search(
    State(ix): State<Arc<AppState>>,
    Query(p): Query<Params>,
) -> Result<SearchPage, Redirect> {
    let q = p.q.unwrap_or_default().trim().to_string();
    if let [hit] = &ix.index.exact(&q)[..]
        && !ix.index.by_lemma(&hit.lemma).is_empty()
    {
        let mut to = format!("/w/{}", urlenc(&hit.lemma));
        if hit.form != hit.lemma {
            to += &format!("?muoto={}", urlenc(&hit.form));
        }
        return Err(Redirect::to(&to));
    }
    let (hits, note) = ix.index.search(&q);
    let hits: Vec<HitView> = hits
        .into_iter()
        .map(|h| {
            let pos = ix.index.rec(h.id).map(|r| pos_names(r.pos)).unwrap_or_default();
            let def = first_def(&ix, &h.lemma).map(|d| short(&d, 140)).unwrap_or_default();
            HitView {
                lemma: h.lemma,
                form: h.form,
                pos,
                def,
            }
        })
        .collect();
    let parts = part_views(&ix, ix.index.parts_of_unknown(&q));
    // the breakdown is a result
    let note = if hits.is_empty() && !parts.is_empty() {
        ""
    } else {
        note
    };
    Ok(SearchPage {
        q,
        page: "search",
        note,
        hits,
        parts,
    })
}
#[derive(Serialize)]
struct Suggestion {
    /// the word
    w: String,
    /// the start of its first definition, or empty
    d: String,
}
async fn suggest(
    State(ix): State<Arc<AppState>>,
    Query(p): Query<Params>,
) -> Json<Vec<Suggestion>> {
    let words = ix.index.suggest(&p.q.unwrap_or_default(), 8);
    Json(
        words
            .into_iter()
            .map(|w| Suggestion {
                d: first_def(&ix, &w).map(|d| short(&d, 64)).unwrap_or_default(),
                w,
            })
            .collect(),
    )
}

/// Longest text to look at, in characters. Also in the templates.
const MAX_TEXT: usize = 10_000;

async fn write() -> WritePage {
    WritePage {
        q: "",
        page: "write",
    }
}
#[derive(Deserialize)]
struct TextParams {
    text: String,
    /// a new one for a new version of a funny text
    #[serde(default)]
    seed: u32,
}
async fn write_manual() -> WriteManualPage {
    WriteManualPage {
        q: "",
        page: "write",
    }
}
async fn write_funny(
    State(ix): State<Arc<AppState>>,
    Json(p): Json<TextParams>,
) -> Result<Json<Vec<Piece>>, StatusCode> {
    if p.text.chars().count() > MAX_TEXT {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    tokio::task::spawn_blocking(move || {
        let f = &ix.funny;
        let seed = p.seed.into();
        Json(f.rewrite(&ix.thesaurus, &ix.index, &ix.examples, &p.text, seed))
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}
async fn write_marks(
    State(ix): State<Arc<AppState>>,
    Json(p): Json<TextParams>,
) -> Result<Json<Vec<Mark>>, StatusCode> {
    if p.text.chars().count() > MAX_TEXT {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    tokio::task::spawn_blocking(move || Json(ix.thesaurus.marks(&ix.index, &ix.senses, &p.text)))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}
#[derive(Deserialize)]
struct WordParams {
    sentence: String,
    word: String,
}
async fn write_word(
    State(ix): State<Arc<AppState>>,
    Json(p): Json<WordParams>,
) -> Result<Json<Suggestions>, StatusCode> {
    if p.sentence.chars().count() > MAX_TEXT || p.word.chars().count() > 200 {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    tokio::task::spawn_blocking(move || {
        let t = &ix.thesaurus;
        Json(t.suggest(&ix.index, &ix.senses, &ix.examples, &p.sentence, &p.word))
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

const PER_PAGE: usize = 50;
const SORTS: [(Sort, &str, &str); 6] = [
    (Sort::Source, "lahde", "lähteen mukaan"),
    (Sort::Alphabet, "aakkoset", "aakkosjärjestys"),
    (Sort::Shortest, "lyhyin", "lyhyin ensin"),
    (Sort::Longest, "pisin", "pisin ensin"),
    (Sort::Newest, "uusin", "uusin ensin"),
    (Sort::Oldest, "vanhin", "vanhin ensin"),
];
/// Name in the address, name on the page, what is in it.
const CATEGORIES: [(&str, &str, &[Kind]); 6] = [
    ("sanonnat", "Sanonnat", &[Kind::Idiom, Kind::Proverb]),
    ("kivi", "Kivi", &[Kind::Kivi]),
    ("wikisanakirja", "Wikisanakirja", &[Kind::Wiktionary]),
    ("eduskunta", "Eduskunta", &[Kind::Parliament]),
    ("finlex", "Finlex", &[Kind::Law]),
    ("wikipedia", "Wikipedia", &[Kind::Wikipedia]),
];

#[derive(Template)]
#[template(path = "browse.html")]
struct BrowsePage<'a> {
    q: &'static str,
    page: &'static str,
    query: String,
    /// "" for all of them
    kind: &'static str,
    sort: &'static str,
    tabs: Vec<Tab>,
    items: Vec<Found<'a>>,
    total: String,
    at: usize,
    pages: usize,
    prev: Option<String>,
    next: Option<String>,
}
struct Tab {
    label: &'static str,
    href: String,
    count: String,
    current: bool,
}
#[derive(Deserialize)]
struct BrowseParams {
    q: Option<String>,
    lahde: Option<String>,
    jarj: Option<String>,
    sivu: Option<String>,
}

/// 12345 as "12 345".
fn thousands(n: usize) -> String {
    let d = n.to_string();
    let mut out = String::new();
    for (i, c) in d.chars().enumerate() {
        if i > 0 && (d.len() - i) % 3 == 0 {
            out.push('\u{a0}');
        }
        out.push(c);
    }
    out
}

async fn browse_page(
    State(ix): State<Arc<AppState>>,
    Query(p): Query<BrowseParams>,
) -> Result<Html<String>, StatusCode> {
    let query: String = p.q.unwrap_or_default().trim().chars().take(200).collect();
    let category = p.lahde.and_then(|l| {
        // the proverbs' own category once
        let l = if l == "sananlaskut" { "sanonnat" } else { &l };
        CATEGORIES.into_iter().find(|c| c.0 == l)
    });
    let (sort, sort_name, _) = p
        .jarj
        .and_then(|j| SORTS.into_iter().find(|s| s.1 == j))
        .unwrap_or(SORTS[0]);
    let page = p
        .sivu
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(1)
        .clamp(1, 1_000_000);
    let found = ix.browse.page(
        &ix.index,
        &ix.examples,
        &query,
        category.map_or(&[], |c| c.2),
        sort,
        (page - 1) * PER_PAGE,
        PER_PAGE,
    );
    let kind_name = category.map_or("", |c| c.0);
    let href = |kind: &str, page: usize| {
        let mut args = Vec::new();
        if !query.is_empty() {
            args.push(format!("q={}", urlenc(&query)));
        }
        if !kind.is_empty() {
            args.push(format!("lahde={kind}"));
        }
        if sort != Sort::Source {
            args.push(format!("jarj={sort_name}"));
        }
        if page > 1 {
            args.push(format!("sivu={page}"));
        }
        format!("/esimerkit?{}", args.join("&"))
    };
    let mut tabs = vec![Tab {
        label: "Kaikki",
        href: href("", 1),
        count: thousands(found.counts.iter().sum()),
        current: category.is_none(),
    }];
    tabs.extend(CATEGORIES.into_iter().map(|(name, label, kinds)| Tab {
        label,
        href: href(name, 1),
        count: thousands(kinds.iter().map(|&k| found.counts[k as usize]).sum()),
        current: kind_name == name,
    }));
    let pages = found.total.div_ceil(PER_PAGE).max(1);
    let html = BrowsePage {
        q: "",
        page: "browse",
        kind: kind_name,
        sort: sort_name,
        tabs,
        items: found.items,
        total: thousands(found.total),
        at: page,
        pages,
        prev: (page > 1).then(|| href(kind_name, (page - 1).min(pages))),
        next: (page < pages).then(|| href(kind_name, page + 1)),
        query,
    }
    .render()
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(Html(html))
}

fn source_name(source: u8) -> Option<(&'static str, &'static str)> {
    use sana_index::parse::{SMS, VKS, WIKT};
    match source {
        WIKT => Some(("englanninkielisestä Wikisanakirjasta", "https://en.wiktionary.org")),
        VKS => Some(("Vanhan kirjasuomen sanakirjasta", "https://kaino.kotus.fi/vks/")),
        SMS => Some(("Suomen murteiden sanakirjasta", "https://kaino.kotus.fi/sms/")),
        _ => None,
    }
}

fn label_names(labels: u8) -> Vec<&'static str> {
    let names = [
        "vanhentunut",
        "vanhahtava",
        "murteellinen",
        "arkinen",
        "slangia",
        "harvinainen",
        "runollinen",
    ];
    sana_index::parse::LABELS
        .iter()
        .zip(names)
        .filter(|((_, b), _)| labels & b != 0)
        .map(|(_, n)| n)
        .collect()
}

fn pos_names(pos: u16) -> String {
    use sana_index::parse::*;
    let all = [
        (SUBST, "substantiivi"),
        (ADJ, "adjektiivi"),
        (VERB, "verbi"),
        (ADV, "adverbi"),
        (INTERJ, "interjektio"),
        (PRON, "pronomini"),
        (NUM, "numeraali"),
        (CONJ, "konjunktio"),
        (PREP, "prepositio"),
        (POSTP, "postpositio"),
        (ABBR, "lyhenne"),
        (NEG, "kieltoverbi"),
    ];
    all.iter()
        .filter(|(b, _)| pos & b != 0)
        .map(|(_, n)| *n)
        .collect::<Vec<_>>()
        .join(", ")
}
fn cache(v: &'static str) -> SetResponseHeaderLayer<HeaderValue> {
    SetResponseHeaderLayer::if_not_present(CACHE_CONTROL, HeaderValue::from_static(v))
}

async fn cache_page(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_owned();
    let mut res = next.run(req).await;
    if res.status().is_success() && !res.headers().contains_key(header::CACHE_CONTROL) {
        let v = match path.as_str() {
            p if p.starts_with("/w/") => {
                "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800"
            }
            "/suggest" => "public, max-age=3600, s-maxage=86400",
            "/s" => "public, max-age=60, s-maxage=3600",
            _ => "public, max-age=3600, s-maxage=86400",
        };
        res.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static(v));
    }
    res
}

struct AppState {
    senses: Senses,
    index: Index,
    examples: Examples,
    browse: Browse,
    thesaurus: Thesaurus,
    funny: Funny,
    rhymes: Rhymes,
    /// today's idiom on the front page: (day, idiom)
    daily: Mutex<Option<(u64, Daily)>>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let p = std::path::Path::new("data");
    let lexicon = Index::open(p)?;
    let senses = Senses::open(p)?;
    let examples = Examples::load(&p.join("examples.jsonl"))?;
    let browse = Browse::new(&lexicon, &senses, &examples);
    let thesaurus = Thesaurus::new(&lexicon, &senses);
    let funny = Funny::new(&lexicon, &senses);
    let rhymes = Rhymes::new(&lexicon, &examples);
    let ix = Arc::new(AppState {
        daily: Mutex::new(None),
        rhymes,
        funny,
        thesaurus,
        browse,
        index: lexicon,
        senses,
        examples,
    });

    let pages = Router::new()
        .route("/", get(index).layer(cache("no-cache")))
        .route("/tietoa", get(about))
        .route("/esimerkit", get(browse_page))
        .route("/tyhmennys", get(write))
        .route("/tyhmennys/kasin", get(write_manual))
        .route(
            "/tyhmennys/muunna",
            post(write_funny).layer(cache("no-store")),
        )
        .route(
            "/tyhmennys/teksti",
            post(write_marks).layer(cache("no-store")),
        )
        .route("/tyhmennys/sana", post(write_word).layer(cache("no-store")))
        .route("/s", get(search))
        .route("/suggest", get(suggest))
        .route("/w/{lemma}", get(word))
        .layer(middleware::from_fn(cache_page))
        .fallback(missing)
        .with_state(ix);
    let assets = Router::new()
        .nest_service("/assets", ServeDir::new(ASSETS))
        .layer(cache("public, max-age=604800"));

    let port = std::env::var("PORT")
        .unwrap_or_else(|_| "3000".to_string())
        .parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    let app = pages.merge(assets).layer(CompressionLayer::new());
    axum::serve(listener, app).await?;
    Ok(())
}
