---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: ["web/app.css", "web/app.js"]
---

# Surface: reader app (day, story, missed days, editions)

Scope: the phone reader, rebuilt as a premium text-only product. Visitor mode: Read (with Operate wayfinding). Product truth: PRODUCT.md. Build lives in web/ (tracked); src/site.ts copies it to output/site with data/editions.json and one data/<id>.json for each digest (moved from experiments/proposta on 2026-12-17). It replaced the newspaper and FWA-style samples, which were deleted on 2026-12-17.

Audience and job: a reader in Mozambique on a mid-range phone, evening or next morning, catching up on Jornal da Noite in about 2 minutes, then opening the stories that matter.

Owner request (2026-12-17): easy to read, easy to digest, not tiring on the eyes; clear visual hierarchy; every action clearly visible; no images, so text carries the design; the quality of a premium product made by senior product designers. Quality bar chosen by the owner: Apple News and Apple apps, Linear/Vercel, Stripe, Axios Smart Brevity. Colour mode follows the phone, with a manual switch.

Audit evidence (2026-12-17, 390px): day page about 3,950px high for 14 stories in both samples; FWA sample has 17 text styles, 20 upper-case mono labels and 20 text elements under 13px; newspaper sample has 18 elements under 13px; text links under 44px high; no visible tap affordance on stories; no persistent next-story action; section labels in letter-spaced caps.

## Direction contract

THESIS: A calm reading app that treats each evening's broadcast as a short, finishable list: large clear titles, grouped lists, plain-language labels, and one obvious next action on every screen. It refuses cards-per-story, mono and upper-case labels, and decorative slabs. (The first version also refused pure black and pure white; the owner's FWA follow-up of 2026-12-17 allows the #000 top bar and the #FFFFFF surfaces.)

OWN-WORLD: Amended 2026-12-17 at the owner's request ("use the fonts from fwa on your proposal, and the colors"). Geist for all reading text and Geist Mono for short numbers and details only (counts, positions, dates, the numbers inside bylines; the words of a byline stay in Geist), never in upper case; sentence case everywhere; self-hosted, OFL. Scale 13/15/16/17/19/22/28/34, weights 400/600/700. FWA palette: black top bar (#000) in both modes; light ground #F1F2F4, surface #FFFFFF, text #111214, secondary #3A3E45, meta #5F646D, hairline #E1E3E7; dark ground #0B0B0C, surface #161617, text #F2F2F3, secondary #B9BBC0, meta #8D9098, hairline #27282B. Actions are ink: primary buttons #111214 with white text in light, #F2F2F3 with #0B0B0C text in dark. FWA yellow #FFC800 with #111214 text only for the "Newz" mark, disputed-fact badges and the "Em disputa" head, and the 3px reading line on the black bar. Inset grouped lists with 14px corners, inset hairlines, chevrons; pill badges; 44px+ targets; no shadows on content.

STORY: The reader opens the day, sees the date, the count and the time, reads the opening story, jumps between sections with the sticky section bar, sees yellow (#FFC800) dispute badges, and reaches "Está em dia." Any story opens with title, meta, lead, disputes, Smart Brevity blocks ("O que mudou:", "Pontos-chave", "Porque importa:", "O que vem a seguir:"), closed reference rows, and a fixed bottom button to the next story. The story page puts "Porque importa:" before "O que mudou:" on purpose (Axios Smart Brevity: the reason comes right after the lead); PRODUCT.md lists the layers, not their order. The broadcast minute moves from the byline to the credit line, so the byline has one time value (reading time).

FIRST VIEWPORT: 390x844, light or dark as the phone. Black 56px bar: wordmark "Nikombela" with "Newz" on a yellow block left, "Edições" text button and theme button right. Large title (weekday, date) 28px bold; meta line with mono numbers "Jornal da Noite · STV · 14 histórias · 2 min"; a progress card "n de 14 vistas" with a 6px ink bar; "Continuar onde parou" ink button only when partly read (secondary when the missed-days banner shows, so one solid action per screen). Then the sticky section bar (pills with mono counts; the current one ink in light, raised grey in dark), then the opening story as one surface: title 22px, summary 17px, meta with badges, secondary "Ler a história" action.

FORM: Pinned by the owner on 2026-12-17 (the category standard of premium reading apps, played straight at the craft level of the four named products); not from a roll, so no seed key. Signature interaction: the day progress bar fills in ink (transform, 400ms ease-out) as each summary is seen, and opened stories dim to secondary text with a "Lida" check; on the story page a 3px yellow reading line under the black bar follows scroll. Reduced motion sets both without animation.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Amendment (2026-12-17, owner request): "Porque importa", "O que mudou", "Pontos-chave" and "O que vem a seguir" are each a section title (like "Pontos-chave"), not an inline bold label, and they are yellow: yellow text in dark mode, ink text on a yellow marker band in light mode (yellow text on white fails contrast).
