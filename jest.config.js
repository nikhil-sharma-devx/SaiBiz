/** Pure-logic tests (domain, sync engine, export builders) run in Node with injected fakes. */
module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  transform: {
    '^.+\\.(ts|tsx)$': ['babel-jest', { presets: ['babel-preset-expo'] }],
  },
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
};
