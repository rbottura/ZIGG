/**
 * The composition root.
 *
 * Every concrete strategy is chosen here and injected downward. `core/` is
 * given interfaces and never learns which implementation it got — which is
 * what lets a filter hint, a second reveal, a geo layer or a network buzz
 * source land later without an edit inside `core/`.
 */

import './ui/theme/tokens.css';
import './ui/theme/dark.css';
import './ui/theme/paper.css';
import './ui/base.css';
import './ui/game.css';
import './ui/editor.css';

import { Clock } from './core/clock.ts';
import { EventLog } from './core/log.ts';
import { Session } from './core/session.ts';
import {
  DEFAULT_RULES,
  SOLO_PLAYER,
  type Pack,
  type Player,
  type RulesConfig,
  type ScoreEvent,
  type SessionMode,
} from './core/types.ts';

import { zoomReveal } from './reveal/zoom.ts';
import { guessModes, guessModeList } from './guess/index.ts';
import { matchFace } from './guess/faces.ts';
import { wordHints } from './hints/word.ts';
import { keyboardBuzz } from './buzz/keyboard.ts';
import { defaultScoring } from './scoring/default.ts';
import { layerRegistry } from './layers/types.ts';

import { KEYS, kv, packs, roster, settings, usingMemoryFallback } from './content/store.ts';
import { ensureSeedPack } from './content/seed.ts';

import { clear, el } from './ui/dom.ts';
import { createHomeScreen } from './ui/home.ts';
import { createLobby } from './ui/lobby.ts';
import { createPlayScreen } from './ui/play.ts';
import { createCorrectionScreen } from './ui/correction.ts';
import { createFinalScreen } from './ui/scoreboard.ts';
import { createEditorScreen } from './editor/editor.ts';

/**
 * The shared spacebar buzzer, off for now.
 *
 * It answered "who got in first", which needs a race to be worth anything —
 * and a room around one screen does not have one: everyone hears who spoke.
 * What the host actually needs is to say *which player*, which the clickable
 * tags in the controls now do, and the spacebar is free to be pause in local
 * multiplayer the way it already is in solo.
 *
 * Everything behind it still works. `buzz()`, the attribution picker and the
 * answer window are intact and tested; flip this to `true` to get the buzzer
 * back, which is what a phone-based `BuzzSource` would want.
 */
const BUZZER_ENABLED: boolean = false;

const THEMES = [
  { id: 'dark', label: 'Darkroom' },
  { id: 'paper', label: 'Paper' },
];

const root = document.getElementById('app')!;

// --- Injected strategies ---------------------------------------------------

/**
 * `rules` is a single mutable object read live by every strategy below, so a
 * change from the debug bar lands on the stage already in progress instead of
 * waiting for the next session.
 */
let rules: RulesConfig = { ...DEFAULT_RULES };

const reveal = zoomReveal(() => rules.easing);
const hints = wordHints(() => rules.hintMode);

// --- App state -------------------------------------------------------------

let availablePacks: Pack[] = [];
let selectedPackId = '';
let players: Player[] = [];
let session: Session | null = null;
let teardown: (() => void) | null = null;

/**
 * A game held open across a trip to the editor.
 *
 * The `Session` itself can't survive: the pack is edited underneath it and it
 * caches stages by reference. So the trip captures what a game *is* — who is
 * playing, where they were, and the event log the scoreboard folds — and
 * rebuilds against the reloaded pack on the way back. Nothing else in the app
 * knows this happened.
 */
type SuspendedGame = {
  mode: SessionMode;
  players: Player[];
  packId: string;
  stageId: string;
  events: ScoreEvent[];
};

let suspended: SuspendedGame | null = null;

// --- Theme -----------------------------------------------------------------

function currentTheme(): string {
  return document.documentElement.dataset.theme ?? 'dark';
}

function applyTheme(id: string): void {
  document.documentElement.dataset.theme = THEMES.some((t) => t.id === id) ? id : 'dark';
  void kv.set(KEYS.theme, currentTheme());
}

// --- Screen plumbing -------------------------------------------------------

function mount(node: HTMLElement, dispose?: () => void): void {
  teardown?.();
  teardown = dispose ?? null;
  clear(root);
  root.appendChild(node);
}

function screen(children: HTMLElement[], centered = true): HTMLElement {
  return el('div', { class: `screen${centered ? ' screen--center' : ''}` }, children);
}

function endSession(): void {
  session?.dispose();
  session = null;
}

// --- Screens ---------------------------------------------------------------

function showLoading(message = 'Preparing the first pack…'): void {
  mount(screen([el('div', { class: 'card center' }, [el('p', { class: 'muted', text: message })])]));
}

function showHome(): void {
  // Reaching the menu is abandoning whatever was parked.
  suspended = null;
  endSession();
  mount(
    screen([
      createHomeScreen({
        packs: availablePacks,
        selectedPackId,
        onSelectPack: (id) => {
          selectedPackId = id;
          void kv.set(KEYS.lastPackId, id);
        },
        onSolo: () => startSession('solo', [SOLO_PLAYER]),
        onLocal: showLobby,
        onEditor: openEditor,
        themes: THEMES,
        currentTheme: currentTheme(),
        onTheme: (id) => {
          applyTheme(id);
          showHome();
        },
        memoryOnly: usingMemoryFallback,
      }).el,
    ]),
  );
}

function showLobby(): void {
  mount(
    screen([
      createLobby({
        initial: players,
        onChange: (next) => {
          players = next;
          void roster.save(next);
        },
        onStart: (next) => {
          players = next;
          void roster.save(next);
          startSession('local', next);
        },
        onCancel: showHome,
      }).el,
    ]),
  );
}

function selectedPack(): Pack | undefined {
  return availablePacks.find((p) => p.id === selectedPackId) ?? availablePacks[0];
}

function startSession(
  mode: SessionMode,
  sessionPlayers: Player[],
  resume?: { stageId: string; events: ScoreEvent[] },
): void {
  const pack = selectedPack();
  if (!pack || pack.stages.length === 0) {
    showHome();
    return;
  }

  endSession();

  // Wrong answers are free in solo and cost `wrongBuzzPenalty` in local: with a
  // shared buzzer a free wrong guess is a dominant strategy (§9).
  const scoring = defaultScoring(rules, { penaliseWrong: mode === 'local' });
  const log = new EventLog(scoring);

  session = new Session({
    mode,
    pack,
    players: sessionPlayers,
    rules,
    clock: new Clock(),
    answerClock: new Clock(),
    log,
    guessModes,
    hints,
    faceMatcher: matchFace,
    buzzSource: mode === 'local' && BUZZER_ENABLED ? keyboardBuzz() : undefined,
    layers: layerRegistry,
    layerHost: () => document.querySelector<HTMLElement>('.stage__frame'),
  });

  const active = session;
  const play = createPlayScreen({
    session: active,
    reveal,
    scoring,
    guessModes: guessModeList,
    rules,
    themes: THEMES,
    currentTheme,
    onTheme: applyTheme,
    onRulesChange: () => void settings.saveRules(rules),
    onExit: showHome,
    onFinish: () => showCorrection(active, mode),
    onEditStage: () => suspendIntoEditor(active, mode),
  });

  mount(play.el, () => play.dispose());
  active.start();

  if (!resume) return;

  // Restore first, then jump: `goToStage` clears the destination's events on
  // the way in, which is what makes returning to an edited stage a clean
  // replay rather than a double score.
  log.replaceAll(resume.events);
  const index = pack.stages.findIndex((s) => s.id === resume.stageId);
  active.goToStage(index >= 0 ? index : 0);
}

/**
 * Leave the round for the editor without ending the game.
 *
 * The pack is about to be rewritten under this session, so the session is
 * torn down and its state parked in `suspended`. `resumeSuspendedGame` builds
 * a fresh one against whatever comes back out of the editor.
 */
function suspendIntoEditor(active: Session, mode: SessionMode): void {
  const stage = active.stage;
  if (!stage) return;

  suspended = {
    mode,
    players: [...active.roster],
    packId: active.pack.id,
    stageId: stage.id,
    events: active.log.events.map((e) => ({ ...e })),
  };

  endSession();
  openEditor({ packId: active.pack.id, stageId: stage.id });
}

/**
 * `at` is where the editor was left. Resuming there rather than where the game
 * was parked is the point: flipping to another stage to fix it and pressing
 * Back should drop you into *that* round, ready to test it.
 */
async function resumeSuspendedGame(at?: { packId: string; stageId: string } | null): Promise<void> {
  const game = suspended;
  suspended = null;
  if (!game) return;

  await refreshPacks();

  const packId = at?.packId ?? game.packId;
  const stageId = at?.stageId ?? game.stageId;
  selectedPackId = packId;

  // The pack could have been deleted while we were away, or emptied of the
  // stage we came from; both land the player on the menu rather than a crash.
  const pack = availablePacks.find((p) => p.id === packId);
  if (!pack || pack.stages.length === 0) {
    showHome();
    return;
  }

  // Editing across packs keeps the roster and mode but not the scores: they
  // belong to stage ids in the pack that was left behind.
  const events = packId === game.packId ? game.events : [];
  startSession(game.mode, game.players, { stageId, events });
}

function showCorrection(finished: Session, mode: SessionMode): void {
  mount(
    screen([
      createCorrectionScreen({
        log: finished.log,
        pack: finished.pack,
        players: finished.roster,
        onFinalise: () => showFinal(finished, mode),
      }).el,
    ]),
  );
}

function showFinal(finished: Session, mode: SessionMode): void {
  mount(
    screen([
      createFinalScreen({
        log: finished.log,
        pack: finished.pack,
        players: finished.roster,
        soloMode: mode === 'solo',
        onPlayAgain: () => startSession(mode, [...finished.roster]),
        onMenu: showHome,
      }).el,
    ]),
  );
}

function openEditor(focus?: { packId: string; stageId: string }): void {
  endSession();
  const url = new URL(window.location.href);
  url.searchParams.set('editor', '');
  history.pushState({}, '', url);
  void showEditor(focus);
}

async function showEditor(focus?: { packId: string; stageId: string }): Promise<void> {
  const editor = await createEditorScreen({
    ...(focus ? { focus } : {}),
    onExit: async (at) => {
      const url = new URL(window.location.href);
      url.searchParams.delete('editor');
      history.pushState({}, '', url);
      // A game parked by the transport's pencil goes straight back to its
      // round; anything else was opened from the menu and returns there.
      if (suspended) await resumeSuspendedGame(at);
      else {
        await refreshPacks();
        showHome();
      }
    },
  });
  mount(editor.el);
}

// --- Boot ------------------------------------------------------------------

async function refreshPacks(): Promise<void> {
  availablePacks = (await packs.list()).sort((a, b) => a.name.localeCompare(b.name));
  const remembered = await kv.get<string>(KEYS.lastPackId, '');
  selectedPackId =
    availablePacks.find((p) => p.id === remembered)?.id ?? availablePacks[0]?.id ?? '';
}

async function boot(): Promise<void> {
  applyTheme(await kv.get<string>(KEYS.theme, 'dark'));
  showLoading();

  rules = { ...DEFAULT_RULES, ...(await settings.loadRules(DEFAULT_RULES)) };
  players = await roster.load();

  try {
    await ensureSeedPack((done, total) => showLoading(`Drawing the seed pack… ${done}/${total}`));
  } catch (err) {
    console.error('[zigg] seeding failed', err);
  }

  await refreshPacks();

  if (new URL(window.location.href).searchParams.has('editor')) {
    await showEditor();
  } else {
    showHome();
  }
}

window.addEventListener('popstate', () => {
  if (new URL(window.location.href).searchParams.has('editor')) {
    void showEditor(
      suspended ? { packId: suspended.packId, stageId: suspended.stageId } : undefined,
    );
    return;
  }
  // Backing out of the editor is the same intent as pressing "Back to the
  // round", so a parked game resumes rather than being dropped on the menu.
  if (suspended) void resumeSuspendedGame();
  else void refreshPacks().then(showHome);
});

void boot();
