FROM rust:1-bookworm AS build

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl python3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .

RUN mkdir -p sources data scripts \
    && curl -fL https://kaino.kotus.fi/lataa/nykysuomensanalista2024.txt -o sources/kotus.tsv \
    && curl -fL https://dumps.wikimedia.org/fiwiktionary/latest/fiwiktionary-latest-pages-articles.xml.bz2 -o /tmp/fiwiktionary.xml.bz2 \
    && python3 scripts/wikt.py extract /tmp/fiwiktionary.xml.bz2 scripts/fiwikt.jsonl \
    && cargo run --locked --release -p sana-build -- build sources/kotus.tsv data \
    && cargo run --locked --release -p sana-build -- build-senses scripts/fiwikt.jsonl data \
    && cargo build --locked --release -p sana-web

FROM debian:bookworm-slim

RUN groupadd --system app \
    && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/data /app/crates/web/assets \
    && chown -R app:app /app

WORKDIR /app
COPY --from=build --chown=app:app /app/target/release/sana-web /usr/local/bin/sana-web
COPY --from=build --chown=app:app /app/data/ /app/data/
COPY --from=build --chown=app:app /app/crates/web/assets/ /app/crates/web/assets/

USER app
CMD ["/usr/local/bin/sana-web"]
