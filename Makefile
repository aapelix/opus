SOURCES := sources/kotus.tsv sources/kaikki.tsv sources/vks.tsv sources/sms.tsv
SENTENCES := scripts/harvest/sentences_gutenberg.jsonl scripts/harvest/sentences_raamattu.jsonl scripts/harvest/all.clean.jsonl
SANA := bun sana/src/main.ts
CF := bun x cf

PARTY := bun party/build.ts dist/party

.PHONY: install dist deploy run party check test live answers lexicon inflect senses harvest sayings etym swedish english synonyms yso extend names clean

install:
	bun install --frozen-lockfile

dist party check test lexicon inflect extend senses harvest sayings etym: install

dist:
	$(SANA) export data dist
	$(PARTY)

deploy: dist
	cd cloudflare/engine && $(CF) deploy
	cd cloudflare/site && $(CF) deploy
	cd cloudflare/party && $(CF) deploy

# run starts both workers, and the site finds the engine by its name. It polls
# for changes: watching every file of dist runs out of handles on macOS.
run: export CHOKIDAR_USEPOLLING := 1
run: export CHOKIDAR_INTERVAL := 5000
run: dist
	trap 'kill 0' EXIT; \
	(cd cloudflare/engine && $(CF) dev -- --local --port 8788 --inspector-port 9230) & \
	cd cloudflare/site && $(CF) dev -- --local --port 8787

# party starts the games alone. They need no data of the dictionary.
party:
	$(PARTY)
	cd cloudflare/party && $(CF) dev -- --local --port 8789 --inspector-port 9231

check:
	for p in . cloudflare sana/web; do bun x tsc -p $$p || exit 1; done

test:
	bun test ./engine/test.ts ./sana/test.ts ./party/test.ts

# live tests the built engine and site with the real data.
live: dist
	bun test --timeout 120000 ./engine/live.ts

# answers saves what the engine answers now as right.
answers: dist
	SAVE=1 bun test --timeout 120000 ./engine/live.ts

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

english:
	python3 scripts/kaikki.py english data/en.jsonl < sources/kaikki.org-dictionary-Finnish.jsonl

synonyms:
	python3 scripts/fiwn.py sources/FinnWordNet-2.0 data/synonyms.jsonl

yso:
	python3 scripts/yso.py sources/yso.ttl data/yso.jsonl

# extend adds the words that sv.jsonl and yso.jsonl have and the index lacks.
# After lexicon, senses must come first.
extend:
	$(SANA) extend data

names:
	python3 scripts/names.py sources/names/etunimitilasto.xlsx sources/names/sukunimitilasto.xlsx sources/names/kunnat.csv sana/text/names.txt

clean:
	rm -rf dist node_modules
