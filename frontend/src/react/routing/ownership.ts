/**
 * Path ownership for the Vue to React migration (ADR 0001, section 4).
 *
 * Every path of the app has exactly one owning framework. The entrypoint (`src/main.ts`) reads
 * this table to decide which framework to load. A path moves to React in the task listed in
 * `movedBy`, by changing its `owner` here in that task's PR.
 *
 * This module must stay free of Vue and React imports, so the entrypoint can load it without
 * downloading either framework.
 */
export type Owner = 'vue' | 'react';

export interface OwnershipEntry {
  /** Same syntax as the `path` of a `vue-router` route in `src/routes.ts`. */
  path: string;
  /** Extra paths that render the same page (`alias` in `src/routes.ts`). */
  aliases?: string[];
  owner: Owner;
  /** Page rendered by the path. */
  page: string;
  /** Task that moves the path to React. */
  movedBy: string;
}

/** Owner of every path that is not listed in the table. */
export const DEFAULT_OWNER: Owner = 'vue';

/** Path that only exists when the build sets `VITE_REACT_SMOKE=true`, to try the React entry. */
export const SMOKE_PATH = '/_react-smoke';

/** The `path` of the catch-all route in `src/routes.ts`. */
export const CATCH_ALL = '/:pathMatch(.*)*';

/**
 * The route table of `src/routes.ts`. Keep it in sync with that file: a unit test fails when a
 * path or alias of `routes.ts` is missing here.
 */
export const OWNERSHIP: readonly OwnershipEntry[] = [
  { path: '/landing', owner: 'vue', page: 'LandingPage', movedBy: '#2687' },
  {
    // OIDC redirect URI (`/authCallback`) and its legacy aliases. It must always reach the
    // framework that owns UserLoadingPage.
    path: '/dashboard',
    aliases: ['/callback', '/authCallback'],
    owner: 'vue',
    page: 'UserLoadingPage',
    movedBy: '#2687',
  },
  { path: '/logout', owner: 'vue', page: 'LogoutPage', movedBy: '#2687' },
  { path: '/error', owner: 'vue', page: 'ErrorPage', movedBy: '#2687' },
  { path: '/notfound', owner: 'vue', page: 'NotFoundPage', movedBy: '#2687' },
  { path: '/unauthorized', owner: 'vue', page: 'UnauthorizedErrorPage', movedBy: '#2687' },
  {
    // `/` is an alias of both client forms and the guards pick the page by identity provider.
    path: '/',
    owner: 'vue',
    page: 'FormBCeIDPage or FormBCSCPage, by provider',
    movedBy: '#2668',
  },
  { path: '/new-client', owner: 'vue', page: 'FormBCeIDPage', movedBy: '#2668' },
  { path: '/new-client-bcsc', owner: 'vue', page: 'FormBCSCPage', movedBy: '#2668' },
  { path: '/form-submitted', owner: 'vue', page: 'FormSubmittedPage', movedBy: '#2668' },
  { path: '/search', owner: 'vue', page: 'SearchPage', movedBy: '#2669' },
  { path: '/clients/details/:id', owner: 'vue', page: 'ClientDetailsPage', movedBy: '#2688' },
  { path: '/submissions', owner: 'vue', page: 'SubmissionListPage', movedBy: '#2670' },
  { path: '/submissions/:id', owner: 'vue', page: 'SubmissionReviewPage', movedBy: '#2670' },
  { path: '/new-client-staff', owner: 'vue', page: 'FormStaffPage', movedBy: '#2671' },
  { path: '/client-created', owner: 'vue', page: 'FormStaffConfirmationPage', movedBy: '#2671' },
  {
    path: '/client-submitted/:submissionId',
    owner: 'vue',
    page: 'FormStaffProcessingPage',
    movedBy: '#2671',
  },
  {
    // The Vue catch-all redirects to `/notfound`. It keeps going to Vue until the default owner
    // changes to React (#2673), so the `owner` of this entry is the default owner.
    path: CATCH_ALL,
    owner: DEFAULT_OWNER,
    page: 'redirects to /notfound',
    movedBy: '#2673',
  },
];

export interface OwnershipOptions {
  /** Adds `SMOKE_PATH`, owned by React. Only set by builds made to try the React entry. */
  smoke?: boolean;
  table?: readonly OwnershipEntry[];
}

const normalize = (pathname: string): string => {
  const path = pathname.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, '');
  return path || '/';
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toMatcher = (pattern: string): RegExp => {
  const source = normalize(pattern)
    .split('/')
    .map((segment) => (segment.startsWith(':') ? '[^/]+' : escapeRegExp(segment)))
    .join('/');
  return new RegExp(`^${source}$`);
};

export const createOwnership = ({ smoke = false, table = OWNERSHIP }: OwnershipOptions = {}) => {
  const matchers = table
    .filter((entry) => entry.path !== CATCH_ALL)
    .flatMap((entry) =>
      [entry.path, ...(entry.aliases ?? [])].map((path) => ({
        matcher: toMatcher(path),
        owner: entry.owner,
      })),
    );

  /** Framework that owns `pathname`, matched like `vue-router` does (case-insensitive). */
  const resolveOwner = (pathname: string): Owner => {
    const path = normalize(pathname);
    if (smoke && path === SMOKE_PATH) {
      return 'react';
    }
    return matchers.find(({ matcher }) => matcher.test(path))?.owner ?? DEFAULT_OWNER;
  };

  return { resolveOwner };
};

export const { resolveOwner } = createOwnership({
  smoke: import.meta.env.VITE_REACT_SMOKE === 'true',
});
