/*
 * Pins the e2e-side `data-test` key scheme to the markup the frontend actually
 * emits, without a browser.
 *
 * Why this exists: if a key in `test-keys.ts` drifts from the frontend's, nothing
 * fails. `fieldHost` counts the arm, gets 0, and silently falls back to the label
 * arms that already work against the deployed build - so the live suite stays green
 * while the fast arm is dead. That is the one failure mode this change can hide, so
 * it is verified here instead: every label -> key mapping is checked against the
 * attribute pair parsed out of the frontend's .vue sources.
 *
 * ## Why `.cjs`
 *
 * `e2e/package.json` is "type": "commonjs", and `test:reporters` runs
 * `node --experimental-strip-types --test playwright/helpers/*.test.{ts,cjs}`.
 * Under Node 22 that resolves a `.ts` file as CommonJS, so an ESM-syntax `.ts`
 * (`import`/`export`) throws `Unexpected token 'export'` when loaded - verified in
 * both directions (a `.test.ts` importing a `.ts` sibling, and a `.cjs` requiring
 * one). This file therefore loads `test-keys.ts` the way Playwright's own transform
 * does: `ts.transpileModule` + `new Function`. The `.cjs` extension also keeps it out
 * of `tsconfig.json`'s include, which matters because a static import of an ESM `.ts`
 * from a CJS file is TS1479 under `"module": "Node16"`; the alternative, an untyped
 * require of a `.ts` path, would need a suppression. No lint suppression and no
 * casts are used here.
 *
 * ## Why it reads `frontend/` at all
 *
 * The e2e package owns the label tables, and the frontend owns the attributes. The
 * only place those two are reconcilable is a test that parses both. It is a source
 * check, not a render check: it proves the strings agree in the repository, which is
 * what the deployed build is built from.
 */
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");

// This file lives beside the module it verifies, so the helpers directory IS this
// file's directory - not a walk up from it.
const HELPERS_DIR = __dirname;
const E2E_DIR = path.resolve(HELPERS_DIR, "..", "..");
const REPO_DIR = path.resolve(E2E_DIR, "..");
const FRONTEND_SRC = path.join(REPO_DIR, "frontend", "src");
const GROUPING_DIR = path.join(FRONTEND_SRC, "components", "grouping");
const FORMS_DIR = path.join(FRONTEND_SRC, "components", "forms");

// The whole point of this file is to read the frontend's markup, so a missing
// frontend is a hard failure, not a skip: a silent pass would hide that the keys
// are no longer cross-checked against anything.
if (!fs.existsSync(FRONTEND_SRC)) {
  throw new Error(`frontend source not found at ${FRONTEND_SRC}`);
}

/** Transpile a TS module and evaluate it as CommonJS (same contract Playwright uses). */
const loadTs = (file) => {
  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  });
  const module = { exports: {} };
  new Function("exports", "require", "module", "__filename", "__dirname", outputText)(
    module.exports,
    require,
    module,
    file,
    path.dirname(file),
  );
  return module.exports;
};

const keys = loadTs(path.join(HELPERS_DIR, "test-keys.ts"));
// The frontend's own derivation, loaded from source rather than restated, so a rename
// there breaks this file instead of passing a mirrored copy.
const frontendKeys = loadTs(path.join(FRONTEND_SRC, "helpers", "testKeys.ts"));

/* -------------------------------------------------------------------------- */
/* a small Vue-template element parser                                        */
/* -------------------------------------------------------------------------- */

const walk = (dir, re) => {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, re));
    else if (re.test(entry.name)) out.push(full);
  }
  return out;
};

const VUE_FILES = walk(FRONTEND_SRC, /\.vue$/);

/**
 * Blanks comment content while keeping line numbering, so a documented example is
 * never mistaken for emitted markup.
 *
 * That distinction is the whole point of several checks below: the group components
 * carry `[data-test="section-location-0"] [data-test="field-addr_0"]` in a doc
 * comment, and `frontend/src/helpers/testKeys.ts` carries it in a fenced block. A
 * parser that read those as templates would report the hooks as present everywhere.
 * Block comments are blanked non-greedily; line comments only when the `//` is not
 * inside a quoted attribute value (a template literal such as `a // b` inside an
 * expression would otherwise truncate a tag).
 */
const blankComments = (raw) => {
  let out = "";
  let i = 0;
  let quote = null;
  while (i < raw.length) {
    const ch = raw[i];
    const pair = raw.slice(i, i + 2);
    if (quote) {
      if (ch === quote) quote = null;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (pair === "/*") {
      const end = raw.indexOf("*/", i + 2);
      const stop = end < 0 ? raw.length : end + 2;
      out += raw.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
      continue;
    }
    if (pair === "//") {
      const end = raw.indexOf("\n", i);
      const stop = end < 0 ? raw.length : end;
      out += " ".repeat(stop - i);
      i = stop;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
};

/**
 * Every element in a .vue file as { file, line, tag, attrs }.
 *
 * Attribute text is captured up to the tag's own closing `>`, respecting quotes, so a
 * `>` inside `:data-test="a > b"` cannot end the tag early. Only the `<template>`
 * block is parsed: the script block's expressions are not markup, and the style block
 * is checked separately for selectors.
 */
const parseElements = (file) => {
  const raw = fs.readFileSync(file, "utf8");
  const source = blankComments(raw);
  const open = source.indexOf("<template");
  if (open < 0) return [];
  const elements = [];
  for (let i = open; i < source.length; i += 1) {
    if (source[i] !== "<") continue;
    const tagMatch = /^<([A-Za-z][\w.-]*)/.exec(source.slice(i));
    if (!tagMatch) continue;
    let j = i + tagMatch[0].length;
    let quote = null;
    for (; j < source.length; j += 1) {
      const ch = source[j];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
    }
    elements.push({
      file: path.relative(REPO_DIR, file),
      line: source.slice(0, i).split("\n").length,
      tag: tagMatch[1],
      attrs: source.slice(i + tagMatch[0].length, j),
    });
  }
  return elements;
};

const ALL_ELEMENTS = VUE_FILES.flatMap(parseElements);
const byFile = (name) => ALL_ELEMENTS.filter((el) => path.basename(el.file) === name);

/** Literal value of `attr="..."`, or undefined when absent or bound. */
const literalAttr = (el, attr) => {
  const m = new RegExp(`(^|[\\s])${attr}="([^"]*)"`).exec(el.attrs);
  return m ? m[2] : undefined;
};

/** Value of a bound `:attr="expr"`, or undefined. */
const boundAttr = (el, attr) => {
  const m = new RegExp(`(^|[\\s]):${attr}="([^"]*)"`).exec(el.attrs);
  return m ? m[2] : undefined;
};

/** The `id` an element passes, from either `id="x"` or `:id="'x_' + id"`. */
const elementId = (el) => literalAttr(el, "id") ?? boundAttr(el, "id");

/** `label` text an element passes, literal or bound. */
const elementLabel = (el) => literalAttr(el, "label") ?? boundAttr(el, "label");

/** Elements that emit the field key from their own `id` prop. */
const FIELD_KEY_EMISSIONS = ALL_ELEMENTS.filter(
  (el) => boundAttr(el, "data-test") === "fieldKey(id)",
);

const describe = (list) =>
  list.map((el) => `${el.file}:${el.line}`).join(", ") || "(none)";

/**
 * The .vue file a component tag instantiates, matched on a normalized name so both
 * `<combo-box-input-component>` and `<AutoCompleteInputComponent>` resolve.
 *
 * Needed because a call site's tag is NOT the element carrying the hook:
 * `id="clientType"` is a prop passed to `ComboBoxInputComponent.vue`, which puts
 * `fieldKey(id)` on its own `cds-combo-box` host (:268). Asserting against the call
 * site's tag would demand an attribute that is architecturally impossible there.
 */
const normalize = (name) => name.replace(/[-_]/g, "").toLowerCase();
const COMPONENT_FILE = new Map(
  walk(FRONTEND_SRC, /\.vue$/).map((f) => [
    normalize(path.basename(f, ".vue")),
    path.relative(REPO_DIR, f),
  ]),
);
const componentFileFor = (tag) => COMPONENT_FILE.get(normalize(tag));

/**
 * The host tag a component keys, and whether `form.ts` would accept it as a field host.
 *
 * `FIELD_HOSTS` is read out of `form.ts` rather than restated: the two lists must be
 * identical or the key arm silently matches nothing. A comma-separated selector list,
 * parsed back into tags.
 */
const FORM_SOURCE = fs.readFileSync(path.join(HELPERS_DIR, "form.ts"), "utf8");
const FIELD_HOST_TAGS = (() => {
  const m = /const FIELD_HOSTS =\s*\n?\s*"([^"]+)"/.exec(FORM_SOURCE);
  assert.ok(m, "form.ts no longer declares FIELD_HOSTS as a single quoted string");
  return m[1].split(",").map((t) => t.trim());
})();

const keyedHostOf = (tag) => {
  const file = componentFileFor(tag);
  if (!file) return undefined;
  const emissions = FIELD_KEY_EMISSIONS.filter((el) => el.file === file);
  return { file, emissions };
};

/* -------------------------------------------------------------------------- */
/* the scheme itself                                                          */
/* -------------------------------------------------------------------------- */

test("fieldKey/sectionKey agree with the frontend's own derivation", () => {
  for (const id of ["firstName", "name_0", "addr_12", "birthdateYear", "clientType"]) {
    assert.equal(
      keys.fieldKey(id),
      frontendKeys.fieldKey(id),
      `fieldKey("${id}") drifted from frontend/src/helpers/testKeys.ts`,
    );
  }
  for (const name of ["location-0", "additional-locations", "client-information-individual"]) {
    assert.equal(
      keys.sectionKey(name),
      frontendKeys.sectionKey(name),
      `sectionKey("${name}") drifted from frontend/src/helpers/testKeys.ts`,
    );
  }
  // And the prefixes are the literal strings the markup shows, not just mutual agreements.
  assert.equal(keys.fieldKey("name_0"), "field-name_0");
  assert.equal(keys.sectionKey("location-0"), "section-location-0");
});

test("selectors quote the key, since a CSS attribute selector needs the string", () => {
  assert.equal(keys.fieldSelector("addr_1"), '[data-test="field-addr_1"]');
  assert.equal(keys.sectionSelector("location-0"), '[data-test="section-location-0"]');
});

test("group section keys round-trip to kind + record index", () => {
  assert.equal(keys.groupKeyPrefix("location"), "section-location-");
  assert.equal(keys.groupKeyPrefix("contact"), "section-contact-");
  assert.equal(keys.groupIndexFromKey("section-location-3", "location"), 3);
  assert.equal(keys.groupIndexFromKey("section-contact-0", "contact"), 0);
  // Wrong kind, and a non-numeric suffix, parse to nothing.
  assert.equal(keys.groupIndexFromKey("section-contact-3", "location"), undefined);
  assert.equal(keys.groupIndexFromKey("section-additional-locations", "location"), undefined);
  assert.deepEqual(keys.parseGroupSectionKey("section-location-2"), { kind: "location", index: 2 });
  assert.deepEqual(keys.parseGroupSectionKey("section-contact-0"), { kind: "contact", index: 0 });
  // Container keys, step keys and field keys name no record.
  assert.equal(keys.parseGroupSectionKey("section-additional-locations"), undefined);
  assert.equal(keys.parseGroupSectionKey("section-client-information-individual"), undefined);
  assert.equal(keys.parseGroupSectionKey("field-name_0"), undefined);
});

test("group-section selector lists only the two indexed prefixes", () => {
  assert.equal(
    keys.GROUP_SECTION_SELECTOR,
    '[data-test^="section-location-"], [data-test^="section-contact-"]',
  );
  // Neither the accordion container nor a step key can be counted as a record block.
  for (const excluded of [
    "section-additional-locations",
    "section-additional-contacts",
    "section-client-information-individual",
  ]) {
    assert.ok(!keys.GROUP_SECTION_SELECTOR.includes(excluded), `${excluded} must not be a group arm`);
  }
});

test("arm selection is by count, in candidate order, and falls back on any ambiguity", () => {
  // A key that has not rendered (0) must not win over one that has (1).
  assert.equal(keys.pickKeyedArmIndex([0, 1]), 1);
  assert.equal(keys.pickKeyedArmIndex([1, 1]), 0);
  // An ambiguous arm (2) is skipped - that is what keeps the wrapper `div` a date
  // control emits from being chosen over the real host - and a fully-empty set falls
  // back to the label arms, which is the guarantee today's behaviour is never lost.
  assert.equal(keys.pickKeyedArmIndex([2, 1]), 1);
  assert.equal(keys.pickKeyedArmIndex([0, 0]), -1);
  assert.equal(keys.pickKeyedArmIndex([2, 2]), -1);
  assert.equal(keys.pickKeyedArmIndex([]), -1);
});

/*
 * The priority contract, asserted structurally.
 *
 * Playwright resolves a comma-separated selector list in DOCUMENT order, not arm
 * order, so "key first, label second" inside one selector string would not mean
 * "key wins": a label host earlier in the DOM would beat the keyed host. `form.ts`
 * therefore keeps the two in separate `root.locator()` calls with an early return in
 * between. These assertions fail if someone "simplifies" that into one list, which is
 * the exact regression that would silently invert the change's purpose.
 */
test("the key arm resolves separately from the label arms, not in one selector list", () => {
  const body = functionBody(FORM_SOURCE, "fieldHost");
  // 1. The keyed arm is resolved and returned before any label locator is built.
  const keyedAt = body.indexOf("keyedFieldHost(");
  const labelAt = body.indexOf("root.locator(");
  assert.ok(keyedAt >= 0, "fieldHost no longer calls keyedFieldHost");
  assert.ok(labelAt > keyedAt, "fieldHost must build the label locator after the key arm");
  assert.match(
    body,
    /if \(keyed\) return keyed;/,
    "fieldHost must return the keyed locator directly instead of merging it into the label list",
  );
  // 2. The list handed to `root.locator` is exactly the two label arms, so a keyed node
  //    can never be picked by document order.
  const merged = /root\.locator\(`([^`]+)`\)/.exec(body);
  assert.ok(merged, "fieldHost's label locator is not a template literal - check its shape");
  assert.ok(
    !merged[1].includes("data-test"),
    `the label selector list must not contain a data-test arm, got: ${merged[1]}`,
  );
  assert.equal(
    merged[1],
    "${byAttribute}, ${byRenderedLabel}",
    "fieldHost is expected to merge precisely the two label arms",
  );
  // 3. Arm 2 keeps its disjointness guard. It is what allows both label arms to be one
  //    list at all: any host arm 1 matches is excluded from arm 2, so the union cannot
  //    reorder arm 1's result.
  assert.ok(/:not\(\[aria-label=/.test(body), "arm 2 lost its :not([aria-label=…]) guard");
  // 4. Conversely, the keyed builder must not fall back to label matching inside a
  //    single selector (that would re-merge the arms one level down).
  const keyedBody = functionBody(FORM_SOURCE, "keyedFieldHost");
  assert.ok(!keyedBody.includes("aria-label"), "keyedFieldHost must match by data-test only");
  assert.ok(keyedBody.includes("pickKeyedArmIndex("), "keyedFieldHost no longer gates on count");
});

/**
 * The source of a top-level arrow-function declaration in `form.ts`, including its
 * signature line.
 *
 * Text-based on purpose: the file is TypeScript and this harness has no TypeScript
 * parser dependency for e2e sources; the marker strings are the declarations
 * themselves, so a rename breaks the assertion rather than reading the wrong body.
 */
function functionBody(source, name) {
  // `export` is optional: `keyedFieldHost` is module-private on purpose, and a test that
  // demanded an export would push the source to expose an internal for no reason.
  const start = source.search(new RegExp(`\\n(?:export )?const ${name} = `));
  assert.ok(start >= 0, `form.ts no longer declares a const arrow function named ${name}`);
  // Ends at the next top-level declaration (indentation-zero `const`/`export`/`type`),
  // which is how the file is written throughout.
  const body = source.slice(start + 1);
  // Skip the declaration's own first line before looking for the next top-level one.
  const firstLineEnd = body.indexOf("\n");
  const boundary = body.slice(firstLineEnd + 1).search(/^\w/m);
  assert.ok(boundary >= 0, `cannot find the end of ${name}`);
  return body.slice(0, firstLineEnd + 1 + boundary);
}

/* -------------------------------------------------------------------------- */
/* field keys: every mapping must exist in the markup                         */
/* -------------------------------------------------------------------------- */

test("every page-level label maps to an element that really carries that id+label", () => {
  const entries = Object.entries(keys.PAGE_FIELD_ID_BY_LABEL);
  assert.ok(entries.length >= 5, "expected the page-level table to be populated");
  for (const [label, id] of entries) {
    const hits = ALL_ELEMENTS.filter(
      (el) => elementId(el) === id && elementLabel(el) === label,
    );
    assert.ok(
      hits.length > 0,
      `no element in frontend/src has id="${id}" with label "${label}" (the arm would be silently dead)`,
    );
    // The id must be a plain literal: a bound :id could compose a different key.
    const literal = hits.filter((el) => literalAttr(el, "id") === id);
    assert.ok(
      literal.length > 0,
      `id="${id}" on "${label}" is bound, not literal, in ${describe(hits)} - key derivation unproven`,
    );
    // The component it instantiates must emit the field key on a tag `form.ts` accepts.
    assertKeyedHostTag(literal[0], `label "${label}"`);
  }
});

test("every group-field label maps to an `:id=\"'<prefix>_' + id\"` with that label", () => {
  const entries = Object.entries(keys.GROUP_FIELD_PREFIX_BY_LABEL);
  assert.ok(entries.length >= 10, "expected the group table to be populated");
  for (const [label, prefixes] of entries) {
    let matched = 0;
    for (const prefix of prefixes) {
      const expected = `'${prefix}_' + id`;
      const hits = ALL_ELEMENTS.filter(
        (el) => boundAttr(el, "id") === expected && elementLabel(el) === label,
      );
      if (hits.length === 0) continue;
      matched += 1;
      assertKeyedHostTag(hits[0], `label "${label}" prefix "${prefix}"`);
    }
    assert.ok(
      matched > 0,
      `no element composes :id="'<prefix>_' + id" with label "${label}" for prefixes ${prefixes.join(", ")}`,
    );
  }
});

/**
 * Asserts the component behind `el` turns its `id` prop into a host `form.ts` reads.
 *
 * Checks the *instantiated component's* template, because the call site only passes a
 * prop. Also asserts the emitted tag is in FIELD_HOSTS: `RadioInputComponent.vue:190`
 * keys `cds-radio-button-group`, which no field arm can use, so a table entry pointing
 * at a radio group would be a silent no-op (none is).
 */
function assertKeyedHostTag(el, context) {
  const info = keyedHostOf(el.tag);
  assert.ok(
    info,
    `${context}: cannot resolve a component file for <${el.tag}> (${el.file}:${el.line})`,
  );
  assert.ok(
    info.emissions.length > 0,
    `${info.file} does not emit :data-test="fieldKey(id)" - ${context} would never match by key`,
  );
  const hostTags = info.emissions.map((e) => e.tag);
  const usable = hostTags.filter((t) => FIELD_HOST_TAGS.includes(t));
  assert.ok(
    usable.length > 0,
    `${context}: ${info.file} keys only <${hostTags.join(", ")}>, none of which is in form.ts FIELD_HOSTS (${FIELD_HOST_TAGS.join(", ")})`,
  );
}

test("the group kind prefix sets are exactly what the components compose", () => {
  const filesByKind = {
    location: [
      "StaffLocationGroupComponent.vue",
      "AddressGroupComponent.vue",
      "StaffDetailsLocationGroupComponent.vue",
    ],
    contact: ["StaffContactGroupComponent.vue", "ContactGroupComponent.vue"],
  };
  const prefixesIn = (fileNames) => {
    const set = new Set();
    for (const el of ALL_ELEMENTS) {
      if (!fileNames.includes(path.basename(el.file))) continue;
      const m = /^'([A-Za-z0-9]+)_' \+ id$/.exec(boundAttr(el, "id") ?? "");
      if (m) set.add(m[1]);
    }
    return set;
  };
  for (const kind of keys.GROUP_KINDS) {
    // Every prefix the table claims must be emitted by a component of that kind. A
    // superset in the source is fine (the table is curated by feature-file label, not
    // by exhaustive field list), which is why this direction is asserted only.
    for (const prefix of keys.kindPrefixesFor(kind)) {
      assert.ok(
        prefixesIn(filesByKind[kind]).has(prefix),
        `kind "${kind}" table lists prefix "${prefix}", which no ${kind} group component composes`,
      );
    }
  }
  // `tertiaryPhoneNumber` exists in the source but no feature label names it, so it
  // must stay out of the tables: an unreachable arm is misleading, not merely unused.
  assert.ok(
    prefixesIn(filesByKind.location).has("tertiaryPhoneNumber"),
    "expected StaffDetailsLocationGroupComponent to compose tertiaryPhoneNumber_",
  );
  assert.ok(!keys.kindPrefixesFor("location").includes("tertiaryPhoneNumber"));
});

test("groupFieldSelectorsFor yields the paired section/field selectors the docs promise", () => {
  // `frontend/docs/test-addressability.md` and each group component's own comment
  // advertise these exact pairs; if a prefix or the "_" join changes, this is where the
  // e2e arm would otherwise quietly stop matching.
  assert.deepEqual(keys.groupFieldSelectorsFor("Location name", "location", 0), [
    '[data-test="field-name_0"]',
  ]);
  assert.deepEqual(keys.groupFieldSelectorsFor("Street address or PO box", "location", 0), [
    '[data-test="field-addr_0"]',
  ]);
  assert.deepEqual(keys.groupFieldSelectorsFor("Email address", "contact", 0), [
    '[data-test="field-emailAddress_0"]',
    '[data-test="field-email_0"]',
  ]);
  assert.deepEqual(keys.groupFieldSelectorsFor("Primary phone number", "contact", 0), [
    '[data-test="field-businessPhoneNumber_0"]',
  ]);
  assert.deepEqual(keys.groupFieldSelectorsFor("Associated locations", "contact", 1), [
    '[data-test="field-addressname_1"]',
  ]);
  // A label that is not a group field, or the wrong kind for it, emits nothing.
  assert.deepEqual(keys.groupFieldSelectorsFor("Client type", "contact", 0), []);
  assert.deepEqual(keys.groupFieldSelectorsFor("Location name", "contact", 1), []);
});

test("labels the tables refuse to guess are the ones that really are ambiguous", () => {
  // `AMBIGUOUS_PAGE_LABELS` documents why a label has no unscoped key. The claim is
  // testable: for each entry, the label must resolve to more than one id across the
  // frontend, or to an id that only exists in a group (index-dependent) component.
  const groupPrefixed = new Set();
  for (const el of ALL_ELEMENTS) {
    const m = /^'([A-Za-z0-9]+)_' \+ id$/.exec(boundAttr(el, "id") ?? "");
    if (m) groupPrefixed.add(m[1]);
  }
  for (const label of Object.keys(keys.AMBIGUOUS_PAGE_LABELS)) {
    const ids = new Set(
      ALL_ELEMENTS.filter((el) => elementLabel(el) === label)
        .map((el) => elementId(el))
        .filter((id) => id !== undefined && !id.includes("'")),
    );
    const composed = [...ids].filter((id) => groupPrefixed.has(id.replace(/_$/, "")));
    assert.ok(
      ids.size > 1 || composed.length > 0 || groupPrefixedHas(label, groupPrefixed),
      `"${label}" is recorded as ambiguous but resolves to a single literal id set: ${[...ids].join(", ") || "(none)"}`,
    );
  }
});

/** Whether any group component prefixes a field id matching this feature label. */
function groupPrefixedHas(label, prefixSet) {
  const hits = ALL_ELEMENTS.filter(
    (el) => elementLabel(el) === label && /^'([A-Za-z0-9]+)_' \+ id$/.exec(boundAttr(el, "id") ?? ""),
  );
  return hits.length > 0 || [...prefixSet].some((p) => p.toLowerCase() === label.toLowerCase().replace(/\s+/g, ""));
}

test("no page-level label is also a group field, which would make an unscoped arm wrong", () => {
  // PAGE_FIELD_ID_BY_LABEL is used with NO section scope. If a label there also lives
  // inside a repeated block under the same literal id, `field-<id>` would match several
  // nodes and the arm would be skipped (safe) or, worse, take the wrong record. The
  // table is curated to avoid exactly that, so pin it.
  const groupLabels = new Set();
  for (const el of ALL_ELEMENTS) {
    if (!/group-component$|^AutoCompleteInputComponent$/.test(el.tag) && !isGroupFile(el.file)) continue;
    if (/^'[A-Za-z0-9]+_' \+ id$/.test(boundAttr(el, "id") ?? "")) {
      const label = elementLabel(el);
      if (label) groupLabels.add(label);
    }
  }
  for (const label of Object.keys(keys.PAGE_FIELD_ID_BY_LABEL)) {
    assert.ok(
      !groupLabels.has(label),
      `"${label}" appears both unscoped (PAGE_FIELD_ID_BY_LABEL) and inside a group block - unscoped key would be ambiguous`,
    );
  }
});

const isGroupFile = (file) => path.dirname(file) === path.relative(REPO_DIR, GROUPING_DIR);

/* -------------------------------------------------------------------------- */
/* date parts                                                                 */
/* -------------------------------------------------------------------------- */

test("date part ids compose as DateInputPart does, and the parts are keyed hosts", () => {
  assert.equal(keys.datePartFieldId("birthdate", "Year"), "birthdateYear");
  assert.deepEqual(keys.datePartFieldIdsForLabel("Year", keys.DATE_OF_BIRTH_TITLE), [
    '[data-test="field-birthdateYear"]',
  ]);
  assert.deepEqual(keys.datePartFieldIdsForLabel("month", keys.DATE_OF_BIRTH_TITLE), [
    '[data-test="field-birthdateMonth"]',
  ]);
  assert.deepEqual(keys.datePartFieldIdsForLabel("Day", keys.DATE_OF_BIRTH_TITLE), [
    '[data-test="field-birthdateDay"]',
  ]);
  // Unknown part wording or unknown parent -> no arm at all, so the label arms run.
  assert.deepEqual(keys.datePartFieldIdsForLabel("Hour", keys.DATE_OF_BIRTH_TITLE), []);
  assert.deepEqual(keys.datePartFieldIdsForLabel("Year", "Some other date"), []);

  // The composition rule itself, read out of the component rather than trusted.
  const partSource = fs.readFileSync(path.join(FORMS_DIR, "DateInputComponent", "DateInputPart.vue"), "utf8");
  assert.match(
    partSource,
    /const id = props\.parentId \+ capitalizedDatePart;/,
    "DateInputPart.vue no longer composes its id as parentId + capitalizedDatePart",
  );
  assert.match(
    partSource,
    /const capitalizedDatePart = datePartName\[0\]\.toUpperCase\(\) \+ datePartName\.substring\(1\);/,
    "DateInputPart.vue no longer capitalizes only the first letter",
  );
  const partHost = byFile("DateInputPart.vue").filter(
    (el) => boundAttr(el, "data-test") === "fieldKey(id)",
  );
  assert.equal(partHost.length, 1, `expected one keyed host in DateInputPart.vue, got ${describe(partHost)}`);
  assert.equal(partHost[0].tag, "cds-text-input");
});

test("the date composite's own key is on a div, which is why arms are tag-restricted", () => {
  const composite = byFile("index.vue")
    .filter((el) => el.file.endsWith("DateInputComponent/index.vue"))
    .filter((el) => boundAttr(el, "data-test") === "fieldKey(id)");
  assert.equal(composite.length, 1, `got ${describe(composite)}`);
  assert.equal(composite[0].tag, "div");
  // So `[data-test="field-birthdate"]` is NOT a field host. Two consequences are
  // relied on by form.ts: `hostKeyedSelector` constrains every key to FIELD_HOSTS, and
  // `datePartFieldIdsForLabel` returns the *part* keys, never the composite's.
});

test("each feature label resolves to at most one date control per page", () => {
  const byTitle = new Map();
  for (const el of ALL_ELEMENTS) {
    if (el.tag !== "date-input-component") continue;
    const title = literalAttr(el, "title");
    const id = literalAttr(el, "id");
    if (!title || !id) continue;
    if (!byTitle.has(title)) byTitle.set(title, new Map());
    const ids = byTitle.get(title);
    if (!ids.has(id)) ids.set(id, []);
    ids.get(id).push(el.file);
  }
  const titles = [...byTitle.keys()].sort();
  assert.ok(titles.includes(keys.DATE_OF_BIRTH_TITLE), `no date control titled "${keys.DATE_OF_BIRTH_TITLE}": ${titles.join(", ")}`);

  for (const [title, ids] of byTitle) {
    if (!keys.DATE_PARENT_ID_BY_TITLE[title]) continue;
    const expected = keys.DATE_PARENT_ID_BY_TITLE[title];
    // Where one title carries several ids, no two may share a rendered page: on a page
    // with two, `field-<expected>Year` counts >1, `pickKeyedArmIndex` returns -1, and
    // the step loses the fast arm without any failure to notice.
    const files = ids.get(expected) ?? [];
    const others = [...ids.keys()].filter((id) => id !== expected);
    for (const other of others) {
      const overlap = ids.get(other).filter((f) => files.includes(f));
      assert.deepEqual(
        overlap,
        [],
        `"${title}" maps to both "${expected}" and "${other}" on ${overlap.join(", ")} - the part key would be ambiguous there`,
      );
    }
  }
  // The staff/BCeID wizard steps - the pages the suite drives - agree on one id, which
  // is what makes DATE_PARENT_ID_BY_TITLE usable without knowing which form is open.
  const formFiles = (keys.DATE_PARENT_ID_BY_TITLE[keys.DATE_OF_BIRTH_TITLE]
    ? byTitle.get(keys.DATE_OF_BIRTH_TITLE).get(expectedBirthdate()) ?? []
    : []
  ).filter((f) => /pages\/(staffform|bceidform)\//.test(f));
  assert.ok(formFiles.length >= 2, `expected the staff and BCeID steps to declare it, got ${formFiles.join(", ")}`);
});

const expectedBirthdate = () => keys.DATE_PARENT_ID_BY_TITLE[keys.DATE_OF_BIRTH_TITLE];

/* -------------------------------------------------------------------------- */
/* section keys                                                               */
/* -------------------------------------------------------------------------- */

test("static section titles map to keys the frontend emits, on the block that owns the fields", () => {
  for (const [title, name] of Object.entries(keys.STATIC_SECTION_NAME_BY_TITLE)) {
    const selector = keys.staticSectionSelectorForTitle(title);
    assert.equal(selector, `[data-test="${keys.sectionKey(name)}"]`, `${title} selector mismatch`);
  }
  // The primary ids really are hardcoded 0 in the steps that own them.
  for (const file of ["LocationsWizardStep.vue", "ContactsWizardStep.vue"]) {
    const groups = byFile(file).filter((el) => /^staff-(location|contact)-group-component$/.test(el.tag));
    assert.ok(groups.length >= 1, `${file} renders no staff group component`);
    const zero = groups.filter((el) => boundAttr(el, "id") === "0");
    assert.ok(
      zero.length === 1,
      `${file}: expected exactly one :id="0" group component, got ${describe(zero)}`,
    );
  }
  // And the element carrying the key is the group component's template root, so every
  // field of the section is inside it.
  for (const file of ["StaffLocationGroupComponent.vue", "StaffContactGroupComponent.vue"]) {
    const keyed = byFile(file).filter((el) => boundAttr(el, "data-test") === "sectionTestKey");
    assert.equal(keyed.length, 1, `${file}: expected one keyed root, got ${describe(keyed)}`);
    assert.equal(keyed[0].tag, "div", `${file}: the keyed root is not a plain div`);
    // `<template>` itself parses as the first element, so skip the wrapper tags.
    const templateFirst = parseElements(path.join(GROUPING_DIR, file)).find(
      (el) => el.tag !== "template",
    );
    assert.equal(
      templateFirst?.line,
      keyed[0].line,
      `${file}: the keyed div is not the template root, so it may not own the section's fields`,
    );
  }
});

test("the section key and its field ids derive from one number", () => {
  // `sectionKey(`location-${props.id}`)` + `:id="'name_' + id"` is the pairing the
  // resolvers depend on. Asserted as exact source text, since a template-literal regex
  // here would be unreadable.
  const expected = {
    "StaffLocationGroupComponent.vue": "location",
    "AddressGroupComponent.vue": "location",
    "StaffDetailsLocationGroupComponent.vue": "location",
    "StaffContactGroupComponent.vue": "contact",
    "ContactGroupComponent.vue": "contact",
  };
  for (const [file, kind] of Object.entries(expected)) {
    const source = fs.readFileSync(path.join(GROUPING_DIR, file), "utf8");
    // Built by concatenation, not a template literal, so the `$` braces are data.
    const needle = "const sectionTestKey = sectionKey(`" + kind + "-${props.id}`);";
    assert.ok(
      source.includes(needle),
      `${file} no longer builds section-${kind}-<props.id> (looked for: ${needle})`,
    );
  }
});

test("the frontend's literal sectionKey() calls match the tables", () => {
  const literals = new Set();
  for (const el of ALL_ELEMENTS) {
    const m = /^sectionKey\('([^']*)'\)$/.exec(boundAttr(el, "data-test") ?? "");
    if (m) literals.add(m[1]);
  }
  for (const name of ["additional-locations", "additional-contacts"]) {
    assert.ok(literals.has(name), `frontend emits no sectionKey('${name}'); found ${[...literals].join(", ")}`);
  }
  assert.equal(keys.CONTAINER_SECTION_TITLE_KEYS.location, frontendKeys.sectionKey("additional-locations"));
  assert.equal(keys.CONTAINER_SECTION_TITLE_KEYS.contact, frontendKeys.sectionKey("additional-contacts"));
  for (const name of [
    "client-information-individual",
    "client-information-bc-registered",
    "client-information-first-nation",
    "client-information-combined",
  ]) {
    assert.ok(literals.has(name), `frontend emits no sectionKey('${name}')`);
    assert.equal(keys.parseGroupSectionKey(keys.sectionKey(name)), undefined);
  }
});

test("every section title a feature file passes is either static or DOM-readable", () => {
  const featureTitles = [
    "Primary location",
    "Primary contact",
    "Additional location",
    "Additional contact",
    "Home",
    "MARCEL ST. AMANT",
    "PARMJIT BHAYANA",
  ];
  assert.equal(keys.staticSectionSelectorForTitle("Primary location"), '[data-test="section-location-0"]');
  assert.equal(keys.staticSectionSelectorForTitle("Primary contact"), '[data-test="section-contact-0"]');
  for (const title of featureTitles.filter((t) => !["Primary location", "Primary contact"].includes(t))) {
    // No static claim: these name a record whose index the title does not carry, so a
    // static mapping would be a guess. `form.ts` reads the key off the rendered block.
    assert.equal(keys.staticSectionSelectorForTitle(title), undefined, `${title} must not be statically keyed`);
  }
  /*
   * The titles come from the actual feature files, so this inventory cannot drift
   * silently. Two step shapes carry a section argument, and both are matched:
   * - `I fill the "<section>" <kind> with:` (text-input.steps.ts -> fillRow)
   * - `... for the "<section>"` (the scoped type/select/autocomplete steps).
   * The `for the` form must be anchored at end of line: "I wait for the text
   * \"has been created!\" to appear" (staffCreate.feature:34) also contains those
   * words and names no section at all.
   */
  const fromFeatures = new Map();
  for (const f of walk(path.join(E2E_DIR, "features"), /\.feature$/)) {
    const rel = path.relative(REPO_DIR, f);
    fs.readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const hits = [...line.matchAll(/fill the "([^"]+)"/g), ...line.matchAll(/for the "([^"]+)"\s*$/g)];
        for (const m of hits) {
          if (!fromFeatures.has(m[1])) fromFeatures.set(m[1], []);
          fromFeatures.get(m[1]).push(`${rel}:${i + 1}`);
        }
      });
  }
  assert.ok(fromFeatures.size >= 4, `expected the feature files to name several sections, got ${[...fromFeatures.keys()].join(", ")}`);
  for (const [title, where] of fromFeatures) {
    const staticSelector = keys.staticSectionSelectorForTitle(title);
    if (staticSelector) {
      // A static key must be one of the two primary blocks, and the test list above
      // must contain it (otherwise the arm is asserted against a title nobody uses).
      assert.ok(
        Object.keys(keys.STATIC_SECTION_NAME_BY_TITLE).includes(title),
        `${title} resolves statically but is not in STATIC_SECTION_NAME_BY_TITLE`,
      );
      assert.ok(featureTitles.includes(title), `${title} is statically keyed but not reviewed in this test (${where.join(", ")})`);
      continue;
    }
    // Every other title names a record: it must be a `data-text` accordion value the
    // DOM read-back path can anchor on, i.e. user-entered text or "Additional *".
    assert.ok(
      /^Additional (location|contact)$/.test(title) || !/^(Primary|Additional)/.test(title),
      `${title} (${where.join(", ")}) names a section no path resolves`,
    );
  }
  // The two titles the resolvers treat as static must actually appear in the suite,
  // or the static table is dead weight that cannot be verified against the live form.
  for (const title of Object.keys(keys.STATIC_SECTION_NAME_BY_TITLE)) {
    assert.ok(fromFeatures.has(title), `STATIC_SECTION_NAME_BY_TITLE lists "${title}", which no feature step uses`);
  }
});

/* -------------------------------------------------------------------------- */
/* the old anchors stay reachable                                             */
/* -------------------------------------------------------------------------- */

test("fallback labels the e2e relies on are still emitted as aria-label", () => {
  // `fieldHost` arm 1 matches `cds-*[aria-label="<label>"]`, and it is the arm that
  // carries every test today. A frontend change that dropped the :aria-label binding
  // would kill the fallback even where the key arm works, so assert the binding.
  for (const file of [
    "TextInputComponent.vue",
    "ComboBoxInputComponent.vue",
    "DropdownInputComponent.vue",
    "MultiselectInputComponent.vue",
    "TextareaInputComponent.vue",
  ]) {
    const bound = byFile(file).filter((el) => boundAttr(el, "aria-label") === "label");
    assert.ok(bound.length > 0, `${file} no longer binds :aria-label="label" - the fallback arm would be dead`);
  }
});

test("date parts keep the composite aria-label, so arm 2 must stay shadow-label based", () => {
  const source = fs.readFileSync(path.join(FORMS_DIR, "DateInputComponent", "DateInputPart.vue"), "utf8");
  assert.match(source, /const ariaLabel = `\$\{props\.parentTitle\} \$\{datePartName\}`;/);
  assert.match(source, /:label="capitalizedDatePart"/);
  // Meaning "Year" is reachable only via the shadow <label> (arm 2) or the key (arm 0),
  // never via `cds-text-input[aria-label="Year"]`.
});

test("the app does not depend on the test hooks", () => {
  // The contract: attribute only, no runtime or style coupling. Comments are stripped
  // first, because the frontend documents the pairing inside doc comments - and those
  // are prose, not consumption.
  const consumed = [];
  for (const file of VUE_FILES.concat(walk(FRONTEND_SRC, /\.(ts|js)$/))) {
    const raw = fs.readFileSync(file, "utf8");
    const text = blankComments(raw);
    for (const m of text.matchAll(/(?:querySelector|querySelectorAll|closest|getAttribute)\([^)]*data-test/g)) {
      consumed.push(`${path.relative(REPO_DIR, file)}: ${m[0]}`);
    }
    // A stylesheet selector would make a rename a visual regression. The style block is
    // the only place `[data-test=` could appear as a selector, so check it specifically.
    const style = /<style[^>]*>([\s\S]*?)<\/style>/.exec(text);
    if (style && /\[data-test[~=^|$*]?=/.test(style[1])) {
      consumed.push(`${path.relative(REPO_DIR, file)}: [data-test] selector in <style>`);
    }
  }
  assert.deepEqual(consumed, [], "application code must not read or style the test hooks");
});
