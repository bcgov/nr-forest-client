const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { mock, test } = require("node:test");
const ts = require("typescript");

function loadBudget() {
  const file = path.join(__dirname, "connection-budget.ts");
  const source = fs.readFileSync(file, "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: file,
  }).outputText;
  const loaded = { exports: {} };
  const Module = require("node:module");
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request.endsWith("../env.ts") || request.endsWith("../env.js")) {
      return { baseURL: "https://example.test" };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    new Function("require", "module", "exports", "__filename", "__dirname", js)(
      require,
      loaded,
      loaded.exports,
      file,
      path.dirname(file),
    );
  } finally {
    Module._load = originalLoad;
  }
  return loaded.exports;
}

const { ConnectionBudget, resolveMinIntervalMs } = loadBudget();

function fakeClock(t, now) {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now });
  t.after(() => mock.timers.reset());
}

test("resolveMinIntervalMs defaults to 0 for localhost and 5500 for deployed", () => {
  assert.equal(resolveMinIntervalMs(undefined, true), 0);
  assert.equal(resolveMinIntervalMs(undefined, false), 5_500);
  assert.equal(resolveMinIntervalMs("0", false), 0);
  assert.equal(resolveMinIntervalMs("500", true), 500);
  assert.equal(resolveMinIntervalMs("-1", false), 5_500);
});

test("the first page load is immediate", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(3_500);
  await budget.beforePageLoad();
  assert.equal(Date.now(), 1_000);
});

test("a second load inside the interval waits out the remainder", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(3_500);
  await budget.beforeNewContext();

  mock.timers.setTime(2_000);
  let resolved = false;
  const pending = budget.beforePageLoad().then(() => {
    resolved = true;
  });

  assert.equal(resolved, false);
  mock.timers.tick(2_499);
  assert.equal(resolved, false);
  mock.timers.tick(1);
  await pending;

  assert.equal(resolved, true);
  assert.equal(Date.now(), 4_500);
});

test("a load after the interval is immediate", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(3_500);
  await budget.beforePageLoad();

  mock.timers.setTime(4_500);
  await budget.beforePageLoad();

  assert.equal(Date.now(), 4_500);
});

test("interval 0 disables waiting", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(0);
  await budget.beforePageLoad();
  mock.timers.setTime(1_100);
  await budget.beforePageLoad();
  assert.equal(Date.now(), 1_100);
});

test("a direct fetch waits a short gap after the last slot, not the full interval", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(5_500);
  await budget.beforePageLoad();

  mock.timers.setTime(1_200);
  let resolved = false;
  const pending = budget.beforeDirectFetch().then(() => {
    resolved = true;
  });

  mock.timers.tick(1_299);
  assert.equal(resolved, false);
  mock.timers.tick(1);
  await pending;

  assert.equal(resolved, true);
  assert.equal(Date.now(), 2_500);
});

test("a direct fetch after the short gap is immediate", async (t) => {
  fakeClock(t, 1_000);
  const budget = new ConnectionBudget(5_500);
  await budget.beforePageLoad();
  mock.timers.setTime(2_600);
  await budget.beforeDirectFetch();
  assert.equal(Date.now(), 2_600);
});
