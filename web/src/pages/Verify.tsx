import { useState } from "react";
import { get } from "../api";
import { EvidenceJsonError, decodeEvidenceBytes, parseEvidenceJson, verifyPackage } from "../../../core/verify-core.js";
import type { VerifyCheck, VerifyReport } from "../types";
import { Notice } from "../ui";
import { t as translate, useLang } from "../i18n";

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
      <form className="panel form-grid" onSubmit={run} data-tour="verify-form">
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
