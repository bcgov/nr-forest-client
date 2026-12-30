import { describe, expect, it, vi } from 'vitest';

import { RELOAD_FLAG, bootstrap } from '@react/routing/bootstrap';

import type { BootstrapOptions } from '@react/routing/bootstrap';

const createWindow = (stored: Record<string, string> = {}) => {
  const storage = new Map(Object.entries(stored));
  const listeners: Record<string, (event: Event) => void> = {};
  const win = {
    addEventListener: vi.fn((type: string, listener: (event: Event) => void) => {
      listeners[type] = listener;
    }),
    location: { reload: vi.fn() },
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
    },
  };
  return {
    win: win as unknown as NonNullable<BootstrapOptions['win']>,
    listeners,
    storage,
    reload: win.location.reload,
  };
};

/**
 * Behaves like Vite's `import()` wrapper when the chunk cannot be downloaded: it dispatches
 * `vite:preloadError`, and throws unless a listener cancelled the event. Cancelling makes the
 * `import()` resolve, which is what turned a reload into a loop.
 */
const failingChunk = (listeners: Record<string, (event: Event) => void>) => async () => {
  const event = new Event('vite:preloadError', { cancelable: true });
  listeners['vite:preloadError']?.(event);
  if (!event.defaultPrevented) {
    throw new Error('Failed to fetch dynamically imported module');
  }
};

const failedStart = (fake: ReturnType<typeof createWindow>) =>
  bootstrap({
    pathname: '/search',
    owner: () => 'vue',
    loadVue: failingChunk(fake.listeners),
    loadReact: vi.fn(),
    win: fake.win,
  });

const start = (overrides: Partial<BootstrapOptions> = {}, stored: Record<string, string> = {}) => {
  const loadVue = vi.fn().mockResolvedValue(undefined);
  const loadReact = vi.fn().mockResolvedValue(undefined);
  const fake = createWindow(stored);
  const done = bootstrap({
    pathname: '/search',
    owner: () => 'vue',
    loadVue,
    loadReact,
    win: fake.win,
    ...overrides,
  });
  return { done, loadVue, loadReact, ...fake };
};

describe('bootstrap', () => {
  it('starts only Vue for a path Vue owns', async () => {
    const { done, loadVue, loadReact } = start();

    await done;

    expect(loadVue).toHaveBeenCalledOnce();
    expect(loadReact).not.toHaveBeenCalled();
  });

  it('starts only React for a path React owns', async () => {
    const { done, loadVue, loadReact } = start({ pathname: '/_react-smoke', owner: () => 'react' });

    await done;

    expect(loadReact).toHaveBeenCalledOnce();
    expect(loadVue).not.toHaveBeenCalled();
  });

  it('forgets the reload once the app started, so a later deployment can reload again', async () => {
    const { done, storage } = start({}, { [RELOAD_FLAG]: 'true' });

    await done;

    expect(storage.has(RELOAD_FLAG)).toBe(false);
  });

  describe('when a chunk cannot be downloaded, for example after a deployment', () => {
    it('reloads once and keeps the flag, so the reload is not repeated', async () => {
      const fake = createWindow();

      await expect(failedStart(fake)).rejects.toThrow(
        'Failed to fetch dynamically imported module',
      );

      expect(fake.reload).toHaveBeenCalledOnce();
      expect(fake.storage.get(RELOAD_FLAG)).toBe('true');
    });

    it('does not cancel the event, because a cancelled event makes the import look successful', () => {
      const fake = createWindow();
      const event = new Event('vite:preloadError', { cancelable: true });
      void bootstrap({
        pathname: '/search',
        owner: () => 'vue',
        loadVue: () => new Promise(() => {}),
        loadReact: vi.fn(),
        win: fake.win,
      });

      fake.listeners['vite:preloadError'](event);

      expect(event.defaultPrevented).toBe(false);
    });

    it('does not reload a second time, so a real outage surfaces instead of looping', async () => {
      const fake = createWindow({ [RELOAD_FLAG]: 'true' });

      await expect(failedStart(fake)).rejects.toThrow();

      expect(fake.reload).not.toHaveBeenCalled();
      expect(fake.storage.get(RELOAD_FLAG)).toBe('true');
    });

    it('reloads at most once across consecutive failed starts of the same tab', async () => {
      const fake = createWindow();

      await failedStart(fake).catch(() => undefined);
      await failedStart(fake).catch(() => undefined);
      await failedStart(fake).catch(() => undefined);

      expect(fake.reload).toHaveBeenCalledOnce();
    });
  });
});
