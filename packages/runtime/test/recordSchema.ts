// The validator of the screen record's schema, for the record's tests.
//
// This harness is test-only and is not part of the published package.

import schema from '../src/record/screen-record.schema.json' with { type: 'json' };

interface Ajv2020 {
  compile(schema: object): ((data: unknown) => boolean) & { errors?: unknown[] | null };
}

// ajv (draft 2020-12, as the Screen IR schema) is loaded through
// @slaclab/canopy-screen-ir, the package that depends on it, because this
// package does not. The specifier is a variable so the type check, which has
// no Node types here, leaves the Node builtin alone.
async function loadAjv(): Promise<new (options: object) => Ajv2020> {
  const nodeModule = 'node:module';
  const { createRequire } = (await import(/* @vite-ignore */ nodeModule)) as {
    createRequire(from: string): { (id: string): unknown; resolve(id: string): string };
  };
  const irSchema = createRequire(import.meta.url).resolve('@slaclab/canopy-screen-ir/schema.json');
  const ajv = createRequire(irSchema)('ajv/dist/2020') as {
    default: new (options: object) => Ajv2020;
  };
  return ajv.default;
}

const Ajv = await loadAjv();

/** Whether `data` is a valid record; the reasons it is not are in `validateRecord.errors`. */
export const validateRecord = new Ajv({ allErrors: true, strict: true }).compile(schema);
