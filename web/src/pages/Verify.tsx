import { useEffect, useState } from "react";
import { ApiError, download, get } from "../api";
import { EvidenceJsonError, decodeEvidenceBytes, parseEvidenceJson, verifyPackage } from "../../../core/verify-core.js";
import type { VerifyCheck, VerifyReport } from "../types";
import { Notice } from "../ui";
import { LanguageSwitcher, t as translate, useLang } from "../i18n";

/**
 * Run the browser verifier over a package object already in memory.
 * Exported for the guided demo's Independent Verification segment,
 * which exports a live package and checks it in the browser; the
 * core/verify-core.js import itself stays in this file, the only
 * client file the module-boundary rules allow to hold it
 * (.dependency-cruiser.cjs, client-verify-exception-scope).
 */
export async function verifyPackageObject(input: unknown, trustedKeys: unknown): Promise<VerifyReport> {
  return verifyPackage(input, { trustedKeys });
}

async function readJsonFile(file: File): Promise<unknown> {
  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new Error(translate("verify.couldNotRead", undefined, { name: file.name }));
  }
  try {
    // Strict decoding and parsing: invalid UTF-8, duplicate member names or non-integer numbers make a
    // package ambiguous, so it is invalid.
    return parseEvidenceJson(decodeEvidenceBytes(bytes));
  } catch (error) {
    throw new Error(error instanceof EvidenceJsonError ? translate("verify.notValidJson", undefined, { name: file.name, error: error.message }) : translate("verify.notJson", undefined, { name: file.name }));
  }
}

/** The report's checks, reduced to the distinct claims a reviewer must not conflate:
 * signature validity, signer trust, integrity, replay and independent anchoring
 * are separate facts. A package can pass one and fail another. */
function VerifyStatuses({ report }: { report: VerifyReport }): React.JSX.Element {
  const { t } = useLang();
  const byId = new Map<string, VerifyCheck[]>();
  for (const c of report.checks) byId.set(c.id, [...(byId.get(c.id) ?? []), c]);
  const hasError = (...ids: string[]): boolean => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "error"));
  const hasPass = (...ids: string[]): boolean => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "info"));
  const hasWarn = (...ids: string[]): boolean => ids.some((id) => (byId.get(id) ?? []).some((c) => c.severity === "warning"));
  const hasAny = (...ids: string[]): boolean => ids.some((id) => byId.has(id));
  const incomplete = hasError("verifier.exception");

  type Tone = "pass" | "block" | "neutral";
  const rows: { label: string; tone: Tone; text: string }[] = [];
  // Signature: the manifest's own signature, and every signed record's.
  if (hasError("manifest.signature", "signatures")) rows.push({ label: t("verify.statusSignature"), tone: "block", text: t("verify.signatureInvalid") });
  else if (hasPass("manifest.signature", "signatures")) rows.push({ label: t("verify.statusSignature"), tone: "pass", text: t("verify.signatureValid") });
  else rows.push({ label: t("verify.statusSignature"), tone: "neutral", text: t("verify.incomplete") });
  // Signer: trusted keys file (or pinned fingerprints) vs the keyset embedded in
  // the package, which anyone who forged the package could have written.
  if (hasError("trust", "trust.keys")) rows.push({ label: t("verify.statusSigner"), tone: "block", text: t("verify.signerNotTrusted") });
  else if (report.trust === "embedded-keys-UNTRUSTED" || hasWarn("trust")) rows.push({ label: t("verify.statusSigner"), tone: "neutral", text: t("verify.signerNotTrusted") });
  else if (hasPass("trust.keys")) rows.push({ label: t("verify.statusSigner"), tone: "pass", text: t("verify.signerTrusted") });
  else rows.push({ label: t("verify.statusSigner"), tone: "neutral", text: t("verify.incomplete") });
  // Integrity: structure, manifest coverage, hashes, chain, contents.
  const integrityIds = ["format", "format.collections", "manifest.schema", "manifest.coverage", "manifest.entries", "chain", "chain.head", "contents", "matter.binding", "ledger", "policy", "attestation"];
  if (hasError(...integrityIds)) rows.push({ label: t("verify.statusIntegrity"), tone: "block", text: t("verify.integrityFailed") });
  else if (hasPass(...integrityIds)) rows.push({ label: t("verify.statusIntegrity"), tone: "pass", text: t("verify.integrityValid") });
  else rows.push({ label: t("verify.statusIntegrity"), tone: "neutral", text: t("verify.incomplete") });
  // Replay: each recorded authorization decision re-derived from its inputs.
  if (hasError("evaluations", "replays")) rows.push({ label: t("verify.statusReplay"), tone: "block", text: t("verify.failed") });
  else if (hasPass("evaluations")) rows.push({ label: t("verify.statusReplay"), tone: "pass", text: t("verify.replayOk") });
  else rows.push({ label: t("verify.statusReplay"), tone: "neutral", text: t("verify.replayNotRun") });
  // Independent anchoring: a transparency-log inclusion proof and/or a timestamp
  // whose root was pinned out of band. Warnings here mean "not anchored", not "invalid".
  if (hasPass("timestamp", "transparency") && !hasWarn("timestamp", "transparency")) rows.push({ label: t("verify.statusAnchoring"), tone: "pass", text: t("verify.anchored") });
  else if (hasAny("timestamp", "transparency") || hasWarn("timestamp", "transparency")) rows.push({ label: t("verify.statusAnchoring"), tone: "neutral", text: t("verify.notAnchored") });
  else rows.push({ label: t("verify.statusAnchoring"), tone: "neutral", text: t("verify.notAnchored") });
  // Overall.
  if (incomplete) rows.push({ label: t("verify.title"), tone: "neutral", text: t("verify.incomplete") });
  else if (!report.valid) rows.push({ label: t("verify.title"), tone: "block", text: t("verify.failed") });

  return (
    <section className="verify-status" aria-label={t("verify.statusTitle")}>
      <h2>{t("verify.statusTitle")}</h2>
      <p className="small muted">{t("verify.statusNote")}</p>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.label}>
            <span className="row-title">{r.label}</span>
            <span className={`verdict verdict-${r.tone}`}>{r.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The evidence-pack/1.0 manifest, as the manifest route serves it. */
interface EvidencePackManifestView {
  schema: string;
  register: { claimCount: number; countsByStatus: Record<string, number> };
  sections: { evidence: string[]; proposed: string[] };
  files: { path: string }[];
  packHash: string;
}

/**
 * CB-01 — the Evaluator Evidence Pack surface. One download produces the
 * complete pack from live system state (register extract, artefacts for
 * claims at Implemented or above, limitations text, SHA-256 manifest).
 * The manifest summary is shown before downloading; the export itself is
 * permission-gated server-side (evidence.export), and a role without it
 * is told so plainly instead of being offered a dead button.
 */
function EvidencePackPanel(): React.JSX.Element {
  const { t } = useLang();
  const [manifest, setManifest] = useState<EvidencePackManifestView | null>(null);
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    get<EvidencePackManifestView>("/api/evidence-pack/manifest")
      .then((m) => {
        if (live) setManifest(m);
      })
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 403) setDenied(true);
        else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const runDownload = async (): Promise<void> => {
    setBusy(true);
    setDone(null);
    try {
      const name = await download("/api/evidence-pack", "aletheia-evidence-pack.zip");
      setDone(name);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2>{t("verify.packTitle")}</h2>
      <p>{t("verify.packNote")}</p>
      {manifest ? (
        <>
          <p className="small">
            {t("verify.packSummary", {
              claims: String(manifest.register.claimCount),
              evidence: String(manifest.sections.evidence.length),
              proposed: String(manifest.sections.proposed.length),
              files: String(manifest.files.length + 1),
              hash: manifest.packHash.slice(0, 12),
            })}
          </p>
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => void runDownload()}>
              {busy ? t("verify.packBusy") : t("verify.packButton")}
            </button>
          </div>
          {done ? (
            <p className="small" role="status">
              {t("verify.packDownloaded", { name: done })}
            </p>
          ) : null}
        </>
      ) : denied ? (
        <p className="small muted">{t("verify.packDenied")}</p>
      ) : failed ? (
        <p className="small muted">{t("verify.packFailed")}</p>
      ) : (
        <p className="small muted">{t("verify.packLoading")}</p>
      )}
    </section>
  );
}

export function VerifyPage(): React.JSX.Element {
  const { t } = useLang();
  const [pkgFile, setPkgFile] = useState<File | null>(null);
  const [keysFile, setKeysFile] = useState<File | null>(null);
  const [keySource, setKeySource] = useState<"file" | "server">("file");
  const [report, setReport] = useState<VerifyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      if (!pkgFile) throw new Error(t("verify.choosePackage"));
      const pkg = await readJsonFile(pkgFile);
      let trustedKeys;
      if (keySource === "file") {
        if (!keysFile) throw new Error(t("verify.chooseKeys"));
        trustedKeys = await readJsonFile(keysFile);
      }
      else trustedKeys = await get("/api/keys/trusted");
      setReport(await verifyPackage(pkg, { trustedKeys }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="narrow">
      <h1>{t("verify.title")}</h1>
      <p>{t("verify.lede")}</p>
      <form className="panel form-grid" onSubmit={run}>
        <div className="field">
          <label htmlFor="v-pkg">{t("verify.packageFile")}</label>
          <input id="v-pkg" type="file" accept="application/json,.json" onChange={(e) => setPkgFile(e.target.files?.[0] ?? null)} required />
        </div>
        <fieldset>
          <legend>{t("verify.whoseKeys")}</legend>
          <label className="check">
            <input type="radio" name="keysrc" checked={keySource === "file"} onChange={() => setKeySource("file")} /> {t("verify.fileKeys")}
          </label>
          {keySource === "file" ? <input aria-label={t("verify.keysFile")} type="file" accept="application/json,.json" onChange={(e) => setKeysFile(e.target.files?.[0] ?? null)} required /> : null}
          <label className="check">
            <input type="radio" name="keysrc" checked={keySource === "server"} onChange={() => setKeySource("server")} /> {t("verify.serverKeys")}
          </label>
          {keySource === "server" ? (
            <p className="hint">{t("verify.serverKeysNote")}</p>
          ) : null}
        </fieldset>
        <div className="actions">
          <button type="submit" className="primary" disabled={busy || !pkgFile || (keySource === "file" && !keysFile)}>
            {busy ? t("verify.verifying") : t("verify.button")}
          </button>
        </div>
      </form>
      {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
      {report ? (
        <div className="verify-report" aria-live="polite">
          <p className={report.valid ? "decision decision-pass" : "decision decision-block"}>
            {report.valid ? t("verify.valid") : t("verify.notValid")}: {report.errorCount} {report.errorCount === 1 ? t("verify.problem") : t("verify.problems")}, {report.warningCount} {report.warningCount === 1 ? t("verify.warning") : t("verify.warnings")}.
          </p>
          <VerifyStatuses report={report} />
          {report.summary.matterReference ? (
            <p className="small">
              {t("verify.matterLine", { ref: report.summary.matterReference ?? "", institution: report.summary.institution ?? "", when: report.summary.generatedAt ?? "" })}
            </p>
          ) : null}
          <ol className="gate">
            {report.checks.map((c, i) => (
              <li key={i} className={c.severity === "error" ? "gate-fail" : c.severity === "warning" ? "gate-warn" : "gate-pass"}>
                <span className="glyph" aria-hidden="true">
                  {c.severity === "error" ? "✗" : c.severity === "warning" ? "!" : "✓"}
                </span>
                <span className="gate-name">{c.id}</span>
                <span className="gate-why">{c.message}</span>
              </li>
            ))}
          </ol>
          <p className="small muted">{t("verify.validMeans")}</p>
        </div>
      ) : null}
      <EvidencePackPanel />
      <section className="panel">
        <h2>{t("verify.offlineTitle")}</h2>
        <p>{t("verify.offlineNote")}</p>
        <ul>
          <li>
            <a href="/downloads/aletheia-verify.mjs">aletheia-verify.mjs</a>{t("verify.needsNode")} <code>node aletheia-verify.mjs package.json --trusted-keys keys.json</code>
          </li>
          <li>
            <a href="/downloads/aletheia_verify.py">aletheia_verify.py</a>{t("verify.needsPython")} <code>python3 aletheia_verify.py package.json --trusted-keys keys.json</code>
          </li>
        </ul>
      </section>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Verification laboratory (Phase 1 of the dynamic web platform): a public
// surface — no sign-in — that runs this same engine on the published
// flagship sample package, then lets a visitor tamper with a copy and watch
// the same checks reject it. The sample, its trusted-keys file and the test
// TSA root pin are build outputs copied from the test fixtures by
// scripts/build.mjs; the fixtures stay the single source. Verification runs
// entirely in the browser: the package is fetched from this origin once and
// never uploaded anywhere, and no server is asked for the verdict.
// This component lives in Verify.tsx because the module-boundary rules
// allow this file — and only this file — to import core/verify-core.js from
// the client (see .dependency-cruiser.cjs, client-verify-exception-scope).
// ---------------------------------------------------------------------------

/** The core report, with the claim lists the laboratory renders. */
interface LabReport extends VerifyReport {
  failClosed: boolean;
  verifiedClaims: string[];
  unverifiedClaims: string[];
  warningClaims: string[];
}

/** The parts of the flagship package the laboratory's tampers touch. */
interface LabPackage {
  contents: Record<string, string>;
  manifest: { signature: { value: string } };
  records: {
    events: unknown[];
    evaluations: { signature: { value: string } }[];
  };
  revocationList: { entries: unknown[] };
}

interface LabSample {
  pkg: unknown;
  trustedKeys: unknown;
  tsaRootFingerprint: string;
}

interface Tamper {
  id: string;
  labelKey: string;
  whyKey: string;
  apply: (pkg: LabPackage) => void;
}

// Each tamper mirrors an operation the repository's own tests perform on
// this fixture (tests/unit/verify-lab.test.ts pins the same four): the
// laboratory manufactures no failures — it applies a change and reports
// what the verifier actually says.
const TAMPERS: Tamper[] = [
  {
    id: "character",
    labelKey: "lab.tamperCharacter",
    whyKey: "lab.tamperCharacterWhy",
    apply: (pkg) => {
      const hash = Object.keys(pkg.contents)[0];
      if (hash === undefined) return;
      const body = pkg.contents[hash] ?? "";
      pkg.contents[hash] = `${body.startsWith("X") ? "Y" : "X"}${body.slice(1)}`;
    },
  },
  {
    id: "signature",
    labelKey: "lab.tamperSignature",
    whyKey: "lab.tamperSignatureWhy",
    apply: (pkg) => {
      const other = pkg.records.evaluations[0];
      if (other) pkg.manifest.signature.value = other.signature.value;
    },
  },
  {
    id: "drop-event",
    labelKey: "lab.tamperDropEvent",
    whyKey: "lab.tamperDropEventWhy",
    apply: (pkg) => {
      pkg.records.events.splice(pkg.records.events.length - 1, 1);
    },
  },
  {
    id: "revocation-entry",
    labelKey: "lab.tamperRevocation",
    whyKey: "lab.tamperRevocationWhy",
    apply: (pkg) => {
      pkg.revocationList.entries = [{ keyId: "ed25519:00000000000000000000000000000000", revokedAt: "2026-11-21T12:00:00.000Z", reason: "Added in the verification laboratory" }];
    },
  },
];

async function fetchSampleJson(path: string): Promise<unknown> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`GET ${path}: HTTP ${res.status}`);
  return parseEvidenceJson(decodeEvidenceBytes(new Uint8Array(await res.arrayBuffer())));
}

/** Upper bound for one in-browser verification run in the laboratory. The
 * engine completes the sample run in well under a second; the bound exists
 * so a run whose promise never settles — the live-QC failure was a tamper
 * re-verification that hung with no result on successive clicks — surfaces
 * as "did not complete" instead of leaving every control disabled and the
 * page silent. A timeout produces NO verdict: no check is skipped or
 * softened, the previous report stays on screen, and the visitor can
 * retry. The verification itself is byte-for-byte the same call. */
const LAB_VERIFY_TIMEOUT_MS = 30_000;

class LabVerifyTimeout extends Error {}

interface LabVerifyOptions {
  trustedKeys?: unknown;
  tsaRootFingerprint?: string;
  failClosed: boolean;
}

async function verifyWithTimeout(input: unknown, options: LabVerifyOptions): Promise<LabReport> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = verifyPackage(input, options);
  // If the timeout wins the race, the abandoned run must never surface as
  // an unhandled rejection when it eventually settles.
  run.catch(() => undefined);
  try {
    return (await Promise.race([
      run,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new LabVerifyTimeout("verification did not complete in time")), LAB_VERIFY_TIMEOUT_MS);
      }),
    ])) as LabReport;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Let the busy state paint before a verification run starts, so the page
 * visibly answers the click even when the run itself is slow. */
const paintBusyState = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

function LabReportView({ title, report, downloadName }: { title: string; report: LabReport; downloadName: string }): React.JSX.Element {
  const { t } = useLang();
  const download = (): void => {
    const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = downloadName;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="verify-report" aria-live="polite">
      <h3>{title}</h3>
      <p className={report.valid ? "decision decision-pass" : "decision decision-block"}>
        {report.valid ? t("verify.valid") : t("verify.notValid")}: {report.errorCount} {report.errorCount === 1 ? t("verify.problem") : t("verify.problems")}, {report.warningCount} {report.warningCount === 1 ? t("verify.warning") : t("verify.warnings")}.
      </p>
      <VerifyStatuses report={report} />
      <p className="small">
        {t("lab.verifiedClaims")}: {report.verifiedClaims.join(", ") || t("lab.none")} · {t("lab.unverifiedClaims")}: {report.unverifiedClaims.join(", ") || t("lab.none")} · {t("lab.warningClaims")}:{" "}
        {report.warningClaims.join(", ") || t("lab.none")}
      </p>
      {report.summary.matterReference ? (
        <p className="small">
          {t("verify.matterLine", { ref: report.summary.matterReference ?? "", institution: report.summary.institution ?? "", when: report.summary.generatedAt ?? "" })}
        </p>
      ) : null}
      <ol className="gate">
        {report.checks.map((c, i) => (
          <li key={i} className={c.severity === "error" ? "gate-fail" : c.severity === "warning" ? "gate-warn" : "gate-pass"}>
            <span className="glyph" aria-hidden="true">
              {c.severity === "error" ? "✗" : c.severity === "warning" ? "!" : "✓"}
            </span>
            <span className="gate-name">{c.id}</span>
            <span className="gate-why">{c.message}</span>
          </li>
        ))}
      </ol>
      <p>
        <button type="button" onClick={download}>
          {t("lab.downloadReport")}
        </button>
      </p>
      <p className="small muted">{t("verify.validMeans")}</p>
    </div>
  );
}

export function VerificationLabPage(): React.JSX.Element {
  const { t } = useLang();
  const [sample, setSample] = useState<LabSample | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [strict, setStrict] = useState(true);
  const [busy, setBusy] = useState(false);
  const [baseline, setBaseline] = useState<LabReport | null>(null);
  const [tampered, setTampered] = useState<LabReport | null>(null);
  const [tamperId, setTamperId] = useState<string | null>(null);
  const [runError, setRunError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [pkg, trustedKeys, pinRes] = await Promise.all([fetchSampleJson("/assets/flagship-package.json"), fetchSampleJson("/assets/flagship-trusted-keys.json"), fetch("/assets/flagship-tsa-pin.json")]);
        if (!pinRes.ok) throw new Error(`GET /assets/flagship-tsa-pin.json: HTTP ${pinRes.status}`);
        const pinDoc = (await pinRes.json()) as { tsaRootFingerprint?: unknown };
        if (typeof pinDoc.tsaRootFingerprint !== "string") throw new Error("flagship-tsa-pin.json: no tsaRootFingerprint");
        if (!cancelled) setSample({ pkg, trustedKeys, tsaRootFingerprint: pinDoc.tsaRootFingerprint });
      } catch {
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const runOn = async (input: unknown): Promise<LabReport> =>
    verifyWithTimeout(input, { trustedKeys: sample?.trustedKeys, tsaRootFingerprint: sample?.tsaRootFingerprint, failClosed: strict });

  const runBaseline = async (): Promise<LabReport | null> => {
    if (!sample) return null;
    const report = await runOn(structuredClone(sample.pkg));
    setBaseline(report);
    return report;
  };

  const onVerify = async (): Promise<void> => {
    setBusy(true);
    setRunError(false);
    try {
      await paintBusyState();
      await runBaseline();
    } catch {
      // A run that throws or times out produced no verdict. Say so, clear
      // the busy state, and leave any previous report on screen — never
      // fail silently, which is what the hung live page did.
      setRunError(true);
    } finally {
      setBusy(false);
    }
  };

  const onTamper = async (tamper: Tamper): Promise<void> => {
    if (!sample) return;
    setBusy(true);
    setRunError(false);
    try {
      await paintBusyState();
      if (!baseline) await runBaseline();
      const copy = structuredClone(sample.pkg) as LabPackage;
      tamper.apply(copy);
      setTamperId(tamper.id);
      setTampered(await runOn(copy));
    } catch {
      setRunError(true);
    } finally {
      setBusy(false);
    }
  };

  const onStrictChange = (checked: boolean): void => {
    setStrict(checked);
    setBaseline(null);
    setTampered(null);
    setTamperId(null);
    setRunError(false);
  };

  return (
    <section className="narrow">
      <h1>{t("lab.title")}</h1>
      <p className="lede">{t("lab.lede")}</p>
      {runError ? <Notice notice={{ kind: "error", text: t("lab.verifyError") }} /> : null}
      <section className="panel">
        <h2>{t("lab.sampleTitle")}</h2>
        <p>{t("lab.sampleBody")}</p>
        {loadError ? (
          <Notice notice={{ kind: "error", text: t("lab.loadError") }} />
        ) : !sample ? (
          <p className="small muted">{t("lab.loading")}</p>
        ) : (
          <>
            <label className="check">
              <input type="checkbox" checked={strict} onChange={(e) => onStrictChange(e.target.checked)} /> {t("lab.strictLabel")}
            </label>
            <div className="actions">
              <button type="button" className="primary" disabled={busy} onClick={() => void onVerify()}>
                {busy ? t("lab.verifying") : t("lab.verifyButton")}
              </button>
            </div>
          </>
        )}
      </section>
      {baseline ? <LabReportView title={t("lab.originalTitle")} report={baseline} downloadName="flagship-verification-report.json" /> : null}
      <section className="panel">
        <h2>{t("lab.tamperTitle")}</h2>
        <p>{t("lab.tamperIntro")}</p>
        <ul className="rows">
          {TAMPERS.map((tamper) => (
            <li key={tamper.id}>
              <span className="row-title">{t(tamper.labelKey)}</span>
              <span className="small muted">{t(tamper.whyKey)}</span>
              <button type="button" disabled={busy || !sample} aria-pressed={tamperId === tamper.id} onClick={() => void onTamper(tamper)}>
                {t("lab.runTamper")}
              </button>
            </li>
          ))}
        </ul>
      </section>
      {tampered ? <LabReportView title={t("lab.tamperedTitle")} report={tampered} downloadName="flagship-tampered-verification-report.json" /> : null}
      <section className="panel">
        <h2>{t("lab.ownTitle")}</h2>
        <p>{t("lab.ownBody")}</p>
        <p>
          <a href="#/verify">{t("lab.openConsoleVerify")}</a>
        </p>
        <h3>{t("verify.offlineTitle")}</h3>
        <p>{t("verify.offlineNote")}</p>
        <ul>
          <li>
            <a href="/downloads/aletheia-verify.mjs">aletheia-verify.mjs</a>
            {t("verify.needsNode")} <code>node aletheia-verify.mjs package.json --trusted-keys keys.json</code>
          </li>
          <li>
            <a href="/downloads/aletheia_verify.py">aletheia_verify.py</a>
            {t("verify.needsPython")} <code>python3 aletheia_verify.py package.json --trusted-keys keys.json</code>
          </li>
        </ul>
      </section>
    </section>
  );
}

// ---------------------------------------------------------------------------
// The verification doorway (the /verify path, which the app shell maps
// to the internal #/doorway route so the console's #/verify page keeps
// its route; and the /verify path the app
// shell maps to it): a public surface — no sign-in — where a person who
// arrives from the printed QR code or the short URL can check a sealed
// evidence package of their own: open the file, or paste its JSON, and
// read the verdict in plain language. It runs the same core verifier as
// the console page and the laboratory, entirely in the browser: the
// package is never uploaded and no server is asked for the verdict.
// The trusted-keys input mirrors the console page's recommended path
// (a keys file obtained independently); with no keys supplied it falls
// back to the package's embedded keyset, which the report itself marks
// as not independently trusted. The server-published keys option of the
// console page is not offered here: /api/keys/trusted requires a
// session, and this page must work with none.
// ---------------------------------------------------------------------------

function parsePastedJson(text: string, name: string): unknown {
  try {
    return parseEvidenceJson(decodeEvidenceBytes(new TextEncoder().encode(text)));
  } catch (error) {
    throw new Error(error instanceof EvidenceJsonError ? translate("verify.notValidJson", undefined, { name, error: error.message }) : translate("verify.notJson", undefined, { name }));
  }
}

export function DoorwayVerifyPage(): React.JSX.Element {
  const { t } = useLang();
  const [pkgFile, setPkgFile] = useState<File | null>(null);
  const [pkgText, setPkgText] = useState("");
  const [keysFile, setKeysFile] = useState<File | null>(null);
  const [keysText, setKeysText] = useState("");
  const [report, setReport] = useState<VerifyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const pkg = pkgFile ? await readJsonFile(pkgFile) : pkgText.trim() ? parsePastedJson(pkgText, "package.json") : (() => { throw new Error(t("verify.choosePackage")); })();
      const trustedKeys = keysFile ? await readJsonFile(keysFile) : keysText.trim() ? parsePastedJson(keysText, "keys.json") : undefined;
      setReport(await verifyPackage(pkg, trustedKeys ? { trustedKeys } : { allowEmbeddedKeys: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="narrow doorway">
      <p className="fineprint">
        <LanguageSwitcher />
      </p>
      <h1>{t("verify.title")}</h1>
      <p>{t("verify.lede")}</p>
      <form className="panel form-grid" onSubmit={run}>
        <div className="field">
          <label htmlFor="d-pkg">{t("verify.packageFile")}</label>
          <input id="d-pkg" type="file" accept="application/json,.json" onChange={(e) => setPkgFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="field">
          <label htmlFor="d-pkg-text">{t("doorway.pastePackage")}</label>
          <textarea id="d-pkg-text" className="code-input" rows={6} value={pkgText} onChange={(e) => setPkgText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="d-keys">{t("verify.keysFile")}</label>
          <input id="d-keys" type="file" accept="application/json,.json" onChange={(e) => setKeysFile(e.target.files?.[0] ?? null)} />
        </div>
        <div className="field">
          <label htmlFor="d-keys-text">{t("doorway.pasteKeys")}</label>
          <textarea id="d-keys-text" className="code-input" rows={4} value={keysText} onChange={(e) => setKeysText(e.target.value)} />
        </div>
        <p className="hint">{t("doorway.keysHint")}</p>
        <div className="actions">
          <button type="submit" className="primary" disabled={busy || (!pkgFile && !pkgText.trim())}>
            {busy ? t("verify.verifying") : t("verify.button")}
          </button>
        </div>
      </form>
      {error ? <Notice notice={{ kind: "error", text: error }} /> : null}
      {report ? (
        <div className="verify-report" aria-live="polite">
          <p className={report.valid ? "decision decision-pass" : "decision decision-block"}>
            {report.valid ? t("verify.valid") : t("verify.notValid")}: {report.errorCount} {report.errorCount === 1 ? t("verify.problem") : t("verify.problems")}, {report.warningCount}{" "}
            {report.warningCount === 1 ? t("verify.warning") : t("verify.warnings")}.
          </p>
          <VerifyStatuses report={report} />
          {report.summary.matterReference ? (
            <p className="small">
              {t("verify.matterLine", { ref: report.summary.matterReference ?? "", institution: report.summary.institution ?? "", when: report.summary.generatedAt ?? "" })}
            </p>
          ) : null}
          <ol className="gate">
            {report.checks.map((c, i) => (
              <li key={i} className={c.severity === "error" ? "gate-fail" : c.severity === "warning" ? "gate-warn" : "gate-pass"}>
                <span className="glyph" aria-hidden="true">
                  {c.severity === "error" ? "✗" : c.severity === "warning" ? "!" : "✓"}
                </span>
                <span className="gate-name">{c.id}</span>
                <span className="gate-why">{c.message}</span>
              </li>
            ))}
          </ol>
          <p className="small muted">{t("verify.validMeans")}</p>
        </div>
      ) : null}
      <p>
        <a href="#/lab">{t("doorway.openSample")}</a>
      </p>
    </section>
  );
}
