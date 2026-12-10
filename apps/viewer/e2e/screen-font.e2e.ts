// A converted Phoebus or EDM screen draws every text in Liberation Sans, the
// face the source was drawn in; readouts and entries too, which draw in the
// house mono font on a native screen. The faces are served with the viewer,
// so a control room without internet access draws them. The screen is served
// in place of the E2E panel, so the manifest and the other specs see no new file.

import { expect, test, type Page } from '@playwright/test';

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

test.describe.configure({ timeout: 20_000 });
test.use({ viewport: { width: 1000, height: 700 } });

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function panel(sourceType: string) {
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'E2E Panel',
      source: { type: sourceType },
      size: { width: 400, height: 200 },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 400, height: 200 },
      geometry: at(0, 0, 400, 200),
      children: [
        { id: 'label', type: 'text-label', props: { text: 'Label' }, geometry: at(10, 10, 120, 20) },
        {
          id: 'readout',
          type: 'pv-label',
          props: { pv: 'loc://font_readout(1.5)' },
          geometry: at(10, 40, 120, 20),
        },
        {
          id: 'entry',
          type: 'pv-text-input',
          props: { pv: 'loc://font_entry(2.5)' },
          geometry: at(10, 70, 120, 24),
        },
        {
          id: 'button',
          type: 'pv-button',
          props: { pv: 'loc://font_button(0)', label: 'Go', pressValue: '1' },
          geometry: at(10, 100, 120, 24),
        },
        {
          id: 'combo',
          type: 'pv-enum-combobox',
          props: { pv: 'loc://font_combo("On")' },
          geometry: at(10, 130, 120, 20),
        },
      ],
    },
  };
}

const node = (page: Page, id: string) => page.locator(`[data-node-id="${id}"]`);

/** The computed face of the element in a node that draws its text. */
const TEXT_OF: Record<string, string> = {
  label: 'span',
  readout: '.carbon-pv-display__value',
  entry: 'input',
  button: 'button',
  combo: '.cds--list-box__label',
};

async function faces(page: Page): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [id, sel] of Object.entries(TEXT_OF)) {
    const el = node(page, id).locator(sel).first();
    await expect(el).toBeVisible();
    out[id] = await el.evaluate((e) => getComputedStyle(e).fontFamily.split(',')[0]!.trim());
  }
  return out;
}

async function open(page: Page, sourceType: string) {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel(sourceType) })
  );
  await page.goto(PANEL);
  await expect(node(page, 'combo')).toBeVisible();
}

test('a converted screen draws every text in Liberation Sans @embed', async ({ page }) => {
  await open(page, 'bob-converter');
  const sans = '"Liberation Sans"';
  expect(await faces(page)).toEqual({
    label: sans,
    readout: sans,
    entry: sans,
    button: sans,
    combo: sans,
  });
  // The four faces come with the viewer, not from the system.
  const loaded = await page.evaluate(async () => {
    const out: string[] = [];
    for (const font of ['14px', 'bold 14px', 'italic 14px', 'italic bold 14px']) {
      const [face] = await document.fonts.load(`${font} "Liberation Sans"`);
      out.push(face ? `${face.weight} ${face.style}` : 'none');
    }
    return out;
  });
  expect(loaded).toEqual(['400 normal', '700 normal', '400 italic', '700 italic']);
});

test('a native screen keeps the house fonts @embed', async ({ page }) => {
  await open(page, 'hand-authored');
  const f = await faces(page);
  expect(f.readout).toBe('"IBM Plex Mono"');
  expect(f.entry).toBe('"IBM Plex Mono"');
  expect(f.label).toBe('"IBM Plex Sans"');
  expect(f.button).toBe('"IBM Plex Sans"');
  expect(f.combo).toBe('"IBM Plex Sans"');
});
