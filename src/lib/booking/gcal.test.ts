// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchBusy } from './gcal.ts';

const BUSY = [{ start: '2026-06-01T10:00:00Z', end: '2026-06-01T11:00:00Z' }];
const respond = (body: unknown, ok = true, status = 200) =>
  vi.fn().mockImplementation(async () => ({ ok, status, statusText: '', json: async () => body }));
const calendar = (data: unknown) => ({ calendars: { 'test-calendar': data } });

beforeEach(() => {
  vi.stubEnv('DEV', false); // en DEV fetchBusy devuelve un mock vacío
  vi.spyOn(console, 'error').mockImplementation(() => {});
  sessionStorage.clear();
});
afterEach(() => {
  vi.stubEnv('DEV', true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchBusy — un fallo nunca se confunde con «todo libre»', () => {
  it.each([
    ['clave rechazada', respond({}, false, 403)],
    ['calendario no compartido', respond(calendar({ busy: [], errors: [{ reason: 'notFound' }] }))],
    ['respuesta sin el calendario', respond({ calendars: {} })],
    ['sin respuesta', vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))],
  ])('%s → GCAL_DOWN', async (_name, fetchMock) => {
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchBusy(2026, 5)).rejects.toThrow('GCAL_DOWN');
  });

  it('usa la caché al navegar, pero `fresh` vuelve a preguntar', async () => {
    const fetchMock = respond(calendar({ busy: BUSY }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchBusy(2026, 5)).toEqual(BUSY);
    await fetchBusy(2026, 5);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await fetchBusy(2026, 5, { fresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
