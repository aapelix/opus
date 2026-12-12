// The pixel landscape at the foot of the pages and behind the front page: a lake on a
// summer day. Everything is drawn small, scaled up with crisp pixels, and every gradient
// is ordered-dithered.
(() => {
    "use strict";
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const WORD = "aaropus";

    /* ---------- colour, dither, noise ---------- */

    const pack = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    const hex = (h) => pack(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
    const mix = (a, b, t) => {
        const ar = a & 255;
        const ag = (a >>> 8) & 255;
        const ab = (a >>> 16) & 255;
        return pack(
            (ar + ((b & 255) - ar) * t) | 0,
            (ag + (((b >>> 8) & 255) - ag) * t) | 0,
            (ab + (((b >>> 16) & 255) - ab) * t) | 0,
        );
    };
    const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
    const B8 = [
        0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3,
        35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
    ].map((v) => (v + 0.5) / 64);
    const bay = (x, y) => B4[((y & 3) << 2) | (x & 3)];
    const bay8 = (x, y) => B8[((y & 7) << 3) | (x & 7)];
    // a position along a ramp of colours, dithered between the two nearest
    const ramp = (cols, t, x, y) => {
        const f = Math.min(0.9999, Math.max(0, t)) * (cols.length - 1);
        const i = f | 0;
        return f - i > bay(x, y) ? cols[i + 1] : cols[i];
    };
    const cssColour = (el, prop, fallback) => {
        const m = el && getComputedStyle(el)[prop].match(/[\d.]+/g);
        return m && m.length >= 3 && (m[3] === undefined || +m[3] > 0.5) ? pack(+m[0] | 0, +m[1] | 0, +m[2] | 0) : fallback;
    };
    const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const smooth = (a, b, v) => {
        const t = clamp01((v - a) / (b - a));
        return t * t * (3 - 2 * t);
    };

    const hash = (x, y, s) => {
        let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0;
        h = Math.imul(h ^ (h >>> 13), 1103515245);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    // value noise; px repeats it every px cells across, so clouds can wrap around
    const noise = (x, y, s, px = 0) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * (3 - 2 * xf);
        const v = yf * yf * (3 - 2 * yf);
        let x0 = xi;
        let x1 = xi + 1;
        if (px) {
            x0 = ((x0 % px) + px) % px;
            x1 = ((x1 % px) + px) % px;
        }
        const a = hash(x0, yi, s);
        const b = hash(x1, yi, s);
        const c = hash(x0, yi + 1, s);
        const d = hash(x1, yi + 1, s);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
    const fbm = (x, y, s, oct = 4, px = 0) => {
        let sum = 0;
        let amp = 0.5;
        let norm = 0;
        let f = 1;
        for (let o = 0; o < oct; o++) {
            sum += amp * noise(x * f, y * f, s + o * 31, px * f);
            norm += amp;
            amp *= 0.5;
            f *= 2;
        }
        return sum / norm;
    };
    const seeded = (seed) => () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    /* ---------- palettes ---------- */

    const compile = (v) =>
        typeof v === "string" && v[0] === "#"
            ? hex(v)
            : Array.isArray(v)
              ? v.map(compile)
              : v && typeof v === "object"
                ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, compile(x)]))
                : v;

    const DAY = compile({
        sky: ["#86a8ea", "#7d9fe6", "#86a7e9", "#93b1ec", "#a3bdef", "#b6caf1", "#cbd7f1", "#e4e0e6", "#f6dcc6", "#fcd7b4"],
        sun: "#fffcf2",
        sunGlow: ["#fff3d6", "#ffe9c6"],
        cloud: ["#fffdf8", "#f5f0f1", "#dedaeb", "#c2bfdf"],
        mark: "#ffffff",
        markShadow: "#2c3f8a",
        mtn: ["#706fb0", "#8180bf", "#9796cd", "#cfa3ab", "#ecbea9", "#ffe2cc"],
        snow: ["#d6d5ef", "#ffffff"],
        haze: "#e2d9e8",
        hill: ["#6a8bb6", "#7a99c1", "#91accc"],
        hillHaze: "#c3cfe4",
        forest: { dark: "#2b5751", mid: "#3a6b5b", lit: "#6b9969" },
        forestHaze: "#93b0ad",
        water: "#6b96da",
        glint: "#ffffff",
        ground: ["#e1ea92", "#c6dd70", "#a6cc5a", "#86b64c", "#6a9e41", "#508637", "#3f712f"],
        shoreEdge: "#f1f5b8",
        blade: ["#ecf4ab", "#3c752f"],
        flowers: ["#ffffff", "#ffe25a", "#c792ea", "#ff9fb6", "#8fbaff", "#ff8a5c"],
        stem: "#3f7a31",
        rock: ["#5c5f7d", "#8789a4", "#b3b5c8", "#e2e2eb"],
        reed: ["#7b9140", "#a7b35b"],
        cattail: "#6e4a2c",
        lily: ["#3f8a43", "#5fa851"],
        lilyFlower: ["#ffffff", "#ffc2d6"],
        cottage: {
            wall: "#b8402f", wallDark: "#902f25", wallLight: "#cf5541", trim: "#f6f1e6", trimShade: "#d6cfc1",
            roof: "#4a4855", roofLight: "#66646f", roofDark: "#2e2d37", glass: "#3a5380", glassLight: "#9cbbe6",
            door: "#6b3a28", stone: "#8d8f9e", chimney: "#7b7987", chimneyDark: "#585664",
        },
        dock: ["#b88f5e", "#87653f", "#5d452c"],
        birch: { bark: "#f5f2ea", barkShade: "#cdc8bb", mark: "#2c2a2a", leaves: ["#4f8a36", "#6fa743", "#93c652", "#c6e27a", "#e3f19c"] },
        spruce: { dark: "#1b4636", mid: "#2a6042", lit: "#4b874e", trunk: "#5b4330" },
        smoke: "#ffffff",
        bugs: ["#ffffff", "#ffe066", "#ffad66", "#c2a8ff", "#9ad6ff"],
        bugBody: "#3a2f3a",
        bird: "#4b5070",
        // what the shade of a tree or the cottage turns the grass to
        shade: "#1f4a3c",
    });

    /* ---------- the scene ---------- */

    class Scene {
        constructor() {
            this.canvas = document.createElement("canvas");
            this.canvas.className = "scene-canvas";
            this.canvas.setAttribute("aria-hidden", "true");
            this.ctx = this.canvas.getContext("2d");
            this.t = 30 + Math.random() * 60;
            this.raf = 0;
            this.last = 0;
            this.onScreen = true;
            this.pointer = null;
            this.key = "";
            this.particles = [];
            this.birds = [];
            this.nextBirds = 6;

            this.ro = new ResizeObserver(() => this.queue());
            this.io = new IntersectionObserver((entries) => {
                this.onScreen = entries.some((e) => e.isIntersecting);
                this.run();
            });
            reduced.addEventListener("change", () => this.run());
            document.addEventListener("visibilitychange", () => this.run());
            document.fonts?.load(`800 64px Katagami`).then(() => this.layout(true)).catch(() => {});

            addEventListener("pointermove", (e) => this.track(e), { passive: true });
            addEventListener("pointerdown", (e) => this.poke(e), { passive: true });
            document.documentElement.addEventListener("pointerleave", () => (this.pointer = null));
        }

        mount(slot) {
            this.slot = slot;
            this.mode = slot.dataset.scene || "foot";
            if (this.canvas.parentNode !== slot) slot.prepend(this.canvas);
            this.markEl = slot.closest("#app")?.querySelector("[data-scene-mark]") || null;
            this.ro.disconnect();
            this.ro.observe(slot);
            if (this.markEl) this.ro.observe(this.markEl);
            this.io.disconnect();
            this.io.observe(this.canvas);
            this.layout(false);
        }

        queue() {
            cancelAnimationFrame(this.queued);
            this.queued = requestAnimationFrame(() => this.layout(false));
        }

        // size the canvas to its place and rebuild the land when anything it depends on changed
        layout(force) {
            const slot = this.slot;
            if (!slot || !slot.isConnected) return;
            const sw = slot.clientWidth;
            const sh = slot.clientHeight;
            if (!sw || !sh) return;
            const s = sw >= 1000 ? 3 : 2;
            const W = Math.ceil(sw / s);
            const H = Math.ceil(sh / s);
            const sr = slot.getBoundingClientRect();
            const top = sr.bottom - H * s;
            let mark;
            if (this.markEl) {
                const r = this.markEl.getBoundingClientRect();
                mark = { x: (r.left - sr.left) / s, y: (r.top - top) / s, w: r.width / s, h: r.height / s };
            } else {
                mark = { x: W * 0.07, y: H * 0.15, w: W * 0.86, h: H * 0.32 };
            }
            const key = [W, H, s, this.mode, ...Object.values(mark).map(Math.round)].join();
            if (!force && key === this.key) return;
            this.key = key;
            this.s = s;
            this.W = W;
            this.H = H;
            this.pal = DAY;
            this.mark = mark;
            if (this.canvas.width !== W || this.canvas.height !== H) {
                this.canvas.width = W;
                this.canvas.height = H;
            }
            this.canvas.style.width = W * s + "px";
            this.canvas.style.height = H * s + "px";
            this.build();
            this.render();
            this.run();
        }

        run() {
            const go = this.onScreen && !reduced.matches && document.visibilityState === "visible" && this.slot?.isConnected;
            if (go && !this.raf) {
                this.last = performance.now();
                const tick = (now) => {
                    this.raf = requestAnimationFrame(tick);
                    if (now - this.last < 32) return;
                    const dt = Math.min(0.1, (now - this.last) / 1000);
                    this.last = now;
                    this.t += dt;
                    this.update(dt);
                    this.render();
                };
                this.raf = requestAnimationFrame(tick);
            } else if (!go && this.raf) {
                cancelAnimationFrame(this.raf);
                this.raf = 0;
            }
        }

        /* ----- building the still land ----- */

        put(x, y, c, layer) {
            x |= 0;
            y |= 0;
            if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
            const i = y * this.W + x;
            this.base[i] = c;
            this.L[i] = layer;
            if (this.caster) {
                this.O[i] = 1;
                this.caster.push(x, y);
            }
        }

        // draw something that stands on the grass at (bx, by), and lay its shadow there.
        // The sun is behind the lake on the right, so every pixel of the thing is cast
        // forward and to the left, onto the meadow
        cast(bx, by, draw) {
            this.caster = [];
            draw();
            const pts = this.caster;
            this.caster = null;
            const { W, H, S } = this;
            const mark = (x, y, v) => {
                x = Math.round(x);
                y = Math.round(y);
                if (x < 0 || y < 0 || x >= W || y >= H) return;
                const i = y * W + x;
                if (v > S[i]) S[i] = v;
            };
            let top = by;
            let l = bx;
            let r = bx;
            for (let k = 0; k < pts.length; k += 2) {
                top = Math.min(top, pts[k + 1]);
                if (pts[k + 1] >= by - 3) {
                    l = Math.min(l, pts[k]);
                    r = Math.max(r, pts[k]);
                }
            }
            const reach = Math.max(4, by - top) * 1.3;
            for (let k = 0; k < pts.length; k += 2) {
                const up = Math.max(0, by - pts[k + 1]);
                // sharp near the foot, paler where it reaches far
                const v = 1 - up / reach;
                const sx = pts[k] - up * 0.62;
                const sy = by + up * 0.24;
                mark(sx, sy, v);
                mark(sx, sy + 1, v);
            }
            // and where it meets the ground the grass is darkest all round
            const cx = (l + r) / 2;
            const rx = (r - l) / 2 + 2;
            const ry = Math.max(1.5, rx * 0.28);
            for (let y = Math.floor(by - ry); y <= by + ry; y++) {
                for (let x = Math.floor(cx - rx - 1); x <= cx + rx; x++) {
                    const d = Math.hypot((x - cx + 1) / rx, (y - by) / ry);
                    if (d < 1) mark(x, y, 1.1 - d * 0.4);
                }
            }
        }

        // the shade goes on the grass and what grows in it, never on the things that cast it
        shadows() {
            const { W, H, S, O, L, base, shore, pal } = this;
            for (let y = 0; y < H; y++) {
                for (let x = 0; x < W; x++) {
                    const i = y * W + x;
                    const v = S[i];
                    if (!v || O[i] || y < shore[x] - 3 || (L[i] !== 6 && L[i] !== 7)) continue;
                    // the edges are dithered, so the shadow has no hard outline
                    const inner = S[i - 1] && S[i + 1] && S[i - W] && S[i + W];
                    if (inner ? v * 1.3 > bay(x, y) * 0.6 : v > bay(x, y) + 0.2) base[i] = mix(base[i], pal.shade, 0.42);
                    else if (v > 0.12 && bay(x, y) < 0.5) base[i] = mix(base[i], pal.shade, 0.22);
                }
            }
        }

        build() {
            const { W, H, pal, mark } = this;
            const N = W * H;
            this.base = new Uint32Array(N);
            this.L = new Uint8Array(N);
            this.O = new Uint8Array(N);
            this.S = new Float32Array(N);
            this.image = new ImageData(W, H);
            this.buf = new Uint32Array(this.image.data.buffer);
            const rnd = seeded(20241);
            const base = this.base;
            const L = this.L;

            // the word, cut out of the sky
            const mask = this.wordmark(mark);
            const wmTop = this.wmTop;
            const wmBot = this.wmBot;
            const wmH = Math.max(8, wmBot - wmTop);

            const small = wmH < 30;
            const yw = (this.yw = Math.min(H - 8, Math.round(wmTop + wmH * (small ? 0.98 : 0.84))));
            const lakeFrac = this.mode === "home" ? 0.42 : 0.36;
            const shoreBase = yw + Math.max(6, Math.round((H - yw) * lakeFrac));
            const cx = Math.round(W * 0.7);
            this.cottageX = cx;
            const shore = (this.shore = new Int16Array(W));
            for (let x = 0; x < W; x++) {
                const hill = Math.exp(-(((x - cx - 12) / Math.max(24, W * 0.13)) ** 2)) * Math.min(10, (H - yw) * 0.12);
                const wob = (fbm(x * 0.03, 0.5, 3, 3) - 0.5) * 7;
                shore[x] = Math.max(yw + 3, Math.round(shoreBase + wob - hill));
            }

            // the fade from the page into the sky
            const fadeEnd = Math.round(wmTop + (yw - wmTop) * 0.12);
            const fadeStart = this.mode === "foot" ? 0 : Math.max(0, Math.min(fadeEnd - 14, fadeEnd - (yw - wmTop) * 0.9));
            this.fadeEnd = fadeEnd;
            this.keep = new Uint8Array(W * Math.max(0, fadeEnd));
            // the dots that are left near the top also take on the page's colour, so there is no edge
            this.fadeMix = new Float32Array(Math.max(0, fadeEnd));
            for (let y = 0; y < fadeEnd; y++) {
                const a = smooth(fadeStart, fadeEnd, y);
                this.fadeMix[y] = (1 - a) ** 1.4 * 0.9;
                for (let x = 0; x < W; x++) this.keep[y * W + x] = a > bay8(x, y) ? 1 : 0;
            }
            this.page = cssColour(document.body, "backgroundColor", hex("#f7f5ef"));

            // sky
            this.skyRow = new Uint32Array(H);
            const sun = { x: Math.round(W * 0.82), y: Math.round(wmTop + (yw - wmTop) * 0.42), r: 8 };
            this.sun = sun;
            for (let y = 0; y < yw; y++) {
                const t = y / yw;
                this.skyRow[y] = pal.sky[Math.min(pal.sky.length - 1, Math.round(t * (pal.sky.length - 1)))];
                for (let x = 0; x < W; x++) {
                    let c = ramp(pal.sky, t, x, y);
                    const d = Math.hypot(x - sun.x, (y - sun.y) * 1.15);
                    const g = 1 - d / (sun.r * 6);
                    if (g > 0) c = g * g * 2.4 > bay(x, y) + 0.7 ? pal.sunGlow[0] : g * 1.7 > bay(x, y) ? pal.sunGlow[1] : c;
                    if (d < sun.r) c = pal.sun;
                    base[y * W + x] = c;
                }
            }
            for (let y = yw; y < H; y++) this.skyRow[y] = pal.sky[pal.sky.length - 1];
            for (let i = 0; i < W * yw; i++) if (mask[i]) L[i] = 1;

            // far fells, peaked, lit from the sun's side
            const rise = yw - wmTop;
            const peaks = [];
            for (let x = -30 - rnd() * 20; x < W + 40; x += 38 + rnd() * 50) {
                peaks.push({
                    x,
                    h: rise * (small ? 0.3 + rnd() * 0.4 : 0.42 + rnd() * 0.5),
                    sl: 0.55 + rnd() * 0.5,
                    sr: 0.55 + rnd() * 0.5,
                    lean: (rnd() - 0.5) * 0.9,
                    snow: rnd(),
                });
            }
            for (let x = 0; x < W; x++) {
                let best = -1e9;
                let p = peaks[0];
                for (const k of peaks) {
                    const h = k.h - Math.abs(x - k.x) * (x < k.x ? k.sl : k.sr);
                    if (h > best) {
                        best = h;
                        p = k;
                    }
                }
                best += (fbm(x * 0.12, 3.3, 7, 3) - 0.5) * 5 + (noise(x * 0.7, 1.1, 9) - 0.5) * 1.6;
                const ridge = Math.round(yw - best);
                const top = yw - p.h;
                for (let y = Math.max(0, ridge); y < yw; y++) {
                    const depth = (y - ridge) / Math.max(1, yw - ridge);
                    const crease = p.x + (y - top) * p.lean + (noise(y * 0.3, p.x, 13) - 0.5) * 3;
                    const lit = x > crease;
                    const streak = noise((x - (lit ? 1 : -1) * y * 0.8) * 0.16, y * 0.04, 17);
                    let v = (lit ? 0.78 : 0.3) + (streak - 0.5) * 0.5 - depth * 0.25;
                    let c;
                    const snowLine = p.snow > 0.35 && p.h > rise * 0.5 ? (0.16 + p.snow * 0.22) * p.h : -1;
                    if (y - top < snowLine + (noise(x * 0.4, y * 0.2, 19) - 0.5) * 4 || (snowLine > 0 && streak > 0.74 && y - top < snowLine * 2)) {
                        c = lit ? pal.snow[1] : pal.snow[0];
                    } else {
                        c = ramp(pal.mtn, v, x, y);
                    }
                    const hz = depth ** 1.5 * 0.9;
                    if (hz > bay(x, y)) c = mix(c, pal.haze, 0.55);
                    base[y * W + x] = c;
                    L[y * W + x] = 2;
                }
            }

            // nearer hills, rounded and wooded, with tree tips along the top
            const hillH = rise * 0.3;
            const tips = new Float32Array(W);
            for (let x = 0; x < W; ) {
                const w = 3 + ((rnd() * 3) | 0);
                const h = 1.5 + rnd() * 3;
                for (let k = 0; k < w && x + k < W; k++) tips[x + k] = Math.max(tips[x + k], h * (1 - Math.abs(k - (w - 1) / 2) / (w / 2)));
                x += w - 1;
            }
            for (let x = 0; x < W; x++) {
                const h =
                    hillH * (0.45 + 0.35 * Math.sin(x * 0.021 + 1.3) + 0.25 * Math.sin(x * 0.053 + 0.4)) +
                    (fbm(x * 0.05, 5.5, 23, 2) - 0.5) * 6;
                const ridge = Math.round(yw - Math.max(2, h) - tips[x]);
                for (let y = Math.max(0, ridge); y < yw; y++) {
                    const depth = (y - ridge) / Math.max(1, yw - ridge);
                    let c = ramp(pal.hill, 1 - depth * 0.9 + (noise(x * 0.5, y * 0.5, 29) - 0.5) * 0.6, x, y);
                    if (depth * 0.8 > bay(x, y) + 0.25) c = mix(c, pal.hillHaze, 0.4);
                    base[y * W + x] = c;
                    L[y * W + x] = 3;
                }
            }

            // the far shore: a dark band of spruce
            for (let x = -2; x < W + 2; ) {
                const h = 4 + rnd() ** 1.6 * Math.min(16, rise * (small ? 0.25 : 0.4));
                this.spruce(x, yw, h, pal.forest, 4, rnd, pal.forestHaze, 0.25);
                x += 1 + rnd() * 3.2;
            }

            // lake and land
            for (let x = 0; x < W; x++) {
                const sy = shore[x];
                for (let y = yw; y < H; y++) {
                    const i = y * W + x;
                    if (y < sy) {
                        base[i] = pal.water;
                        L[i] = 5;
                    } else {
                        const t = (y - sy) / Math.max(1, H - sy);
                        const clump = fbm(x * 0.07, y * 0.16, 43, 3) - 0.5;
                        let c = y === sy ? pal.shoreEdge : ramp(pal.ground, t * 0.95 + clump * 0.35 + 0.02, x, y);
                        const g = hash(x, y, 47);
                        if (y > sy + 1 && g > 0.9) c = ramp(pal.ground, t * 0.95 + clump * 0.35 + (g > 0.95 ? -0.22 : 0.2), x, y);
                        base[i] = c;
                        L[i] = 6;
                    }
                }
            }
            // grass along the water's edge
            for (let x = 0; x < W; x++) {
                if (rnd() < 0.35) {
                    const h = 1 + ((rnd() * 2.4) | 0);
                    for (let k = 1; k <= h; k++) this.put(x, shore[x] - k, k === h ? pal.blade[0] : pal.blade[1], 7);
                }
            }

            this.details(rnd);
            this.shadows();
        }

        // the word "aaropus", drawn small, as a mask of the sky
        wordmark(m) {
            const { W, H } = this;
            const off = document.createElement("canvas");
            off.width = W;
            off.height = H;
            const c = off.getContext("2d", { willReadFrequently: true });
            const fam = '"Katagami", ui-sans-serif, system-ui, sans-serif';
            c.font = `800 100px ${fam}`;
            if ("letterSpacing" in c) c.letterSpacing = "-3px";
            let t = c.measureText(WORD);
            const tw = t.actualBoundingBoxLeft + t.actualBoundingBoxRight;
            const th = t.actualBoundingBoxAscent + t.actualBoundingBoxDescent;
            const size = Math.max(10, 100 * Math.min(m.w / tw, m.h / th));
            c.font = `800 ${size.toFixed(1)}px ${fam}`;
            if ("letterSpacing" in c) c.letterSpacing = `${(-size * 0.03).toFixed(1)}px`;
            t = c.measureText(WORD);
            const w = t.actualBoundingBoxLeft + t.actualBoundingBoxRight;
            const h = t.actualBoundingBoxAscent + t.actualBoundingBoxDescent;
            const x = Math.round(m.x + (m.w - w) / 2 + t.actualBoundingBoxLeft);
            const y = Math.round(m.y + (m.h - h) / 2 + t.actualBoundingBoxAscent);
            c.fillStyle = "#000";
            c.fillText(WORD, x, y);
            this.wmTop = Math.round(y - t.actualBoundingBoxAscent);
            // the baseline, not the tail of the p: the hills stand in front of the letters' feet
            this.wmBot = y;
            const data = c.getImageData(0, 0, W, H).data;
            const mask = new Uint8Array(W * H);
            for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 120 ? 1 : 0;
            this.M = mask;
            return mask;
        }

        spruce(x, by, h, cols, layer, rnd, haze = 0, hazeAmount = 0) {
            h = Math.round(h);
            // narrow, as they grow here: stacked tiers that flare out and droop at the tips
            const w = Math.max(1.2, h * 0.26);
            const tierH = Math.max(2.6, h / Math.min(11, Math.max(2.2, h / 6)));
            const big = h > 24;
            for (let r = 0; r < h; r++) {
                const y = Math.round(by - h + r);
                const t = r / Math.max(1, h - 1);
                const tp = ((r + tierH * 0.6) % tierH) / tierH;
                let hw = (0.3 + t * w) * (0.42 + 0.58 * tp) + (r === 0 ? -0.3 : 0);
                if (big) hw += (hash(x, r, 3) - 0.5) * 1.4;
                const xl = Math.round(x - hw);
                const xr = Math.round(x + hw);
                for (let xx = xl; xx <= xr; xx++) {
                    const rel = (xx - x) / (hw + 0.5);
                    let c = rel > 0.3 ? cols.lit : rel < -0.25 ? cols.dark : cols.mid;
                    // branch tips catch the light, the inside of the tree stays dark
                    if (big && tp > 0.7 && rel > 0.55) c = cols.lit;
                    if (big && tp < 0.35 && Math.abs(rel) < 0.4) c = cols.dark;
                    if (hazeAmount && hazeAmount > bay(xx, y)) c = mix(c, haze, 0.35);
                    this.put(xx, y, c, layer);
                }
            }
            if (cols.trunk) for (let k = 0; k < (big ? 3 : 1); k++) this.put(x, by - k, cols.trunk, layer);
        }

        birch(x, by, h, rnd) {
            const b = this.pal.birch;
            const top = by - h;
            const lean = (rnd() - 0.5) * 0.12;
            const xs = [];
            for (let r = 0; r <= h; r++) {
                const y = by - r;
                const xx = Math.round(x + lean * r);
                xs[r] = xx;
                const thick = r < h * 0.15 ? 3 : r < h * 0.7 ? 2 : 1;
                for (let k = 0; k < thick; k++) this.put(xx + k, y, k === thick - 1 && thick > 1 ? b.barkShade : b.bark, 7);
                if (hash(x, r, 53) > 0.8 || r < 3) {
                    this.put(xx, y, b.mark, 7);
                    if (thick > 1 && hash(x, r, 59) > 0.4) this.put(xx + 1, y, b.mark, 7);
                }
            }
            // branches
            const branches = [];
            for (let k = 0; k < 7; k++) {
                const r = Math.round(h * (0.45 + rnd() * 0.5));
                const dir = rnd() < 0.5 ? -1 : 1;
                const len = 3 + rnd() * h * 0.22;
                branches.push({ x: xs[r] ?? x, y: by - r, dir, len });
                for (let s = 1; s < len; s++) this.put(xs[r] + dir * s, by - r - Math.round(s * 0.55), b.barkShade, 7);
            }
            // a weeping crown: leafy clumps and long hanging strands
            const leaves = b.leaves;
            const blobs = [];
            for (let k = 0; k < 15; k++) {
                const up = rnd();
                blobs.push({ x: x + (rnd() - 0.5) * h * (0.25 + up * 0.4), y: top + up * h * 0.55, r: 3 + rnd() * h * 0.11 });
            }
            for (const br of branches) blobs.push({ x: br.x + br.dir * br.len, y: br.y - br.len * 0.55, r: 2 + rnd() * 3 });
            for (const bl of blobs) {
                const R = Math.ceil(bl.r);
                for (let dy = -R; dy <= R + 4; dy++) {
                    for (let dx = -R; dx <= R; dx++) {
                        const px = Math.round(bl.x + dx);
                        const py = Math.round(bl.y + dy);
                        const d = Math.hypot(dx, Math.max(0, dy) * 0.55 + Math.min(0, dy)) / bl.r;
                        const n = fbm(px * 0.45, py * 0.45, 61, 2);
                        if (d < 1 && n + (1 - d) * 0.5 > 0.62) {
                            const lit = (dx - dy) / bl.r + (n - 0.5) * 1.5;
                            this.put(px, py, ramp(leaves, 0.45 + lit * 0.32, px, py), 7);
                        }
                    }
                }
                // strands
                for (let dx = -R + 1; dx < R; dx += 2) {
                    if (hash(dx, bl.y | 0, 67) < 0.4) continue;
                    const px = Math.round(bl.x + dx);
                    const len = 3 + hash(px, 1, 71) * bl.r * 1.6;
                    for (let s = 0; s < len; s++) {
                        if (hash(px, s, 73) > 0.75) continue;
                        const py = Math.round(bl.y + bl.r * 0.6 + s);
                        this.put(px, py, s > len * 0.6 ? leaves[2] : leaves[1], 7);
                    }
                }
            }
        }

        rock(x, y, rx, ry) {
            const { pal } = this;
            for (let dy = -ry; dy <= 1; dy++) {
                for (let dx = -rx; dx <= rx; dx++) {
                    const d = Math.hypot(dx / rx, dy / ry);
                    if (d > 1) continue;
                    const v = 0.5 + ((dx / rx) * 0.35 + (-dy / ry) * 0.35) - d * 0.15;
                    this.put(x + dx, y + dy, ramp(pal.rock, v * 0.9, x + dx, y + dy), 7);
                }
            }
        }

        details(rnd) {
            const { W, H, pal, yw, shore } = this;
            const L = this.L;

            // reeds and lilies on the left, where the shore is low
            for (let n = 0; n < 3; n++) {
                const cx = Math.round(W * (0.03 + n * 0.09 + rnd() * 0.04));
                for (let k = 0; k < 9; k++) {
                    const x = cx + Math.round((rnd() - 0.5) * 12);
                    if (x < 0 || x >= W) continue;
                    const by = shore[x];
                    const h = 3 + rnd() * Math.min(10, (shore[x] - yw) * 0.7);
                    const bend = (rnd() - 0.5) * 0.25;
                    for (let s = 0; s < h; s++) this.put(x + Math.round(bend * s), by - s, s > h * 0.5 ? pal.reed[1] : pal.reed[0], 7);
                    if (rnd() < 0.45) {
                        const tx = x + Math.round(bend * h);
                        this.put(tx, by - h, pal.cattail, 7);
                        this.put(tx, by - h - 1, pal.cattail, 7);
                    }
                }
            }
            for (let n = 0; n < Math.round(W / 70); n++) {
                const x = Math.round(W * (0.12 + rnd() * 0.35));
                const y = Math.round(yw + 3 + rnd() * (shore[x] - yw - 5));
                if (y >= shore[x] - 1) continue;
                for (let dx = -2; dx <= 2; dx++) this.put(x + dx, y, Math.abs(dx) === 2 ? pal.lily[0] : pal.lily[1], 7);
                if (rnd() < 0.5) this.put(x, y - 1, pal.lilyFlower[(rnd() * 2) | 0], 7);
            }

            // stones by the water
            for (const [f, dy, rx, ry] of [[0.38, 3, 5, 3], [0.42, 4, 3, 2], [0.56, -1, 3, 2]]) {
                const x = Math.round(W * f);
                const y = shore[x] + dy;
                this.cast(x, y + 1, () => this.rock(x, y, rx, ry));
            }

            // flowers in the meadow; the nearer, the bigger
            const area = W * (H - yw);
            for (let n = Math.round(area / 60); n > 0; n--) {
                const x = (rnd() * W) | 0;
                const sy = shore[x];
                const y = Math.round(sy + 2 + rnd() ** 0.8 * (H - sy - 2));
                if (L[y * W + x] !== 6) continue;
                // in patches, each patch mostly of one kind
                const patch = fbm(x * 0.035, y * 0.08, 151, 3);
                if (patch < 0.5 && rnd() < 0.85) continue;
                const t = (y - sy) / Math.max(1, H - sy);
                const kind = (fbm(x * 0.02, y * 0.05, 157, 2) * 9) | 0;
                const c = pal.flowers[rnd() < 0.75 ? kind % pal.flowers.length : (rnd() * pal.flowers.length) | 0];
                if (t > 0.55 && rnd() < 0.55) {
                    this.put(x, y + 1, pal.stem, 7);
                    this.put(x, y + 2, pal.stem, 7);
                    this.put(x - 1, y, c, 7);
                    this.put(x + 1, y, c, 7);
                    this.put(x, y - 1, c, 7);
                    this.put(x, y, pal.flowers[1] === c ? pal.flowers[5] : pal.flowers[1], 7);
                    if (t > 0.8) this.put(x, y + 1, c, 7);
                } else {
                    this.put(x, y, c, 7);
                    if (t > 0.3) this.put(x, y + 1, pal.stem, 7);
                }
            }

            // the jetty
            const dx0 = this.cottageX - 6;
            const len = Math.round(Math.min(30, W * 0.08));
            const dy = shore[dx0] - 1;
            for (let k = 0; k < len; k++) {
                const x = dx0 - k;
                this.put(x, dy, k % 4 === 3 ? pal.dock[1] : pal.dock[0], 7);
                this.put(x, dy + 1, pal.dock[2], 7);
                if (k % 6 === 2) for (let s = 2; s < 5; s++) if (L[(dy + s) * W + x] === 5) this.put(x, dy + s, pal.dock[2], 7);
            }

            this.cast(this.cottageX, shore[this.cottageX] + 2, () => this.cottage(this.cottageX, shore[this.cottageX] + 2));

            // trees that frame the picture
            const tall = Math.min(H - this.wmTop, 150);
            const at = (f) => Math.round(W * f);
            const spruce = (x, by, h) => this.cast(x, by, () => this.spruce(x, by, h, pal.spruce, 7, rnd));
            const birch = (x, by, h) => this.cast(x, by, () => this.birch(x, by, h, rnd));
            spruce(at(0.015), H, tall * 0.95);
            spruce(at(0.11), H, tall * 0.62);
            spruce(at(0.905), shore[at(0.905)] + 3, Math.min(tall * 0.55, (shore[at(0.905)] - yw) * 2 + 20));
            spruce(at(0.97), H, tall);
            birch(at(0.065), H + 2, Math.round(tall * 0.85));
            birch(at(0.84), shore[at(0.84)] + 6, Math.round(Math.min(tall * 0.5, (H - yw) * 0.75)));

            // butterflies
            this.bugs = Array.from({ length: 5 }, (_, i) => ({
                x: W * (0.15 + rnd() * 0.7),
                y: shore[Math.round(W * 0.5)] + 4 + rnd() * (H - shore[Math.round(W * 0.5)] - 10),
                vx: 0,
                vy: 0,
                ax: W * (0.12 + rnd() * 0.76),
                ay: yw + (H - yw) * (0.45 + rnd() * 0.4),
                ph: rnd() * 10,
                c: pal.bugs[i % pal.bugs.length],
            }));
        }

        cottage(x0, by) {
            const c = this.pal.cottage;
            const w = 30;
            const x1 = x0 + w - 1;
            const wallTop = by - 12;
            // walls of vertical boards
            for (let y = wallTop; y < by; y++) {
                for (let x = x0; x <= x1; x++) {
                    let col = (x - x0) % 3 === 0 ? c.wallDark : c.wall;
                    if (y === wallTop) col = c.wallDark;
                    if ((x - x0) % 3 === 1 && y > wallTop + 1) col = c.wallLight;
                    if (x === x0 || x === x1) col = c.trim;
                    if (x === x0 + 1 || x === x1 - 1) col = c.trimShade;
                    this.put(x, y, col, 7);
                }
            }
            for (let x = x0 - 1; x <= x1 + 1; x++) this.put(x, by, c.stone, 7);
            // windows
            const win = (wx, wy) => {
                for (let y = 0; y < 6; y++) {
                    for (let x = 0; x < 7; x++) {
                        const frame = x === 0 || x === 6 || y === 0 || y === 5 || x === 3 || y === 2;
                        this.put(wx + x, wy + y, frame ? c.trim : x === 1 && y === 1 ? c.glassLight : c.glass, 7);
                    }
                }
            };
            win(x0 + 4, wallTop + 3);
            win(x0 + 13, wallTop + 3);
            // door
            for (let y = wallTop + 4; y < by; y++) {
                for (let x = x0 + 22; x < x0 + 26; x++) this.put(x, y, x === x0 + 22 || y === wallTop + 4 ? c.trim : c.door, 7);
            }
            this.put(x0 + 24, wallTop + 8, c.trim, 7);
            // roof, overhanging
            const roofH = 7;
            for (let r = 0; r < roofH; r++) {
                const y = wallTop - roofH + r;
                const l = x0 + 4 - r - 1;
                const rr = x1 - 4 + r + 1;
                for (let x = l; x <= rr; x++) {
                    let col = r % 2 ? c.roof : c.roofLight;
                    if (r === 0) col = c.roofLight;
                    if (r === roofH - 1) col = c.roofDark;
                    this.put(x, y, col, 7);
                }
            }
            // chimney
            const chx = x1 - 8;
            for (let y = wallTop - roofH - 3; y < wallTop - roofH + 2; y++) {
                this.put(chx, y, c.chimney, 7);
                this.put(chx + 1, y, c.chimney, 7);
                this.put(chx + 2, y, c.chimneyDark, 7);
            }
            this.chimneyAt = { x: chx + 1, y: wallTop - roofH - 4 };
        }

        /* ----- what moves ----- */

        track(e) {
            if (!this.slot) return;
            const r = this.canvas.getBoundingClientRect();
            const x = (e.clientX - r.left) / this.s;
            const y = (e.clientY - r.top) / this.s;
            this.pointer = x < 0 || y < 0 || x >= this.W || y >= this.H ? null : { x, y, at: this.t };
        }

        poke(e) {
            if (!this.slot || e.button) return;
            if (e.target.closest?.("a, button, input, textarea, select, label, summary, form, .daily, [role=button]")) return;
            const r = this.canvas.getBoundingClientRect();
            const x = (e.clientX - r.left) / this.s;
            const y = (e.clientY - r.top) / this.s;
            if (x < 0 || y < 0 || x >= this.W || y >= this.H) return;
            // everything small takes fright
            for (const b of this.bugs) {
                const dx = b.x - x;
                const dy = b.y - y;
                const d = Math.hypot(dx, dy) || 1;
                if (d < 40) {
                    b.vx += (dx / d) * 90;
                    b.vy += (dy / d) * 60;
                }
            }
            if (reduced.matches) this.render();
        }

        update(dt) {
            const { W, H, t } = this;
            // smoke from the sauna stove
            const ch = this.chimneyAt;
            if (ch && Math.random() < dt * 5) {
                this.particles.push({ x: ch.x + Math.random(), y: ch.y, vx: 1.5, vy: -4 - Math.random() * 2, age: 0, life: 4 + Math.random() * 2 });
            }
            for (const p of this.particles) {
                p.age += dt;
                p.vx += (Math.sin(t * 0.7 + p.life * 3) * 0.6 + 0.8) * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
            }
            this.particles = this.particles.filter((p) => p.age < p.life);

            // butterflies: around the pointer when it is near, else about the meadow
            const ptr = this.pointer && t - this.pointer.at < 4 ? this.pointer : null;
            this.bugs.forEach((b, i) => {
                let tx;
                let ty;
                if (ptr) {
                    const a = t * (1.1 + i * 0.23) + i * 2.1;
                    const rad = 6 + (i % 3) * 4;
                    tx = ptr.x + Math.cos(a) * rad;
                    ty = ptr.y + Math.sin(a) * rad * 0.6;
                } else {
                    tx = b.ax + Math.sin(t * 0.27 + b.ph) * 18;
                    ty = b.ay + Math.sin(t * 0.43 + b.ph * 2) * 6;
                }
                const k = ptr ? 2.4 : 0.8;
                b.vx += ((tx - b.x) * k - b.vx * 1.4 + Math.sin(t * 7.3 + b.ph * 5) * 26) * dt;
                b.vy += ((ty - b.y) * k - b.vy * 1.4 + Math.cos(t * 9.1 + b.ph * 3) * 30) * dt;
                b.x = Math.max(1, Math.min(W - 2, b.x + b.vx * dt));
                b.y = Math.max(2, Math.min(H - 2, b.y + b.vy * dt));
            });

            this.nextBirds -= dt;
            if (this.nextBirds < 0) {
                const dir = Math.random() < 0.5 ? -1 : 1;
                const y = this.wmTop + Math.random() * (this.yw - this.wmTop) * 0.4;
                const n = 2 + ((Math.random() * 3) | 0);
                for (let k = 0; k < n; k++) {
                    this.birds.push({ x: dir > 0 ? -4 - k * 5 : W + 4 + k * 5, y: y + k * 2 + Math.random() * 2, vx: dir * (9 + Math.random() * 2), ph: Math.random() * 6 });
                }
                this.nextBirds = 14 + Math.random() * 20;
            }
            for (const b of this.birds) {
                b.x += b.vx * dt;
                b.y += Math.sin(t * 1.3 + b.ph) * dt * 1.5;
            }
            this.birds = this.birds.filter((b) => b.x > -20 && b.x < W + 20);
        }

        /* ----- one frame ----- */

        render() {
            if (!this.base) return;
            const { W, H, t, pal, base, L, buf, M, yw } = this;
            const wmTop = this.wmTop;
            const wmSpan = Math.max(1, this.wmBot + 4 - wmTop);
            // small letters keep more of their ink, or they would dissolve
            const wmFade = wmSpan < 40 ? 0.45 : 0.75;

            // clouds: a wrapping field of noise, drifting
            const CW = W > 512 ? 1024 : 512;
            if (!this.clouds || this.clouds.h !== yw || this.clouds.w !== CW) {
                const d = new Float32Array(CW * yw);
                const cs = 70;
                for (let y = 0; y < yw; y++) {
                    const ty = y / yw;
                    const band = smooth(0.0, 0.3, ty) * (1 - smooth(0.7, 0.98, ty));
                    for (let x = 0; x < CW; x++) {
                        d[y * CW + x] = fbm(x / cs, y / (cs * 0.36), 101, 4, CW / cs) + (band - 1) * 0.4;
                    }
                }
                this.clouds = { d, h: yw, w: CW };
            }
            const cd = this.clouds.d;
            const ox = (t * 1.6) | 0;
            const th = 0.555;
            const cl = (x, y) => (y < 0 ? 0 : cd[y * CW + ((x + ox) & (CW - 1))]);

            const sky = pal.cloud;
            for (let y = 0; y < yw; y++) {
                const row = y * W;
                for (let x = 0; x < W; x++) {
                    const i = row + x;
                    const l = L[i];
                    if (l > 1) {
                        buf[i] = base[i];
                        continue;
                    }
                    let c = base[i];
                    const d = cl(x, y);
                    if (d > th) {
                        const up = cl(x + 1, y - 2);
                        const dn = y + 2 < yw ? cl(x, y + 2) : 0;
                        if (up < th) c = sky[0];
                        else if (dn < th) c = sky[3];
                        else c = (d - th) * 9 > bay(x, y) + 0.15 ? sky[1] : sky[2];
                    }
                    if (l === 1 && M[i]) {
                        const a = 1.05 - ((y - wmTop) / wmSpan) * wmFade;
                        if (a > bay(x, y)) c = pal.mark;
                    } else if (y > 1 && x > 1 && M[i - W - 1] && M[i - 2 * W - 2] && !M[i]) {
                        // a soft shadow under the letters, so they read against pale sky and cloud
                        c = mix(c, pal.markShadow, 0.22);
                    }
                    buf[i] = c;
                }
            }

            // below the waterline: still land, and water that mirrors what is above it
            const lakeH = Math.max(4, this.shore.reduce((a, b) => Math.max(a, b), 0) - yw);
            const sx = this.sun.x;
            for (let y = yw; y < H; y++) {
                const row = y * W;
                const k = y - yw + 1;
                const depth = k / lakeH;
                const my = Math.max(0, yw - k);
                const amp = 0.35 + depth * 1.7;
                const ph = k * 0.85 + t * 1.5;
                for (let x = 0; x < W; x++) {
                    const i = row + x;
                    if (L[i] !== 5) {
                        buf[i] = base[i];
                        continue;
                    }
                    const off = Math.round(Math.sin(ph + Math.sin(x * 0.045 + k * 0.3 + t * 0.4) * 2) * amp);
                    const xx = x + off < 0 ? 0 : x + off >= W ? W - 1 : x + off;
                    const m = my * W + xx;
                    const rc = L[m] === 7 ? this.skyRow[my] : buf[m];
                    let c = mix(rc, pal.water, 0.3 + depth * 0.32);
                    const g = noise(x * 0.24 + t * (k & 1 ? 0.7 : -0.5), k * 0.9, 51);
                    const near = Math.max(0, 1 - Math.abs(x - sx) / (5 + k * 1.3));
                    const gth = 0.84 - near * 0.42;
                    if (g > gth) c = g > gth + 0.07 ? pal.glint : mix(c, pal.glint, 0.45);
                    buf[i] = c;
                }
            }

            // sprites
            const put = (x, y, c) => {
                x = Math.round(x);
                y = Math.round(y);
                if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = c;
            };
            const blend = (x, y, c, a) => {
                x = Math.round(x);
                y = Math.round(y);
                if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = mix(buf[y * W + x], c, a);
            };
            for (const b of this.birds) {
                const up = Math.sin(t * 9 + b.ph) > 0;
                put(b.x, b.y, pal.bird);
                put(b.x - 1, b.y - (up ? 1 : 0), pal.bird);
                put(b.x + 1, b.y - (up ? 1 : 0), pal.bird);
                if (!up) {
                    put(b.x - 2, b.y + 1, pal.bird);
                    put(b.x + 2, b.y + 1, pal.bird);
                }
            }
            // smoke
            for (const p of this.particles) {
                const life = p.age / p.life;
                const r = 0.7 + life * 2.6;
                const a = (1 - life) * 0.8;
                const R = Math.ceil(r);
                for (let dy = -R; dy <= R; dy++) {
                    for (let dx = -R; dx <= R; dx++) {
                        const d = Math.hypot(dx, dy) / r;
                        const px = Math.round(p.x + dx);
                        const py = Math.round(p.y + dy);
                        if (d < 1 && a * (1.1 - d * 0.5) > bay(px, py)) blend(px, py, pal.smoke, 0.7);
                    }
                }
            }

            for (const b of this.bugs) {
                const flap = Math.sin(t * 22 + b.ph * 7) > 0;
                put(b.x, b.y, pal.bugBody);
                if (flap) {
                    put(b.x - 1, b.y - 1, b.c);
                    put(b.x + 1, b.y - 1, b.c);
                    put(b.x - 1, b.y, b.c);
                    put(b.x + 1, b.y, b.c);
                } else {
                    put(b.x, b.y - 1, b.c);
                    put(b.x - 1, b.y - 2, b.c);
                    put(b.x + 1, b.y - 2, b.c);
                }
            }

            // the top melts into the page
            const keep = this.keep;
            const fadeMix = this.fadeMix;
            const page = this.page;
            for (let i = 0; i < keep.length; i++) {
                if (!keep[i]) buf[i] = 0;
                else {
                    const m = fadeMix[(i / W) | 0];
                    if (m > 0.02) buf[i] = mix(buf[i], page, m);
                }
            }
            this.ctx.putImageData(this.image, 0, 0);
        }
    }

    const scene = new Scene();
    window.sanaScene = { mount: (slot) => scene.mount(slot) };
})();
