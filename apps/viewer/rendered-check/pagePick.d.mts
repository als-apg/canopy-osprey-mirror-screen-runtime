/** Where a page sender's press goes (pagePick.mjs). */
export interface SendsTo {
  target: string;
  pages: string[];
  offset: number;
  page: number | null;
}
export declare function sendsToOf(
  root: { id: string; children?: object[] },
  send: { target: string; offset: number; page?: number; axis?: string }
): SendsTo | null;
export declare function senderItem(
  items: number,
  selected: number | null,
  sendsTo: Pick<SendsTo, 'pages' | 'offset'>,
  shown: number
): number | null;
export declare function shownBlocksPress(sendsTo: Pick<SendsTo, 'page'>, shown: number): boolean;
