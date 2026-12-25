// A drop-down whose node states its fill shows that fill the moment its state
// changes it (connected, read-only, lost), as Qt repaints a QComboBox at once.
// Carbon eases a field's background over 70 ms: on a stated fill that is a
// passage through colours the screen never states, white to the fill on
// connect. The stated-fill field does not animate its background.
import { describe, expect, it } from 'vitest';

// The package's tsconfig carries no node types; under jsdom import.meta.url is
// not a file URL, so the file is found from __dirname.
declare const __dirname: string;
const fsModule = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync: (path: string, encoding: 'utf8') => string;
};
const css = readFileSync(`${__dirname}/../../styles.css`, 'utf8');

function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) return '';
  return css.slice(at, css.indexOf('}', at));
}

describe('a drop-down with a stated fill', () => {
  it('changes its fill without a transition', () => {
    expect(rule('.carbon-pv-dropdown[data-stated-fill] .cds--dropdown')).toMatch(
      /transition:\s*none/
    );
  });
});
