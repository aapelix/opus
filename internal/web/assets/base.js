const $ = (s, root = document) => root.querySelector(s);
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const toggle = $("#theme");
const showTheme = () => {
  const next = root.dataset.theme === "dark" ? "Vaalea tila" : "Tumma tila";
  toggle.title = next;
  $(".label", toggle).textContent = next;
};
toggle.onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  showTheme();
  try {
    localStorage.setItem("theme", root.dataset.theme);
  } catch {}
};
showTheme();

const form = $(".search");
const field = $("#search");
const list = $("#suggest");
const panel = $(".panel", form);
const marker = $(".marker", form);
let active = -1;
let timer;
let request;

function open(on) {
  panel.classList.toggle("open", on);
  field.setAttribute("aria-expanded", on);
}

function select(i) {
  list.children[active]?.setAttribute("aria-selected", false);
  active = i;
  const row = list.children[i];
  if (!row) {
    marker.classList.remove("on");
    field.removeAttribute("aria-activedescendant");
    return;
  }
  row.setAttribute("aria-selected", true);
  field.setAttribute("aria-activedescendant", row.id);
  const first = !marker.classList.contains("on");
  marker.classList.toggle("snap", first);
  marker.style.translate = `0 ${row.offsetTop}px`;
  marker.style.height = `${row.offsetHeight}px`;
  marker.classList.add("on");
  if (first) {
    void marker.offsetHeight;
    marker.classList.remove("snap");
  }
}

field.oninput = (e) => {
  clearTimeout(timer);
  request?.abort();
  select(-1);
  const q = field.value.trim();
  if (!q) {
    if (e) recent();
    else {
      list.replaceChildren();
      open(false);
    }
    return;
  }
  timer = setTimeout(async () => {
    request = new AbortController();
    try {
      const res = await fetch(
        `/api/suggest?q=${encodeURIComponent(q.toLowerCase())}`,
        { signal: request.signal },
      );
      if (!res.ok) return;
      list.innerHTML = await res.text();
      select(-1);
      open(list.childElementCount > 0);
    } catch (error) {
      if (error.name !== "AbortError")
        console.error("Could not load suggestions.", error);
    }
  }, 60);
};
field.onfocus = () => {
  if (!field.value.trim()) recent();
  else open(list.childElementCount > 0);
};
field.onblur = () => setTimeout(open, 150, false);
list.onpointerdown = (e) => e.preventDefault();
list.onpointerleave = () => select(-1);
list.onpointermove = (e) => {
  const i = [...list.children].indexOf(e.target.closest("a"));
  if (i >= 0 && i !== active) select(i);
};
field.onkeydown = (e) => {
  const n = list.childElementCount;
  const shown = panel.classList.contains("open");
  if (e.key === "Escape") {
    e.preventDefault();
    if (shown) open(false);
    else {
      field.value = "";
      field.oninput();
    }
  } else if (shown && e.key === "ArrowDown") {
    e.preventDefault();
    select((active + 1) % n);
  } else if (shown && e.key === "ArrowUp") {
    e.preventDefault();
    select((active <= 0 ? n : active) - 1);
  } else if (shown && e.key === "Enter" && active >= 0) {
    e.preventDefault();
    list.children[active].click();
  }
};
form.onsubmit = (e) => {
  if (field.value.trim()) return;
  e.preventDefault();
  field.focus();
  if (calm.matches) return;
  const shake = [0, -7, 6, -3, 1, 0].map((x) => ({
    transform: `translateX(${x}px)`,
  }));
  field.animate(shake, { duration: 360, easing: "ease-out" });
};
// The menu is a popover on narrow screens. It closes when the screen grows
// wide enough to show the links, or the page comes back from the history.
const menu = $("#menu");
const shut = () => menu.matches(":popover-open") && menu.hidePopover();
matchMedia("(min-width: 68rem)").addEventListener("change", shut);
addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  open(false);
  shut();
});
addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  field.focus();
  field.select();
});

for (const group of document.querySelectorAll(".tabs")) {
  const tabs = [...group.querySelectorAll("[role=tab]")];
  const panels = [...group.querySelectorAll("[role=tabpanel]")];
  const pick = (n) => {
    tabs.forEach((t, i) => {
      t.setAttribute("aria-selected", i === n);
      t.tabIndex = i === n ? 0 : -1;
      panels[i].hidden = i !== n;
    });
  };
  tabs.forEach((t, i) => {
    t.onclick = () => pick(i);
    t.onkeydown = (e) => {
      const to = {
        ArrowRight: i + 1,
        ArrowLeft: i - 1,
        Home: 0,
        End: tabs.length - 1,
      }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const n = (to + tabs.length) % tabs.length;
      pick(n);
      tabs[n].focus();
    };
  });
}

$("[data-submit]")?.addEventListener("change", (e) =>
  e.target.form.requestSubmit(),
);

function track() {
  if (location.hostname === "localhost") return;
  const s = document.createElement("script");
  s.src = "https://j.aapelix.dev/static/array.js";
  s.async = true;
  s.onload = () =>
    posthog.init("phc_Cgm8mfeQJYpXGgQk8VqJQZnFBaHXoCUr9EsyXwmqBKDz", {
      cookieless_mode: "always",
      api_host: "https://j.aapelix.dev",
      defaults: "2026-08-30",
    });
  document.head.append(s);
}
const later = () => (window.requestIdleCallback ?? setTimeout)(track);
const loaded = () =>
  document.readyState === "complete"
    ? later()
    : addEventListener("load", later, { once: true });
if (document.prerendering)
  document.addEventListener("prerenderingchange", loaded, { once: true });
else loaded();
