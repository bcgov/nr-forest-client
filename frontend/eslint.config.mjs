import path from "node:path";
import { fileURLToPath } from "node:url";

import js from "@eslint/js";
import eslintConfigPrettier from "@vue/eslint-config-prettier/skip-formatting";
import {
  configureVueProject,
  defineConfigWithVueTs,
  vueTsConfigs,
} from "@vue/eslint-config-typescript";
import cypressPlugin from "eslint-plugin-cypress";
import globals from "globals";
import importPlugin from "eslint-plugin-import";
import pluginVue from "eslint-plugin-vue";
import tanstackQuery from "@tanstack/eslint-plugin-query";
import reactHooks from "eslint-plugin-react-hooks";
import testingLibrary from "eslint-plugin-testing-library";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

configureVueProject({
  rootDir: __dirname,
  scriptLangs: ["ts"],
  tsSyntaxInTemplates: true,
});

const vueCompilerMacros = {
  defineEmits: "readonly",
  defineExpose: "readonly",
  defineModel: "readonly",
  defineProps: "readonly",
  defineSlots: "readonly",
  withDefaults: "readonly",
};

const cypressFiles = [
  "cypress/**/*.{js,jsx,ts,tsx}",
  "tests/**/*.cy.{js,jsx,ts,tsx}",
];

// React code lives in its own tree (see docs/adr/0001-vue-to-react-migration.md). The React
// rules below only apply to it, so they never change what the Vue code is checked against.
const reactSourceFiles = ["src/react/**/*.{ts,tsx}"];
const reactTestFiles = ["tests/unittests/react/**/*.{ts,tsx}"];
const reactFiles = [...reactSourceFiles, ...reactTestFiles];

const sharedIgnores = [
  "coverage/**",
  "dist/**",
  "node_modules/**",
  "reports/**",
  "reports-merge/**",
  ".nyc_output/**",
  "stub-tests/**",
  "cypress/results/**",
  "cypress/reports/**",
  "cypress/screenshots/**",
  "cypress/videos/**",
];

export default defineConfigWithVueTs(
  {
    ignores: sharedIgnores,
  },
  js.configs.recommended,
  importPlugin.flatConfigs.errors,
  importPlugin.flatConfigs.warnings,
  importPlugin.flatConfigs.typescript,
  ...pluginVue.configs["flat/essential"],
  vueTsConfigs.recommended,
  {
    files: ["**/*.{js,cjs,mjs,ts,tsx,vue}"],
    languageOptions: {
      ecmaVersion: 2021,
      globals: {
        ...globals.browser,
        ...globals.es2021,
        ...globals.node,
        ...vueCompilerMacros,
        config: "readonly",
      },
      sourceType: "module",
    },
    settings: {
      "import/resolver": {
        node: {
          extensions: [".js", ".jsx", ".ts", ".tsx", ".vue"],
          moduleDirectory: ["node_modules", "src/"],
        },
        typescript: {
          alwaysTryTypes: true,
        },
      },
    },
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "import/extensions": [
        "error",
        "always",
        { js: "never", ts: "never", vue: "never" },
      ],
      "vue/no-v-html": "error",
      "vue/require-prop-types": "error",
    },
  },
  {
    files: [
      "**/*.{config,spec,cy}.{js,cjs,mjs,ts,tsx}",
      "vitest.setup.ts",
      "stub-tests.ts",
    ],
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "off",
    },
  },
  {
    files: ["cypress.config.ts"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    ...cypressPlugin.configs.recommended,
    files: cypressFiles,
    rules: {
      ...cypressPlugin.configs.recommended.rules,
      "cypress/no-unnecessary-waiting": "off",
      "cypress/unsafe-to-chain-command": "off",
    },
  },
  {
    ...reactHooks.configs.flat.recommended,
    files: reactFiles,
  },
  {
    files: reactFiles,
    plugins: {
      "@tanstack/query": tanstackQuery,
    },
    settings: {
      // `@/` and `@react/` are path aliases of the project, not packages. A regex is used because
      // `pathGroups` needs minimatch's default export, which the pinned minimatch 11 lacks.
      "import/internal-regex": "^@(react)?/",
    },
    rules: {
      "@tanstack/query/exhaustive-deps": "error",
      "@tanstack/query/no-rest-destructuring": "error",
      "@tanstack/query/stable-query-client": "error",
      // TypeScript already checks props and return types, and the Vue rule would force a return
      // type on every component.
      "@typescript-eslint/explicit-module-boundary-types": "off",
      // Imports resolve through the TypeScript config and name no extension, like in nr-waste-plus.
      "import/extensions": "off",
      "import/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index", "object", "type"],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
      "no-console": "error",
      "no-debugger": "error",
    },
  },
  {
    ...testingLibrary.configs["flat/react"],
    files: reactTestFiles,
  },
  eslintConfigPrettier
);
