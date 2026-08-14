import type { Session } from '../core/session.ts';
import type { Easing, HintMode, RulesConfig } from '../core/types.ts';
import { button, el } from './dom.ts';
import { openOverlay, type Overlay } from './overlay.ts';

/**
 * Everything that used to live behind the debug toggle and still earns a place
 * in front of a room: the rules, the theme, and the two destructive actions.
 *
 * Reset session and Quit are in here rather than on the chrome deliberately —
 * they are one click from throwing a game away, and the transport bar is
 * pressed mid-round. Both confirm.
 *
 * Rules are read live by every strategy, so a change lands on the stage
 * already in progress rather than waiting for the next session.
 */
export function openSettings(deps: {
  session: Session;
  rules: RulesConfig;
  themes: { id: string; label: string }[];
  currentTheme: () => string;
  onTheme(id: string): void;
  onRulesChange(): void;
  onExit(): void;
}): void {
  const { rules } = deps;
  let handle: Overlay | null = null;

  handle = openOverlay(
    (close) => {
      const body = el('div', { class: 'stack' });

      const themeSelect = el('select', { class: 'select' }) as HTMLSelectElement;
      for (const theme of deps.themes) {
        themeSelect.appendChild(el('option', { value: theme.id, text: theme.label }));
      }
      themeSelect.value = deps.currentTheme();
      themeSelect.addEventListener('change', () => deps.onTheme(themeSelect.value));

      body.append(
        el('h2', { text: 'Settings' }),
        el('p', {
          class: 'faint',
          text: 'Applies immediately and persists. Rules are read live, so a change lands on the current stage.',
        }),
        field('Theme', themeSelect),
        choice('Zoom easing', ['linear', 'log'], rules.easing, (value) => {
          rules.easing = value as Easing;
          deps.onRulesChange();
        }, 'log holds a steady apparent speed; linear rockets away then crawls.'),
        choice('Hints', ['auto', 'spend'], rules.hintMode, (value) => {
          rules.hintMode = value as HintMode;
          deps.onRulesChange();
        }, 'auto reveals on the timer; spend makes the timer only unlock them.'),
        choice('Attribution', ['before', 'after'], rules.attributionTiming, (value) => {
          rules.attributionTiming = value as 'before' | 'after';
          deps.onRulesChange();
        }, 'before removes the argument about who buzzed; after is faster.'),
        numeric('Hold (ms)', rules.holdMs, 0, 20000, 500, (v) => (rules.holdMs = v), deps.onRulesChange),
        numeric('First hint at (ms)', rules.firstHintAtMs, 0, 60000, 500, (v) => (rules.firstHintAtMs = v), deps.onRulesChange),
        numeric('Hint interval (ms)', rules.hintIntervalMs, 1000, 60000, 500, (v) => (rules.hintIntervalMs = v), deps.onRulesChange),
        numeric('Max hints', rules.maxHints, 0, 5, 1, (v) => (rules.maxHints = v), deps.onRulesChange),
        numeric('Hint penalty', rules.hintPenalty, 0, 0.5, 0.01, (v) => (rules.hintPenalty = v), deps.onRulesChange),
        numeric('Points per face (stickers)', rules.facePoints, 1, 10, 1, (v) => (rules.facePoints = v), deps.onRulesChange),
        numeric('Attempts per stage (solo)', rules.attemptsPerStage, 1, 5, 1, (v) => (rules.attemptsPerStage = v), deps.onRulesChange),
        numeric('Wrong buzz penalty', rules.wrongBuzzPenalty, 0, 1000, 25, (v) => (rules.wrongBuzzPenalty = v), deps.onRulesChange),
        numeric('Answer window (ms)', rules.answerWindowMs, 1000, 30000, 500, (v) => (rules.answerWindowMs = v), deps.onRulesChange),
        numeric('Buzz cooldown (ms)', rules.buzzCooldownMs, 0, 60000, 1000, (v) => (rules.buzzCooldownMs = v), deps.onRulesChange),

        el('hr', { class: 'rule' }),
        el('span', { class: 'eyebrow', text: 'Danger zone' }),
        el('div', { class: 'row' }, [
          button('Reset session', () => {
            if (!confirm('Clear every score and start this pack again from stage one?')) return;
            deps.session.resetSession();
            close();
          }, { class: 'btn--ghost' }),
          button('Quit to menu', () => {
            if (!confirm('Leave this game? Scores are not saved.')) return;
            close();
            deps.onExit();
          }, { class: 'btn--ghost' }),
        ]),

        el('div', { class: 'row' }, [button('Done', close, { class: 'btn--primary' })]),
      );
      return body;
    },
    { label: 'Settings', onEscape: () => handle?.close() },
  );
}

// --- Field helpers ---------------------------------------------------------

function field(label: string, control: HTMLElement, help?: string): HTMLElement {
  return el('label', { class: 'field' }, [
    el('span', { text: label }),
    control,
    help ? el('span', { class: 'faint', text: help }) : null,
  ]);
}

function choice(
  label: string,
  options: string[],
  current: string,
  onChange: (value: string) => void,
  help?: string,
): HTMLElement {
  const row = el('div', { class: 'row' });
  const buttons: HTMLButtonElement[] = [];
  for (const option of options) {
    const btn = button(option, () => {
      onChange(option);
      for (const b of buttons) b.classList.toggle('is-active', b === btn);
      for (const b of buttons) b.setAttribute('aria-pressed', String(b === btn));
    }, {
      class: `mode${option === current ? ' is-active' : ''}`,
      attrs: { 'aria-pressed': option === current },
    });
    buttons.push(btn);
    row.appendChild(btn);
  }
  return field(label, row, help);
}

function numeric(
  label: string,
  current: number,
  min: number,
  max: number,
  step: number,
  apply: (value: number) => void,
  after: () => void,
): HTMLElement {
  const input = el('input', {
    class: 'input',
    type: 'number',
    value: String(current),
    attrs: { min, max, step },
  }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    const clamped = Math.min(Math.max(value, min), max);
    input.value = String(clamped);
    apply(clamped);
    after();
  });
  return field(label, input);
}
