// Metro configuration for the repository layout: the app lives in
// mobile/, but it bundles the shared verification core from ../core
// (the same source the CLI and browser verifiers run — never a fork).
// watchFolders + nodeModulesPaths are the standard Expo monorepo
// settings; "mjs" is added to sourceExts because the shared core and
// the mobile crypto provider are plain .mjs/.js ESM modules.
//
// Status: authored from the Expo SDK 58 monorepo guidance and NOT yet
// exercised by a device or emulator build in this environment (no
// Android toolchain exists here yet — PHASE1-PLAN §5). The Node-side
// module resolution it mirrors is exercised by the conformance
// harness (mobile/conformance/). Treat bundling as unspiked until a
// Metro bundle has been produced and recorded.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
if (!config.resolver.sourceExts.includes("mjs")) {
  config.resolver.sourceExts = [...config.resolver.sourceExts, "mjs"];
}

module.exports = config;
