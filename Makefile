SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
BIN := bin/sana
WRANGLER := npx wrangler@4.173.1
RUST := engine/target/wasm32-unknown-unknown/release/engine.wasm
TEMPL := go run github.com/a-h/templ/cmd/templ@v0.3.1118

.PHONY: all sana html engine workers parity deploy derive run check test lexicon senses harvest sayings etym clean

all: derive

sana: html
	go build -trimpath -ldflags="-s -w" -o $(BIN) ./cmd/sana

html:
	$(TEMPL) generate -path internal/web

derive: sana
	$(BIN) derive data

engine:
	cd engine && cargo build --release --locked --target wasm32-unknown-unknown

workers: derive engine
	$(BIN) export data dist
	cp $(RUST) dist/engine.wasm

# parity checks that the live engine answers as the server does.
parity: derive engine
	$(BIN) export-engine data dist
	cp $(RUST) dist/engine.wasm
	node engine/parity.mjs $(BIN) data dist

deploy: workers
	$(WRANGLER) deploy -c cloudflare/engine/wrangler.jsonc
	$(WRANGLER) deploy -c cloudflare/site/wrangler.jsonc

run: all
	$(BIN) serve data

check: html
	go vet ./...
	cd engine && cargo fmt --check && cargo clippy --locked --target wasm32-unknown-unknown -- -D warnings

test:
	go test ./...

lexicon: sana
	$(BIN) build $(SOURCES) data

senses: sana
	$(BIN) build-senses scripts/fiwikt.jsonl sources/old_senses.jsonl data

harvest: sana
	$(BIN) harvest data scripts/harvest/sentences_gutenberg.jsonl scripts/harvest/sentences_raamattu.jsonl scripts/harvest/all.clean.jsonl data/examples.jsonl

sayings: sana
	$(BIN) add-sayings sources/sayings.jsonl data

etym: sana
	python3 scripts/ses.py sources/ses/SES sources/ses/web/abbr.html sources/etym.jsonl
	$(BIN) build-etym sources/etym.jsonl data

clean:
	rm -rf bin dist engine/target data/examples.bin data/browse.bin data/first.bin data/words.gob data/rhymes.gob data/stats.json data/sanat.txt
