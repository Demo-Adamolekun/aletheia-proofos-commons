#!/usr/bin/env node
// aletheia — command-line interface for operators.
//
//   aletheia init                 create data dir, schema, signing key, default policy, first admin
//   aletheia serve                start the HTTP server (and the dispatcher unless ALETHEIA_RUN_WORKER=false)
//   aletheia worker               run only the dispatcher and scheduled-job loop
//   aletheia keys list|rotate|revoke <keyId> --reason "..."|export-trusted [--out file]
//   aletheia users list|add --email E --name N --roles r1,r2
//   aletheia pilot-provision <institution> [--advisor template|aletheia-ai]
//   aletheia seed-demo            create clearly-labelled synthetic users and matters
//   aletheia verify-chains        recompute every hash chain in the database
//   aletheia backup <file>        Postgres backup instruction (pg_dump; VACUUM INTO was SQLite-only)
//   aletheia routes               print every HTTP route with its access rule
//   aletheia reveal --package <package.json> --entry <entryId> [--collection <name>]
//                   [--content-file <file>] [--commitment <hash>] [--salt-file <file>]
//                   [--by <holder>] --out <reveal.json>
//                                 RFC-071 selective disclosure: generate a reveal of
//                                 one package entry (holder side; local files only)
//   aletheia findings file|list|ack|confirm-severity|resolve|accept|export
//                                 RFC-069 verifier finding register (operator-side;
//                                 a JSON file, no database; NOT a gate input)
//
// Postgres is the system of record (v21 full cutover): every command that
// touches the database requires a Postgres URL and fails closed without
// one. There is no SQLite runtime path any more. (keys list/export-trusted
// are read-only keystore operations and do not touch the database.)
//
// Passwords are never accepted as command-line arguments (they would land in shell history and
// process listings). Supply them through ALETHEIA_ADMIN_PASSWORD / ALETHEIA_NEW_USER_PASSWORD /
// ALETHEIA_DEMO_PASSWORD, or let the CLI generate one and print it once.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildReveal } from "../../core/reveal.js";
import { canonicalize } from "../../core/canonical.js";
import { sha256Hex } from "./crypto/hash.js";
import { randomBytes, randomUUID } from "node:crypto";
import { acceptFinding, acknowledgeFinding, confirmSeverity, createRegister, exportRegister, fileFinding, parseRegister, resolveFinding, serializeRegister, type FindingRegister } from "../../core/findings.js";
import { loadConfig, type AppConfig } from "./config.js";
import { join } from "node:path";
import { initializeDeploymentAsync, openAppAsync, packageRoot } from "./app.js";
import { appendEventStore, openStore, PostgresStore } from "./db/store.js";
import { migratePostgres } from "./db/postgres.js";
import { KeyStore, eventKeyHistoryPath, publishedTrustedKeys, readEventKeyHistory, type KeyMetadata } from "./crypto/keystore.js";
import { jsonLogger } from "./context.js";
import { listEventsAsync, listScopesAsync, resolveAsyncEventSigner, SYSTEM_SCOPE, verifyAuthenticatedChain, type EventAttestation } from "./events.js";
import { verifyEnvelope, type Envelope } from "./crypto/signing.js";
import { entryFor, signKeysetStatement, verifyKeysetStatement, type RootSignerLike } from "./crypto/keyset.js";
import { Pkcs11Signer } from "./crypto/signer.js";
import type { MatterLedgerRecord } from "./proofspine/ledger.js";
import { isRole, type Role } from "./auth/permissions.js";
import { createUserAsync, listUsersAsync, loadUserByEmailAsync } from "./auth/users.js";
import { createMatterAsync } from "./domain/matters.js";
import { generateFinancialDataset, type FinancialSplit } from "./domain/financial-dataset.js";
import { getFinancialDatasetByIdentity, importFinancialDataset } from "./domain/financial-import.js";
import { legalAnalysisCheckAsync } from "./domain/legal-analysis.js";
import { createActionAsync } from "./domain/actions.js";
import { buildPilotProvisionPlan, provisionPilotInstanceAsync, resolvePilotAdvisor, writePilotProvisionRecord, type PilotAdvisorChoice } from "./pilot/provision.js";
import { buildRouter } from "./routes.js";
import { initTelemetry } from "./instrumentation.js";

function arg(args: string[], name: string): string | null {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? (args[i + 1] as string) : null;
}

function generatedPassword(): string {
  return randomBytes(18).toString("base64url");
}

/** Open the app for an admin command: openAppAsync on Postgres, fail closed
 * when no Postgres URL is configured (v21 full cutover — no SQLite path). */
async function openCliApp(config: AppConfig) {
  const logger = jsonLogger(process.stderr, true);
  return openAppAsync({ config, worker: false, logger });
}

async function main(argv: string[]): Promise<number> {
  // OpenTelemetry SDK wiring: a no-op unless OTEL_EXPORTER_OTLP_ENDPOINT
  // is set, and never fatal (see instrumentation.ts). Called first so
  // auto-instrumentation is registered before the app opens.
  await initTelemetry();
  const [command, ...rest] = argv;
  const config = loadConfig();
  switch (command) {
    case "init": {
      const email = arg(rest, "--admin-email") ?? process.env["ALETHEIA_ADMIN_EMAIL"] ?? "admin@example.invalid";
      const name = arg(rest, "--admin-name") ?? "Administrator";
      const supplied = process.env["ALETHEIA_ADMIN_PASSWORD"] ?? null;
      const password = supplied ?? generatedPassword();
      // The first administrator must replace this password at first sign-in: it was printed on a
      // terminal or passed through the environment, so it is not a secret only they know.
      const result = await initializeDeploymentAsync(config, { email, displayName: name, password, passwordChangeRequired: true });
      console.log(`Data directory:      ${config.dataDir}`);
      console.log(`Database:            ${config.dbPath}`);
      console.log(`Signing key:         ${result.activeKeyId} ${result.keyCreated ? "(created)" : "(existing)"}`);
      console.log(`Default policy:      ${result.policyInstalled ? "installed and activated" : "already present"}`);
      if (result.admin) {
        console.log(`Administrator:       ${result.admin.email}`);
        if (!supplied) console.log(`Initial password:    ${password}   <- shown once`);
        console.log("                     The administrator must choose a new password at first sign-in.");
      } else {
        console.log("Administrator:       users already exist; none created");
      }
      console.log("Next: publish the trusted keys file (aletheia keys export-trusted --out trusted-keys.json) through a channel verifiers trust.");
      return 0;
    }
    case "serve": {
      // Postgres is the system of record (v21 full cutover): openAppAsync
      // fails closed when no URL is configured or Postgres is unreachable,
      // instead of silently serving from SQLite (there is no SQLite path).
      const app = await openAppAsync({ config });
      const { url } = await app.listen();
      console.log(`Aletheia ProofOS v17 listening on ${url}`);
      const shutdown = async () => {
        await app.close();
        process.exit(0);
      };
      process.on("SIGINT", () => void shutdown());
      process.on("SIGTERM", () => void shutdown());
      return await new Promise<number>(() => {});
    }
    case "worker": {
      const app = await openAppAsync({ config: { ...config, runWorkerInProcess: false }, worker: false });
      console.log("Aletheia worker started (dispatcher + scheduled jobs).");
      let stopped = false;
      process.on("SIGINT", () => (stopped = true));
      process.on("SIGTERM", () => (stopped = true));
      while (!stopped) {
        try {
          await app.tick();
        } catch (error) {
          console.error(JSON.stringify({ level: "error", message: "worker tick failed", error: (error as Error).message }));
        }
        await new Promise((ok) => setTimeout(ok, config.workerIntervalMs));
      }
      await app.close();
      return 0;
    }
    case "keys": {
      const [sub, maybeKeyId] = rest;
      // Key administration must work even when no usable active key exists (for example right after
      // revoking the last one), so it opens the keystore directly rather than the full app.
      const now = new Date().toISOString();
      const ks = KeyStore.openForAdministration(config.keyDir, config.keyPassphrase);
      if (sub === "list") {
        for (const k of ks.list()) console.log(`${k.status.padEnd(8)} ${k.keyId}  from ${k.validFrom}  until ${k.validUntil ?? "-"}  fingerprint ${k.fingerprint}`);
        return 0;
      }
      if (sub === "export-trusted") {
        const out = arg(rest, "--out");
        // Published set must cover the EVENT keystore too (v2 packages
        // carry the event-signed system chain) — see publishedTrustedKeys
        // in crypto/keystore.ts; GET /api/keys/trusted in routes.ts does
        // the same. The file event keystore sits beside the release one
        // (keyDir/matter-events, as in rotate/revoke below); open it for
        // administration only when it exists — never initialize it here
        // (export is read-only).
        const eventDir = join(config.keyDir, "matter-events");
        const eventKs = existsSync(join(eventDir, "keyset.json")) ? KeyStore.openForAdministration(eventDir, config.keyPassphrase) : null;
        // Key-service deployment (KEY_SERVICE_URL set): there is NO file
        // matter-events keystore — the SYSTEM chain is signed by the key
        // service (app.ts hands its signer to the gate), so a trusted set
        // built from the file keystores alone leaves every v2 package's
        // system-chain attestations UNTRUSTED_OR_UNKNOWN_KEY downstream.
        // Resolve the signer exactly as rotate/revoke below do
        // (resolveAsyncEventSigner fails closed when the service is
        // configured but does not answer, and signerFromEnv fails closed
        // when its token/keyId are missing) and merge its PUBLIC keys,
        // read-only: listAsync() is GET /keys only — no private material
        // is ever requested. listAsync() is required, not list():
        // KeyServiceSigner.list() returns a cache that initialize() does
        // not populate, so it would silently contribute zero keys. A
        // listAsync() failure propagates and the export fails loudly
        // rather than publishing an incomplete trusted set. With no key
        // service configured, resolveAsyncEventSigner returns null and
        // the export is exactly the file keystores, as before.
        const asyncSigner = await resolveAsyncEventSigner();
        const serviceKeys = asyncSigner ? await asyncSigner.listAsync() : null;
        const eventLists: KeyMetadata[][] = [];
        if (eventKs) eventLists.push(eventKs.list());
        if (serviceKeys) eventLists.push(serviceKeys);
        // The persisted event-key history (written by the app at Postgres
        // gate attach, crypto/keystore.ts) carries the public metadata of
        // event keys whose signer no longer exists — e.g. a key-service key
        // orphaned by a token reprovisioning. A published set without them
        // leaves historical packages UNTRUSTED_OR_UNKNOWN_KEY downstream,
        // so the history is a publication source too. Read-only; a
        // malformed history file fails the export loudly.
        const historyKeys = readEventKeyHistory(eventKeyHistoryPath(config.keyDir));
        if (historyKeys.length > 0) eventLists.push(historyKeys);
        const eventKeys = eventLists.length > 0 ? { list: (): KeyMetadata[] => eventLists.flat() } : null;
        const data = `${JSON.stringify(publishedTrustedKeys(ks, eventKeys, config.institutionName, now), null, 2)}\n`;
        if (out) {
          writeFileSync(out, data);
          console.log(`Wrote ${out}`);
        } else process.stdout.write(data);
        return 0;
      }
      if (sub === "publish") {
        // F5: emit a root-signed keyset + root fingerprint. The root is
        // offline: with --keyset <file> a statement already signed in the
        // root ceremony (docs/runbooks/root-ceremony.md) is verified and
        // re-emitted; with --root-pkcs11-library the root signer is a
        // PKCS#11 token and the statement is signed here without any root
        // private key touching this host's disk.
        const keysetFile = arg(rest, "--keyset");
        const out = arg(rest, "--out");
        let statement;
        if (keysetFile) {
          statement = JSON.parse(readFileSync(keysetFile, "utf8"));
          const check = verifyKeysetStatement(statement);
          if (!check.valid) throw new Error(`keys publish: keyset statement does not verify (${check.reason})`);
        } else {
          const lib = arg(rest, "--root-pkcs11-library") ?? process.env["ALETHEIA_ROOT_PKCS11_LIBRARY"];
          if (!lib) throw new Error("usage: aletheia keys publish --keyset <signed-keyset.json> | --root-pkcs11-library <lib> --root-key-label <label> [--purpose release|checkpoint|keyset]");
          const purpose = (arg(rest, "--purpose") ?? "release") as "release" | "checkpoint" | "keyset";
          const root = new Pkcs11Signer({ libraryPath: lib, slot: arg(rest, "--root-slot") ?? undefined, keyLabel: arg(rest, "--root-key-label") ?? "aletheia-root", pin: process.env["ALETHEIA_ROOT_PIN"] ?? undefined });
          if (!(await root.initialize(arg(rest, "--root-provider") ?? undefined))) throw new Error("keys publish: root PKCS#11 signer unavailable (token/library/provider check failed — see docs/runbooks/root-ceremony.md step 1)");
          // WP2 (Build 8): when KEY_SERVICE_URL is configured, the
          // key-service public keys are certified in the statement too
          // (with the statement's purpose) — in a key-service deployment
          // the service key is the operative release signer, and a keyset
          // that certifies only the file keys would leave every
          // production signature uncertified. listAsync() is GET /keys
          // only: no private material is ever requested. Fails closed
          // when the service is configured but does not answer.
          const entries = ks.list().filter((k) => k.status === "active").map((k) => entryFor(k, purpose));
          const publishAsyncSigner = await resolveAsyncEventSigner();
          if (publishAsyncSigner) {
            for (const k of await publishAsyncSigner.listAsync()) {
              if (k.status === "active" && !entries.some((e) => e.keyId === k.keyId)) entries.push(entryFor(k, purpose));
            }
          }
          statement = signKeysetStatement(root as unknown as RootSignerLike, { issuer: config.institutionName, issuedAt: now, entries });
        }
        const data = `${JSON.stringify({ keyset: statement, rootFingerprint: statement.rootFingerprint }, null, 2)}\n`;
        if (out) { writeFileSync(out, data); console.log(`Wrote ${out}`); } else process.stdout.write(data);
        console.log(`Root fingerprint: ${statement.rootFingerprint}`);
        console.log("Publish this fingerprint in at least two independent places (docs/KEYS.md).");
        return 0;
      }
      if (sub !== "rotate" && sub !== "revoke") throw new Error("usage: aletheia keys list|rotate|revoke|export-trusted|publish");
      // rotate/revoke append signed system events, so they need the store
      // (Postgres — openStore fails closed with no URL; there is no SQLite
      // path) and the matter-event signer, resolved BEFORE the keystore
      // change so a missing signer fails before anything is mutated (see
      // coordinator integration fix). KEY_SERVICE_URL set: the key service
      // (resolveAsyncEventSigner fails closed when it does not answer).
      // Otherwise the file matter-event keystore, as before.
      const asyncSigner = await resolveAsyncEventSigner();
      const eventKeys = asyncSigner ? null : KeyStore.initialize(join(config.keyDir, "matter-events"), config.keyPassphrase, now).store;
      const { store } = await openStore(config);
      if (eventKeys) store.bindMatterEventSigner(eventKeys);
      try {
        if (process.env["ALETHEIA_PG_AUTO_MIGRATE"] !== "0") {
          await migratePostgres((store as PostgresStore).adapter, join(packageRoot(), "migrations", "pg"), now);
        }
        if (sub === "rotate") {
          const res = ks.rotate(now);
          await store.transaction(async (tx) => {
            await appendEventStore(tx, eventKeys, { scope: SYSTEM_SCOPE, type: "keys.rotated", actor: { kind: "system", userId: null }, occurredAt: now, payload: res }, { asyncSigner });
          });
          console.log(`New active key: ${res.newKeyId}`);
          if (res.retiredKeyId) console.log(`Retired: ${res.retiredKeyId} (private key destroyed; past signatures remain verifiable)`);
          console.log("Publish the updated trusted keys file to verifiers.");
        } else {
          const reason = arg(rest, "--reason");
          if (!maybeKeyId || !reason) throw new Error('usage: aletheia keys revoke <keyId> --reason "..."');
          const meta = ks.revoke(maybeKeyId, reason, now);
          await store.transaction(async (tx) => {
            await appendEventStore(tx, eventKeys, { scope: SYSTEM_SCOPE, type: "keys.revoked", actor: { kind: "system", userId: null }, occurredAt: now, payload: { keyId: meta.keyId, reason } }, { asyncSigner });
          });
          console.log(`Revoked ${meta.keyId}. Verifiers will reject every signature made with it.`);
          if (!ks.list().some((k) => k.status === "active")) console.log("No active key remains: run `aletheia keys rotate` before protected actions can run again.");
        }
      } finally {
        await store.close().catch(() => undefined);
      }
      return 0;
    }
    case "users": {
      const [sub] = rest;
      const app = await openCliApp(config);
      try {
        if (sub === "list") {
          for (const u of await listUsersAsync(app.context)) console.log(`${u.status.padEnd(8)} ${u.email.padEnd(32)} ${u.roles.join(",")}`);
        } else if (sub === "add") {
          const email = arg(rest, "--email");
          const name = arg(rest, "--name");
          const roles = (arg(rest, "--roles") ?? "").split(",").filter(Boolean);
          if (!email || !name || roles.length === 0 || !roles.every(isRole)) throw new Error("usage: aletheia users add --email E --name N --roles caseworker,reviewer");
          const supplied = process.env["ALETHEIA_NEW_USER_PASSWORD"] ?? null;
          const password = supplied ?? generatedPassword();
          const user = await createUserAsync(app.context, { email, displayName: name, roles: roles as Role[], password, passwordChangeRequired: true }, { kind: "system", userId: null });
          console.log(`Created ${user.email} (${user.roles.join(", ")})`);
          if (!supplied) console.log(`Initial password: ${password}   <- shown once`);
          console.log("The user must choose a new password at first sign-in.");
        } else throw new Error("usage: aletheia users list|add");
      } finally {
        await app.close();
      }
      return 0;
    }
    case "pilot-provision": {
      // F14: one logical change-set. The advisor is resolved FIRST, so
      // the Aletheia AI (Anthropic-backed) choice with no key source fails
      // closed before any app/database is opened — no half-provisioned
      // instance. The key value is never printed or recorded.
      const institution = rest.find((a) => !a.startsWith("--") && a !== arg(rest, "--advisor"));
      if (!institution) throw new Error('usage: aletheia pilot-provision <institution> [--advisor template|aletheia-ai]');
      const advisorRaw = arg(rest, "--advisor") ?? "template";
      if (advisorRaw !== "template" && advisorRaw !== "aletheia-ai" && advisorRaw !== "anthropic") throw new Error("usage: --advisor template|aletheia-ai (Aletheia AI (Anthropic-backed))");
      const choice: PilotAdvisorChoice = advisorRaw === "template" ? "template" : "anthropic";
      const advisor = resolvePilotAdvisor(choice, process.env);
      const plan = buildPilotProvisionPlan(institution, advisor);
      const app = await openCliApp(config);
      try {
        const result = await provisionPilotInstanceAsync(app.context, plan, new Date());
        const recordPath = writePilotProvisionRecord(join(config.dataDir, "pilots"), result);
        console.log(`Pilot instance provisioned for ${plan.institution}`);
        console.log(`Tenant:              ${plan.tenantId}`);
        console.log(`Database:            ${plan.databaseName} (planned name); connected database: ${result.record.connectedDatabase.kind} — ${result.record.connectedDatabase.name} (as recorded)`);
        console.log(`Keys:                ${plan.keyDirName}; ${plan.keyService}`);
        console.log(`Live signing key:    ${result.record.liveSigningKey.keyId} — fingerprint ${result.record.liveSigningKey.fingerprint} (as recorded)`);
        console.log(`Advisor:             ${advisor.advisorLabel}${advisor.configurationName ? ` — configuration: ${advisor.configurationName}` : " — standard configuration"}${advisor.keySourceKind ? ` (key source: ${advisor.keySourceKind})` : ""}`);
        console.log(`Provisioning record: ${recordPath}`);
        console.log("Accounts (single-use enrolment invite links — shown once; each person sets their own password; reviewers must enrol MFA — TOTP minimum, passkey preferred):");
        for (const inv of result.invites) console.log(`  ${inv.email.padEnd(44)} ${inv.roles.join(",").padEnd(12)} ${config.publicUrl}/#/enrol?token=${inv.token}  (expires ${inv.expiresAt})`);
        console.log(`Seed matters:        ${result.matterReferences.join(", ")} (the same 3 synthetic matters as the public demo)`);
        console.log(`Lifetime:            ${plan.lifetime}; then ${plan.endOfLife}. No shared passwords were created.`);
        return 0;
      } finally {
        await app.close();
      }
    }
    case "seed-demo": {
      // v22 (audit D15): demo seeding creates accounts with printed
      // passwords and must never run against a production deployment.
      // Refuse when NODE_ENV=production unless the operator explicitly
      // opts in on a disposable demo deployment.
      if (process.env["NODE_ENV"] === "production" && process.env["ALETHEIA_ALLOW_DEMO_SEED"] !== "1") {
        console.error("seed-demo: refusing to seed demo data in production (NODE_ENV=production). Set ALETHEIA_ALLOW_DEMO_SEED=1 only on a disposable demo deployment to override.");
        return 1;
      }
      const app = await openCliApp(config);
      const supplied = process.env["ALETHEIA_DEMO_PASSWORD"] ?? null;
      try {
        // One canonical account per role (administrator@, caseworker@,
        // reviewer@, auditor@) so every role the console offers can be
        // signed in on the public demo with the shared password, PLUS the
        // reviewer1/reviewer2 pair: the guided journey's two-reviewer
        // flows need two distinct reviewer accounts, and the public site
        // names reviewer1. Do not "deduplicate" reviewer@ against
        // reviewer1/reviewer2 — they serve different purposes. (Before
        // this change the seed created no admin-role account at all and
        // no reviewer@ account, so those two sign-ins were rejected as
        // INVALID_CREDENTIALS — the accounts did not exist.)
        const people: [string, string, Role[]][] = [
          ["caseworker@demo.invalid", "Casey Caseworker (demo)", ["caseworker"]],
          ["reviewer@demo.invalid", "Rowan Reviewer (demo)", ["reviewer"]],
          ["reviewer1@demo.invalid", "Riley Reviewer (demo)", ["reviewer"]],
          ["reviewer2@demo.invalid", "Robin Reviewer (demo)", ["reviewer"]],
          ["auditor@demo.invalid", "Avery Auditor (demo)", ["auditor"]],
          ["administrator@demo.invalid", "Alex Administrator (demo)", ["admin"]],
        ];
        const caseworker = { id: "" };
        // The caseworker's id whether the account was created by this
        // run or already stood: the retention worked example below is
        // seeded against it either way (ensure-semantics), while the
        // matters stay gated on `caseworker.id` — a re-run must not
        // duplicate them.
        let caseworkerId = "";
        for (const [email, name, roles] of people) {
          const existingUser = await loadUserByEmailAsync(app.context, email);
          if (existingUser) {
            if (roles.includes("caseworker")) caseworkerId = existingUser.id;
            console.log(`exists   ${email}`);
            continue;
          }
          const password = supplied ?? generatedPassword();
          // Demonstration accounts keep their printed password so a demo can start at once.
          const u = await createUserAsync(app.context, { email, displayName: name, roles, password, passwordChangeRequired: false }, { kind: "system", userId: null });
          if (roles.includes("caseworker")) {
            caseworker.id = u.id;
            caseworkerId = u.id;
          }
          console.log(`created  ${email.padEnd(28)} ${roles.join(",").padEnd(12)} ${supplied ? "(password from ALETHEIA_DEMO_PASSWORD)" : `password: ${password}`}`);
        }
        if (caseworker.id) {
          const synthetic = [
            {
              title: "SYNTHETIC: Notice to quit — habitability dispute",
              category: "housing" as const,
              clientName: "Jordan Example",
              description:
                "SYNTHETIC DEMONSTRATION RECORD. Tenant received a 14-day notice after reporting no heat for three weeks. Lease and repair requests on file. Client phone 555-201-3344.",
            },
            {
              title: "SYNTHETIC: SNAP benefits reduction",
              category: "public_benefits" as const,
              clientName: "Taylor Sample",
              description: "SYNTHETIC DEMONSTRATION RECORD. Household benefits reduced after a reported income change that the client disputes.",
            },
            {
              title: "SYNTHETIC: Professional licensing — accommodation decision",
              category: "licensing" as const,
              clientName: "Alexandra Fictional",
              description: "SYNTHETIC DEMONSTRATION RECORD. Fictional applicant Alexandra Fictional asked the fictional Meridian State Board of Professional Licensing for extra time on its licensing examination, supported by a fictional evaluation summary (processing speed at the 2nd percentile). The board's staff must send her a written decision letter. Applicant phone 555-014-2287 (fictional).",
            },
            {
              title: "SYNTHETIC: Credit dispute — identity-theft account block",
              category: "consumer" as const,
              clientName: "Jamie Example",
              description:
                "SYNTHETIC DEMONSTRATION RECORD. Fictional consumer Jamie Example disputes a charged-off revolving account (fictional balance $1,840, account ending 4021) reported by the fictional Harborline Card Services to the fictional Continental Credit Reporting bureau; the consumer states the account is not theirs and has filed a fictional identity-theft report (fictional reference IT-2026-0117). Dispute letter, identity-theft report and identity-verification summary are on file. Staff must decide whether to release the block-request packet to the bureau: the dispute letter, the identity-theft report and the verification summary go out; the consumer's full identity document stays withheld. Consumer phone 555-013-4471 (fictional).",
              draftRelease: {
                recipientName: "Continental Credit Reporting (fictional)",
                recipientAddress: "Fictional bureau address on file",
                released: ["Dispute letter", "Identity-theft report (fictional reference IT-2026-0117)", "Identity-verification summary"],
                withheld: ["Consumer's full identity document"],
              },
            },
            {
              title: "SYNTHETIC: Hotel billing dispute — folio and chargeback",
              category: "consumer" as const,
              clientName: "Quinn Fictional",
              description:
                "SYNTHETIC DEMONSTRATION RECORD. Fictional guest Quinn Fictional disputes a folio from the fictional Harborview Grand Hotel: a two-night stay billed at $612.48, of which $238.00 is disputed — a minibar charge and a parking fee the guest states were never incurred, and one night billed at a higher rate than the confirmed reservation. The card network has opened a chargeback inquiry. Folio, reservation confirmation, registration record and door-lock log summary are on file. Staff must decide what documentation to release to the guest and the card network: the folio, the reservation confirmation and the lock-log summary go out; other guests' records and internal security notes stay withheld. Guest phone 555-017-9023 (fictional).",
              draftRelease: {
                recipientName: "Card network chargeback inquiry (fictional)",
                recipientAddress: "Fictional card network address on file",
                released: ["Folio", "Reservation confirmation", "Door-lock log summary"],
                withheld: ["Other guests' records", "Internal security notes"],
              },
            },
            {
              title: "SYNTHETIC: Workers' compensation dispute — claim documentation release",
              category: "employment" as const,
              clientName: "Jesse Sample",
              description:
                "SYNTHETIC DEMONSTRATION RECORD. Fictional warehouse worker Jesse Sample disputes the denial of a workers' compensation claim for a back injury reported during a shift at the fictional Northgate Logistics depot; the fictional claims administrator, Cascade Mutual Assurance, denied the claim as not work-related. Incident report, shift roster, supervisor statement and treating-clinic visit summary are on file. Staff must decide what records to release to the insurer and to the employee: the incident report, the roster and the clinic summary go out; coworkers' medical details and the employee's unrelated prior records stay withheld. Employee phone 555-012-6650 (fictional).",
              draftRelease: {
                recipientName: "Cascade Mutual Assurance (fictional)",
                recipientAddress: "Fictional claims administrator address on file",
                released: ["Incident report", "Shift roster", "Treating-clinic visit summary"],
                withheld: ["Coworkers' medical details", "Employee's unrelated prior records"],
              },
            },
          ];
          for (const m of synthetic) {
            const { draftRelease, ...matterInput } = m as typeof m & {
              draftRelease?: { recipientName: string; recipientAddress: string; released: string[]; withheld: string[] };
            };
            const matter = await createMatterAsync(app.context, { ...matterInput, isSynthetic: true }, { kind: "user", userId: caseworker.id });
            console.log(`matter   ${matter.reference}  ${matter.title}`);
            if (draftRelease) {
              const action = await createActionAsync(
                app.context,
                matter.id,
                {
                  type: "release_records_to_third_party",
                  title: `Draft release packet — ${matter.title.replace(/^SYNTHETIC: /, "")}`,
                  recipient: { kind: "third_party", name: draftRelease.recipientName, address: draftRelease.recipientAddress },
                  content:
                    `SYNTHETIC DRAFT — not sent. Release packet for ${draftRelease.recipientName}.\n\nReleased records:\n${draftRelease.released.map((r) => `- ${r}`).join("\n")}\n\nWithheld records (not included):\n${draftRelease.withheld.map((r) => `- ${r}`).join("\n")}`,
                  recommendationId: null,
                },
                { kind: "user", userId: caseworker.id },
              );
              console.log(`action   ${action.id}  draft release packet for ${matter.reference}`);
            }
          }
        }
        if (caseworkerId) {
          // The guided tour's worked example (five-minute tour, Steps
          // 2 and 5): the seven-year retention policy and the purge
          // executed at year three, recorded in the Integrity Graph
          // exactly as the console's attribute guidance describes —
          // the retention term and the approval requirement as
          // structured attributes on the policy, the disposal facts
          // on the execution — so AOCA's retention rule fires on it.
          // Until this was seeded, the records existed nowhere in the
          // demo's data and Step 2 stopped with "the worked example
          // was not found" (judge-critique Finding 2, 2027-01-01).
          // Ensure-semantics, like the grievance import: a re-run of
          // seed-demo on a deployment that already carries the
          // accounts completes the example instead of duplicating it.
          const { createNode, createEdge, getNode, listEdges } = await import("./domain/integrity-graph.js");
          const store = app.context.store;
          const tenantRow = await store.get<{ tenant_id: string }>(
            "SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id LIMIT 1",
            caseworkerId,
          );
          const tenantId = tenantRow?.tenant_id ?? "default";
          const nowIso = new Date().toISOString();
          const ensureNode = async (nodeKey: string, kind: string, title: string, attributes: Record<string, unknown>): Promise<void> => {
            if (await getNode(store, tenantId, nodeKey)) {
              console.log(`exists   graph ${nodeKey}`);
              return;
            }
            await createNode(store, {
              tenantId,
              nodeKey,
              kind,
              matterId: null,
              title,
              summary: null,
              attributes,
              sensitivity: "internal",
              sourceRef: "demo-seed",
              createdBy: caseworkerId,
              nowIso,
            });
            console.log(`graph    ${nodeKey}`);
          };
          const ensureEdge = async (edgeType: string, fromNodeKey: string, toNodeKey: string): Promise<void> => {
            const existing = await listEdges(store, tenantId, fromNodeKey, { edgeType, direction: "out" });
            if (existing.some((e) => e.toNodeKey === toNodeKey)) {
              console.log(`exists   graph ${edgeType} ${fromNodeKey} -> ${toNodeKey}`);
              return;
            }
            await createEdge(store, {
              tenantId,
              edgeType,
              fromNodeKey,
              toNodeKey,
              evidence: ["proof:retention-pkt"],
              createdBy: caseworkerId,
              nowIso,
            });
            console.log(`graph    ${edgeType} ${fromNodeKey} -> ${toNodeKey}`);
          };
          await ensureNode("proof:retention-pkt", "proof", "Proof packet (synthetic)", {});
          await ensureNode("policy:retention", "policy", "Case records are retained for seven years", {
            requiredApprovals: 1,
            requiredRoles: ["records-administrator"],
            retentionYears: 7,
          });
          await ensureNode("records-administrator", "role", "Records Administrator", {});
          await ensureNode("actor:records-admin", "actor", "Riley Records (synthetic)", {});
          await ensureNode("execution:purge-at-year-3", "execution", "Records purge executed at year 3 (synthetic)", {
            disposal: true,
            recordCreatedAt: "2020-01-01",
            executedAt: "2023-01-01",
          });
          await ensureEdge("assigned_to", "actor:records-admin", "records-administrator");
          await ensureEdge("governs", "policy:retention", "execution:purge-at-year-3");
          await ensureEdge("approved_by", "execution:purge-at-year-3", "actor:records-admin");
        }
        console.log("All demo records are flagged as synthetic and labelled as such in the interface and in evidence exports.");
      } finally {
        await app.close();
      }
      return 0;
    }
    case "seed-financial-demo": {
      // Section 10: the synthetic financial dataset, loaded through
      // the same loader as the import route (one materialization
      // path). Same production guard as seed-demo.
      if (process.env["NODE_ENV"] === "production" && process.env["ALETHEIA_ALLOW_DEMO_SEED"] !== "1") {
        console.error("seed-financial-demo: refusing to seed demo data in production (NODE_ENV=production). Set ALETHEIA_ALLOW_DEMO_SEED=1 only on a disposable demo deployment to override.");
        return 1;
      }
      const splitRaw = arg(rest, "--split") ?? "development";
      if (splitRaw !== "development" && splitRaw !== "evaluation" && splitRaw !== "outcome") {
        console.error("seed-financial-demo: --split must be development, evaluation, or outcome.");
        return 1;
      }
      const seed = Number(arg(rest, "--seed") ?? "1");
      const recordCount = Number(arg(rest, "--records") ?? "10000");
      if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isSafeInteger(recordCount) || recordCount < 1 || recordCount > 10000) {
        console.error("seed-financial-demo: --seed must be a non-negative integer and --records an integer from 1 to 10000.");
        return 1;
      }
      const app = await openCliApp(config);
      try {
        const dataset = generateFinancialDataset({ split: splitRaw as FinancialSplit, seed, recordCount });
        const owner =
          (await loadUserByEmailAsync(app.context, "caseworker@demo.invalid")) ??
          (await app.context.store.get<{ id: string }>("SELECT id FROM users ORDER BY created_at LIMIT 1"));
        if (!owner) {
          console.error("seed-financial-demo: no user exists to own the scenario matter; run seed-demo or init first.");
          return 1;
        }
        const tenantRow = await app.context.store.get<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id LIMIT 1", owner.id);
        const tenantId = tenantRow?.tenant_id ?? "default";
        const existing = await getFinancialDatasetByIdentity(app.context.store, tenantId, {
          split: dataset.split,
          generatorVersion: dataset.generatorVersion,
          seed: dataset.seed,
        });
        if (existing) {
          console.log(`exists   dataset ${existing.id} (${existing.split}, seed ${existing.seed}) — loading the same identity twice is refused.`);
          return 0;
        }
        const outcomeFor = arg(rest, "--outcome-for");
        let matterId: string | null = null;
        if (outcomeFor) {
          const { getFinancialDataset } = await import("./domain/financial-import.js");
          const pre = await getFinancialDataset(app.context.store, tenantId, outcomeFor);
          if (!pre) {
            console.error(`seed-financial-demo: outcome target dataset ${outcomeFor} not found.`);
            return 1;
          }
          matterId = pre.matterId;
        } else {
          const matter = await createMatterAsync(
            app.context,
            {
              title: "SYNTHETIC: Alder Creek Community Bank — transaction compliance review",
              category: "other",
              clientName: "Alder Creek Community Bank (fictional)",
              description:
                "SYNTHETIC DEMONSTRATION RECORD. Fictional institution Alder Creek Community Bank; a synthetic transaction dataset is reviewed against the dual-approval policies in force. All data is synthetic; no real customer information.",
              isSynthetic: true,
            },
            { kind: "user", userId: owner.id },
          );
          matterId = matter.id;
          console.log(`matter   ${matter.reference}  ${matter.title}`);
        }
        const result = await importFinancialDataset(app.context.store, {
          tenantId,
          createdBy: owner.id,
          nowIso: new Date().toISOString(),
          dataset,
          matterId,
          outcomeForDatasetId: outcomeFor ?? null,
          executionOrderId: arg(rest, "--execution-order") ?? null,
        });
        console.log(`dataset  ${result.dataset.id}  split=${result.dataset.split} seed=${result.dataset.seed} records=${result.dataset.recordCount}`);
        console.log(`hash     ${result.dataset.datasetHash}`);
        console.log("All financial demo records are synthetic and labelled as such.");
      } finally {
        await app.close();
      }
      return 0;
    }
    case "seed-grievance-demo": {
      // GS-1 (the Golden Scenario): the synthetic Pacific Crest
      // grievance, seeded through the same orchestration as the
      // import route (one materialization path). Same production
      // guard as seed-demo.
      if (process.env["NODE_ENV"] === "production" && process.env["ALETHEIA_ALLOW_DEMO_SEED"] !== "1") {
        console.error("seed-grievance-demo: refusing to seed demo data in production (NODE_ENV=production). Set ALETHEIA_ALLOW_DEMO_SEED=1 only on a disposable demo deployment to override.");
        return 1;
      }
      const splitRaw = arg(rest, "--split") ?? "development";
      if (splitRaw !== "development" && splitRaw !== "evaluation") {
        console.error("seed-grievance-demo: --split must be development or evaluation.");
        return 1;
      }
      const seed = Number(arg(rest, "--seed") ?? "1");
      if (!Number.isSafeInteger(seed) || seed < 0) {
        console.error("seed-grievance-demo: --seed must be a non-negative integer.");
        return 1;
      }
      const app = await openCliApp(config);
      try {
        const { generateGrievanceDataset } = await import("./domain/grievance-dataset.js");
        const { seedGrievanceScenario, getGrievanceDatasetByIdentity } = await import("./domain/grievance-import.js");
        const dataset = generateGrievanceDataset({ split: splitRaw as "development" | "evaluation", seed });
        const owner =
          (await loadUserByEmailAsync(app.context, "caseworker@demo.invalid")) ??
          (await app.context.store.get<{ id: string }>("SELECT id FROM users ORDER BY created_at LIMIT 1"));
        if (!owner) {
          console.error("seed-grievance-demo: no user exists to own the scenario matter; run seed-demo or init first.");
          return 1;
        }
        const tenantRow = await app.context.store.get<{ tenant_id: string }>("SELECT tenant_id FROM user_tenants WHERE user_id = ? ORDER BY tenant_id LIMIT 1", owner.id);
        const tenantId = tenantRow?.tenant_id ?? "default";
        const existing = await getGrievanceDatasetByIdentity(app.context.store, tenantId, {
          split: dataset.split,
          generatorVersion: dataset.generatorVersion,
          seed: dataset.seed,
        });
        if (existing) {
          console.log(`exists   dataset ${existing.id} (${existing.split}, seed ${existing.seed}) — loading the same identity twice is refused.`);
          return 0;
        }
        // The orchestration's user parameter is the session-user
        // shape; the CLI's loaded owner carries the fields the seed
        // actually reads (id, displayName, roles).
        const fullOwner = await loadUserByEmailAsync(app.context, "caseworker@demo.invalid");
        const user = (fullOwner ?? owner) as unknown as import("./auth/users.js").SessionUser;
        // Finalization is injected from the route module: named-
        // finalizer exclusivity (B2) reserves the matter finalizer
        // to it, so the CLI reaches it through its exported wrapper.
        const { finalizeSeededHistoricalMatter } = await import("./routes.js");
        const result = await seedGrievanceScenario(app.context, {
          tenantId,
          user,
          dataset,
          nowIso: new Date().toISOString(),
          finalizeHistorical: (matterId) => finalizeSeededHistoricalMatter(app.context, matterId, user.id),
        });
        console.log(`matter   ${result.matterId}  (scenario) / ${result.historicalMatterId} (prior decision)`);
        console.log(`dataset  ${result.dataset.id}  split=${result.dataset.split} seed=${result.dataset.seed}`);
        console.log(`hash     ${result.dataset.datasetHash}`);
        console.log("All Golden Scenario records are synthetic and labelled as such.");
      } finally {
        await app.close();
      }
      return 0;
    }
    case "verify-chains": {
      // v22 (D2): verify-chains used to recompute unkeyed hashes only, so a
      // chain rebuilt by someone with database write access passed. It now
      // requires a valid attestation for every non-legacy event
      // (verifyAuthenticatedChain) and anchors each matter chain's head to
      // the latest signed ledger record when one exists: the sealed head
      // must still be in the chain. A scope with no ledger record yet (or
      // the system scope, which no ledger record covers) is reported ok
      // with an explicit "(head unanchored ...)" note rather than failing
      // a fresh deployment.
      const app = await openCliApp(config);
      let bad = 0;
      try {
        // Event keys live in the file keystore bound to the store — except
        // in a key-service deployment (KEY_SERVICE_URL set), where by
        // design no file matter-event key is loaded at all (buildApp) and
        // the gate holds the async signer instead: attachPostgresGate
        // populates its key list (listAsync) precisely so chain
        // verification can trust it. Fall back to the gate's signer
        // there; without either, fail closed as before.
        const eventKeys = app.context.store.eventKeys ?? app.context.pgGate?.keys.eventKeys ?? null;
        if (!eventKeys) {
          console.error("verify-chains: no event signing keys configured — cannot authenticate chains");
          return 1;
        }
        const trusted = eventKeys.list();
        for (const scope of await listScopesAsync(app.context.store)) {
          const events = await listEventsAsync(app.context.store, scope);
          const rows = await app.context.store.all<{ seq: number; envelope_json: string }>(
            "SELECT seq, envelope_json FROM event_attestations WHERE scope = ? ORDER BY seq",
            scope,
          );
          const attestations = new Map<number, Envelope<EventAttestation>>();
          for (const row of rows) {
            try {
              attestations.set(Number(row.seq), JSON.parse(row.envelope_json) as Envelope<EventAttestation>);
            } catch {
              // Unparseable envelope: leave the seq unattested; the pure
              // check reports it as a missing/bad attestation.
            }
          }
          const result = verifyAuthenticatedChain(events, attestations, trusted, scope);
          let anchorError: string | null = null;
          let anchorNote = "";
          if (scope.startsWith("matter:")) {
            const matterId = scope.slice("matter:".length);
            const rec = await app.context.store.get<{ envelope_json: string }>(
              "SELECT envelope_json FROM ledger_records WHERE matter_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
              matterId,
            );
            if (!rec) {
              anchorNote = " (head unanchored: no signed ledger record yet)";
            } else {
              let env: Envelope<MatterLedgerRecord> | null = null;
              try {
                env = JSON.parse(rec.envelope_json) as Envelope<MatterLedgerRecord>;
              } catch {
                anchorError = "latest ledger record is unparseable";
              }
              if (env) {
                const head = env.payload?.chainHead;
                const sealed = head ? events.find((e) => e.seq === head.seq) : undefined;
                if (!verifyEnvelope(env, trusted).valid) anchorError = "latest ledger record signature is invalid";
                else if (!head || head.scope !== scope || !sealed || sealed.eventHash !== head.eventHash) anchorError = "ledger anchor mismatch: the sealed head is no longer in the chain";
                else anchorNote = ` (anchored to ledger ${env.payload.ledgerRecordId} @ seq ${head.seq})`;
              }
            }
          } else {
            anchorNote = " (head unanchored: no signed manifest yet)";
          }
          const ok = result.valid && anchorError === null;
          if (!ok) bad += 1;
          const detail = !result.valid ? `  ${result.errors[0]?.message ?? "invalid"}` : anchorError ? `  ${anchorError}` : "";
          console.log(`${ok ? "ok     " : "INVALID"} ${scope}  seq=${result.head.seq} attested=${result.attestedCount}/${events.length - result.legacyCount}${anchorNote}${detail}`);
        }
      } finally {
        await app.close();
      }
      return bad === 0 ? 0 : 1;
    }
    case "backup": {
      const [target] = rest;
      if (!target) throw new Error("usage: aletheia backup <file>");
      // VACUUM INTO is SQLite-only, and the server must never spawn
      // pg_dump (the security lint forbids child_process in src/server
      // outside the PKCS#11 provider). Postgres is the system of record
      // (v21 full cutover — the SQLite backup branch was deleted with it),
      // so fail closed with the exact command instead of producing a
      // backup that silently misses every domain row.
      throw new Error(
        `Postgres is the system of record, so this command cannot back it up with VACUUM INTO. ` +
          `Run pg_dump as a privileged role — the migrator (ALETHEIA_POSTGRES_MIGRATOR_URL) or a superuser — e.g. ` +
          `pg_dump "$ALETHEIA_POSTGRES_MIGRATOR_URL" -Fc -f ${target} ` +
          `(see docs/runbooks/restore.md for the PITR procedure). pg_dump as the app role (ALETHEIA_POSTGRES_URL) ` +
          `fails closed on the row-level security policies (migration 011), and the app role cannot disable them. Back up ${config.keyDir} separately and store it encrypted.`,
      );
    }
    case "analysis": {
      const [sub] = rest;
      if (sub !== "check") throw new Error("usage: aletheia analysis check --matter <id>");
      const matterId = arg(rest, "--matter");
      if (!matterId) throw new Error("usage: aletheia analysis check --matter <id>");
      const app = await openCliApp(config);
      try {
        const report = await legalAnalysisCheckAsync(app.context.store, matterId);
        for (const line of report.lines) console.log(line);
      } finally {
        await app.close();
      }
      return 0;
    }
    case "routes": {
      for (const r of buildRouter().list()) console.log(`${r.method.padEnd(6)} ${r.path.padEnd(58)} ${r.access}`);
      return 0;
    }
    case "reveal": {
      // RFC-071 — holder-side reveal generation. A local operation on the
      // holder's own package file: no database is opened, no gate is
      // involved, and nothing's state changes. A reveal discloses exactly
      // one entry; the notice below is printed before generation so the
      // disclosure decision is made with its scope in view.
      const need = (value: string | null, flag: string): string => {
        if (!value) throw new Error(`usage: aletheia reveal --package <package.json> --entry <entryId> --out <reveal.json> — ${flag} is required`);
        return value;
      };
      const packagePath = need(arg(rest, "--package"), "--package");
      const entryRef = need(arg(rest, "--entry"), "--entry");
      const outPath = need(arg(rest, "--out"), "--out");
      const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as {
        manifest: { payload: { entries: { collection: string; id: string; sha256: string }[]; generatedBy: string } };
        records: Record<string, unknown[]>;
        saltedCommitments?: { alg: string; salt: string; hash: string; length: number }[];
      };
      const collectionArg = arg(rest, "--collection");
      const matches = pkg.manifest.payload.entries.filter((e) => e.id === entryRef && (collectionArg === null || e.collection === collectionArg));
      if (matches.length !== 1) {
        throw new Error(
          matches.length === 0
            ? `reveal: entry ${entryRef} is not in the package manifest`
            : `reveal: entry id ${entryRef} appears in ${matches.length} collections — name one with --collection`,
        );
      }
      const entry = matches[0]!;
      let content: unknown = null;
      const contentFile = arg(rest, "--content-file");
      if (contentFile) content = JSON.parse(readFileSync(contentFile, "utf8")) as unknown;
      let commitment: { alg: string; salt: string; hash: string; length: number } | null = null;
      const commitmentHash = arg(rest, "--commitment");
      if (commitmentHash) {
        commitment = (pkg.saltedCommitments ?? []).find((c) => c.hash === commitmentHash) ?? null;
        if (!commitment) throw new Error(`reveal: no salted commitment with hash ${commitmentHash} is recorded in the package`);
      }
      let salt: string | null = null;
      const saltFile = arg(rest, "--salt-file");
      if (saltFile) {
        const raw = readFileSync(saltFile, "utf8").trim();
        try {
          const parsed = JSON.parse(raw) as { salt?: string };
          salt = typeof parsed.salt === "string" ? parsed.salt : raw;
        } catch {
          salt = raw;
        }
      }
      if (!commitment && content === null) {
        const rec = (pkg.records[entry.collection] ?? []).find((rec) => sha256Hex(canonicalize(rec)) === entry.sha256);
        if (!rec) throw new Error("reveal: the entry's content is not in this package (a hashes-only export?) — supply it with --content-file");
        content = rec;
      }
      console.error(
        `Selective disclosure: this reveal will show the single entry ${entry.collection}:${entry.id} from package ${packagePath}, ` +
          `prove it belongs to that sealed package, and show nothing about the other entries beyond what the package already commits to publicly. ` +
          `Generating it is a disclosure decision.`,
      );
      const reveal = buildReveal({
        pkg,
        collection: entry.collection,
        entryId: entry.id,
        content,
        ...(commitment ? { commitment } : {}),
        ...(salt ? { salt } : {}),
        revealedBy: arg(rest, "--by") ?? pkg.manifest.payload.generatedBy,
        nowIso: new Date().toISOString(),
      });
      writeFileSync(outPath, `${JSON.stringify(reveal, null, 2)}\n`, "utf8");
      console.log(`Reveal for entry ${entry.collection}:${entry.id} written to ${outPath}`);
      return 0;
    }
    case "findings": {
      // RFC-069 — Verifier Finding Register. Operator-side only: a JSON
      // file (--register <path>, else ALETHEIA_FINDINGS_FILE, else
      // <dataDir>/findings-register.json); no database is touched. The
      // register is not a gate input — no state of it affects any release.
      const registerPath = arg(rest, "--register") ?? process.env["ALETHEIA_FINDINGS_FILE"] ?? join(config.dataDir, "findings-register.json");
      const load = (): FindingRegister => (existsSync(registerPath) ? parseRegister(readFileSync(registerPath, "utf8")) : createRegister());
      const save = (reg: FindingRegister): void => writeFileSync(registerPath, `${serializeRegister(reg)}\n`, "utf8");
      const [sub, targetId] = rest;
      const now = new Date().toISOString();
      const need = (value: string | null, flag: string): string => {
        if (!value) throw new Error(`usage: aletheia findings ${sub ?? ""} — ${flag} <value> is required`);
        return value;
      };
      const subjects = rest.filter((a, i) => rest[i - 1] === "--subject");
      switch (sub) {
        case "file": {
          const reg = load();
          const finding = fileFinding(reg, {
            findingId: `finding_${randomUUID().replaceAll("-", "")}`,
            tenantId: arg(rest, "--tenant"),
            raisedBy: { kind: need(arg(rest, "--kind"), "--kind") as "verifier_run" | "external_review" | "operator", ref: need(arg(rest, "--ref"), "--ref") },
            subjectRefs: subjects.length > 0 ? subjects : [need(arg(rest, "--subject"), "--subject")],
            observed: need(arg(rest, "--observed"), "--observed"),
            expected: need(arg(rest, "--expected"), "--expected"),
            severityProposed: need(arg(rest, "--severity"), "--severity"),
            actor: need(arg(rest, "--actor"), "--actor"),
            at: now,
          });
          save(reg);
          console.log(JSON.stringify(finding, null, 2));
          return 0;
        }
        case "list": {
          const status = arg(rest, "--status");
          const subject = arg(rest, "--subject");
          const exported = exportRegister(load()).filter(
            (f) => (status === null || f.status === status) && (subject === null || f.subjectRefs.includes(subject)),
          );
          console.log(JSON.stringify(exported, null, 2));
          return 0;
        }
        case "ack": {
          const reg = load();
          const finding = acknowledgeFinding(reg, need(targetId ?? null, "<findingId>"), { actor: need(arg(rest, "--actor"), "--actor"), at: now });
          save(reg);
          console.log(JSON.stringify(finding, null, 2));
          return 0;
        }
        case "confirm-severity": {
          const reg = load();
          const finding = confirmSeverity(reg, need(targetId ?? null, "<findingId>"), { actor: need(arg(rest, "--actor"), "--actor"), at: now, severity: need(arg(rest, "--severity"), "--severity") });
          save(reg);
          console.log(JSON.stringify(finding, null, 2));
          return 0;
        }
        case "resolve": {
          const reg = load();
          const finding = resolveFinding(reg, need(targetId ?? null, "<findingId>"), { actor: need(arg(rest, "--actor"), "--actor"), at: now, fixRef: need(arg(rest, "--fix"), "--fix") });
          save(reg);
          console.log(JSON.stringify(finding, null, 2));
          return 0;
        }
        case "accept": {
          const reg = load();
          const finding = acceptFinding(reg, need(targetId ?? null, "<findingId>"), { actor: need(arg(rest, "--actor"), "--actor"), at: now, rationale: need(arg(rest, "--rationale"), "--rationale") });
          save(reg);
          console.log(JSON.stringify(finding, null, 2));
          return 0;
        }
        case "export": {
          console.log(JSON.stringify(exportRegister(load()), null, 2));
          return 0;
        }
        default:
          console.error("usage: aletheia findings file|list|ack|confirm-severity|resolve|accept|export [--register <path>]");
          return 2;
      }
    }
    default:
      console.error("usage: aletheia init|serve|worker|keys|users|pilot-provision|seed-demo|seed-financial-demo|seed-grievance-demo|verify-chains|backup|routes|reveal|findings|analysis");
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
