import { resolveOwner } from './ownership';

import type { Owner } from './ownership';

export interface HandOffTarget {
  path: string;
  /** Path with query string and hash. */
  fullPath: string;
}

/**
 * `vue-router` and TanStack Router each manage the browser history on their own, so a navigation
 * between a Vue page and a React page must be a full document load. The entrypoint then starts
 * the framework that owns the target.
 *
 * Call it from the router of `current` before it navigates. Returns `true` when the target
 * belongs to the other framework and the document is being replaced, so the caller must cancel
 * its own navigation.
 */
export const handOffIfNeeded = (
  current: Owner,
  target: HandOffTarget,
  assign: (url: string) => void = (url) => window.location.assign(url),
  owner: (pathname: string) => Owner = resolveOwner,
): boolean => {
  if (owner(target.path) === current) {
    return false;
  }
  assign(target.fullPath);
  return true;
};
