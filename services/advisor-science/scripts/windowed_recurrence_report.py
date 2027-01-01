#!/usr/bin/env python3
"""Generate the Learning Loop windowed predicted-vs-observed report (R-09a).

Milestone 11's remaining acceptance, part (a): compare predicted and
observed recurrence on specified windows, from the science service's
own forecast machinery, over synthetic records.

Method, fixed before measuring:

- Data: the recurrence function's synthetic demonstration dataset
  (``app.prediction_data.generate_recurrence``, default seed, signal
  variant), whose data-generating process is documented in code.
- Predictions: out-of-fold predicted probabilities from the forecast
  machinery's own OOF path (``app.prediction._oof_predictions``)
  under the headline splitter, ``TimeSeriesSplit(n_splits=4,
  gap=LOOKBACK)`` — every prediction is produced by a model that
  never trained on the window it predicts.
- Model evaluated: ``statsmodels_logit``, the frozen interpretable
  baseline. Candidate admission is the model-comparison artefact's
  question, not this report's; the baseline is the floor every
  admitted model must beat, and its windowed behaviour is what the
  Learning Loop watches first.
- Windows: consecutive blocks of ``WINDOW_PERIODS`` periods over the
  out-of-fold-covered periods, in period order. The window
  specification is part of this script, not of the run.
- Per window and overall: forecast count, mean predicted
  probability, observed failure rate, Brier score, mean absolute
  error, and the calibration gap (mean predicted minus observed).

Labels (COP measurement package v1): every figure here is a
computational prediction evaluated against synthetic observed
outcomes. Nothing in this artefact is an independently verified
event, and the records are synthetic demonstration data, not real
institutional history.

Output is byte-stable for a given seed and library set: floats are
rounded to six decimals, keys are sorted, and no timestamps are
written.

Usage: python scripts/windowed_recurrence_report.py [--seed 20261226]
       [--output PATH]
Default output: <repo>/evidence/learning-loop/windowed-recurrence-report.json
"""

from __future__ import annotations

import argparse
import json
import platform
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import prediction as pred  # noqa: E402
from app import prediction_data as pdata  # noqa: E402

ARTIFACT_ID = "aletheia.windowed-recurrence-report"
ARTIFACT_VERSION = "1.0.0"
FUNCTION = "recurrence"
MODEL = "statsmodels_logit"
WINDOW_PERIODS = 6


def _window_metrics(scores: np.ndarray, y: np.ndarray) -> dict:
    return {
        "forecasts": int(y.shape[0]),
        "meanPredicted": round(float(np.mean(scores)), 6),
        "observedRate": round(float(np.mean(y)), 6),
        "brierScore": round(float(np.mean((scores - y) ** 2)), 6),
        "meanAbsoluteError": round(float(np.mean(np.abs(scores - y))), 6),
        "calibrationGap": round(float(np.mean(scores) - np.mean(y)), 6),
    }


def build_report(seed: int) -> dict:
    from sklearn.model_selection import TimeSeriesSplit

    ds = pdata.GENERATORS[FUNCTION](seed, signal=True)
    splitter = TimeSeriesSplit(n_splits=4, gap=pdata.LOOKBACK)
    oof = pred._oof_predictions(ds, splitter, seed, calibrate_candidates=False)
    scores_all = oof[MODEL]["scores"]
    covered = ~np.isnan(scores_all)
    periods = sorted({int(t) for t in ds.time[covered]})
    windows = []
    for start in range(0, len(periods), WINDOW_PERIODS):
        block = periods[start : start + WINDOW_PERIODS]
        mask = covered & np.isin(ds.time, block)
        windows.append(
            {
                "window": f"periods {block[0]}-{block[-1]}",
                "periodStart": block[0],
                "periodEnd": block[-1],
                **_window_metrics(scores_all[mask], ds.y[mask]),
            }
        )
    overall = _window_metrics(scores_all[covered], ds.y[covered])
    return {
        "artifactId": ARTIFACT_ID,
        "artifactVersion": ARTIFACT_VERSION,
        "function": FUNCTION,
        "evaluatedModel": MODEL,
        "evaluatedModelRole": (
            "frozen interpretable baseline; candidate admission is decided by the "
            "model-comparison artefact (scripts/run_model_comparison.py), not by this report"
        ),
        "evaluationDesign": (
            "out-of-fold predicted probabilities under TimeSeriesSplit(n_splits=4, "
            f"gap={pdata.LOOKBACK}); every prediction comes from a model that never "
            "trained on the window it predicts; features use only the look-back "
            "windows before the prediction window"
        ),
        "dataset": {
            "generatorVersion": pdata.GENERATOR_VERSION,
            "seed": seed,
            "signal": True,
            "synthetic": True,
            "n": ds.n,
            "hash": ds.hash(),
            "target": ds.target_name,
            "periodRange": [int(ds.time.min()), int(ds.time.max())],
            "coveredPeriodRange": [periods[0], periods[-1]],
            "coveredRows": int(covered.sum()),
        },
        "windowSpecification": (
            f"consecutive blocks of {WINDOW_PERIODS} periods over the out-of-fold-covered "
            "periods, in period order; the specification is fixed in the generating "
            "script before measuring"
        ),
        "windows": windows,
        "overall": overall,
        "forecastError": {
            "brierScore": overall["brierScore"],
            "meanAbsoluteError": overall["meanAbsoluteError"],
            "note": (
                "forecast error is stated for the evaluated baseline over the covered "
                "windows; per-window figures above are the record this summary reads from"
            ),
        },
        "labels": (
            "computational predictions evaluated against synthetic observed outcomes "
            "(observed_fact within the synthetic dataset); synthetic data only; not "
            "independently verified events"
        ),
        "libraries": {
            "python": platform.python_version(),
            "numpy": np.__version__,
        },
        "regeneration": (
            "cd services/advisor-science && python scripts/windowed_recurrence_report.py"
        ),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=pdata.DEFAULT_SEED)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()
    report = build_report(args.seed)
    output = args.output or (
        Path(__file__).resolve().parents[3]
        / "evidence"
        / "learning-loop"
        / "windowed-recurrence-report.json"
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    print(f"wrote {output} ({report['dataset']['coveredRows']} covered rows, "
          f"{len(report['windows'])} windows)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
