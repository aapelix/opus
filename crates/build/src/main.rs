use sana_index::build;

fn main() -> anyhow::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let src = std::fs::read_to_string(&args[1])?;
    let t = std::time::Instant::now();
    println!(
        "{} in {:?}",
        build(&src, std::path::Path::new(&args[2]))?,
        t.elapsed()
    );
    Ok(())
}
