// Checks the size of the production build (`dist/`) against `bundle-budget.json`.
//
// The app ships two frameworks while Vue is migrated to React (docs/adr/0001-vue-to-react-migration.md),
// but a page downloads only one of them. So three things are measured:
//   - total:  every JS and CSS file in dist/assets, which is what the image deploys;
//   - vue:    the largest first load of a Vue page;
//   - react:  the largest first load of a React page.
// A first load is the entry, the framework chunk and what they import, plus the lazy chunk of the
// route being opened and what it imports. Lazy routes are the dynamic imports reachable from the
// framework chunk. The entry's dynamic import of the other framework is not followed. Each measure
// takes its largest value over the routes, so it is an upper bound.
// Fonts and images are not counted. Sizes are bytes, and gzip uses level 9.
//
// Usage:
//   node scripts/check-bundle-size.mjs            fails when a measure is over its limit
//   node scripts/check-bundle-size.mjs --update   rewrites the limits from the current build
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist');
const budgetFile = join(root, 'bundle-budget.json');

// Margin added to the measured size when the limits are updated, in percent.
const MARGIN = 3;

const ROOTS = { vue: 'src/mainVue.ts', react: 'src/react/main.tsx' };
const MEASURES = ['jsRaw', 'jsGzip', 'cssRaw', 'cssGzip'];

const fail = (message) => {
  console.error(`bundle-size: ${message}`);
  process.exit(1);
};

const manifestFile = join(dist, '.vite', 'manifest.json');
if (!existsSync(manifestFile)) {
  fail('dist/.vite/manifest.json not found. Run `vite build` first (build.manifest must be on).');
}
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));

const measureFile = (file) => {
  const bytes = readFileSync(join(dist, file));
  return { raw: bytes.length, gzip: gzipSync(bytes, { level: 9 }).length };
};

const measure = (files) => {
  const result = Object.fromEntries(MEASURES.map((name) => [name, 0]));
  for (const file of new Set(files)) {
    const kind = file.endsWith('.css') ? 'css' : file.endsWith('.js') ? 'js' : null;
    if (kind) {
      const { raw, gzip } = measureFile(file);
      result[`${kind}Raw`] += raw;
      result[`${kind}Gzip`] += gzip;
    }
  }
  return result;
};

/** Manifest keys of the chunks in `keys` and of everything they import statically. */
const closure = (keys) => {
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) {
      return;
    }
    const chunk = manifest[key];
    if (!chunk) {
      fail(`manifest has no chunk "${key}". Update ROOTS in scripts/check-bundle-size.mjs.`);
    }
    seen.add(key);
    (chunk.imports ?? []).forEach(visit);
  };
  keys.forEach(visit);
  return seen;
};

const filesOf = (keys) => [...keys].flatMap((key) => [manifest[key].file, ...(manifest[key].css ?? [])]);

const entry = Object.keys(manifest).find((key) => manifest[key].isEntry);
if (!entry) {
  fail('manifest has no entry chunk.');
}

const frameworkRoots = new Set(Object.values(ROOTS));

/** Largest first load of a page of the framework that starts at `rootKey`, per measure. */
const largestFirstLoad = (rootKey) => {
  const base = closure([entry, rootKey]);
  const routes = new Set(
    [...base]
      .flatMap((key) => manifest[key].dynamicImports ?? [])
      .filter((key) => !frameworkRoots.has(key) && !base.has(key)),
  );
  const loads = [
    { route: null, sizes: measure(filesOf(base)) },
    ...[...routes].map((route) => ({
      route,
      sizes: measure(filesOf(new Set([...base, ...closure([route])]))),
    })),
  ];
  const sizes = Object.fromEntries(
    MEASURES.map((name) => [name, Math.max(...loads.map((load) => load.sizes[name]))]),
  );
  const heaviest = loads.reduce((a, b) => (b.sizes.jsGzip > a.sizes.jsGzip ? b : a));
  return { sizes, routes: routes.size, heaviestRoute: heaviest.route };
};

const allAssets = readdirSync(join(dist, 'assets')).map((name) => `assets/${name}`);

const firstLoads = Object.fromEntries(
  Object.entries(ROOTS).map(([name, key]) => [name, largestFirstLoad(key)]),
);

const measured = {
  total: measure(allAssets),
  ...Object.fromEntries(Object.entries(firstLoads).map(([name, load]) => [name, load.sizes])),
};

if (process.argv.includes('--update')) {
  const previous = existsSync(budgetFile) ? JSON.parse(readFileSync(budgetFile, 'utf8')) : {};
  const limits = Object.fromEntries(
    Object.entries(measured).map(([scope, sizes]) => [
      scope,
      Object.fromEntries(
        MEASURES.map((name) => [name, Math.ceil((sizes[name] * (1 + MARGIN / 100)) / 1000) * 1000]),
      ),
    ]),
  );
  writeFileSync(budgetFile, `${JSON.stringify({ ...previous, limits }, null, 2)}\n`);
  console.log(`bundle-size: limits updated in bundle-budget.json (measured + ${MARGIN}%).`);
  process.exit(0);
}

if (!existsSync(budgetFile)) {
  fail('bundle-budget.json not found. Run `node scripts/check-bundle-size.mjs --update`.');
}
const budget = JSON.parse(readFileSync(budgetFile, 'utf8'));

const kb = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;
for (const [name, load] of Object.entries(firstLoads)) {
  console.log(
    `bundle-size: ${name} first load checked over ${load.routes} lazy route chunk(s); heaviest: ${load.heaviestRoute ?? 'none (framework only)'}`,
  );
}
let failed = false;
console.log('bundle-size: scope  measure   size  /  limit');
for (const [scope, sizes] of Object.entries(measured)) {
  for (const name of MEASURES) {
    const limit = budget.limits?.[scope]?.[name];
    if (limit === undefined) {
      fail(`no limit for ${scope}.${name} in bundle-budget.json.`);
    }
    const over = sizes[name] > limit;
    failed ||= over;
    console.log(
      `bundle-size: ${scope.padEnd(6)} ${name.padEnd(8)} ${kb(sizes[name]).padStart(12)} / ${kb(limit).padStart(12)}${over ? '  OVER' : ''}`,
    );
  }
}

if (failed) {
  fail(
    'a size is over its limit. Reduce it, or raise the limit with `--update` and explain why in the PR.',
  );
}
console.log('bundle-size: ok');
