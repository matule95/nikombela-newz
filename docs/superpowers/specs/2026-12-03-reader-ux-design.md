# Nikombela Newz: reader experience (UX design)

Date: 2026-12-03. Status: approved by the owner on 2026-12-04.
Product facts: see [PRODUCT.md](../../../PRODUCT.md). This document replaces the old UI brief (`docs/ui-brief.md`, now removed), which described the old static pages.

This document defines the experience that the reader gets. It does not choose colours, fonts or a visual style. The visual direction comes next, from the impeccable direction round (see "Next steps").

## 1. Intent

Nikombela Newz turns the one-hour Jornal da Noite (STV) into a written edition. The reader catches up in a few minutes. If they want more, they open a story and read all the detail at their own speed.

The experience must be fun to use. The fun comes from three things:

- a deck of cards that the reader moves through with swipes,
- a striking detail on each card (a number, a change, a quote, a map) that makes the reader want to read more,
- a clear end: "Está em dia ✓".

## 2. Reader and reading moments

- The reader is a person in Mozambique who follows the national news, on a phone, in the evening or the next morning. At first: the owner and their household. Later: the public (free app).
- **Catch up (default).** Open the app, go through today's deck, finish in a few minutes.
- **Dig in (optional).** Swipe up on a card to read the full story.
- **Return after days away.** The app first shows what changed while the reader was away, then today's deck.
- **Browse the past.** Open an earlier day from the archive.

## 3. Goals, non-goals, anti-goals

Goals:
- Catching up is fast and has a clear end.
- Every card makes the reader want to read more.
- Developing stories show what changed, and the reader can follow a story back through earlier days.
- Disputed facts and verification notes are visible, also in the quick path.
- STV is always credited and linked.

Non-goals (for now):
- Meanings for left and right swipes (such as "follow" or "save").
- Notifications.
- Search, accounts, comments, sharing.
- Photos or video stills.

Anti-goals (a failure, even if the app works):
- A swipe that feels like judging a person or a tragedy ("like" / "reject").
- Streaks, scores or anything that makes reading the news feel like a duty or punishes a missed day.
- A generic news-app or social-feed look.
- Invented pictures of real events.
- Any transcript text in the app.

## 4. Constraints

- Installable web app (PWA), phone first, also usable on a laptop. Works offline for editions already loaded.
- Interface in Portuguese as written in Mozambique (pre-reform spelling: *actual*, *facto*). Content is never translated.
- The app uses only digest data (`output/<id>-digest.json`, schema in `src/schema.ts`), never transcripts.
- No accounts. Reader state (last visit, read editions, position in a deck) stays on the device.
- Rights: STV's permission is necessary before a public launch.

## 5. Approaches considered

| Decision | Options considered | Chosen | Why |
|---|---|---|---|
| Catch-up screen | A: day as a scrolling list. B: one story at a time. C: front page and headline list. D: stack of swipe cards. | **D: swipe deck** | The owner's choice. It is the most fun, and it has a clear rhythm and a clear end. The overview that a list gives comes back through the day overview (6.4). |
| Missed days | Read each missed edition. One feed of story threads. Days, plus a catch-up of missed days first. | **Days, plus *Enquanto esteve fora*** | Keeps the daily edition, and does not repeat developing stories. |
| Left/right meaning | Next / follow. Next / save. No meaning. | **No meaning for now** | No features need it yet. Keep the gestures free for later. |
| Images | Visuals made from the data. Broadcast stills. AI illustrations. Web images. | **Visuals made from the data** | No rights problem, always true, light on data. Stills are possible later if STV permits. AI and web images are rejected (dishonest, or third-party rights). |
| Dig-in view | One scroll in a fixed order. Tabs. | **One scroll** | Disputed facts and the timeline are always seen. |
| End of deck | With streak. Without streak. | **Without streak** | A streak punishes missed days and conflicts with *Enquanto esteve fora*. |
| Notifications | One per day, asked for after the first deck. None. | **None for now** | The owner's decision. |

## 6. The experience

### 6.1 Today's deck

- Each story is one full-screen card in a stack. The edge of the next card shows under the current card.
- **Order:** *Em desenvolvimento* first, then *Notícias*, *Desporto*, *Tempo*. Inside each group: broadcast order.
- **Progress bar** at the top, divided into the four groups. It shows where the reader is in the day.
- **Gestures:**
  - Swipe left, or tap the card: next card.
  - Swipe right: previous card.
  - Swipe up: dig in (6.3). Swipe down: back to the card.
  - Each gesture also has a visible button. On a laptop, arrow keys do the same (→ next, ← previous, ↑/Enter dig in, Esc back).
- The app keeps the reader's position. If the reader leaves and comes back, the deck opens at the same card.

```
 ▬▬▬▬ ▬▬▬▬▬▬▬▬▬ ▬ ▬     ← progress, by group
┌──────────────────┐
│ EM DESENVOLVIMENTO│
│  [ hook ]         │
│ Headline          │
│ O que mudou: …    │
│ ⚑ 2 em disputa    │
│        ↑ ler tudo │
└──────────────────┘
 └──────────────────┘   ← next card
```

### 6.2 Card front

From top to bottom:

1. Group and place (for example "Em desenvolvimento · Manica").
2. **Hook**: the large visual detail. It fills the upper part of the card. Types:
   - **Number**: "37,2 mil milhões USD" with a short caption.
   - **Change**: "500 → 650 MT" with a short caption.
   - **Quote**: the quote in large type, with the speaker.
   - **Map**: a map of Mozambique (or the region) with the story's place or places marked. Weather cards show the cities with their temperatures.
3. Headline.
4. `in_brief` (one or two sentences).
5. *O que mudou* (developing stories only).
6. Marks: "⚑ Em disputa" (with the count) when `disputed` has items; a verification mark when `to_verify` has items.
7. "↑ ler tudo" affordance.

If a story has no hook, the card shows the map, because every story has at least one place (238 of 238 stories so far).

### 6.3 Dig in (sheet over the card)

- A sheet slides up over the card. A small version of the hook stays at the top, so the reader keeps the context.
- One scroll, in this fixed order. A part with no data does not show:
  1. Headline
  2. *Pontos-chave*
  3. *Em disputa*, and *to_verify* notes, clearly separate from the facts
  4. *Citação* and *Quem* (who said what)
  5. *Números*
  6. *Onde*
  7. *Porque importa*, *O que vem a seguir*
  8. *Cronologia* and *Contexto*
  9. *Relacionadas*, *Nesta edição*
  10. *Da web*
  11. *Fontes*, and the link to the programme on STV Play
- Tap an entry in *Cronologia*, *Relacionadas* or *Nesta edição* to open that story's card (on its own day). A back action returns to the story the reader came from.

### 6.4 Day overview

- Tap the progress bar to see a list of all cards of the day: headline, group, and a "seen" mark.
- Tap a headline to jump to that card in the deck.
- This list also shows the notice for stories that the pipeline could not process (`run.failed_stories`).

### 6.5 End of the deck

```
        Está em dia ✓
  Quarta, 12 Nov. · 19 histórias · 6 min
  4 histórias avançaram:
   · Chapo na COP31
   · Tarifa Chimoio–Espungabera
   · …
  Próxima edição: amanhã, depois do Jornal da Noite
  [Ver o programa na STV]   [Edições anteriores]
```

- A summary of the day, the developing stories that moved, the time of the next edition, the STV link and the way into the archive.
- No streak, no score.
- When the reader finishes the deck, that edition is marked as read.

### 6.6 *Enquanto esteve fora* (after missed days)

- **When:** the reader opens the app, and two or more editions have come out since the last edition they opened.
- It is the same deck format, placed before today's deck, with its own part in the progress bar.
- **Thread cards first.** Each developing story thread shows once, at its latest state. Its "what changed" covers all the days the reader missed, not only the last day.
- **Then the most important new stories from each missed day.** Proposal (builder may tune): the first three stories of each missed day in broadcast order. The rest of those days stays in the archive.
- Then today's deck as normal.

### 6.7 Archive (*Edições anteriores*)

- Newest first. Each day is a small card: date, that day's top hook, story count, reading time, and "✓ lida" when the reader finished that deck.
- Tap a day to open its deck.
- A date with a second programme (id with a suffix, for example `2026-11-22-pontos-de-vista`) shows a second, smaller entry on that day's card.

### 6.7a Second programme on the same date (designer's call)

- A second programme (for example *Pontos de Vista*) is a separate, short deck. It is not mixed into the Jornal da Noite deck.
- The end card of the main deck offers it: "Também hoje: Pontos de Vista · 3 histórias".
- "Está em dia" and "✓ lida" depend only on the main deck. The second programme does not count as an edition for the *Enquanto esteve fora* rule.

### 6.8 First open

- The app opens directly on today's deck.
- The first card, shown only once, says what Nikombela Newz is, credits Jornal da Noite on STV with a link, and shows the two gestures (sideways = next, up = read everything).

## 7. States and edge cases

- Any list in the data can be empty, and any nullable field can be null. Cards and the dig-in view must look right with the minimum data (headline, `in_brief`, one place).
- Editions have 10–20 stories, sometimes fewer for a second programme.
- No new edition yet today: open the last edition; if it is finished, show its end card with "Próxima edição: …".
- Offline: editions already loaded work. A day not loaded says so, in plain words.
- First visit ever: no *Enquanto esteve fora*; the about card (6.8) comes first.
- A story the pipeline could not process: notice in the day overview (6.4).

## 8. Accessibility

- Every gesture has a button, and a keyboard equivalent on a laptop.
- Respect "reduce motion": card changes without large movement.
- Real headings in the dig-in view, good contrast, readable sizes.
- Light and dark modes.
- Maps and big numbers have a text equivalent for screen readers (the caption and the place names).

## 9. Data changes this experience needs

These are pipeline changes. They call paid models, so the owner runs them.

1. **Hook per story** (agreed): the digest step chooses one hook for each story:
   `hook: { kind: "number" | "change" | "quote" | "place", big: string, caption: string, points?: { place: string, label?: string }[] }`. For `change`, `big` is "before → after" (for example "500 → 650 MT"). When no good hook exists, `kind` is "place". The current `numbers[]` are sentences and cannot become a hook safely without this step.
   Designer's call: for weather stories the hook is always `place`, and `points` holds each city with its temperatures (for example `{ place: "Tete", label: "40°" }`). The same step writes them, so the app never reads values out of sentences.
2. **Places on a map** (designer's call): a pipeline step resolves each place in `where[]` to a location (city, province or country), with a hand-kept list of Mozambican places and coordinates first, and the model only for places not on the list. Places that are buildings or institutions map to their city (for example "Assembleia da República" → Maputo). A place outside Mozambique shows on a small map of Africa or the world (for example Antalya, Turquia for COP31). The map base must come from a public-domain source (for example Natural Earth).
3. **Thread identity:** *Enquanto esteve fora* must know which stories on different days are the same thread. The `timeline[].story_ref` links give the chain; the app or the pipeline must turn it into a thread id.
4. **What changed across missed days:** `what_changed` only compares with the previous coverage. Two options, builder to propose: show the `what_changed` of each missed day in sequence on the thread card, or generate one summary for the gap.
5. **Story importance:** no importance field exists. Broadcast order is the substitute for now (the first stories are usually the most important).

**Existing editions** (owner's decision): the owner runs the new steps once over the 17 existing editions (2026-10-28 to 2026-11-13). The app supports only the new data shape.

## 10. Left to the builder

- The front-end framework and how the app gets the digest data (static JSON files or an API).
- Animation details, inside the rules above.
- Exact thresholds (for example how many new stories per missed day).
- How the reader's state is stored on the device.
- Hosting and access during the private phase (owner's decision: decide in the implementation plan). Install and offline reading need HTTPS. This design has no login screen; if access control becomes necessary, it comes back to the design.

## 11. Next steps

1. Owner approves this document.
2. Impeccable direction round for the visual style ("Read" mode). It treats the swipe deck, the card anatomy and the hook types in this document as fixed. The old cream paper, serif and rust look is not binding, and impeccable treats it as a look to move away from.
3. Implementation plan, written after the visual direction is chosen. It covers the pipeline changes (section 9) and the app.
