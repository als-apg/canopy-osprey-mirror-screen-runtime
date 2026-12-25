// The frame that marks a read-only control (`enabled: false`) is drawn in a
// colour that reaches 3:1 against what is behind it, measured on the shot:
// the value's colour where that does, else the scheme's text colour, else
// black or white. caNumeric_0 of the caQtDM tests screen draws its value in
// orange on light cyan, 2.23:1, where a frame in the value's colour was hard
// to see.
//
// The frame lies over the control's edge, so what is behind it is the
// control's own field and border. The value's colour is chosen where it
// reaches 3:1 against that (black on light grey), and not where it does not
// (dark grey on navy, 1.3:1; caNumeric_0's orange on light cyan).
//
// The screen states its fill, as a converted caQtDM screen does (Qt's window
// grey), in both themes. The screen replaces the e2e-panel draft in transit:
// no fixture file.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { frameColor, frameContrast } from './readOnlyFrame';

test.use({ viewport: { width: 1000, height: 700 } });

const PREFIX = '/x/y/';
const PANEL = `${PREFIX}embed/drafts/e2e-panel`;

type Props = Record<string, unknown>;

const CASES: { id: string; type: string; props: Props; value: string }[] = [
  // A caQtDM entry in the usual colours: black on light grey, 12.6:1.
  {
    id: 'entry-grey',
    type: 'pv-text-input',
    props: { foregroundColor: '#000000', backgroundColor: '#c8c8c8' },
    value: 'rgb(0, 0, 0)',
  },
  // caNumeric_0: orange on light cyan, 2.23:1.
  {
    id: 'spin-canumeric',
    type: 'pv-spinbox',
    props: { foregroundColor: '#fd8008', backgroundColor: '#aaffff' },
    value: 'rgb(253, 128, 8)',
  },
  // Dark grey on navy, 1.3:1.
  {
    id: 'spin-navy',
    type: 'pv-spinbox',
    props: { foregroundColor: '#303030', backgroundColor: '#000080' },
    value: 'rgb(48, 48, 48)',
  },
];

function panel() {
  const children = CASES.map(({ id, type, props }, i) => ({
    id: `ro-${id}`,
    type,
    props: { pv: `loc://${id}?type=double&init=48.7`, ...props, enabled: false },
    geometry: { x: 20, y: 20 + i * 50, width: 120, height: 30 },
  }));
  const height = 20 + CASES.length * 50;
  return {
    schemaVersion: '1.0',
    kind: 'screen',
    id: 'e2e-panel',
    metadata: {
      title: 'Read-only frame contrast',
      source: { type: 'caqtdm-converter' },
      size: { width: 200, height },
    },
    macros: [],
    root: {
      id: 'root',
      type: 'absolute-canvas',
      props: { width: 200, height, backgroundColor: '#e0dfde' },
      geometry: { x: 0, y: 0, width: 200, height },
      children,
    },
  };
}

const MODES = ['light', 'dark'] as const;

async function open(page: Page, mode: (typeof MODES)[number]): Promise<void> {
  await page.route(`**${PREFIX}drafts/e2e-panel.screen.json`, (route) =>
    route.fulfill({ json: panel() })
  );
  await page.goto(`${PANEL}?theme=${mode}`);
  await expect(page.locator('[data-testid="screen-root"]')).toHaveAttribute('data-theme', mode);
  for (const { id } of CASES)
    await expect(page.locator(`[data-node-id="ro-${id}"] input`)).toHaveValue(/48\.7/);
  await page.mouse.move(990, 690);
}

for (const mode of MODES) {
  test(`a read-only frame reaches 3:1 against what is behind it (${mode})`, async ({ page }) => {
    await open(page, mode);
    // The frame settles once the field's fill has faded in.
    for (const { id } of CASES)
      await expect
        .poll(() => frameContrast(page, `ro-${id}`), { message: `${id}: frame contrast` })
        .toBeGreaterThanOrEqual(3);
    // In the value's colour where that reaches 3:1 against what the frame
    // lies over, the field.
    await expect.poll(() => frameColor(page, 'ro-entry-grey')).toBe(CASES[0]!.value);
    // Not where it does not.
    await expect.poll(() => frameColor(page, 'ro-spin-navy')).not.toBe(CASES[2]!.value);
    await expect.poll(() => frameColor(page, 'ro-spin-canumeric')).not.toBe(CASES[1]!.value);
  });
}
