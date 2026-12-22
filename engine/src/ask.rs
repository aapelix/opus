//! Reads what a request asks: its address and its JSON body.

/// decode undoes percent escapes. It fails on a broken one.
pub fn decode(s: &str, plus: bool) -> Option<String> {
	let b = s.as_bytes();
	let mut out = Vec::with_capacity(b.len());
	let mut i = 0;
	while i < b.len() {
		match b[i] {
			b'%' => {
				let digit = |i: usize| b.get(i).and_then(|&c| (c as char).to_digit(16));
				out.push((digit(i + 1)? * 16 + digit(i + 2)?) as u8);
				i += 2;
			}
			b'+' if plus => out.push(b' '),
			c => out.push(c),
		}
		i += 1;
	}
	Some(String::from_utf8(out).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()))
}

/// param finds a parameter in a query.
pub fn param(query: &str, name: &str) -> String {
	let pairs = query.split('&').filter(|p| !p.contains(';'));
	let mut found = pairs.filter_map(|p| {
		let (k, v) = p.split_once('=').unwrap_or((p, ""));
		let v = decode(v, true)?;
		(decode(k, true)? == name).then_some(v)
	});
	found.next().unwrap_or_default()
}

/// Asked is what the tools ask. Each uses some of it.
#[derive(Default)]
pub struct Asked {
	pub text: String,
	pub sentence: String,
	pub word: String,
	pub seed: u64,
	pub seen: Vec<u32>,
	pub amount: i64,
	pub tone: i64,
	pub rude: i64,
}

struct Json<'a> {
	s: &'a str,
	depth: usize,
}

const DEEP: usize = 1000;

impl<'a> Json<'a> {
	fn peek(&mut self) -> Option<u8> {
		self.s = self.s.trim_start_matches([' ', '\n', '\r', '\t']);
		self.s.bytes().next()
	}

	fn eat(&mut self, token: &str) -> bool {
		self.peek();
		let rest = self.s.strip_prefix(token);
		self.s = rest.unwrap_or(self.s);
		rest.is_some()
	}

	fn need(&mut self, token: &str) -> Option<()> {
		self.eat(token).then_some(())
	}

	fn hex(&mut self) -> Option<u32> {
		let (h, rest) = self.s.split_at_checked(4)?;
		self.s = rest;
		h.chars().try_fold(0, |n, c| Some(n * 16 + c.to_digit(16)?))
	}

	fn string(&mut self) -> Option<String> {
		self.need("\"")?;
		let mut out = String::new();
		loop {
			let i = self.s.find(|c| c == '"' || c == '\\' || c < ' ')?;
			out.push_str(&self.s[..i]);
			let c = self.s.as_bytes()[i];
			self.s = &self.s[i + 1..];
			match c {
				b'"' => return Some(out),
				b'\\' => {}
				_ => return None,
			}
			let c = self.s.bytes().next()?;
			self.s = self.s.get(1..)?;
			out.push(match c {
				b'"' | b'\\' | b'/' => c as char,
				b'n' => '\n',
				b'r' => '\r',
				b't' => '\t',
				b'b' => '\x08',
				b'f' => '\x0c',
				b'u' => {
					let mut n = self.hex()?;
					if (0xd800..0xdc00).contains(&n) {
						self.s = self.s.strip_prefix("\\u")?;
						let low = self.hex()?.checked_sub(0xdc00).filter(|&x| x < 0x400)?;
						n = 0x10000 + ((n - 0xd800) << 10) + low;
					}
					char::from_u32(n)?
				}
				_ => return None,
			});
		}
	}

	/// number reads a number as it is written.
	fn number(&mut self) -> Option<&'a str> {
		self.peek();
		let digits = |s: &str| s.bytes().take_while(u8::is_ascii_digit).count();
		let s = self.s;
		let mut n = s.starts_with('-') as usize;
		let whole = digits(&s[n..]);
		if whole == 0 || whole > 1 && s[n..].starts_with('0') {
			return None;
		}
		n += whole;
		if s[n..].starts_with('.') {
			let part = digits(&s[n + 1..]);
			n += (part > 0).then_some(1 + part)?;
		}
		if s[n..].starts_with(['e', 'E']) {
			let sign = s[n + 1..].starts_with(['+', '-']) as usize;
			let part = digits(&s[n + 1 + sign..]);
			n += (part > 0).then_some(1 + sign + part)?;
		}
		self.s = &s[n..];
		Some(&s[..n])
	}

	/// list reads the items between open and close.
	fn list(&mut self, open: &str, close: &str, mut item: impl FnMut(&mut Self) -> Option<()>) -> Option<()> {
		self.need(open)?;
		self.depth += 1;
		if self.depth > DEEP {
			return None;
		}
		if !self.eat(close) {
			loop {
				item(self)?;
				if self.eat(close) {
					break;
				}
				self.need(",")?;
			}
		}
		self.depth -= 1;
		Some(())
	}

	fn object(&mut self, mut member: impl FnMut(&mut Self, &str) -> Option<()>) -> Option<()> {
		let mut names: Vec<String> = Vec::new();
		self.list("{", "}", |j| {
			let name = j.string()?;
			j.need(":")?;
			if names.contains(&name) {
				return None;
			}
			member(j, &name)?;
			names.push(name);
			Some(())
		})
	}

	fn skip(&mut self) -> Option<()> {
		match self.peek()? {
			b'{' => self.object(|j, _| j.skip()),
			b'[' => self.list("[", "]", |j| j.skip()),
			b'"' => self.string().map(|_| ()),
			b't' => self.need("true"),
			b'f' => self.need("false"),
			b'n' => self.need("null"),
			_ => self.number().map(|_| ()),
		}
	}
}

/// asked reads a body. What was read before an error is kept, and whether
/// there was one is told.
pub fn asked(body: &str, of: &[&str]) -> (Asked, bool) {
	let mut a = Asked::default();
	let mut j = Json { s: body, depth: 0 };
	let read = if j.eat("null") {
		Some(())
	} else {
		j.object(|j, name| {
			if !of.contains(&name) {
				return j.skip();
			}
			if j.eat("null") {
				return Some(());
			}
			match name {
				"text" => a.text = j.string()?,
				"sentence" => a.sentence = j.string()?,
				"word" => a.word = j.string()?,
				"seed" => a.seed = j.number()?.parse().ok()?,
				"amount" => a.amount = j.number()?.parse().ok()?,
				"tone" => a.tone = j.number()?.parse().ok()?,
				"rude" => a.rude = j.number()?.parse().ok()?,
				_ => {
					let seen = &mut a.seen;
					j.list("[", "]", |j| {
						seen.push(if j.eat("null") { 0 } else { j.number()?.parse().ok()? });
						Some(())
					})?;
				}
			}
			Some(())
		})
	};
	let ok = read.is_some() && j.peek().is_none();
	(a, ok)
}
