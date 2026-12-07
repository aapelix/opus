todo:
- word of the day
- tavutus
- see all idioms
- wikipedia dump parsing

rebuild example sentences (about 20 s, writes data/examples.jsonl):

```sh
cd scripts/harvest && python3 gutenberg.py fetch && python3 gutenberg.py extract && cd ../..
cargo run --release -p sana-build -- harvest data scripts/harvest/sentences_gutenberg.jsonl scripts/harvest/all.clean.jsonl data/examples.jsonl
```

run it again after `build-senses`, since examples are tied to definitions.
