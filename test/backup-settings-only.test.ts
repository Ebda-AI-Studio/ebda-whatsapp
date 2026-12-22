// A workspace that holds settings but never received a message and never ran a task had no nightly backup at all (only ingest and the alarm armed it).
import { env, runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { dailyBilling } from '../src/index';
import { exec, workspace } from './helpers/workspace';

const addWorkspace = (id: string) => env.DB.prepare('INSERT INTO workspaces (id, name, created_at) VALUES (?, ?, ?)').bind(id, 'made up', Date.now()).run();
const backupTasks = (ws: string) =>
  runInDurableObject(workspace(ws), (_i, s) => s.storage.sql.exec("SELECT kind FROM scheduled_tasks WHERE kind = 'backup'").toArray().length);
const alarmAt = (ws: string) => runInDurableObject(workspace(ws), (_i, s) => s.storage.getAlarm());

it('the daily pass arms the nightly backup of a workspace that only has settings, once', async () => {
  await addWorkspace('ws-settings-only');
  await exec('ws-settings-only', "INSERT INTO quick_replies (text, position, created_by, created_at) VALUES ('اهلا', 1, NULL, 1)");
  expect(await backupTasks('ws-settings-only')).toBe(0);
  await dailyBilling(env);
  await dailyBilling(env);
  expect(await backupTasks('ws-settings-only')).toBe(1);
  expect(await alarmAt('ws-settings-only')).not.toBeNull();
});

it('leaves a workspace with nothing in it, and a deleted one, unarmed', async () => {
  await addWorkspace('ws-nothing');
  await addWorkspace('ws-deleted');
  await exec('ws-deleted', "INSERT INTO quick_replies (text, position, created_by, created_at) VALUES ('x', 1, NULL, 1)");
  await env.DB.prepare("INSERT INTO offboarding (workspace_id, state, requested_by, requested_role, requested_at, execute_after) VALUES ('ws-deleted', 'done', 'u', 'operator', 1, 1)").run();
  await dailyBilling(env);
  expect(await backupTasks('ws-nothing')).toBe(0);
  expect(await backupTasks('ws-deleted')).toBe(0);
});
