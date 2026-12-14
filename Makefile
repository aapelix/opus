SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
BIN := bin/sana

.PHONY: all sana web types derive run dev check test lexicon senses harvest sayings etym clean

all: web derive

sana:
	go build -trimpath -ldflags="-s -w" -o $(BIN) ./cmd/sana

web/node_modules: web/package.json web/bun.lock
	cd web && bun install --frozen-lockfile
	touch $@

web: types web/node_modules
	cd web && bun run build

types:
	go run ./cmd/tsgen

derive: sana
	$(BIN) derive data

run: all
	$(BIN) serve data web/build

dev: sana
	$(BIN) serve data web/build & cd web && bun run dev

check: types web/node_modules
	go vet ./...
	cd web && bun run check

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
	rm -rf bin web/build web/.svelte-kit data/examples.bin data/browse.bin data/words.gob
