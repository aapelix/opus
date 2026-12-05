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
        "harvest" => {
            // sana harvest <index-dir> <sentences.jsonl> <examples.jsonl>
            let ix = sana_index::Index::open(std::path::Path::new(&args[2]))?;
            let t = std::time::Instant::now();
            let st = sana_index::harvest::run(
                &ix,
                std::path::Path::new(&args[3]),
                std::path::Path::new(&args[4]),
            )?;
            println!(
                "{} sentences, {} Finnish, {} lemmas with an example, in {:?}",
                st.sentences,
                st.finnish,
                st.lemmas,
                t.elapsed()
            );
        }
        _ => {}
    }

    Ok(())
}
