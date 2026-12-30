import { resolveOwner } from './ownership';

import type { Owner } from './ownership';

/** Set in `sessionStorage` while the page reloads after a failed chunk download. */
export const RELOAD_FLAG = 'nr-forest-client:chunk-reload';

/** What `src/mainVue.ts` and `src/react/main.tsx` export. */
export interface FrameworkModule {
  /** Settles when the first navigation finished: resolved when the app is mounted, rejected when not. */
  ready: Promise<unknown>;
}

export interface BootstrapOptions {
  pathname: string;
  loadVue: () => Promise<FrameworkModule>;
  loadReact: () => Promise<FrameworkModule>;
  owner?: (pathname: string) => Owner;
  win?: Pick<Window, 'addEventListener' | 'location' | 'sessionStorage'>;
}

/**
 * Starts the framework that owns the current path. Each framework is a separate chunk, so a page
 * downloads only one of them.
 *
 * After a deployment, a cached `index.html` can point at chunks that no longer exist. Vite
 * reports that with `vite:preloadError`, for the framework chunk and for lazy route chunks alike,
 * and one reload gets the new `index.html`. A second failure is not reloaded: the returned promise
 * rejects, and the caller shows an error instead of looping.
 *
 * The flag is only cleared once the app is mounted (`ready`), not when the framework chunk is
 * imported, because the first route can still fail to load after that.
 *
 * The event is deliberately not cancelled: when a listener calls `preventDefault()`, Vite swallows
 * the error and the `import()` resolves as if it had worked. Then nothing tells a failed start
 * from a good one, and clearing the flag would let every reload reload again.
 */
export const bootstrap = async ({
  pathname,
  loadVue,
  loadReact,
  owner = resolveOwner,
  win = window,
}: BootstrapOptions): Promise<void> => {
  let reloading = false;
  win.addEventListener('vite:preloadError', () => {
    if (win.sessionStorage.getItem(RELOAD_FLAG)) {
      return;
    }
    win.sessionStorage.setItem(RELOAD_FLAG, 'true');
    reloading = true;
    win.location.reload();
  });

  try {
    const app = await (owner(pathname) === 'react' ? loadReact() : loadVue());
    await app.ready;
  } catch (error) {
    if (reloading) {
      // The page is being replaced: showing an error now would only flash on the screen.
      return;
    }
    throw error;
  }
  win.sessionStorage.removeItem(RELOAD_FLAG);
};

/**
 * Shows that the app could not start, without Vue or React, since one of them is what failed.
 * It sets no inline style: the CSP has no `style-src`, so the browser would block it, and the
 * stylesheet may be what failed to load.
 */
export const showStartupError = (container: HTMLElement | null, doc: Document = document): void => {
  if (!container) {
    return;
  }
  const message = doc.createElement('main');
  message.setAttribute('role', 'alert');

  const heading = doc.createElement('h1');
  heading.textContent = 'The application could not be loaded';

  const help = doc.createElement('p');
  help.textContent =
    'Check your internet connection and reload the page. If it still does not load, try again later.';

  const reload = doc.createElement('a');
  reload.href = doc.location.href;
  reload.textContent = 'Reload the page';

  message.append(heading, help, reload);
  container.replaceChildren(message);
};
