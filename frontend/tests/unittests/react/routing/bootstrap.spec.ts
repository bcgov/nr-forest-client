import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RELOAD_FLAG, bootstrap, showStartupError } from '@react/routing/bootstrap';

import type { BootstrapOptions, FrameworkModule } from '@react/routing/bootstrap';

type Listeners = Record<string, (event: Event) => void>;

const createWindow = (stored: Record<string, string> = {}) => {
  const storage = new Map(Object.entries(stored));
  const listeners: Listeners = {};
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

const mounted = (): FrameworkModule => ({ ready: Promise.resolve() });

/**
 * Behaves like Vite's wrapper of a dynamic `import()` that cannot be downloaded: it dispatches
 * `vite:preloadError`, and throws unless a listener cancelled the event. Cancelling makes the
 * `import()` resolve, which is what turned a reload into a loop.
 */
const failDownload = (listeners: Listeners): void => {
  const event = new Event('vite:preloadError', { cancelable: true });
  listeners['vite:preloadError']?.(event);
  if (!event.defaultPrevented) {
    throw new Error('Failed to fetch dynamically imported module');
  }
};

/** The framework chunk itself cannot be downloaded. */
const missingFrameworkChunk = (listeners: Listeners) => async (): Promise<FrameworkModule> => {
  failDownload(listeners);
  return mounted();
};

/**
 * The framework chunk loads, then the chunk of the first route fails, a tick later, while the
 * router resolves its lazy component. `vue-router` then rejects `isReady()`.
 */
const missingRouteChunk = (listeners: Listeners) => async (): Promise<FrameworkModule> => ({
  ready: new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        failDownload(listeners);
        resolve(undefined);
      } catch (error) {
        reject(error);
      }
    }, 0);
  }),
});

const startWith = (
  fake: ReturnType<typeof createWindow>,
  loadVue: BootstrapOptions['loadVue'],
): Promise<void> =>
  bootstrap({
    pathname: '/search',
    owner: () => 'vue',
    loadVue,
    loadReact: vi.fn(),
    win: fake.win,
  });

const start = (overrides: Partial<BootstrapOptions> = {}, stored: Record<string, string> = {}) => {
  const loadVue = vi.fn().mockResolvedValue(mounted());
  const loadReact = vi.fn().mockResolvedValue(mounted());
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

  it('forgets the reload once the app is mounted, so a later deployment can reload again', async () => {
    const { done, storage } = start({}, { [RELOAD_FLAG]: 'true' });

    await done;

    expect(storage.has(RELOAD_FLAG)).toBe(false);
  });

  it('keeps the reload flag until the app is mounted, not only until the chunk is imported', async () => {
    let mount = (): void => {};
    const ready = new Promise<void>((resolve) => {
      mount = resolve;
    });
    const fake = createWindow({ [RELOAD_FLAG]: 'true' });

    const done = startWith(fake, async () => ({ ready }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fake.storage.get(RELOAD_FLAG)).toBe('true');

    mount();
    await done;

    expect(fake.storage.has(RELOAD_FLAG)).toBe(false);
  });

  describe('when a chunk cannot be downloaded, for example after a deployment', () => {
    it('reloads once, keeps the flag, and reports nothing while the page is replaced', async () => {
      const fake = createWindow();

      await expect(startWith(fake, missingFrameworkChunk(fake.listeners))).resolves.toBeUndefined();

      expect(fake.reload).toHaveBeenCalledOnce();
      expect(fake.storage.get(RELOAD_FLAG)).toBe('true');
    });

    it('does not cancel the event, because a cancelled event makes the import look successful', () => {
      const fake = createWindow();
      const event = new Event('vite:preloadError', { cancelable: true });
      void startWith(fake, () => new Promise(() => {}));

      fake.listeners['vite:preloadError'](event);

      expect(event.defaultPrevented).toBe(false);
    });

    it('does not reload a second time and rejects, so the caller shows the error', async () => {
      const fake = createWindow({ [RELOAD_FLAG]: 'true' });

      await expect(startWith(fake, missingFrameworkChunk(fake.listeners))).rejects.toThrow(
        'Failed to fetch dynamically imported module',
      );

      expect(fake.reload).not.toHaveBeenCalled();
      expect(fake.storage.get(RELOAD_FLAG)).toBe('true');
    });

    it('reloads at most once across consecutive failed starts of the same tab', async () => {
      const fake = createWindow();

      await startWith(fake, missingFrameworkChunk(fake.listeners)).catch(() => undefined);
      await startWith(fake, missingFrameworkChunk(fake.listeners)).catch(() => undefined);
      await startWith(fake, missingFrameworkChunk(fake.listeners)).catch(() => undefined);

      expect(fake.reload).toHaveBeenCalledOnce();
    });

    it('reloads at most once when the chunk of the first route fails after the framework loaded', async () => {
      const fake = createWindow();

      await expect(startWith(fake, missingRouteChunk(fake.listeners))).resolves.toBeUndefined();
      await expect(startWith(fake, missingRouteChunk(fake.listeners))).rejects.toThrow();
      await expect(startWith(fake, missingRouteChunk(fake.listeners))).rejects.toThrow();

      expect(fake.reload).toHaveBeenCalledOnce();
      expect(fake.storage.get(RELOAD_FLAG)).toBe('true');
    });
  });
});

describe('showStartupError', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  const renderApp = (): HTMLElement => {
    const app = document.createElement('div');
    app.textContent = 'Loading';
    document.body.append(app);
    return app;
  };

  it('replaces the app content with a message that is announced', () => {
    showStartupError(renderApp());

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'The application could not be loaded' }),
    ).toBeTruthy();
    expect(screen.queryByText('Loading')).toBeNull();
  });

  it('offers to reload the current page', () => {
    showStartupError(renderApp());

    expect(screen.getByRole('link', { name: 'Reload the page' }).getAttribute('href')).toBe(
      window.location.href,
    );
  });

  it('sets no inline style, which the CSP would block', () => {
    showStartupError(renderApp());

    expect(screen.getByRole('alert').outerHTML).not.toContain('style=');
  });

  it('does nothing when the page has no #app element', () => {
    expect(() => showStartupError(null)).not.toThrow();
  });
});
