---
version: 1
slug: "experiments-basics-index-html"
primary_target: "experiments/jornal/index.html"
related_targets: ["experiments/basics/index.html"]
---

# Surface: reader app, basics structure (day list, story page, missed days, days)

Scope: the phone reader built on the digest audit. Visitor mode: Read. Product truth: PRODUCT.md (information hierarchy recorded there on 2026-12-08). The newspaper build lives in experiments/jornal/; the plain structure sample stays in experiments/basics/ for comparison (both git-ignored).

Audience and job: a reader catching up on the evening's Jornal da Noite on a phone, mostly in the evening; the day list alone is the catch-up (about 2 minutes); the story page is the dig-in.

Constraints: structure is fixed by the owner (day list = headline + in_brief; story page layers; reference rows closed by default; no swipe). Dark first, light available. One accent, only for disputes. Build path: code-led (no image generation; the owner's credits are not spent without asking).

## Direction contract

THESIS: The day's Jornal da Noite set as a small evening newspaper on dark paper: one front page you read top to bottom in two minutes, and an article page for each story. It refuses feed cards, chips, coloured category tags and app chrome.

OWN-WORLD: Ground #121314, page #17181A, ink #EDE9E1, secondary ink #B4AFA6, meta ink #8F8A82, rules #34322F; one accent, vermilion #E2674F, only for "Em disputa". Light mode prints the same system: ink #141414 on #F7F7F5, accent #B83A22. Source Serif 4 (optical sizes, self-hosted) for nameplate, headlines and reading text; Public Sans for small letter-spaced section labels, meta and controls. Thick-thin double rule under the nameplate; hairlines between stories; no boxes except "Em disputa"; on wide screens the page is a sheet on the ground colour; no shadows on content; links in ink with underline.

STORY: The reader opens the paper, reads the opening story and the short list under each section head, sees the dispute marks, and reaches "Está em dia." Any story opens as an article: standfirst, disputes, what changed, key points, why it matters, what next, then closed reference rows, then the next story.

FIRST VIEWPORT: 390×844, dark. Nameplate "Nikombela Newz" centred in serif bold 36px (amended 2026-12-08 after the build: 30px read too small against the 29px opener headline), dateline under it (weekday, date, "Jornal da Noite · STV"), the thick-thin double rule whose thick line fills with ink as stories are seen, "n de N vistas · 2 min". Then the opening story (first in the broadcast): headline serif 29px/1.14, standfirst serif 18.5px opening with a three-line drop cap (amended 2026-12-08: the drop cap marks the one lead story, as on a printed front page; it is used nowhere else). Then the section head "Continua" (letter-spaced sans label with hairline) and the first items: headline serif 20.5px, summary serif 16.5px in secondary ink.

FORM: Pinned by the owner on 2026-12-08 ("Evening newspaper, dark"; "Dark first"), carried from the 2026-12-04 pin; not from a roll, so no seed key. Signature interaction: the masthead's thick rule is the reading progress and fills with ink, exponential ease-out about 500ms, as each summary is seen. Everything else is still; reduced motion sets the rule without animation.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
