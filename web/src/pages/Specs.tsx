import { get } from "../api";
import { useLang } from "../i18n";
import { Hash, LoadError, useLoad } from "../ui";
import type { RfcRegistryResponse, SourceManifestStatement } from "../types";

// Specifications page: the RFC registry, generated from docs/rfcs/ and
// served by GET /api/rfcs. It presents specifications and their maturity
// exactly as the registry states them — every RFC at M1, "Specified — not
// implemented" (RFC-031) — and nothing more: no RFC described here is
// running functionality.

/**
 * Source Manifest panel (RFC-063): the exact source this build was made
 * from — every release-source file and its hash, in one signed statement.
 * The manifest names the source; it does not grade it, and it authorises
 * nothing.
 */
function SourceManifestPanel(): React.JSX.Element {
  const { t } = useLang();
  const s = useLoad(() => get<SourceManifestStatement>("/api/source-manifest").catch(() => null), []);
  return (
    <div>
      <h2>{t("specs.sourceTitle")}</h2>
      <p>{t("specs.sourceNote")}</p>
      {s.data ? (
        <table className="table" tabIndex={0}>
          <tbody>
            <tr>
              <th scope="row">{t("specs.sourceVersion")}</th>
              <td>{s.data.sourceManifest.payload.manifest.version}</td>
            </tr>
            <tr>
              <th scope="row">{t("specs.sourceFiles")}</th>
              <td>{s.data.sourceManifest.payload.manifest.fileCount}</td>
            </tr>
            <tr>
              <th scope="row">{t("specs.sourceHash")}</th>
              <td>
                <Hash value={s.data.sourceManifest.payload.manifest.manifestHash.replace(/^sha256:/, "")} />
              </td>
            </tr>
          </tbody>
        </table>
      ) : (
        <p className="muted">{t("specs.sourceUnavailable")}</p>
      )}
    </div>
  );
}
export function SpecsPage(): React.JSX.Element {
  const { t } = useLang();
  const p = useLoad(() => get<RfcRegistryResponse>("/api/rfcs"), []);
  if (p.error) return <LoadError error={p.error} onRetry={p.reload} />;
  if (!p.data) return <p className="muted">{t("specs.loading")}</p>;
  const registry = p.data.registry;
  return (
    <section>
      <h1>{t("specs.title")}</h1>
      <p className="lede">{t("specs.intro")}</p>
      <p>{t("specs.countLine", { count: String(registry.rfcs.length) })}</p>
      <p className="notice notice-info">{registry.governingNote}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("specs.rfc")}</th>
            <th>{t("specs.name")}</th>
            <th>{t("specs.tier")}</th>
            <th>{t("specs.maturity")}</th>
            <th>{t("specs.status")}</th>
          </tr>
        </thead>
        <tbody>
          {registry.rfcs.map((rfc) => (
            <tr key={rfc.id}>
              <th scope="row">{rfc.id}</th>
              <td>
                {rfc.title}
                <div>{rfc.description}</div>
                {rfc.substrate ? (
                  <div className="small muted">
                    {t("specs.substrateNote")} {rfc.substrate.exists} {rfc.substrate.notImplemented}{" "}
                    <span className="small">
                      ({rfc.substrate.citations.join(", ")})
                    </span>
                  </div>
                ) : null}
              </td>
              <td>{rfc.tierLabel}</td>
              <td>{rfc.maturityLabel}</td>
              <td>{rfc.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>{t("specs.conceptsTitle")}</h2>
      <p>{t("specs.conceptsIntro")}</p>
      <table className="table" tabIndex={0}>
        <thead>
          <tr>
            <th>{t("specs.name")}</th>
            <th>{t("specs.maturity")}</th>
            <th>{t("specs.status")}</th>
          </tr>
        </thead>
        <tbody>
          {registry.concepts.map((concept) => (
            <tr key={concept.name}>
              <th scope="row">{concept.name}</th>
              <td>{concept.maturityLabel}</td>
              <td>{concept.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <SourceManifestPanel />
    </section>
  );
}
