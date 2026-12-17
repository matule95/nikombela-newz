---
version: 1
slug: "app-index-html"
primary_target: "app/index.html"
related_targets: []
---

# Surface: reader app (deck, dig-in, end card, overview, archive)

Scope: the installable reader web app for phones. Visitor mode: Read. UX source of truth: docs/superpowers/specs/2026-12-03-reader-ux-design.md (approved 2026-12-04). Product truth: PRODUCT.md.

Audience and job: a reader catching up on the day's Jornal da Noite on a phone, in the evening or the next morning; quick catch-up first, full story on demand.

Constraints: swipe deck, card anatomy, hook types (number, change, quote, map), dig-in order and end card are fixed by the UX document. Dark mode is the default; a light mode also ships. One accent colour, reserved for "Em disputa". Build path: code-led (no image generation used; the owner's credits are not spent without asking).

Reference, not a comp: experiments/jornal-sample.html (git-ignored) is the owner-approved direction sample and serves as the critique reference at the finish review.

## Direction contract

THESIS: Nikombela Newz is a small evening newspaper printed on black. Each story is one page of a pocket paper with newspaper discipline: nameplate, double rule, section line, a large figure or pull quote, headline, standfirst. It refuses the category default of photo-led feed cards, chips and coloured tags.

OWN-WORLD: Ground #121314, page #17181A, ink #EDE9E1, secondary ink #B4AFA6, rules #3B3936; one accent, #E2674F, only for "Em disputa". Light mode prints the same system as ink #141414 on #F7F7F5. Source Serif 4 (self-hosted, optical sizes) for nameplate, figures, headlines and body; Public Sans (self-hosted) for small letter-spaced labels. Thick-thin double rule under the nameplate, hairline rules between parts, no boxes except "Em disputa", no shadows on content, hairline pill buttons.

STORY: The reader opens the app and is inside today's paper. Every page hooks with one figure, change, quote or map, then gives the headline and the standfirst; disputed facts are visible on the page; the reader turns pages until "Está em dia." and knows they are done.

FIRST VIEWPORT: Card front at 390×844. Top: nameplate "Nikombela Newz" left (19px serif bold), date right (12px label), thick-thin double rule, segmented hairline progress. Section row: section left, "n de N" right, hairline under. Hook block about 35% of height: figure 60px serif with 17px caption, or 28px italic pull quote, or struck old value and new value at 56px, or a hairline locator map. Then headline 28px/1.2 bold, standfirst 17px/1.5, "O que mudou" after a hairline with a small-caps label, the "Em disputa" line in the accent. Footer: "Ler tudo" left; "Anterior" and "Seguinte" pills right. Primary action: swipe; the buttons are its visible equivalents.

FORM: Pinned by the owner after four direction rounds (newspaper look, dark mode, elegant but readable type, clear hierarchy); not taken from the ordered candidate list. Seed key 0d9a0bda. Signature interaction: the page turn: the current page slides off to the left with a brief shade while the next page is already in place beneath it. Motion grammar: one exponential ease-out, about 280ms; changed values snap in, never slide; the dig-in sheet rises over the page and the hook shrinks into the section row; reduced motion uses a plain cross-fade.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
