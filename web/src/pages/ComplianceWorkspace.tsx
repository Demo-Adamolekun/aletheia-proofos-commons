import { useState } from "react";
import { get, post } from "../api";
import { useLang } from "../i18n";
import { Empty, LoadError, Notice, useAction, useLoad } from "../ui";
import type {
  FinancialDataset,
  FinancialDatasetResponse,
  FinancialDatasetsResponse,
  FinancialEvaluation,
  FinancialEvaluationResponse,
  FinancialImportResponse,
  FinancialMeasurement,
  FinancialMeasurementResponse,
  FinancialReportResponse,
  FinancialTransaction,
  FinancialTransactionsResponse,
  User,
} from "../types";

// Compliance Workspace (Section 10): the analyst's tasks for the
// Aletheia Compliance Intelligence scenario — import a synthetic
// dataset, run detection, read the failures queue by class, and
// generate the sealed compliance report. Every number on this page
// is computed from recorded data by the routes behind it; metrics
// appear only where the computation exists. Ground truth never
// appears here: evaluation is a separate action behind its own
// permission, and its aggregate metrics are all this page can show.
export function ComplianceWorkspacePage({ user }: { user: User }): React.JSX.Element {
  const { t } = useLang();
  const canImport = user.permissions.includes("financial.import");
  const canEvaluate = user.permissions.includes("financial.evaluate");
  const canReport = user.permissions.includes("reports.generate");
  const canDetect = user.permissions.includes("graph.write");
  const datasets = useLoad(() => get<FinancialDatasetsResponse>("/api/v1/financial/datasets"), []);
  const [split, setSplit] = useState("development");
  const [seed, setSeed] = useState("1");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<FinancialDatasetResponse | null>(null);
  const [evaluation, setEvaluation] = useState<FinancialEvaluation | null>(null);
  const [reportHash, setReportHash] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [outcomeId, setOutcomeId] = useState<string>("");
  const [measurement, setMeasurement] = useState<FinancialMeasurement | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransaction[] | null>(null);
  const action = useAction();

  const openDataset = async (dataset: FinancialDataset): Promise<void> => {
    const res = await action.run(() => get<FinancialDatasetResponse>(`/api/v1/financial/datasets/${dataset.id}`));
    if (res) {
      setSelectedId(dataset.id);
      setDetail(res);
      setEvaluation(null);
      setReportHash(null);
      setReportId(null);
      setMeasurement(null);
      setTransactions(null);
    }
  };

  const loadTransactions = async (): Promise<void> => {
    if (!selectedId) return;
    const res = await action.run(() => get<FinancialTransactionsResponse>(`/api/v1/financial/datasets/${selectedId}/transactions?limit=25`));
    if (res) setTransactions(res.transactions);
  };

  const importDataset = async (): Promise<void> => {
    const parsedSeed = Number(seed);
    if (!Number.isSafeInteger(parsedSeed) || parsedSeed < 0) return;
    const res = await action.run(
      () => post<FinancialImportResponse>("/api/v1/financial/import", { split, seed: parsedSeed }),
      () => t("compliance.imported"),
    );
    if (res) {
      datasets.reload();
      await openDataset(res.dataset);
    }
  };

  const runDetection = async (): Promise<void> => {
    const res = await action.run(() => post<{ run: { detections: unknown[]; classifications: unknown[] } }>("/api/v1/graph/detections", {}), () => t("compliance.detected"));
    if (res && detail) await openDataset(detail.dataset);
  };

  const runEvaluation = async (): Promise<void> => {
    if (!selectedId) return;
    const res = await action.run(() => post<FinancialEvaluationResponse>(`/api/v1/financial/datasets/${selectedId}/evaluate`, {}));
    if (res) setEvaluation(res.evaluation);
  };

  const generateReport = async (): Promise<void> => {
    if (!selectedId) return;
    const res = await action.run(() => post<FinancialReportResponse>("/api/v1/financial/reports", { datasetId: selectedId }), () => t("compliance.reportGenerated"));
    if (res) {
      setReportHash(res.report.reportHash);
      setReportId(res.report.id);
    }
  };

  const openReport = async (): Promise<void> => {
    if (!reportId) return;
    const res = await action.run(() => get<FinancialReportResponse>(`/api/v1/financial/reports/${reportId}`));
    if (res) setReportHash(res.report.reportHash);
  };

  const runMeasurement = async (): Promise<void> => {
    if (!selectedId || !outcomeId) return;
    const res = await action.run(() => post<FinancialMeasurementResponse>(`/api/v1/financial/datasets/${selectedId}/measure`, { outcomeDatasetId: outcomeId }));
    if (res) setMeasurement(res.measurement);
  };

  if (datasets.error) return <LoadError error={datasets.error} onRetry={datasets.reload} />;
  if (!datasets.data) return <p className="muted">{t("compliance.loading")}</p>;
  const summary = detail?.summary;
  const findings = summary ? Object.entries(summary.findingsByRule).sort((a, b) => (a[0] < b[0] ? -1 : 1)) : [];

  return (
    <section>
      <h1>{t("compliance.title")}</h1>
      <p className="lede">{t("compliance.intro")}</p>
      <p className="notice notice-info">{t("compliance.syntheticNotice")}</p>
      <Notice notice={action.notice} onClose={() => action.setNotice(null)} />

      <h2>{t("compliance.scenarioTitle")}</h2>
      <p>{t("compliance.scenarioBody")}</p>

      <h2>{t("compliance.datasetsTitle")}</h2>
      {datasets.data.datasets.length === 0 ? (
        <Empty>{t("compliance.noDatasets")}</Empty>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t("compliance.split")}</th>
              <th>{t("compliance.seed")}</th>
              <th>{t("compliance.records")}</th>
              <th>{t("compliance.datasetHash")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {datasets.data.datasets.map((dataset) => (
              <tr key={dataset.id}>
                <td>{dataset.split}</td>
                <td>{dataset.seed}</td>
                <td>{dataset.recordCount}</td>
                <td>
                  <code>{dataset.datasetHash.slice(0, 12)}…</code>
                </td>
                <td>
                  <button type="button" className="link" onClick={() => void openDataset(dataset)}>
                    {t("compliance.open")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {canImport ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void importDataset();
          }}
        >
          <label>
            {t("compliance.split")}{" "}
            <select value={split} onChange={(event) => setSplit(event.target.value)}>
              <option value="development">development</option>
              <option value="evaluation">evaluation</option>
              <option value="outcome">outcome</option>
            </select>
          </label>{" "}
          <label>
            {t("compliance.seed")}{" "}
            <input value={seed} onChange={(event) => setSeed(event.target.value)} inputMode="numeric" size={10} />
          </label>{" "}
          <button type="submit">{t("compliance.import")}</button>
        </form>
      ) : null}

      {summary ? (
        <>
          <h2>{t("compliance.metricsTitle")}</h2>
          <table>
            <tbody>
              <tr>
                <td>{t("compliance.recordsEvaluated")}</td>
                <td>{summary.recordsEvaluated}</td>
              </tr>
              <tr>
                <td>{t("compliance.governedTransactions")}</td>
                <td>{summary.governedTransactions}</td>
              </tr>
              <tr>
                <td>{t("compliance.legitimateExceptions")}</td>
                <td>{summary.legitimateExceptions}</td>
              </tr>
              <tr>
                <td>{t("compliance.recurringFailures")}</td>
                <td>{summary.recurringFailureFindings}</td>
              </tr>
              <tr>
                <td>{t("compliance.evidenceCompleteness")}</td>
                <td>
                  {summary.evidenceComplete} / {summary.governedTransactions} ({(summary.evidenceCompletenessRate * 100).toFixed(1)}%)
                </td>
              </tr>
            </tbody>
          </table>

          <h2>{t("compliance.failuresTitle")}</h2>
          {findings.length === 0 ? (
            <Empty>{t("compliance.noFindings")}</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>{t("compliance.ruleClass")}</th>
                  <th>{t("compliance.findings")}</th>
                  <th>{t("compliance.executions")}</th>
                </tr>
              </thead>
              <tbody>
                {findings.map(([rule, count]) => (
                  <tr key={rule}>
                    <td>{rule}</td>
                    <td>{count}</td>
                    <td>{summary.executionsByRule[rule] ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <p>
            {canDetect ? (
              <button type="button" onClick={() => void runDetection()}>
                {t("compliance.runDetection")}
              </button>
            ) : null}{" "}
            {canEvaluate ? (
              <button type="button" onClick={() => void runEvaluation()}>
                {t("compliance.runEvaluation")}
              </button>
            ) : null}{" "}
            {canReport ? (
              <button type="button" onClick={() => void generateReport()}>
                {t("compliance.generateReport")}
              </button>
            ) : null}
          </p>
          {reportHash ? (
            <p className="muted">
              {t("compliance.reportHash")}: <code>{reportHash}</code>{" "}
              {reportId ? (
                <button type="button" className="link" onClick={() => void openReport()}>
                  {t("compliance.openReport")}
                </button>
              ) : null}
            </p>
          ) : null}

          <h2>{t("compliance.transactionsTitle")}</h2>
          <p>
            <button type="button" onClick={() => void loadTransactions()}>
              {t("compliance.loadTransactions")}
            </button>
          </p>
          {transactions ? (
            <table>
              <thead>
                <tr>
                  <th>{t("compliance.transactionId")}</th>
                  <th>{t("compliance.executedAt")}</th>
                  <th>{t("compliance.amount")}</th>
                  <th>{t("compliance.initiator")}</th>
                  <th>{t("compliance.governed")}</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((txn) => (
                  <tr key={txn.id}>
                    <td>
                      <code>{txn.id}</code>
                    </td>
                    <td>{txn.executedAt.slice(0, 10)}</td>
                    <td>${(txn.amountCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}</td>
                    <td>{txn.initiatorKey}</td>
                    <td>{txn.governed ? t("compliance.yes") : t("compliance.no")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {canEvaluate && datasets.data.datasets.some((d) => d.id !== selectedId) ? (
            <>
              <h2>{t("compliance.measurementTitle")}</h2>
              <p>{t("compliance.measurementScience")}</p>
              <p>
                <label>
                  {t("compliance.outcomeDataset")}{" "}
                  <select value={outcomeId} onChange={(event) => setOutcomeId(event.target.value)}>
                    <option value="">—</option>
                    {datasets.data.datasets
                      .filter((d) => d.id !== selectedId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.split} · seed {d.seed}
                        </option>
                      ))}
                  </select>
                </label>{" "}
                <button type="button" onClick={() => void runMeasurement()} disabled={!outcomeId}>
                  {t("compliance.runMeasurement")}
                </button>
              </p>
              {measurement ? (
                <table>
                  <tbody>
                    <tr>
                      <td>{t("compliance.preRate")}</td>
                      <td>
                        {measurement.labelled.preViolations} / {measurement.labelled.preGoverned} ({measurement.labelled.preRatePer1000.toFixed(2)} / 1,000)
                      </td>
                    </tr>
                    <tr>
                      <td>{t("compliance.outcomeRate")}</td>
                      <td>
                        {measurement.labelled.outcomeViolations} / {measurement.labelled.outcomeGoverned} ({measurement.labelled.outcomeRatePer1000.toFixed(2)} / 1,000)
                      </td>
                    </tr>
                    <tr>
                      <td>{t("compliance.rateChange")}</td>
                      <td>{measurement.labelled.rateChangePer1000.toFixed(2)} / 1,000</td>
                    </tr>
                    <tr>
                      <td>{t("compliance.recurrenceGroups")}</td>
                      <td>
                        {measurement.recurrence.preGroups} → {measurement.recurrence.outcomeGroups}
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}

      {evaluation ? (
        <>
          <h2>{t("compliance.evaluationTitle")}</h2>
          <table>
            <tbody>
              <tr>
                <td>{t("compliance.precision")}</td>
                <td>{evaluation.overall.precision.toFixed(4)}</td>
              </tr>
              <tr>
                <td>{t("compliance.recall")}</td>
                <td>{evaluation.overall.recall.toFixed(4)}</td>
              </tr>
              <tr>
                <td>{t("compliance.falsePositiveRate")}</td>
                <td>{evaluation.overall.falsePositiveRate.toFixed(4)}</td>
              </tr>
              <tr>
                <td>{t("compliance.recurrenceFound")}</td>
                <td>
                  {evaluation.recurrence.designatedGroupsFound} / {evaluation.recurrence.designatedGroups}
                </td>
              </tr>
            </tbody>
          </table>
        </>
      ) : null}
    </section>
  );
}
