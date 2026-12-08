import { describe, expect, it } from 'vitest';
import { cssFontFamily, faceFamily, textFaceFont, textFaceStyle } from './textFace.js';

describe('textFaceStyle', () => {
  it('states no face for a text whose IR names none, so the widget keeps its own', () => {
    expect(textFaceStyle({}, true)).toEqual({});
  });

  it('draws a bold italic family with the weight and posture the IR names', () => {
    expect(
      textFaceStyle({ fontFamily: 'Liberation Sans', fontBold: true, fontItalic: true }, true)
    ).toEqual({
      fontFamily: '"Liberation Sans", sans-serif',
      fontWeight: 700,
      fontStyle: 'italic',
    });
  });

  it('keeps a regular face regular', () => {
    expect(textFaceStyle({ fontFamily: 'Liberation Sans', fontBold: false }, true)).toEqual({
      fontFamily: '"Liberation Sans", sans-serif',
    });
  });
});

describe('faceFamily', () => {
  it('gives a family its generic fallback only with the Phoebus look', () => {
    expect(faceFamily({ fontFamily: 'Helvetica' }, true)).toBe('"Helvetica", sans-serif');
    expect(faceFamily({ fontFamily: 'Helvetica' }, false)).toBe('Helvetica');
    expect(faceFamily({ fontFamily: '' }, true)).toBeUndefined();
  });
});

describe('cssFontFamily', () => {
  it('falls back to a generic family the machine may lack, monospace for a mono family', () => {
    expect(cssFontFamily('Liberation Mono')).toBe('"Liberation Mono", monospace');
    expect(cssFontFamily('helvetica')).toBe('"helvetica", sans-serif');
  });

  it('takes a list of families as written', () => {
    expect(cssFontFamily('IBM Plex Sans, sans-serif')).toBe('IBM Plex Sans, sans-serif');
  });
});

describe('textFaceFont', () => {
  it('is the canvas font of the face, so text is measured at the weight it is drawn in', () => {
    expect(textFaceFont({ fontBold: true }, 14, '"Liberation Sans", sans-serif')).toBe(
      'bold 14px "Liberation Sans", sans-serif'
    );
    expect(textFaceFont({ fontItalic: true, fontBold: true }, 12, 'sans-serif')).toBe(
      'italic bold 12px sans-serif'
    );
  });
});
