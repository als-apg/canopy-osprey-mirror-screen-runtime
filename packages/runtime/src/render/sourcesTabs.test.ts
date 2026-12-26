// The white selected tab a Qt source means by default is the merged bar's:
// a caDoubleTabWidget (a grid with a row bar) keeps its own magenta.
import { describe, expect, it } from 'vitest';
import { withSourceDefaults } from './sources.js';

describe('tabs selectedColor on a Qt screen', () => {
  it('a merged bar takes the light face', () => {
    expect(withSourceDefaults('tabs', { tabs: ['a'] }, 'caqtdm-converter').selectedColor).toBe(
      '#ffffff'
    );
  });

  it('a double tab with a row bar takes none', () => {
    const props = { tabs: ['a', 'b'], pageGrid: { columns: 2, rowBar: true } };
    expect(withSourceDefaults('tabs', props, 'caqtdm-converter')).not.toHaveProperty(
      'selectedColor'
    );
  });

  it('a stated colour wins either way', () => {
    const props = { tabs: ['a'], pageGrid: { columns: 1, rowBar: true }, selectedColor: '#123456' };
    expect(withSourceDefaults('tabs', props, 'caqtdm-converter').selectedColor).toBe('#123456');
  });
});
