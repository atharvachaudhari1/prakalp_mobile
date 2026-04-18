module.exports = {
  root: true,
  extends: '@react-native',
  overrides: [
    {
      files: ['jest.setup.js'],
      env: { jest: true },
    },
    {
      files: ['scripts/**/*.mjs'],
      env: { node: true },
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    {
      files: ['scripts/patch-rn-packages.js'],
      env: { node: true },
      rules: { 'no-console': 'off' },
    },
  ],
};
