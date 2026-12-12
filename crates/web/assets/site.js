// Sana-kirja: page changes without reloads, search suggestions, and the pages' own tools.
{
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, content, cls) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...[content ?? ""].flat());
    return e;
  };
  const wordUrl = (w) => "/w/" + encodeURIComponent(w);
  const later = (signal, f, ms) => {
    const t = setTimeout(f, ms);
    signal.addEventListener("abort", () => clearTimeout(t));
    return t;
  };
  const post = async (url, body, signal) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  };
  const store = {
    get(area, key) {
      try {
        return window[area].getItem(key);
      } catch {
        return null;
      }
    },
    set(area, key, value) {
      try {
        window[area].setItem(key, value);
      } catch {
        // private mode or full: only a convenience is lost
      }
    },
  };

  /* ---------- theme ---------- */

  const themeColor = $('meta[name="theme-color"]');
  const syncThemeColor = () => {
    themeColor.content = getComputedStyle(document.body).backgroundColor;
  };
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () =>
    root.dataset.theme ? root.dataset.theme === "dark" : darkQuery.matches;
  // the new theme spreads out from the button in a circle
  const toggleTheme = (button) => {
    const next = isDark() ? "light" : "dark";
    const apply = () => {
      root.dataset.theme = next;
      store.set("localStorage", "sana-theme", next);
      syncThemeColor();
    };
    root.classList.add("still");
    const settle = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => root.classList.remove("still", "theming")),
      );
    if (!document.startViewTransition || reduced.matches) {
      apply();
      settle();
      return;
    }
    const r = button.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const end = Math.hypot(
      Math.max(x, innerWidth - x),
      Math.max(y, innerHeight - y),
    );
    root.classList.add("theming");
    const t = document.startViewTransition(apply);
    t.ready
      .then(() =>
        root.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${end}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 560,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        ),
      )
      .catch(() => {});
    t.finished.finally(settle);
  };
  darkQuery.addEventListener("change", syncThemeColor);

  /* ---------- loading pages ---------- */

  const bar = $("#progress");
  let barTimer;
  const progress = {
    start() {
      clearTimeout(barTimer);
      barTimer = setTimeout(() => {
        bar.className = "";
        void bar.offsetWidth;
        bar.className = "run";
      }, 120);
    },
    done() {
      clearTimeout(barTimer);
      if (bar.className === "run") bar.className = "done";
    },
  };

  const pages = new Map();
  const bare = (url) => {
    const u = new URL(url, location.href);
    u.hash = "";
    return u.href;
  };
  const routable = (u) =>
    u.origin === location.origin && !u.pathname.startsWith("/assets/");
  const load = (url) => {
    const key = bare(url);
    const kept = pages.get(key);
    if (kept && Date.now() - kept.at < 60_000) return kept.page;
    const page = fetch(key, { headers: { Accept: "text/html" } }).then(
      async (res) => {
        if (!(res.headers.get("content-type") || "").includes("text/html"))
          throw new Error("Not a page");
        return { html: await res.text(), url: res.url };
      },
    );
    page.catch(() => pages.delete(key));
    pages.set(key, { page, at: Date.now() });
    if (pages.size > 50) pages.delete(pages.keys().next().value);
    return page;
  };
  const prefetch = (url) => {
    const u = new URL(url, location.href);
    if (routable(u) && bare(u) !== bare(location.href))
      load(u.href).catch(() => {});
  };

  // the word clicked grows into the headword of the next page
  let morphed = [];
  const morph = (from, url) => {
    if (!from) return;
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith("/w/")) return;
    const m = from.querySelector?.(".mw") || from;
    const word = decodeURIComponent(u.pathname.slice(3)).toLowerCase();
    if (
      m.textContent.trim().toLowerCase() !== word ||
      m.getClientRects().length !== 1
    )
      return;
    const old = $(".headword");
    if (old) old.style.viewTransitionName = "none";
    m.style.viewTransitionName = "headword";
    morphed = [old, m].filter(Boolean);
  };
  const unmorph = () => {
    for (const e of morphed) e.style.viewTransitionName = "";
    morphed = [];
  };

  let at = 0; // this entry's place in the history, to tell back from forward
  let shown = bare(location.href);
  let navigation = 0;
  const saveScroll = () =>
    history.replaceState({ ...history.state, at, y: scrollY }, "");

  // the two Tyhmennys modes and every filter, sort and page of the examples are one page each:
  // moving between them changes the content in place instead of bringing in a new page
  const place = (u) =>
    u.pathname.startsWith("/tyhmennys") ? "/tyhmennys" : u.pathname;
  const inPlace = (a, b) =>
    ["/esimerkit", "/tyhmennys"].includes(place(a)) && place(a) === place(b);

  const go = async (
    url,
    { push = true, from = null, back = false, y = null } = {},
  ) => {
    const target = new URL(url, location.href);
    const id = ++navigation;
    progress.start();
    let page;
    try {
      page = await load(target.href);
    } catch {
      location.href = target.href;
      return;
    }
    if (id !== navigation) return;
    const doc = new DOMParser().parseFromString(page.html, "text/html");
    const next = doc.getElementById("app");
    if (!next) {
      location.href = target.href;
      return;
    }
    const final = new URL(page.url);
    final.hash = target.hash;
    const quiet = inPlace(new URL(location.href), final);
    // clicking the page you are on does not add a history entry
    if (push && bare(final.href) === bare(location.href)) {
      history.replaceState({ at, y: 0 }, "", final.href);
    } else if (push) {
      saveScroll();
      history.pushState({ at: ++at, y: 0 }, "", final.href);
    }
    shown = bare(final.href);
    const swap = () => {
      stop?.abort();
      document.title = doc.title;
      $("#app").replaceWith(document.adoptNode(next));
      const anchor =
        final.hash &&
        document.getElementById(decodeURIComponent(final.hash.slice(1)));
      if (y != null) scrollTo({ top: y, behavior: "instant" });
      else if (anchor) anchor.scrollIntoView({ behavior: "instant" });
      else scrollTo({ top: 0, behavior: "instant" });
      start();
    };
    // with reduced motion the stylesheet makes this a plain cross-fade
    if (
      document.startViewTransition &&
      document.visibilityState === "visible"
    ) {
      if (!reduced.matches) morph(from, final.href);
      root.classList.toggle("back", back);
      root.classList.toggle("in-place", quiet);
      root.classList.add("routed");
      const t = document.startViewTransition(swap);
      // a quicker click skips this transition for its own; that is fine
      t.ready.catch(() => {});
      t.finished.finally(() => {
        root.classList.remove("back", "in-place");
        unmorph();
      });
      await t.updateCallbackDone.catch(() => {});
    } else {
      swap();
    }
    progress.done();
    $("#announce").textContent = doc.title;
    if (!document.activeElement || document.activeElement === document.body)
      $("#main")?.focus({ preventScroll: true });
  };

  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const a = event.target.closest("a[href]");
    if (!a || a.target || a.hasAttribute("download")) return;
    const u = new URL(a.href, location.href);
    if (!routable(u)) return;
    // a jump within the page is the browser's
    if (u.hash && bare(u) === bare(location.href)) return;
    event.preventDefault();
    go(u.href, { from: a });
  });
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (event.defaultPrevented || form.method.toLowerCase() !== "get") return;
    const u = new URL(form.action, location.href);
    if (!routable(u)) return;
    event.preventDefault();
    const data = [...new FormData(form, event.submitter)].filter(
      ([, v]) => typeof v === "string",
    );
    u.search = new URLSearchParams(data).toString();
    go(u.href);
  });
  addEventListener("popstate", (event) => {
    if (bare(location.href) === shown) return; // only the hash changed
    const to = event.state?.at ?? 0;
    const back = to < at;
    at = to;
    go(location.href, { push: false, back, y: event.state?.y ?? 0 });
  });

  let hover;
  document.addEventListener("pointerover", (event) => {
    const a = event.target.closest?.("a[href]");
    clearTimeout(hover);
    if (a && !a.target) hover = setTimeout(() => prefetch(a.href), 65);
  });
  document.addEventListener(
    "touchstart",
    (event) => {
      const a = event.target.closest?.("a[href]");
      if (a && !a.target) prefetch(a.href);
    },
    { passive: true },
  );
  document.addEventListener("focusin", (event) => {
    if (event.target.matches?.("a[href]:not([target])"))
      prefetch(event.target.href);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
      return;
    if (event.target.closest("input, textarea, select, [contenteditable]"))
      return;
    const input = $("#search");
    if (!input) return;
    event.preventDefault();
    input.focus();
    input.select();
  });

  let scrollSave;
  addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollSave);
      scrollSave = setTimeout(saveScroll, 150);
    },
    { passive: true },
  );

  /* ---------- search suggestions ---------- */

  const combobox = (input, signal) => {
    const form = input.form;
    const list = $("#suggest", form);
    const status = $("#suggest-status", form);
    let items = [];
    let active = -1;
    let typed = "";
    let timer;
    let ctrl;
    const on = (target, type, f) =>
      target.addEventListener(type, f, { signal });

    const hide = () => {
      list.hidden = true;
      active = -1;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    };
    const mark = (scroll = true) => {
      [...list.children].forEach((li, i) =>
        li.setAttribute("aria-selected", String(i === active)),
      );
      if (active < 0) {
        input.removeAttribute("aria-activedescendant");
        return;
      }
      input.setAttribute("aria-activedescendant", "sg" + active);
      if (scroll) list.children[active].scrollIntoView({ block: "nearest" });
      prefetch(wordUrl(items[active].w));
    };
    const pick = (i) => {
      const li = list.children[i];
      const url = wordUrl(items[i].w);
      // the list stays until the page changes, so the word can grow from it
      go(url, { from: li && $(".mw", li) });
    };
    const render = () => {
      list.replaceChildren(
        ...items.map((item, i) => {
          const word = item.w;
          const head = word.toLowerCase().startsWith(typed.toLowerCase())
            ? [word.slice(0, typed.length), el("b", word.slice(typed.length))]
            : [el("b", word)];
          const li = el("li", [
            el("span", head, "sg-w mw"),
            item.d ? el("span", item.d, "sg-d") : "",
          ]);
          li.id = "sg" + i;
          li.setAttribute("role", "option");
          li.addEventListener("pointerdown", (event) => {
            event.preventDefault();
            pick(i);
          });
          li.addEventListener("pointerenter", () => {
            active = i;
            mark(false);
          });
          return li;
        }),
      );
      const was = list.hidden;
      list.hidden = items.length === 0;
      if (was && !list.hidden) list.style.animation = "";
      else list.style.animation = "none";
      input.setAttribute("aria-expanded", String(items.length > 0));
      status.textContent = items.length
        ? `${items.length} ehdotusta. Valitse nuolinäppäimillä.`
        : "Ei ehdotuksia. Voit silti hakea painamalla Enter.";
      mark();
    };

    on(input, "input", () => {
      clearTimeout(timer);
      ctrl?.abort();
      typed = input.value.trim();
      if (typed.length < 2) {
        items = [];
        hide();
        return;
      }
      const query = typed;
      timer = later(
        signal,
        async () => {
          ctrl = new AbortController();
          try {
            const res = await fetch("/suggest?q=" + encodeURIComponent(query), {
              signal: ctrl.signal,
            });
            if (!res.ok)
              throw new Error(`Suggestion request failed: ${res.status}`);
            const found = await res.json();
            if (!Array.isArray(found))
              throw new TypeError("Suggestions must be a list.");
            if (
              input.value.trim() !== query ||
              document.activeElement !== input
            )
              return;
            items = found.filter((x) => typeof x?.w === "string");
            active = -1;
            render();
            // Enter goes here, so have it ready
            prefetch("/s?q=" + encodeURIComponent(query));
          } catch (error) {
            if (error.name === "AbortError") return;
            items = [];
            hide();
            console.error("Could not load search suggestions.", error);
          }
        },
        70,
      );
    });
    on(input, "keydown", (event) => {
      if (event.key === "Escape") {
        if (list.hidden) input.blur();
        hide();
        return;
      }
      if (list.hidden || !items.length) return;
      if (event.key === "ArrowDown") {
        active = (active + 1) % items.length;
        mark();
        event.preventDefault();
      } else if (event.key === "ArrowUp") {
        active = (active - 1 + items.length) % items.length;
        mark();
        event.preventDefault();
      } else if (event.key === "Enter" && active >= 0) {
        event.preventDefault();
        pick(active);
      }
    });
    on(input, "blur", hide);
    on(input, "focus", () => {
      if (items.length && input.value.trim() === typed) render();
    });
    on(form, "submit", () => {
      hide();
      input.blur();
    });
  };

  /* ---------- word page ---------- */

  const tabs = (page, signal) => {
    for (const box of $$("[data-tabs]", page)) {
      const strip = $(".tabs", box);
      if (!strip) continue;
      const buttons = $$('[role="tab"]', strip);
      const panels = $$(":scope > .panel", box);
      const pill = $(".seg-pill", strip);
      const key = "sana-tab:" + buttons.map((b) => b.textContent).join("|");
      let current = 0;
      const place = (animate) => {
        const b = buttons[current];
        pill.style.transition = animate ? "" : "none";
        pill.style.width = b.offsetWidth + "px";
        pill.style.transform = `translateX(${b.offsetLeft}px)`;
      };
      const select = (i, how = {}) => {
        current = i;
        buttons.forEach((b, j) => {
          b.setAttribute("aria-selected", String(i === j));
          b.tabIndex = i === j ? 0 : -1;
        });
        panels.forEach((p, j) => p.classList.toggle("on", i === j));
        place(how.animate);
        if (how.focus) buttons[i].focus();
        const b = buttons[i];
        const left = b.offsetLeft - 24;
        const right = b.offsetLeft + b.offsetWidth + 24 - strip.clientWidth;
        const behavior = how.animate ? "smooth" : "instant";
        if (strip.scrollLeft > left) strip.scrollTo({ left, behavior });
        else if (strip.scrollLeft < right)
          strip.scrollTo({ left: right, behavior });
        if (how.animate) store.set("sessionStorage", key, b.textContent);
      };
      buttons.forEach((b, i) => {
        const id = `tab-${Math.random().toString(36).slice(2, 8)}`;
        b.id = id;
        panels[i].id = id + "-panel";
        b.setAttribute("aria-controls", panels[i].id);
        panels[i].setAttribute("aria-labelledby", id);
        b.addEventListener("click", () => select(i, { animate: true }), {
          signal,
        });
      });
      strip.addEventListener(
        "keydown",
        (event) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
          if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            select(event.key === "Home" ? 0 : buttons.length - 1, {
              animate: true,
              focus: true,
            });
          } else if (step) {
            event.preventDefault();
            select((current + step + buttons.length) % buttons.length, {
              animate: true,
              focus: true,
            });
          }
        },
        { signal },
      );
      const saved = buttons.findIndex(
        (b) => b.textContent === store.get("sessionStorage", key),
      );
      select(Math.max(saved, 0));
      const resized = new ResizeObserver(() => place(false));
      resized.observe(strip);
      signal.addEventListener("abort", () => resized.disconnect());
      document.fonts?.ready.then(() => !signal.aborted && place(false));
    }
  };

  const toc = (page, signal) => {
    // a page loaded in full builds its list before it is drawn; one swapped in is built here
    const nav = $(".toc", page);
    if (nav?.hidden) window.sanaToc?.(page);
    if (!nav || nav.hidden) return;
    const heads = $$("[data-toc]", page);
    const anchors = $$("a", nav);
    // one bar that slides to the section you are on, instead of a border on each link
    const list = $("ol", nav);
    const mark = document.createElement("span");
    mark.className = "toc-mark";
    mark.setAttribute("aria-hidden", "true");
    list.append(mark);
    const place = (animate) => {
      const a = anchors[last];
      if (!a) return;
      mark.style.transition = animate ? "" : "none";
      mark.style.transform = "translateY(" + a.offsetTop + "px)";
      mark.style.height = a.offsetHeight + "px";
      mark.style.opacity = "1";
      if (!animate) void mark.offsetWidth;
    };
    let last = -1;
    const spy = () => {
      const line = innerHeight * 0.3;
      let i = 0;
      heads.forEach((h, j) => {
        if (h.getBoundingClientRect().top < line) i = j;
      });
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4)
        i = heads.length - 1;
      if (i === last) return;
      const first = last === -1;
      last = i;
      anchors.forEach((a, j) => a.classList.toggle("on", j === i));
      place(!first);
    };
    let frame;
    addEventListener(
      "scroll",
      () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(spy);
      },
      { passive: true, signal },
    );
    addEventListener("resize", () => place(false), { signal });
    document.fonts?.ready.then(() => !signal.aborted && place(false));
    spy();
  };

  /* ---------- rewriting ---------- */

  const copyButton = (button, text, signal) => {
    const label = button.textContent;
    button.addEventListener(
      "click",
      async () => {
        try {
          await navigator.clipboard.writeText(text());
          button.textContent = "Kopioitu";
          button.classList.add("done");
        } catch (error) {
          button.textContent = "Ei onnistunut";
          console.error("Could not copy the text.", error);
        }
        later(
          signal,
          () => {
            button.textContent = label;
            button.classList.remove("done");
          },
          1400,
        );
      },
      { signal },
    );
  };
  // the same text in both ways of rewriting
  const sharedText = (text, signal) => {
    if (!text.value)
      text.value = store.get("sessionStorage", "sana-text") || "";
    text.addEventListener(
      "input",
      () => store.set("sessionStorage", "sana-text", text.value),
      { signal },
    );
  };
  const grow = (text) => {
    text.style.height = "auto";
    text.style.height = text.scrollHeight + "px";
  };

  const funny = (page, signal) => {
    const text = $("#write-text", page);
    const out = $("#funny-out", page);
    const status = $("#write-status", page);
    const again = $("#funny-again", page);
    const empty = out.innerHTML;
    // each piece with options shows options[at], or the original when at is their number
    let pieces = [];
    let timer;
    let ctrl;
    // the choice made last for each word, so that the next one is another
    let last = new Map();
    // proverbs and the like put in before
    let told = new Set();
    const FEW = 3;
    const roll = (piece) => {
      // a sentence turned about gives its verb a -pa
      const key = piece.text && piece.text.toLowerCase().replace(/p[aä]$/, "");
      const before = key ? last.get(key) : undefined;
      const ways = piece.options.map((o, i) => ({ at: i, weight: o.weight }));
      // with little to choose from the original will do now and then
      if (key && before !== undefined && ways.length < FEW)
        ways.push({ at: ways.length, weight: 1 });
      const others = ways.filter(
        (w) =>
          w.at !== before &&
          !(piece.text === "" && told.has(piece.options[w.at].text)),
      );
      let left = Math.random() * others.reduce((sum, w) => sum + w.weight, 0);
      piece.at = (
        others.find((w) => (left -= w.weight) < 0) ??
        others[0] ??
        ways[0]
      ).at;
      if (key) return [key, piece.at];
    };
    const shown = (piece) => piece.options[piece.at]?.text ?? piece.text;
    const pop = (e, delay) => {
      e.style.animationDelay = delay + "ms";
      e.classList.add("pop");
      e.addEventListener("animationend", () => e.classList.remove("pop"), {
        once: true,
      });
    };
    // a click shows the next word at once, and can be clicked again straight away
    const flip = (e) => {
      e.classList.remove("pop", "flip");
      e.style.animationDelay = "";
      void e.offsetWidth;
      e.classList.add("flip");
      e.addEventListener("animationend", () => e.classList.remove("flip"), {
        once: true,
      });
    };
    const draw = () => {
      if (!pieces.length) {
        out.innerHTML = empty;
        return;
      }
      let n = 0;
      out.replaceChildren(
        ...pieces.map((piece) => {
          if (!piece.options.length) return piece.text;
          const e = el("span", "", "swap");
          e.tabIndex = 0;
          e.setAttribute("role", "button");
          e.title = piece.text ? "Alun perin: " + piece.text : "Lisätty";
          const update = () => {
            e.textContent = shown(piece) || "＋";
            e.classList.toggle("original", piece.at === piece.options.length);
          };
          const next = () => {
            piece.at = (piece.at + 1) % (piece.options.length + 1);
            update();
            flip(e);
          };
          e.addEventListener("click", next);
          e.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            next();
          });
          update();
          pop(e, Math.min(n++ * 30, 240));
          return e;
        }),
      );
    };
    const change = (wait) => {
      grow(text);
      clearTimeout(timer);
      ctrl?.abort();
      if (!text.value.trim()) {
        pieces = [];
        status.textContent = "";
        draw();
        return;
      }
      timer = later(
        signal,
        async () => {
          ctrl = new AbortController();
          try {
            pieces = await post(
              "/tyhmennys/muunna",
              { text: text.value, seed: Math.floor(Math.random() * 2 ** 32) },
              ctrl.signal,
            );
            status.textContent = pieces.some((p) => p.options.length)
              ? ""
              : "Tästä ei keksitty mitään.";
            const now = pieces
              .map((piece) => piece.options.length && roll(piece))
              .filter(Boolean);
            last = new Map(now);
            told = new Set(
              pieces
                .filter((p) => p.options.length && !p.text)
                .map(shown)
                .concat([...told].slice(0, 20)),
            );
            draw();
          } catch (error) {
            if (error.name === "AbortError") return;
            status.textContent = "Muunnos ei onnistunut.";
            console.error("Could not rewrite the text.", error);
          }
        },
        wait,
      );
    };
    sharedText(text, signal);
    text.addEventListener("input", () => change(300), { signal });
    again.addEventListener(
      "click",
      () => {
        again.classList.remove("spin");
        void again.offsetWidth;
        again.classList.add("spin");
        change(0);
      },
      { signal },
    );
    copyButton(
      $("#write-copy", page),
      () => pieces.map((p) => (p.options.length ? shown(p) : p.text)).join(""),
      signal,
    );
    signal.addEventListener("abort", () => ctrl?.abort());
    change(0);
  };

  const manual = (page, signal) => {
    const text = $("#write-text", page);
    const back = $("#write-marks", page);
    const panel = $("#write-panel", page);
    const status = $("#write-status", page);
    const WORD = /\p{Alphabetic}(?:[\p{Alphabetic}-]*\p{Alphabetic})?/gu;
    const empty = [...panel.childNodes];
    let marks = [];
    let current = null;
    let markTimer;
    let pickTimer;
    let markCtrl;
    let wordCtrl;

    const link = (word) => {
      const a = el("a", word);
      a.href = wordUrl(word);
      a.target = "_blank";
      return a;
    };
    const bold = (s) =>
      s.split("**").map((part, i) => (i % 2 ? el("b", part) : part));
    const fill = (...nodes) => {
      panel.replaceChildren(...nodes);
      panel.classList.remove("in");
      void panel.offsetWidth;
      panel.classList.add("in");
    };
    const draw = () => {
      const out = [];
      const all = [...marks];
      if (current && !all.some((m) => m.start === current.start))
        all.push(current);
      all.sort((a, b) => a.start - b.start);
      let upTo = 0;
      for (const m of all) {
        if (m.start < upTo) continue;
        const e = el("mark", text.value.slice(m.start, m.end));
        if (!m.synonyms && !m.idioms) e.style.textDecoration = "none";
        else if (!m.synonyms) e.classList.add("idiom");
        if (current && m.start === current.start) e.classList.add("current");
        out.push(text.value.slice(upTo, m.start), e);
        upTo = m.end;
      }
      out.push(text.value.slice(upTo) + "\n");
      back.replaceChildren(...out);
      grow(text);
    };
    const check = () => {
      clearTimeout(markTimer);
      markCtrl?.abort();
      if (!text.value.trim()) {
        status.textContent = "";
        return;
      }
      markTimer = later(
        signal,
        async () => {
          const ctrl = (markCtrl = new AbortController());
          try {
            marks = await post(
              "/tyhmennys/teksti",
              { text: text.value },
              ctrl.signal,
            );
            status.textContent = marks.length ? "" : "Ei ehdotuksia.";
            draw();
          } catch (error) {
            if (error.name === "AbortError") return;
            status.textContent = "Ehdotuksia ei saatu.";
            console.error("Could not check the text.", error);
          }
        },
        400,
      );
    };
    const replace = (word) => {
      if (!current) return;
      const { start, end } = current;
      text.focus();
      text.setSelectionRange(start, end);
      // unlike setRangeText this can be undone
      if (!document.execCommand("insertText", false, word)) {
        text.setRangeText(word, start, end, "end");
        text.dispatchEvent(new Event("input"));
      }
    };
    const list = (title, items) =>
      items.length ? [el("h3", title), el("ul", items)] : [];
    const idiom = (i) => el("li", [el("b", i.phrase), el("small", i.gloss)]);
    const show = (word, s) => {
      const out = [el("h2", word)];
      for (const r of s.readings) {
        out.push(el("p", [link(r.lemma), r.def ? " – " + r.def : ""]));
        const buttons = r.synonyms.flatMap((x) =>
          x.forms.map((form) => {
            const b = el(
              "button",
              x.register.length
                ? [form, el("small", x.register.join(", "))]
                : form,
            );
            b.type = "button";
            b.title = x.lemma;
            b.addEventListener("click", () => replace(form));
            return el("li", b);
          }),
        );
        if (buttons.length) out.push(el("ul", buttons, "write-choices"));
      }
      out.push(...list("Sama sanontana", s.idioms.map(idiom)));
      out.push(...list("Sanontoja tästä sanasta", s.sayings.map(idiom)));
      out.push(
        ...list(
          "Esimerkkejä",
          s.examples.map((x) => {
            const src = el(x.url ? "a" : "span", x.source);
            if (x.url && /^https?:/.test(x.url)) {
              src.href = x.url;
              src.target = "_blank";
            }
            return el("li", [...bold(x.text), el("small", src)]);
          }),
        ),
      );
      if (out.length === 1) out.push(el("p", "Ei löytyny mitään."));
      fill(...out);
      panel.scrollTop = 0;
    };
    const pick = async () => {
      const pos = text.selectionStart;
      if (document.activeElement !== text || pos !== text.selectionEnd) return;
      let hit = null;
      for (const m of text.value.matchAll(WORD)) {
        if (m.index <= pos && pos <= m.index + m[0].length)
          hit = { start: m.index, end: m.index + m[0].length, word: m[0] };
      }
      if (
        hit &&
        current &&
        hit.start === current.start &&
        hit.word === current.word
      )
        return;
      wordCtrl?.abort();
      if (!hit) return;
      current = hit;
      const mark = marks.find((m) => m.start === hit.start);
      if (mark)
        Object.assign(current, {
          synonyms: mark.synonyms,
          idioms: mark.idioms,
        });
      draw();
      const from =
        Math.max(
          ...[".", "!", "?", "\n"].map((c) =>
            hit.start ? text.value.lastIndexOf(c, hit.start - 1) : -1,
          ),
        ) + 1;
      const rest = text.value.slice(hit.end).search(/[.!?\n]/);
      const sentence = text.value.slice(
        from,
        rest < 0 ? undefined : hit.end + rest,
      );
      const ctrl = (wordCtrl = new AbortController());
      try {
        const found = await post(
          "/tyhmennys/sana",
          { sentence, word: hit.word },
          ctrl.signal,
        );
        if (current === hit) show(hit.word, found);
      } catch (error) {
        if (error.name === "AbortError") return;
        if (current === hit) {
          current = null;
          fill(el("p", "Ehdotuksia ei saatu."));
        }
        console.error("Could not load suggestions.", error);
      }
    };

    sharedText(text, signal);
    text.addEventListener(
      "input",
      () => {
        // the places of the old marks are wrong now
        marks = [];
        current = null;
        wordCtrl?.abort();
        if (!text.value.trim()) fill(...empty);
        draw();
        check();
      },
      { signal },
    );
    for (const type of ["click", "keyup", "input"]) {
      text.addEventListener(
        type,
        () => {
          clearTimeout(pickTimer);
          pickTimer = later(signal, pick, type === "click" ? 0 : 300);
        },
        { signal },
      );
    }
    copyButton($("#write-copy", page), () => text.value, signal);
    addEventListener("resize", draw, { signal });
    document.fonts?.ready.then(() => !signal.aborted && draw());
    signal.addEventListener("abort", () => {
      markCtrl?.abort();
      wordCtrl?.abort();
    });
    draw();
    check();
  };

  /* ---------- the otter on the front page ---------- */

  const otter = (app, signal) => {
    const box = $(".otter", app);
    if (!box) return;
    const btn = $(".otter-btn", box);
    const fig = $(".otter-fig", box);
    const hat = $(".otter-hat", box);
    const shadow = $(".otter-shadow", box);
    const say = $(".otter-say", box);
    const link = (w, label = w) => {
      const a = el("a", label);
      a.href = wordUrl(w);
      return a;
    };
    // it speaks like a sage who has thought too long underwater: verb last, sense optional
    const hello = "Älä mua töki";
    const lines = [
      () => [
        "Pinnan ymmärtää vain se, joka pohjassa on käynyt. ",
        link("sukeltaa", "Sukeltaa"),
        " täytyy sinun.",
      ],
      () => "Märkä olen, siis olen.",
      () => [
        "Kahdesti samaan ",
        link("joki", "jokeen"),
        " astua et voi. Uida kyllä voit.",
      ],
      () => [
        "Taipuu ",
        link("kaisla"),
        ", katkea se ei. Kaisla minä en ole. Siksi sukellan.",
      ],
      () => ["Hiljaa ui ", link("hauki"), ". Kovaa ajattelee."],
      () => ["Kuuta järvestä kalastin. Märkä olin minä, ", link("kuu"), " ei."],
      () => [
        "Mitä on hattu ilman päätä? Musta ",
        link("tyhjyys"),
        ", joka odottaa.",
      ],
      () => "Kalaa sinä etsit. Kala sinua etsi ei. Siinäpä on ero.",
      () => ["Ei rantaan ", link("laituri"), " pääty. Laiturista ranta alkaa."],
      () => ["Pyöreä on ", link("pulla"), ", koska pyöreä on elämä."],
      () => [
        "Nähdä ",
        link("löyly", "löylyä"),
        " et voi, vain tuntea. Niin myös minut.",
      ],
      () => [
        "Ken aamulla ",
        link("kuikka", "kuikkii"),
        ", se illalla kaislii.",
      ],
      () => [
        "Kysyy ",
        link("hölmö"),
        ". Sukeltaa viisas. Molempia saukko tekee.",
      ],
      () =>
        "Järvi muistaa kalan. Järveä kala muista ei. Surullista se on. Ja kaunista.",
      () => [
        "Ei ",
        link("kivi"),
        " kiirehdi, silti rannalle päätyy. Kiirehtiä sinunkaan ei tarvitse.",
      ],
      () => [
        "Syvällä ",
        link("ahven"),
        " pinnasta uneksii, pinnalla saukko pohjasta. Tyytyväinen kukaan ei ole.",
      ],
    ];
    // every saying once, in a new order each round, before any comes again
    let deck = [];
    const next = () => {
      if (!deck.length)
        deck = lines.map((_, k) => k).sort(() => Math.random() - 0.5);
      return lines[deck.pop()]();
    };

    // blinks now and then, sometimes twice
    const blink = () => {
      box.classList.add("blinking");
      later(signal, () => box.classList.remove("blinking"), 120);
      if (Math.random() < 0.2) later(signal, blink, 260);
      else later(signal, blink, 2400 + Math.random() * 4000);
    };
    later(signal, blink, 1500 + Math.random() * 2000);

    let said = 0;
    let quick = 0;
    let last = 0;
    let hush;
    let glad;
    const moves = [];
    // a hop pressed in mid-air starts from where it is, not from the ground
    const move = (node, frames, ms) => {
      if (!node) return;
      const from = getComputedStyle(node).transform;
      moves.find((m) => m.effect.target === node)?.cancel();
      const m = node.animate(
        [{ transform: from === "none" ? "none" : from }, ...frames],
        { duration: ms },
      );
      moves.splice(
        0,
        moves.length,
        ...moves.filter((x) => x.effect.target !== node),
        m,
      );
    };
    btn.addEventListener(
      "click",
      () => {
        posthog.capture("kutitus", {});
        const now = performance.now();
        quick = now - last < 600 ? quick + 1 : 0;
        last = now;
        say.replaceChildren(
          el(
            "span",
            quick >= 4
              ? "Kutitus on osa elämää. Lopeta silti."
              : said++
                ? next()
                : hello,
          ),
        );
        // the bubble centres over the hat, sliding only as far as it must to stay in the
        // window; its tail keeps pointing at the hat from wherever it ends up
        const hatX = 0.3 * box.offsetWidth;
        const wide = say.offsetWidth;
        const at = box.getBoundingClientRect().left;
        const room = document.documentElement.clientWidth;
        const left = Math.max(
          8 - at,
          Math.min(hatX - wide / 2, room - 8 - at - wide),
        );
        say.style.left = Math.round(left) + "px";
        say.style.right = "auto";
        say.style.setProperty(
          "--tail",
          Math.round(Math.max(18, Math.min(wide - 18, hatX - left))) + "px",
        );
        box.classList.add("talking", "happy");
        clearTimeout(hush);
        clearTimeout(glad);
        // a long thought stays up long enough to be read
        hush = later(
          signal,
          () => box.classList.remove("talking"),
          2500 + 55 * say.textContent.length,
        );
        glad = later(signal, () => box.classList.remove("happy"), 900);
        if (reduced.matches) return;
        const up = "cubic-bezier(0.2, 0.7, 0.3, 1)";
        const down = "cubic-bezier(0.6, 0, 0.9, 0.5)";
        move(
          fig,
          [
            {
              offset: 0.14,
              transform: "translateY(0) scale(1.07, 0.9)",
              easing: up,
            },
            {
              offset: 0.42,
              transform: "translateY(-11%) scale(0.95, 1.06)",
              easing: down,
            },
            {
              offset: 0.66,
              transform: "translateY(0) scale(1.06, 0.92)",
              easing: "ease-out",
            },
            {
              offset: 0.82,
              transform: "translateY(0) scale(0.98, 1.02)",
              easing: "ease-in-out",
            },
            { transform: "none" },
          ],
          680,
        );
        // the hat goes higher and lands a beat later
        move(
          hat,
          [
            {
              offset: 0.14,
              transform: "translateY(2%) rotate(0deg)",
              easing: up,
            },
            {
              offset: 0.46,
              transform: "translateY(-16%) rotate(-16deg)",
              easing: down,
            },
            {
              offset: 0.72,
              transform: "translateY(0) rotate(5deg)",
              easing: "ease-out",
            },
            {
              offset: 0.87,
              transform: "translateY(0) rotate(-2deg)",
              easing: "ease-in-out",
            },
            { transform: "none" },
          ],
          820,
        );
        move(
          shadow,
          [
            { offset: 0.14, transform: "scale(1.08, 1)", easing: up },
            { offset: 0.42, transform: "scale(0.6, 0.7)", easing: down },
            { offset: 0.66, transform: "scale(1.1, 1)", easing: "ease-out" },
            { transform: "none" },
          ],
          680,
        );
      },
      { signal },
    );
  };

  /* ---------- each page ---------- */

  let stop = null;
  const start = () => {
    stop = new AbortController();
    const { signal } = stop;
    const app = $("#app");
    const top = $(".top", app);
    const scrolled = () => top.classList.toggle("scrolled", scrollY > 4);
    addEventListener("scroll", scrolled, { passive: true, signal });
    scrolled();
    $(".theme", app)?.addEventListener(
      "click",
      (event) => toggleTheme(event.currentTarget),
      { signal },
    );
    const search = $("#search", app);
    if (search) combobox(search, signal);
    for (const select of $$("[data-autosubmit]", app)) {
      select.addEventListener("change", () => select.form.requestSubmit(), {
        signal,
      });
    }
    const page = app.dataset.page;
    if (page === "word") {
      tabs(app, signal);
      toc(app, signal);
    }
    const tool = $("[data-tool]", app)?.dataset.tool;
    if (tool === "funny") funny(app, signal);
    if (tool === "manual") manual(app, signal);
    if (page === "home") otter(app, signal);
    if (
      page === "home" &&
      matchMedia("(hover: hover)").matches &&
      !location.hash
    )
      search?.focus({ preventScroll: true });
  };

  history.scrollRestoration = "manual";
  at = history.state?.at ?? 0;
  if (history.state?.y) scrollTo({ top: history.state.y, behavior: "instant" });
  saveScroll();
  syncThemeColor();
  start();
}
