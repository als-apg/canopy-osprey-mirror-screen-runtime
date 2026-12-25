// The related-display icon is an original drawing in the box of caQtDM's
// fileopen.png (16 x 13, carelateddisplay.cpp:30); the packages
// hold none of caQtDM's artwork (ND-108). It has no ground of its own, so it reads
// on a light and on a dark button face.
import { describe, expect, it } from 'vitest';
import { FILE_OPEN_ICON } from './CarbonWidgets.js';

const svg = decodeURIComponent(FILE_OPEN_ICON.replace('data:image/svg+xml,', ''));

describe('the related-display icon', () => {
  it('keeps the 16 x 13 box', () => {
    expect(svg).toContain('width="16" height="13" viewBox="0 0 16 13"');
  });

  it("holds none of fileopen.png's pixels", () => {
    for (const colour of ['#bfc2bf', '#808304', '#f3f704', '#f3f7f3', '#040404']) {
      expect(svg).not.toContain(colour);
    }
  });

  it('draws no ground, and outlines its folder', () => {
    expect(svg).not.toMatch(/<rect width="16" height="13"/);
    expect(svg).toMatch(/stroke="#[0-9a-f]{6}"/);
  });
});
