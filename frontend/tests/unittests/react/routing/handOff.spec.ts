import { describe, expect, it, vi } from 'vitest';

import { handOffIfNeeded } from '@react/routing/handOff';

import type { Owner } from '@react/routing/ownership';

const owners: Record<string, Owner> = { '/search': 'vue', '/landing': 'react' };
const ownerOf = (pathname: string): Owner => owners[pathname];

describe('handOffIfNeeded', () => {
  it('lets the router navigate when it owns the target', () => {
    const assign = vi.fn();

    const handedOff = handOffIfNeeded(
      'vue',
      { path: '/search', fullPath: '/search?q=a' },
      assign,
      ownerOf,
    );

    expect(handedOff).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('loads the whole document, with the query string and hash, when the other framework owns the target', () => {
    const assign = vi.fn();

    const handedOff = handOffIfNeeded(
      'vue',
      { path: '/landing', fullPath: '/landing?fd_to=%2Fsearch#top' },
      assign,
      ownerOf,
    );

    expect(handedOff).toBe(true);
    expect(assign).toHaveBeenCalledExactlyOnceWith('/landing?fd_to=%2Fsearch#top');
  });

  it('works the same from React towards Vue', () => {
    const assign = vi.fn();

    expect(
      handOffIfNeeded('react', { path: '/search', fullPath: '/search' }, assign, ownerOf),
    ).toBe(true);
    expect(assign).toHaveBeenCalledWith('/search');
  });

  it('replaces the document through window.location by default', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });

    try {
      handOffIfNeeded('vue', { path: '/landing', fullPath: '/landing' }, undefined, ownerOf);
    } finally {
      vi.unstubAllGlobals();
    }

    expect(assign).toHaveBeenCalledExactlyOnceWith('/landing');
  });
});
