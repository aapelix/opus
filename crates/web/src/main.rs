use askama::Template;
use askama_web::WebTemplate;
use axum::{Router, routing::get};
use tower_http::services::ServeDir;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Template, WebTemplate)]
#[template(path = "index.html")]
struct IndexTemplate<'a> {
    version: &'a str,
}

async fn index() -> IndexTemplate<'static> {
    IndexTemplate { version: VERSION }
}

#[tokio::main]
async fn main() {
    let app = Router::new().route("/", get(index)).nest_service(
        "/assets",
        ServeDir::new(concat!(env!("CARGO_MANIFEST_DIR"), "/assets")),
    );

    let listener = tokio::net::TcpListener::bind("0.0.0.0:3000").await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
