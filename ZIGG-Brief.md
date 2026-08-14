# Zoomed Image Guessing Game — Build Brief (v0.2, base implementation)

**For:** an implementing agent.
**Time budget:** one long session (~7–9h). This is a foundation, not a product.
**Prime directive:** ship a playable solo loop and a playable table-multiplayer loop, with clean seams. Where this brief describes a future feature, define the interface and stop. Do not implement it.

*Changes from v0.1: local multiplayer moved into scope. Score is now a fold over an event log rather than a running total — see §11. That change also affects solo, so read §11 before writing any scoring code.*

---

## 1. The game

An image is shown at maximum zoom — a tiny crop, unrecognisable. It holds for 5 seconds, then the frame pulls back steadily until the whole image is visible. The player names the subject. Answering early is worth more than answering late.

That's the whole loop. Everything else is a knob on it.

---

## 2. Scope fences

**Build now:**
- Solo session: play an ordered list of stages, score, end screen.
- Local multiplayer: 2–8 players around one screen, shared spacebar buzzer, host adjudication, end-of-game score correction.
- Time-driven zoom-out reveal.
- Three guess formats: duo (2 buttons), carré (4 buttons), cash (free text).
- Word hints revealed on a timer.
- Pack editor: upload image, drag the start crop, set answers, reorder stages.
- Debug bar and pause.
- Dark theme, swappable via CSS variables.

**Define the interface, build nothing:**
- Filter/"spell" hints (blur, pixelate, desaturate as castable abilities).
- Geo layer (guess where the photo was taken).
- Timeline layer (guess the year).
- Phone buzzers — the `BuzzSource` seam in §10 is all that ships.

**Do not touch:**
- Any server, WebSocket, HTTP listener, room code, or QR join flow.
- Teams (a `teamId` field on Player, unread by anything).
- Accounts, leaderboards, persistence beyond the local browser.
- Card abilities, player-lock mechanics, elaborate animation.
- Drag-and-drop reordering (use up/down buttons), i18n, sound.

If you finish early, polish the editor and the zoom feel. Do not start a deferred item.

---

## 3. Stack

Vite + TypeScript, **zero runtime dependencies**. Plain DOM, no framework, no CSS framework. Rendering is a `transform` on an `<img>` inside an `overflow: hidden` container — that's the entire graphics engine.

Rationale: "lightweight" and "easy to theme" are explicit requirements, and the module boundaries below matter far more than any framework would. Don't add React for this.

Storage: IndexedDB for image blobs and packs (a ~30-line promise wrapper, not a library). localStorage is too small for images.

---

## 4. Architecture

Two rules carry the whole design:

1. **The reveal is a pure function of elapsed time.** No animation state, no incremental mutation. `frameAt(p)` returns what to draw. Pause is "stop advancing `t`". Reset is "`t = 0`". The debug scrubber is "set `t`".
2. **Score is a pure function of the event log.** Never increment a counter. Every resolution appends an immutable event; the scoreboard is a fold over that list. This is what makes §12's correction screen a fifteen-line feature instead of a redesign.

Both rules trade a little indirection for several features that then cost nothing. Hold the line on them.

```
src/
  core/
    types.ts        # all shared types, single source of truth
    clock.ts        # rAF loop, pausable elapsed time
    bus.ts          # tiny typed pub/sub
    session.ts      # stage progression, phase state machine
    log.ts          # event log: append, amend, remove, fold
  reveal/
    types.ts        # RevealStrategy interface
    zoom.ts         # IMPLEMENT
    pixelate.ts     # stub: throws "not implemented"
  guess/
    types.ts        # GuessMode interface
    duo.ts  carre.ts  cash.ts   # IMPLEMENT all three
    matcher.ts      # free-text answer normalisation
  buzz/
    types.ts        # BuzzSource interface
    keyboard.ts     # IMPLEMENT — spacebar
    network.ts      # stub only, for phones later
  hints/
    types.ts  word.ts   # IMPLEMENT
    filter.ts           # stub only
  scoring/
    types.ts  default.ts
  layers/
    types.ts        # GuessLayer — for geo/timeline. Registry ships empty.
  content/
    pack.ts         # schema + validation + import/export
    store.ts        # IndexedDB
  ui/
    stage.ts  controls.ts  hints.ts  debug.ts  result.ts
    lobby.ts  attribution.ts  adjudication.ts  scoreboard.ts  correction.ts
    theme/dark.css  tokens.css
  editor/
    editor.ts  cropper.ts
  main.ts
```

Nothing in `core/` may import from `ui/`, `editor/`, `layers/`, or any concrete strategy. Concrete strategies are injected at the composition root (`main.ts`). This is the only architectural rule that isn't negotiable — it's what lets the deferred features land later without a rewrite.

---

## 5. Data model

```ts
type Rect = { x: number; y: number; w: number; h: number }; // normalised 0–1

type Stage = {
  id: string;
  imageId: string;            // key into the blob store
  startCrop: Rect;            // the max-zoom framing
  revealDurationMs: number;   // default 30000
  answer: string;
  aliases: string[];          // extra accepted spellings for cash mode
  distractors: string[];      // need 3 to support carré; duo picks 1 at random
  hints: string[];            // up to 5, ordered easiest-last
  // reserved, written by the editor, unread by v1:
  coords?: { lat: number; lng: number };
  year?: number;
};

type Pack = { id: string; name: string; version: 1; stages: Stage[] };  // array order IS play order

type Player = {
  id: string;
  name: string;
  colorToken: string;         // CSS var name from the theme palette, e.g. '--player-3'
  teamId?: string;            // reserved, unread
};

type RulesConfig = {
  holdMs: number;             // 5000
  firstHintAtMs: number;      // 5000 from stage start
  hintIntervalMs: number;     // 10000
  maxHints: number;           // 5
  attemptsPerStage: number;   // 1 (solo only)
  hintPenalty: number;        // 0.1 — fraction of stage score per hint used
  easing: 'linear' | 'log';   // 'linear'
  // multiplayer:
  wrongBuzzPenalty: number;   // 100, flat, subtracted on a wrong buzz
  attributionTiming: 'before' | 'after';  // 'before' — see §10
};
```

Validate packs on import. A stage with fewer than 3 distractors is playable in duo but not carré — surface that in the editor rather than crashing at runtime.

---

## 6. Stage lifecycle

Solo:

```
IDLE → HOLD → REVEALING → RESOLVING → RESULT → (next stage | SESSION_END)
                  ↕ PAUSED
```

Multiplayer inserts a buzz cycle that the stage can pass through repeatedly:

```
HOLD → REVEALING ──buzz──→ ATTRIBUTING → ANSWERING → ADJUDICATING ─┬─ correct ─→ RESULT
          ↑                                                        │
          └──────────── incorrect: penalty + lock out ─────────────┘
```

- **HOLD** — `t ∈ [0, holdMs)`. Max zoom, frozen. Buzzing is allowed here; an instant buzz scores full value, which is the whole reward for recognising something immediately.
- **REVEALING** — `t ≥ holdMs`. Zoom pulls back; hints fire on schedule.
- **PAUSED** — freezes the clock from any phase and dims the stage. It must never leak time.

Reveal progress: `p = clamp01((t - holdMs) / revealDurationMs)`. When `p` hits 1 with nobody correct, the stage ends at zero. In multiplayer the stage also ends when every player is locked out — don't make a room watch a zoom nobody can answer.

---

## 7. Reveal

```ts
interface RevealStrategy {
  readonly id: string;
  frameAt(p: number, stage: Stage): RevealFrame;  // p ∈ [0,1], pure
}
type RevealFrame = { crop: Rect; filter?: string };  // filter = raw CSS filter value
```

`zoom.ts` interpolates `stage.startCrop` → `{x:0,y:0,w:1,h:1}`.

Render it as `transform: scale(s)` with `transform-origin` at the crop's centre, on an image set to `object-fit: contain` inside a clipping container. `s = 1 / crop.w` (assuming the crop matches the container aspect — clamp the crop to the container aspect in the editor so this holds).

**One catch worth handling now:** linearly interpolating `s` looks wrong. The zoom appears to rocket away at the start and crawl at the end, because perceived zoom is logarithmic. Ship `linear` as the default since it's what was asked for, but implement `easing` so `log` is `s = s0 ** (1 - p)` — a two-line branch. Try both; the log one almost certainly feels like what "linear speed" was meant to describe.

Respect `prefers-reduced-motion`: step the zoom in discrete jumps rather than continuously.

---

## 8. Guess modes

```ts
interface GuessMode {
  readonly id: 'duo' | 'carre' | 'cash';
  readonly basePoints: number;                       // 1 | 2 | 5
  buildPrompt(stage: Stage): GuessPrompt;            // options, shuffled — or a text input
  evaluate(input: string, stage: Stage): boolean;
}
```

Duo = answer + 1 random distractor, 1 pt. Carré = answer + 3 distractors, 2 pts. Cash = free text, 5 pts.

`matcher.ts` handles cash: lowercase, strip accents and punctuation, collapse whitespace, drop leading articles, check against `answer` + `aliases`, then allow a Levenshtein distance of 1 for inputs over 5 characters. ~30 lines. Don't reach for a fuzzy-match library.

In solo the player picks the mode per stage, before the hold ends — that's what makes the difficulty ladder a real decision. **In multiplayer the mode is fixed to cash and the player answers out loud**, so `evaluate()` is bypassed entirely in favour of host adjudication (§10). Duo and carré don't work with a shared buzzer anyway: buzzing then reading two on-screen options is a free coin flip.

---

## 9. Scoring

```ts
interface ScoringRule {
  score(ctx: { basePoints: number; progress: number; hintsUsed: number; correct: boolean }): number;
}
```

Default: `correct ? round(basePoints * (1 - progress) * (1 - hintsUsed * hintPenalty) * 100) : 0`.

So an instant cash answer is 500 and a last-second one is near zero. This is the whole risk/reward axis of the game — keep it swappable but get the default feeling right. Wrong answers cost nothing in solo; in multiplayer they cost `wrongBuzzPenalty`, because with a shared buzzer a free wrong guess is a dominant strategy.

---

## 10. Local multiplayer

2–8 players around one screen. Everyone plays every stage, so the round count needs no division by player count and a nine-stage pack is nine stages for everybody.

**Lobby.** Add players by name; auto-assign each a colour from the theme's player palette. Persist the roster in IndexedDB so a group doesn't retype it every session.

**Buzzing.** One shared spacebar. First press freezes the clock and claims the stage. Everything downstream is host-operated — the person at the keyboard drives, exactly like a pub quiz.

```ts
interface BuzzSource {
  start(onBuzz: (e: BuzzEvent) => void): void;
  stop(): void;
}
type BuzzEvent = {
  timestamp: number;
  source: 'keyboard' | 'network';
  playerId?: string;   // absent = ask who it was; present = skip attribution
};
```

That optional `playerId` is the entire phone-mode seam. Keyboard buzzes arrive anonymous and go through the attribution picker; a future network source would arrive already identified and skip straight to answering. `session.ts` never learns which it is. Ten minutes now, and phones become a transport, not a rewrite.

**Attribution.** A picker of large player buttons, each in their colour, selectable by mouse or by number key 1–8. Players already locked out on this stage are greyed and unselectable.

Default `attributionTiming: 'before'` — pick who buzzed, *then* they answer. Attributing afterwards is faster in the happy path but creates a claim problem: once an answer turns out to be right, more than one person is willing to have been the buzzer. Committing before the outcome is known removes the argument. Keep `'after'` as a config option; a group that trusts itself will prefer it.

**Adjudication.** The buzzing player says the answer out loud. The host presses **Correct** or **Incorrect**. No typing, no answer matching, no arguments about synonyms — a human is already in the loop and is better at this than `matcher.ts`. Bind these to two obvious keys as well as buttons.

- **Correct** → append a scoring event at the progress the buzz froze at, show the result, next stage.
- **Incorrect** → append a penalty event, lock that player out for the rest of this stage, resume the clock for everyone else.

Show the full answer on the result screen, plus who scored and how much. Show a compact scoreboard between stages so the room can see the race.

---

## 11. The event log

Session state is an append-only list. The scoreboard is `fold(events)`. Nothing anywhere increments a total.

```ts
type ScoreEvent = {
  id: string;
  stageId: string;
  playerId: string;           // in solo, a single synthetic player
  verdict: 'correct' | 'incorrect';
  progress: number;           // reveal progress at buzz time
  hintsUsed: number;
  points: number;             // derived at append time, recomputed on amend
  note?: string;              // set by manual corrections
};
```

Recompute `points` from the ScoringRule whenever an event is appended or amended — never store a number the rule can no longer explain. Solo uses the same log with one player, so both modes share the scoreboard, the correction screen, and the end-of-game code.

---

## 12. Correction stage

After the last stage, before the final scoreboard: a review screen listing every event in play order, with the live scoreboard beside it updating as you edit.

Per row: reassign the player (dropdown — this is the common mistake, the right answer credited to the wrong person), flip the verdict, or delete the event. Plus an "add adjustment" row for anything the log can't express: a player, a signed point value, and a note.

Every edit re-folds the log. Because points are derived, flipping a verdict recomputes the right value automatically instead of asking the host to do arithmetic under social pressure.

Then **Finalise** → final scoreboard, with the podium and each player's per-stage breakdown.

---

## 13. Deferred layers (interface only)

Geo and timeline are the same shape: an extra sub-round after the image is named, scored independently.

```ts
interface GuessLayer {
  readonly id: string;
  appliesTo(stage: Stage): boolean;         // e.g. stage.coords != null
  mount(el: HTMLElement, stage: Stage): Promise<LayerResult>;
}
```

`session.ts` consults an injected layer registry after a stage resolves and awaits each applicable layer before advancing. **The registry ships empty.** The only v1 obligation is that the editor writes `coords` and `year` so packs authored today aren't worthless when those layers arrive.

Filter hints get the same treatment — `filter.ts` holds this and nothing else:

```ts
interface FilterHint {
  id: string; label: string; cost: number;
  apply(frame: RevealFrame): RevealFrame;   // composes a CSS filter onto the frame
}
```

which is why `RevealFrame.filter` exists in v1 despite being unused. Do not build the ability system, casting UI, cooldowns, or costs.

---

## 14. Hints

Word hints only. Up to `maxHints`, first at `firstHintAtMs`, then every `hintIntervalMs`. They stack down the side of the stage and stay visible.

**Open question — decide and note your choice in the README:** do hints appear automatically on the timer, or does the timer merely *unlock* a hint someone must spend? Automatic is simpler and matches "display while the image is zoomed out"; spending makes `hintPenalty` meaningful. Default to automatic-with-penalty; the interface supports both. In multiplayer, automatic is clearly right — a shared hint the whole room sees, with everyone's potential score dropping together.

---

## 15. Editor

A separate route (`?editor` is fine). Rough but functional beats pretty.

- Upload an image → store the blob, show it.
- Drag a rectangle over it to set `startCrop`, constrained to the stage container's aspect. Show a live preview of what the player sees at max zoom — this is the one editor feature that must be good, because authoring is guesswork without it.
- Fields: answer, aliases, 3 distractors, up to 5 hints, reveal duration, optional lat/lng and year (plain number inputs — no map picker).
- Stage list with up/down reordering and delete.
- Export pack as JSON (images base64-inlined; warn above ~10 MB). Import the same.
- Ship one seed pack of 5–8 stages so the game is playable on first load.

---

## 16. Debug bar

Hidden behind a toggle, always available in dev:

`Show full image` (hold to peek, restores on release) · `Reset stage` · `Reset session` · `Pause` · `Skip stage` · `Reveal progress scrubber` · `Force buzz` · `Settings`

The scrubber is nearly free given a pure `frameAt(p)`, and it's the fastest way to tune reveal timing. Build it.

---

## 17. Theming

Dark by default. Every colour, radius, spacing step, and font lives as a CSS custom property in `tokens.css`, scoped to `[data-theme]`. A theme is one file that redefines the token block — nothing more. **No hardcoded colour may appear in any component CSS.** That constraint is the whole feature; enforce it while writing, because retrofitting it is miserable.

The palette needs 8 distinguishable player colours as tokens (`--player-1` … `--player-8`), readable on the dark background and distinguishable to common colour-vision deficiencies — pair each with its player number everywhere it appears rather than relying on hue alone.

Keep the chrome quiet. The image is the interface — it should own the screen, with controls sitting at the edges and receding while the reveal is running. Resist decorating this. Avoid the default "near-black background, one acid-green accent" look; pick a palette with an actual point of view and justify it in one line in the README.

Quality floor, unannounced: responsive to mobile width, visible keyboard focus, reduced motion respected, everything operable by keyboard. Multiplayer is keyboard-first by nature — the host should be able to run an entire game without touching the mouse.

---

## 18. Build order

1. Types, clock, bus, event log, IndexedDB store. Hardcode one stage. *(60m)*
2. Zoom reveal + stage renderer. A crop that pulls back correctly is the riskiest piece — get it working before anything else. *(60m)*
3. Session state machine, phases, hold, timeout. *(45m)*
4. Solo: guess modes + matcher + scoring + result screen. *(60m)*
5. Word hints. *(20m)*
6. Debug bar. *(20m)*
7. Multiplayer: lobby, `BuzzSource`, attribution picker, adjudication, lockout, between-stage scoreboard. *(90m)*
8. Correction screen + final scoreboard. *(45m)*
9. Editor + seed pack + export/import. *(75m)*
10. Theme tokens, dark theme, player palette, responsive pass. *(45m)*

Steps 1–6 must be solid before starting 7; multiplayer is a layer over a working stage loop, and debugging both at once is miserable. If time runs short, cut the editor to upload + crop + answers and skip export.

---

## 19. Done means

- A full solo session is playable start to finish from the seed pack, in all three guess modes.
- Four people can play a full multiplayer game from one keyboard: buzz, attribute, adjudicate, penalise, lock out, and reach a final scoreboard.
- The correction screen can reassign a mis-credited answer and every downstream total updates correctly.
- Pause, reset, and the debug scrubber work from any phase without desyncing the clock.
- Someone can author a new stage in the editor and play it without touching code.
- A new theme can be added by writing one CSS file and nothing else.
- Adding a filter hint, a new reveal strategy, a geo layer, or a network buzz source requires no edit to anything in `core/`.

Write a short README covering: how to run, the open questions above and what you chose, and where the deferred features plug in.