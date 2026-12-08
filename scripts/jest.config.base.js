/**
 * Base Jest Configuration
 *
 * Shared defaults for the scripts-level Jest configs in this repo
 * (scripts/jest.config.nestjs.js extends this file). Modeled on the common
 * core of scripts/jest.config.js, without that config's multi-project
 * runner settings (projects/preset/resolver/global setup), which are
 * specific to the root run.
 */

/** @type {import('@jest/types').Config.InitialOptions} */
module.exports = {
  testEnvironment: 'node',

  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],

  transform: {
    '^.+\\.(ts|tsx)$': ['ts-jest', { isolatedModules: true }],
    '^.+\\.jsx?$': 'babel-jest',
  },

  transformIgnorePatterns: ['node_modules/(?!(@the-new-fuse)/)'],

  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/coverage/'],

  clearMocks: true,
  maxWorkers: '50%',
};
