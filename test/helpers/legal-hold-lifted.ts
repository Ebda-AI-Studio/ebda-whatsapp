// LEGAL-STOP-1223 stops every deletion in production. The tests of the deletion itself still have to prove it is right for the day the hold ends,
// so they import these: the real functions with the hold lifted. What production does is proven in test/legal-hold.test.ts, which never imports this file.
import type { Env } from '../../src/env';
import { purgeInstapayProofs as purge } from '../../src/core/billing/instapay';
import { runDueOffboardings as runDue, runOffboarding as run, type RunHooks } from '../../src/core/ops/offboarding';

const LIFTED = { liftLegalHoldInTest: true } as const;
export const runOffboarding = (env: Env, ws: string, now?: number, hooks: RunHooks = {}) => run(env, ws, now, { ...hooks, ...LIFTED });
export const runDueOffboardings = (env: Env, now?: number, opts: { pageSize?: number; maxBatches?: number } = {}) => runDue(env, now, { ...opts, ...LIFTED });
export const purgeInstapayProofs = (env: Env, now?: number, opts: { page?: number; maxBatches?: number } = {}) => purge(env, now, { ...opts, ...LIFTED });
