import { describe, expect, it } from 'vitest';
import { clipOf, scrollViews } from './clip.js';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('a node cut by a scroll area', () => {
  it('wholly inside every area: not clipped, the visible box is the box', () => {
    expect(clipOf(box(10, 10, 20, 20), [box(0, 0, 100, 100)])).toEqual({
      clipped: null,
      visible: box(10, 10, 20, 20),
    });
    expect(clipOf(box(10, 10, 20, 20), [])).toEqual({
      clipped: null,
      visible: box(10, 10, 20, 20),
    });
  });

  it('wholly outside, below the bottom (tests w-603 in w-598): full, nothing visible', () => {
    expect(clipOf(box(624, 355, 105, 40), [box(595, 223, 181, 111)])).toEqual({
      clipped: 'full',
      visible: null,
    });
  });

  it('cut in part: part, the visible box is the box within the area', () => {
    expect(clipOf(box(44, 482, 137, 74), [box(35, 393, 179, 119)])).toEqual({
      clipped: 'part',
      visible: box(44, 482, 137, 30),
    });
  });

  it('within the inner area, cut by an outer one: the box within both', () => {
    expect(clipOf(box(10, 10, 20, 20), [box(0, 0, 100, 100), box(0, 0, 15, 100)])).toEqual({
      clipped: 'part',
      visible: box(10, 10, 5, 20),
    });
  });

  it('touching the edge from outside is full: no pixel of it shows', () => {
    expect(clipOf(box(0, 100, 50, 20), [box(0, 0, 100, 100)])).toMatchObject({ clipped: 'full' });
  });

  it('a fraction of a pixel over the edge is rounding, not a cut', () => {
    expect(clipOf(box(0, 0, 100.4, 100), [box(0, 0, 100, 100)])).toMatchObject({ clipped: null });
  });
});

describe('the scrolled views of a screen', () => {
  const area = (id: string, children: object[], geometry = box(0, 0, 100, 50)) => ({
    id,
    type: 'scroll-area',
    geometry,
    children,
  });
  const leaf = (id: string, geometry: object) => ({ id, type: 'pv-spinbox', geometry });

  it('an area whose content reaches past its box, under the tab page that holds it', () => {
    const root = {
      id: 'w-001',
      type: 'absolute-canvas',
      children: [
        {
          id: 'w-002',
          type: 'tabs',
          children: [
            { id: 'p0', type: 'qwidget-container', children: [] },
            {
              id: 'p1',
              type: 'qwidget-container',
              children: [area('w-534', [leaf('w-538', box(0, 60, 50, 30))])],
            },
          ],
        },
      ],
    };
    expect(scrollViews(root)).toEqual([{ area: 'w-534', path: [['w-002', 1]] }]);
  });

  it('an area whose content fits: no scrolled view', () => {
    expect(
      scrollViews({ id: 'r', type: 'x', children: [area('a', [leaf('b', box(0, 0, 50, 40))])] })
    ).toEqual([]);
  });

  it('content past the right edge counts too', () => {
    expect(
      scrollViews({ id: 'r', type: 'x', children: [area('a', [leaf('b', box(80, 0, 50, 40))])] })
    ).toEqual([{ area: 'a', path: [] }]);
  });
});
