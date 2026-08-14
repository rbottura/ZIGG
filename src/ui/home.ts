import type { Pack } from '../core/types.ts';
import { button, el } from './dom.ts';

export function createHomeScreen(deps: {
  packs: Pack[];
  selectedPackId: string;
  onSelectPack(id: string): void;
  onSolo(): void;
  onLocal(): void;
  onEditor(): void;
  themes: { id: string; label: string }[];
  currentTheme: string;
  onTheme(id: string): void;
  memoryOnly: boolean;
}): { el: HTMLElement } {
  const selected = deps.packs.find((p) => p.id === deps.selectedPackId) ?? deps.packs[0];
  const playable = Boolean(selected && selected.stages.length > 0);

  const packSelect = el('select', {
    class: 'select',
    attrs: { 'aria-label': 'Pack' },
  }) as HTMLSelectElement;
  for (const pack of deps.packs) {
    packSelect.appendChild(
      el('option', {
        value: pack.id,
        text: `${pack.name} — ${pack.stages.length} stage${pack.stages.length === 1 ? '' : 's'}`,
      }),
    );
  }
  if (selected) packSelect.value = selected.id;
  packSelect.addEventListener('change', () => deps.onSelectPack(packSelect.value));

  const themeSelect = el('select', {
    class: 'select',
    attrs: { 'aria-label': 'Theme' },
  }) as HTMLSelectElement;
  for (const theme of deps.themes) {
    themeSelect.appendChild(el('option', { value: theme.id, text: theme.label }));
  }
  themeSelect.value = deps.currentTheme;
  themeSelect.addEventListener('change', () => deps.onTheme(themeSelect.value));

  const solo = button(
    el('span', { class: 'tile__title', text: 'Solo' }),
    () => deps.onSolo(),
    { class: 'tile', disabled: !playable },
  );
  solo.appendChild(
    el('span', { class: 'tile__sub', text: 'Pick duo, carré or cash each stage. Answer early, score more.' }),
  );

  const local = button(
    el('span', { class: 'tile__title', text: 'Local multiplayer' }),
    () => deps.onLocal(),
    { class: 'tile', disabled: !playable },
  );
  local.appendChild(
    el('span', { class: 'tile__sub', text: '2–8 players, one keyboard, one shared spacebar.' }),
  );

  return {
    el: el('div', { class: 'card' }, [
      el('div', { class: 'stack' }, [
        el('h1', { class: 'brand' }, [el('span', { text: 'ZI' }), el('em', { text: 'GG' })]),
        el('p', {
          class: 'muted',
          text: 'An image starts at maximum zoom and pulls back. Name it before it resolves — the earlier the better.',
        }),
        deps.memoryOnly
          ? el('div', {
              class: 'notice notice--warn',
              text: 'This browser is blocking local storage, so packs and rosters will vanish on reload.',
            })
          : null,
        deps.packs.length === 0
          ? el('div', { class: 'notice notice--warn', text: 'No packs yet. Open the editor to make one.' })
          : el('label', { class: 'field' }, [el('span', { text: 'Pack' }), packSelect]),
        el('div', { class: 'tiles' }, [solo, local]),
        el('div', { class: 'spread' }, [
          button('Pack editor', () => deps.onEditor(), { class: 'btn--ghost' }),
          el('label', { class: 'row' }, [el('span', { class: 'eyebrow', text: 'theme' }), themeSelect]),
        ]),
      ]),
    ]),
  };
}
