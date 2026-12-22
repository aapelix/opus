//! Writes HTML, JSON and addresses.

/// raw joins parts onto s as they are.
pub fn raw(s: &mut String, parts: &[&str]) {
	parts.iter().for_each(|p| s.push_str(p));
}

/// esc writes text for HTML.
pub fn esc(s: &mut String, text: &str) {
	let mut from = 0;
	for (i, b) in text.bytes().enumerate() {
		let to = match b {
			b'&' => "&amp;",
			b'<' => "&lt;",
			b'>' => "&gt;",
			b'"' => "&#34;",
			b'\'' => "&#39;",
			_ => continue,
		};
		raw(s, &[&text[from..i], to]);
		from = i + 1;
	}
	s.push_str(&text[from..]);
}

/// tag writes text for HTML between two parts that go as they are.
pub fn tag(s: &mut String, open: &str, text: &str, end: &str) {
	s.push_str(open);
	esc(s, text);
	s.push_str(end);
}

/// bold writes text in which **two stars** mark what is bold.
pub fn bold(s: &mut String, text: &str) {
	for (i, p) in text.split("**").enumerate() {
		if i % 2 == 1 { tag(s, "<b>", p, "</b>") } else { esc(s, p) }
	}
}

pub fn num(s: &mut String, n: usize) {
	let mut b = [0; 20];
	let (mut at, mut n) = (b.len(), n);
	loop {
		at -= 1;
		b[at] = b'0' + (n % 10) as u8;
		n /= 10;
		if n == 0 {
			break;
		}
	}
	s.push_str(crate::data::utf8(&b[at..]));
}

/// spaced writes a number with a no-break space before each three digits.
pub fn spaced(s: &mut String, n: usize) {
	if n < 1000 {
		return num(s, n);
	}
	spaced(s, n / 1000);
	s.push('\u{a0}');
	let rest = n % 1000;
	for d in [rest / 100, rest / 10 % 10, rest % 10] {
		num(s, d);
	}
}

fn percent(s: &mut String, text: &str, keep: &[u8]) {
	const HEX: &[u8; 16] = b"0123456789ABCDEF";
	for b in text.bytes() {
		if b.is_ascii_alphanumeric() || keep.contains(&b) {
			s.push(b as char);
		} else {
			s.extend(['%', HEX[b as usize >> 4] as char, HEX[b as usize & 15] as char]);
		}
	}
}

/// path escapes text for the path of an address.
pub fn path(s: &mut String, text: &str) {
	percent(s, text, b"-");
}

/// query escapes text for the query of an address.
pub fn query(s: &mut String, text: &str) {
	for (i, p) in text.split(' ').enumerate() {
		if i > 0 {
			s.push('+');
		}
		percent(s, p, b"-_.~");
	}
}

/// word writes the address of a word's page.
pub fn word(s: &mut String, lemma: &str) {
	s.push_str("/w/");
	path(s, lemma);
}

/// json writes a string of JSON.
pub fn json(s: &mut String, text: &str) {
	s.push('"');
	for c in text.chars() {
		match c {
			'"' => s.push_str("\\\""),
			'\\' => s.push_str("\\\\"),
			'\n' => s.push_str("\\n"),
			'\r' => s.push_str("\\r"),
			'\t' => s.push_str("\\t"),
			'\x08' => s.push_str("\\b"),
			'\x0c' => s.push_str("\\f"),
			c if c < ' ' => {
				s.push_str(if c < '\x10' { "\\u000" } else { "\\u001" });
				s.push(char::from_digit(c as u32 & 15, 16).unwrap());
			}
			c => s.push(c),
		}
	}
	s.push('"');
}

/// field writes the name and value of a member of an object.
pub fn field(s: &mut String, name: &str, text: &str) {
	raw(s, &[name, ":"]);
	json(s, text);
}

/// list writes an array of JSON.
pub fn list<T>(s: &mut String, items: impl IntoIterator<Item = T>, mut f: impl FnMut(&mut String, T)) {
	s.push('[');
	for (i, x) in items.into_iter().enumerate() {
		if i > 0 {
			s.push(',');
		}
		f(s, x);
	}
	s.push(']');
}
