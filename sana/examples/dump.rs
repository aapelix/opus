use std::io::Write;
fn main() {
	let a: Vec<String> = std::env::args().collect();
	let b: &'static [u8] = std::fs::read(&a[1]).unwrap().leak();
	let mut o = std::io::BufWriter::new(std::io::stdout());
	if a.len() > 2 {
		let m = fst::Map::new(b).unwrap();
		use fst::Streamer;
		let mut s = m.stream();
		while let Some((k, v)) = s.next() {
			o.write_all(k).unwrap();
			writeln!(o, "\t{v}").unwrap();
		}
	} else {
		engine::fst::Fst::new(b).starting("", &mut |k, v| {
			writeln!(o, "{k}\t{v}").unwrap();
			true
		});
	}
}
