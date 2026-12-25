// A text entry fills its authored height, as a QLineEdit fills its geometry
// (qlineedit.cpp paintEvent draws in rect()). Carbon's TextInput nests the
// input in a field wrapper that is a column flex item sized to its content;
// the widget stylesheet lets that wrapper take the column's height, so the
// input's `height: 100%` resolves against the widget box. jsdom does no
// layout, so this reads the stylesheet rule.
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

describe('pv-text-input height', () => {
  it('lets the field wrapper take the whole widget height', () => {
    expect(rule('.carbon-pv-input .cds--text-input__field-wrapper')).toMatch(/flex:\s*1 1 auto/);
  });

  // Inside a read-only frame the box is a few px lower than the field's own
  // line (2 px for the frame, 3 px with the no-state cue: readOnlyFrame.tsx).
  // Carbon's outer field wrapper is a flex item, whose min-height is its
  // content's height (CSS Flexbox 4.5): unless that floor is lifted, the
  // field keeps its line's height and runs out of the box's bottom, over the
  // frame. A caLineEdit keeps its geometry and scales its font to it
  // (calineedit.cpp:119, 341-343); fitText steps the font down to fit.
  it('lets both field wrappers shrink below the field line, to the widget height', () => {
    expect(rule('.carbon-pv-input .cds--text-input__field-outer-wrapper')).toMatch(
      /min-block-size:\s*0/
    );
    expect(rule('.carbon-pv-input .cds--text-input__field-wrapper')).toMatch(/min-block-size:\s*0/);
  });

  it('keeps the input at the full height of that wrapper', () => {
    expect(rule('.carbon-pv-input .cds--text-input')).toMatch(/height:\s*100%/);
    expect(rule('.carbon-pv-input .cds--text-input-wrapper')).toMatch(/height:\s*100%/);
  });
});
