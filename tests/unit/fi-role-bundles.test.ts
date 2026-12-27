// FI-6 — role bundles over the existing permission substrate.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  ROLE_BUNDLE_LIST,
  bundleMayAccessMatter,
  bundlePermissions,
  canReviewMatter,
  homeSectionsFor,
  requireBundlePermission,
} from "../../src/server/founder/role-bundles.js";

describe("FI-6 role bundles", () => {
  test("nine bundles are defined", () => {
    assert.equal(ROLE_BUNDLE_LIST.length, 9);
  });
  test("bundle permissions never exceed the substrate union", () => {
    // compliance-officer draws on admin but withholds user/key/admin powers
    const perms = bundlePermissions("compliance-officer");
    assert.equal(perms.has("controls.manage"), true);
    assert.equal(perms.has("users.manage"), false);
    assert.equal(perms.has("keys.manage"), false);
    assert.equal(perms.has("admin.execute"), false);
  });
  test("server-side gate fails closed on unknown bundles", () => {
    assert.equal(requireBundlePermission("no-such-bundle", "matters.read"), false);
    assert.equal(requireBundlePermission("external-evaluator", "users.manage"), false);
    assert.equal(requireBundlePermission("external-evaluator", "evidence.export"), true);
  });
  test("assignment-scoped bundles are limited to assigned matters", () => {
    assert.equal(bundleMayAccessMatter("external-evaluator", "M-1", ["M-1"]), true);
    assert.equal(bundleMayAccessMatter("external-evaluator", "M-2", ["M-1"]), false);
    assert.equal(bundleMayAccessMatter("executive-sponsor", "M-2", []), true);
    assert.equal(bundleMayAccessMatter("bogus", "M-1", ["M-1"]), false);
  });
  test("independent reviewer is excluded from matters they participated in", () => {
    assert.equal(canReviewMatter("independent-reviewer", "u1", ["u2", "u3"]), true);
    assert.equal(canReviewMatter("independent-reviewer", "u1", ["u1"]), false);
    assert.equal(canReviewMatter("decision-maker", "u1", []), false);
  });
  test("home sections only include sections the bundle may open", () => {
    for (const s of homeSectionsFor("external-evaluator")) {
      assert.equal(requireBundlePermission("external-evaluator", s.permission), true);
    }
  });
});
