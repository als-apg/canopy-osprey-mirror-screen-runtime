// A line draws an arrowhead only at the ends its props ask for: a line that
// names no arrows is a plain line, as in Qt Designer, caQtDM, EDM and Phoebus.

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { LineWidget } from './LineWidget.js';

afterEach(cleanup);

function line(props: Record<string, unknown>) {
  const { container } = render(
    <LineWidget
      id="l"
      type="Line"
      layout={{ x: 0, y: 0, width: 100, height: 20 }}
      props={{
        points: [
          { x: 0, y: 10 },
          { x: 100, y: 10 },
        ],
        ...props,
      }}
      isSelected={false}
      isEditing={false}
    />
  );
  const path = container.querySelector('svg > path') as SVGPathElement;
  return {
    markers: container.querySelectorAll('marker').length,
    start: path.getAttribute('marker-start'),
    end: path.getAttribute('marker-end'),
  };
}

describe('Line arrows', () => {
  it('a line that names no arrows has no arrowhead', () => {
    expect(line({})).toEqual({ markers: 0, start: null, end: null });
  });

  it('draws the arrowheads its props ask for', () => {
    expect(line({ arrowEnd: true })).toEqual({ markers: 1, start: null, end: 'url(#arrow-end-l)' });
    expect(line({ arrowStart: true, arrowEnd: true })).toEqual({
      markers: 2,
      start: 'url(#arrow-start-l)',
      end: 'url(#arrow-end-l)',
    });
  });
});

describe('Line points', () => {
  function pathOf(points: unknown) {
    const { container } = render(
      <LineWidget
        id="l"
        type="Line"
        layout={{ x: 0, y: 0, width: 150, height: 150 }}
        props={points === undefined ? {} : { points }}
        isSelected={false}
        isEditing={false}
      />
    );
    return (container.querySelector('svg > path') as SVGPathElement).getAttribute('d');
  }

  it('a line that states no points draws nothing (an empty polyline)', () => {
    expect(pathOf([])).toBe('');
    cleanup();
    expect(pathOf([{ x: 3, y: 4 }])).toBe('');
  });

  it('a line without a points list draws the builder default, corner to corner', () => {
    expect(pathOf(undefined)).toBe('M 0 0 L 150 150');
  });
});
