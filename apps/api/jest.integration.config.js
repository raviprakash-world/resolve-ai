import base from './jest.config.js';

export default {
  ...base,
  testMatch: ['<rootDir>/test/integration/*.spec.ts'],
  globalSetup: '<rootDir>/test/integration/global-setup.js',
};
