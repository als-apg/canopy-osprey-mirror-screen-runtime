// A widget under a rule on `visible` (its own, or one on a container above
// it) is drawn as an outline only while that rule has no current result, on
// any screen (ND-106): the container or widget with the rule draws its box
// with the no-state cue and the reason on hover, and nothing inside it, writer
// or read-only, is drawn.
//
// Over a mocked Hare and a Formula Engine that answers only when the test
// says, each case walks the rule through: pending (before the first answer,
// within the start wait: nothing drawn), silent (no answer past the start
// wait: the outline), true (shown and operable), false (hidden), and lost (the
// engine gone: the outline, with the loss as the reason).
//
// - A Phoebus-style screen (fixtures/drafts/phoebus-visible-rule): a Start
//   button with its own `visible` rule, and a group with a `visible` rule
//   holding a speed entry and a read-only readback of the same channel.
// - The caQtDM embed case on TST-CAQTDM-MAIN's Visibility page: a group whose
//   `visible` rule sits above an embed (caInclude of TST-CAQTDM-VI-INCL) that
//   holds a button. The group is found by its rule and its embed in the
//   screen's IR, not by id, so a reconversion that renumbers ids keeps it.
//   The read-only label there is the text of the frame beside it, under a
//   `visible` rule over the same channel.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { installHareMock, installPvWriteRoute } from './hostFixture';
import type { MockChannel } from './hostFixture';
import { installManualEngine } from './formulaEngineMock';
import type { ManualEngine } from './formulaEngineMock';
import { cueOutline, expectVisibilityOutline } from './cue';
import { press } from './screenNodes';

test.describe.configure({ timeout: 90_000 });

const PREFIX = '/x/y/';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const DRAFTS = join(HERE, 'fixtures', 'drafts');

/** The first arm of every rule here (the condition holds): shown. */
const SAYS_SHOWN = 0;
/** The default arm (no condition holds): hidden. */
const SAYS_HIDDEN = -1;

const SILENT = 'no answer from the formula service';
const LOST = /connection lost/i;

type Puts = { count: number; writes: { pv: string; body: unknown }[] };

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

/** A writer that is shown and operable: no cue, no reason. */
async function expectWriterOperable(wrap: Locator, control: Locator) {
  await expect(wrap).toBeVisible();
  await expect(wrap).not.toHaveAttribute('aria-disabled', 'true');
  await expect(control).not.toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => cueOutline(wrap)).not.toContain('dashed');
  await expect(wrap).not.toHaveAttribute('title', /formula service|connection lost/i);
}

/** Nothing written and no dialog asking to write. */
async function expectNothingWritten(page: Page, puts: Puts) {
  await page.waitForTimeout(300);
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
}

/** A press on `control` asks to write; declined, nothing is written. */
async function expectPressAsksToWrite(page: Page, control: Locator, puts: Puts) {
  await press(page, control);
  await expect(page.getByTestId('canopy-write-confirm')).toBeVisible();
  await page.getByTestId('canopy-write-decline').click();
  await expect(page.getByTestId('canopy-write-confirm')).toHaveCount(0);
  expect(puts.count).toBe(0);
}

// --- Phoebus --------------------------------------------------------------

async function openPhoebus(page: Page): Promise<{ manual: ManualEngine; puts: Puts }> {
  const manual = await installManualEngine(page);
  await installHareMock(page, {
    channels: {
      'PHB:PUMP:ARMED': { value: 1, writable: false },
      'PHB:PUMP:LOCAL': { value: 1, writable: false },
      'PHB:PUMP:START': { value: 0, writable: true },
      'PHB:PUMP:SPEED': { value: 12, writable: true },
    },
  });
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 900, height: 500 });
  await page.goto(`${PREFIX}s/drafts/phoebus-visible-rule?theme=light`);
  await expect(page.locator('.viewer-canvas [data-testid="screen-root"]')).toBeVisible();
  return { manual, puts };
}

test('a Phoebus screen: writers under a `visible` rule wait for its answer, as an outline', async ({
  page,
}) => {
  const { manual, puts } = await openPhoebus(page);
  const at = (id: string) => page.locator(`.viewer-canvas [data-node-id="${id}"]`);
  const start = at('start');
  const startButton = start.getByRole('button', { name: 'Start' });
  const speed = at('speed');
  const speedInput = speed.locator('input');
  const readback = at('speed-readback');

  const group = at('local');

  const expectOutlines = async (reason: string | RegExp) => {
    // The button under its own rule; the group under its rule, with neither
    // the entry nor the read-only readback drawn in it.
    await expectVisibilityOutline(page, start, reason);
    await expectVisibilityOutline(page, group, reason);
    await expect(speed).toHaveCount(0);
    await expect(readback).toHaveCount(0);
    await page.keyboard.type('7');
    await page.keyboard.press('Enter');
    await expectNothingWritten(page, puts);
  };

  // Pending: before the first answer, within the start wait, nothing is drawn.
  await expect(at('title')).toBeVisible();
  await expect(start).toHaveCount(0);
  await expect(group).toHaveCount(0);
  await expect(speed).toHaveCount(0);
  await shot(page, 'phoebus-visible-pending');

  // Silent: no answer past the start wait: the outlines.
  await expectOutlines(SILENT);
  await shot(page, 'phoebus-visible-silent');

  // True: shown and operable.
  await manual.answer(SAYS_SHOWN);
  await expectWriterOperable(start, startButton);
  await expectWriterOperable(speed, speedInput);
  await expect(readback).toContainText('12');
  await shot(page, 'phoebus-visible-true');
  await expectPressAsksToWrite(page, startButton, puts);

  // False: hidden, the readback with its group.
  await manual.answer(SAYS_HIDDEN);
  await expect(start).toHaveCount(0);
  await expect(speed).toHaveCount(0);
  await expect(readback).toHaveCount(0);
  await expect(at('title')).toBeVisible();
  await shot(page, 'phoebus-visible-false');

  // Lost: the outlines again, the loss as the reason.
  await manual.lose();
  await expectOutlines(LOST);
  await shot(page, 'phoebus-visible-lost');
});

// --- caQtDM: TST-CAQTDM-MAIN ------------------------------------------------

const FOLDER = 'caqtdm-pages';
const MAIN = 'Display/TST-CAQTDM-MAIN';

type IrRule = { targetProperty: string };
type IrNode = {
  id: string;
  type: string;
  props?: { tabs?: string[] };
  rules?: IrRule[];
  children?: IrNode[];
};

const hasVisibleRule = (n: IrNode) => (n.rules ?? []).some((r) => r.targetProperty === 'visible');

/** Every node of `root`, depth first. */
function nodes(root: IrNode): IrNode[] {
  return [root, ...(root.children ?? []).flatMap(nodes)];
}

/**
 * What the test needs from MAIN's IR, found by shape rather than id: the tab
 * container and the index of its Visibility page; the first node with a
 * `visible` rule that holds an embed; and, beside it in the same parent, a
 * node with a `visible` rule that holds a text label.
 */
function mainTargets() {
  const doc = JSON.parse(readFileSync(join(DRAFTS, FOLDER, `${MAIN}.screen.json`), 'utf8')) as {
    root: IrNode;
  };
  const all = nodes(doc.root);
  const tabs = all.find((n) => n.type === 'tabs' && (n.props?.tabs ?? []).includes('Visibility'))!;
  const visibilityPage = tabs.props!.tabs!.indexOf('Visibility');
  const pageNode = tabs.children![visibilityPage]!;
  const inPage = nodes(pageNode);
  const group = inPage.find(
    (n) => hasVisibleRule(n) && (n.children ?? []).some((c) => c.type === 'embedded-display')
  );
  if (group === undefined) throw new Error('MAIN: no node with a visible rule over an embed');
  const parent = inPage.find((n) => (n.children ?? []).some((c) => c.id === group.id))!;
  // The parent's parent holds the sibling frames; one of them holds the label.
  const grand = inPage.find((n) => (n.children ?? []).some((c) => c.id === parent.id))!;
  const labelHolder = nodes(grand).find(
    (n) => hasVisibleRule(n) && (n.children ?? []).some((c) => c.type === 'text-label')
  );
  if (labelHolder === undefined) throw new Error('MAIN: no visible-ruled node over a text label');
  const label = labelHolder.children!.find((c) => c.type === 'text-label')!;
  return {
    tabsId: tabs.id,
    visibilityPage,
    groupId: group.id,
    holderId: labelHolder.id,
    labelId: label.id,
  };
}

/** The caqtdm-pages screens as drafts manifest entries (the folder is not in the manifest). */
function folderEntries(): object[] {
  const out: object[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.name.endsWith('.screen.json')) {
        const rel = relative(DRAFTS, path).split('\\').join('/');
        const id = rel.slice(0, -'.screen.json'.length);
        out.push({
          id,
          kind: 'ir',
          title: id,
          category: 'drafts',
          path: rel,
          schemaVersion: '1.0',
        });
      }
    }
  };
  walk(join(DRAFTS, FOLDER));
  return out;
}

async function openMain(page: Page): Promise<{ manual: ManualEngine; puts: Puts }> {
  const entries = folderEntries();
  await page.route('**/drafts/manifest.json', async (route) => {
    const response = await route.fetch();
    const manifest = (await response.json()) as { screens: object[] };
    await route.fulfill({
      response,
      json: { ...manifest, screens: [...manifest.screens, ...entries] },
    });
  });
  const manual = await installManualEngine(page);
  const channels: Record<string, MockChannel> = {
    'GM84:#VISIBILITY': { value: 0, writable: true },
    'GM84:TEST-AO': { value: 0, writable: true },
  };
  await installHareMock(page, { channels });
  const puts = await installPvWriteRoute(page);
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto(`${PREFIX}embed/drafts/${FOLDER}/${MAIN}?DEVICE=GM84`);
  await expect(page.locator('[data-testid="screen-root"]').first()).toBeVisible();
  return { manual, puts };
}

test('caQtDM MAIN: a button in an embed under a group`s `visible` rule waits for its answer', async ({
  page,
}) => {
  const { tabsId, visibilityPage, groupId, holderId, labelId } = mainTargets();
  const { manual, puts } = await openMain(page);
  const tab = page
    .locator(`[data-node-id="${tabsId}"]`)
    .first()
    .locator('[data-tab-pages]')
    .first()
    .locator(':scope > [data-tab-bar] [role="tab"]')
    .nth(visibilityPage);
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');

  const group = page.locator(`[data-node-id="${groupId}"]`).first();
  const embed = group.locator('[data-testid="embedded-screen"]');
  const button = embed.getByRole('button');
  // The button's wrapper: the innermost node around it (the button sits in
  // the node's content layer, not directly in it).
  const wrap = embed.locator('[data-node-id]', { has: page.getByRole('button') }).last();
  const holder = page.locator(`[data-node-id="${holderId}"]`).first();
  const label = page.locator(`[data-node-id="${labelId}"]`).first();

  const expectOutlines = async (reason: string | RegExp) => {
    // The group is an outline with no embed in it; so is the frame that holds
    // the read-only label, under its own rule over the same channel.
    await expectVisibilityOutline(page, group, reason);
    await expectVisibilityOutline(page, holder, reason);
    await expect(embed).toHaveCount(0);
    await expect(label).toHaveCount(0);
    await expectNothingWritten(page, puts);
  };

  // Pending: within the start wait, neither is drawn.
  await expect(group).toHaveCount(0);
  await expect(holder).toHaveCount(0);
  await shot(page, 'caqtdm-visible-pending');

  await expectOutlines(SILENT);
  await shot(page, 'caqtdm-visible-silent');

  await manual.answer(SAYS_SHOWN);
  await expectWriterOperable(wrap, button);
  await expect(label).toBeVisible();
  expect(await cueOutline(label)).not.toContain('dashed');
  await shot(page, 'caqtdm-visible-true');
  await expectPressAsksToWrite(page, button, puts);

  await manual.answer(SAYS_HIDDEN);
  await expect(group).toHaveCount(0);
  await expect(label).toHaveCount(0);
  await shot(page, 'caqtdm-visible-false');

  await manual.lose();
  await expectOutlines(LOST);
  await shot(page, 'caqtdm-visible-lost');
});
