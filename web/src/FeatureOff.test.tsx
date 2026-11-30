import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumbersScreen } from './components/NumbersScreen';
import { TemplatesScreen } from './components/TemplatesScreen';
import { ApiError, isFeatureOff } from './data/api';
import { createSampleSource } from './data/sample';
import type { NumbersApi, TemplatesApi } from './data/source';
import { STRINGS } from './i18n';
import { fakeApi } from './templates-fixtures';

afterEach(cleanup);
const t = STRINGS.ar;
const off = () => new ApiError('not_found', 404, 'feature_off');
const sampleNumbers = (over: Partial<NumbersApi> = {}): NumbersApi => ({ ...createSampleSource().numbers!, ...over });

describe('isFeatureOff', () => {
  it('is true only for the explicit 404 feature_off', () => {
    expect(isFeatureOff(off())).toBe(true);
    expect(isFeatureOff(new ApiError('not_found', 404))).toBe(false);
    expect(isFeatureOff(new ApiError('not_found', 404, 'no_active_number'))).toBe(false);
    expect(isFeatureOff(new ApiError('unavailable', 503, 'feature_off'))).toBe(false);
    expect(isFeatureOff(new Error('network'))).toBe(false);
  });
});

describe('numbers screen with the feature switched off', () => {
  it('says it is not available yet: no load error, no retry, no connect button', async () => {
    const api = sampleNumbers({ list: vi.fn(async () => { throw off(); }) });
    render(<NumbersScreen t={t} lang="ar" source={createSampleSource()} api={api} />);
    await act(async () => undefined);
    expect(screen.getByText(t.featureOffTitle)).toBeTruthy();
    expect(screen.getByText(t.numbersOffBody('ابدأ شات'))).toBeTruthy();
    expect(screen.queryByText(t.dataLoadError)).toBeNull();
    expect(screen.queryByRole('button', { name: t.retry })).toBeNull();
    expect(screen.queryByRole('button', { name: t.connectNumber })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('numbers off but the shared number ON: the owner still gets the join card under the not-available block', async () => {
    const base = createSampleSource().numbers!;
    const api = sampleNumbers({ list: vi.fn(async () => { throw off(); }), shared: { ...base.shared!, status: vi.fn(async () => ({ available: true, member: false, displayName: null, displayPhone: '+20 100 555 0001', packageRequired: false })) } });
    render(<NumbersScreen t={t} lang="ar" source={createSampleSource()} api={api} />);
    await act(async () => undefined);
    expect(screen.getByText(t.featureOffTitle)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.sharedJoin })).toBeTruthy();
  });

  it('numbers off and the shared number off too: no join card; staff never see it', async () => {
    const base = createSampleSource().numbers!;
    const api = sampleNumbers({ list: vi.fn(async () => { throw off(); }), shared: { ...base.shared!, status: vi.fn(async () => { throw off(); }) } });
    render(<NumbersScreen t={t} lang="ar" source={createSampleSource()} api={api} />);
    await act(async () => undefined);
    expect(screen.getByText(t.featureOffTitle)).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.sharedJoin })).toBeNull();
  });

  it('a real failure (500, or a 404 without the code) still shows the load error with a retry that reloads', async () => {
    for (const err of [new ApiError('unavailable', 503), new ApiError('not_found', 404), new Error('network')]) {
      const list = vi.fn(async () => { throw err; });
      render(<NumbersScreen t={t} lang="ar" source={createSampleSource()} api={sampleNumbers({ list })} />);
      await act(async () => undefined);
      expect(screen.getByText(t.dataLoadError)).toBeTruthy();
      expect(screen.queryByText(t.featureOffTitle)).toBeNull();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: t.retry })));
      expect(list).toHaveBeenCalledTimes(2);
      cleanup();
    }
  });

  it('feature on: unchanged, the numbers list renders', async () => {
    render(<NumbersScreen t={t} lang="ar" source={createSampleSource()} api={sampleNumbers()} />);
    await act(async () => undefined);
    expect(screen.getByRole('article', { name: /\+20 100 555 0101/ })).toBeTruthy();
    expect(screen.queryByText(t.featureOffTitle)).toBeNull();
  });
});

describe('templates screen with the feature switched off', () => {
  const noNumber = (shared: NonNullable<TemplatesApi['shared']>): TemplatesApi => fakeApi({
    list: vi.fn(async () => { throw new ApiError('not_found', 404, 'no_active_number'); }),
    shared,
  });
  const sharedFails = (e: unknown): NonNullable<TemplatesApi['shared']> => ({ list: vi.fn(async () => { throw e; }), requests: vi.fn(async () => { throw e; }), request: vi.fn() });
  const show = async (api: TemplatesApi, numbers: boolean | undefined, go = vi.fn()) => {
    const source = { ...createSampleSource(), capabilities: { codOutcome: true, ...(numbers === undefined ? {} : { numbers }) } };
    render(<TemplatesScreen t={t} lang="ar" source={source} api={api} onNavigate={go} />);
    await act(async () => undefined);
    return go;
  };

  it('both switches off: not available yet, no button to a dead Numbers screen, no error', async () => {
    await show(noNumber(sharedFails(off())), false);
    expect(screen.getByText(t.tplOffTitle)).toBeTruthy();
    expect(screen.queryByText(t.tplNoNumberTitle)).toBeNull();
    expect(screen.queryByRole('button', { name: t.tplGoNumbers })).toBeNull();
    expect(screen.queryByText(t.dataLoadError)).toBeNull();
  });

  it('numbers switch ON (or unknown) keeps the connect-a-number prompt', async () => {
    for (const numbers of [true, undefined]) {
      await show(noNumber(sharedFails(off())), numbers);
      expect(screen.getByText(t.tplNoNumberTitle)).toBeTruthy();
      expect(screen.getByRole('button', { name: t.tplGoNumbers })).toBeTruthy();
      cleanup();
    }
  });

  it('numbers off but the shared number ON and not joined (plain 404): the prompt to Numbers stays, because Numbers offers the join card', async () => {
    await show(noNumber(sharedFails(new ApiError('not_found', 404))), false);
    expect(screen.getByText(t.tplNoNumberTitle)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.tplGoNumbers })).toBeTruthy();
    expect(screen.queryByText(t.tplOffTitle)).toBeNull();
  });

  it('a real failure on the shared call still shows the load error', async () => {
    await show(noNumber(sharedFails(new ApiError('unavailable', 503))), false);
    expect(screen.getByText(t.dataLoadError)).toBeTruthy();
    expect(screen.queryByText(t.tplOffTitle)).toBeNull();
  });
});
