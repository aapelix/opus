// Putki: the days on which the user has played Pähkinä, kept in this browser
// and, when they are signed in, in their account too. A day is a number as in
// cloudflare/site/game.ts.
{
	const KEY = "sana-putki";
	const DAY = 86_400_000;
	const about = document.querySelector('a[href="/pahkina"] .about');
	const usual = about?.textContent;
	const wall = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Helsinki", dateStyle: "short", timeStyle: "medium" });
	// here is the time a clock in Finland shows, as if it were UTC.
	const here = (at) => Date.parse(`${wall.format(at).replace(" ", "T")}Z`);
	const today = () => Math.floor(here(Date.now()) / DAY);

	// left tells how many milliseconds a day has left.
	function left(day) {
		const end = (day + 1) * DAY;
		return end - (here(end) - end) - Date.now();
	}

	function read() {
		try {
			const s = JSON.parse(localStorage.getItem(KEY));
			if (Array.isArray(s?.days)) return { who: s.who, days: s.days.filter(Number.isInteger) };
		} catch {}
		return { days: [] };
	}

	function write(s) {
		try {
			localStorage.setItem(KEY, JSON.stringify(s));
		} catch {}
		remind();
	}

	const join = (a, b) => [...new Set([...a, ...b])].sort((x, y) => x - y);
	const played = () => read().days;

	// add marks a day as played, and tells if it was not. A page left open by
	// someone who has signed out does not add to the days of another.
	function add(day, who) {
		const s = read();
		if (s.days.includes(day) || (who && who !== s.who)) return false;
		write({ ...s, days: join(s.days, [day]) });
		return true;
	}

	// run counts the days in a row up to today, or to yesterday if today is
	// still to be played, and the most there have been.
	function run(days, now) {
		let [best, n] = [0, 0];
		const ends = new Map();
		for (const day of days) {
			n = ends.has(day - 1) ? n + 1 : 1;
			ends.set(day, n);
			best = Math.max(best, n);
		}
		return { now: ends.get(now) ?? ends.get(now - 1) ?? 0, best, all: days.length };
	}

	// sync joins the days here and in the account. It is false if that should
	// be tried again.
	async function sync() {
		const { days, who } = read();
		try {
			const res = await fetch("/api/pahkina/putki", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ days, who }),
				keepalive: true
			});
			if (res.status === 409) {
				// These are of someone who has signed out.
				write({ days: [] });
				return sync();
			}
			if (res.status === 401) return true;
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const got = await res.json();
			write({ who: got.who, days: join(got.days, played()) });
			return true;
		} catch (error) {
			console.error("Could not save the streak.", error);
			return false;
		}
	}

	const forget = () => {
		try {
			localStorage.removeItem(KEY);
		} catch {}
		remind();
	};

	// remind tells on the front page of a streak that ends if today is not
	// played.
	function remind() {
		if (!about) return;
		const days = played();
		const { now } = run(days, today());
		const due = now > 1 && !days.includes(today());
		about.textContent = due ? `Jatka ${now} päivän putkea` : usual;
		about.classList.toggle("due", due);
	}

	globalThis.streak = { today, left, played, add, run, sync, forget };
	remind();
	addEventListener("pageshow", (e) => e.persisted && remind());
	addEventListener("storage", (e) => e.key === KEY && remind());
}
