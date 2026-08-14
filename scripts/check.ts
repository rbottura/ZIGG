/**
 * Sanity checks for the parts that are pure enough to test without a browser:
 * the reveal geometry, the transform mapping, the matcher, the scoring rule,
 * the event-log fold, and the whole session state machine.
 *
 *     npm test
 *
 * Node runs these `.ts` files directly by stripping types, so there is no
 * build step and no test dependency — `erasableSyntaxOnly` in tsconfig keeps
 * the source compatible with that.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// The clock's rAF loop never fires here; time is driven by setting `elapsed`.
globalThis.requestAnimationFrame = (() => 0) as typeof requestAnimationFrame;
globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;

const { zoomReveal } = await import('../src/reveal/zoom.ts');
const { cropTransform } = await import('../src/ui/stage.ts');
const { matches, normalise, levenshtein } = await import('../src/guess/matcher.ts');
const { defaultScoring } = await import('../src/scoring/default.ts');
const { EventLog } = await import('../src/core/log.ts');
const { Clock } = await import('../src/core/clock.ts');
const { Session } = await import('../src/core/session.ts');
const { DEFAULT_RULES, SOLO_PLAYER } = await import('../src/core/types.ts');
const { guessModes } = await import('../src/guess/index.ts');
const { matchFace, ambiguousTokens } = await import('../src/guess/faces.ts');
const { wordHints } = await import('../src/hints/word.ts');
const { normaliseCrop, normaliseFaceRect, validatePack } = await import('../src/content/pack.ts');
const { stageDurationMs } = await import('../src/core/types.ts');
const { answerFromFilename, pickImageFiles } = await import('../src/editor/bulk.ts');

type Stage = import('../src/core/types.ts').Stage;
type Face = import('../src/core/types.ts').Face;
type Player = import('../src/core/types.ts').Player;
type BuzzSource = import('../src/buzz/types.ts').BuzzSource;

const stage = (over: Partial<Stage> = {}): Stage => ({
  id: 'st1',
  imageId: 'img1',
  kind: 'zoom',
  startCrop: { x: 0.4, y: 0.4, w: 0.1, h: 0.1 },
  revealDurationMs: 30_000,
  answer: 'Sunflower',
  aliases: ['Tournesol'],
  distractors: ['Daisy', 'Marigold', 'Dandelion'],
  hints: ['a', 'b', 'c'],
  faces: [],
  ...over,
});

// ---------------------------------------------------------------------------

test('zoom reveal starts at the crop and ends on the whole image', () => {
  const s = stage();
  for (const easing of ['linear', 'log'] as const) {
    const reveal = zoomReveal(() => easing);

    const first = reveal.frameAt(0, s).crop;
    assert.ok(Math.abs(first.w - 0.1) < 1e-9, `${easing}: p=0 is the start crop`);
    assert.ok(Math.abs(first.x - 0.4) < 1e-9);

    const last = reveal.frameAt(1, s).crop;
    assert.ok(Math.abs(last.w - 1) < 1e-9, `${easing}: p=1 is the full image`);
    assert.ok(Math.abs(last.x) < 1e-9);
    assert.ok(Math.abs(last.y) < 1e-9);
  }
});

test('zoom reveal grows monotonically and never leaves the image', () => {
  const s = stage({ startCrop: { x: 0.85, y: 0.02, w: 0.08, h: 0.08 } }); // a corner
  for (const easing of ['linear', 'log'] as const) {
    const reveal = zoomReveal(() => easing);
    let previous = 0;
    for (let i = 0; i <= 100; i++) {
      const { crop } = reveal.frameAt(i / 100, s);
      assert.ok(crop.w >= previous - 1e-12, `${easing}: width never shrinks`);
      previous = crop.w;
      assert.ok(crop.x >= -1e-9 && crop.y >= -1e-9, `${easing}: inside the image`);
      assert.ok(crop.x + crop.w <= 1 + 1e-9 && crop.y + crop.h <= 1 + 1e-9);
    }
  }
});

test('reveal progress is clamped outside [0,1]', () => {
  const reveal = zoomReveal();
  assert.equal(reveal.frameAt(-3, stage()).crop.w, 0.1);
  assert.equal(reveal.frameAt(9, stage()).crop.w, 1);
});

// ---------------------------------------------------------------------------

test('cropTransform maps the crop exactly onto the frame', () => {
  // Reproduce what CSS does: final = origin + translate + scale * (p - origin).
  const check = (crop: { x: number; y: number; w: number; h: number }) => {
    const { origin, transform } = cropTransform(crop);
    const [ox, oy] = origin.split(' ').map((v) => parseFloat(v) / 100);
    const [, tx, ty, scale] = transform.match(
      /translate\(([-\d.]+)%, ([-\d.]+)%\) scale\(([\d.]+)\)/,
    )!.map(Number) as [unknown, number, number, number];

    const W = 1000;
    const H = 750;
    const mapX = (u: number) => ox! * W + (tx / 100) * W + scale * (u * W - ox! * W);
    const mapY = (v: number) => oy! * H + (ty / 100) * H + scale * (v * H - oy! * H);

    assert.ok(Math.abs(mapX(crop.x) - 0) < 1e-6, 'left edge lands on 0');
    assert.ok(Math.abs(mapX(crop.x + crop.w) - W) < 1e-6, 'right edge lands on the width');
    assert.ok(Math.abs(mapY(crop.y) - 0) < 1e-6, 'top edge lands on 0');
    assert.ok(Math.abs(mapY(crop.y + crop.h) - H) < 1e-6, 'bottom edge lands on the height');
  };

  check({ x: 0.4, y: 0.4, w: 0.1, h: 0.1 });
  check({ x: 0, y: 0, w: 1, h: 1 });
  check({ x: 0.82, y: 0.05, w: 0.18, h: 0.18 });
});

test('normaliseCrop enforces the square-in-normalised-space invariant', () => {
  const crop = normaliseCrop({ x: 0.9, y: 0.9, w: 0.3, h: 0.1 });
  assert.equal(crop.w, crop.h, 'coerced to square');
  assert.ok(crop.x + crop.w <= 1 + 1e-9 && crop.y + crop.h <= 1 + 1e-9, 'pushed back inside');
});

// ---------------------------------------------------------------------------

test('matcher normalises accents, punctuation and leading articles', () => {
  assert.equal(normalise('  Le  Tournesol!! '), 'tournesol');
  assert.equal(normalise('LA Pastèque'), 'pasteque');
  assert.equal(normalise("L'ours"), 'ours');
  assert.equal(normalise('The Lighthouse'), 'lighthouse');
  // A bare article is the whole answer, so it must survive.
  assert.equal(normalise('The'), 'the');
});

test('matcher accepts aliases and one typo, but not a different word', () => {
  const s = stage();
  assert.ok(matches('sunflower', s));
  assert.ok(matches('  SUNFLOWER ', s));
  assert.ok(matches('tournesol', s), 'alias');
  assert.ok(matches('sunfloewr', s) || matches('sunflowr', s), 'one typo forgiven');
  assert.ok(!matches('daisy', s));
  assert.ok(!matches('', s));

  // Short inputs get no fuzzy grace.
  const shortStage = stage({ answer: 'cat', aliases: [] });
  assert.ok(!matches('bat', shortStage));
});

test('levenshtein', () => {
  assert.equal(levenshtein('kitten', 'kitten'), 0);
  assert.equal(levenshtein('kitten', 'kitteb'), 1);
  assert.ok(levenshtein('kitten', 'sitting') > 1);
});

// ---------------------------------------------------------------------------

test('default scoring: instant cash is 500, last-second is nothing', () => {
  const rule = defaultScoring(DEFAULT_RULES, { penaliseWrong: false });
  assert.equal(rule.score({ basePoints: 5, progress: 0, hintsUsed: 0, correct: true }), 500);
  assert.equal(rule.score({ basePoints: 5, progress: 1, hintsUsed: 0, correct: true }), 0);
  assert.equal(rule.score({ basePoints: 5, progress: 0.5, hintsUsed: 0, correct: true }), 250);
  assert.equal(rule.score({ basePoints: 1, progress: 0, hintsUsed: 0, correct: true }), 100);
  assert.equal(rule.score({ basePoints: 2, progress: 0, hintsUsed: 0, correct: true }), 200);
});

test('default scoring: hints cost 10% each, wrong answers cost only in multiplayer', () => {
  const solo = defaultScoring(DEFAULT_RULES, { penaliseWrong: false });
  const local = defaultScoring(DEFAULT_RULES, { penaliseWrong: true });

  assert.equal(solo.score({ basePoints: 5, progress: 0, hintsUsed: 3, correct: true }), 350);
  assert.equal(solo.score({ basePoints: 5, progress: 0, hintsUsed: 0, correct: false }), 0);
  assert.equal(local.score({ basePoints: 5, progress: 0, hintsUsed: 0, correct: false }), -100);
});

// ---------------------------------------------------------------------------

const players: Player[] = [
  { id: 'p1', name: 'Ada', colorToken: '--player-1' },
  { id: 'p2', name: 'Bo', colorToken: '--player-2' },
];

test('event log folds, and never stores a number the rule cannot explain', () => {
  const log = new EventLog(defaultScoring(DEFAULT_RULES, { penaliseWrong: true }));
  const first = log.append({
    stageId: 'st1', playerId: 'p1', verdict: 'correct',
    progress: 0, hintsUsed: 0, basePoints: 5,
  });
  assert.equal(first.points, 500);

  log.append({
    stageId: 'st2', playerId: 'p2', verdict: 'incorrect',
    progress: 0.5, hintsUsed: 0, basePoints: 5,
  });

  const board = log.fold(['p1', 'p2']);
  assert.deepEqual(board.rows.map((r) => [r.playerId, r.total]), [['p1', 500], ['p2', -100]]);
  assert.deepEqual(board.ranks, [1, 2]);
});

test('correction: reassigning a player moves every downstream total', () => {
  const log = new EventLog(defaultScoring(DEFAULT_RULES, { penaliseWrong: true }));
  const event = log.append({
    stageId: 'st1', playerId: 'p1', verdict: 'correct',
    progress: 0.2, hintsUsed: 1, basePoints: 5,
  });
  assert.equal(event.points, 360); // 5 * 0.8 * 0.9 * 100

  log.amend(event.id, { playerId: 'p2' });
  const board = log.fold(['p1', 'p2']);
  assert.equal(board.rows.find((r) => r.playerId === 'p1')!.total, 0);
  assert.equal(board.rows.find((r) => r.playerId === 'p2')!.total, 360);
  assert.equal(board.rows.find((r) => r.playerId === 'p2')!.perStage['st1'], 360);
});

test('correction: flipping a verdict recomputes the points automatically', () => {
  const log = new EventLog(defaultScoring(DEFAULT_RULES, { penaliseWrong: true }));
  const event = log.append({
    stageId: 'st1', playerId: 'p1', verdict: 'incorrect',
    progress: 0.2, hintsUsed: 0, basePoints: 5,
  });
  assert.equal(event.points, -100);

  log.amend(event.id, { verdict: 'correct' });
  assert.equal(log.events[0]!.points, 400);

  log.amend(event.id, { verdict: 'incorrect' });
  assert.equal(log.events[0]!.points, -100);
});

test('correction: adjustments keep their authored value, and delete works', () => {
  const log = new EventLog(defaultScoring(DEFAULT_RULES, { penaliseWrong: true }));
  const adjustment = log.append({
    stageId: '', playerId: 'p1', verdict: 'adjustment',
    progress: 0, hintsUsed: 0, basePoints: 0, points: -250, note: 'phone out',
  });
  assert.equal(adjustment.points, -250);

  log.amend(adjustment.id, { points: 75 });
  assert.equal(log.events[0]!.points, 75);

  log.remove(adjustment.id);
  assert.equal(log.events.length, 0);
});

// ---------------------------------------------------------------------------
// Session state machine
// ---------------------------------------------------------------------------

function build(mode: 'solo' | 'local', roster: Player[], stages: Stage[]) {
  const rules = { ...DEFAULT_RULES };
  const clock = new Clock();
  const log = new EventLog(defaultScoring(rules, { penaliseWrong: mode === 'local' }));
  const buzzSource: BuzzSource = { start() {}, stop() {} };
  const session = new Session({
    mode,
    pack: { id: 'pk', name: 'test', version: 1, stages },
    players: roster,
    rules,
    clock,
    log,
    guessModes,
    hints: wordHints(() => 'auto'),
    faceMatcher: matchFace,
    buzzSource,
  });
  return { session, clock, log, rules };
}

const face = (name: string, over: Partial<Face> = {}): Face => ({
  id: `fc_${name.toLowerCase().replace(/\W+/g, '_')}`,
  rect: { x: 0.1, y: 0.1, w: 0.15, h: 0.2 },
  name,
  aliases: [],
  ...over,
});

/** A three-face sticker stage; no hints, so scores stay easy to read. */
const stickerStage = (over: Partial<Stage> = {}): Stage =>
  stage({
    id: 'st_faces',
    kind: 'stickers',
    answer: 'The 1998 squad',
    hints: [],
    faces: [face('Marie Dupont'), face('Jean Rousseau'), face('Ada Lovelace')],
    ...over,
  });

test('solo: hold, reveal, correct answer, next stage', async () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stage(), stage({ id: 'st2' })]);
  session.start();
  assert.equal(session.phase, 'HOLD');
  assert.equal(session.progress, 0, 'nothing revealed during the hold');

  clock.elapsed = 4999;
  assert.equal(session.phase, 'HOLD');
  clock.elapsed = 5000;
  assert.equal(session.phase, 'REVEALING');

  clock.elapsed = 5000 + 30_000 * 0.25;
  session.submitGuess('sunflower');
  assert.equal(session.phase, 'RESULT');
  assert.equal(log.events.length, 1);
  // 5 × 0.75 speed × 0.9 for the one hint the default rules drop at t=5000,
  // which is the same instant the hold ends.
  assert.equal(log.events[0]!.points, 338);

  await session.next();
  assert.equal(session.stageIndex, 1);
  assert.equal(session.phase, 'HOLD');
  assert.equal(session.elapsed, 0, 'the clock rewinds for the new stage');
});

test('solo: an instant answer during the hold is worth full value', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  session.submitGuess('Tournesol');
  assert.equal(log.events[0]!.points, 500);
});

test('solo: the reveal running out ends the stage with nothing logged', () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 5000 + 30_000;
  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'timeout');
  assert.equal(log.events.length, 0);
});

test('solo: the guess mode locks in when the hold ends', () => {
  const { session, clock } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  assert.ok(session.canChooseMode);
  session.setGuessMode('carre');
  assert.equal(session.guessModeId, 'carre');
  assert.equal(session.prompt?.kind, 'options');

  clock.elapsed = 5000;
  assert.equal(session.canChooseMode, false);
  session.setGuessMode('cash');
  assert.equal(session.guessModeId, 'carre', 'ignored after the hold');
});

test('pause never leaks time', () => {
  const { session, clock } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 3000;
  session.pause();
  assert.equal(clock.isRunning, false);
  const frozen = session.elapsed;
  assert.equal(session.progress, 0);
  session.resume();
  assert.equal(session.elapsed, frozen, 'resuming does not jump');
  assert.equal(clock.isRunning, true);
});

test('hints unlock on the timer and cost 10% each', () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  assert.equal(session.hintsUsed, 0);

  clock.elapsed = 4999;
  assert.equal(session.hintsUsed, 0);
  clock.elapsed = 5000;
  assert.equal(session.hintsUsed, 1, 'first hint at firstHintAtMs');
  clock.elapsed = 15_000;
  assert.equal(session.hintsUsed, 2, 'then one every hintIntervalMs');
  clock.elapsed = 25_000;
  assert.equal(session.hintsUsed, 3);
  clock.elapsed = 29_000;
  assert.equal(session.hintsUsed, 3, 'capped by what the stage carries');
  assert.deepEqual(session.revealedHints, ['a', 'b', 'c']);

  session.submitGuess('sunflower');
  const event = log.events[0]!;
  assert.equal(event.hintsUsed, 3);
  assert.equal(event.progress, 0.8);
  assert.equal(event.points, 70); // 5 × 0.2 speed × 0.7 for three hints × 100
});

test('local: buzz freezes the clock and claims the stage', () => {
  const { session, clock } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 10_000;
  const frozen = session.progress;

  session.buzz();
  assert.equal(session.phase, 'ATTRIBUTING');
  assert.equal(clock.isRunning, false, 'the clock stops on a buzz');

  session.attribute('p1');
  assert.equal(session.phase, 'ANSWERING');
  assert.equal(session.currentPlayerId, 'p1');
  assert.ok(Math.abs(session.progress - frozen) < 1e-12);
});

test('local: a wrong buzz penalises, benches that player, and resumes for everyone else', () => {
  const { session, clock, log } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 10_000;

  session.buzz();
  session.attribute('p1');
  session.adjudicate(false);

  assert.equal(log.events.length, 1);
  assert.equal(log.events[0]!.points, -100);
  assert.ok(session.isLockedOut('p1'));
  assert.equal(session.phase, 'REVEALING', 'play continues');
  assert.equal(clock.isRunning, true, 'and the clock restarts');

  // p1 can no longer be attributed.
  session.buzz();
  session.attribute('p1');
  assert.equal(session.currentPlayerId, null, 'locked-out players are unselectable');
  session.attribute('p2');
  session.adjudicate(true);

  assert.equal(session.phase, 'RESULT');
  const board = log.fold(['p1', 'p2']);
  assert.equal(board.rows.find((r) => r.playerId === 'p1')!.total, -100);
  assert.ok(board.rows.find((r) => r.playerId === 'p2')!.total > 0);
});

test('local: a wrong answer is a cooldown, and it wears off', () => {
  const { session, clock, rules } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 8000;

  session.buzz();
  session.attribute('p1');
  session.adjudicate(false);

  assert.equal(session.cooldownRemaining('p1'), rules.buzzCooldownMs);
  assert.ok(session.isLockedOut('p1'));

  clock.elapsed = 8000 + rules.buzzCooldownMs - 1;
  assert.ok(session.isLockedOut('p1'), 'still serving it');

  clock.elapsed = 8000 + rules.buzzCooldownMs;
  assert.equal(session.isLockedOut('p1'), false, 'and then they are back');
  assert.equal(session.cooldownRemaining('p1'), 0);

  session.buzz();
  session.attribute('p1');
  assert.equal(session.currentPlayerId, 'p1', 'attributable again');
});

test('local: everyone on cooldown no longer ends the stage', () => {
  const { session, clock } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 8000;

  session.buzz();
  session.attribute('p1');
  session.adjudicate(false);
  session.buzz();
  session.attribute('p2');
  session.adjudicate(false);

  // Both are on cooldown, but that is a temporary state now — the reveal keeps
  // running and the buzzer comes back to them.
  assert.ok(session.isLockedOut('p1') && session.isLockedOut('p2'));
  assert.equal(session.phase, 'REVEALING', 'the stage is still live');
  assert.equal(session.canBuzz, false, 'just nobody who may buzz right now');

  clock.elapsed = 30_000;
  assert.equal(session.canBuzz, true, 'and then there is');
});

test('local: the answer window shutting counts as a wrong answer', () => {
  const answerClock = new Clock();
  const rules = { ...DEFAULT_RULES };
  const log = new EventLog(defaultScoring(rules, { penaliseWrong: true }));
  const clock = new Clock();
  const session = new Session({
    mode: 'local',
    pack: { id: 'pk', name: 'test', version: 1, stages: [stage()] },
    players,
    rules,
    clock,
    answerClock,
    log,
    guessModes,
    hints: wordHints(() => 'auto'),
    buzzSource: { start() {}, stop() {} },
  });

  session.start();
  clock.elapsed = 8000;
  session.buzz();
  session.attribute('p1');
  assert.equal(session.phase, 'ANSWERING');
  assert.equal(session.answerRemaining, rules.answerWindowMs);

  answerClock.elapsed = rules.answerWindowMs - 1;
  assert.equal(session.phase, 'ANSWERING', 'still time to speak');

  answerClock.elapsed = rules.answerWindowMs;
  assert.equal(session.phase, 'REVEALING', 'window shut, play resumed');
  assert.equal(log.events.length, 1);
  assert.equal(log.events[0]!.points, -100, 'scored exactly like a wrong answer');
  assert.ok(session.isLockedOut('p1'), 'and carries the same cooldown');
});

test('local: pausing mid-answer does not run the player out of time', () => {
  const answerClock = new Clock();
  const rules = { ...DEFAULT_RULES };
  const clock = new Clock();
  const session = new Session({
    mode: 'local',
    pack: { id: 'pk', name: 'test', version: 1, stages: [stage()] },
    players,
    rules,
    clock,
    answerClock,
    log: new EventLog(defaultScoring(rules, { penaliseWrong: true })),
    guessModes,
    hints: wordHints(() => 'auto'),
    buzzSource: { start() {}, stop() {} },
  });

  session.start();
  clock.elapsed = 8000;
  session.buzz();
  session.attribute('p1');

  session.pause();
  assert.equal(answerClock.isRunning, false, 'the window is held too');
  session.resume();
  assert.equal(answerClock.isRunning, true, 'and picks up where it stopped');
  assert.equal(session.phase, 'ANSWERING');
});

test('local: a buzz carrying a playerId skips attribution — the phone-mode seam', () => {
  const { session, clock } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 6000;

  session.buzz({ timestamp: 0, source: 'network', playerId: 'p2' });
  assert.equal(session.phase, 'ANSWERING', 'straight past the picker');
  assert.equal(session.currentPlayerId, 'p2');
});

test("local: attributionTiming 'after' answers first, then attributes", () => {
  const { session, clock, rules, log } = build('local', players, [stage()]);
  rules.attributionTiming = 'after';
  session.start();
  clock.elapsed = 6000;

  session.buzz();
  assert.equal(session.phase, 'ANSWERING', 'nobody named yet');
  session.adjudicate(true);
  assert.equal(session.phase, 'ATTRIBUTING', 'now say who it was');

  session.attribute('p2');
  assert.equal(session.phase, 'RESULT');
  assert.equal(log.events[0]!.playerId, 'p2');
  assert.equal(log.events[0]!.verdict, 'correct');
});

test('local: buzzing is refused once nobody is left, and while paused', () => {
  const { session, clock } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.pause();
  assert.equal(session.canBuzz, false);
  session.buzz();
  assert.equal(session.phase, 'REVEALING', 'a paused game ignores the buzzer');
});

test('debug: reset stage drops that stage\'s events and rewinds', () => {
  const { session, clock, log } = build('local', players, [stage(), stage({ id: 'st2' })]);
  session.start();
  clock.elapsed = 9000;
  session.buzz();
  session.attribute('p1');
  session.adjudicate(false);
  assert.equal(log.events.length, 1);

  session.resetStage();
  assert.equal(log.events.length, 0, 'no double counting on a replay');
  assert.equal(session.elapsed, 0);
  assert.equal(session.phase, 'HOLD');
  assert.equal(session.isLockedOut('p1'), false, 'lockouts clear too');
});

test('debug: seeking past the end while paused does not kill the stage', () => {
  const { session } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  session.pause();
  session.seek(60_000);
  assert.equal(session.progress, 1);
  assert.equal(session.phase, 'REVEALING', 'still playable');
  session.seek(1000);
  assert.equal(session.phase, 'HOLD', 'and it can go back');
});

test('session ends after the last stage', async () => {
  const { session } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  session.submitGuess('sunflower');
  // `next()` is async because it awaits any applicable guess layers first (§13).
  await session.next();
  assert.equal(session.phase, 'SESSION_END');
});

// --- Sticker round ---------------------------------------------------------

test('face matcher: full name, alias, and a typo', () => {
  const faces = [face('Marie Dupont', { aliases: ['Mimi'] }), face('Jean Rousseau')];

  assert.equal(matchFace('Marie Dupont', faces).kind, 'hit');
  assert.equal(matchFace('  marie   DUPONT ', faces).kind, 'hit', 'normalised like any answer');
  assert.equal(matchFace('Mimi', faces).kind, 'hit', 'alias');
  assert.equal(matchFace('Marie Dupnt', faces).kind, 'hit', 'one typo forgiven');
  assert.equal(matchFace('Someone Else', faces).kind, 'miss');

  const hit = matchFace('jean rousseau', faces);
  assert.equal(hit.kind === 'hit' && hit.face.name, 'Jean Rousseau');
});

test('face matcher: one word names someone only when it is unambiguous', () => {
  const two = [face('Marie Dupont'), face('Marie Rousseau')];
  assert.equal(matchFace('Dupont', two).kind, 'hit', 'surname is unique');
  assert.equal(matchFace('Marie', two).kind, 'miss', 'two Maries: names neither');
  assert.deepEqual(ambiguousTokens(two), ['marie']);

  const one = [face('Marie Dupont'), face('Jean Rousseau')];
  assert.equal(matchFace('Marie', one).kind, 'hit', 'now it is unique');
  assert.deepEqual(ambiguousTokens(one), []);
});

test('face matcher: a name already unmasked reports a repeat, not a miss', () => {
  const faces = [face('Ada Lovelace')];
  const named = new Set([faces[0]!.id]);
  const guess = matchFace('Ada Lovelace', faces, named);
  assert.equal(guess.kind, 'repeat');
  assert.equal(guess.kind === 'repeat' && guess.face.name, 'Ada Lovelace');
});

test('sticker stage: a correct name peels one sticker and leaves the stage running', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();

  assert.equal(session.isStickers, true);
  assert.equal(session.facesRemaining, 3);
  assert.equal(session.canChooseMode, false, 'no guess-mode ladder on a sticker round');
  assert.equal(session.prompt?.kind, 'text');

  session.submitGuess('Dupont');
  assert.equal(session.phase, 'HOLD', 'still playing — this is the whole point');
  assert.equal(session.facesRemaining, 2);
  assert.equal(log.events.length, 1);
  assert.equal(log.events[0]!.note, 'Marie Dupont', 'the event says which face');
  // facePoints 2 × full speed × no hints = 200.
  assert.equal(log.events[0]!.points, 200);
});

test('sticker stage: wrong names are free, repeats do not double-score', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();

  session.submitGuess('Nobody At All');
  assert.equal(log.events.length, 0, 'a miss logs nothing');
  assert.equal(session.phase, 'HOLD', 'and does not end the stage');

  session.submitGuess('Ada Lovelace');
  session.submitGuess('Ada Lovelace');
  assert.equal(log.events.length, 1, 'the repeat scores nothing');
  assert.equal(session.facesRemaining, 2);
});

test('sticker stage: naming everyone ends the stage and totals every face', () => {
  // Timed, because the point of this one is that the score decays with the
  // clock — and an untimed round has no clock to decay against.
  const timed = stickerStage({ timeLimitMs: 30_000 });
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [timed]);
  session.start();

  session.submitGuess('Marie Dupont');
  clock.elapsed = 5000 + 30_000 * 0.5; // half the limit gone
  session.submitGuess('Rousseau');
  session.submitGuess('Ada Lovelace');

  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'correct');
  assert.equal(log.events.length, 3);

  // 200 at full speed, then two at half: 2 × 0.5 × 100 = 100 each.
  assert.deepEqual(log.events.map((e) => e.points), [200, 100, 100]);

  const faces = session.lastResult?.faces;
  assert.equal(faces?.named.length, 3);
  assert.equal(faces?.missed.length, 0);
  assert.equal(faces?.points, 400, 'the tally is the sum of every face');

  // And the fold agrees, because a sticker stage is just several events.
  assert.equal(session.scoreboard().rows[0]!.perStage['st_faces'], 400);
});

test('sticker stage: the timer ends it, keeping whatever was named', () => {
  // A sticker round is untimed unless the author turns a limit on, so this
  // test has to ask for one.
  const timed = stickerStage({ timeLimitMs: 30_000 });
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [timed]);
  session.start();

  session.submitGuess('Ada Lovelace');
  clock.elapsed = 5000 + 30_000;

  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'timeout');
  assert.equal(log.events.length, 1, 'the one name still counts');
  assert.deepEqual(session.lastResult?.faces?.missed.map((f) => f.name), [
    'Marie Dupont',
    'Jean Rousseau',
  ]);
});

test('sticker stage: resetting drops its events and re-masks every face', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();
  session.submitGuess('Marie Dupont');
  session.submitGuess('Ada Lovelace');
  assert.equal(log.events.length, 2);

  session.resetStage();
  assert.equal(log.events.length, 0);
  assert.equal(session.facesRemaining, 3);
  assert.deepEqual(session.namedFaceIds, []);
});

test('sticker stage: local multiplayer skips it rather than stalling the room', () => {
  const roster: Player[] = [
    { id: 'p1', name: 'Ana', colorToken: '--player-1' },
    { id: 'p2', name: 'Bo', colorToken: '--player-2' },
  ];
  const { session, log } = build('local', roster, [stickerStage()]);
  session.start();

  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'skipped');
  assert.equal(session.canBuzz, false);
  assert.equal(log.events.length, 0);
});

test('a zoom stage is untouched by any of this', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  assert.equal(session.isStickers, false);
  assert.equal(session.canChooseMode, true, 'the ladder still works');
  session.submitGuess('sunflower');
  assert.equal(session.phase, 'RESULT');
  assert.equal(log.events.length, 1);
  assert.equal(session.lastResult?.faces, undefined);
});

test('face rects keep their aspect, unlike crops', () => {
  const tall = normaliseFaceRect({ x: 0.5, y: 0.5, w: 0.1, h: 0.3 });
  assert.equal(tall.w, 0.1);
  assert.equal(tall.h, 0.3, 'a face box is not squared');

  const spilling = normaliseFaceRect({ x: 0.95, y: 0.9, w: 0.2, h: 0.3 });
  assert.ok(spilling.x + spilling.w <= 1 + 1e-9, 'clamped back inside the photo');
  assert.ok(spilling.y + spilling.h <= 1 + 1e-9);

  // The crop invariant is still enforced separately.
  assert.equal(normaliseCrop({ x: 0.5, y: 0.5, w: 0.1, h: 0.3 }).w, 0.3);
});

test('validation: a sticker stage needs faces, and every face needs a name', () => {
  const pack = (stages: unknown[]) => ({ id: 'pk', name: 'p', version: 1, stages });

  const empty = validatePack(pack([{ ...stickerStage(), faces: [] }]));
  assert.equal(empty.ok, false);
  assert.ok(empty.issues.some((i) => i.message.includes('no faces')));

  const unnamed = validatePack(pack([{ ...stickerStage(), faces: [face('')] }]));
  assert.equal(unnamed.ok, false);
  assert.ok(unnamed.issues.some((i) => i.message.includes('no name behind')));

  const good = validatePack(pack([stickerStage()]));
  assert.equal(good.ok, true);
  assert.equal(good.pack?.stages[0]!.kind, 'stickers');
  assert.equal(good.pack?.stages[0]!.faces.length, 3);
  assert.ok(
    !good.issues.some((i) => i.message.includes('distractor')),
    'distractors are irrelevant to a sticker round',
  );
});

test('transport: stepping between rounds replays the destination, not double-scores it', () => {
  const { session, log } = build('solo', [SOLO_PLAYER], [stage(), stage({ id: 'st2', answer: 'Zebra' })]);
  session.start();

  assert.equal(session.hasPreviousStage, false, 'nothing before the first');
  assert.equal(session.hasNextStage, true);

  session.submitGuess('sunflower');
  assert.equal(log.events.length, 1);

  session.goToStage(1);
  assert.equal(session.stageIndex, 1);
  assert.equal(session.hasNextStage, false, 'nothing after the last');
  assert.equal(log.events.length, 1, "the first stage's score survives the move");

  // Back, and answer again: the stage restarted from zero, so its old event
  // must have gone with it.
  session.goToStage(0);
  assert.equal(session.elapsed, 0);
  assert.equal(log.events.length, 0, 'the replayed stage was cleared on entry');
  session.submitGuess('sunflower');
  assert.equal(log.events.length, 1, 'and scores once, not twice');
});

test('transport: goToStage refuses to walk off either end', () => {
  const { session } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  session.goToStage(-1);
  assert.equal(session.stageIndex, 0);
  session.goToStage(5);
  assert.equal(session.stageIndex, 0);
});

test('editor bridge: a game rebuilt on an edited pack keeps its other scores', () => {
  const stages = [stage(), stage({ id: 'st2', answer: 'Zebra' }), stage({ id: 'st3', answer: 'Pineapple' })];
  const first = build('solo', [SOLO_PLAYER], stages);
  first.session.start();
  first.session.submitGuess('sunflower');
  first.session.goToStage(1);
  first.session.submitGuess('zebra');
  first.session.goToStage(2);

  // What main.ts parks when the pencil is pressed.
  const parked = {
    stageId: first.session.stage!.id,
    events: first.log.events.map((e) => ({ ...e })),
  };
  assert.equal(parked.events.length, 2);
  const before = first.session.scoreboard().rows[0]!.total;

  // ...and what it rebuilds afterwards, against a pack the editor rewrote.
  const edited = [stages[0]!, { ...stages[1]!, answer: 'Zebra (edited)' }, stages[2]!];
  const second = build('solo', [SOLO_PLAYER], edited);
  second.session.start();
  second.log.replaceAll(parked.events);
  second.session.goToStage(edited.findIndex((s) => s.id === parked.stageId));

  assert.equal(second.session.stageIndex, 2, 'back on the stage being edited');
  assert.equal(second.session.elapsed, 0, 'and playing it from the top');
  assert.equal(second.log.events.length, 2, 'the earlier stages still count');
  assert.equal(second.session.scoreboard().rows[0]!.total, before);
});

test('editor bridge: returning to a stage already answered replays it clean', () => {
  const stages = [stage(), stage({ id: 'st2', answer: 'Zebra' })];
  const { session, log } = build('solo', [SOLO_PLAYER], stages);
  session.start();
  session.submitGuess('sunflower');

  const parked = { stageId: 'st1', events: log.events.map((e) => ({ ...e })) };

  const second = build('solo', [SOLO_PLAYER], stages);
  second.session.start();
  second.log.replaceAll(parked.events);
  second.session.goToStage(0);

  assert.equal(second.log.events.length, 0, "the edited stage's own score was dropped");
  second.session.submitGuess('sunflower');
  assert.equal(second.log.events.length, 1, 'so answering again scores once');
});

test('validation: title and sticker graphic survive a round trip', () => {
  const raw = {
    ...stickerStage(),
    title: '  Summer camp, 1998  ',
    stickerImageId: 'stk_1',
  };
  const result = validatePack({ id: 'pk', name: 'p', version: 1, stages: [raw] });
  assert.equal(result.ok, true);
  assert.equal(result.pack?.stages[0]!.title, 'Summer camp, 1998', 'trimmed');
  assert.equal(result.pack?.stages[0]!.stickerImageId, 'stk_1');

  // An empty title is dropped rather than stored as ''.
  const blank = validatePack({
    id: 'pk',
    name: 'p',
    version: 1,
    stages: [{ ...stickerStage(), title: '   ' }],
  });
  assert.equal(blank.pack?.stages[0]!.title, undefined);
});

test('validation: an old pack with no kind is still a zoom stage', () => {
  const { kind: _kind, faces: _faces, ...legacy } = stage();
  const result = validatePack({ id: 'pk', name: 'p', version: 1, stages: [legacy] });
  assert.equal(result.ok, true);
  assert.equal(result.pack?.stages[0]!.kind, 'zoom');
  assert.deepEqual(result.pack?.stages[0]!.faces, []);
});

// ---------------------------------------------------------------------------
// Bulk image import
// ---------------------------------------------------------------------------

const file = (name: string, type = 'image/jpeg', path?: string) =>
  ({ name, type, ...(path ? { webkitRelativePath: path } : {}) });

test('bulk import: filename order is play order, counting numerically', () => {
  const { files } = pickImageFiles([
    file('10-tenth.jpg'),
    file('2-second.jpg'),
    file('1-first.jpg'),
  ]);
  assert.deepEqual(
    files.map((f) => f.name),
    ['1-first.jpg', '2-second.jpg', '10-tenth.jpg'],
    'a plain string sort would put 10 before 2 and scramble the run',
  );
});

test('bulk import: a folder picker keeps subfolders together', () => {
  const { files } = pickImageFiles([
    file('b.jpg', 'image/jpeg', 'pack/round-2/b.jpg'),
    file('a.jpg', 'image/jpeg', 'pack/round-2/a.jpg'),
    file('z.jpg', 'image/jpeg', 'pack/round-1/z.jpg'),
  ]);
  assert.deepEqual(
    files.map((f) => f.webkitRelativePath),
    ['pack/round-1/z.jpg', 'pack/round-2/a.jpg', 'pack/round-2/b.jpg'],
    'sorted by path, so round-1 does not interleave with round-2',
  );
});

test('bulk import: non-images are dropped and counted', () => {
  const { files, skipped } = pickImageFiles([
    file('.DS_Store', ''),
    file('notes.txt', 'text/plain'),
    file('pack.zigg.json', 'application/json'),
    file('marie-curie.jpg'),
    // Some platforms hand over an empty `type`; the extension has to carry it.
    file('rosalind-franklin.PNG', ''),
  ]);
  assert.deepEqual(files.map((f) => f.name), ['marie-curie.jpg', 'rosalind-franklin.PNG']);
  assert.equal(skipped, 3);
});

test('bulk import: a filename somebody typed becomes the answer', () => {
  assert.equal(answerFromFilename('marie-curie.jpg'), 'Marie Curie');
  assert.equal(answerFromFilename('the_eiffel_tower.png'), 'The Eiffel Tower');
  assert.equal(answerFromFilename('01-mount fuji.jpeg'), 'Mount Fuji', 'ordering prefix stripped');
  assert.equal(answerFromFilename('007. james bond.jpg'), 'James Bond');
  assert.equal(answerFromFilename('folder/sub/notre dame.jpg'), 'Notre Dame', 'path dropped');
  assert.equal(answerFromFilename('iPhone in a McDonald bag.jpg'), 'iPhone In A McDonald Bag',
    'words that already carry a capital are left alone');
});

test('bulk import: a four-digit lead is a year, not an ordering prefix', () => {
  assert.equal(answerFromFilename('2001-a-space-odyssey.jpg'), '2001 A Space Odyssey');
});

test('bulk import: camera filenames are left blank rather than guessed wrong', () => {
  // "Img 4823" would validate cleanly and ship broken. An empty answer is an
  // error the editor puts in front of the author instead.
  for (const name of [
    'IMG_4823.JPG',
    'DSC01234.jpg',
    'PXL_20240817_141233.jpg',
    '20240817_141233.jpg',
    'Screenshot 2024-08-17 at 14.12.33.png',
    'photo.jpeg',
    'untitled.png',
    'P1010023.JPG',
    '1984.jpg',
  ]) {
    assert.equal(answerFromFilename(name), '', `${name} carries no answer`);
  }
});

test('bulk import: a camera prefix inside a real name does not blank it', () => {
  assert.equal(answerFromFilename('paris.jpg'), 'Paris', 'the "p" rule needs digits after it');
  assert.equal(answerFromFilename('pic-of-the-cathedral.jpg'), 'Pic Of The Cathedral');
  assert.equal(answerFromFilename('imgur-logo.png'), 'Imgur Logo');
  assert.equal(answerFromFilename('scandinavia.jpg'), 'Scandinavia');
});

test('a half-authored pack survives its own export', () => {
  // What bulk import produces from a folder of phone photographs: an image on
  // every stage, an answer on only the ones whose filename carried a name.
  // Export does not validate, so this shape reaches a .zigg.json — and the
  // importer refusing it would destroy the work that made it.
  const drafts = {
    id: 'pk',
    name: 'Family quiz',
    version: 1,
    stages: [
      { ...stage(), id: 'a', answer: 'Marie Curie' },
      { ...stage(), id: 'b', answer: '' },
      { ...stage(), id: 'c', answer: '' },
    ],
  };

  const strict = validatePack(drafts);
  assert.equal(strict.ok, false, "the editor's own panel still says these must be fixed");
  assert.equal(strict.issues.filter((i) => i.level === 'error').length, 2);

  const onImport = validatePack(drafts, { strict: false });
  assert.equal(onImport.ok, true, 'but import accepts the draft rather than throwing it away');
  assert.equal(onImport.pack?.stages.length, 3, 'every stage survives, blank answers included');
  assert.equal(onImport.issues.filter((i) => i.level === 'error').length, 0);
  assert.equal(
    onImport.issues.filter((i) => i.level === 'warning').length,
    2,
    'the unfinished stages are still reported, just not fatally',
  );
});

test('lenient import still refuses a file that is not a pack', () => {
  // What relaxes is completeness, never structure.
  for (const bad of [
    null,
    'a string',
    { name: 'p', version: 2, stages: [] },
    { name: 'p', version: 1 },
    { name: '   ', version: 1, stages: [] },
  ]) {
    assert.equal(validatePack(bad, { strict: false }).ok, false, `${JSON.stringify(bad)} is refused`);
  }
});

test('an unfinished sticker round is a draft on import, an error in the editor', () => {
  const raw = { ...stickerStage(), faces: [{ id: 'f1', rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, name: '' }] };
  const pack = { id: 'pk', name: 'p', version: 1, stages: [raw] };

  assert.equal(validatePack(pack).ok, false, 'a nameless sticker is red while authoring');
  const imported = validatePack(pack, { strict: false });
  assert.equal(imported.ok, true, 'but the file still imports');
  assert.equal(imported.pack?.stages[0]!.faces.length, 1, 'and the face is not dropped');
});

// ---------------------------------------------------------------------------
// Sticker rounds are untimed by default
// ---------------------------------------------------------------------------

test('a sticker round has no clock unless the author turns one on', () => {
  assert.equal(stageDurationMs(stickerStage()), null, 'absent timeLimitMs means untimed');
  assert.equal(
    stageDurationMs(stickerStage({ timeLimitMs: 60_000 })),
    60_000,
    'and present means timed',
  );
  // revealDurationMs is inherited from the zoom default and must not leak in
  // as a clock — that reuse is exactly what made untimed impossible before.
  assert.equal(stickerStage().revealDurationMs, 30_000, 'the field is still there');
  assert.equal(stageDurationMs(stage()), 30_000, 'a zoom stage is unaffected');
});

test('an untimed sticker round runs past any clock without ending', () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();
  session.submitGuess('Ada Lovelace');

  // Well past the reveal duration a timed round would have died at.
  clock.elapsed = 5000 + 30_000;
  assert.equal(session.phase, 'REVEALING', 'still going');
  clock.elapsed = 60 * 60 * 1000;
  assert.equal(session.phase, 'REVEALING', 'still going an hour later');
  assert.equal(session.progress, 0, 'there is no clock to be a fraction of');

  // Only naming everyone ends it.
  session.submitGuess('Marie Dupont');
  session.submitGuess('Jean Rousseau');
  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'correct');
  assert.equal(log.events.length, 3, 'every face scored');
});

test('an untimed round pays full marks per face, since there is no clock to beat', () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();
  clock.elapsed = 45_000; // late, on a timed round this would be worth ~nothing
  session.submitGuess('Ada Lovelace');

  // facePoints 2 → 200 at progress 0, and progress cannot move.
  assert.equal(log.events[0]!.points, 200, 'naming everyone is the challenge, not naming fast');
});

test('a time limit round-trips through validation, untimed stays untimed', () => {
  const roundTrip = (over: Partial<Stage>) =>
    validatePack({ id: 'pk', name: 'p', version: 1, stages: [stickerStage(over)] })
      .pack?.stages[0]!;

  assert.equal(roundTrip({ timeLimitMs: 90_000 })?.timeLimitMs, 90_000);
  assert.equal(roundTrip({})?.timeLimitMs, undefined, 'absent stays absent');
  // Anything that is not a positive number means "no clock" rather than a
  // clock of zero, which would end the round the instant it began.
  for (const junk of [0, -1, NaN, null, 'soon']) {
    assert.equal(
      roundTrip({ timeLimitMs: junk as never })?.timeLimitMs,
      undefined,
      `${String(junk)} means untimed`,
    );
  }
  // A zoom stage never picks one up, even if a file carries it.
  const zoom = validatePack({ id: 'pk', name: 'p', version: 1, stages: [stage({ timeLimitMs: 60_000 })] });
  assert.equal(zoom.pack?.stages[0]!.timeLimitMs, undefined);
});

// ---------------------------------------------------------------------------
// Answering while paused
// ---------------------------------------------------------------------------

test('solo: a paused reveal still takes an answer, scored where it froze', () => {
  // Pause exists to stop the frame so it can be studied; the natural next move
  // is to say what it is. Refusing meant typing, pressing Enter, and watching
  // nothing at all happen.
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 5000 + 30_000 * 0.4;
  const frozen = session.progress;
  session.pause();

  session.submitGuess('Sunflower');

  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'correct');
  assert.equal(log.events.length, 1);
  assert.equal(log.events[0]!.progress, frozen, 'scored at the frozen progress, not 0 and not 1');
  // 5 × 100 × 0.6 for the 40% revealed, then two auto hints (5s and 15s) at
  // 10% each: 300 × 0.8.
  assert.equal(log.events[0]!.hintsUsed, 2);
  assert.equal(log.events[0]!.points, 240);
});

test('solo: a wrong answer while paused still resolves rather than doing nothing', () => {
  const { session, clock } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.pause();
  session.submitGuess('Daisy');
  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'incorrect');
});

test('resolving clears the pause, so the result is built into a settled state', () => {
  // Otherwise the transport claims to be paused through the result, and P on
  // the countdown resumes instead of holding — backwards on the first press.
  const { session, clock } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 8000;
  session.pause();
  assert.equal(session.paused, true);

  session.submitGuess('Sunflower');
  assert.equal(session.paused, false, 'the flag does not survive into RESULT');
});

test('an untimed sticker round can be answered while paused too', () => {
  const { session, clock, log } = build('solo', [SOLO_PLAYER], [stickerStage()]);
  session.start();
  clock.elapsed = 9000; // past the hold, so the phase is unambiguous
  session.pause();
  session.submitGuess('Ada Lovelace');
  assert.equal(log.events.length, 1, 'the name landed');
  assert.equal(session.phase, 'REVEALING', 'and the round keeps going — one face is not all of them');
  assert.equal(session.facesRemaining, 2);
});

test('a paused game still ignores the buzzer', () => {
  // Typing an answer is a solo act; claiming the buzzer during a host's
  // timeout is not, so this one stays refused.
  const players: Player[] = [
    { id: 'p1', name: 'Ann', colorToken: '--player-1' },
    { id: 'p2', name: 'Bo', colorToken: '--player-2' },
  ];
  const { session, clock } = build('local', players, [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.pause();
  assert.equal(session.canBuzz, false);
});

// ---------------------------------------------------------------------------
// Host claim: the tag is the control
// ---------------------------------------------------------------------------

const room = (): Player[] => [
  { id: 'p1', name: 'Ann', colorToken: '--player-1' },
  { id: 'p2', name: 'Bo', colorToken: '--player-2' },
];

test('claiming freezes the reveal and hands the round straight to that player', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 5000 + 30_000 * 0.2;

  session.claim('p2');

  assert.equal(session.phase, 'ANSWERING', 'no attribution step — the host already said who');
  assert.equal(session.currentPlayerId, 'p2');
  assert.equal(clock.isRunning, false, 'the reveal is frozen at the moment of the click');
  assert.equal(session.answerIsTimed, false, 'and there is no window to run out');
  assert.equal(session.answerRemaining, 0);
});

test('a claimed answer never times out on its own', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.claim('p1');

  // The buzz path would have failed the player at answerWindowMs. This one has
  // no clock running at all, so there is nothing to fire.
  assert.equal(session.phase, 'ANSWERING');
  assert.equal(session.answerRemaining, 0, 'reads as no window rather than a full one');
});

test('the verdict on a claim scores at the frozen reveal, and ends the round', () => {
  const { session, clock, log } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 5000 + 30_000 * 0.5;
  session.claim('p2');
  session.adjudicate(true);

  assert.equal(session.phase, 'RESULT');
  assert.equal(session.lastResult?.outcome, 'correct');
  assert.equal(log.events.length, 1);
  assert.equal(log.events[0]!.playerId, 'p2');
  // Half revealed on cash, less two auto hints unlocked by 20s: 250 × 0.8.
  assert.equal(log.events[0]!.points, 200);
  assert.equal(session.scoreboard().rows.find((r) => r.playerId === 'p2')?.total, 200);
});

test('a wrong claim costs the penalty and the cooldown, like a wrong buzz', () => {
  const { session, clock, log } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.claim('p1');
  session.adjudicate(false);

  assert.equal(log.events[0]!.verdict, 'incorrect');
  assert.equal(session.isLockedOut('p1'), true, 'still on cooldown');
  assert.equal(session.phase, 'REVEALING', 'and the round carries on for everyone else');
});

test('claiming is refused for anyone on cooldown, and outside a live round', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.claim('p1');
  session.adjudicate(false);
  assert.equal(session.isLockedOut('p1'), true);

  session.claim('p1');
  assert.equal(session.phase, 'REVEALING', 'a player serving a cooldown cannot be given the round');

  session.claim('nobody');
  assert.equal(session.phase, 'REVEALING', 'and neither can someone who is not playing');

  session.claim('p2');
  session.adjudicate(true);
  assert.equal(session.phase, 'RESULT');
  session.claim('p2');
  assert.equal(session.phase, 'RESULT', 'the result screen is not a live round');
});

test('claiming works while paused, and the pause does not survive the verdict', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 7000;
  session.pause();

  session.claim('p1');
  assert.equal(session.phase, 'ANSWERING', 'someone shouting during a pause is still answering');

  session.adjudicate(true);
  assert.equal(session.phase, 'RESULT');
  assert.equal(session.paused, false);
});

test('solo has no claim path at all', () => {
  const { session, clock } = build('solo', [SOLO_PLAYER], [stage()]);
  session.start();
  clock.elapsed = 6000;
  session.claim(SOLO_PLAYER.id);
  assert.equal(session.phase, 'REVEALING', 'nothing happened');
});

test('cancelling a claim logs nothing and hands the reveal back', () => {
  const { session, clock, log } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 5000 + 30_000 * 0.3;
  const frozen = session.progress;

  session.claim('p1');
  assert.equal(session.phase, 'ANSWERING');

  session.cancelClaim();

  assert.equal(session.phase, 'REVEALING', 'the round carries on');
  assert.equal(session.currentPlayerId, null, 'nobody is mid-answer');
  assert.equal(clock.isRunning, true, 'and the clock is going again');
  assert.equal(session.progress, frozen, 'from exactly where it froze');
  assert.equal(log.events.length, 0, 'no score event either way');
  assert.equal(session.isLockedOut('p1'), false, 'and no cooldown — a slip is not a wrong answer');
});

test('cancelling during the hold goes back to HOLD, not REVEALING', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 2000; // still holding
  session.claim('p2');
  session.cancelClaim();
  assert.equal(session.phase, 'HOLD', 'the hold had not finished, so it has not started revealing');
});

test('cancelling a claim made while paused leaves the game paused', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 7000;
  session.pause();
  session.claim('p1');

  session.cancelClaim();
  assert.equal(session.phase, 'REVEALING');
  assert.equal(session.paused, true, 'cancelling is not a resume');
  assert.equal(clock.isRunning, false, 'so the clock stays stopped');

  session.resume();
  assert.equal(clock.isRunning, true, 'and resuming still works afterwards');
});

test('a buzz cannot be cancelled — only a claim can', () => {
  // Withdrawing a buzz would make buzzing free, which is the one thing the
  // answer window exists to prevent.
  const buzzSource: BuzzSource = { start() {}, stop() {} };
  const rules = { ...DEFAULT_RULES, attributionTiming: 'before' as const };
  const clock = new Clock();
  const log = new EventLog(defaultScoring(rules, { penaliseWrong: true }));
  const session = new Session({
    mode: 'local',
    pack: { id: 'pk', name: 'test', version: 1, stages: [stage()] },
    players: room(),
    rules,
    clock,
    log,
    guessModes,
    hints: wordHints(() => 'auto'),
    faceMatcher: matchFace,
    buzzSource,
  });
  session.start();
  clock.elapsed = 6000;

  session.buzz({ timestamp: 0, source: 'network', playerId: 'p1' });
  assert.equal(session.phase, 'ANSWERING');
  assert.equal(session.answerIsTimed, true, 'a buzz is on the clock');

  session.cancelClaim();
  assert.equal(session.phase, 'ANSWERING', 'refused — the player still has to answer');
});

test('cancelling is refused anywhere but a live claim', () => {
  const { session, clock } = build('local', room(), [stage()]);
  session.start();
  clock.elapsed = 6000;

  session.cancelClaim();
  assert.equal(session.phase, 'REVEALING', 'nothing to cancel mid-reveal');

  session.claim('p1');
  session.adjudicate(true);
  assert.equal(session.phase, 'RESULT');
  session.cancelClaim();
  assert.equal(session.phase, 'RESULT', 'a settled round is not withdrawable');
});
