# ZIGG — Zoomed Image Guessing Game

An image opens at maximum zoom — a tiny crop, unrecognisable. It holds for five
seconds, then the frame pulls back until the whole picture is visible. Name the
subject. Answering early is worth more than answering late.

A pack can also contain a **sticker round**: the photograph is shown whole with
every face covered, and each name you type peels one sticker off. Name them all
— untimed by default, or against a clock if the author sets one. Solo only for
now — see below.

Solo and around-one-screen multiplayer both work end to end. Vite + TypeScript,
**zero runtime dependencies**: plain DOM, no framework, no CSS framework, and a
graphics engine that is one `transform` on an `<img>`.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm test           # 81 checks: reveal geometry, matcher, scoring, event log, state machine, pack import
npm run build      # typecheck + production build
```

The pack editor is at `?editor`, or via **Pack editor** on the home screen.

On first load the app draws seven "photographs" in code and rasterises them to
JPEG, so there is something to play before you have authored anything.

---

## The two rules everything hangs off

**The reveal is a pure function of elapsed time.** `frameAt(p)` returns what to
draw and nothing else. Pause is "stop advancing `t`", reset is "`t = 0`", the
debug scrubber is "set `t`". There is no animation state to desync.

**Score is a pure function of the event log.** Nothing increments a total. Every
resolution appends an immutable event and the scoreboard is `fold(events)`. That
is why the correction screen is a small file rather than a redesign: reassigning
a player or flipping a verdict re-folds and recomputes, so nobody does
arithmetic under social pressure.

`core/` imports no UI, no editor, no `layers/`, and no concrete strategy. Every
strategy is chosen in `src/main.ts` and injected downward.

---

## The open questions, and what I chose

**Cash only, for now.** Duo and carré are built, tested and still in the
registry — they are just not on the menu, because a two-option guess after a
buzz is a coin flip and the ladder was the only thing making solo differ from
multiplayer. `guessModeList` in `guess/index.ts` is the whole switch: put them
back in that array and the ladder returns, because the controls hide it on
their own whenever there is only one mode to offer. Stages keep their
distractors so no authored pack is devalued.

**The debug bar is gone; its useful half is now the interface.** Peek, pause,
step back, step forward and restart-this-round are things a host reaches for in
front of a room, so they are icons under the progress bar rather than a panel
behind a toggle. Force-buzz was a developer affordance and went with it. Reset
session and Quit moved into Settings — both are one click from throwing a game
away, and the transport gets pressed mid-round — and Settings took the
top-right slot the Menu button had, since Menu *was* quit.

**The progress bar and the scrubber are one control.** A `range` input rather
than a styled div, so dragging, arrow keys and screen-reader semantics all come
free; the track is painted from `--p`. It runs on *elapsed* time rather than
`progress`, so the hold is part of the track and you can scrub back into it —
`data-phase` keeps the two legible, grey while holding and amber once
revealing. Dragging pauses the clock and releasing resumes it, or the thumb
walks out from under the pointer.

Stepping between rounds clears the destination stage's events on the way in.
Entering a stage always restarts its clock at zero, so it is always a replay,
and leaving the old events in place would score it twice. `resetStage` is now
just `goToStage(currentIndex)`.

**Play and the editor are a loop, not a round trip through the menu.** The
pencil in the transport parks the game and opens the editor on the stage you
were playing; "Back to the round" returns you to it. The `Session` itself can't
survive the trip — the pack is rewritten underneath it and it holds stages by
reference — so `suspendIntoEditor` in `main.ts` captures what a game actually
*is* (who is playing, where they were, and the event log the scoreboard folds)
and rebuilds against the reloaded pack on the way back.

You return to **whichever stage is open in the editor**, not the one you
arrived on — flipping to another stage to fix it and pressing Back should drop
you into that round ready to test it, which is the whole point of the loop.
Switching packs while in there works too; the scores don't come along, because
they belong to stage ids in the pack you left.

The stage you land on replays from zero with its own old events dropped, so
testing a fix can't score it twice; every other stage keeps its score. Browser
Back does the same thing as the button, and the editor flushes its debounced
auto-save before leaving — otherwise the last edit before clicking would be the
one that silently didn't apply.

**Pause draws nothing on the photograph.** The word used to sit across the
middle of the image, which hid the thing the host had paused in order to look
at. The play icon turning amber is the indicator.

**And a paused reveal still takes an answer.** Pause exists to stop the frame
so it can be studied, and the natural thing to do once you have studied it is
say what it is. Refusing meant typing, pressing Enter, and watching nothing
happen at all — which reads as a broken input rather than as a rule. The clock
is stopped, so `progress` is frozen where the pause landed and the answer
scores there; in solo that is between a player and their conscience. Buzzing
stays refused while paused, because claiming the buzzer during a host's
timeout is not the same kind of act as typing your own answer.

`resolve()` clears the pause flag on the way out, so a stage answered while
paused arrives at the result in a settled state — otherwise the transport
claims to be paused with the clock long stopped, and `P` on the countdown
resumes instead of holding.

**Hints: automatic, with a penalty.** The timer reveals them; each one costs 10%
of the stage. It matches "display while the image is zoomed out", and in
multiplayer it is clearly right — one shared hint the whole room sees, with
everyone's ceiling dropping together. The interface supports both, and
`HintStrategy.mode` flips to `spend` from the debug bar's Settings, at which
point the timer only *unlocks* a hint and someone has to pay for it.

Worth knowing: the brief's defaults put `firstHintAtMs` (5000) exactly on
`holdMs` (5000), so the first hint lands on the same frame the reveal starts.
That is as specified, and it is one number in Settings if you want a hint-free
window.

**Zoom easing: `linear` ships as the default, `log` is implemented.** Play both
from Settings. Linear interpolates the crop rectangle, which rockets away in the
first second and crawls for the last ten, because perceived zoom is logarithmic.
`log` decays the *scale* geometrically (`s = s₀^(1−p)`) and holds a steady
apparent speed the whole way down. I think `log` is what "pulls back steadily"
actually meant, and I'd switch the default after one playtest with a room — but
the brief asked for linear, so linear is what boots.

**A wrong answer is a ten-second cooldown, not a lockout for the stage.**
Sitting out the rest of a thirty-second reveal after one guess is most of the
round spent watching. Two consequences: the stage now ends only on a correct
answer or the timer, since everyone being benched at once resolves itself
(`exhausted` is no longer produced), and cooldowns are measured against the
*reveal* clock — so they don't tick down while the game is paused or while
somebody else is mid-answer. You serve them during play, which is when it
costs you something.

**The buzzing player gets four seconds.** Buzzing freezes the reveal, so
without a window, buzzing and then stalling stops the clock for free. Running
out is scored exactly like a wrong answer, cooldown included. It runs on its
own `Clock` injected beside the reveal clock — the reveal clock is deliberately
frozen during `ANSWERING`, and the thing that is frozen cannot also be the
thing counting you down. Pausing holds the window too, so the host can stop to
settle an argument without costing the player their turn.

**The buzzer is off, and the player tags are the control.**
`BUZZER_ENABLED` in `main.ts` is `false`. A shared spacebar answers "who got in
first", which needs a race to be worth anything — and a room around one screen
does not have one: everyone hears who spoke. What the host actually needs to
say is *which player*, so the strip of tags in the controls is now pressable,
and the full-width Buzz slab it replaced is gone along with the space it took.
Space is free to be pause in local multiplayer, the way it already was in solo.

`session.claim(playerId)` is the path: it freezes the reveal at the moment of
the click, attributes to that player, and goes straight to the verdict with
**no answer window**. The window exists because buzzing freezes the reveal, so
buzzing and then stalling would stop the clock for free — a host claim happens
*after* the answer was already said out loud, so there is nothing left to wait
for and a draining bar would be pressure with no rule behind it. Everything
else is unchanged: the frozen progress is what the answer scores at, and a
wrong verdict costs the same penalty and the same ten-second cooldown.

**A claim can be taken back; a buzz cannot.** `cancelClaim()` returns the round
to whichever side of the hold the clock stopped on, resumes it from exactly
where it froze, and logs nothing — no penalty, no cooldown. It is offered only
when `answerTimed` is false, and that asymmetry is the point: a claim is the
host's own action and a mis-tap on a pill-sized tag is a slip, whereas a buzz
is a *player* committing with the frozen reveal as the prize. Letting a buzz be
withdrawn would make buzzing free, which is the one thing the answer window
exists to prevent. Cancelling a claim made during a pause leaves the pause
standing, or the undo would quietly restart the room.

Nothing behind the buzzer was deleted. `buzz()`, the attribution picker and the
answer window are intact and still tested; flip the flag to get them back,
which is what a phone-based `BuzzSource` would want.

**The buzz cycle renders in the controls, not over the photograph.**
Attribution and adjudication were modal overlays with a full-screen
`backdrop-filter: blur(8px)` — over the image the room is trying to name.
Buzzing freezes the reveal precisely so everyone can keep studying that frame,
so blurring it fought the mechanic. Both cards now render in `.play__panel`,
in the space the Buzz button occupied, and the stage is never covered.

The adjudication card is **one row at tag scale**. It was written for a 44rem
modal — headline, big name, an explanatory sentence, a worth readout, two 5rem
verdict slabs — and inlining that under the photograph made the controls taller
than the thing being played. None of it was news by then: the host had just
pressed that player's tag, so who is answering was already on screen. What is
left is the decision, sized like the control that opened it, and `.verdict`
deliberately carries the same metrics as `.ptag--action` so the row reads as
one object handing off to another.

**The result is beside the photograph too, for the same reason.** It used to be
a modal on the argument that by then the answer is out — which missed that the
stage has just tweened all the way back to the whole image, and *that* is the
payoff the round was built around. Covering it at exactly that moment threw
away the thing everyone was waiting for. The result now takes over the rail the
hints were using (`.play__side`, hints and result being alternatives rather than
a stack), so the full picture stays on screen while the score is read. It no
longer repeats the round title either, because the band above the image is
still visible.

**A solo player who got it right gets a five-second countdown, not a button.**
The answer is already known and the only thing left to do is look at the
photograph, so a click there buys nothing. Every other ending waits to be
dismissed: a miss or a timeout is something you want to read, and in
multiplayer the room is reading the standings. Pause holds the countdown — the
same key that holds everything else — which is how you say "let me look at this
for longer". It counts down a tracked remainder rather than to a fixed
deadline, which is what makes that possible, and the card cancels its timer on
dispose so a torn-down result can never advance a session it no longer belongs
to.

**Attribution timing: `before`.** Pick who buzzed, then they answer. Attributing
afterwards is faster in the happy path but creates a claim problem — once an
answer turns out to be right, more than one person is willing to have been the
buzzer. `after` is a config option and is wired end to end.

**The sticker round is a stage kind, not a fourth guess mode.** `GuessMode`
returns a boolean, which cannot say *which* of six faces you just named, and a
`Stage` carries one `answer`. So `Stage.kind` is `'zoom' | 'stickers'` and a
sticker stage carries `faces: {rect, name, aliases}[]` instead. Packs authored
before it existed have no `kind` at all, and the validator reads a missing one
as `'zoom'`.

It also does not go through `RevealStrategy`. `frameAt(p)` is pure in elapsed
time — the rule the whole codebase hangs off — and stickers come off in
response to answers, not the clock. A sticker stage renders the identity crop
and never consults the reveal at all; the masks are a second, independent
channel in `ui/stickers.ts`. Time still sets the price, it just isn't what's
being revealed.

The one real change inside `core/` is that a stage no longer ends on the first
correct answer. `submitName` appends one event per face and only resolves when
the last sticker comes off or the timer runs out — which the event log handled
for free, because the scoreboard was already a fold and never a running total.
Wrong names cost nothing and don't consume an attempt: `attemptsPerStage` is 1
by default, and ending a six-face photograph on one misfire would make the
round unplayable.

**And it is untimed by default.** A sticker round is slow by nature — a group
photograph is read rather than recognised, and eight faces is eight separate
acts of remembering. A clock turns that into a different and worse game, so
`Stage.timeLimitMs` is optional and **absent means no clock**; the editor shows
a switch, off unless the author turns it on, defaulting to a minute when they
do.

It is its own field rather than a reuse of `revealDurationMs` because the two
mean different things. A reveal *must* have a duration — pulling back from a
crop over no time is not a game — so `revealDurationMs` cannot be optional, and
optionality is the entire point here. `stageDurationMs(stage)` in
`core/types.ts` is the one place that decides, returning `null` for a stage that
never ends on its own.

The consequences fall out of `progress`, which is pinned at 0 when there is no
clock: nothing times out, and the score never decays, so every face pays full
marks. That is the right answer for an untimed round — it rewards naming
everyone, not naming fast. The play screen hides the progress bar rather than
showing one that can never move.

**The name fields commit on `input`, not `change`, and that is load-bearing.**
Naming a sticker and drawing the next box are one continuous action, and the
draw is a `pointerdown` on the canvas that calls `preventDefault()` to stop the
drag selecting text. That also suppresses the focus change, so the field never
blurs and `change` never fires — and the repaint that follows removed the field
outright, which fires no blur either. Committing per keystroke is the only
point at which the name is safe. For the same reason `renderFields` is split
out of `paint`: a drag repaints on every `pointermove`, and rebuilding a text
input sixty times a second destroys whatever is being typed into it.

**Stickers can be any graphic.** `Stage.stickerImageId` is a blob key like the
photograph's, uploaded in the editor and drawn `background-size: cover` over
each face — the box takes the *face's* aspect, so a stretched cartoon head
would look broken. Without one the faces get plain numbered tiles. Pack export
inlines it alongside the photos, or a shared pack would arrive with its art
missing.

**`.play` places every grid row explicitly, and that is load-bearing.** The
title band is `display: none` on a stage without one, which removes it from
grid layout — and under auto-placement every row below it shifts up by one.
`.play__body` lands in the `auto` row, and since `.stage` is `container-type:
size` it reports no content height, so the row collapses: `100cqh` becomes 0,
`.stage__frame` resolves to 0×0, and the photograph disappears while its
`<img>` sits in the DOM perfectly loaded. `grid-row: 1..5` on the five children
is what stops that. Don't tidy those lines away.

More generally: anything `.stage` is placed inside needs a definite height of
its own. It cannot supply one.

**`Stage.title` gets its own band above the photograph**, between the controls
and the image, for the whole round. It is the sticker round's caption
generalised to both kinds. The band collapses on stages without one, rather
than leaving an empty strip above every untitled photo. Keeping a zoom title
from naming its own answer is the author's job, and the editor's help text
says so.

**Naming: a surname on its own counts, when it's unambiguous.** Nobody recalls
full names, so a single word matches if exactly one person in the photo owns
it — "Dupont" names Marie Dupont, but "Marie" names nobody when there are two
of them. The editor lists the clashing tokens as you author. Matching runs over
every face, revealed or not, so a word cannot become unambiguous halfway
through the round.

**Palette: "Darkroom".** Warm neutral greys rather than blue-black, because a
cool grey shifts how you read the colours in a photograph and the photograph is
the entire interface; the one accent is safelight amber, and nothing else on
screen is allowed to be saturated.

A second theme, `paper.css`, ships purely to prove the claim that a theme is one
file. It is 40 lines of token overrides and no other file knows it exists.

---

## Keyboard

The host can run a whole multiplayer game without touching the mouse.

| Key | |
|---|---|
| `Space` | buzz (multiplayer, only while buzzing is legal) |
| `1`–`8` | attribute the buzz to that player |
| `C` / `X` | correct / incorrect |
| `Enter` | next stage, submit a cash answer |
| `P` | pause |
| `Space` | pause (solo, while a round is live and you aren't typing) |

Reduced motion is respected — the zoom steps in discrete jumps rather than
pulling back continuously — and everything is operable by keyboard with a
visible focus ring.

---

## Where the deferred features plug in

Each of these is an injection at `main.ts`. None of them requires an edit inside
`core/`.

| Feature | Seam | Status |
|---|---|---|
| Filter hints (blur, pixelate, desaturate) | `hints/filter.ts` → `FilterHint.apply(frame)`; `RevealFrame.filter` already renders | interface only |
| Geo / timeline sub-rounds | `layers/types.ts` → push a `GuessLayer` into `layerRegistry`; `session.next()` already awaits each applicable one | registry ships empty |
| Phone buzzers | `buzz/network.ts` → a `BuzzSource` that calls `onBuzz` with a `playerId` attached | stub |
| A different reveal | `reveal/pixelate.ts` → any `RevealStrategy`; swap one line in `main.ts` | stub that throws |
| A different scoring rule | `scoring/types.ts` → any `ScoringRule`; the log re-derives every event | swappable |
| A new theme | one CSS file redefining the token block under `[data-theme]` | two ship |

The phone seam is the one worth calling out: `BuzzEvent.playerId` is optional.
Keyboard buzzes arrive anonymous and go through the attribution picker; an
identified buzz skips straight to answering. `session.ts` never learns which
source it got — there is a test for exactly this.

The editor already writes `coords` and `year` (under "Reserved for later
layers"), so packs authored today are not worthless when the layers land.

---

## Where things live

```
src/
  core/       types · clock · bus · session · log       (no UI, no strategies)
  reveal/     RevealStrategy · zoom (linear + log) · pixelate stub
  guess/      GuessMode · duo · carré · cash · matcher · faces
  buzz/       BuzzSource · keyboard · network stub
  hints/      HintStrategy · word · filter stub
  scoring/    ScoringRule · default
  layers/     GuessLayer registry (empty)
  content/    pack schema + validation + export/import · IndexedDB · seed pack
  ui/         stage · stickers · controls · hints · transport · settings
              result · lobby · attribution · adjudication · scoreboard
              correction · play · home · theme/
  editor/     editor · cropper · faces · bulk (folder import)
  main.ts     composition root
scripts/
  check.ts    the tests
```

**The transform,** since it is the one piece of real geometry: the frame is
sized to the image's own aspect ratio, so normalised image coordinates map
straight onto frame coordinates and showing crop `c` is

```
transform-origin: (cx, cy)
transform: translate(0.5 − cx, 0.5 − cy) scale(1 / c.w)
```

in percentages, which makes it resolution-independent — no pixel measurement, no
`ResizeObserver`, no re-render on resize. It also forces `c.h === c.w`: a crop
that keeps the image's pixel aspect is square in normalised space. The pack
validator coerces that, the cropper maintains it, and the editor's live preview
calls the same `cropTransform()` the player's stage does, so an authored frame
and a played frame cannot drift apart.

---

## Departures from the brief, and why

Small ones, all additive:

- **`ScoreEvent.basePoints`** — §11 says recompute `points` from the
  `ScoringRule` on amend, which is impossible without knowing the guess mode's
  base value. Storing the number beats making `log.ts` depend on the guess
  registry.
- **`ScoreEvent.verdict: 'adjustment'`** — §12's "add adjustment" row is a
  points value a rule cannot derive by definition, so the fold has to know not
  to recompute it. Everything else is still derived.
- **`RulesConfig.hintMode`** — the switch §14 asks the interface to support.
- **`GuessMode.supports(stage)`** — §5 wants "fewer than 3 distractors" surfaced
  rather than crashed on; this is where the editor and the mode picker read it.
- **`GuessLayer` is declared in `core/types.ts`**, re-exported by
  `layers/types.ts`. `session.ts` needs the type and `core/` may not import from
  `layers/`; the registry itself is still injected and still empty.
- **Extra UI modules** — `play.ts`, `home.ts`, `players.ts`, `overlay.ts`. The
  brief's list covers components; something has to compose them, and I'd rather
  that not be `main.ts`.
- **`scripts/check.ts`** — not asked for. With no browser available to me during
  the build, it was the only way to prove the state machine, the scoring, the
  fold and the crop geometry actually behave. `erasableSyntaxOnly` in tsconfig
  keeps every source file runnable by Node's type stripping, so the tests import
  the real modules with no build step and no test dependency.
- **A second theme** — one file, purely to demonstrate the done-criterion.

**The sticker round is solo-only.** It's answered by typing, which a room
sharing one buzzer cannot do; making it work at a table means buzz → attribute
→ say a name out loud → the host taps the face that just got named, which is a
different adjudication screen rather than a tweak to this one. Until that
exists, `enterStage` resolves a sticker stage in local multiplayer immediately
as `skipped` and the result card says so — an explicit skip beats a room
staring at a masked photo until the timer runs out.

Not built, as instructed: no server, socket, room code or QR flow; no teams
beyond the unread `teamId`; no accounts or leaderboards; no card abilities; no
drag-and-drop reordering (up/down buttons), i18n, or sound.

---

## The seed pack

Seven stages — sunflower, zebra, watermelon, hot air balloon, lighthouse,
peacock feather, pineapple — drawn as SVG in `content/seed-art.ts` and
rasterised to 2400×1800 JPEG on first run. Every subject was picked for
micro-texture (seed spirals, stripes, scales), because a crop of a flat colour
is not a puzzle. The JPEG step matters: a browser rasterises an SVG in an `<img>`
at its layout size, so a CSS-scaled vector turns to mush at max zoom, while a
real raster keeps sampling its decoded bitmap. The slight softness that remains
at full zoom is what a real photograph does too.

Delete it, edit it, or export it as JSON with the images inlined and hand it to
someone else.

---

## Authoring, and moving a pack between machines

Packs live in IndexedDB, not in this repository — cloning it gets you the app
and the seed pack, never your own content. That is what **Export** is for.

**Bulk add** in the editor sidebar takes a folder of photographs and appends one
draft zoom stage per image. Three rules in `editor/bulk.ts`, all of them checked
by `npm test`:

- **Filename order is play order**, sorted numerically — a plain string sort puts
  `10.jpg` before `2.jpg`, and array order *is* play order. Folder imports sort
  by full path so subfolders group rather than interleave.
- **An answer is guessed from the filename only when somebody typed it.**
  `01-marie-curie.jpg` becomes "Marie Curie"; the ordering prefix is scaffolding
  for the sort, capped at three digits so `2001-a-space-odyssey.jpg` keeps its
  year. `IMG_4823.JPG` and `Screenshot 2024-08-17 at 14.12.33.png` are left
  **blank on purpose** — a stage answered "Img 4823" validates cleanly and ships
  broken, while a stage with no answer is an error the validation panel puts in
  front of you. Guessing wrong is worse than not guessing.
- **Images are downscaled to 1600 px and re-encoded as JPEG**, on by default and
  switchable off. Bulk import is where a pack's weight is decided: forty
  untouched phone photographs are a couple of hundred megabytes, and export
  inlines them as base64 on top of that. Files already within the limit and
  under 800 KB are stored byte-for-byte. EXIF rotation is baked in, or portrait
  shots land sideways once they go through a canvas.

**Export** writes one self-contained `<pack>.zigg.json`:

```
{ format: "zigg-pack", version: 1,
  pack:   { id, name, version, stages: [...] },
  images: { "img_<uuid>": "data:image/jpeg;base64,..." } }
```

Every stage photograph *and* every sticker graphic is inlined, so there is no
folder to keep alongside it and no path to break. Import validates before it
writes, and warns per stage if an image did not arrive.

**Validation has two strengths, and the difference matters.** The editor's live
panel is strict: a stage with no answer is red, because it is a thing you must
fix before anyone can play. Import is not, because an unfinished stage in a
file is a *draft* — and a folder bulk-added from camera filenames is nothing
but drafts. Refusing the file would destroy the evening's work that made it, to
enforce a to-do list. So completeness relaxes on import and structure does not:
a pack missing answers comes in and is flagged, a file that is not a pack is
still refused.

What the file does **not** carry is everything in the `kv` store: the player
roster, `RulesConfig`, theme, and the score log. Those are per-browser, and a
pack is content, not settings.

So moving to another machine is: clone, `npm install`, `npm run dev`, then
**Import** your `.zigg.json` in the editor. Exported packs are gitignored —
they are content, and base64 images make them far too heavy for git.

---

## License

MIT. See [LICENSE](LICENSE).
