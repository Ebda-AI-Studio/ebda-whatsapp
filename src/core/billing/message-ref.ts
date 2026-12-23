/**
 * The two forms in which a money table may name a WhatsApp message: Meta's id (wamid), or its hash. Every lookup finds BOTH forms; rows are
 * written with Meta's id. Existing rows are never rewritten.
 *
 * A send keeps the form it was born with: look it up here while Meta's id is in hand, then use only the id stored on the row.
 */
import { createHash } from 'node:crypto';

const HASHED = 'h1:';
const LABEL = 'ebda-chat:money:message-id:v1:';
const REPLY = 'reply:';

/** The hashed form of a message id. An id that is already hashed is returned as it is. Synchronous: it runs inside storage transactions. */
export const hashedMessageId = (id: string): string => (id.startsWith(HASHED) ? id : HASHED + createHash('sha256').update(LABEL + id).digest('hex'));

/** Every form one message id may be stored in. A hash cannot be turned back, so a hashed id has only itself. */
export const messageIdForms = (id: string): string[] => (id.startsWith(HASHED) ? [id] : [hashedMessageId(id), id]);

/** Every ref the hold of one send may be stored under. Only an auto reply's key (`reply:<Meta's id of the customer's message>`) carries a message id; other keys are our own. */
export const holdRefForms = (key: string): string[] =>
  (key.startsWith(REPLY) ? messageIdForms(key.slice(REPLY.length)).map((id) => `msg:${REPLY}${id}`) : [`msg:${key}`]);
