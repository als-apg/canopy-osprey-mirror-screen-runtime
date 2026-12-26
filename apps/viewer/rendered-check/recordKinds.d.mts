/** What a record of the rendered check is (recordKinds.mjs). */
export declare const RECORD_KIND: Readonly<{
  views: string;
  reach: string;
  pictured: string;
  waterfall: string;
}>;
export declare function recordsOf(
  records: Record<string, unknown>,
  kind: string
): [string, Record<string, unknown>][];
