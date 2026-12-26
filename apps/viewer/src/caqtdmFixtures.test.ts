// Every converted screen under e2e/fixtures/drafts/caqtdm-pages/ (caQtDM pages
// and the one PyDM tooltip screen; see e2e/fixtures/SOURCES.md) is converter
// output the browser specs open as-is. Each must conform to the Screen IR
// contract of the SDK the viewer is built against, so a reconversion that emits
// something the SDK rejects fails here, not as a blank page in a browser spec.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validate } from '@slaclab/canopy-screen-ir';

const require = createRequire(import.meta.url);
const FOLDER = dirname(require.resolve('../e2e/fixtures/drafts/caqtdm-pages/tests.screen.json'));

/** The SDK release whose schema the fixtures were converted for. */
const SDK_VERSION = '0.3.1-als.31';

function screenFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return screenFiles(path);
    return entry.name.endsWith('.screen.json') ? [path] : [];
  });
}

const FILES = screenFiles(FOLDER)
  .map((path) => relative(FOLDER, path))
  .sort();

describe('converted caQtDM fixtures', () => {
  it(`are checked against the SDK ${SDK_VERSION} schema`, () => {
    // The package's exports hide its package.json; read the viewer's installed copy.
    const viewer = dirname(require.resolve('../package.json'));
    const manifest = join(viewer, 'node_modules/@slaclab/canopy-screen-ir/package.json');
    const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { version: string };
    expect(pkg.version).toBe(SDK_VERSION);
  });

  it('include the test screens and what they open', () => {
    expect(FILES).toEqual(
      expect.arrayContaining([
        'tests.screen.json',
        'status-fidelity.screen.json',
        'Display/TST-CAQTDM-MAIN.screen.json',
        'bpminclude_child1.screen.json',
        'includeTest/testA.screen.json',
        'wmsignal_toolbox_resize.screen.json',
        'macrotest.screen.json',
        'popup.screen.json',
        'replaceMacro.screen.json',
        'replace-forms.screen.json',
        'window-commands.screen.json',
        'softpv-initial-value.screen.json',
        'pydm-tooltip.screen.json',
      ])
    );
  });

  it.each(FILES)('%s validates', (file) => {
    const doc: unknown = JSON.parse(readFileSync(join(FOLDER, file), 'utf8'));
    expect(validate(doc)).toEqual([]);
  });
});
