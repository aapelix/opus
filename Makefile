SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
BIN := bin/sana
TEMPL := go run github.com/a-h/templ/cmd/templ@v0.3.1118

.PHONY: all sana html derive run check test lexicon senses harvest sayings etym clean

all: derive

sana: html
	go build -trimpath -ldflags="-s -w" -o $(BIN) ./cmd/sana

html:
	$(TEMPL) generate -path internal/web

derive: sana
	$(BIN) derive data

run: all
	$(BIN) serve data

check: html
	go vet ./...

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
	rm -rf bin data/examples.bin data/browse.bin data/words.gob
