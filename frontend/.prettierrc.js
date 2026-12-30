module.exports = {
  semi: false,
  singleQuote: true,
  printWidth: 100,
  tabWidth: 2,
  trailingComma: 'all',
  arrowParens: 'always',
  overrides: [
    {
      // The React tree follows the nr-waste-plus Prettier rules. The Vue code keeps the rules above.
      files: ['src/react/**/*', 'tests/unittests/react/**/*'],
      options: {
        semi: true,
        // The Windows working tree has CRLF (core.autocrlf), and git stores LF.
        endOfLine: 'auto',
        quoteProps: 'consistent',
      },
    },
  ],
};
