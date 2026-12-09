use std::path::Path;

use sana_index::build;

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();

    match args[1].as_str() {
        // build <source.tsv>... <data dir>: Kotus first, so its entries keep their ids
        "build" => {
            let (dir, sources) = args[2..].split_last().expect("sources and a data dir");
            let mut src = String::new();
            for s in sources {
                src.push_str(&std::fs::read_to_string(s)?);
                if !src.ends_with('\n') {
                    src.push('\n');
                }
            }
            let t = std::time::Instant::now();

            println!("{} in {:?}", build(&src, Path::new(dir))?, t.elapsed());
        }
        "build-senses" => {
            let (jsonl, dir) = (Path::new(&args[2]), Path::new(&args[3]));
            let idx = sana_index::Index::open(dir)?;
            let b = sana_index::senses::build(jsonl, &idx, dir)?;
            println!(
                "{} Wiktionary entries attached by inflection type, {} by word, {} left out; \
                 {} sayings added to words",
                b.by_type, b.by_word, b.dropped, b.sayings
            );
        }
        // harvest <data dir> <sentences.jsonl>... <out.jsonl>
        "harvest" => {
            let dir = Path::new(&args[2]);
            let ix = sana_index::Index::open(dir)?;
            let senses = sana_index::senses::Senses::open(dir)?;
            let (out, inputs) = args[3..].split_last().expect("input and output files");
            let inputs: Vec<std::path::PathBuf> = inputs.iter().map(Into::into).collect();
            let t = std::time::Instant::now();
            let st = sana_index::harvest::run(&ix, &senses, &inputs, Path::new(out))?;
            println!(
                "{} sentences, {} Finnish, {} lemmas with an example ({} only via compound heads); \
                 {} examples under a sense, {} with the sense unknown, in {:?}",
                st.sentences,
                st.finnish,
                st.lemmas,
                st.weak_only,
                st.with_sense,
                st.without_sense,
                t.elapsed()
            );
            println!("{}", st.test);
        }
        // reads lines of old Finnish on stdin, prints each with its modernised form: for checking old.rs
        "modernise" => {
            let ix = sana_index::Index::open(Path::new(&args[2]))?;
            for line in std::io::stdin().lines() {
                let line = line?;
                println!("{line}\n  -> {}", sana_index::old::text(&ix, &line));
            }
        }
        // harmony <data dir> <sentences.jsonl>...: prints the lines of crates/index/src/harmony.txt
        "harmony" => {
            let ix = sana_index::Index::open(Path::new(&args[2]))?;
            let counts = sana_index::harmony::counts(&args[3..])?;
            for (w, back, so, other) in sana_index::harmony::learn(&ix, &counts) {
                println!("{w} {}", if back { "a" } else { "ä" });
                eprintln!("{w}: {so} against {other}");
            }
        }
        _ => {}
    }

    Ok(())
}
