import { resolveOwner } from './ownership';

import type { Owner } from './ownership';

/** Set in `sessionStorage` while the page reloads after a failed chunk download. */
export const RELOAD_FLAG = 'nr-forest-client:chunk-reload';

export interface BootstrapOptions {
  pathname: string;
  loadVue: () => Promise<unknown>;
  loadReact: () => Promise<unknown>;
  owner?: (pathname: string) => Owner;
  win?: Pick<Window, 'addEventListener' | 'location' | 'sessionStorage'>;
}

/**
 * Starts the framework that owns the current path. Each framework is a separate chunk, so a page
 * downloads only one of them.
 *
 * After a deployment, a cached `index.html` can point at chunks that no longer exist. Vite
 * reports that with `vite:preloadError`, and one reload gets the new `index.html`. A second
 * failure is left to surface instead of looping.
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
  win.addEventListener('vite:preloadError', () => {
    if (win.sessionStorage.getItem(RELOAD_FLAG)) {
      return;
    }
    win.sessionStorage.setItem(RELOAD_FLAG, 'true');
    win.location.reload();
  });

  await (owner(pathname) === 'react' ? loadReact() : loadVue());
  // Reached only when the chunk loaded, because a failed `import()` rejects.
  win.sessionStorage.removeItem(RELOAD_FLAG);
};
