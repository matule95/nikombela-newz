---
name: Nikombela Newz
description: The evening's Jornal da Noite as a calm, finishable reading list, in Geist on a black bar, light grey ground and white groups.
colors:
  bar-black: "#000000"
  signal-yellow: "#FFC800"
  on-yellow: "#111214"
  ground: "#F1F2F4"
  surface: "#FFFFFF"
  raise: "#E8EAED"
  hover: "#F7F8F9"
  press: "#ECEEF1"
  text: "#111214"
  text2: "#3A3E45"
  meta: "#5F646D"
  line: "#E1E3E7"
  line2: "#C9CCD2"
  act-hover: "#2B2D31"
  warn-wash: "#FFF7D9"
  warn-line: "#F0D46A"
  bar-ink2: "#C9C9C9"
  bar-ink3: "#9A9A9A"
  bar-hover: "#1F1F21"
  ground-dark: "#0B0B0C"
  surface-dark: "#161617"
  raise-dark: "#232427"
  hover-dark: "#1C1D1F"
  press-dark: "#27282B"
  text-dark: "#F2F2F3"
  text2-dark: "#B9BBC0"
  meta-dark: "#8D9098"
  line-dark: "#27282B"
  line2-dark: "#3A3B3F"
  pill-on-dark: "#2C2D31"
  pill-on-line-dark: "#4A4B50"
  warn-wash-dark: "#211B07"
  warn-line-dark: "#4A3C0E"
  bar-line-dark: "#1E1F22"
typography:
  display:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.035em"
  display-wide:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  wordmark:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.035em"
  lead:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.52
    letterSpacing: "-0.008em"
  row-title:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
  body-sm:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  button:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.2
  label:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1
  meta:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  caption:
    fontFamily: "Geist, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.3
  numeric:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontFeature: "\"tnum\" 1"
rounded:
  track: "3px"
  mark: "4px"
  sm: "10px"
  md: "12px"
  lg: "14px"
  xl: "16px"
  full: "999px"
spacing:
  gutter: "16px"
  gutter-wide: "24px"
  row-y: "12px"
  row-x: "16px"
  block: "22px"
  group: "24px"
  section: "28px"
  bar: "56px"
  target: "44px"
components:
  top-bar:
    backgroundColor: "{colors.bar-black}"
    textColor: "{colors.surface}"
    height: "{spacing.bar}"
  wordmark-mark:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.on-yellow}"
    typography: "{typography.wordmark}"
    rounded: "{rounded.mark}"
    padding: "3px 6px 4px"
  reading-line:
    backgroundColor: "{colors.signal-yellow}"
    height: "3px"
  button-primary:
    backgroundColor: "{colors.text}"
    textColor: "{colors.surface}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.act-hover}"
  button-primary-dark:
    backgroundColor: "{colors.text-dark}"
    textColor: "{colors.ground-dark}"
  button-primary-dark-hover:
    backgroundColor: "{colors.surface}"
  button-secondary:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "48px"
  button-secondary-hover:
    backgroundColor: "{colors.press}"
  button-small:
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "40px"
  button-next:
    backgroundColor: "{colors.text}"
    textColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "9px 16px 9px 18px"
    height: "60px"
    width: "100%"
  section-pill:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 15px"
    height: "40px"
  section-pill-current:
    backgroundColor: "{colors.text}"
    textColor: "{colors.surface}"
  section-pill-current-dark:
    backgroundColor: "{colors.pill-on-dark}"
    textColor: "{colors.text-dark}"
  badge:
    backgroundColor: "{colors.raise}"
    textColor: "{colors.text2}"
    rounded: "{rounded.full}"
    padding: "0 10px 0 8px"
    height: "26px"
  badge-dispute:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.on-yellow}"
    rounded: "{rounded.full}"
    padding: "0 10px 0 8px"
    height: "26px"
  list-group:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
  list-row:
    typography: "{typography.row-title}"
    padding: "12px 10px 12px 16px"
  list-row-hover:
    backgroundColor: "{colors.hover}"
  callout:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "14px 16px 6px"
  callout-dispute:
    backgroundColor: "{colors.warn-wash}"
    rounded: "{rounded.lg}"
    padding: "14px 16px 6px"
  callout-dispute-head:
    backgroundColor: "{colors.signal-yellow}"
    textColor: "{colors.on-yellow}"
    rounded: "{rounded.full}"
    padding: "0 11px 0 9px"
    height: "28px"
  progress-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "12px 14px 14px 16px"
  progress-track:
    backgroundColor: "{colors.raise}"
    rounded: "{rounded.track}"
    height: "6px"
---

# Design System: Nikombela Newz

## Overview

**Creative North Star: "The Finishable Evening List"**

Each evening's broadcast becomes a short list that the reader can finish. The interface is a calm reading app. It uses large clear titles, inset grouped lists, plain labels in sentence case, and one obvious next action on each screen. The app has no images. Text, grey tones and space carry the full design.

The frame is fixed and quiet. A black bar is always at the top, in light mode and in dark mode. Below it, a light grey ground holds white groups. In dark mode, a near-black ground holds dark grey groups. Ink is the colour of action. Yellow is a signal. It marks the brand, the disputed facts, the reading position and the four story section titles, and nothing more.

The colour mode follows the phone setting. A button in the bar cycles the mode: automatic, light, dark. The density is that of a premium phone app: 44px targets, 17px body text, and hairlines inside groups instead of boxes around each story.

**Key Characteristics:**
- Black 56px bar in both modes, with the wordmark "Nikombela" and "Newz" on a yellow block.
- Geist for all words. Geist Mono only for numbers.
- Inset grouped lists with inset hairlines and chevrons. No card for each story.
- One solid ink action on each screen. Other actions are raised grey.
- Yellow (`signal-yellow`) only for the mark, disputes, the reading line, selection, and focus where ink cannot show.
- Flat surfaces. No shadows on content.

## Colors

The palette is black, white, cool greys and one yellow signal. Light and dark modes use the same roles.

### Primary
- **Signal Yellow** (`signal-yellow`): the "Newz" mark block, the dispute badge, the "Em disputa" callout head, the 3px reading line on the story page, the four story section titles ("Porque importa", "O que mudou", "Pontos-chave", "O que vem a seguir"), and the text selection. In dark mode and on the black bar, it is also the focus ring colour. Text on yellow is always `on-yellow`, in both modes.
- **Dispute Wash** (`warn-wash`, `warn-line`; dark `warn-wash-dark`, `warn-line-dark`): the tinted ground and the 1px full border of the "Em disputa" callout. Use them only on that callout.

### Neutral
- **Bar Black** (`bar-black`): the top bar in both modes. The browser theme colour is also black. Bar text is white (`surface`), the icon buttons are `bar-ink2`, the position "3 de 14" is `bar-ink3`, and the hover is `bar-hover`. In dark mode the bar has a 1px `bar-line-dark` bottom edge.
- **Ink** (`text`; dark `text-dark`): titles and body text. It is also the action colour: primary buttons, the current section pill in light mode, and the progress fill. Primary hover is `act-hover` in light mode and pure white in dark mode.
- **Secondary Text** (`text2`; dark `text2-dark`): summaries, lists inside callouts, details text, and titles of read stories.
- **Meta Grey** (`meta`; dark `meta-dark`): bylines, counts, credits, chevrons, and summaries of read stories.
- **Ground** (`ground`; dark `ground-dark`): the page, the sticky section bar, and the next-story dock.
- **Surface** (`surface`; dark `surface-dark`): grouped lists, the opening story, the progress card, callouts and the end block.
- **Raise** (`raise`; dark `raise-dark`): secondary buttons, neutral badges, the progress track and count chips. Press is `press` (dark `press-dark`). Row hover is `hover` (dark `hover-dark`).
- **Hairlines** (`line`, `line2`; dark `line-dark`, `line2-dark`): `line` divides rows and the dock. `line2` is the stronger edge for the away banner, the select field, and link underlines.
- **Dark Current Pill** (`pill-on-dark`, `pill-on-line-dark`): in dark mode the current section pill is raised grey, not ink.

### Named Rules
**The Signal Rule.** Yellow marks the brand, a disputed fact, the reading position, or one of the four story section titles. Do not use yellow for decoration, for links, or for a general emphasis.

**The Section Title Rule.** The four story sections ("Porque importa", "O que mudou", "Pontos-chave", "O que vem a seguir") have a 19px bold title, not an inline bold label. In dark mode, the title text is yellow (`label-ink` #FFC800). In light mode, yellow text on white is not readable, so the title text is ink and a yellow marker band sits behind its lower half (`label-mark`). Other headings, such as "Mais detalhes", stay in the text colour. (Owner request, 2026-12-17.)

**The One Ink Rule.** Each screen has one solid ink action. When a second action is necessary, make it raised grey. When the away banner shows, its "Ver o essencial" is the ink action and "Continuar onde parou" becomes grey.

**The Black Bar Rule.** The top bar is black in both modes. Do not tint it and do not make it translucent.

## Typography

**Body Font:** Geist (with system-ui, -apple-system, Segoe UI, Roboto, sans-serif)
**Numeric Font:** Geist Mono (with ui-monospace, SFMono-Regular, Menlo, monospace)

**Character:** Geist is a neutral, precise sans. It reads well at 17px on a phone. Geist Mono adds a small technical note to numbers only. Both fonts are self-hosted variable files under the OFL.

### Hierarchy
- **Display** (700, 28px, 1.12; 34px at 48rem and wider; letter-spacing -0.035em): the day title ("Quarta-feira, 17 de Dezembro") and the story title. The story title uses line-height 1.16.
- **Headline** (700, 22px, 1.2; letter-spacing -0.025em): section heads, the opening story title (28px at 48rem and wider), and the end block ("Está em dia.").
- **Title** (700, 19px, 1.25; letter-spacing -0.02em): "Pontos-chave" and "Mais detalhes" on the story page.
- **Lead** (400, 19px, 1.52): the summary under the story title. The quote in "Citação" also uses 19px.
- **Row title** (600, 17px, 1.3; letter-spacing -0.015em): story titles in rows, and the reference row labels.
- **Body** (400, 17px, 1.6): the default text. The Smart Brevity paragraphs use line-height 1.62. The lead-in ("Porque importa:") is bold 700.
- **Body small** (400, 16px, 1.45 to 1.6): row summaries, callout lists, and the text inside reference rows.
- **Button** (600, 16px, 1.2) and **Label** (600, 15px, 1): buttons, small buttons, pills, and the "Edições" bar button.
- **Meta** (400, 15px, 1.5): the day subtitle, the byline, the credit, and roles of people.
- **Caption** (400, 13px, 1.3): the "Lida" mark, "Desde 27 Nov", counts, the dock label "Próxima". Badges use 600 at 13px.

The scale has eight steps only: 13, 15, 16, 17, 19, 22, 28, 34px. The weights are 400, 600 and 700 only.

### Named Rules
**The Numbers-Only Mono Rule.** Use Geist Mono only for numbers: counts, positions, dates, minutes, and the count chips. Set them with tabular numbers. Do not set words, labels or bylines in mono. Do not set mono in upper case.

**The Kept-Together Rule.** A number with its unit is one unit. Join it with non-breaking spaces, and tighten the mono space with word-spacing -0.3em so "27 Nov" stays together. Separate meta items with a "·" dot with a 0.3em margin each side. Put a line-break opportunity (`<wbr>`) before the dot, never after it.

**The Sentence Case Rule.** Write all labels in sentence case. Do not use letter-spaced capitals.

## Layout

The app is one column at all widths. The content column is 42rem maximum on phones and 44rem maximum at 48rem and wider. The bar contents align to the same column. The side gutter is 16px, and 24px at 48rem and wider. The page ends with 48px of space (64px when wide).

The day page reads from top to bottom: the day title, the meta line ("Jornal da Noite · STV · 14 histórias · 2 min"), the progress card, the away banner when necessary, the sticky section pills, the opening story, the section groups, and the end block.

The story page has a fixed order. Keep it:
1. Title.
2. Byline: section, date, reading time ("8 min de leitura").
3. Lead.
4. "Em disputa" callout.
5. "A verificar" callout.
6. "Porque importa:".
7. "O que mudou:" (developing stories only).
8. "Pontos-chave".
9. "O que vem a seguir:".
10. "Mais detalhes": closed reference rows.
11. The credit with the link to STV Play.

The reason comes before the change on purpose (Axios Smart Brevity). The story page keeps 150px of bottom space so the dock does not cover the credit.

The spacing rhythm is small and regular. Rows use 12px top and bottom, 16px left. Blocks on the story page are 22px apart. Groups are 24px apart. Larger breaks ("Pontos-chave", the end block, the credit) use 28px. All targets are 44px or more. Buttons are 48px; small buttons, pills and pill rows are 40px. The scroll padding at the top is 120px, so a section jump clears the bar and the pills.

## Elevation & Depth

The system is flat. Content has no shadows. Depth comes from tone only: white groups on a grey ground (dark grey on near-black in dark mode), raised grey for secondary controls, and the black bar above all. Sticky and fixed layers (the bar, the section pills, the dock) use the ground colour or black with a hairline edge, not a shadow.

### Named Rules
**The Tone-Not-Shadow Rule.** Show a layer with a change of tone or a 1px hairline. Do not add a box shadow, a blur, or a glass effect.

## Shapes

Corners are soft and consistent. Groups, callouts, the progress card and the dock button have 14px corners. The opening story and the end block have 16px corners. Buttons and the bar hover areas have 12px corners; small buttons have 10px. Pills, badges, count chips and the dispute head are fully round. The "Newz" mark has a 4px corner. The progress track has 3px. The focus ring is 2px with a 2px offset and a 6px corner.

Hairlines inside groups are inset: they start 16px from the left edge and run to the right edge. Icons are one stroke family: 20px grid, stroke 1.75, round caps and joins, inline SVG.

## Components

### Buttons
Clear and solid. Each action is visible without hover.
- **Shape:** 12px corners, 48px height, 0 18px padding, 600 16px label.
- **Primary:** ink background with white text in light mode; `text-dark` with `ground-dark` text in dark mode. Hover goes one step lighter (`act-hover`, or white in dark).
- **Secondary:** raised grey with ink text. Hover goes to `press`.
- **Small:** 40px height, 10px corners, 15px label. Used for "Continuar onde parou" and "Ver o essencial".
- **Transitions:** background and colour, 160ms, `cubic-bezier(.16,1,.3,1)`.

### Section pills
- **Style:** a horizontal row that sticks under the bar at 57px. The row scrolls sideways without a visible scrollbar. Each pill is white with a `line` border, 40px high, with a mono count in `meta` at 13px.
- **State:** the current pill is ink with white text in light mode and `pill-on-dark` grey in dark mode. The current pill scrolls into view.

### Badges and meta
- **Neutral badge:** raised grey, `text2`, 26px high, fully round, with a 15px icon ("1 nota a verificar").
- **Dispute badge:** yellow with `on-yellow` text and a warning icon ("2 factos em disputa").
- **Meta items:** 13px `meta` text with an icon. "Lida" has an ink check icon.

### Inset grouped lists
- **Corner Style:** 14px, clipped.
- **Background:** `surface`.
- **Border:** none outside. Inset 1px `line` hairlines between rows.
- **Rows:** title (17px, 600), summary (16px, `text2`), meta, and a chevron in `meta` on the right. Hover is `hover`, press is `press`.
- **Read state:** a read story keeps its place. Its title becomes `text2`, its summary becomes `meta`, and its meta shows "Lida" with a check.

### Opening story
One white surface with 16px corners: headline, summary, meta, and a raised grey "Ler a história" action. On hover the surface goes to `hover` and the action becomes ink. A read opener dims its title to `text2`.

### Progress card
A white card with 14px corners. It shows "n de 14 vistas" (numbers in mono) and a 6px raised track. The ink fill grows with `transform: scaleX`, 400ms, `cubic-bezier(.16,1,.3,1)`. A story counts as seen when 85% of its summary is on screen.

### Callouts
- **"A verificar":** a white surface, 14px corners, a 700 15px head with an info icon, and a 16px list.
- **"Em disputa":** the `warn-wash` ground with a 1px `warn-line` border. The head is a fully round yellow label, 28px high, with a warning icon.

### Reference rows ("Mais detalhes")
Native `<details>` rows inside one grouped list, closed by default. Each summary is 54px high, 600 17px, with a mono count chip and a chevron that turns 90 degrees when open (220ms). Order: Quem, Citação, Números, Contexto, Cronologia, Relacionadas, Nesta edição, Da web, Onde, Fontes. Links in the rows have a 1px `line2` underline that turns ink on hover.

### Navigation
- **Top bar:** black, 56px, sticky. The left side holds the wordmark on today's page, or a back link ("Hoje", or a short date). The right side holds the "Edições" text button or the story position ("3 de 14" in mono), then the theme button. Hover areas are `bar-hover` with 10px to 12px corners. Focus on the bar is yellow.
- **Reading line:** on story pages only, a 3px yellow line on the bottom edge of the bar. It follows the scroll position with `transform: scaleX`.
- **Keyboard:** on a story, j opens the next story, k the previous one, Esc goes back to the day.

### Next-story dock
A fixed dock at the bottom of each story page. It has the ground colour, a `line` top edge, and space for the safe area. It holds one full-width ink button, 60px high, with 14px corners. The button shows a 13px label ("Próxima · 4 de 14") at 80% opacity, and the next title at 600 16px, clamped to two lines, with an arrow. On the last story it reads "Fim da edição" and "Voltar à lista do dia".

### End block
A white block with 16px corners, centred. It has a 52px round raised check, a headline ("Está em dia."), a 16px line of 32ch maximum, and the edition actions.

### Away banner
A white block with a 1px `line2` border and 14px corners. It shows "Esteve fora 3 dias", one line of help, and a small ink "Ver o essencial" button.

## Do's and Don'ts

### Do:
- **Do** keep the top bar black (`bar-black`) and 56px high in both modes.
- **Do** follow the phone colour mode by default, and let the bar button cycle automático, claro, escuro.
- **Do** keep one solid ink action on each screen; make every other action raised grey.
- **Do** use yellow (`signal-yellow`) only for the "Newz" mark, dispute badges, the "Em disputa" head, the reading line, selection, and focus on dark grounds.
- **Do** set numbers in Geist Mono with tabular numbers, and words in Geist.
- **Do** use only the sizes 13, 15, 16, 17, 19, 22, 28 and 34px, and only the weights 400, 600 and 700.
- **Do** put stories in inset grouped lists with inset hairlines and chevrons.
- **Do** mark read stories with "Lida" and dimmed text; keep them in place.
- **Do** keep reference material in closed `<details>` rows.
- **Do** keep the STV credit and link at the end of each story.
- **Do** make every target 44px or more.
- **Do** animate only with `transform` and colour, and turn transitions off for reduced motion.

### Don't:
- **Don't** put a kicker or eyebrow label above a title.
- **Don't** put a card inside a card, or give each story its own card.
- **Don't** use a coloured side stripe on a list, a callout or a row.
- **Don't** use gradient text.
- **Don't** use shadows on content, hard offset shadows, or glass and blur effects.
- **Don't** use mono as a costume: no mono words, no mono labels, no upper-case mono.
- **Don't** use letter-spaced capitals for labels.
- **Don't** use yellow for links, decoration or general emphasis.
- **Don't** add images or illustrations; text carries the design.
