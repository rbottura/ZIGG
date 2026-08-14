/**
 * §15. Rough but functional beats pretty.
 *
 * Everything auto-saves to IndexedDB; there is no save button to forget. The
 * one thing held to a higher standard is the cropper's live preview, because
 * authoring a max-zoom crop is guesswork without it.
 *
 * Reordering is up/down buttons, not drag-and-drop (§2).
 */

import type { Pack, StageKind } from '../core/types.ts';
import { uid } from '../core/id.ts';
import { images, kv, KEYS, packs } from '../content/store.ts';
import {
  createPack,
  createStage,
  DEFAULT_REVEAL_MS,
  DEFAULT_STICKER_LIMIT_MS,
  exportPack,
  importPackFile,
  MAX_HINTS,
  validatePack,
  type ValidationIssue,
} from '../content/pack.ts';
import { announce, append, button, clear, el, on } from '../ui/dom.ts';
import { answerFromFilename, IMPORT_MAX_EDGE, pickImageFiles, prepareImage } from './bulk.ts';
import { createCropper } from './cropper.ts';
import { createFacePlacer } from './faces.ts';

export async function createEditorScreen(deps: {
  /**
   * `at` is where the author actually ended up — the pack and stage open when
   * they left, which is not necessarily the one they arrived on. Returning to
   * the round they were last looking at is the only reading that makes
   * flipping between stages in the editor useful.
   */
  onExit(at: { packId: string; stageId: string } | null): void | Promise<void>;
  /**
   * Set when the editor was opened mid-game from the transport's pencil. The
   * editor opens on that exact stage and the exit button says so, because
   * "Done" reads like leaving rather than going back to the round.
   */
  focus?: { packId: string; stageId: string };
}): Promise<{ el: HTMLElement }> {
  let all: Pack[] = await packs.list();
  const focused = deps.focus ? all.find((p) => p.id === deps.focus!.packId) : undefined;
  let pack: Pack = focused ?? all[0] ?? createPack('New pack');
  if (all.length === 0) {
    await packs.save(pack);
    all = [pack];
  }
  let index = Math.max(
    0,
    deps.focus ? pack.stages.findIndex((s) => s.id === deps.focus!.stageId) : 0,
  );

  let saveTimer = 0;
  function save(): void {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void packs.save(pack), 250);
  }

  /**
   * Auto-save is debounced, and the trip back into the game re-reads the pack
   * from IndexedDB — so leaving has to flush, or the last edit made before
   * clicking is the one that silently doesn't apply.
   */
  async function flush(): Promise<void> {
    clearTimeout(saveTimer);
    await packs.save(pack);
  }

  // --- Elements ------------------------------------------------------------

  const packSelect = el('select', { class: 'select', attrs: { 'aria-label': 'Pack' } }) as HTMLSelectElement;
  const nameInput = el('input', {
    class: 'input',
    attrs: { 'aria-label': 'Pack name', maxlength: '60' },
  }) as HTMLInputElement;
  const list = el('div', { class: 'editor__stages' });
  const form = el('div', { class: 'editor__fields' });
  const issuesBox = el('div', { class: 'stack' });
  const cropper = createCropper((crop) => {
    const stage = pack.stages[index];
    if (!stage) return;
    stage.startCrop = crop;
    save();
  });

  const placer = createFacePlacer((faces, change) => {
    const stage = pack.stages[index];
    if (!stage) return;
    stage.faces = faces;
    save();
    // Names arrive on every keystroke, and the stage list only shows how many
    // faces a stage has — so rebuilding it here would redraw every row in the
    // pack, thumbnails and all, once per letter typed.
    if (change === 'structure') renderList();
    renderIssues();
  });

  const fileInput = el('input', {
    type: 'file',
    attrs: { accept: 'image/*', hidden: true },
  }) as HTMLInputElement;

  const stickerInput = el('input', {
    type: 'file',
    attrs: { accept: 'image/*', hidden: true },
  }) as HTMLInputElement;

  const importInput = el('input', {
    type: 'file',
    attrs: { accept: 'application/json,.json', hidden: true },
  }) as HTMLInputElement;

  const bulkInput = el('input', {
    type: 'file',
    attrs: { accept: 'image/*', multiple: true, hidden: true },
  }) as HTMLInputElement;

  // No `accept` here: a directory picker is asked for a whole folder and some
  // browsers apply the filter to the *folder* rather than its contents.
  // `pickImageFiles` sorts the wheat from the `.DS_Store` instead.
  const folderInput = el('input', {
    type: 'file',
    attrs: { webkitdirectory: true, hidden: true },
  }) as HTMLInputElement;

  // --- Packs ---------------------------------------------------------------

  function renderPackSelect(): void {
    clear(packSelect);
    for (const item of all) {
      packSelect.appendChild(el('option', { value: item.id, text: item.name }));
    }
    packSelect.value = pack.id;
    nameInput.value = pack.name;
  }

  nameInput.addEventListener('change', () => {
    pack.name = nameInput.value.trim() || 'Untitled pack';
    nameInput.value = pack.name;
    void packs.save(pack).then(() => reloadPacks(pack.id));
  });

  async function reloadPacks(selectId?: string): Promise<void> {
    all = await packs.list();
    const found = all.find((p) => p.id === (selectId ?? pack.id));
    pack = found ?? all[0] ?? createPack('New pack');
    if (!all.length) await packs.save(pack);
    index = 0;
    renderPackSelect();
    renderAll();
  }

  packSelect.addEventListener('change', () => void reloadPacks(packSelect.value));

  // --- Stage list ----------------------------------------------------------

  function renderList(): void {
    clear(list);

    pack.stages.forEach((stage, i) => {
      const thumb = el('div', { class: 'editor__thumb' });
      void images.url(stage.imageId).then((url) => {
        if (url) thumb.style.backgroundImage = `url("${url}")`;
      });

      const row = el(
        'div',
        { class: `editor__stage${i === index ? ' is-active' : ''}` },
        [
          el(
            'button',
            {
              class: 'editor__pick',
              type: 'button',
              on: {
                click: () => {
                  index = i;
                  renderAll();
                },
              },
              attrs: { 'aria-current': i === index },
            },
            [
              thumb,
              el('span', { class: 'editor__stagemeta' }, [
                el('span', { text: `${i + 1}. ${stage.answer || 'Untitled'}` }),
                el('span', {
                  class: 'faint',
                  text:
                    stage.kind === 'stickers'
                      ? `stickers · ${stage.faces.length} face${stage.faces.length === 1 ? '' : 's'}`
                      : 'zoom · cash',
                }),
              ]),
            ],
          ),
          el('div', { class: 'editor__stageactions' }, [
            button('↑', () => move(i, -1), { class: 'btn--quiet', disabled: i === 0, attrs: { 'aria-label': 'Move up' } }),
            button('↓', () => move(i, 1), {
              class: 'btn--quiet',
              disabled: i === pack.stages.length - 1,
              attrs: { 'aria-label': 'Move down' },
            }),
            button('✕', () => remove(i), { class: 'btn--quiet', attrs: { 'aria-label': 'Delete stage' } }),
          ]),
        ],
      );
      list.appendChild(row);
    });

    list.appendChild(
      button('+ Add stage', () => {
        pack.stages.push(createStage());
        index = pack.stages.length - 1;
        save();
        renderAll();
      }, { class: 'btn--ghost btn--block' }),
    );
  }

  function move(from: number, delta: number): void {
    const to = from + delta;
    if (to < 0 || to >= pack.stages.length) return;
    const [moved] = pack.stages.splice(from, 1);
    pack.stages.splice(to, 0, moved!);
    if (index === from) index = to;
    else if (index === to) index = from;
    save();
    renderAll();
  }

  function remove(at: number): void {
    pack.stages.splice(at, 1);
    index = Math.max(0, Math.min(index, pack.stages.length - 1));
    save();
    renderAll();
  }

  // --- Stage form ----------------------------------------------------------

  function renderForm(): void {
    clear(form);
    const stage = pack.stages[index];

    if (!stage) {
      form.appendChild(el('div', { class: 'notice', text: 'No stages yet. Add one on the left.' }));
      void cropper.setImage(null);
      void placer.setImage(null);
      return;
    }

    const stickers = stage.kind === 'stickers';

    // Only the relevant tool is mounted: a sticker round has no starting crop
    // to compose, and a zoom round has no faces to cover.
    if (stickers) {
      void images.url(stage.imageId).then((url) => placer.setImage(url ?? null));
      placer.setFaces(stage.faces);
    } else {
      void images.url(stage.imageId).then((url) => cropper.setImage(url ?? null));
      cropper.setCrop(stage.startCrop);
    }

    append(form, [
      el('div', { class: 'row' }, [
        button('Upload image', () => fileInput.click(), { class: 'btn--ghost' }),
        el('span', { class: 'faint', text: stage.imageId ? 'Image set.' : 'No image yet.' }),
      ]),
      kindToggle(stage.kind, (kind) => {
        stage.kind = kind;
        save();
        renderAll();
      }),
      stickers
        ? el('div', { class: 'row' }, [
            button('Upload sticker graphic', () => stickerInput.click(), { class: 'btn--ghost' }),
            stage.stickerImageId
              ? button('Use plain tiles', () => {
                  delete stage.stickerImageId;
                  save();
                  renderAll();
                }, { class: 'btn--quiet' })
              : null,
            el('span', {
              class: 'faint',
              text: stage.stickerImageId
                ? 'Covers every face on this stage.'
                : 'Optional — faces are covered by numbered tiles without one.',
            }),
          ])
        : null,
      stickers ? placer.el : cropper.el,
      text(stickers ? 'Caption for the photo' : 'Answer', stage.answer, (value) => {
        stage.answer = value;
        save();
        renderList();
      }, stickers ? 'Shown on the result screen — “Class of ’09”. The names live on the stickers.' : undefined),
      text('Title (optional)', stage.title ?? '', (value) => {
        if (value) stage.title = value;
        else delete stage.title;
        save();
      }, stickers
        ? 'Shown above the photo during the round.'
        : 'Shown above the photo during the round — so keep the answer out of it.'),
      stickers
        ? null
        : text('Aliases (comma separated)', stage.aliases.join(', '), (value) => {
            stage.aliases = splitList(value);
            save();
          }, 'Extra spellings accepted in cash mode.'),
      stickers
        ? null
        : text('Distractors (comma separated)', stage.distractors.join(', '), (value) => {
            stage.distractors = splitList(value);
            save();
            renderForm();
            renderList();
            renderIssues();
          }, 'Multiple-choice is off — every zoom stage is cash. Kept so packs still work if duo and carré come back.'),
      area(`Hints (one per line, max ${MAX_HINTS}, easiest last)`, stage.hints.join('\n'), (value) => {
        stage.hints = value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, MAX_HINTS);
        save();
      }),
      stickers
        ? timeLimitField(stage.timeLimitMs, (ms) => {
            if (ms === null) delete stage.timeLimitMs;
            else stage.timeLimitMs = ms;
            save();
            renderForm();
          })
        : number(
            'Reveal duration (seconds)',
            Math.round(stage.revealDurationMs / 1000),
            3,
            300,
            1,
            (value) => {
              stage.revealDurationMs = Math.round(value * 1000) || DEFAULT_REVEAL_MS;
              save();
            },
          ),
      text('Credit / attribution', stage.credit ?? '', (value) => {
        if (value) stage.credit = value;
        else delete stage.credit;
        save();
      }),
      el('details', { class: 'editor__reserved' }, [
        el('summary', { text: 'Reserved for later layers (geo, timeline)' }),
        el('p', {
          class: 'faint',
          text: 'Unread by v1. Filling these in now means packs authored today still work when the layers arrive.',
        }),
        el('div', { class: 'row' }, [
          number('Latitude', stage.coords?.lat ?? 0, -90, 90, 0.0001, (value) => {
            stage.coords = { lat: value, lng: stage.coords?.lng ?? 0 };
            save();
          }),
          number('Longitude', stage.coords?.lng ?? 0, -180, 180, 0.0001, (value) => {
            stage.coords = { lat: stage.coords?.lat ?? 0, lng: value };
            save();
          }),
          number('Year', stage.year ?? new Date().getFullYear(), 1800, 2100, 1, (value) => {
            stage.year = value;
            save();
          }),
        ]),
      ]),
    ]);
  }

  // --- Validation ----------------------------------------------------------

  /**
   * Beyond this the panel stops being a list of things to do and becomes a
   * wall — and a bulk-added folder of camera filenames produces exactly one
   * issue per stage.
   */
  const MAX_LISTED_ISSUES = 8;

  function fillIssues(headline: string | null, issues: ValidationIssue[]): void {
    clear(issuesBox);
    if (headline) issuesBox.appendChild(el('div', { class: 'notice', text: headline }));
    for (const issue of issues.slice(0, MAX_LISTED_ISSUES)) {
      issuesBox.appendChild(issueLine(issue));
    }
    const hidden = issues.length - MAX_LISTED_ISSUES;
    if (hidden > 0) {
      issuesBox.appendChild(el('div', { class: 'notice', text: `…and ${hidden} more.` }));
    }
  }

  function renderIssues(): void {
    const result = validatePack(pack);
    fillIssues(result.issues.length === 0 ? 'Pack validates cleanly.' : null, result.issues);
  }

  function issueLine(issue: ValidationIssue): HTMLElement {
    return el('div', {
      class: `notice ${issue.level === 'error' ? 'notice--error' : 'notice--warn'}`,
      text: issue.message,
    });
  }

  /**
   * A one-off report in place of the live validation panel.
   *
   * Scrolling it into view is the point: the panel sits at the bottom of a
   * sidebar that scrolls, so an import that lands entirely below the fold is
   * indistinguishable from an import that did nothing at all.
   */
  function report(headline: string | null, issues: ValidationIssue[]): void {
    fillIssues(headline, issues);
    issuesBox.scrollIntoView({ block: 'nearest' });
  }

  /** Resolves after the browser has actually painted, not merely been asked to. */
  function painted(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }

  function renderAll(): void {
    renderList();
    renderForm();
    renderIssues();
  }

  // --- Files ---------------------------------------------------------------

  on(fileInput, 'change', async () => {
    const file = fileInput.files?.[0];
    const stage = pack.stages[index];
    if (!file || !stage) return;
    const imageId = uid('img');
    await images.put(imageId, file);
    stage.imageId = imageId;
    save();
    renderAll();
    fileInput.value = '';
  });

  on(stickerInput, 'change', async () => {
    const file = stickerInput.files?.[0];
    const stage = pack.stages[index];
    if (!file || !stage) return;
    const stickerImageId = uid('stk');
    await images.put(stickerImageId, file);
    stage.stickerImageId = stickerImageId;
    save();
    renderAll();
    stickerInput.value = '';
  });

  on(importInput, 'change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;

    // Parsing a pack with its photographs inlined as base64, then decoding
    // every one of them, is seconds of blocked main thread on a real pack.
    // Saying so before it starts is the difference between "importing…" and
    // an editor that appears to have ignored the click.
    const mb = file.size / 1024 / 1024;
    report(`Reading ${file.name} — ${mb.toFixed(1)} MB. Decoding the images can take a moment…`, []);
    await painted();

    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const result = await importPackFile(parsed);

      if (!result.ok || !result.pack) {
        report('Import refused — nothing was changed.', result.issues);
        importInput.value = '';
        return;
      }

      const imported = result.pack;
      await packs.save(imported);
      // Reload first. It re-renders, and re-rendering rebuilds the validation
      // panel from scratch — so the import's own report has to be written
      // *after* it, or it is wiped by the thing meant to display it.
      await reloadPacks(imported.id);

      const blank = imported.stages.filter((s) => !s.answer).length;
      const headline =
        `Imported “${imported.name}” — ${count(imported.stages.length, 'stage')}` +
        (blank ? `, ${blank} still without an answer.` : '.');
      report(headline, result.issues);
      announce(headline);
    } catch (err) {
      console.error('[zigg] pack import failed:', err);
      report(null, [
        { level: 'error', message: `Could not read that file: ${String(err)}` },
        {
          level: 'warning',
          message: 'A pack file is the .zigg.json written by Export — not an image, and not a folder.',
        },
      ]);
    }
    importInput.value = '';
  });

  // --- Bulk add ------------------------------------------------------------

  const bulkStatus = el('span', {
    class: 'faint editor__bulkstatus',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });

  const downscale = el('input', {
    type: 'checkbox',
    attrs: { 'aria-label': `Downscale imported images to ${IMPORT_MAX_EDGE} pixels` },
  }) as HTMLInputElement;
  downscale.checked = true;

  const bulkFilesButton = button('+ Images', () => bulkInput.click(), { class: 'btn--ghost' });
  const bulkFolderButton = button('+ Folder', () => folderInput.click(), { class: 'btn--ghost' });

  const bulkBox = el('div', { class: 'editor__bulk' }, [
    el('span', { class: 'eyebrow', text: 'Bulk add' }),
    el('div', { class: 'row' }, [
      bulkFilesButton,
      // Firefox has supported this for years, but it is still the one control
      // here that can simply not exist; showing a folder button that silently
      // acts like a file picker would be worse than not showing it.
      'webkitdirectory' in HTMLInputElement.prototype ? bulkFolderButton : null,
    ]),
    el('label', { class: 'editor__switch' }, [
      downscale,
      el('span', { text: `Downscale to ${IMPORT_MAX_EDGE} px` }),
    ]),
    el('span', {
      class: 'faint',
      text: 'Stages are appended in filename order. Answers come from the filenames; camera filenames are left blank for you to fill in.',
    }),
    bulkStatus,
  ]);

  let importing = false;

  function setBulkBusy(busy: boolean): void {
    importing = busy;
    bulkFilesButton.disabled = busy;
    bulkFolderButton.disabled = busy;
    downscale.disabled = busy;
  }

  /**
   * One draft stage per image, appended in order, every one of them a zoom
   * round — a sticker round needs its faces placed by hand anyway, so there is
   * nothing to bulk about it. The kind toggle is one click away per stage.
   */
  async function addImages(list: FileList | null): Promise<void> {
    if (importing) return;
    const { files, skipped } = pickImageFiles(list);

    if (files.length === 0) {
      bulkStatus.textContent = skipped
        ? `Nothing added — ${count(skipped, 'file')} in there, none of them images.`
        : 'Nothing added.';
      return;
    }

    setBulkBusy(true);

    // A stage the author added and never filled in would otherwise be stranded
    // in the middle of the new run as an error nobody meant to create.
    const last = pack.stages.at(-1);
    const reusedBlank = !!last && !last.imageId && !last.answer && last.faces.length === 0;
    if (reusedBlank) pack.stages.pop();

    const firstNew = pack.stages.length;
    const maxEdge = downscale.checked ? IMPORT_MAX_EDGE : null;
    let unnamed = 0;
    let failed = 0;

    for (const [i, file] of files.entries()) {
      bulkStatus.textContent = `Adding ${i + 1} of ${files.length}…`;
      try {
        const imageId = uid('img');
        await images.put(imageId, await prepareImage(file, maxEdge));
        const answer = answerFromFilename(file.name);
        if (!answer) unnamed += 1;
        pack.stages.push(createStage({ imageId, answer }));
      } catch (err) {
        console.warn('[zigg] bulk import failed for', file.name, err);
        failed += 1;
      }
    }

    // The debounced auto-save is not enough here: this wrote to the image store
    // already, and a pack that lost the stages pointing at those blobs would
    // leave them orphaned.
    await flush();

    const added = files.length - failed;
    const notes = [`Added ${count(added, 'image')}.`];
    if (unnamed) notes.push(`${unnamed} still ${unnamed === 1 ? 'needs a name' : 'need names'}.`);
    if (skipped) notes.push(`${count(skipped, 'non-image file')} ignored.`);
    if (failed) notes.push(`${count(failed, 'file')} could not be read.`);
    if (reusedBlank) notes.push('Used the empty stage at the end.');
    const summary = notes.join(' ');

    setBulkBusy(false);
    bulkStatus.textContent = summary;
    announce(summary);

    // Land on the first of the new stages — the next thing to do is name it.
    index = Math.min(firstNew, Math.max(0, pack.stages.length - 1));
    renderAll();
  }

  on(bulkInput, 'change', async () => {
    await addImages(bulkInput.files);
    bulkInput.value = '';
  });

  on(folderInput, 'change', async () => {
    await addImages(folderInput.files);
    folderInput.value = '';
  });

  async function doExport(): Promise<void> {
    const { file, bytes, oversized } = await exportPack(pack);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { attrs: { href: url, download: `${slug(pack.name)}.zigg.json` } });
    link.click();
    URL.revokeObjectURL(url);
    if (oversized) {
      issuesBox.prepend(
        issueLine({
          level: 'warning',
          message: `That export is ${(bytes / 1024 / 1024).toFixed(1)} MB. Images are inlined as base64; consider smaller source files.`,
        }),
      );
    }
  }

  // --- Shell ---------------------------------------------------------------

  renderPackSelect();
  renderAll();

  const root = el('div', { class: 'screen editor' }, [
    el('header', { class: 'editor__top' }, [
      el('span', { class: 'brand' }, [el('span', { text: 'ZI' }), el('em', { text: 'GG' })]),
      el('span', { class: 'eyebrow', text: 'editor' }),
      packSelect,
      nameInput,
      el('div', { class: 'row' }, [
        button('New pack', async () => {
          const created = createPack('New pack');
          await packs.save(created);
          await reloadPacks(created.id);
        }, { class: 'btn--ghost' }),
        button('Delete pack', async () => {
          if (!confirm(`Delete “${pack.name}” and all its stages? Images stay in the store.`)) return;
          await packs.delete(pack.id);
          if (pack.id === (await kv.get<string>(KEYS.lastPackId, ''))) await kv.set(KEYS.lastPackId, '');
          await reloadPacks();
        }, { class: 'btn--ghost' }),
        button('Import', () => importInput.click(), { class: 'btn--ghost' }),
        button('Export', () => void doExport(), { class: 'btn--ghost' }),
        button(deps.focus ? '▸ Back to the round' : 'Done', () => {
          const stage = pack.stages[index];
          const at = stage ? { packId: pack.id, stageId: stage.id } : null;
          void flush().then(() => deps.onExit(at));
        }, { class: 'btn--primary' }),
      ]),
    ]),
    el('div', { class: 'editor__body' }, [
      el('aside', { class: 'editor__side' }, [
        el('span', { class: 'eyebrow', text: 'Stages — play order' }),
        list,
        bulkBox,
        el('span', { class: 'eyebrow', text: 'Validation' }),
        issuesBox,
      ]),
      el('main', { class: 'editor__main' }, [form]),
    ]),
    fileInput,
    stickerInput,
    importInput,
    bulkInput,
    folderInput,
  ]);

  return { el: root };
}

// --- Field helpers ---------------------------------------------------------

/**
 * Which game this stage is. Two buttons rather than a `<select>`, because the
 * choice changes the whole rest of the form and a dropdown makes that feel
 * like a minor setting.
 */
function kindToggle(current: StageKind, onPick: (kind: StageKind) => void): HTMLElement {
  const options: { id: StageKind; label: string; help: string }[] = [
    { id: 'zoom', label: 'Zoom', help: 'Pull back from a tiny crop; name the subject.' },
    { id: 'stickers', label: 'Stickers', help: 'Faces covered; name everyone before time runs out.' },
  ];

  return el('div', { class: 'field' }, [
    el('span', { text: 'Round type' }),
    el(
      'div',
      { class: 'kinds' },
      options.map((option) =>
        button(
          el('span', { class: 'stack stack--tight' }, [
            el('strong', { text: option.label }),
            el('span', { class: 'faint', text: option.help }),
          ]),
          () => {
            if (option.id !== current) onPick(option.id);
          },
          {
            class: `kind${option.id === current ? ' is-active' : ''}`,
            attrs: { 'aria-pressed': option.id === current },
          },
        ),
      ),
    ),
  ]);
}

/**
 * A sticker round's clock, which is off unless the author says otherwise.
 *
 * Untimed is the default because these rounds are slow by nature — a group
 * photograph is read, not recognised, and eight faces is eight separate acts of
 * remembering. A clock turns that into a different, worse game. So the switch
 * leads and the seconds only appear once it is on: an author who never touches
 * this gets the untimed round, which is the one they almost always want.
 */
function timeLimitField(current: number | undefined, onCommit: (ms: number | null) => void): HTMLElement {
  const toggle = el('input', {
    type: 'checkbox',
    attrs: { 'aria-label': 'Give this sticker round a time limit' },
  }) as HTMLInputElement;
  toggle.checked = current !== undefined;
  toggle.addEventListener('change', () =>
    onCommit(toggle.checked ? (current ?? DEFAULT_STICKER_LIMIT_MS) : null),
  );

  return el('div', { class: 'field' }, [
    el('span', { text: 'Time limit' }),
    el('label', { class: 'editor__switch' }, [
      toggle,
      el('span', { text: toggle.checked ? 'On — the round ends when the clock does.' : 'Off — the round runs until every face is named.' }),
    ]),
    current === undefined
      ? el('span', {
          class: 'faint',
          text: 'Sticker rounds take longer than a zoom round; untimed is usually the better game.',
        })
      : number('Seconds', Math.round(current / 1000), 10, 900, 5, (value) =>
          onCommit(Math.round(value * 1000) || DEFAULT_STICKER_LIMIT_MS),
        ),
  ]);
}

function text(
  label: string,
  value: string,
  onCommit: (value: string) => void,
  help?: string,
): HTMLElement {
  const input = el('input', { class: 'input', value, attrs: { 'aria-label': label } }) as HTMLInputElement;
  input.addEventListener('change', () => onCommit(input.value.trim()));
  return el('label', { class: 'field' }, [
    el('span', { text: label }),
    input,
    help ? el('span', { class: 'faint', text: help }) : null,
  ]);
}

function area(label: string, value: string, onCommit: (value: string) => void): HTMLElement {
  const input = el('textarea', {
    class: 'textarea',
    attrs: { rows: '5', 'aria-label': label },
  }) as HTMLTextAreaElement;
  input.value = value;
  input.addEventListener('change', () => onCommit(input.value));
  return el('label', { class: 'field' }, [el('span', { text: label }), input]);
}

function number(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  onCommit: (value: number) => void,
): HTMLElement {
  const input = el('input', {
    class: 'input',
    type: 'number',
    value: String(value),
    attrs: { min, max, step, 'aria-label': label },
  }) as HTMLInputElement;
  input.addEventListener('change', () => {
    const parsed = Number(input.value);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(Math.max(parsed, min), max);
    input.value = String(clamped);
    onCommit(clamped);
  });
  return el('label', { class: 'field' }, [el('span', { text: label }), input]);
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function splitList(value: string): string[] {
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pack';
}
