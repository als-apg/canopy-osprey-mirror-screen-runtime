// The @font-face rules the viewer ships. Firefox cancels the download of a face
// whose src lists local() when it rebuilds its platform font list (once, a few
// seconds after the browser starts) and leaves that face loading for good:
// document.fonts.load(), check() and ready never settle for its family, so a
// chart that waits for its font keeps the fallback. The viewer's faces therefore
// name their files only. They are otherwise the faces the @ibm/plex-* packages
// declare: same files, weights, styles, unicode ranges and order.
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compile, compileString, type FileImporter, Logger } from 'sass';
import { describe, expect, it } from 'vitest';

const here = resolve(__dirname, '..');

/** Resolves a bare `@scope/pkg/sub/path` the way Node does, from the importing file. */
const packages: FileImporter = {
  findFileUrl(url, { containingUrl }) {
    if (url.startsWith('.') || url.includes(':')) return null;
    const parts = url.split('/');
    const name = parts.slice(0, url.startsWith('@') ? 2 : 1).join('/');
    let dir = containingUrl ? dirname(fileURLToPath(containingUrl)) : here;
    for (;;) {
      const candidate = join(dir, 'node_modules', name);
      if (existsSync(candidate)) {
        const sub = parts.slice(name.split('/').length).join('/');
        return pathToFileURL(join(realpathSync(candidate), sub));
      }
      const up = dirname(dir);
      if (up === dir) return null;
      dir = up;
    }
  },
};
const options = { importers: [packages], logger: Logger.silent };

const faces = (css: string): string[] =>
  (css.match(/@font-face\s*{[^}]*}/g) ?? []).map((rule) => rule.replace(/\s+/g, ' '));

const shipped = faces(compile(resolve(here, 'src/index.scss'), options).css);

describe('the @font-face rules the viewer ships', () => {
  it('name their files only: no src lists local()', () => {
    expect(shipped.length).toBeGreaterThan(0);
    expect(shipped.filter((rule) => /local\(/.test(rule))).toEqual([]);
  });

  it('are the faces the IBM Plex packages declare for the Carbon weights, without local()', () => {
    // The weights Carbon itself declares: light, regular and semibold, upright and italic.
    const weights =
      '$font-weights: (bold: false, boldItalic: false, extralight: false, extralightItalic: false, ' +
      'italic: true, light: true, lightItalic: true, medium: false, mediumItalic: false, regular: true, ' +
      'semibold: true, semiboldItalic: true, text: false, textItalic: false, thin: false, thinItalic: false)';
    const upstream = faces(
      compileString(
        `@use '@ibm/plex-sans/scss' as sans with (${weights});\n` +
          `@use '@ibm/plex-mono/scss' as mono with (${weights});\n` +
          `@include sans.all($font-prefix: '@ibm/plex-sans');\n` +
          `@include mono.all($font-prefix: '@ibm/plex-mono');\n`,
        { ...options, url: pathToFileURL(resolve(here, 'src/upstream.scss')) }
      ).css
    ).map((rule) => rule.replace(/local\([^)]*\),\s*/g, ''));
    expect(upstream.length).toBe(78);
    expect(shipped.filter((rule) => /IBM Plex/.test(rule))).toEqual(upstream);
  });
});
