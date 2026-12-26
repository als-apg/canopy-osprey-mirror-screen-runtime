// The shell-command icon is an original drawing in the box of caQtDM's
// exclamation.png (15 x 20, cashellcommand.cpp:30); the packages
// hold none of caQtDM's artwork (ND-108). Its badge does not fill the box
// and is outlined, so it reads on a light, a dark and a Qt-grey face.
import { describe, expect, it } from 'vitest';
import { EXCLAMATION_ICON } from './CarbonWidgets.js';

const svg = decodeURIComponent(EXCLAMATION_ICON.replace('data:image/svg+xml,', ''));

describe('the shell-command icon', () => {
  it('keeps the 15 x 20 box', () => {
    expect(svg).toContain('width="15" height="20" viewBox="0 0 15 20"');
  });

  it("holds none of exclamation.png's pixels", () => {
    for (const colour of ['#1093ef', '#0276d1', '#006ac5']) {
      expect(svg).not.toContain(colour);
    }
  });

  it('draws no ground, and outlines its badge', () => {
    expect(svg).not.toMatch(/<rect width="15" height="20"/);
    expect(svg).toMatch(/stroke="#[0-9a-f]{6}"/);
  });
});
