// The screen record of a page (window.__canopy.screenRecord), read and checked
// against screen-record.schema.json, for the specs that look into it.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA = join(HERE, '../../../packages/runtime/src/record/screen-record.schema.json');

// --- the schema ------------------------------------------------------------

interface Validator {
  (data: unknown): boolean;
  errors?: unknown[] | null;
}

// ajv (draft 2020-12) is reached through @slaclab/canopy-screen-ir, the
// package that depends on it, as the runtime's own schema test does.
function schemaValidator(): Validator {
  const require = createRequire(import.meta.url);
  const irSchema = require.resolve('@slaclab/canopy-screen-ir/schema.json');
  const Ajv = (
    createRequire(irSchema)('ajv/dist/2020') as {
      default: new (options: object) => { compile(schema: object): Validator };
    }
  ).default;
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as object;
  return new Ajv({ allErrors: true, strict: true }).compile(schema);
}

const validate = schemaValidator();

// --- the record as the page gives it ---------------------------------------

export interface RecordChannel {
  prop: string;
  name: string;
  write: string | null;
  connected: boolean | null;
  display?: string;
  opened?: unknown;
}

interface RecordWidget {
  key: string;
  nodeId: string;
  type: string;
  parent: string | null;
  channels: RecordChannel[];
}

interface RecordWrite {
  channel: string;
  old?: unknown;
  new?: unknown;
  array?: { length: number; changed: object[]; more: number };
  outcome: string;
}

export interface ScreenRecord {
  status: string;
  valueSource: string;
  screen: {
    category: string;
    id: string;
    macros: { [name: string]: string };
    source: { type: string };
  };
  openedAt: string;
  view: { tabs: { [key: string]: number } };
  widgets: RecordWidget[];
  writes: RecordWrite[];
  truncated: unknown;
}

/**
 * The page's `full` record once its screen is drawn, after checking it is
 * compact JSON the schema accepts. A screen shows its widgets a little before
 * the page calls it drawn; until then the record is `unfinished` and lists no
 * widgets, so it is waited out here and never returned.
 */
export async function readRecord(page: Page): Promise<ScreenRecord> {
  let full = '';
  await expect
    .poll(
      async () => {
        const texts = await page.evaluate(() => {
          const canopy = (window as unknown as { __canopy?: { screenRecord?: () => unknown } })
            .__canopy;
          return canopy?.screenRecord?.() as { full: string } | null | undefined;
        });
        if (!texts) return 'no record';
        full = texts.full;
        return (JSON.parse(full) as ScreenRecord).status;
      },
      { message: 'the record is of a drawn screen' }
    )
    .toBe('drawn');
  return checkedRecord(full);
}

/** The record in `text`, after checking it is compact JSON the schema accepts. */
export function checkedRecord(text: string): ScreenRecord {
  const record = JSON.parse(text) as ScreenRecord;
  expect(JSON.stringify(record), 'the text is compact JSON').toBe(text);
  const valid = validate(record);
  expect(valid ? [] : validate.errors, 'schema errors').toEqual([]);
  return record;
}
