use std::path::Path;

use sana_index::build;

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();

    match args[1].as_str() {
        "build" => {
            let src = std::fs::read_to_string(&args[2])?;
            let t = std::time::Instant::now();

            println!(
                "{} in {:?}",
                build(&src, std::path::Path::new(&args[3]))?,
                t.elapsed()
            );
        }
        "build-senses" => {
            let (jsonl, dir) = (Path::new(&args[2]), Path::new(&args[3]));
            let idx = sana_index::Index::open(dir)?;
            let lt: Vec<(String, u32)> = (0..idx.len())
                .map(|id| {
                    let r = idx.rec(id as u32).unwrap();
                    (r.lemma.to_string(), r.specs[0].tn as u32)
                })
                .collect();
            let hit = sana_index::senses::build(jsonl, &lt, dir)?;
            println!(
                "{hit} Wiktionary entries attached to {} Kotus entries",
                lt.len()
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
        _ => {}
    }

    Ok(())
}
