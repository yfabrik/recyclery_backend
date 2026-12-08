/** @type {import('jest').Config} */
const config = {
  collectCoverage: true,
  coverageDirectory: "coverage",
  coverageProvider: "v8",
  moduleFileExtensions: ["ts", "js", "json"],
  extensionsToTreatAsEsm: [".ts"],
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  setupFiles: ["<rootDir>/test/env.js"],
  setupFilesAfterEnv:["<rootDir>/test/setup.js"],
  testEnvironment: "jest-environment-node",
  testMatch: [
    "**/__tests__/**/*.?([mc])[jt]s?(x)",
    "**/?(*.)+(spec|test).?([mc])[jt]s?(x)",
  ],
  testPathIgnorePatterns: [
    "/node_modules/",
    "<rootDir>/\\.claude/worktrees/",
    "<rootDir>/\\.stryker-tmp/",
  ],
  transform: { "^.+\\.[tj]s$": "babel-jest" },
};

module.exports = config;
