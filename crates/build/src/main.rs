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
            // build-senses <senses.jsonl>... <data dir>
            let (dir, jsonls) = args[2..].split_last().expect("senses and a data dir");
            let dir = Path::new(dir);
            let jsonls: Vec<&Path> = jsonls.iter().map(Path::new).collect();
            let idx = sana_index::Index::open(dir)?;
            let b = sana_index::senses::build(&jsonls, &idx, dir)?;
            println!(
                "{} Wiktionary entries attached by inflection type, {} by word, {} left out; \
                 {} sayings added to words",
                b.by_type, b.by_word, b.dropped, b.sayings
            );
        }
        // add-sayings <sayings.jsonl> <data dir>: after build-senses, which starts over without them
        "add-sayings" => {
            let dir = Path::new(&args[3]);
            let idx = sana_index::Index::open(dir)?;
            let a = sana_index::senses::add_sayings(Path::new(&args[2]), &idx, dir)?;
            println!(
                "{} idioms and {} proverbs added, {} were there already; no word to list {} under: {}",
                a.idioms,
                a.proverbs,
                a.known,
                a.homeless.len(),
                a.homeless.join(" | ")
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
        // lookup <data dir>: reads words on stdin, prints each with the lemmas it is a form of,
        // also through possessive suffixes and clitics (itseään, muutenkin)
        "lookup" => {
            let ix = sana_index::Index::open(Path::new(&args[2]))?;
            for w in std::io::stdin().lines() {
                let w = w?;
                let lemmas: Vec<String> = ix.exact(&w).into_iter().map(|h| h.lemma).collect();
                println!("{w}\t{}", lemmas.join(","));
            }
        }
        // readings <data dir> <sentences.jsonl>...: how often a corpus token's readings include
        // words from the extra sources (sources/kaikki.tsv), and which tokens those are
        "readings" => {
            use std::collections::HashMap;
            use std::io::BufRead;
            let ix = sana_index::Index::open(Path::new(&args[2]))?;
            let mut freq: HashMap<String, u64> = HashMap::new();
            for f in &args[3..] {
                for line in std::io::BufReader::new(std::fs::File::open(f)?).lines() {
                    let v: serde_json::Value = serde_json::from_str(&line?)?;
                    for t in sana_index::wsd::tokens(v["text"].as_str().unwrap_or("")) {
                        *freq.entry(t.to_lowercase()).or_default() += 1;
                    }
                }
            }
            // [kotus only, extra only, both] in (types, tokens)
            let mut n = [(0u64, 0u64); 3];
            let mut both: Vec<(u64, String, String)> = Vec::new();
            let mut only: Vec<(u64, String, String)> = Vec::new();
            for (t, c) in &freq {
                let ids = ix.lookup_all(t);
                let (extra, kotus): (Vec<u32>, Vec<u32>) = ids.iter().partition(|&&i| ix.is_extra(i));
                let k = match (kotus.is_empty(), extra.is_empty()) {
                    (_, true) => 0,
                    (true, false) => 1,
                    (false, false) => 2,
                };
                if ids.is_empty() {
                    continue;
                }
                n[k].0 += 1;
                n[k].1 += c;
                let lemmas = |v: &[u32]| {
                    v.iter()
                        .filter_map(|&i| ix.rec(i).map(|r| r.lemma.to_string()))
                        .collect::<Vec<_>>()
                        .join(",")
                };
                match k {
                    1 => only.push((*c, t.clone(), lemmas(&extra))),
                    2 => both.push((*c, t.clone(), format!("{} | {}", lemmas(&kotus), lemmas(&extra)))),
                    _ => {}
                }
            }
            // what text analysis reads them as: Kotus, Wiktionary, old/dialect dictionaries
            let mut read = [0u64; 4];
            let mut old: Vec<(u64, String, String)> = Vec::new();
            for (t, c) in &freq {
                let ids = ix.lookup(t);
                let src = ids.first().and_then(|&i| ix.rec(i)).map_or(3, |r| r.source.min(2) as usize);
                read[src] += c;
                if src == 2 {
                    old.push((*c, t.clone(), String::new()));
                }
            }
            let all: u64 = read.iter().sum();
            println!(
                "read by text analysis as Kotus {:.2}%, Wiktionary {:.2}%, VKS/SMS {:.2}%, unknown {:.2}% of tokens",
                100.0 * read[0] as f64 / all as f64,
                100.0 * read[1] as f64 / all as f64,
                100.0 * read[2] as f64 / all as f64,
                100.0 * read[3] as f64 / all as f64
            );
            old.sort_unstable_by(|a, b| b.cmp(a));
            println!("most frequent read as VKS/SMS words: {}",
                old.iter().take(40).map(|(c, t, _)| format!("{t} {c}")).collect::<Vec<_>>().join(", "));
            let total: u64 = n.iter().map(|x| x.1).sum();
            for (name, (ty, tok)) in ["Kotus only", "extra only", "both"].iter().zip(n) {
                println!("{name}: {ty} types, {tok} tokens ({:.2}% of known tokens)", 100.0 * tok as f64 / total as f64);
            }
            for (title, mut v) in [("both (Kotus | extra)", both), ("extra only", only)] {
                v.sort_unstable_by(|a, b| b.cmp(a));
                println!("\nmost frequent, {title}:");
                for (c, t, l) in v.iter().take(60) {
                    println!("{c:>8} {t}: {l}");
                }
            }
        }
        _ => {}
    }

    Ok(())
}
