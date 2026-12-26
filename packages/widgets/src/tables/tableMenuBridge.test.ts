// The table-menu bridge: one handle per rendered table.
import { describe, expect, it } from 'vitest';
import {
  COPY_CSV_LABEL,
  PASTE_CSV_LABEL,
  createTableMenuHandle,
  isTableMenuHandle,
} from './tableMenuBridge.js';

describe('table menu bridge', () => {
  it('a fresh handle copies nothing and has no paste', () => {
    const h = createTableMenuHandle();
    expect(h.copyCsv()).toBe('');
    expect(h.paste).toBeNull();
  });
  it('every call gives its own handle (per instance, never shared)', () => {
    const a = createTableMenuHandle();
    const b = createTableMenuHandle();
    expect(a).not.toBe(b);
    a.copyCsv = () => '1,2';
    expect(b.copyCsv()).toBe('');
  });
  it('recognises a handle among untyped props', () => {
    expect(isTableMenuHandle(createTableMenuHandle())).toBe(true);
    expect(isTableMenuHandle({ copyCsv: () => '' })).toBe(false);
    expect(isTableMenuHandle(null)).toBe(false);
    expect(isTableMenuHandle('x')).toBe(false);
  });
  it("names caQtDM's menu items", () => {
    expect(COPY_CSV_LABEL).toBe('Copy Data as CSV');
    expect(PASTE_CSV_LABEL).toBe('Paste Data as CSV');
  });
});
