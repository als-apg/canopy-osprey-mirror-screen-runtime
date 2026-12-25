/**
 * A caQtDM button the screen disables is framed read-only, the band lying
 * over its own outset frame (readOnlyFrame.tsx). caQtDM fits a push button's
 * text to the box its style leaves for the label (epushbutton.cpp:89-100:
 * QStyle::SE_PushButtonContents, the area inside the button's border;
 * fontscalingwidget.cpp:134-210 scales the font to it), so a framed button's
 * label keeps that room: every glyph, descenders included, lies inside the
 * button's own frame and the band, at a size still legible. A lost one
 * carries the lost cue alone.
 */
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installHareMock } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import { frameContrast } from './readOnlyFrame';

test.describe.configure({ timeout: 60_000 });

const PREFIX = '/x/y/';
const DRAFTS = join(fileURLToPath(new URL('.', import.meta.url)), 'fixtures', 'drafts');
const FOLDER = 'caqtdm-pages';
/** The hover of a control whose press writes nothing (ND-5, no message). */
const PRESS_WRITES_NOTHING = 'Writes nothing: a press has no value its channel takes';

async function open(page: Page, id: string, theme: string, channels: object) {
  const entries: object[] = [];
  for (const e of readdirSync(join(DRAFTS, FOLDER))) {
    if (!e.endsWith('.screen.json')) continue;
    const rel = relative(DRAFTS, join(DRAFTS, FOLDER, e));
    const sid = rel.slice(0, -'.screen.json'.length);
    entries.push({
      id: sid,
      kind: 'ir',
      title: sid,
      category: 'drafts',
      path: rel,
      schemaVersion: '1.0',
    });
  }
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const m = (await response.json()) as { screens: object[] };
    await route.fulfill({ response, json: { ...m, screens: [...m.screens, ...entries] } });
  });
  const manual = await installManualEngine(page);
  await installHareMock(page, { channels: channels as never });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${id}?theme=${theme}`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return manual;
}

/** The read-only frame's content inset, in px (readOnlyFrame.tsx). */
const READ_ONLY_INSET = 2;

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`).first();

interface Fit {
  readonly ink: { top: number; bottom: number; left: number; right: number };
  readonly inner: { top: number; bottom: number; left: number; right: number };
  readonly framed: boolean;
  readonly text: string;
}

/**
 * The ink box of the button's label (the glyphs' drawn extent, from the
 * font's metrics at the label's baseline) and the area inside the read-only
 * frame and the button's own frame, in page pixels.
 */
async function labelFit(page: Page, id: string): Promise<Fit> {
  await page.evaluate(() => document.fonts.ready);
  return node(page, id).evaluate((el) => {
    const button = el.querySelector('button') as HTMLButtonElement;
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    let textNode: Text | null = null;
    while (walker.nextNode()) {
      const t = walker.currentNode as Text;
      if ((t.textContent ?? '').trim() !== '') textNode = t;
    }
    if (textNode === null) throw new Error('no label');
    const holder = textNode.parentElement as HTMLElement;
    const text = textNode.textContent ?? '';
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const run = range.getBoundingClientRect();
    const cs = getComputedStyle(holder);
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = ctx.measureText(text);
    // The screen is scaled to its view: the metrics are in the font's own
    // pixels, the boxes in the page's.
    const scale = button.getBoundingClientRect().width / button.offsetWidth;
    // The text run's box is the font's ascent above the baseline.
    const baseline = run.top + m.fontBoundingBoxAscent * scale;
    const ink = {
      top: baseline - m.actualBoundingBoxAscent * scale,
      bottom: baseline + m.actualBoundingBoxDescent * scale,
      left: run.left - m.actualBoundingBoxLeft * scale,
      right: run.left + m.actualBoundingBoxRight * scale,
    };
    const framed = el.querySelector(':scope > [data-canopy-read-only]') !== null;
    const content = el.getBoundingClientRect();
    // The button's own frame: an outset outline, drawn as inset shadows its
    // width wide.
    const resting = el.querySelector('[data-outline-resting]') as HTMLElement | null;
    const shadow = resting ? getComputedStyle(resting).boxShadow : '';
    const w = (Number(/(\d+(?:\.\d+)?)px/.exec(shadow)?.[1] ?? 0) || 0) * scale;
    return {
      ink,
      inner: {
        top: content.top + w,
        bottom: content.bottom - w,
        left: content.left + w,
        right: content.right - w,
      },
      framed,
      text,
    };
  });
}

function expectInside(fit: Fit) {
  // Half a pixel for the rounding of the metrics to the device grid.
  const slack = 0.5;
  expect(fit.ink.top, `${fit.text}: top`).toBeGreaterThanOrEqual(fit.inner.top - slack);
  expect(fit.ink.bottom, `${fit.text}: bottom`).toBeLessThanOrEqual(fit.inner.bottom + slack);
  expect(fit.ink.left, `${fit.text}: left`).toBeGreaterThanOrEqual(fit.inner.left - slack);
  expect(fit.ink.right, `${fit.text}: right`).toBeLessThanOrEqual(fit.inner.right + slack);
}

for (const theme of ['light', 'dark']) {
  test(`a framed caQtDM page button's label lies inside its frames (${theme})`, async ({
    page,
  }) => {
    const manual = await open(page, 'pages-guarded-sender', theme, {
      'TEST:GUARD:BTN': { value: 0, writable: true },
      'TEST:GUARD:BUSY': { value: 1, writable: false },
      'TEST:GUARD:A': { value: 1, writable: false },
    });
    // The guard rule's condition fails: the sender is disabled and framed.
    await manual.answer(-1);
    await expect(node(page, 'w-002').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    const fit = await labelFit(page, 'w-002');
    expect(fit.framed).toBe(true);
    expectInside(fit);
  });

  test(`a framed caQtDM page button keeps its live twin's size, less the read-only inset (${theme})`, async ({
    page,
  }) => {
    // The converter fits a button's font inside its 3 px border as caQtDM does (epushbutton.cpp:89-98), so
    // the frame's 2 px inset costs the framed 'Page 1' at most 2 px against the live 'Page 0' beside it.
    const manual = await open(page, 'pages-guarded-sender', theme, {
      'TEST:GUARD:BTN': { value: 0, writable: true },
      'TEST:GUARD:BUSY': { value: 1, writable: false },
      'TEST:GUARD:A': { value: 1, writable: false },
    });
    await manual.answer(-1);
    await expect(node(page, 'w-002').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    await expect(node(page, 'w-004').locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const size = (id: string) =>
      node(page, id).evaluate((el) => {
        const label = el.querySelector('[data-framed-label]') ?? el.querySelector('button')!;
        return parseFloat(getComputedStyle(label).fontSize);
      });
    const framed = await size('w-002');
    const live = await size('w-004');
    expect(framed).toBeLessThanOrEqual(live);
    expect(framed).toBeGreaterThanOrEqual(live - READ_ONLY_INSET);
  });

  test(`a framed 22 px caQtDM button keeps a legible label (${theme})`, async ({ page }) => {
    // tests w-881 'ACM:TEST:AO', 100 x 22, its own 3 px frame: inside the band
    // and that frame its label fell to 9 px. caQtDM fits it to the 94 x 16
    // inside its border (epushbutton.cpp:89-98).
    const manual = await open(page, 'tests', theme, {
      'ACM:TEST:AO': { value: 1, writable: true },
    });
    await manual.answer(-1);
    const tabs = node(page, 'w-002')
      .locator('[data-tab-pages]')
      .first()
      .locator(':scope > [data-tab-bar] [role="tab"]');
    await tabs.nth(7).click();
    // Its rule answered once its page is shown (it subscribes then): disabled,
    // framed. Unanswered it would carry the cue alone, no frame.
    await manual.answer(-1);
    await expect(node(page, 'w-881').locator(':scope > [data-canopy-link-cue]')).toHaveCount(0);
    await expect(node(page, 'w-881').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    const fit = await labelFit(page, 'w-881');
    expectInside(fit);
    const size = await node(page, 'w-881').evaluate((el) =>
      parseFloat(getComputedStyle(el.querySelector('[data-framed-label]')!).fontSize)
    );
    expect(size).toBeGreaterThanOrEqual(11);
  });

  test(`a lost caQtDM button the screen disables carries the lost cue alone (${theme})`, async ({
    page,
  }) => {
    // pages-guarded-sender w-002 lost: the band beside the dashed cue made one
    // chequered ring. The cue alone marks it, as it marks the lost 'Page 0'.
    const lost = { connected: false, severity: 'INVALID' };
    await open(page, 'pages-guarded-sender', theme, {
      'TEST:GUARD:BTN': lost,
      'TEST:GUARD:BUSY': lost,
      'TEST:GUARD:A': lost,
    });
    const w002 = node(page, 'w-002');
    await expect(w002.locator(':scope > [data-canopy-link-cue]')).toHaveCount(1);
    await expect(w002).toHaveAttribute('aria-disabled', 'true');
    await expect(w002.locator('[data-canopy-read-only]')).toHaveCount(0);
  });

  test(`a framed caQtDM button converted read-only fits its label inside its frames (${theme})`, async ({
    page,
  }) => {
    const manual = await open(page, 'tests', theme, {
      'ACM:TEST:AO': { value: 0, writable: true },
    });
    await manual.answer(-1);
    const tabs = node(page, 'w-002')
      .locator('[data-tab-pages]')
      .first()
      .locator(':scope > [data-tab-bar] [role="tab"]');
    await tabs.nth(2).click();
    await expect(node(page, 'w-806').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    const fit = await labelFit(page, 'w-806');
    expect(fit.framed).toBe(true);
    expectInside(fit);
  });

  test(`a caQtDM button whose press writes nothing carries the read-only frame (${theme})`, async ({
    page,
  }) => {
    // tests w-583 with its channel served as a number: message text DONE on a
    // numeric channel writes nothing here (ND-5), where caQtDM writes its
    // integer reading. It looked live, a plain button; the frame marks it, as
    // on any control that writes nothing (ND-105). In caQtDM's test IOC the
    // channel is a bo whose state 0 is DONE (mySimulation.db:1036), and both
    // write that state (caqtdm_lib.cpp:9928-9947).
    const manual = await open(page, 'tests', theme, {
      'ACM:TEST:BO1': { value: 0, valueKind: 'scalar', writable: true },
    });
    await manual.answer(-1);
    const tabsOf = (id: string) =>
      node(page, id)
        .locator('[data-tab-pages]')
        .first()
        .locator(':scope > [data-tab-bar] [role="tab"]');
    await tabsOf('w-002').nth(2).click();
    await tabsOf('w-516').nth(1).click();
    const w583 = node(page, 'w-583');
    await expect(w583.locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    await expect(w583.locator('button')).toHaveAttribute('aria-disabled', 'true');
    // The node is inert with the widget's reason, as a disabled one is with its own.
    await expect(w583).toHaveAttribute('aria-disabled', 'true');
    await expect(w583).toHaveAttribute('title', PRESS_WRITES_NOTHING);
    const fit = await labelFit(page, 'w-583');
    expectInside(fit);
  });

  test(`a caQtDM message button with no message carries the read-only frame (${theme})`, async ({
    page,
  }) => {
    // writers-write-modes w-014: a caMessageButton with no message writes nothing, so it
    // must not look live.
    await open(page, 'writers-write-modes', theme, {
      'FX:MSG:NONE': { value: 0, valueKind: 'scalar', writable: true },
    });
    const w014 = node(page, 'w-014');
    await expect(w014.locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    await expect(w014.locator('button')).toHaveAttribute('aria-disabled', 'true');
    await expect(w014).toHaveAttribute('aria-disabled', 'true');
    await expect(w014).toHaveAttribute('title', PRESS_WRITES_NOTHING);
  });

  test(`a check box with no channel steps its own mark, unframed and live (${theme})`, async ({
    page,
  }) => {
    // tests w-821 (QCheckBox), w-822, w-823 (caToggleButton, no channel): a
    // click steps the mark as Qt's does (caToggleButton is checkable and
    // tristate, catogglebutton.cpp:43-44; its click only emits
    // toggleButtonSignal, :56, :70-74) and writes nothing.
    const manual = await open(page, 'tests', theme, {});
    await manual.answer(-1);
    await node(page, 'w-002')
      .locator('[data-tab-pages]')
      .first()
      .locator(':scope > [data-tab-bar] [role="tab"]')
      .nth(3)
      .click();
    for (const id of ['w-821', 'w-822', 'w-823']) {
      const box = node(page, id);
      await expect(box.locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
      await expect(box).not.toHaveAttribute('aria-disabled', 'true');
      await expect(box.locator('[title="Writes nothing: no channel"]')).toHaveCount(1);
    }
    const plain = node(page, 'w-821').locator('input[type="checkbox"]');
    await expect(plain).not.toBeChecked();
    await node(page, 'w-821').locator('label').first().click();
    await expect(plain).toBeChecked();
    await node(page, 'w-821').locator('label').first().click();
    await expect(plain).not.toBeChecked();
    const tri = node(page, 'w-822').locator('input[type="checkbox"]');
    const states: (string | null)[] = [await tri.getAttribute('data-check-state')];
    for (const want of ['partial', 'checked', 'unchecked']) {
      await node(page, 'w-822').locator('label').first().click();
      await expect(tri).toHaveAttribute('data-check-state', want);
      states.push(want);
    }
    expect(states).toEqual(['unchecked', 'partial', 'checked', 'unchecked']);
  });

  test(`a caQtDM push button with no channel is framed and inert (${theme})`, async ({ page }) => {
    // wmsignal w-007..w-009: no channel, no page to switch; caQtDM drives only
    // Designer signals with them, which are not carried.
    await open(page, 'wmsignal_toolbox_resize', theme, {});
    for (const id of ['w-007', 'w-008', 'w-009']) {
      const b = node(page, id);
      await expect(b.locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
      await expect(b).toHaveAttribute('aria-disabled', 'true');
      await expect(b).toHaveAttribute('title', 'Drives nothing here: no channel');
    }
  });

  test(`a table whose writes are blocked is framed (${theme})`, async ({ page }) => {
    // json w-016: an EPICS JSON filter on its channel blocks its writes (ND-11).
    await open(page, 'json', theme, {
      'ACM:TEST:DOUBLE_WAVE': { value: [1, 2, 3], writable: true },
    });
    await expect(node(page, 'w-016').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
  });

  test(`a macro chooser with nothing to replace is framed (${theme})`, async ({ page }) => {
    // caQtDM reloads the window unchanged when the key is not the window's
    // and defineInexistentMacro is off (replacemacro.h:150-155,
    // caqtdm_lib.cpp:1312-1351). replace-forms w-002 (list) and w-004
    // (typed), tests w-641: framed; tests w-642 adds its key (ND-114).
    await open(page, 'replace-forms', theme, {});
    for (const [id, key] of [
      ['w-002', 'NAME'],
      ['w-004', 'DEV'],
    ] as const) {
      const c = node(page, id);
      await expect(c.locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
      await expect(c).toHaveAttribute('aria-disabled', 'true');
      await expect(c).toHaveAttribute(
        'title',
        `Nothing to replace here: the screen has no macro ${key}`
      );
    }
    await expect(node(page, 'w-003').locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
    const manual = await open(page, 'tests', theme, {});
    await manual.answer(-1);
    for (const [tabs, n] of [
      ['w-002', 2],
      ['w-516', 4],
    ] as const) {
      await node(page, tabs)
        .locator('[data-tab-pages]')
        .first()
        .locator(':scope > [data-tab-bar] [role="tab"]')
        .nth(n)
        .click();
    }
    await expect(node(page, 'w-641').locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
    const adds = node(page, 'w-642');
    await expect(adds.locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
    await expect(adds.locator('select')).toBeEnabled();
  });

  test(`a lost table whose writes are blocked carries the lost cue alone (${theme})`, async ({
    page,
  }) => {
    await open(page, 'json', theme, {
      'ACM:TEST:DOUBLE_WAVE': { connected: false, severity: 'INVALID' },
    });
    const t = node(page, 'w-016');
    await expect(t.locator(':scope > [data-canopy-link-cue]')).toHaveCount(1);
    await expect(t.locator(':scope > [data-canopy-read-only]')).toHaveCount(0);
  });
}

// replace-forms w-002 (list) and w-004 (typed): choosers with nothing to
// replace, framed. caQtDM draws both as ordinary enabled widgets
// (replacemacro.h:150-155): the frame says a choice does nothing, never the
// browser's faded disabled look as well (ND-115), and the typed one keeps its
// own field border under the frame, so it still reads as an entry. The frame
// reads as dotted on all four sides of both: no side of that border is so dark
// that the dots vanish in it (3:1, as every frame).
for (const theme of ['light', 'dark'] as const) {
  test(`framed macro choosers keep their own look: not faded, the entry's border kept (${theme})`, async ({
    page,
  }) => {
    await open(page, 'replace-forms', theme, {});
    for (const id of ['w-002', 'w-004']) {
      await expect(node(page, id).locator(':scope > [data-canopy-read-only]')).toHaveCount(1);
      const control = node(page, id).locator('.canopy-macro-chooser');
      await expect(control).toHaveAttribute('aria-disabled', 'true');
      // Not the native `disabled` (Playwright's toBeDisabled counts aria-disabled too).
      expect(
        await control.evaluate((el) => (el as HTMLInputElement).disabled),
        `${id} not natively disabled`
      ).toBe(false);
    }
    const entry = await node(page, 'w-004')
      .locator('input.canopy-macro-chooser')
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          width: parseFloat(s.borderTopWidth),
          color: s.borderTopColor,
          fill: s.backgroundColor,
        };
      });
    expect(entry.width, 'w-004 field border').toBeGreaterThanOrEqual(1);
    expect(entry.color, 'w-004 border against its fill').not.toBe(entry.fill);
    expect(entry.color, 'w-004 border not faded').not.toMatch(/rgba\(.*, 0\.\d+\)$/);
    for (const id of ['w-002', 'w-004'])
      await expect
        .poll(() => frameContrast(page, id, { right: true }), {
          message: `${id}: the frame's dots against its gaps, the least of the four sides`,
        })
        .toBeGreaterThanOrEqual(3);
  });
}
