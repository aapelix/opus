SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
SENTENCES := scripts/harvest/sentences_gutenberg.jsonl scripts/harvest/sentences_raamattu.jsonl scripts/harvest/all.clean.jsonl
SANA := node --max-old-space-size=8192 sana/src/main.ts
WASM := wasm32-unknown-unknown
WRANGLER := npx wrangler@4.173.1
ENGINE := -c cloudflare/engine/wrangler.jsonc
SITE := -c cloudflare/site/wrangler.jsonc

.PHONY: dist engine sana deploy run check test live answers lexicon inflect senses harvest sayings etym swedish names clean

dist: engine sana
	$(SANA) export data dist

engine:
	cargo rustc --locked --lib -p engine --profile wasm --crate-type cdylib --target $(WASM)
	mkdir -p dist
	cp target/$(WASM)/wasm/engine.wasm dist/

# sana builds what the build tool runs of the engine.
sana:
	cargo build --quiet --release --locked --lib -p sana --target $(WASM)
	mkdir -p dist
	cp target/$(WASM)/release/sana.wasm dist/

deploy: dist
	$(WRANGLER) deploy $(ENGINE)
	$(WRANGLER) deploy $(SITE)

# run polls for changes: watching every file of dist runs out of handles on macOS.
run: dist
	CHOKIDAR_USEPOLLING=1 CHOKIDAR_INTERVAL=5000 $(WRANGLER) dev --local $(SITE) $(ENGINE)

check:
	cargo fmt --check
	cargo clippy --locked --all-targets -- -D warnings
	cargo clippy --locked --lib -p engine --target $(WASM) -- -D warnings
	for f in $$(git ls-files '*.js' '*.mjs'); do node --input-type=module --check < "$$f" || exit 1; done
	for d in cloudflare sana; do npm ci --prefix $$d --silent && $$d/node_modules/.bin/tsc -p $$d || exit 1; done

test: sana
	cargo test --locked
	node --test sana/test.ts

# live tests the built engine and site with the real data.
live: dist
	node --test engine/test.mjs

# answers saves what the engine answers now as right.
answers: dist
	SAVE=1 node --test engine/test.mjs

lexicon: sana
	$(SANA) build $(SOURCES) data

# inflect builds the forms anew after a change to the inflection, without the
# word lists.
inflect: sana
	$(SANA) inflect data

senses: sana
	$(SANA) build-senses scripts/fiwikt.jsonl sources/old_senses.jsonl data

harvest: sana
	$(SANA) harvest data $(SENTENCES) data/examples.jsonl

sayings: sana
	$(SANA) add-sayings sources/sayings.jsonl data

etym: sana
	python3 scripts/ses.py sources/ses/SES sources/ses/web/abbr.html sources/etym.jsonl
	$(SANA) build-etym sources/etym.jsonl data

swedish:
	python3 scripts/suru.py sources/suru sources/suru/help.html data/sv.jsonl

names:
	python3 scripts/names.py sources/names/etunimitilasto.xlsx sources/names/sukunimitilasto.xlsx sources/names/kunnat.csv sana/text/names.txt

clean:
	cargo clean
	rm -rf dist
