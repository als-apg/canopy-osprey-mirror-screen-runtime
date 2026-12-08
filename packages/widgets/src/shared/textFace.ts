// The face of a text: the family, bold and italic that the IR carries
// (`fontFamily`, `fontBold`, `fontItalic`). Absent props give no style, so the
// widget keeps its own face.

import type { CSSProperties } from 'react';

/** The face props of a widget; any other props are ignored. */
export interface TextFaceProps {
  fontFamily?: unknown;
  fontBold?: unknown;
  fontItalic?: unknown;
}

/**
 * A family name as a CSS font-family list: the name quoted, with a generic
 * fallback (monospace for a mono family, else sans-serif) for a machine that
 * does not have it. A name that already lists families is taken as written.
 */
export function cssFontFamily(family: string): string {
  if (family.includes(',')) return family;
  const generic = /mono|courier/i.test(family) ? 'monospace' : 'sans-serif';
  return `"${family}", ${generic}`;
}

/**
 * The family of the face, or undefined when the IR names none. With the
 * Phoebus look a family name gets its generic fallback (Phoebus names one font,
 * such as Liberation Sans, that a browser may not have); any other screen keeps
 * the family as its IR writes it.
 */
export function faceFamily(props: TextFaceProps, phoebusLook: boolean): string | undefined {
  if (typeof props.fontFamily !== 'string' || props.fontFamily === '') return undefined;
  return phoebusLook ? cssFontFamily(props.fontFamily) : props.fontFamily;
}

/** The CSS of the face: family, weight and posture, each only when the IR states it. */
export function textFaceStyle(props: TextFaceProps, phoebusLook: boolean): CSSProperties {
  const family = faceFamily(props, phoebusLook);
  return {
    ...(family !== undefined ? { fontFamily: family } : {}),
    ...(props.fontBold === true ? { fontWeight: 700 } : {}),
    ...(props.fontItalic === true ? { fontStyle: 'italic' } : {}),
  };
}

/**
 * The CSS font shorthand of the face at `size` px, in `family` (the CSS list
 * the element is drawn with), for a canvas to measure the text the way the
 * element draws it.
 */
export function textFaceFont(props: TextFaceProps, size: number, family: string): string {
  const weight = props.fontBold === true ? 'bold ' : '';
  const posture = props.fontItalic === true ? 'italic ' : '';
  return `${posture}${weight}${size}px ${family}`;
}
