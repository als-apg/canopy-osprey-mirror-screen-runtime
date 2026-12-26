// analog-clock: caQtDM's caClock. Times are read from the widget's `data-time`
// (local HH:MM:SS.mmm) and the hands' rotation.
import type React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import type { WidgetRendererProps } from '../registry/WidgetRegistry.js';
import { parseRgbColor, qtShade, rgbCss } from '../shared/qtColor.js';

interface Channel {
  connected: boolean;
  value: number;
  severity: number;
  timestamp: number;
}

let channel: Channel;

vi.mock('@slaclab/canopy-react', () => ({
  usePV: (address?: string) => ({
    address: address ?? '',
    displayValue: '',
    units: '',
    precision: 0,
    lowerLimit: 0,
    upperLimit: 0,
    ...channel,
    put: () => undefined,
  }),
}));

const { AnalogClock } = await import('./AnalogClock.js');
const Clock = AnalogClock as React.FC<WidgetRendererProps>;

// Alarm mode draws the render profile's alarm colours (the screen scheme's
// OK / MAJOR roles), not caQtDM's fixed AL_GREEN etc. (alarmdefs.h:32-35).
const GREEN = 'var(--pydm-alarm-none)';
const MAJOR_RED = '#ff0000';

function element(props: Record<string, unknown>, width = 100, height = 100) {
  return (
    <Clock
      id="c"
      type={'AnalogClock' as WidgetRendererProps['type']}
      layout={{ x: 0, y: 0, width, height }}
      props={{ pv: 'CLK:PV', pvName: 'CLK:PV', ...props }}
      isSelected={false}
      isEditing={false}
    />
  );
}

function shownTime(container: HTMLElement): string | null {
  return container.querySelector('[data-widget="analog-clock"]')!.getAttribute('data-time');
}

function rim(container: HTMLElement): string | null {
  return container.querySelector('[data-part="rim"]')!.getAttribute('fill');
}

function needle(container: HTMLElement, hand: string): Element {
  return container.querySelector(`[data-hand="${hand}"] [data-part="needle"]`)!;
}

function knob(container: HTMLElement, hand: string): Element {
  return container.querySelector(`[data-hand="${hand}"] [data-part="knob"]`)!;
}

/** `css` shaded as QColor::lighter / darker through the shared Qt arithmetic. */
function shade(css: string, ...steps: Array<['lighter' | 'darker', number]>): string {
  let rgb = parseRgbColor(css)!;
  for (const [way, factor] of steps) rgb = qtShade(rgb, way === 'lighter', factor);
  return rgbCss(rgb);
}

const QT_GRAY = '#a0a0a4';

function tick(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 1, 10, 8, 30, 0));
  channel = { connected: true, value: 0, severity: 0, timestamp: 0 };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('analog-clock local time (InternalTime)', () => {
  it('shows the browser clock and advances each second', () => {
    const { container } = render(element({ timeSource: 'local' }));
    expect(shownTime(container)).toBe('10:08:30.000');
    tick(999);
    expect(shownTime(container)).toBe('10:08:30.000');
    tick(1);
    expect(shownTime(container)).toBe('10:08:31.000');
    tick(1000);
    expect(shownTime(container)).toBe('10:08:32.000');
  });

  it('defaults to local when timeSource is absent', () => {
    const { container } = render(element({}));
    tick(1000);
    expect(shownTime(container)).toBe('10:08:31.000');
  });

  it('redraws every 200 ms with fastUpdate', () => {
    const { container } = render(element({ timeSource: 'local', fastUpdate: true }));
    expect(shownTime(container)).toBe('10:08:30.000');
    tick(200);
    expect(shownTime(container)).toBe('10:08:30.200');
    tick(200);
    expect(shownTime(container)).toBe('10:08:30.400');
  });

  it('points the hands at the shown time', () => {
    const { container } = render(element({}));
    const rot = (name: string) =>
      container.querySelector(`[data-hand="${name}"]`)!.getAttribute('transform');
    // 10:08:30 → second 30*6 = 180°, minute 8.5*6 = 51°, hour 10.141666…*30,
    // about the dial's centre: the middle of the 100x100 widget (the face is
    // drawn in the widget's pixels, qwt_dial.cpp:216-224 boundingRect).
    expect(rot('second')).toBe('rotate(180 50 50)');
    expect(rot('minute')).toBe('rotate(51 50 50)');
    expect(rot('hour')).toMatch(/^rotate\(304\.25 50 50\)$/);
    // The second hand is red (caclock.cpp:73-74), filled as Qwt's Arrow needle
    // (qwt_dial_needle.cpp qwtDrawArrowNeedle: brush Mid).
    expect(needle(container, 'second').getAttribute('fill')).toBe('#ff0000');
  });

  it('ignores channel updates', () => {
    channel = { connected: true, value: 1, severity: 2, timestamp: 1 };
    const { container, rerender } = render(element({ timeSource: 'local', alarmSensitive: true }));
    tick(500);
    channel = { connected: true, value: 2, severity: 2, timestamp: 2 };
    rerender(element({ timeSource: 'local', alarmSensitive: true }));
    expect(shownTime(container)).toBe('10:08:30.000');
  });
});

describe('analog-clock receive time (ReceiveTime)', () => {
  it('holds the browser time of the last update', () => {
    channel = { connected: true, value: 1, severity: 0, timestamp: 100 };
    const { container, rerender } = render(element({ timeSource: 'receive' }));
    expect(shownTime(container)).toBe('10:08:30.000');
    tick(5000);
    expect(shownTime(container)).toBe('10:08:30.000');

    // The record timestamp is not used: the browser time at arrival is.
    channel = { connected: true, value: 2, severity: 0, timestamp: 1 };
    rerender(element({ timeSource: 'receive' }));
    expect(shownTime(container)).toBe('10:08:35.000');
    tick(3250);
    expect(shownTime(container)).toBe('10:08:35.000');

    channel = { connected: true, value: 3, severity: 0, timestamp: 2 };
    rerender(element({ timeSource: 'receive' }));
    expect(shownTime(container)).toBe('10:08:38.250');
  });

  it('sets no ticking timer', () => {
    render(element({ timeSource: 'receive', fastUpdate: true }));
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('analog-clock colours', () => {
  it('draws the dial on baseColor.darker(150) in Static mode', () => {
    // setAlarmColors in Static mode paints colorTheme(baseColor.darker(150))
    // (caclock.cpp:126-155, header setColorMode/setBaseColor), so the dial's
    // Base circle (qwt_dial.cpp drawContents) is baseColor.darker(150):
    // QColor(0x30,0x60,0xc0).darker(150) = (32, 64, 128). The disc inside the
    // scale is WindowText = base.darker(200) (caclock.cpp:101).
    const { container } = render(element({ baseColor: '#3060c0', scaleColor: '#102030' }));
    expect(rim(container)).toBe('rgb(32, 64, 128)');
    expect(container.querySelector('[data-part="face"]')!.getAttribute('fill')).toBe(
      shade('#3060c0', ['darker', 150], ['darker', 200])
    );
  });

  it('draws an explicit scaleColor on the ticks and numerals, not the hands', () => {
    // scaleColor is Text only when scaleDefaultColor is false (caclock.cpp:96-100);
    // the converter states scaleColor only then. Ticks and labels take Text
    // (qwt_dial.cpp drawScale, qwt_abstract_scale_draw.cpp draw).
    const { container } = render(element({ baseColor: '#3060c0', scaleColor: '#102030' }));
    expect(container.querySelector('[data-part="ticks"]')!.getAttribute('stroke')).toBe('#102030');
    expect(container.querySelector('[data-part="numerals"]')!.getAttribute('fill')).toBe('#102030');
    expect(needle(container, 'minute').getAttribute('fill')).not.toBe('#102030');
  });

  it('draws the default scale colour as base.darker(200).lighter(800)', () => {
    // caclock.cpp:96-97, base = the colour colorTheme is called with (Static:
    // baseColor.darker(150)). For Qt::gray it is white.
    const { container } = render(element({ baseColor: QT_GRAY }));
    const text = shade(QT_GRAY, ['darker', 150], ['darker', 200], ['lighter', 800]);
    expect(text).toBe('rgb(255, 255, 255)');
    expect(container.querySelector('[data-part="ticks"]')!.getAttribute('stroke')).toBe(text);
    expect(container.querySelector('[data-part="numerals"]')!.getAttribute('fill')).toBe(text);
  });

  it('draws the default scale colour from a dark base too', () => {
    const { container } = render(element({ baseColor: '#202020' }));
    expect(container.querySelector('[data-part="ticks"]')!.getAttribute('stroke')).toBe(
      shade('#202020', ['darker', 150], ['darker', 200], ['lighter', 800])
    );
  });

  it('draws the hour and minute hands gray.lighter(150) with gray.lighter(130) knobs, whatever baseColor', () => {
    // The hands are made once in the constructor from Qt::gray
    // (caclock.cpp:50, 55, 68-77); setBaseColor only repaints the palette.
    const { container } = render(element({ baseColor: '#3060c0', scaleColor: '#102030' }));
    const hand = shade(QT_GRAY, ['lighter', 150]);
    const knobColour = shade(QT_GRAY, ['lighter', 130]);
    expect(hand).toBe('rgb(240, 240, 246)');
    expect(knobColour).toBe('rgb(208, 208, 213)');
    expect(needle(container, 'hour').getAttribute('fill')).toBe(hand);
    expect(needle(container, 'minute').getAttribute('fill')).toBe(hand);
    for (const h of ['hour', 'minute', 'second'])
      expect(knob(container, h).getAttribute('fill')).toBe(knobColour);
  });

  it('draws the sunken frame from Dark to Light, three pixels wide', () => {
    // QwtPainter::drawRoundFrame (qwt_painter.cpp): Sunken swaps Light and Dark,
    // gradient top-left to bottom-right, pen lineWidth 3 (caclock.cpp:62-63),
    // on boundingRect inset by half the line width. Light/Dark are
    // base.lighter(170)/darker(170) (caclock.cpp:94-95).
    const { container } = render(element({ baseColor: QT_GRAY }, 150, 150));
    const frame = container.querySelector('[data-part="frame"]')!;
    expect(frame.getAttribute('r')).toBe('73.5');
    expect(frame.getAttribute('stroke-width')).toBe('3');
    const stops = [...container.querySelectorAll('[data-part="frame-shade"] stop')];
    expect(stops.map((s) => s.getAttribute('stop-color'))).toEqual([
      shade(QT_GRAY, ['darker', 150], ['darker', 170]),
      shade(QT_GRAY, ['darker', 150], ['lighter', 170]),
    ]);
  });

  it('ignores baseColor in alarm mode', () => {
    const { container } = render(element({ baseColor: '#3060c0', alarmSensitive: true }));
    expect(rim(container)).toBe(GREEN);
  });

  it('is green before any update in local mode and stays green on MAJOR', () => {
    const { container, rerender } = render(element({ timeSource: 'local', alarmSensitive: true }));
    expect(rim(container)).toBe(GREEN);
    channel = { connected: true, value: 1, severity: 2, timestamp: 1 };
    rerender(element({ timeSource: 'local', alarmSensitive: true }));
    tick(1000);
    expect(rim(container)).toBe(GREEN);
  });

  it('is green before any update in receive mode and follows a MAJOR update', () => {
    const { container, rerender } = render(
      element({ timeSource: 'receive', alarmSensitive: true })
    );
    expect(rim(container)).toBe(GREEN);
    channel = { connected: true, value: 1, severity: 2, timestamp: 1 };
    rerender(element({ timeSource: 'receive', alarmSensitive: true }));
    expect(rim(container)).toBe(MAJOR_RED);
    channel = { connected: true, value: 2, severity: 0, timestamp: 2 };
    rerender(element({ timeSource: 'receive', alarmSensitive: true }));
    expect(rim(container)).toBe(GREEN);
  });

  it('builds the palette on the alarm colour in alarm mode', () => {
    // setAlarmColors passes the alarm colour itself to colorTheme
    // (caclock.cpp:130-155): the dial is that colour, the disc inside the
    // scale its darker(200), the default scale its darker(200).lighter(800).
    channel = { connected: true, value: 1, severity: 2, timestamp: 1 };
    const { container } = render(element({ timeSource: 'receive', alarmSensitive: true }));
    expect(rim(container)).toBe(MAJOR_RED);
    expect(container.querySelector('[data-part="face"]')!.getAttribute('fill')).toBe(
      shade(MAJOR_RED, ['darker', 200])
    );
    expect(container.querySelector('[data-part="ticks"]')!.getAttribute('stroke')).toBe(
      shade(MAJOR_RED, ['darker', 200], ['lighter', 800])
    );
  });

  it('a lost channel turns the dial white and keeps the last time (the renderer draws the cue)', () => {
    // SetColorsNotConnected: setAlarmColors(NOTCONNECTED) is AL_WHITE
    // (caqtdm_lib.cpp:5843-5845, caclock.cpp:150-152).
    channel = { connected: true, value: 1, severity: 2, timestamp: 1 };
    const { container, rerender } = render(
      element({ timeSource: 'receive', alarmSensitive: true })
    );
    tick(2000);
    channel = { connected: false, value: 1, severity: 4, timestamp: 1 };
    rerender(element({ timeSource: 'receive', alarmSensitive: true }));
    expect(rim(container)).toBe('#ffffff');
    expect(shownTime(container)).toBe('10:08:30.000');
    expect(container.querySelector('[data-widget="analog-clock"]')).not.toBeNull();
  });

  it('a lost channel is white in Static mode too, never a live colour', () => {
    channel = { connected: false, value: 0, severity: 0, timestamp: 0 };
    const { container } = render(element({ baseColor: '#a0a0a4' }));
    expect(rim(container)).toBe('#ffffff');
    expect(container.querySelector('[data-part="face"]')!.getAttribute('fill')).toBe(
      shade('#ffffff', ['darker', 200])
    );
  });

  it('keeps its colours in the editor, where no channel is connected', () => {
    channel = { connected: false, value: 0, severity: 0, timestamp: 0 };
    const { container } = render(
      <Clock
        id="c"
        type={'AnalogClock' as WidgetRendererProps['type']}
        layout={{ x: 0, y: 0, width: 100, height: 100 }}
        props={{ pv: 'CLK:PV', alarmSensitive: true }}
        isSelected={false}
        isEditing={true}
      />
    );
    expect(rim(container)).toBe(GREEN);
  });
});

describe('analog-clock face (caClock on QwtAnalogClock, Qwt 6.2.0)', () => {
  // 150x150: font 150/20 = 7.5 pt = 10 px; label extent = 1.117 em line
  // height (11.17) + major tick 6 + spacing 3 = 20.17 → ceil + 1 = 22
  // (qwt_dial.cpp scaleInnerRect, qwt_round_scale_draw.cpp extent); scale
  // radius = (150 - 2*3 - 2*22) / 2 = 50 about the centre (75, 75).
  const W = 150;

  it('draws the numerals 1..12 at a font of width/20 pt', () => {
    const { container } = render(element({}, W, W));
    const numerals = container.querySelector('[data-part="numerals"]')!;
    const labels = [...numerals.querySelectorAll('text')];
    // QwtAnalogClockScaleDraw::label: value 0 reads 12 (qwt_analog_clock.cpp).
    expect(labels.map((t) => t.textContent)).toEqual([
      '12',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
    ]);
    // caclock.cpp:117-122: pointSizeF(width/20) = 7.5 pt = 10 px at 96 dpi.
    expect(numerals.getAttribute('font-size')).toBe('10px');
    // Outside the ticks: 12 straight above the centre, 3 to its right, 6 below.
    const at = (i: number) => [
      Number(labels[i]!.getAttribute('x')),
      Number(labels[i]!.getAttribute('y')),
    ];
    expect(at(0)[0]).toBe(75);
    expect(at(0)[1]).toBeLessThan(75 - 50 - 9);
    expect(at(3)[0]).toBeGreaterThan(75 + 50 + 9);
    expect(at(6)[1]).toBeGreaterThan(75 + 50 + 9);
  });

  it('draws 12 major and 48 minor ticks outward from the scale radius', () => {
    const { container } = render(element({}, W, W));
    const ticks = container.querySelector('[data-part="ticks"]')!;
    // Pen width 3 (caclock.cpp:57-61), flat caps (qwt_abstract_scale_draw.cpp draw).
    expect(ticks.getAttribute('stroke-width')).toBe('3');
    expect(ticks.getAttribute('stroke-linecap')).toBe('butt');
    const major = [...ticks.querySelectorAll('[data-tick="major"]')];
    const minor = [...ticks.querySelectorAll('[data-tick="minor"]')];
    expect(major).toHaveLength(12);
    expect(minor).toHaveLength(48);
    // 12 o'clock major tick: radius 50 to 56 (length 6, caclock.cpp:65).
    expect(major[0]!.getAttribute('d')).toBe('M75 25L75 19');
    // First minor tick at 6°, length 2 (qwt_analog_clock.cpp scale draw).
    const [, x1, y1, x2, y2] = /^M(\S+) (\S+)L(\S+) (\S+)$/.exec(minor[0]!.getAttribute('d')!)!;
    expect(Math.hypot(Number(x1) - 75, Number(y1) - 75)).toBeCloseTo(50, 2);
    expect(Math.hypot(Number(x2) - 75, Number(y2) - 75)).toBeCloseTo(52, 2);
  });

  it('draws the arrow needles at the scale radius, the hour hand at 0.8 of it', () => {
    const { container } = render(element({}, W, W));
    // Arrow needle (qwt_dial_needle.cpp qwtDrawArrowNeedle): from half the
    // width at the centre to 0.3 width at length - peak, peak = max(2, 0.4 w).
    // Minute: width 5, length 50 → drawn pointing up before rotation.
    expect(needle(container, 'minute').getAttribute('d')).toBe(
      'M77.5 75L76.5 27L75 25L73.5 27L72.5 75'
    );
    // Hour: qRound(0.8 * 50) = 40 (qwt_analog_clock.cpp drawHand).
    expect(needle(container, 'hour').getAttribute('d')).toBe(
      'M77.5 75L76.5 37L75 35L73.5 37L72.5 75'
    );
    // Second: width 3 (caclock.cpp:73-74), length 50.
    expect(needle(container, 'second').getAttribute('d')).toBe(
      'M76.5 75L75.9 27L75 25L74.1 27L73.5 75'
    );
  });

  it('draws each knob min(2 width, 0.2 length) across', () => {
    const { container } = render(element({}, W, W));
    // qwt_dial_needle.cpp QwtDialSimpleNeedle::drawNeedle knobWidth.
    expect(knob(container, 'hour').getAttribute('r')).toBe('4');
    expect(knob(container, 'minute').getAttribute('r')).toBe('5');
    expect(knob(container, 'second').getAttribute('r')).toBe('3');
  });

  it('draws the second hand first and the hour hand on top', () => {
    // QwtAnalogClock::drawNeedle loops SecondHand, MinuteHand, HourHand
    // (qwt_analog_clock.h enum Hand).
    const { container } = render(element({}, W, W));
    const order = [...container.querySelectorAll('[data-hand]')].map((g) =>
      g.getAttribute('data-hand')
    );
    expect(order).toEqual(['second', 'minute', 'hour']);
  });

  it('centres a square dial in a wide widget, sized by its height', () => {
    // qwt_dial.cpp boundingRect: a min(w, h) square centred in the widget.
    const { container } = render(element({}, 250, W));
    expect(container.querySelector('[data-part="frame"]')!.getAttribute('cx')).toBe('125');
    expect(container.querySelector('[data-part="frame"]')!.getAttribute('r')).toBe('73.5');
  });
});
