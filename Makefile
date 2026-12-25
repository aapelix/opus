SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
SENTENCES := scripts/harvest/sentences_gutenberg.jsonl scripts/harvest/sentences_raamattu.jsonl scripts/harvest/all.clean.jsonl
SANA := cargo run --quiet --release --locked -p sana --
WASM := wasm32-unknown-unknown
WRANGLER := npx wrangler@4.173.1
ENGINE := -c cloudflare/engine/wrangler.jsonc
SITE := -c cloudflare/site/wrangler.jsonc

.PHONY: dist engine deploy run check test live answers lexicon inflect senses harvest sayings etym swedish names clean

dist: engine
	$(SANA) export data dist

engine:
	cargo rustc --locked --lib -p engine --profile wasm --crate-type cdylib --target $(WASM)
	mkdir -p dist
	cp target/$(WASM)/wasm/engine.wasm dist/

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
	npm ci --prefix cloudflare --silent
	cloudflare/node_modules/.bin/tsc -p cloudflare

test:
	cargo test --locked

# live tests the built engine and site with the real data.
live: dist
	node --test engine/test.mjs

# answers saves what the engine answers now as right.
answers: dist
	SAVE=1 node --test engine/test.mjs

lexicon:
	$(SANA) build $(SOURCES) data

# inflect builds the forms anew after a change to the inflection, without the
# word lists.
inflect:
	$(SANA) inflect data

senses:
	$(SANA) build-senses scripts/fiwikt.jsonl sources/old_senses.jsonl data

harvest:
	$(SANA) harvest data $(SENTENCES) data/examples.jsonl

sayings:
	$(SANA) add-sayings sources/sayings.jsonl data

etym:
	python3 scripts/ses.py sources/ses/SES sources/ses/web/abbr.html sources/etym.jsonl
	$(SANA) build-etym sources/etym.jsonl data

swedish:
	python3 scripts/suru.py sources/suru sources/suru/help.html data/sv.jsonl

names:
	python3 scripts/names.py sources/names/etunimitilasto.xlsx sources/names/sukunimitilasto.xlsx sources/names/kunnat.csv sana/text/names.txt

clean:
	cargo clean
	rm -rf dist
