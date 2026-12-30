// Style rules for the SCSS and CSS of the React tree. They follow nr-waste-plus.
// The Vue styles (src/assets/styles and the <style> blocks) are not checked by it.

/** @type {import('stylelint').Config} */
const config = {
  extends: ['stylelint-config-recommended-scss'],

  ignoreFiles: ['**/node_modules/**', '**/dist/**', '**/coverage/**'],

  rules: {
    // Overriding .cds--* selectors triggers this constantly with no real benefit.
    'no-descending-specificity': null,

    // Carbon v11 uses the Sass module system.
    'scss/no-global-function-names': true,
    'at-rule-disallowed-list': [
      ['import'],
      { severity: 'warning', message: 'Use @use / @forward instead of @import' },
    ],

    // Guardrail, not a blocker.
    'declaration-no-important': [true, { severity: 'warning' }],
  },

  overrides: [
    {
      // CSS Modules: :global/:local and composes are valid.
      files: ['**/*.module.{css,scss}'],
      rules: {
        'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global', 'local'] }],
        'property-no-unknown': [true, { ignoreProperties: ['composes'] }],
      },
    },
  ],
};

export default config;
