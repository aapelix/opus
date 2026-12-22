use std::borrow::Cow;
use std::cmp::Ordering;

/// lower maps a letter to one lower case letter.
pub fn lower(c: char) -> char {
	if c.is_ascii() { c.to_ascii_lowercase() } else { c.to_lowercase().next().unwrap_or(c) }
}

/// upper maps a letter to one upper case letter, or to itself if it would
/// take many.
pub fn upper(c: char) -> char {
	let mut u = c.to_uppercase();
	match (u.next(), u.next()) {
		(Some(x), None) => x,
		_ => c,
	}
}

pub fn upper_all(s: &str) -> String {
	s.chars().map(upper).collect()
}

fn is_plain(s: &str) -> bool {
	let b = s.as_bytes();
	let (Some(first), Some(last)) = (b.first(), b.last()) else { return true };
	if first.is_ascii_whitespace() || last.is_ascii_whitespace() || *first == 11 || *last == 11 {
		return false;
	}
	let mut i = 0;
	while i < b.len() {
		match b[i] {
			b'A'..=b'Z' => return false,
			0..0x80 => i += 1,
			0xc3 if b[i + 1] >= 0x9f => i += 2,
			_ => return false,
		}
	}
	true
}

/// norm is the form words are looked up in: trimmed, in lower case and with
/// plain hyphens.
pub fn norm(s: &str) -> Cow<'_, str> {
	if is_plain(s) {
		return Cow::Borrowed(s);
	}
	let fold = |c| if c == '\u{2010}' || c == '\u{2011}' { '-' } else { lower(c) };
	Cow::Owned(s.trim().chars().map(fold).collect())
}

pub fn runes(s: &str) -> usize {
	s.chars().count()
}

pub fn take(s: &str, n: usize) -> &str {
	s.char_indices().nth(n).map_or(s, |(i, _)| &s[..i])
}

/// strip drops the last n characters.
pub fn strip(s: &str, n: usize) -> &str {
	if n == 0 {
		return s;
	}
	s.char_indices().rev().nth(n - 1).map_or("", |(i, _)| &s[..i])
}

pub fn last(s: &str) -> Option<char> {
	s.chars().next_back()
}

pub fn is_word(c: char) -> bool {
	c.is_alphabetic() || c == '-'
}

pub fn starts_upper(s: &str) -> bool {
	s.chars().next().is_some_and(char::is_uppercase)
}

fn first_as(s: &str, f: fn(char) -> char) -> String {
	let mut cs = s.chars();
	cs.next().map(f).into_iter().chain(cs).collect()
}

pub fn upper_first(s: &str) -> String {
	first_as(s, upper)
}

pub fn lower_first(s: &str) -> String {
	first_as(s, lower)
}

/// after_first is s without its first character.
pub fn after_first(s: &str) -> &str {
	let mut cs = s.chars();
	cs.next();
	cs.as_str()
}

pub fn tokens(s: &str) -> impl Iterator<Item = Cow<'_, str>> {
	s.split(|c| !is_word(c)).map(|w| w.trim_matches('-')).filter(|w| !w.is_empty()).map(norm)
}

/// words gives where each word of a text starts and ends.
pub fn words(text: &str) -> Vec<(usize, usize)> {
	let mut out = Vec::new();
	let mut start = None;
	for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
		match start {
			None if is_word(c) && c != '-' => start = Some(i),
			Some(from) if !is_word(c) => {
				out.push((from, from + text[from..i].trim_end_matches('-').len()));
				start = None;
			}
			_ => {}
		}
	}
	out
}

/// match_case writes s in the case of the original word.
pub fn match_case(original: &str, s: &str) -> String {
	let letters = original.chars().filter(|c| c.is_alphabetic()).count();
	if letters > 1 && !original.chars().any(char::is_lowercase) {
		return upper_all(s);
	}
	if starts_upper(original) { upper_first(s) } else { s.to_string() }
}

/// utf16 counts s as JavaScript does.
pub fn utf16(s: &str) -> usize {
	s.chars().map(char::len_utf16).sum()
}

/// short cuts s to at most n characters, at a space.
pub fn short(s: &str, n: usize) -> Cow<'_, str> {
	let c = take(s, n);
	if c.len() == s.len() {
		return Cow::Borrowed(s);
	}
	let c = c.rfind(' ').map_or(c, |i| &c[..i]);
	Cow::Owned([c.trim_end_matches([',', ';', ':', ' ']), "…"].concat())
}

/// unique drops later repeats.
pub fn unique<T: PartialEq>(v: Vec<T>) -> Vec<T> {
	let mut out = Vec::with_capacity(v.len());
	for x in v {
		if !out.contains(&x) {
			out.push(x);
		}
	}
	out
}

/// sort sorts v and keeps equal items in place. It is slower than the sorts of
/// the standard library, but those take 5 KB for each type.
pub fn sort<T>(v: &mut Vec<T>, cmp: impl Fn(&T, &T) -> Ordering) {
	let mut by: Vec<u32> = (0..v.len() as u32).collect();
	arrange(&mut by, &|a, b| cmp(&v[a as usize], &v[b as usize]));
	let mut all: Vec<Option<T>> = v.drain(..).map(Some).collect();
	v.extend(by.into_iter().filter_map(|i| all[i as usize].take()));
}

fn arrange(by: &mut [u32], cmp: &dyn Fn(u32, u32) -> Ordering) {
	by.sort_by(|&a, &b| cmp(a, b));
}
