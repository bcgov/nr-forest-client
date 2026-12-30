import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATCH_ALL, OWNERSHIP, SMOKE_PATH, createOwnership } from '@react/routing/ownership';

import type { OwnershipEntry } from '@react/routing/ownership';

// Vitest runs from `frontend/`.
const routesSource = readFileSync(resolve(process.cwd(), 'src/routes.ts'), 'utf8');

/** Every `path` and `alias` declared by a route of `src/routes.ts`. */
const declaredPaths = (): string[] => {
  const paths = [...routesSource.matchAll(/^\s*path:\s*"([^"]+)"/gm)].map((match) => match[1]);
  const aliases = [...routesSource.matchAll(/^\s*alias:\s*(\[[^\]]*\]|"[^"]+")/gm)].flatMap(
    (match) => [...match[1].matchAll(/"([^"]+)"/g)].map((alias) => alias[1]),
  );
  return [...paths, ...aliases];
};

const tablePaths = OWNERSHIP.flatMap((entry) => [entry.path, ...(entry.aliases ?? [])]);

describe('ownership table', () => {
  it('lists every path and alias of src/routes.ts', () => {
    const declared = declaredPaths();

    expect(declared.length).toBeGreaterThanOrEqual(17);
    expect(declared.filter((path) => !tablePaths.includes(path))).toEqual([]);
  });

  it('has no path owned twice', () => {
    expect(tablePaths.filter((path, index) => tablePaths.indexOf(path) !== index)).toEqual([]);
  });

  it('names the task that moves each path', () => {
    expect(OWNERSHIP.filter((entry) => !/^#\d+$/.test(entry.movedBy))).toEqual([]);
  });

  it('starts with every path owned by Vue, so the build changes nothing for users', () => {
    expect(OWNERSHIP.filter((entry) => entry.owner !== 'vue')).toEqual([]);
  });
});

describe('resolveOwner', () => {
  const { resolveOwner } = createOwnership();

  it.each(['/authCallback', '/callback', '/dashboard', '/logout', '/error', '/notfound', '/'])(
    'resolves the fixed path %s',
    (path) => {
      expect(resolveOwner(path)).toBe('vue');
    },
  );

  it('matches parameters', () => {
    expect(resolveOwner('/clients/details/00000001')).toBe('vue');
    expect(resolveOwner('/client-submitted/42')).toBe('vue');
  });

  it('ignores case, a trailing slash, the query string and the hash, like vue-router', () => {
    const react = createOwnership({
      table: [{ path: '/search', owner: 'react', page: 'SearchPage', movedBy: '#2669' }],
    });

    expect(react.resolveOwner('/Search/')).toBe('react');
    expect(react.resolveOwner('/search?q=a')).toBe('react');
    expect(react.resolveOwner('/search#top')).toBe('react');
  });

  it('treats an empty path and repeated slashes as the root', () => {
    const react = createOwnership({
      table: [{ path: '/', owner: 'react', page: 'index', movedBy: '#2668' }],
    });

    expect(react.resolveOwner('')).toBe('react');
    expect(react.resolveOwner('/')).toBe('react');
    expect(react.resolveOwner('//')).toBe('react');
    expect(react.resolveOwner('/?q=a')).toBe('react');
  });

  it('does not match a longer or shorter path than the pattern', () => {
    const react = createOwnership({
      table: [
        {
          path: '/submissions/:id',
          owner: 'react',
          page: 'SubmissionReviewPage',
          movedBy: '#2670',
        },
      ],
    });

    expect(react.resolveOwner('/submissions/7')).toBe('react');
    expect(react.resolveOwner('/submissions')).toBe('vue');
    expect(react.resolveOwner('/submissions/7/extra')).toBe('vue');
  });

  it('sends unknown paths to the default owner, and never lets the catch-all entry match them', () => {
    const react: OwnershipEntry[] = [
      { path: CATCH_ALL, owner: 'react', page: 'x', movedBy: '#2673' },
    ];

    expect(resolveOwner('/no-such-page')).toBe('vue');
    expect(createOwnership({ table: react }).resolveOwner('/no-such-page')).toBe('vue');
  });

  it('only knows the smoke path in builds that ask for it', () => {
    expect(resolveOwner(SMOKE_PATH)).toBe('vue');
    expect(createOwnership({ smoke: true }).resolveOwner(SMOKE_PATH)).toBe('react');
  });
});
