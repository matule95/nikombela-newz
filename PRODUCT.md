# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Installable web app (PWA) for phones: added to the home screen, usable offline, able to send notifications. TypeScript, as in the existing pipeline. Front-end framework: not decided yet.

## Users

Readers in Mozambique who follow the national news, reading on a phone in the evening or the next morning. They want to know what happened without watching the one-hour broadcast. At first the reader is the owner and their household; the app is planned as a free public app.

## Product Purpose

Nikombela Newz turns each evening's Jornal da Noite (STV, Mozambique) into a written edition that a reader can catch up on in a few minutes. Catching up comes first. A reader who wants more can open any story and read the full detail: key points, people, quote, numbers, places, context, timeline, related stories, web additions, disputed facts and sources.

Success: the reader opens the app, is caught up in a few minutes, and knows when they are done. A reader who missed days catches up in one pass, not edition by edition.

## Positioning

The one-hour Jornal da Noite in a few minutes. It follows each story across days, and it shows disputed facts honestly.

## Operating Context

- A pipeline on one computer runs once a day: it downloads the episode, transcribes it, splits it into stories, checks each story against the web, writes a digest per story, and links stories to earlier coverage.
- One edition per broadcast day, typically 10–20 stories in broadcast order. Some dates have a second, shorter programme (an id with a suffix, for example `2026-11-22-pontos-de-vista`).
- Categories: news (most stories), weather, sports. Ads and other segments are removed.
- A story can be `novo` or `em_desenvolvimento` (continues earlier coverage, with `what_changed` compared with the previous coverage).

## Capabilities and Constraints

- Reading model: the app is organised by days (editions). When the reader has missed two or more days, the app first shows *Enquanto esteve fora*: each developing thread once, at its latest state, then the most important new stories from each missed day, then today's edition.
- Data gaps for that model (open): no story importance field exists (broadcast order is the likely substitute); `what_changed` compares with the previous coverage, not with the reader's last visit; the last visit date must be kept on the device (no accounts required).
- Language: Portuguese as written in Mozambique (pre-reform spelling such as *actual*, *facto*). All interface labels are in Portuguese. Content is never translated.
- Every piece of content credits and links to the official STV site and platform.
- Never show transcripts. The app uses only the digest data.
- Rights: the app is free and not sold, but STV's permission is still needed before public launch. Until then, use stays private.
- The old static pages (`src/edition.ts`) and the old UI brief (`docs/ui-brief.md`, now removed) were development tools and do not bind the new app.

## Brand Commitments

- Name: Nikombela Newz.
- Content attribution to STV and Jornal da Noite is always visible.
- The old cream-paper, serif and rust look is not binding.
- Owner preference (2026-12-04): the look must be calm, not busy. It does not need to draw on Mozambican visual culture.
- Owner decision (2026-12-08), replacing the Datamatics, Agenda, Fichas and vertical-feed explorations: the visual world is an evening newspaper on dark paper, with elegant but readable typefaces and a clear hierarchy. Dark mode is the default; light mode is one tap away. Superseded on 2026-12-17 by the approved proposal below (FWA fonts and colours; the colour mode follows the phone).
- Owner decision (2026-12-08): ease of use and a clear hierarchy come first, because there is a lot to read. The structure follows the digest audit (31 editions: about 2 minutes to read all headlines and summaries, about 24 minutes to read everything):
  1. The day list is the catch-up: headline and in_brief for every story, with dispute warnings.
  2. The story page adds what is new: disputed facts, what changed, key points, why it matters, what next.
  3. Reference material (people, quote, numbers, context, timeline, related, web, places, sources) stays closed until the reader opens it.
- No swipe-card deck. The reader uses standard scrolling and taps.
- Owner request (2026-12-17), proposed to replace the newspaper and FWA-style samples: easy to read and digest, not tiring on the eyes, a clear visual hierarchy, and every action clearly visible. There are no images, so text carries the design, at the quality of a premium product. Quality bar: Apple News and Apple apps, Linear/Vercel, Stripe, Axios Smart Brevity. The colour mode follows the phone's setting (this replaces "dark first"); a button still changes it by hand. Built as `experiments/proposta/`, now `web/` (served from `output/site`). Owner follow-up (2026-12-17): use the FWA fonts (Geist, Geist Mono) and colours (black, white, light grey, yellow) on this proposal. The owner accepted this proposal on 2026-12-17; its visual world (recorded in DESIGN.md) is now binding for the reader. Owner decision (2026-12-17): proposta is the final style for the reader. The TikTok-style vertical experiment was tried and deleted; the reader keeps standard scrolling and taps.

## Evidence on Hand

- 17 digest editions in `output/*-digest.json` (2026-10-28 to 2026-11-13), schema in `src/schema.ts` (`EpisodeDigest`, `DigestStory`).
- Fill rates over 16 editions (225 stories): 202 news, 16 weather, 7 sports; 193 with a quote, 97 with context, 78 with related stories, 51 with disputed facts, 34 developing (each with a timeline and what changed), 1 with a to_verify note. Any list can be empty and any nullable field can be null.
- No user research, testimonials or usage data exist. Do not invent them.

## Product Principles

1. Catch up first. The quick path is the default and has a clear end; depth is always one step away and never in the way.
2. Honest about uncertainty. Disputed facts and verification notes are visible even in the quick path, and stay separate from established facts.
3. Stories continue. Developing stories show what changed and link back through their history.
4. Credit the source. STV is always named and linked.

## Accessibility & Inclusion

Phone first, light and dark modes, real headings, good contrast, keyboard use and readable text sizes (carried from the earlier brief; confirm if the standard changes). Assumption, not confirmed: many readers use mid-range Android phones on mobile data, so the app should be light and work offline.
