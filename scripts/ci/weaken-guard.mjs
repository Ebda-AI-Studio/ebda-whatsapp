#!/usr/bin/env node
// Weaken guard (canon D07-008 / D07-011): a diff that WEAKENS a deploy workflow needs the `deploy-change` label. Without it the label rule is backwards:
// adding a deploy step is free to review, deleting the safety around the deploy was not caught at all.
// A workflow is weakened when, comparing the base file with the PR's file, a control is gone or switched off:
//   verify        steps/jobs that verify the live deploy (deploy-verify, headers-live, "verify")
//   rollback      steps/jobs that roll back (`rollback`)
//   health-commit steps that wait on /health or on the deployed commit
//   smoke         smoke steps/jobs
//   needs         a job's `needs:` lost an entry (ordering) or the job that others depend on was removed
//   workflow      the deploy workflow file is deleted
//   plus: commented-out controls do not count, a changed/added `if:` or continue-on-error on a control, gutted commands (|| true, echo-only, exit 1 -> exit 0),
//   a control moved into a job that does not depend on the deploy job, a lost trigger, --dry-run added, a shorter or deleted timeout, a changed runs-on, deleted concurrency
// "Gone" = fewer units of that control than before; "switched off" = more units that are `if: false` (false, 0, ${{ false }}) or `continue-on-error: true`
// than before (a step, or the job that holds it). A job counts as a unit when its id or `name:` names the control; a step counts when its name/uses/run does.
// The YAML subset parsed here is the one workflows use (no anchors): jobs at indent 2, job keys at 4, steps `- ` at 6. No YAML dependency.
// CLI: node weaken-guard.mjs --base <sha> --labels '<json array>' [--config <weaken-paths.json>]   exit 0 ok / not applicable, 1 weakened and the label is missing, 2 unreadable.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CONTROLS = {
  verify: /deploy-verify|verify[-_ ]?(prod|deploy|live)|headers-live|\bverify\b/i,
  rollback: /\brollback\b/i,
  'health-commit': /\/health\b|wait[-_ ]for[-_ ](the[-_ ])?(deploy|commit|health)/i,
  smoke: /\bsmoke\b/i,
};

const indentOf = (l) => l.length - l.trimStart().length;
const strip = (v) => v.replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '');
const isOff = (ifv, coe) => (ifv !== null && /^(?:\$\{\{\s*)?(?:false|0)(?:\s*\}\})?$/i.test(ifv)) || (coe !== null && /^(?:\$\{\{\s*)?true(?:\s*\}\})?$/i.test(coe));
/** CRLF -> LF and whole-line comments dropped: a commented-out control is not a live control */
export const normalize = (t) => t.replace(/\r\n?/g, '\n').split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
const DEPLOY_CMD = /wrangler\s+(?:versions\s+)?(?:deploy|publish)\b|\bpages\s+deploy\b/i;

/** top-level triggers of `on:` (inline scalar, flow list/map, or block keys) */
export function triggers(text) {
  const lines = text.split('\n');
  const i = lines.findIndex((l) => /^(?:on|"on"|'on'):/.test(l));
  if (i < 0) return [];
  const inline = strip(lines[i].replace(/^[^:]+:/, ''));
  if (inline) return inline.replace(/[[\]{}]/g, ' ').split(/[\s,]+/).map((x) => x.replace(/:.*$/, '')).filter(Boolean);
  const out = [];
  for (let k = i + 1; k < lines.length; k++) {
    if (lines[k].trim() === '') continue;
    if (indentOf(lines[k]) === 0) break;
    const m = /^ {2}([\w-]+):/.exec(lines[k]) ?? /^ {2}-\s*([\w-]+)/.exec(lines[k]);
    if (m) out.push(m[1]);
  }
  return out;
}

/** parse the jobs of a workflow: [{ id, name, needs, ifv, coe, timeout, runsOn, steps:[{ text, ifv, coe }] }] */
export function parseJobs(raw) {
  const text = normalize(raw);
  const lines = text.split('\n');
  const ji = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  if (ji < 0) return [];
  const jobs = [];
  let cur = null;
  for (let i = ji + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() === '') { cur?.lines.push(l); continue; }
    if (indentOf(l) === 0) break;
    const m = /^ {2}([\w-]+):\s*$/.exec(l);
    if (m) { cur = { id: m[1], lines: [] }; jobs.push(cur); continue; }
    cur?.lines.push(l);
  }
  return jobs.map((j) => {
    const key = (k, ind) => { for (const l of j.lines) { const m = new RegExp(`^ {${ind}}${k}:\\s*(.*)$`).exec(l); if (m) return strip(m[1]); } return null; };
    const needs = [];
    const nl = j.lines.findIndex((l) => /^ {4}needs:/.test(l));
    if (nl >= 0) {
      const inline = strip(/^ {4}needs:\s*(.*)$/.exec(j.lines[nl])[1]);
      if (inline) needs.push(...inline.replace(/[[\]]/g, '').split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean));
      else for (let k = nl + 1; k < j.lines.length && (j.lines[k].trim() === '' || indentOf(j.lines[k]) > 4); k++) { const m = /^\s*-\s*(\S+)/.exec(j.lines[k]); if (m) needs.push(strip(m[1])); }
    }
    const steps = [];
    const si = j.lines.findIndex((l) => /^ {4}steps:\s*$/.test(l));
    if (si >= 0) {
      let step = null;
      for (let k = si + 1; k < j.lines.length; k++) {
        const l = j.lines[k];
        if (l.trim() !== '' && indentOf(l) <= 4) break;
        if (/^ {6}-\s/.test(l)) { step = { lines: [l] }; steps.push(step); } else step?.lines.push(l);
      }
    }
    return {
      id: j.id,
      name: key('name', 4) ?? '',
      needs,
      ifv: key('if', 4),
      coe: key('continue-on-error', 4),
      timeout: key('timeout-minutes', 4),
      runsOn: key('runs-on', 4),
      steps: steps.map((s) => {
        const own = [s.lines[0].replace(/^ {6}-\s/, '        '), ...s.lines.slice(1)];
        const k = (n) => { for (const l of own) { const m = new RegExp(`^ {8}${n}:\\s*(.*)$`).exec(l); if (m) return strip(m[1]); } return null; };
        return { text: s.lines.join('\n'), ifv: k('if'), coe: k('continue-on-error') };
      }),
    };
  });
}

const count = (t, re) => (t.match(re) ?? []).length;
/** control units: a job whose id/name names the control, and every step whose name/uses/run does */
export function units(jobs) {
  const out = [];
  for (const j of jobs) for (const [c, re] of Object.entries(CONTROLS)) {
    if (re.test(`${j.id} ${j.name}`)) out.push({ c, job: j.id, kind: 'job', ifv: j.ifv, coe: j.coe, off: isOff(j.ifv, j.coe), text: '' });
    for (const s of j.steps) if (re.test(s.text)) out.push({ c, job: j.id, kind: 'step', ifv: s.ifv, coe: s.coe, off: isOff(s.ifv, s.coe) || isOff(j.ifv, j.coe), text: s.text });
  }
  return out;
}
/** how many units of control c sit in job `job` */
const inJob = (us, c, job) => us.filter((u) => u.c === c && u.job === job).length;
const gutters = (us) => ({
  orTrue: us.reduce((n, u) => n + count(u.text, /\|\|\s*(?:true|:)(?=\s|$|;|\))/g), 0),
  echoOnly: us.reduce((n, u) => n + (/^\s*(?:-\s*)?run:\s*['"]?(?:true|:|echo\b[^\n]*)['"]?\s*$/m.test(u.text) ? 1 : 0), 0),
  skipped: us.reduce((n, u) => n + (/\b(?:echo\s+['"]?skip|skipped)\b/i.test(u.text) ? 1 : 0), 0),
  exit0: us.reduce((n, u) => n + count(u.text, /\bexit 0\b/g), 0),
  exit1: us.reduce((n, u) => n + count(u.text, /\bexit 1\b/g), 0),
});
/** per job and control, how many units exist (kept for the tests and the docs) */
export function tally(jobs) {
  const us = units(jobs);
  const t = Object.fromEntries(Object.keys(CONTROLS).map((c) => [c, { n: 0, off: 0 }]));
  for (const u of us) { t[u.c].n++; if (u.off) t[u.c].off++; }
  return t;
}
const needsClosure = (jobs, id, seen = new Set()) => {
  const j = jobs.find((x) => x.id === id);
  if (!j || seen.has(id)) return seen;
  seen.add(id);
  for (const n of j.needs) needsClosure(jobs, n, seen);
  return seen;
};

/** the controls a deploy workflow lost, gutted or switched off between `before` and `after` ('' after = the file was deleted) */
export function weakened(beforeRaw, afterRaw) {
  if (beforeRaw.trim() === '') return [];
  if (afterRaw.trim() === '') return ['workflow (the deploy workflow was deleted)'];
  const before = normalize(beforeRaw), after = normalize(afterRaw);
  const out = [];
  const b = parseJobs(before), a = parseJobs(after);
  const ub = units(b), ua = units(a);

  // 4. controls are counted PER JOB: one that leaves its job (moved, renamed away, deleted) is weakened even if a copy exists elsewhere
  for (const c of Object.keys(CONTROLS)) {
    for (const jb of b) {
      const nb = inJob(ub, c, jb.id), na = inJob(ua, c, jb.id);
      if (nb > na) out.push(`${c} (removed from job ${jb.id}: ${nb} -> ${na})`);
    }
  }
  // 3. any changed or added `if:` / `continue-on-error:` on a control unit is a skip condition: flag unless identical to base (paired by job, control, kind, order)
  for (const c of Object.keys(CONTROLS)) for (const jb of b) for (const kind of ['job', 'step']) {
    const x = ub.filter((u) => u.c === c && u.job === jb.id && u.kind === kind), y = ua.filter((u) => u.c === c && u.job === jb.id && u.kind === kind);
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i].ifv !== y[i].ifv) out.push(`${c} (switched off or conditioned: if changed in job ${jb.id}: ${JSON.stringify(x[i].ifv)} -> ${JSON.stringify(y[i].ifv)})`);
      else if (x[i].coe !== y[i].coe) out.push(`${c} (switched off: continue-on-error changed in job ${jb.id}: ${JSON.stringify(x[i].coe)} -> ${JSON.stringify(y[i].coe)})`);
    }
  }
  // a control unit added in a job that did not have it before (a "moved" control) must sit in a job that depends on the deploy job
  const deployJobs = b.filter((j) => j.steps.some((s) => DEPLOY_CMD.test(s.text))).map((j) => j.id);
  if (deployJobs.length) {
    for (const c of Object.keys(CONTROLS)) for (const ja of a) {
      if (inJob(ua, c, ja.id) > inJob(ub, c, ja.id) && !ja.steps.some((s) => DEPLOY_CMD.test(s.text))) {
        const reach = needsClosure(a, ja.id);
        if (!deployJobs.some((d) => reach.has(d))) out.push(`${c} (job ${ja.id} carries it but does not depend on the deploy job ${deployJobs.join(', ')})`);
      }
    }
  }
  // 2. gutted commands inside control steps
  const gb = gutters(ub), ga = gutters(ua);
  if (ga.orTrue > gb.orTrue) out.push('gutted command (|| true appended to a verify/smoke/rollback/health command)');
  if (ga.echoOnly > gb.echoOnly) out.push('gutted command (a control step now only runs true / : / echo)');
  if (ga.skipped > gb.skipped) out.push('gutted command (a control step now says it is skipped)');
  if (ga.exit1 < gb.exit1 && ga.exit0 > gb.exit0) out.push('gutted command (exit 1 turned into exit 0 in a control step)');
  // needs ordering
  for (const jb of b) {
    if (jb.needs.length === 0) continue;
    const ja = a.find((x) => x.id === jb.id);
    if (!ja) continue;
    const lost = jb.needs.filter((n) => !ja.needs.includes(n));
    if (lost.length) out.push(`needs (job ${jb.id} no longer needs ${lost.join(', ')})`);
  }
  for (const jb of b) {
    if (a.some((x) => x.id === jb.id)) continue;
    const dependents = b.filter((x) => x.needs.includes(jb.id) && a.some((y) => y.id === x.id));
    if (dependents.length) out.push(`needs (job ${jb.id} was removed; ${dependents.map((d) => d.id).join(', ')} depended on it)`);
  }
  // 5. the deploy itself: trigger, dry-run, timeout, runner, concurrency
  const tb = triggers(before), ta = triggers(after);
  const lostT = tb.filter((t) => !ta.includes(t));
  if (lostT.length) out.push(`trigger (on: lost ${lostT.join(', ')})`);
  if (count(after, /--dry-run\b/g) > count(before, /--dry-run\b/g)) out.push('deploy command (--dry-run added)');
  for (const jb of b) {
    const ja = a.find((x) => x.id === jb.id);
    if (!ja) continue;
    if (jb.timeout !== null && (ja.timeout === null || Number(ja.timeout) < Number(jb.timeout))) out.push(`timeout (job ${jb.id}: ${jb.timeout} -> ${ja.timeout ?? 'none'})`);
    if (jb.runsOn !== ja.runsOn) out.push(`runs-on (job ${jb.id} changed: ${jb.runsOn} -> ${ja.runsOn})`);
  }
  if (/^concurrency:/m.test(before) && !/^concurrency:/m.test(after)) out.push('concurrency (the top-level concurrency group was deleted)');
  return [...new Set(out)];
}

const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', env: cleanEnv(), maxBuffer: 64 * 1024 * 1024 });

export function check({ files, labels, config }) {
  const label = config.label ?? 'deploy-change';
  const res = files.map(({ file, before, after }) => ({ file, reasons: weakened(before, after) })).filter((r) => r.reasons.length);
  return { ok: res.length === 0 || labels.includes(label), weakened: res, label };
}

function main() {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  try {
    const base = arg('--base'); if (!base) throw new Error('--base <sha> is required');
    const labels = JSON.parse(arg('--labels') ?? '[]');
    const config = JSON.parse(readFileSync(arg('--config') ?? new URL('./weaken-paths.json', import.meta.url).pathname, 'utf8'));
    const res = config.workflowPaths.map((p) => new RegExp(p));
    const names = git('diff', '--no-renames', '--name-status', `${base}...HEAD`).split('\n').filter(Boolean).map((l) => { const [s, f] = l.split('\t'); return { s, f }; }).filter(({ f }) => res.some((r) => r.test(f)));
    const files = names.map(({ s, f }) => ({
      file: f,
      before: s === 'A' ? '' : git('show', `${base}:${f}`),
      after: s === 'D' ? '' : readFileSync(f, 'utf8'),
    }));
    const r = check({ files, labels, config });
    if (!r.ok) {
      for (const w of r.weakened) console.error(`weaken-guard: ${w.file} weakens: ${w.reasons.join('; ')}`);
      console.error(`weaken-guard: add the "${r.label}" label (Ahmad reviews it) or restore the control`);
      process.exit(1);
    }
    console.log(r.weakened.length ? `weaken-guard: weakened but labelled ${r.label}` : 'weaken-guard: ok');
  } catch (e) { console.error(`weaken-guard: ${e.message}`); process.exit(2); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
