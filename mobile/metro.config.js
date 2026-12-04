// Metro configuration for the repository layout: the app lives in
// mobile/, but it bundles the shared verification core from ../core
// (the same source the CLI and browser verifiers run — never a fork).
// watchFolders + nodeModulesPaths are the standard Expo monorepo
// settings; "mjs" is added to sourceExts because the shared core and
// the mobile crypto provider are plain .mjs/.js ESM modules.
//
// Status: a Metro bundle for Android has been produced with this
// configuration (Expo export, SDK 58: 623 modules, Hermes bytecode
// compilation succeeded, the shared core and the mobile provider are
// in the bundle — recorded in the Phase One continuation report,
// 2026-12-03). That is a bundling/compilation result only: no device
// or emulator has EXECUTED the bundle, and Hermes runtime behaviour
// (lookbehind execution, provider behaviour on-device) remains
// unproven until the M1 device half can run (no Android toolchain
// exists here yet — PHASE1-PLAN §5).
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
