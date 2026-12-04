import { get } from "../api";
import { useLang } from "../i18n";
import { LoadError, useLoad } from "../ui";
import type { RfcRegistryResponse } from "../types";

// Specifications page: the RFC registry, generated from docs/rfcs/ and
// served by GET /api/rfcs. It presents specifications and their maturity
// exactly as the registry states them — every RFC at M1, "Specified — not
// implemented" (RFC-031) — and nothing more: no RFC described here is
// running functionality.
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
    </section>
  );
}
