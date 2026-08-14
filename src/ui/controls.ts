import type { GuessModeId, Phase, Player, SessionMode, Stage } from '../core/types.ts';
import type { GuessMode, GuessPrompt } from '../guess/types.ts';
import { button, clear, el } from './dom.ts';
import { playerTag } from './players.ts';

export type ControlsState = {
  sessionMode: SessionMode;
  phase: Phase;
  stage: Stage | null;
  modeId: GuessModeId;
  canChooseMode: boolean;
  prompt: GuessPrompt | null;
  /** What a correct answer is worth at this instant. */
  worth: number;
  hintsUsed: number;
  canBuzz: boolean;
  players: readonly Player[];
  lockedOut: readonly string[];
  /** playerId → ms until they can buzz again. Drives the countdown on each tag. */
  cooldowns: Readonly<Record<string, number>>;
  /** Sticker round progress; `null` on a zoom stage. */
  stickers: { named: number; total: number } | null;
};

export type ControlsView = {
  readonly el: HTMLElement;
  render(state: ControlsState): void;
  /** Shake the text field on a wrong guess that didn't end the stage. */
  flashRejected(): void;
  /** A right name whose sticker is already off: acknowledge, don't reject. */
  flashRepeat(): void;
  focusPrimary(): void;
  /** The option buttons currently on screen, for number-key shortcuts. */
  options(): HTMLButtonElement[];
};

const LIVE: Phase[] = ['HOLD', 'REVEALING'];

/**
 * The guess controls.
 *
 * These are rebuilt only when their *content* changes — never on a tick, and
 * never when the phase crosses from HOLD into REVEALING. That boundary matters:
 * a player is often halfway through typing when the hold ends, and rebuilding
 * the input there would throw their answer away. Going live toggles `disabled`
 * on what is already on screen instead.
 */
export function createControls(
  modes: GuessMode[],
  handlers: {
    onModeChange(id: GuessModeId): void;
    onGuess(input: string): void;
    onBuzz(): void;
    /** Around one screen: the host gives the round to whoever spoke. */
    onClaim(playerId: string): void;
  },
): ControlsView {
  const modesRow = el('div', { class: 'modes' });
  const worthEl = el('div', { class: 'worth' });
  const worthValue = el('span', { class: 'worth__value', text: '0' });
  const topRow = el('div', { class: 'spread' }, [modesRow, worthEl]);
  const promptArea = el('div', {});
  const strip = el('div', { class: 'playerstrip' });
  const root = el('div', { class: 'controls' }, [topRow, promptArea, strip]);

  let modesKey = '';
  let promptKey = '';
  let stripKey = '';
  let worthKey = '';

  let input: HTMLInputElement | null = null;
  let submitButton: HTMLButtonElement | null = null;
  let buzzButton: HTMLButtonElement | null = null;
  let optionButtons: HTMLButtonElement[] = [];
  let claimButtons: HTMLButtonElement[] = [];

  function renderModes(state: ControlsState): void {
    const key = `${state.sessionMode}|${state.modeId}|${state.canChooseMode}|${state.stage?.id ?? ''}|${
      state.stickers ? `${state.stickers.named}/${state.stickers.total}` : ''
    }`;
    if (key === modesKey) return;
    modesKey = key;
    clear(modesRow);

    // A sticker round has no ladder to choose from, so the row carries the one
    // number that matters instead: how many faces are left.
    if (state.stickers) {
      const { named, total } = state.stickers;
      modesRow.append(
        el('span', { class: 'eyebrow', text: 'Stickers · name them all' }),
        el('span', { class: 'tally' }, [
          el('strong', { text: String(named) }),
          el('span', { class: 'faint', text: ` / ${total}` }),
        ]),
      );
      return;
    }

    if (state.sessionMode !== 'solo') {
      modesRow.appendChild(el('span', { class: 'eyebrow', text: 'Cash · answer out loud · 5×' }));
      return;
    }

    // One mode on offer is not a choice, so it renders as the locked-in label
    // rather than a ladder with a single rung.
    if (!state.canChooseMode || modes.length < 2) {
      const active = modes.find((m) => m.id === state.modeId);
      modesRow.appendChild(
        el('span', { class: 'eyebrow', text: `${active?.label ?? ''} · ${active?.basePoints ?? 0}× · locked in` }),
      );
      return;
    }

    modesRow.appendChild(el('span', { class: 'eyebrow', text: 'Choose before the hold ends' }));
    for (const mode of modes) {
      const supported = state.stage ? mode.supports(state.stage) : true;
      const btn = button(el('span', { text: mode.label }), () => handlers.onModeChange(mode.id), {
        class: `mode${mode.id === state.modeId ? ' is-active' : ''}`,
        disabled: !supported,
        title: supported ? `${mode.basePoints}× base points` : 'This stage has too few distractors',
        attrs: { 'aria-pressed': mode.id === state.modeId },
      });
      btn.appendChild(el('span', { class: 'mode__pts', text: `${mode.basePoints}×` }));
      modesRow.appendChild(btn);
    }
  }

  function buildPrompt(state: ControlsState): void {
    // Deliberately free of phase: see the note on this module.
    const key =
      state.sessionMode === 'local'
        ? 'buzz'
        : `${state.stage?.id ?? ''}|${state.modeId}|${state.prompt?.kind ?? 'none'}|${
            state.prompt?.kind === 'options' ? state.prompt.options.join('¦') : ''
          }`;
    if (key === promptKey) return;
    promptKey = key;
    clear(promptArea);
    optionButtons = [];
    input = null;
    submitButton = null;
    buzzButton = null;

    // No buzzer for now. It was a full-width slab for a race that a room
    // sharing one screen does not actually have — everyone hears who spoke, so
    // the thing worth pressing is *which player*, not "someone did". The strip
    // below carries that, and this is one line of instruction instead.
    if (state.sessionMode === 'local') {
      promptArea.appendChild(
        el('p', { class: 'muted callout', text: 'Answer out loud — then tap whoever got it.' }),
      );
      return;
    }

    if (!state.prompt) return;

    if (state.prompt.kind === 'options') {
      const grid = el('div', { class: 'options' });
      state.prompt.options.forEach((option, i) => {
        const btn = button(el('span', { text: option }), () => handlers.onGuess(option), {
          class: 'option btn--lg',
        });
        btn.appendChild(el('span', { class: 'btn__hint', text: String(i + 1) }));
        optionButtons.push(btn);
        grid.appendChild(btn);
      });
      promptArea.appendChild(grid);
      return;
    }

    const field = el('input', {
      class: 'input grow',
      placeholder: state.prompt.placeholder,
      attrs: {
        'aria-label': 'Your answer',
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: 'go',
      },
      on: {
        keydown: (event: KeyboardEvent) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          submit();
        },
      },
    }) as HTMLInputElement;

    const submit = () => {
      const value = field.value.trim();
      if (!value || field.disabled) return;
      handlers.onGuess(value);
      field.value = '';
    };

    input = field;
    submitButton = button('Answer', submit, { class: 'btn--primary btn--lg' });
    promptArea.appendChild(el('div', { class: 'cash' }, [field, submitButton]));
    field.focus();
  }

  function setEnabled(state: ControlsState): void {
    const live = LIVE.includes(state.phase);
    if (buzzButton) buzzButton.disabled = !state.canBuzz;
    for (const btn of claimButtons) {
      // A tag is pressable only while the round is live and that player is not
      // serving a cooldown.
      btn.disabled = !live || state.lockedOut.includes(btn.dataset.player ?? '');
    }
    if (input) input.disabled = !live;
    if (submitButton) submitButton.disabled = !live;
    for (const btn of optionButtons) btn.disabled = !live;
  }

  function renderStrip(state: ControlsState): void {
    // Whole seconds are in the key, so a ticking cooldown redraws once a
    // second rather than on every frame.
    const key =
      state.sessionMode === 'local'
        ? `${state.players.map((p) => p.id + p.name).join('¦')}|${state.players
            .map((p) => Math.ceil((state.cooldowns[p.id] ?? 0) / 1000))
            .join('¦')}`
        : 'none';
    if (key === stripKey) return;
    stripKey = key;
    clear(strip);
    claimButtons = [];
    if (state.sessionMode !== 'local') return;
    for (const player of state.players) {
      const tag = playerTag(player, {
        out: state.lockedOut.includes(player.id),
        cooldownMs: state.cooldowns[player.id] ?? 0,
        onClick: () => handlers.onClaim(player.id),
      }) as HTMLButtonElement;
      tag.dataset.player = player.id;
      claimButtons.push(tag);
      strip.appendChild(tag);
    }
  }

  function renderWorth(state: ControlsState): void {
    const live = LIVE.includes(state.phase);
    const key = `${live}|${state.worth}|${state.hintsUsed}`;
    if (key === worthKey) return;
    worthKey = key;

    if (!live) {
      clear(worthEl);
      return;
    }
    if (!worthEl.firstChild) {
      worthEl.append(el('span', { class: 'eyebrow', text: 'worth now' }), worthValue);
    }
    worthEl.className = `worth${state.hintsUsed > 0 ? ' worth--spent' : ''}`;
    worthValue.textContent = String(state.worth);
  }

  /** Restart the animation even if the same class is already on the element. */
  function flash(cls: 'is-rejected' | 'is-repeat'): void {
    const wrap = promptArea.querySelector('.cash');
    if (!wrap) return;
    wrap.classList.remove('is-rejected', 'is-repeat');
    void (wrap as HTMLElement).offsetWidth;
    wrap.classList.add(cls);
    input?.focus();
  }

  return {
    el: root,

    render(state) {
      renderModes(state);
      buildPrompt(state);
      // Before `setEnabled`, not after: the strip builds the claim buttons, and
      // they would otherwise spend a render enabled at a phase that forbids it.
      renderStrip(state);
      setEnabled(state);
      renderWorth(state);
    },

    flashRejected() {
      flash('is-rejected');
    },

    flashRepeat() {
      flash('is-repeat');
    },

    focusPrimary() {
      input?.focus();
    },

    options() {
      return optionButtons;
    },
  };
}
