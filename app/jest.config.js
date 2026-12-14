// Routing tests: the real expo-router layout and screens under jest-expo. Unit tests run on node --test
// (src/**/*.test.ts, plugins/**/*.test.js); this config only picks up test/**/*.test.tsx.
module.exports = {
  moduleNameMapper: { '\\.css$': '<rootDir>/test/empty-module.js', '^@/(.*)$': '<rootDir>/src/$1' },
  preset: 'jest-expo',
  testMatch: ['<rootDir>/test/**/*.test.tsx'],
}
