/* Nikombela Newz reader (the approved "proposta" style; see DESIGN.md).
   Data: data/editions.json first, then one data/<id>.json when an edition is needed (built by src/site.ts).
   Information hierarchy from the digest audit (PRODUCT.md):
   1. the day list is the catch-up: headline + in_brief for every story;
   2. the story page adds what is new: disputes, why it matters, what changed, key points, what next;
   3. reference material stays in closed rows. */
(() => {
  "use strict";
  const app = document.getElementById("app");

  // ---------- data: a small index first, then one edition file when it is needed ----------
  let EDS = []; // index entries: { id, date, title, url, stories (a count), minutes, lead }
  let byId = new Map();
  let latest = null;
  const loaded = new Map(); // id -> Promise of { id, date, title, url, stories }
  const getJSON = async (path) => {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${r.status} ${path}`);
    return r.json();
  };
  const load = (id) => {
    if (!loaded.has(id)) loaded.set(id, getJSON(`data/${encodeURIComponent(id)}.json`).catch((err) => { loaded.delete(id); throw err; }));
    return loaded.get(id);
  };
  const SECTIONS = [
    { id: "dev", name: "Continua", note: "Histórias que já vinham de dias anteriores.", test: (s) => s.status === "em_desenvolvimento" },
    { id: "news", name: "Notícias", test: (s) => s.category === "news" },
    { id: "sports", name: "Desporto", test: (s) => s.category === "sports" },
    { id: "weather", name: "Tempo", test: (s) => s.category === "weather" },
  ];
  const sectionOf = (s) => SECTIONS.find((g) => g.test(s));
  const readingOrder = (e) => SECTIONS.flatMap((g) => e.stories.filter((s) => sectionOf(s) === g).sort((a, b) => a.order - b.order));
  const words = (t) => (t || "").trim().split(/\s+/).filter(Boolean).length;
  const storyMinutes = (s) => Math.max(1, Math.round([s.in_brief, s.why_it_matters, s.what_changed, s.what_next, ...s.key_points, ...s.disputed].reduce((a, t) => a + words(t), 0) / 220));

  // ---------- state (on this device only) ----------
  const KEY = "nn-reader-v1";
  const blank = () => ({ seen: {}, opened: {}, lastOpened: null, theme: "auto" });
  let st;
  try { st = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { st = blank(); }
  const save = () => localStorage.setItem(KEY, JSON.stringify(st));

  // The colour mode follows the phone (owner decision 2026-12-17); the button forces light or dark.
  const THEMES = { auto: "automático", light: "claro", dark: "escuro" };
  const applyTheme = () => {
    const root = document.documentElement;
    if (st.theme === "auto") delete root.dataset.theme; else root.dataset.theme = st.theme;
    const metas = document.querySelectorAll('meta[name="theme-color"]');
    metas.forEach((m) => (m.content = "#000000")); // the top bar is black in both modes
  };
  applyTheme();

  // ---------- text helpers ----------
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const MON3 = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const DAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
  const dt = (iso) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return { y, m, d, w: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }; };
  const dayTitle = (iso) => { const x = dt(iso); return `${DAYS[x.w]}, ${x.d} de ${MONTHS[x.m - 1]}`; };
  const short = (iso) => { const x = dt(iso); return `${x.d} ${MON3[x.m - 1]}`; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const num = (t) => `<span class="num">${String(t).replace(/ /g, "\u00a0")}</span>`; // the mono voice: numbers and dates only
  const SEP = `<wbr><span class="sep">·</span>`; // a line may break before a dot, never after it
  const nplural = (n, one, many) => `${num(n)}\u00a0${n === 1 ? one : many}`;
  const minuteOf = (s) => Math.floor(s.start_s / 60);
  const refTarget = (ref) => { const i = ref.lastIndexOf("#"); return { id: ref.slice(0, i), order: Number(ref.slice(i + 1)) }; };
  const splitFact = (t) => { const i = t.indexOf(": "); return i > 0 && i < 48 ? [t.slice(0, i), t.slice(i + 2)] : [t, ""]; };

  // ---------- icons: one stroke family, 1.75 ----------
  const svg = (p, s = 20, cls = "") => `<svg class="ic ${cls}" width="${s}" height="${s}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const icon = {
    back: svg('<path d="M12.5 4.5L7 10l5.5 5.5"/>'),
    chev: svg('<path d="M8 5l5 5-5 5"/>', 18, "chev"),
    arrow: svg('<path d="M4 10h11.5M11 5.5l4.5 4.5-4.5 4.5"/>', 18),
    check: svg('<path d="M4.5 10.5l3.5 3.5 7.5-8"/>', 15),
    bigcheck: svg('<path d="M5 10.5l3.2 3.2L15 6.5"/>', 26),
    biginfo: svg('<circle cx="10" cy="10" r="7"/><path d="M10 9v4.5M10 6.6v.1"/>', 26),
    warn: svg('<path d="M10 3.2l7.2 12.6H2.8z"/><path d="M10 8.4v3.4M10 14.1v.1"/>', 15),
    info: svg('<circle cx="10" cy="10" r="7"/><path d="M10 9v4.5M10 6.6v.1"/>', 15),
    thread: svg('<path d="M3.6 10a6.4 6.4 0 1 0 1.9-4.5"/><path d="M3.4 3.6v2.6H6"/><path d="M10 6.6V10l2.3 1.5"/>', 15),
    cal: svg('<rect x="3" y="4.2" width="14" height="12.8" rx="2.4"/><path d="M3 8.2h14M7 2.6v3M13 2.6v3"/>', 18),
    ext: svg('<path d="M8.5 4.5h-4v11h11v-4"/><path d="M11.5 3.5h5v5M16.5 3.5l-7 7"/>', 15),
    auto: svg('<circle cx="10" cy="10" r="6.6"/><path d="M10 3.4a6.6 6.6 0 0 1 0 13.2z" fill="currentColor"/>'),
    light: svg('<circle cx="10" cy="10" r="3.4"/><path d="M10 2.2v1.9M10 15.9v1.9M2.2 10h1.9M15.9 10h1.9M4.5 4.5l1.3 1.3M14.2 14.2l1.3 1.3M4.5 15.5l1.3-1.3M14.2 5.8l1.3-1.3"/>'),
    dark: svg('<path d="M15.8 12.2A6.6 6.6 0 0 1 7.8 4.2a6.6 6.6 0 1 0 8 8z"/>'),
  };

  // ---------- shared pieces ----------
  const themeBtn = () => `<button class="ib" id="theme" aria-label="Tema: ${THEMES[st.theme]}. Mudar o tema" title="Tema: ${THEMES[st.theme]}">${icon[st.theme]}</button>`;
  function topBar(left, right = "", opts = {}) {
    return `<header class="bar${opts.read ? " has-read" : ""}"><div class="bar-in">${left}<div class="bar-r">${right}${themeBtn()}</div></div>${opts.read ? `<div class="readbar" aria-hidden="true"><span></span></div>` : ""}</header>`;
  }
  const wordmark = `<a class="wm" href="#/" aria-label="Nikombela Newz, hoje">Nikombela<span>Newz</span></a>`;
  const editionsBtn = `<a class="tb" href="#/dias">${icon.cal}<span>Edições</span></a>`;
  function bindBar() {
    const b = document.getElementById("theme");
    b.onclick = () => {
      st.theme = { auto: "light", light: "dark", dark: "auto" }[st.theme];
      save(); applyTheme();
      b.innerHTML = icon[st.theme];
      b.setAttribute("aria-label", `Tema: ${THEMES[st.theme]}. Mudar o tema`);
      b.title = `Tema: ${THEMES[st.theme]}`;
    };
  }
  const badges = (s, { since = true } = {}) => {
    const out = [];
    if (s.disputed.length) out.push(`<span class="badge warn">${icon.warn}${plural(s.disputed.length, "facto em disputa", "factos em disputa")}</span>`);
    else if (s.to_verify.length) out.push(`<span class="badge">${icon.info}${plural(s.to_verify.length, "nota a verificar", "notas a verificar")}</span>`);
    if (since && s.status === "em_desenvolvimento" && s.timeline.length) out.push(`<span class="m">${icon.thread}Desde ${num(esc(short(s.timeline[0].date)))}</span>`);
    if (st.opened[s.key]) out.push(`<span class="m read">${icon.check}Lida</span>`);
    return out.length ? `<span class="meta">${out.join("")}</span>` : "";
  };
  const row = (e, s, opts = {}) => `<li class="row item${st.opened[s.key] ? " is-read" : ""}" data-key="${esc(s.key)}"><a href="#/e/${esc(e.id)}/${s.order}">
      <div class="row-main"><h3>${esc(s.headline)}</h3><p>${esc(s.in_brief)}</p>${badges(s, opts)}</div>${icon.chev}</a></li>`;

  // ---------- the day: the catch-up ----------
  let observer = null, navObserver = null;
  function renderDay(e, opts = {}) {
    const list = readingOrder(e);
    const seenN = list.filter((s) => st.seen[s.key]).length;
    const isToday = e.id === latest.id;
    const away = isToday ? missedEditions() : [];
    const opener = [...e.stories].sort((a, b) => a.order - b.order)[0];
    const groups = SECTIONS.map((g) => ({ g, items: list.filter((s) => sectionOf(s) === g && s !== opener) })).filter((x) => x.items.length);
    const later = EDS.find((x) => x.id > e.id);
    const earlier = [...EDS].reverse().find((x) => x.id < e.id);
    const progText = (n) => (n === list.length ? "Viu todas as histórias" : `${num(`${n} de ${list.length}`)}\u00a0vistas`);
    const stv = /^https?:/.test(e.url) ? `<a class="btn secondary" href="${esc(e.url)}" target="_blank" rel="noreferrer">Ver na STV Play${icon.ext}</a>` : "";
    app.innerHTML = `${topBar(isToday ? wordmark : `<a class="back" href="#/">${icon.back}Hoje</a>`, editionsBtn)}
      <main class="wrap day">
        <header class="head">
          <h1 class="title">${esc(dayTitle(e.date))}</h1>
          <p class="sub">Jornal da Noite${SEP}STV${SEP}${nplural(list.length, "história", "histórias")}${SEP}${num((byId.get(e.id)?.minutes ?? 1) + " min")}</p>
          <div class="prog">
            <div class="prog-row"><span id="progt">${progText(seenN)}</span>
              <button class="btn ${away.length ? "secondary" : "primary"} sm" id="resume"${seenN > 0 && seenN < list.length ? "" : " hidden"}>Continuar onde parou</button></div>
            <div class="track" role="progressbar" aria-label="Histórias vistas" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${seenN}"><span style="transform:scaleX(${seenN / list.length})"></span></div>
          </div>
        </header>
        ${away.length ? `<a class="away" href="#/fora"><span><b>Esteve fora ${plural(away.length, "dia", "dias")}</b><span>Leia primeiro o essencial desses dias, numa só lista.</span></span><span class="btn primary sm" aria-hidden="true">Ver o essencial</span></a>` : ""}
        <nav class="secnav" aria-label="Secções do dia"><div class="secnav-in">
          ${groups.map(({ g, items }) => `<button class="pill" data-target="g-${g.id}">${g.name}<span>${items.length}</span></button>`).join("")}
        </div></nav>
        <article class="opener item${st.opened[opener.key] ? " is-read" : ""}" data-key="${esc(opener.key)}">
          <a href="#/e/${esc(e.id)}/${opener.order}">
            <h2>${esc(opener.headline)}</h2>
            <p>${esc(opener.in_brief)}</p>
            ${badges(opener)}
            <span class="act">Ler a história${icon.arrow}</span>
          </a>
        </article>
        ${groups.map(({ g, items }) => `<section class="grp" id="g-${g.id}" aria-labelledby="h-${g.id}">
            <div class="grp-head"><h2 id="h-${g.id}">${g.name}</h2><span class="count">${items.length}</span></div>
            <ol class="list">${items.map((s) => row(e, s, { since: true })).join("")}</ol>
          </section>`).join("")}
        <section class="end">
          <span class="end-ic">${icon.bigcheck}</span>
          <h2>${isToday ? "Está em dia." : "Fim desta edição."}</h2>
          <p>${isToday ? "Chegou ao fim da edição de hoje. A próxima chega amanhã, depois do Jornal da Noite." : `Leu a edição de ${esc(dayTitle(e.date))}.`}</p>
          <div class="actions">
            ${!isToday && later ? `<a class="btn primary" href="#/e/${esc(later.id)}">Edição seguinte${icon.arrow}</a>` : ""}
            ${earlier ? `<a class="btn secondary" href="#/e/${esc(earlier.id)}">Edição anterior</a>` : ""}
            ${stv}
          </div>
        </section>
      </main>`;
    bindBar();
    if (isToday && !opts.keepLast) { st.lastOpened = latest.id; save(); }

    // A story counts as seen once its summary has been on screen.
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((ents) => {
      let changed = false;
      for (const en of ents) {
        if (!en.isIntersecting) continue;
        const k = en.target.dataset.key;
        if (!st.seen[k]) { st.seen[k] = 1; changed = true; }
        observer.unobserve(en.target);
      }
      if (changed) { save(); updateProgress(list, progText); }
    }, { threshold: 0.85 });
    document.querySelectorAll(".item").forEach((el) => { if (!st.seen[el.dataset.key]) observer.observe(el); });

    // Section bar: jump to a section; mark the one in view.
    const pills = [...document.querySelectorAll(".pill")];
    pills.forEach((p) => (p.onclick = () => document.getElementById(p.dataset.target).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })));
    if (navObserver) navObserver.disconnect();
    navObserver = new IntersectionObserver((ents) => {
      for (const en of ents) if (en.isIntersecting) {
        pills.forEach((p) => p.toggleAttribute("aria-current", p.dataset.target === en.target.id));
        const cur = pills.find((p) => p.dataset.target === en.target.id);
        if (cur) { const nav = cur.parentElement; nav.scrollTo({ left: cur.offsetLeft - 16, behavior: "smooth" }); }
      }
    }, { rootMargin: "-130px 0px -55% 0px" });
    document.querySelectorAll(".grp").forEach((s) => navObserver.observe(s));

    document.getElementById("resume").onclick = () => {
      const first = [...document.querySelectorAll(".item")].find((el) => !st.seen[el.dataset.key]);
      if (first) first.scrollIntoView({ block: "center" });
    };
    if (opts.focusKey) { const el = document.querySelector(`.item[data-key="${CSS.escape(opts.focusKey)}"]`); if (el) el.scrollIntoView({ block: "center" }); }
    else window.scrollTo(0, 0);
  }
  function updateProgress(list, progText) {
    const n = list.filter((s) => st.seen[s.key]).length;
    const bar = document.querySelector(".track");
    if (!bar) return;
    bar.setAttribute("aria-valuenow", n);
    bar.firstElementChild.style.transform = `scaleX(${n / list.length})`;
    document.getElementById("progt").innerHTML = progText(n);
  }

  // ---------- one story: the dig-in ----------
  function renderStory(e, s) {
    const list = readingOrder(e);
    const i = list.findIndex((x) => x.key === s.key);
    const next = list[i + 1];
    st.opened[s.key] = 1; st.seen[s.key] = 1; save();
    const g = sectionOf(s);
    const dev = s.status === "em_desenvolvimento";
    const ul = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    const refs = (arr) => `<ul class="refs">${arr.map((r) => {
      const t = refTarget(r.story_ref);
      const inner = `<time>${esc(short(r.date))}</time><span>${esc(r.headline)}</span>`;
      return `<li>${byId.has(t.id) ? `<a href="#/e/${esc(t.id)}/${t.order}">${inner}</a>` : `<div class="na">${inner}</div>`}</li>`;
    }).join("")}</ul>`;
    const more = [
      s.who.length && ["Quem", s.who.length, `<ul class="people">${s.who.map((p) => `<li><b>${esc(p.name)}</b>${p.role ? `<span class="role">${esc(p.role)}</span>` : ""}${p.said ? `<p>${esc(p.said)}</p>` : ""}</li>`).join("")}</ul>`],
      s.quote && ["Citação", 0, `<blockquote><p>“${esc(s.quote.text)}”</p><footer>${esc(s.quote.speaker)}</footer></blockquote>`],
      s.numbers.length && ["Números", s.numbers.length, `<dl class="facts">${s.numbers.map((n) => { const [a, b] = splitFact(n); return b ? `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>` : `<div><dd class="solo">${esc(a)}</dd></div>`; }).join("")}</dl>`],
      s.context && ["Contexto", 0, `<p>${esc(s.context)}</p>`],
      s.timeline.length && ["Cronologia", s.timeline.length, refs(s.timeline)],
      s.related.length && ["Relacionadas", s.related.length, refs(s.related)],
      s.also_in_episode.length && ["Nesta edição", s.also_in_episode.length, refs(s.also_in_episode)],
      s.extra_from_web.length && ["Da web", s.extra_from_web.length, ul(s.extra_from_web)],
      s.where.length && ["Onde", s.where.length, `<p>${esc(s.where.join(" · "))}</p>`],
      ["Fontes", s.sources.length, s.sources.length ? `<ul class="src">${s.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noreferrer">${esc(x.title || x.url)}</a></li>`).join("")}</ul>` : "<p>Sem fontes da web: este resumo vem só da emissão.</p>"],
    ].filter(Boolean);
    const backLabel = e.id === latest.id ? "Hoje" : short(e.date);
    app.innerHTML = `${topBar(`<a class="back" href="#/e/${esc(e.id)}" id="back">${icon.back}${esc(backLabel)}</a>`, `<span class="pos">${i + 1} de ${list.length}</span>`, { read: true })}
      <main class="wrap story">
        <article>
          <h1>${esc(s.headline)}</h1>
          <p class="byline">${esc(g ? g.name : "")}${SEP}${num(esc(short(e.date)))}${SEP}${num(storyMinutes(s) + " min")}\u00a0de leitura</p>
          <p class="lead">${esc(s.in_brief)}</p>
          ${s.disputed.length ? `<aside class="callout warn" aria-label="Em disputa"><h2>${icon.warn}Em disputa</h2>${ul(s.disputed)}</aside>` : ""}
          ${s.to_verify.length ? `<aside class="callout" aria-label="A verificar"><h2>${icon.info}A verificar</h2>${ul(s.to_verify)}</aside>` : ""}
          ${s.why_it_matters ? `<section class="blk"><h2>Porque importa</h2><p>${esc(s.why_it_matters)}</p></section>` : ""}
          ${dev && s.what_changed ? `<section class="blk"><h2>O que mudou</h2><p>${esc(s.what_changed)}</p></section>` : ""}
          <section class="blk kp"><h2>Pontos-chave</h2>${ul(s.key_points)}</section>
          ${s.what_next ? `<section class="blk"><h2>O que vem a seguir</h2><p>${esc(s.what_next)}</p></section>` : ""}
          <section class="more" aria-labelledby="more-h">
            <h2 id="more-h">Mais detalhes</h2>
            <div class="list">${more.map(([t, n, body]) => `<details><summary><span>${t}</span>${n ? `<span class="n">${n}</span>` : ""}${icon.chev}</summary><div class="db">${body}</div></details>`).join("")}</div>
          </section>
          <p class="credit">Resumo do Jornal da Noite, STV, de ${esc(dayTitle(e.date))}${s.based_on === "broadcast_and_web" ? ", verificado com fontes na web" : ", com base só na emissão"}. Na emissão, a partir do minuto ${minuteOf(s)}.${/^https?:/.test(e.url) ? ` <a href="${esc(e.url)}" target="_blank" rel="noreferrer">Ver o programa na STV Play</a>` : ""}</p>
        </article>
      </main>
      <div class="dock"><div class="dock-in">
        ${next ? `<a class="btn primary next" href="#/e/${esc(e.id)}/${next.order}"><span class="nx"><span class="nx-l">Próxima${SEP}${num(`${i + 2} de ${list.length}`)}</span><span class="nx-h">${esc(next.headline)}</span></span>${icon.arrow}</a>`
          : `<a class="btn primary next" href="#/e/${esc(e.id)}"><span class="nx"><span class="nx-l">Fim da edição</span><span class="nx-h">Voltar à lista do dia</span></span>${icon.arrow}</a>`}
      </div></div>`;
    bindBar();
    const prev = list[i - 1];
    keys = { j: next ? `#/e/${e.id}/${next.order}` : `#/e/${e.id}`, k: prev ? `#/e/${e.id}/${prev.order}` : null, Escape: `#/e/${e.id}`, key: s.key };
    document.getElementById("back").addEventListener("click", () => (returnTo = s.key));
    window.scrollTo(0, 0);
    onScroll();
  }
  // Reading bar on the story page: follows the scroll position.
  let ticking = false;
  function onScroll() {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const bar = document.querySelector(".readbar span");
      if (!bar) return;
      const max = document.documentElement.scrollHeight - innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 1})`;
    });
  }
  addEventListener("scroll", onScroll, { passive: true });

  // ---------- away: the essentials of the missed days ----------
  function missedEditions() {
    if (!st.lastOpened) return [];
    const after = EDS.filter((x) => x.id > st.lastOpened && x.id !== latest.id);
    return after.length >= 1 && EDS.filter((x) => x.id > st.lastOpened).length >= 2 ? after : [];
  }
  function renderAway(missed, today) {
    const todayRefs = new Set(today.stories.flatMap((s) => s.timeline.map((t) => t.story_ref)));
    const devLatest = new Map();
    for (const e of missed) for (const s of e.stories) if (s.status === "em_desenvolvimento") devLatest.set(s.headline, { e, s });
    const devs = [...devLatest.values()].filter(({ s, e }) => !todayRefs.has(`${e.id}#${s.order}`)).slice(-6);
    const devKeys = new Set(devs.map((x) => x.s.key));
    app.innerHTML = `${topBar(`<a class="back" href="#/">${icon.back}Hoje</a>`)}
      <main class="wrap day">
        <header class="head"><h1 class="title">Enquanto esteve fora</h1>
          <p class="sub">${plural(missed.length, "edição", "edições")}, de ${esc(short(missed[0].date))} a ${esc(short(missed[missed.length - 1].date))}. As três primeiras histórias de cada dia, e o ponto actual das que continuam.</p></header>
        ${devs.length ? `<section class="grp"><div class="grp-head"><h2>Continua</h2><span class="count">${devs.length}</span></div><ol class="list">${devs.map(({ e, s }) => row(e, s, { since: false })).join("")}</ol></section>` : ""}
        ${missed.map((e) => { const top = readingOrder(e).filter((s) => !devKeys.has(s.key) && s.status !== "em_desenvolvimento").slice(0, 3); return `<section class="grp"><div class="grp-head"><h2>${esc(dayTitle(e.date))}</h2></div><ol class="list">${top.map((s) => row(e, s)).join("")}</ol><a class="more-link" href="#/e/${esc(e.id)}">Ver as ${e.stories.length} histórias deste dia${icon.chev}</a></section>`; }).join("")}
        <section class="end">
          <span class="end-ic">${icon.bigcheck}</span>
          <h2>Já sabe o essencial.</h2>
          <p>Agora pode ler a edição de hoje.</p>
          <div class="actions"><a class="btn primary" href="#/" id="tohoje">Continuar para hoje${icon.arrow}</a></div>
        </section>
      </main>`;
    bindBar();
    document.getElementById("tohoje").addEventListener("click", () => { st.lastOpened = latest.id; save(); });
    window.scrollTo(0, 0);
  }

  // ---------- editions ----------
  function renderDays() {
    const rows = [...EDS].reverse().map((e) => {
      const n = e.stories, seen = Math.min(n, Object.keys(st.seen).filter((k) => k.startsWith(`${e.id}#`)).length);
      return `<li class="row"><a href="#/e/${esc(e.id)}"><div class="row-main"><h3>${esc(dayTitle(e.date))}</h3><p>${esc(e.lead)}</p>
        <span class="meta"><span class="m">${nplural(n, "história", "histórias")}</span>${seen ? `<span class="m${seen === n ? " read" : ""}">${seen === n ? `${icon.check}Vista` : `${num(`${seen} de ${n}`)}\u00a0vistas`}</span>` : ""}</span></div>${icon.chev}</a></li>`;
    }).join("");
    app.innerHTML = `${topBar(`<a class="back" href="#/">${icon.back}Hoje</a>`)}
      <main class="wrap day">
        <header class="head"><h1 class="title">Edições</h1><p class="sub">${plural(EDS.length, "edição", "edições")} do Jornal da Noite.</p></header>
        <ol class="list">${rows}</ol>
      </main>`;
    bindBar();
    window.scrollTo(0, 0);
  }

  // ---------- no editions yet, or a file that did not load ----------
  function renderState(title, text, retry) {
    app.innerHTML = `${topBar(wordmark)}
      <main class="wrap day">
        <section class="end">
          <span class="end-ic">${icon.biginfo}</span>
          <h2>${title}</h2>
          <p>${text}</p>
          ${retry ? `<div class="actions"><button class="btn secondary" id="retry">Tentar de novo</button></div>` : ""}
        </section>
      </main>`;
    bindBar();
    if (retry) document.getElementById("retry").onclick = retry;
  }

  // ---------- keyboard on the story page: j next, k previous, Esc back ----------
  let keys = null;
  addEventListener("keydown", (ev) => {
    if (!keys || ev.metaKey || ev.ctrlKey || ev.altKey || /input|select|textarea/i.test(ev.target.tagName)) return;
    const k = ev.key === "Escape" ? "Escape" : ev.key.toLowerCase();
    const to = k === "j" || k === "k" || k === "Escape" ? keys[k] : null;
    if (!to) return;
    if (ev.key === "Escape") returnTo = keys.key;
    ev.preventDefault(); location.hash = to;
  });

  // ---------- routing ----------
  let returnTo = null;
  let routeId = 0; // a newer route wins when an older one is still loading
  let indexReady = false;
  async function route(fresh = true) {
    const mine = ++routeId;
    keys = null;
    if (observer) { observer.disconnect(); observer = null; }
    if (navObserver) { navObserver.disconnect(); navObserver = null; }
    if (!indexReady) return start(); // never say "no editions" when the index did not load
    if (!latest) return renderState("Ainda não há edições.", "O Jornal da Noite aparece aqui depois da primeira execução diária.");
    const h = location.hash.replace(/^#/, "") || "/";
    if (h === "/dias") return renderDays();
    const m = h.match(/^\/e\/([^/]+)(?:\/(\d+))?$/);
    const away = h === "/fora" ? missedEditions() : null;
    if (away && !away.length) { location.replace("#/"); return; }
    // Only the loading is in the try: an error here is a network problem. A render error is a bug, and it shows as one.
    let e, eds, today;
    try {
      if (away) [eds, today] = await Promise.all([Promise.all(away.map((x) => load(x.id))), load(latest.id)]);
      else e = await load(m && byId.has(m[1]) ? m[1] : latest.id);
    } catch (err) {
      console.error(err);
      if (mine === routeId) renderState("Não foi possível abrir esta edição.", "Verifique a ligação à internet e tente de novo.", () => route());
      return;
    }
    if (mine !== routeId) return;
    if (away) return renderAway(eds, today);
    if (!e.stories.length) return renderState("Esta edição não tem histórias.", "O resumo deste dia ficou sem histórias para mostrar.");
    if (m && byId.has(m[1])) {
      const s = m[2] && e.stories.find((x) => x.order === Number(m[2]));
      if (s) return renderStory(e, s);
      const k = returnTo; returnTo = null;
      return renderDay(e, { focusKey: k });
    }
    const k = returnTo; returnTo = null;
    renderDay(e, { focusKey: k, keepLast: !fresh || missedEditions().length > 0 });
  }
  addEventListener("hashchange", () => route());

  async function start() {
    try {
      const index = await getJSON("data/editions.json");
      EDS = [...index.editions].sort((a, b) => a.id.localeCompare(b.id));
      byId = new Map(EDS.map((e) => [e.id, e]));
      latest = EDS[EDS.length - 1] || null;
      indexReady = true;
    } catch (err) {
      console.error(err);
      return renderState("Não foi possível abrir as edições.", "Verifique a ligação à internet e tente de novo.", start);
    }
    route();
  }
  start();
})();
