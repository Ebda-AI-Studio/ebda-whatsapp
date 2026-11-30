/**
 * Canon D07-032: no workflow names Umbra, an ebda-mac label or a self-hosted runner. Ebda repos are public, so GitHub-hosted runners are free;
 * every `runs-on` is a repo variable with a hosted-image fallback, never a Mac/self-hosted label that would queue forever once those runners are stopped.
 * (Replaces NO-HOSTED-RUNNERS-1's test: that rule was for private repos and is superseded.) The detector is tested on samples, then run over the real files.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../.github/workflows/', import.meta.url);
const BANNED = /umbra|ebda-mac|self-hosted/i;

/** Non-comment lines of a workflow text that name a banned runner. */
export function bannedRunnerLines(text: string): string[] {
  return text.split('\n').filter((l) => !/^\s*#/.test(l) && BANNED.test(l)).map((l) => l.trim());
}
/** `runs-on:` lines with no hosted-image fallback (ubuntu-*, or the deliberate no-runner fork label). */
export function runsOnWithoutHostedFallback(text: string): string[] {
  return text.split('\n').filter((l) => /^\s*runs-on:/.test(l) && !/ubuntu-\d[\w.-]*|ubuntu-latest|fork-pr-no-runner/.test(l)).map((l) => l.trim());
}

describe('the detectors', () => {
  it('flag a Mac label, umbra and a self-hosted label, but not comments', () => {
    expect(bannedRunnerLines("    runs-on: ${{ fromJSON(vars.X || '[\"ebda-mac-light\"]') }}")).toHaveLength(1);
    expect(bannedRunnerLines('    runs-on: [self-hosted, linux]')).toHaveLength(1);
    expect(bannedRunnerLines('    runs-on: ci-umbra')).toHaveLength(1);
    expect(bannedRunnerLines('    # we left Umbra and ebda-mac behind (self-hosted)')).toEqual([]);
  });
  it('flag a runs-on with no hosted fallback', () => {
    expect(runsOnWithoutHostedFallback('    runs-on: ${{ vars.EBDA_RUNS_ON }}')).toHaveLength(1);
    expect(runsOnWithoutHostedFallback("    runs-on: ${{ fromJSON(vars.EBDA_RUNS_ON || '[\"ubuntu-24.04\"]') }}")).toEqual([]);
  });
});

describe('the real workflows', () => {
  const files = readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
  it('walks real workflow files and finds runs-on lines (not a vacuous pass)', () => {
    expect(files.length).toBeGreaterThan(3);
    expect(files.reduce((a, f) => a + (readFileSync(new URL(f, DIR), 'utf8').match(/^\s*runs-on:/gm) ?? []).length, 0)).toBeGreaterThan(8);
  });
  it.each(files)('%s names no umbra / ebda-mac / self-hosted runner and every runs-on has a hosted fallback', (f) => {
    const t = readFileSync(new URL(f, DIR), 'utf8');
    expect(bannedRunnerLines(t)).toEqual([]);
    expect(runsOnWithoutHostedFallback(t)).toEqual([]);
  });
});
