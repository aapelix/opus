FROM rust:1-bookworm AS build

WORKDIR /app
COPY . .
RUN cargo build --locked --release -p sana-web

FROM debian:bookworm-slim

RUN groupadd --system app \
    && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/data /app/crates/web/assets \
    && chown -R app:app /app

WORKDIR /app
COPY --from=build --chown=app:app /app/target/release/sana-web /usr/local/bin/sana-web
COPY --chown=app:app data/ /app/data/
COPY --from=build --chown=app:app /app/crates/web/assets/ /app/crates/web/assets/

USER app
CMD ["/usr/local/bin/sana-web"]
