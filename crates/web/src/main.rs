use std::{collections::HashSet, sync::Arc};

use askama::Template;
use askama_web::WebTemplate;
use axum::{
    Json, Router,
    extract::{Path, Query, Request, State},
    http::{
        HeaderValue,
        header::{self, CACHE_CONTROL},
    },
    middleware::{self, Next},
    response::{Redirect, Response},
    routing::get,
};
use sana_index::{
    Hit, Index,
    compound::Part,
    forms::Out,
    harvest::{CorpusEx, Examples},
    senses::{self, Senses},
    wsd,
};
use serde::Deserialize;
use tower_http::{services::ServeDir, set_header::SetResponseHeaderLayer};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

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
}

#[derive(Template, WebTemplate)]
#[template(path = "about.html")]
struct AboutPage {
    q: &'static str,
}

#[derive(Template, WebTemplate)]
#[template(path = "search.html")]
struct SearchPage {
    q: String,
    note: &'static str,
    hits: Vec<Hit>,
    /// the query taken apart, when it is a compound missing from the dictionary
    parts: Vec<PartView>,
}

#[derive(Template, WebTemplate)]
#[template(path = "word.html")]
struct WordPage {
    q: String,
    lemma: String,
    entries: Vec<EntryView>,
    /// the word taken apart, when none of its entries has a definition
    parts: Vec<PartView>,
    /// sentences whose sense is not known
    corpus: Vec<CorpusEx>,
}
struct PartView {
    surface: String,
    lemma: String,
    def: Option<String>,
}
struct EntryView {
    pos: String,
    types: String,
    tables: Vec<VTable>,
    wikt: Vec<senses::Wikt>,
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

fn part_views(ix: &AppState, parts: Option<Vec<Part>>) -> Vec<PartView> {
    parts
        .unwrap_or_default()
        .into_iter()
        .map(|p| {
            let def = ix
                .index
                .by_lemma(&p.lemma)
                .into_iter()
                .flat_map(|id| ix.senses.get(id as usize))
                .flat_map(|w| w.senses)
                .find(|s| s.kind == "def" && !s.text.is_empty())
                .map(|s| s.text);
            PartView {
                surface: p.surface,
                lemma: p.lemma,
                def,
            }
        })
        .collect()
}

fn join(forms: &Out, tag: &str) -> String {
    let mut v: Vec<&str> = forms
        .iter()
        .filter(|(t, _)| *t == tag)
        .map(|(_, f)| f.as_str())
        .collect();
    v.dedup();
    v.join(", ")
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

fn noun_tables(forms: &Out) -> Vec<VTable> {
    let get = |tag: &str| join(forms, tag);
    let mut rows: Vec<VRow> = CASES
        .iter()
        .map(|(c, name)| VRow {
            label: name,
            cells: vec![get(&format!("{c}.sg")), get(&format!("{c}.pl"))],
        })
        .collect();
    rows.push(VRow {
        label: "instruktiivi",
        cells: vec![String::new(), get("ins.pl")],
    });
    rows.push(VRow {
        label: "akkusatiivi",
        cells: vec![get("acc.sg"), get("acc.pl")],
    });
    rows.retain(|r| r.cells.iter().any(|c| !c.is_empty()));
    if rows.is_empty() {
        return vec![];
    }
    vec![VTable {
        title: "",
        cols: vec!["yksikkö", "monikko"],
        rows,
    }]
}
fn verb_tables(forms: &Out) -> Vec<VTable> {
    use sana_index::forms::{COND, IMP, PAST, POT, PRES};
    let get = |tag: &str| join(forms, tag);
    let persons = ["minä", "sinä", "hän", "me", "te", "he", "passiivi"];
    let pair = |title, cols: [&'static str; 2], sets: [&[&str; 7]; 2]| VTable {
        title,
        cols: cols.to_vec(),
        rows: (0..7)
            .map(|i| VRow {
                label: persons[i],
                cells: sets.iter().map(|s| get(s[i])).collect(),
            })
            .collect(),
    };
    let list = |title, col, rows: &[(&'static str, &str)]| VTable {
        title,
        cols: vec![col],
        rows: rows
            .iter()
            .map(|(label, tag)| VRow {
                label,
                cells: vec![get(tag)],
            })
            .collect(),
    };
    vec![
        pair("Indikatiivi", ["preesens", "imperfekti"], [&PRES, &PAST]),
        pair(
            "Konditionaali ja potentiaali",
            ["konditionaali", "potentiaali"],
            [&COND, &POT],
        ),
        list(
            "Imperatiivi",
            "",
            &[
                ("sinä", IMP[0]),
                ("hän", IMP[1]),
                ("me", IMP[2]),
                ("te", IMP[3]),
                ("he", IMP[4]),
                ("passiivi", IMP[5]),
            ],
        ),
        list(
            "Infinitiivit",
            "",
            &[
                ("1. infinitiivi", "inf1"),
                ("2. inessiivi", "inf2.ine"),
                ("2. instruktiivi", "inf2.ins"),
                ("2. passiivi", "inf2.pass"),
                ("3. inessiivi", "inf3.ine"),
                ("3. elatiivi", "inf3.ela"),
                ("3. illatiivi", "inf3.ill"),
                ("3. adessiivi", "inf3.ade"),
                ("3. abessiivi", "inf3.abe"),
                ("3. instruktiivi", "inf3.ins"),
                ("4. infinitiivi", "inf4"),
            ],
        ),
        list(
            "Partisiipit",
            "",
            &[
                ("nykyisyys, aktiivi", "pcp.pres.act"),
                ("nykyisyys, passiivi", "pcp.pres.pass"),
                ("menneisyys, aktiivi", "pcp.past.act"),
                ("menneisyys, passiivi", "pcp.past.pass"),
                ("agenttipartisiippi", "pcp.agent"),
                ("kielteinen partisiippi", "pcp.neg"),
            ],
        ),
    ]
    .into_iter()
    .map(|mut t| {
        t.rows.retain(|r| r.cells.iter().any(|c| !c.is_empty()));
        t
    })
    .filter(|t| !t.rows.is_empty())
    .collect()
}

async fn word(
    State(ix): State<Arc<AppState>>,
    Path(lemma): Path<String>,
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
        let tables = if forms.len() <= 1 {
            vec![]
        } else if is_verb {
            verb_tables(&forms)
        } else {
            noun_tables(&forms)
        };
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
            tables,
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
    let corpus = examples
        .iter()
        .filter(|x| x.sense.as_ref().is_none_or(|k| !shown_senses.contains(k)))
        .cloned()
        .collect();
    Ok(WordPage {
        q: shown.clone(),
        lemma: shown,
        entries,
        parts,
        corpus,
    })
}

const CASES: [(&str, &str); 12] = [
    ("nom", "nominatiivi"),
    ("gen", "genetiivi"),
    ("par", "partitiivi"),
    ("ess", "essiivi"),
    ("tra", "translatiivi"),
    ("ine", "inessiivi"),
    ("ela", "elatiivi"),
    ("ill", "illatiivi"),
    ("ade", "adessiivi"),
    ("abl", "ablatiivi"),
    ("all", "allatiivi"),
    ("abe", "abessiivi"),
];

#[derive(Deserialize)]
struct Params {
    q: Option<String>,
}

async fn index() -> IndexPage {
    IndexPage { q: "" }
}
async fn about() -> AboutPage {
    AboutPage { q: "" }
}
async fn search(State(ix): State<Arc<AppState>>, Query(p): Query<Params>) -> SearchPage {
    let q = p.q.unwrap_or_default().trim().to_string();
    let (hits, note) = ix.index.search(&q);
    let parts = part_views(&ix, ix.index.parts_of_unknown(&q));
    // the breakdown is a result
    let note = if hits.is_empty() && !parts.is_empty() {
        ""
    } else {
        note
    };
    SearchPage {
        q,
        note,
        hits,
        parts,
    }
}
async fn suggest(State(ix): State<Arc<AppState>>, Query(p): Query<Params>) -> Json<Vec<String>> {
    Json(ix.index.suggest(&p.q.unwrap_or_default(), 8))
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
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let p = std::path::Path::new("data");
    let lexicon = Index::open(p)?;
    let senses = Senses::open(p)?;
    let examples = Examples::load(&p.join("examples.jsonl"))?;
    let ix = Arc::new(AppState {
        index: lexicon,
        senses,
        examples,
    });

    let pages = Router::new()
        .route("/", get(index).layer(cache("no-cache")))
        .route("/tietoa", get(about))
        .route("/s", get(search))
        .route("/suggest", get(suggest))
        .route("/w/{lemma}", get(word))
        .layer(middleware::from_fn(cache_page))
        .with_state(ix);
    let assets = Router::new()
        .nest_service(
            "/assets",
            ServeDir::new(concat!(env!("CARGO_MANIFEST_DIR"), "/assets")),
        )
        .layer(cache("public, max-age=604800"));

    let port = std::env::var("PORT")
        .unwrap_or_else(|_| "3000".to_string())
        .parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    axum::serve(listener, pages.merge(assets)).await?;
    Ok(())
}
