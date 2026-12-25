// Where a field's message is drawn. A text entry that refuses an Enter says
// why; the screen renderer draws that sentence as it draws a hover label (in
// its label layer above the screen, wrapped, in free space near the field,
// in the label's neutral colours), so that it does not hang over the
// controls around a small field where there is free space. The entry renders
// what the host draws inside its own box while the message shows, and keeps
// the sentence as its accessible description in any case.

import { createContext } from 'react';
import type { ReactNode } from 'react';

/** What a host draws for a field's message: one sentence, by the field it is rendered in. */
export type DrawFieldMessage = (text: string) => ReactNode;

/** How the host draws a field's message, or null where nothing draws one (the description stays). */
export const FieldMessageContext = createContext<DrawFieldMessage | null>(null);
