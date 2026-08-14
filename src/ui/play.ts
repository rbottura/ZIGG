import type { Session } from '../core/session.ts';
import type { Phase, RulesConfig, Stage } from '../core/types.ts';
import { stageDurationMs } from '../core/types.ts';
import type { RevealStrategy } from '../reveal/types.ts';
import type { ScoringRule } from '../scoring/types.ts';
import type { GuessMode } from '../guess/types.ts';
import { images } from '../content/store.ts';
import { announce, button, el, on, prefersReducedMotion } from './dom.ts';
import { createStageView } from './stage.ts';
import { createControls } from './controls.ts';
import { createHintRail } from './hints.ts';
import { createTransport } from './transport.ts';
import { openSettings } from './settings.ts';
import { attributionCard } from './attribution.ts';
import { adjudicationCard } from './adjudication.ts';
import { resultCard } from './result.ts';
import { findPlayer } from './players.ts';
import { formatPoints } from './scoreboard.ts';

export type PlayScreen = { readonly el: HTMLElement; dispose(): void };

const LIVE: Phase[] = ['HOLD', 'REVEALING'];
const REVEAL_TWEEN_MS = 700;
/**
 * How long a solo player gets to look at the photograph they just named before
 * the next round starts. Long enough to see what it actually was — the whole
 * point of pulling the frame back — and short enough not to be a wait.
 */
const AUTO_ADVANCE_MS = 5000;

/**
 * Binds the session to the view. Nothing here decides anything about the game;
 * it renders `session` and forwards intent back into it.
 */
export function createPlayScreen(deps: {
  session: Session;
  reveal: RevealStrategy;
  scoring: ScoringRule;
  guessModes: GuessMode[];
  rules: RulesConfig;
  themes: { id: string; label: string }[];
  currentTheme: () => string;
  onTheme(id: string): void;
  onRulesChange(): void;
  onExit(): void;
  onFinish(): void;
  /** Jump to the editor on the stage being played, keeping this game alive. */
  onEditStage(): void;
}): PlayScreen {
  const { session, rules } = deps;

  const stageView = createStageView(deps.reveal);
  const hintRail = createHintRail(() => session.revealHint());
  const controls = createControls(deps.guessModes, {
    onModeChange: (id) => session.setGuessMode(id),
    onGuess: (input) => session.submitGuess(input),
    onBuzz: () => session.buzz(),
    onClaim: (playerId) => session.claim(playerId),
  });

  /**
   * The progress bar is the scrubber — one control, not a readout with a
   * developer twin. A range input rather than a styled div so dragging,
   * arrow keys and screen readers all come for free.
   *
   * It runs on *elapsed* time, not `progress`, so the hold is part of the
   * track and you can scrub back into it. `data-phase` keeps the two legible:
   * grey while holding, amber once revealing.
   */
  const progressBar = el('input', {
    class: 'play__progress',
    type: 'range',
    attrs: { min: '0', max: '1000', step: '1', 'aria-label': 'Reveal progress' },
  }) as HTMLInputElement;

  const packName = el('span', { text: session.pack.name });
  const counter = el('span', { class: 'play__count' });
  const phaseLabel = el('span', { class: 'eyebrow' });
  const titleZone = el('div', { class: 'play__title' });

  const transport = createTransport({
    session,
    onPeek: (peeking) => stageView.setPeek(peeking),
    onEdit: () => deps.onEditStage(),
  });

  /** Total time on the clock for this stage: the hold plus the reveal. */
  function stageSpan(): number {
    const stage = session.stage;
    const duration = stage ? stageDurationMs(stage) : null;
    return rules.holdMs + (duration ?? 1);
  }

  /** An untimed stage has nothing to show a bar of, and nothing to scrub. */
  function isUntimed(): boolean {
    const stage = session.stage;
    return !!stage && stageDurationMs(stage) === null;
  }

  // Dragging holds the clock, or it walks out from under the thumb.
  let resumeAfterScrub = false;
  const offScrub = [
    on(progressBar, 'pointerdown', () => {
      resumeAfterScrub = !session.paused;
      session.pause();
    }),
    on(progressBar, 'pointerup', () => {
      if (resumeAfterScrub) session.resume();
      resumeAfterScrub = false;
    }),
    on(progressBar, 'input', () => {
      session.seek((Number(progressBar.value) / 1000) * stageSpan());
      syncProgress();
    }),
  ];

  function syncProgress(): void {
    const value = Math.round((session.elapsed / stageSpan()) * 1000);
    progressBar.value = String(value);
    progressBar.style.setProperty('--p', String(value / 1000));
  }

  const settingsButton = button('Settings', () => {
    openSettings({
      session,
      rules,
      themes: deps.themes,
      currentTheme: deps.currentTheme,
      onTheme: deps.onTheme,
      onRulesChange: deps.onRulesChange,
      onExit: deps.onExit,
    });
  }, { class: 'btn--quiet' });

  const top = el('header', { class: 'play__top' }, [
    el('span', { class: 'row' }, [el('span', { class: 'brand', text: 'ZIGG' }), packName]),
    transport.el,
    el('span', { class: 'row' }, [phaseLabel, counter, settingsButton]),
  ]);

  /**
   * The rail beside the photograph. Hints live here while a stage is running
   * and the result takes it over once one ends — they are alternatives, not a
   * stack, because a hint is a thing you are still using and the result means
   * you are done needing it.
   */
  const resultSlot = el('div', { class: 'play__result' });
  const side = el('div', { class: 'play__side' }, [hintRail.el, resultSlot]);
  const body = el('div', { class: 'play__body' }, [stageView.el, side]);

  let resultView: ReturnType<typeof resultCard> | null = null;

  function closeResult(): void {
    resultView?.dispose();
    resultView = null;
    resultSlot.replaceChildren();
    side.classList.remove('is-result');
  }

  function showResult(content: ReturnType<typeof resultCard>): void {
    closeResult();
    resultView = content;
    resultSlot.appendChild(content.el);
    side.classList.add('is-result');
    resultSlot.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }

  /**
   * Where the buzz cycle happens.
   *
   * Attribution and adjudication used to be modal overlays, which dimmed and
   * blurred the whole screen — including the photograph the room is trying to
   * name. Buzzing freezes the reveal precisely so everyone can keep studying
   * that frame, so covering it was working against the mechanic. They render
   * here instead, in the space the Buzz button occupies, and the image stays
   * untouched.
   */
  const panel = el('div', { class: 'play__panel' });
  const footer = el('div', { class: 'play__controls' }, [panel, controls.el]);

  let panelDispose: (() => void) | null = null;
  let answerCard: ReturnType<typeof adjudicationCard> | null = null;

  function closePanel(): void {
    panelDispose?.();
    panelDispose = null;
    answerCard = null;
    panel.replaceChildren();
    panel.classList.remove('is-open');
    controls.el.hidden = false;
  }

  /** Swaps the guess controls out for the card; they are alternatives, not a stack. */
  function showPanel(content: { el: HTMLElement; dispose(): void }): void {
    closePanel();
    panelDispose = content.dispose;
    panel.appendChild(content.el);
    panel.classList.add('is-open');
    controls.el.hidden = true;
    panel.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  }
  const play = el('div', { class: 'play' }, [progressBar, top, titleZone, body, footer]);

  const root = el('div', { class: 'screen' }, [play]);

  // --- Rendering -----------------------------------------------------------

  /** On a sticker stage this is what the *next* face is worth, not the stage. */
  function currentWorth(): number {
    const basePoints = session.isStickers ? rules.facePoints : session.guessMode.basePoints;
    return deps.scoring.score({
      basePoints,
      progress: session.progress,
      hintsUsed: session.hintsUsed,
      correct: true,
    });
  }

  function renderControls(): void {
    controls.render({
      sessionMode: session.mode,
      phase: session.phase,
      stage: session.stage,
      modeId: session.guessModeId,
      canChooseMode: session.canChooseMode,
      prompt: session.prompt,
      worth: currentWorth(),
      hintsUsed: session.hintsUsed,
      canBuzz: session.canBuzz,
      players: session.roster,
      lockedOut: session.roster.filter((p) => session.isLockedOut(p.id)).map((p) => p.id),
      cooldowns: Object.fromEntries(
        session.roster.map((p) => [p.id, session.cooldownRemaining(p.id)]),
      ),
      stickers: session.isStickers
        ? { named: session.namedFaceIds.length, total: session.faces.length }
        : null,
    });
  }

  function renderHints(): void {
    const stage = session.stage;
    if (!stage) return;
    hintRail.render({
      revealed: session.revealedHints,
      unlocked: session.hintsUnlocked,
      total: Math.min(stage.hints.length, rules.maxHints),
      mode: rules.hintMode,
    });
  }

  function renderChrome(): void {
    const phase = session.phase;
    const running = LIVE.includes(phase) && !session.paused;
    play.dataset.phase = phase;
    play.dataset.running = String(running);
    progressBar.dataset.phase = phase;
    // A bar that can never move reads as a broken bar, and a scrubber that
    // seeks a clock nobody is running is worse than absent.
    progressBar.hidden = isUntimed();
    counter.textContent = `${session.stageIndex + 1} / ${session.stageCount}`;
    // No 'paused' here and nothing written across the photograph: the
    // transport's play icon is the pause indicator.
    phaseLabel.textContent = phaseCopy(phase);
    stageView.setPaused(session.paused);
    transport.sync();

    // The row collapses when a stage has no title, rather than leaving a band
    // of empty chrome above every untitled photograph.
    const title = session.stage?.title ?? '';
    titleZone.textContent = title;
    titleZone.hidden = title.length === 0;
  }

  /**
   * The payoff: pull all the way back once the stage is over.
   *
   * The handle is kept so entering the next stage can cancel it. Without that,
   * advancing inside the tween's 700ms leaves an animation from the *old*
   * stage still driving `renderAt`, which walks the new stage's crop out to
   * fully-zoomed-out over the top of whatever the fresh stage just painted.
   */
  let revealFrame = 0;

  function revealFully(from: number): void {
    cancelReveal();
    if (prefersReducedMotion()) {
      stageView.renderAt(1);
      return;
    }
    const started = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - started) / REVEAL_TWEEN_MS);
      const eased = 1 - (1 - t) ** 3;
      stageView.renderAt(from + (1 - from) * eased);
      revealFrame = t < 1 ? requestAnimationFrame(step) : 0;
    };
    step();
  }

  function cancelReveal(): void {
    if (revealFrame) cancelAnimationFrame(revealFrame);
    revealFrame = 0;
  }

  // --- Session wiring ------------------------------------------------------

  const offs: (() => void)[] = [];

  offs.push(
    session.bus.on('stageEnter', ({ stage }) => {
      closeResult();
      closePanel();
      cancelReveal();
      stageView.setFlash(null);
      void loadStage(stage);
      renderChrome();
      renderHints();
      renderControls();
      announce(`Stage ${session.stageIndex + 1} of ${session.stageCount}.`);
    }),
  );

  offs.push(
    session.bus.on('faceNamed', ({ face, event, remaining }) => {
      stageView.stickers.peel(face.id);
      renderControls();
      announce(
        remaining === 0
          ? `${face.name}. That is everyone.`
          : `${face.name}, ${formatPoints(event.points)}. ${remaining} left.`,
      );
    }),
  );

  offs.push(
    session.bus.on('faceRepeat', ({ face }) => {
      controls.flashRepeat();
      announce(`${face.name} is already named.`);
    }),
  );

  offs.push(
    session.bus.on('tick', ({ progress }) => {
      stageView.renderAt(progress);
      syncProgress();
      renderControls();
    }),
  );

  offs.push(
    session.bus.on('phase', ({ phase }) => {
      renderChrome();
      renderControls();
      switch (phase) {
        case 'ATTRIBUTING':
          showPanel(
            attributionCard(
              session.roster,
              session.roster.filter((p) => session.isLockedOut(p.id)).map((p) => p.id),
              (playerId) => session.attribute(playerId),
              { pendingVerdict: false },
            ),
          );
          break;
        case 'ANSWERING': {
          const stage = session.stage;
          if (!stage) break;
          answerCard = adjudicationCard(
            findPlayer(session.roster, session.currentPlayerId) ?? null,
            stage,
            currentWorth(),
            session.answerIsTimed ? rules.answerWindowMs : null,
            (correct) => session.adjudicate(correct),
            // Only a claim is withdrawable; a buzz has a window and a cost.
            session.answerIsTimed ? undefined : () => session.cancelClaim(),
          );
          answerCard.setRemaining(session.answerRemaining);
          showPanel(answerCard);
          break;
        }
        case 'HOLD':
        case 'REVEALING':
          closeResult();
          closePanel();
          break;
        default:
          break;
      }
    }),
  );

  offs.push(
    session.bus.on('answering', ({ remainingMs }) => {
      answerCard?.setRemaining(remainingMs);
      renderControls();
    }),
  );

  offs.push(session.bus.on('hints', () => renderHints()));
  offs.push(
    session.bus.on('paused', ({ paused }) => {
      renderChrome();
      // Pause holds the between-rounds countdown too, so it is a way to keep
      // looking at the photograph rather than only a way to stop the clock.
      resultView?.setPaused(paused);
    }),
  );
  offs.push(session.bus.on('rejected', () => controls.flashRejected()));

  offs.push(
    session.bus.on('lockout', ({ playerId }) => {
      const player = findPlayer(session.roster, playerId);
      if (player) announce(`${player.name} is locked out.`);
    }),
  );

  offs.push(
    session.bus.on('resolved', (result) => {
      closePanel();
      // The payoff, in whichever currency this stage deals in: a zoom stage
      // pulls all the way back, a sticker stage drops every remaining mask.
      if (result.faces) {
        stageView.stickers.peelAll();
        stageView.setAnswerLabel(
          `${result.stage.answer}. ${result.faces.named.length} of ${result.stage.faces.length} named.`,
        );
        announce(
          result.faces.missed.length === 0
            ? 'Everyone named.'
            : `Missed: ${result.faces.missed.map((f) => f.name).join(', ')}.`,
        );
      } else {
        revealFully(result.event?.progress ?? session.progress);
        stageView.setAnswerLabel(result.stage.answer);
        announce(`The answer was ${result.stage.answer}.`);
      }

      stageView.setFlash(
        result.outcome === 'correct' ? 'correct' : result.outcome === 'incorrect' ? 'incorrect' : null,
      );
      renderChrome();
      renderControls();

      // Solo, and they got it: nothing here needs reading, so a countdown is
      // kinder than a click. Every other ending — a miss, a timeout, or any
      // multiplayer round where the room is reading the standings — waits to
      // be dismissed.
      const autoAdvance = session.mode === 'solo' && result.outcome === 'correct';

      showResult(
        resultCard(
          {
            stage: result.stage,
            outcome: result.outcome,
            event: result.event,
            player: findPlayer(session.roster, result.playerId) ?? null,
            sessionMode: session.mode,
            isLastStage: session.stageIndex >= session.stageCount - 1,
            board: session.mode === 'local' ? session.scoreboard() : null,
            players: session.roster,
            ...(result.faces ? { faces: result.faces } : {}),
            ...(autoAdvance ? { autoAdvanceMs: AUTO_ADVANCE_MS } : {}),
          },
          () => void session.next(),
        ),
      );
    }),
  );

  offs.push(
    session.bus.on('end', () => {
      closeResult();
      deps.onFinish();
    }),
  );

  // --- Keyboard ------------------------------------------------------------

  offs.push(
    on(document, 'keydown', (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target) && event.key !== 'Escape') return;

      if (event.key.toLowerCase() === 'p') {
        event.preventDefault();
        session.togglePause();
        return;
      }

      /**
       * Space pauses, in both modes now. It used to be the shared buzzer in
       * local multiplayer, which outranked everything; with the buzzer off, the
       * most useful thing a host can hit without looking is the one that stops
       * the reveal so the room can argue about it.
       *
       * Still not universal: on the result card it advances, and `isTyping`
       * above already protects the answer field, where a space is just a space.
       */
      if (event.key === ' ' && LIVE.includes(session.phase)) {
        event.preventDefault();
        session.togglePause();
        return;
      }

      // Option shortcuts, solo only: 1–8 belongs to the attribution picker.
      if (session.mode === 'solo' && LIVE.includes(session.phase) && /^[1-4]$/.test(event.key)) {
        const target = controls.options()[Number(event.key) - 1];
        if (target) {
          event.preventDefault();
          target.click();
        }
      }
    }),
  );

  // --- Image loading -------------------------------------------------------

  async function loadStage(stage: Stage): Promise<void> {
    const [url, stickerUrl] = await Promise.all([
      images.url(stage.imageId),
      stage.stickerImageId ? images.url(stage.stickerImageId) : Promise.resolve(null),
    ]);

    // A blank frame used to be indistinguishable from a dark photograph, which
    // made a missing blob impossible to tell from a broken transform. Say so.
    if (!url) {
      console.error(
        `[zigg] stage ${session.stageIndex + 1} ("${stage.answer}") has no image: ` +
          `blob "${stage.imageId}" is not in the store.`,
      );
    }

    // A late resolve for a stage we've already left must not clobber the frame.
    if (session.stage?.id !== stage.id) return;
    await stageView.setStage(stage, url ?? null, stickerUrl ?? null);
    stageView.renderAt(session.progress);

    const next = session.pack.stages[session.stageIndex + 1];
    if (next) void images.url(next.imageId);
  }

  renderChrome();
  renderControls();
  syncProgress();

  return {
    el: root,
    dispose() {
      closeResult();
      closePanel();
      cancelReveal();
      for (const off of [...offs, ...offScrub]) off();
      transport.dispose();
      stageView.destroy();
      root.remove();
    },
  };
}

function phaseCopy(phase: Phase): string {
  switch (phase) {
    case 'HOLD':
      return 'hold';
    case 'REVEALING':
      return 'revealing';
    case 'ATTRIBUTING':
      return 'who buzzed?';
    case 'ANSWERING':
    case 'ADJUDICATING':
      return 'answering';
    case 'RESULT':
      return 'result';
    case 'SESSION_END':
      return 'finished';
    default:
      return '';
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}
