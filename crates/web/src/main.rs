use std::sync::Arc;

use askama::Template;
use askama_web::WebTemplate;
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderValue, StatusCode, header::CACHE_CONTROL},
    routing::get,
};
use sana_index::{Hit, Index};
use serde::Deserialize;
use tower_http::{services::ServeDir, set_header::SetResponseHeaderLayer};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Template, WebTemplate)]
#[template(path = "index.html")]
struct IndexPage<'a> {
    q: &'a str,
}

#[derive(Template, WebTemplate)]
#[template(path = "search.html")]
struct SearchPage {
    q: String,
    note: &'static str,
    hits: Vec<Hit>,
}

struct Row {
    case: &'static str,
    sg: String,
    pl: String,
}

#[derive(Template, WebTemplate)]
#[template(path = "word.html")]
struct WordPage {
    q: String,
    lemma: String,
    pos: String,
    types: String,
    rows: Vec<Row>,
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

async fn index() -> IndexPage<'static> {
    IndexPage { q: "" }
}
async fn search(State(ix): State<Arc<Index>>, Query(p): Query<Params>) -> SearchPage {
    let q = p.q.unwrap_or_default().trim().to_string();
    let (hits, note) = ix.search(&q);
    SearchPage { q, note, hits }
}
async fn suggest(State(ix): State<Arc<Index>>, Query(p): Query<Params>) -> Json<Vec<String>> {
    Json(ix.suggest(&p.q.unwrap_or_default(), 8))
}
async fn word(State(ix): State<Arc<Index>>, Path(id): Path<u32>) -> Result<WordPage, StatusCode> {
    let (r, forms) = ix.paradigm(id).ok_or(StatusCode::NOT_FOUND)?;
    let get = |tag: &str| -> String {
        let mut v: Vec<&str> = forms
            .iter()
            .filter(|(t, _)| *t == tag)
            .map(|(_, f)| f.as_str())
            .collect();
        v.dedup();
        v.join(", ")
    };
    let mut rows: Vec<Row> = CASES
        .iter()
        .map(|(c, name)| Row {
            case: name,
            sg: get(&format!("{c}.sg")),
            pl: get(&format!("{c}.pl")),
        })
        .collect();
    rows.push(Row {
        case: "instruktiivi",
        sg: String::new(),
        pl: get("ins.pl"),
    });
    rows.retain(|r| !(r.sg.is_empty() && r.pl.is_empty()));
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
    Ok(WordPage {
        q: r.lemma.to_string(),
        lemma: r.lemma.to_string(),
        pos: pos_names(r.pos),
        types,
        rows,
    })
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

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let ix = Arc::new(Index::open(std::path::Path::new("data"))?);

    let pages = Router::new()
        .route("/", get(index))
        .route("/s", get(search))
        .route("/suggest", get(suggest))
        .route("/w/{id}", get(word))
        .layer(cache("public, max-age=3600"))
        .with_state(ix);
    let assets = Router::new()
        .nest_service(
            "/assets",
            ServeDir::new(concat!(env!("CARGO_MANIFEST_DIR"), "/assets")),
        )
        .layer(cache("public, max-age=604800"));

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await?;
    axum::serve(listener, pages.merge(assets)).await?;
    Ok(())
}
