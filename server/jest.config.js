module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/src/**/*.test.js'],
  verbose: true,
  clearMocks: true,
  resetMocks: false,
  collectCoverageFrom: ['src/**/*.js'],
  coverageDirectory: 'coverage',
  coverageThreshold: {
    global: {
      branches: 75,
      functions: 75,
      lines: 80,
      statements: 80,
    },
  },
  transform: {},
};
