"""Predictive modeling under the baseline-first admission protocol.

Implements ADVISOR_DESIGN §4.3 as an executed rule, following
``research/ml-methodology.md``:

1. The interpretable baseline is fit first and frozen: Statsmodels
   Logit (classification) / OLS (regression), with a shallow decision
   tree (depth <= 3) recorded as a second baseline.
2. Candidates (random forest, gradient boosting; plus a PyTorch MLP
   for the regression function only) are evaluated against the baseline
   on the same splits.
3. Headline evaluation is ``TimeSeriesSplit`` with ``gap`` equal to the
   feature look-back; robustness is ``StratifiedGroupKFold`` grouped by
   organisation. All preprocessing is fit inside each training fold
   (the design-matrix builder is refit per fold — the Pipeline
   discipline, implemented explicitly because the Statsmodels baseline
   does not live in an sklearn Pipeline).
4. Pre-registered primary metrics: PR-AUC (average precision) for the
   two classification functions, MAE for forecast error. A candidate
   serves only if its improvement over the baseline exceeds the 95%
   bootstrap CI of the difference (cluster bootstrap by organisation,
   percentile method, spawned RNG streams), and — for classifiers —
   only if its post-calibration (sigmoid ``CalibratedClassifierCV``)
   Brier score is no worse than the baseline's. Otherwise the endpoint
   abstains to the baseline and says so.

Serving design call (stated in the service README): endpoints re-run
the recorded comparison for their function on the synthetic
demonstration data (cached per seed), take the serving model from that
comparison's admission decision, refit it on the full demonstration
dataset, and predict the caller's recorded input rows. Deterministic
for a given seed.

Organisational outcomes only. No per-person data or scores.

Torch posture: torch is a candidate-only dependency. The two
classification zoos contain no torch model at all; the forecast-error
zoo's ``pytorch_mlp`` candidate joins only when torch is importable,
so this module — and the whole service — imports and serves in
environments without torch. The committed comparison artifact was
generated with torch present and stays byte-reproducible in such an
environment (research/REPRODUCTION.md); a torch-less comparison
reports ``torch: not-installed`` in its library block and names the
omitted candidate in ``omittedModels`` rather than failing.
"""

from __future__ import annotations

import importlib.util
import platform
from dataclasses import dataclass, field

import numpy as np
import statsmodels.api as sm
from sklearn.base import BaseEstimator, ClassifierMixin, RegressorMixin
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, mean_absolute_error, mean_squared_error, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import StratifiedGroupKFold, TimeSeriesSplit
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

from . import prediction_data as pdata
from .receipts import build_receipt, library_versions

ARTIFACT_ID = "advisor-science-model-comparison"
ARTIFACT_VERSION = "1.0.0"
BOOTSTRAP_RESAMPLES = 1000
OPERATING_THRESHOLD = 0.5

_RECEIPT_ALGORITHM_IDS = {
    "recurrence": "prediction.recurrence",
    "remediation_outcome": "prediction.remediation-outcome",
    "forecast_error": "prediction.forecast-error",
}


def _torch_available() -> bool:
    """True when torch is importable in this environment."""
    try:
        return importlib.util.find_spec("torch") is not None
    except (ImportError, ValueError):
        return False


# --------------------------------------------------------------------------
# Design matrix (preprocessing; refit per fold, like a Pipeline step)
# --------------------------------------------------------------------------


@dataclass
class DesignMatrix:
    numeric_features: list[str]
    categorical_feature: str | None
    levels: list[str]
    mean: np.ndarray
    std: np.ndarray
    names: list[str] = field(default_factory=list)

    @classmethod
    def fit(cls, ds: pdata.Dataset, idx: np.ndarray) -> "DesignMatrix":
        X = ds.X_numeric[idx]
        mean = X.mean(axis=0)
        std = X.std(axis=0)
        std = np.where(std == 0.0, 1.0, std)
        levels = sorted(set(ds.categorical_values[i] for i in idx)) if ds.categorical_feature else []
        names = list(ds.numeric_features) + [f"{ds.categorical_feature}={lv}" for lv in levels[1:]]
        return cls(list(ds.numeric_features), ds.categorical_feature, levels, mean, std, names)

    def transform(self, X_numeric: np.ndarray, cats: list[str]) -> np.ndarray:
        Z = (X_numeric - self.mean) / self.std
        if self.categorical_feature:
            onehot = np.zeros((len(cats), max(0, len(self.levels) - 1)))
            for j, lv in enumerate(self.levels[1:]):
                onehot[:, j] = [1.0 if c == lv else 0.0 for c in cats]
            Z = np.hstack([Z, onehot])
        return Z


# --------------------------------------------------------------------------
# Interpretable baselines (Statsmodels) as sklearn-shaped estimators
# --------------------------------------------------------------------------


class StatsLogit(BaseEstimator, ClassifierMixin):
    """Statsmodels Logit on an already-built design matrix."""

    def fit(self, X: np.ndarray, y: np.ndarray):
        Xc = sm.add_constant(X, has_constant="add")
        try:
            res = sm.Logit(y, Xc).fit(disp=0, maxiter=200)
            if not np.all(np.isfinite(res.params)) or np.max(np.abs(res.params)) > 50:
                raise ValueError("separation suspected")
            self._res = res
        except Exception:
            self._res = sm.Logit(y, Xc).fit_regularized(alpha=0.1, disp=0)
        self.classes_ = np.array([0.0, 1.0])
        self.n_features_in_ = X.shape[1]
        return self

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        Xc = sm.add_constant(X, has_constant="add")
        p = np.asarray(self._res.predict(Xc), dtype=float)
        return np.column_stack([1.0 - p, p])

    def predict(self, X: np.ndarray) -> np.ndarray:
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(float)


class StatsOLS(BaseEstimator, RegressorMixin):
    """Statsmodels OLS on an already-built design matrix."""

    def fit(self, X: np.ndarray, y: np.ndarray):
        Xc = sm.add_constant(X, has_constant="add")
        self._res = sm.OLS(y, Xc).fit(cov_type="HC3")
        self.n_features_in_ = X.shape[1]
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        Xc = sm.add_constant(X, has_constant="add")
        return np.asarray(self._res.predict(Xc), dtype=float)


class TorchMLPRegressor(BaseEstimator, RegressorMixin):
    """Small deterministic PyTorch MLP regressor (CPU only).

    Deterministic per the research protocol: explicit seed,
    ``torch.use_deterministic_algorithms(True)``, single thread.
    """

    def __init__(self, hidden: int = 24, epochs: int = 80, seed: int = 0):
        self.hidden = hidden
        self.epochs = epochs
        self.seed = seed

    def fit(self, X: np.ndarray, y: np.ndarray):
        import torch
        from torch import nn

        torch.manual_seed(self.seed)
        torch.use_deterministic_algorithms(True)
        torch.set_num_threads(1)
        self._y_mean = float(np.mean(y))
        self._y_std = float(np.std(y) or 1.0)
        Xt = torch.tensor(X, dtype=torch.float32)
        yt = torch.tensor((y - self._y_mean) / self._y_std, dtype=torch.float32).reshape(-1, 1)
        net = nn.Sequential(
            nn.Linear(X.shape[1], self.hidden),
            nn.ReLU(),
            nn.Linear(self.hidden, self.hidden // 2),
            nn.ReLU(),
            nn.Linear(self.hidden // 2, 1),
        )
        opt = torch.optim.Adam(net.parameters(), lr=0.01, weight_decay=1e-4)
        loss_fn = nn.MSELoss()
        for _ in range(self.epochs):
            opt.zero_grad()
            loss = loss_fn(net(Xt), yt)
            loss.backward()
            opt.step()
        self._net = net
        self.n_features_in_ = X.shape[1]
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        import torch

        with torch.no_grad():
            out = self._net(torch.tensor(X, dtype=torch.float32)).numpy().ravel()
        return out * self._y_std + self._y_mean


# --------------------------------------------------------------------------
# Model zoo
# --------------------------------------------------------------------------


def _models(function: str, seed: int) -> dict[str, tuple[str, object]]:
    """name -> (role, estimator). Roles: baseline, baseline2, candidate."""
    if function in ("recurrence", "remediation_outcome"):
        return {
            "statsmodels_logit": ("baseline", StatsLogit()),
            "decision_tree_depth3": ("baseline2", DecisionTreeClassifier(max_depth=3, random_state=seed)),
            "random_forest": ("candidate", RandomForestClassifier(n_estimators=80, random_state=seed, n_jobs=1)),
            "gradient_boosting": ("candidate", HistGradientBoostingClassifier(max_iter=100, random_state=seed)),
        }
    zoo = {
        "statsmodels_ols": ("baseline", StatsOLS()),
        "decision_tree_depth3": ("baseline2", DecisionTreeRegressor(max_depth=3, random_state=seed)),
        "random_forest": ("candidate", RandomForestRegressor(n_estimators=80, random_state=seed, n_jobs=1)),
        "gradient_boosting": ("candidate", HistGradientBoostingRegressor(max_iter=100, random_state=seed)),
    }
    if _torch_available():
        zoo["pytorch_mlp"] = ("candidate", TorchMLPRegressor(seed=seed))
    return zoo


def _is_clf(function: str) -> bool:
    return function in ("recurrence", "remediation_outcome")


def _predict_scores(est, Z: np.ndarray, clf: bool) -> np.ndarray:
    if clf:
        return np.asarray(est.predict_proba(Z)[:, 1], dtype=float)
    return np.asarray(est.predict(Z), dtype=float)


def _clf_metrics(y: np.ndarray, p: np.ndarray) -> dict:
    pred = (p >= OPERATING_THRESHOLD).astype(float)
    out = {
        "prAuc": float(average_precision_score(y, p)),
        "brier": float(brier_score_loss(y, p)),
        "logLoss": float(log_loss(y, np.clip(p, 1e-12, 1 - 1e-12))),
        "rocAuc": float(roc_auc_score(y, p)) if len(set(y.tolist())) > 1 else None,
        "precisionAtThreshold": float(precision_score(y, pred, zero_division=0)),
        "recallAtThreshold": float(recall_score(y, pred, zero_division=0)),
    }
    return out


def _reg_metrics(y: np.ndarray, p: np.ndarray) -> dict:
    return {
        "mae": float(mean_absolute_error(y, p)),
        "rmse": float(np.sqrt(mean_squared_error(y, p))),
    }


def _primary(function: str, metrics: dict) -> float:
    return metrics["prAuc"] if _is_clf(function) else metrics["mae"]


def _improvement(function: str, baseline_primary: float, candidate_primary: float) -> float:
    """Positive means the candidate is better on the primary metric."""
    if _is_clf(function):
        return candidate_primary - baseline_primary
    return baseline_primary - candidate_primary


def _bootstrap_diff_ci(
    function: str,
    y: np.ndarray,
    groups: np.ndarray,
    base_scores: np.ndarray,
    cand_scores: np.ndarray,
    rng: np.random.Generator,
) -> tuple[float, float]:
    """Cluster (organisation) bootstrap CI of the primary-metric improvement."""
    uniq = sorted(set(groups.tolist()))
    by_group = {g: np.where(groups == g)[0] for g in uniq}
    diffs = []
    for _ in range(BOOTSTRAP_RESAMPLES):
        picked = rng.choice(len(uniq), size=len(uniq), replace=True)
        idx = np.concatenate([by_group[uniq[i]] for i in picked])
        yy, bb, cc = y[idx], base_scores[idx], cand_scores[idx]
        if _is_clf(function):
            if len(set(yy.tolist())) < 2:
                continue
            diff = average_precision_score(yy, cc) - average_precision_score(yy, bb)
        else:
            diff = mean_absolute_error(yy, bb) - mean_absolute_error(yy, cc)
        diffs.append(float(diff))
    if not diffs:
        return (float("nan"), float("nan"))
    lo, hi = np.percentile(np.array(diffs), [2.5, 97.5], method="linear")
    return float(lo), float(hi)


def _oof_predictions(
    ds: pdata.Dataset,
    splitter,
    seed: int,
    *,
    calibrate_candidates: bool,
) -> dict[str, dict]:
    """Out-of-fold scores per model under one splitter. Returns
    {model: {"scores": array, "calibratedBrier": float|None, "uncalibratedBrier": ...}}"""
    n = ds.n
    results: dict[str, dict] = {}
    models = _models(ds.function, seed)
    for name in models:
        results[name] = {"scores": np.full(n, np.nan), "cal_scores": np.full(n, np.nan)}
    if isinstance(splitter, TimeSeriesSplit):
        splits = splitter.split(np.zeros(n))
    else:
        splits = splitter.split(np.zeros(n), ds.y, groups=ds.group)
    for train_idx, test_idx in splits:
        train_idx, test_idx = np.asarray(train_idx), np.asarray(test_idx)
        dm = DesignMatrix.fit(ds, train_idx)
        Ztr = dm.transform(ds.X_numeric[train_idx], [ds.categorical_values[i] for i in train_idx])
        Zte = dm.transform(ds.X_numeric[test_idx], [ds.categorical_values[i] for i in test_idx])
        ytr = ds.y[train_idx]
        for name, (role, est) in _models(ds.function, seed).items():
            est.fit(Ztr, ytr)
            results[name]["scores"][test_idx] = _predict_scores(est, Zte, _is_clf(ds.function))
            if calibrate_candidates and _is_clf(ds.function) and role == "candidate":
                # CalibratedClassifierCV cross-fits internally (cv != 'prefit'),
                # so the calibrator never treats the base model's own
                # training rows as held-out calibration data.
                from sklearn.base import clone

                cal = CalibratedClassifierCV(clone(est), method="sigmoid", cv=3)
                cal.fit(Ztr, ytr)
                results[name]["cal_scores"][test_idx] = np.asarray(cal.predict_proba(Zte)[:, 1], dtype=float)
    return results


def run_comparison(function: str, seed: int = pdata.DEFAULT_SEED, *, signal: bool = True) -> dict:
    """Run the full admission comparison for one function. Deterministic."""
    import sklearn
    import scipy
    import statsmodels

    torch_version: str | None = None
    if _torch_available():
        import torch

        torch_version = torch.__version__

    ds = pdata.GENERATORS[function](seed, signal=signal)
    clf = _is_clf(function)
    root = np.random.SeedSequence(seed + 7919)
    rng_boot = np.random.default_rng(root.spawn(1)[0])

    baseline_name = "statsmodels_logit" if clf else "statsmodels_ols"
    ts = TimeSeriesSplit(n_splits=4, gap=pdata.LOOKBACK)
    oof = _oof_predictions(ds, ts, seed, calibrate_candidates=True)
    covered = ~np.isnan(oof[baseline_name]["scores"])
    y, groups = ds.y[covered], ds.group[covered]

    if clf:
        robust_splitter = StratifiedGroupKFold(n_splits=3, shuffle=True, random_state=seed)
    else:
        from sklearn.model_selection import GroupKFold

        robust_splitter = GroupKFold(n_splits=3)
    robust_oof = _oof_predictions(ds, robust_splitter, seed, calibrate_candidates=False)
    rcovered = ~np.isnan(robust_oof[baseline_name]["scores"])
    base_scores = oof[baseline_name]["scores"][covered]
    base_metrics = _clf_metrics(y, base_scores) if clf else _reg_metrics(y, base_scores)

    per_model: dict[str, dict] = {}
    for name, (role, _est) in _models(function, seed).items():
        scores = oof[name]["scores"][covered]
        metrics = _clf_metrics(y, scores) if clf else _reg_metrics(y, scores)
        entry: dict = {"role": role, "metrics": _round(metrics)}
        if clf:
            entry["metrics"]["prevalence"] = float(np.mean(y))
            cal = oof[name]["cal_scores"][covered]
            if role == "candidate" and not np.isnan(cal).all():
                entry["calibratedBrier"] = float(brier_score_loss(y, cal))
                entry["calibratedPrAuc"] = float(average_precision_score(y, cal))
                frac, mean_pred = calibration_curve(y, cal, n_bins=10, strategy="uniform")
                entry["reliabilityCurveCalibrated"] = {
                    "fractionPositive": [round(float(v), 6) for v in frac],
                    "meanPredicted": [round(float(v), 6) for v in mean_pred],
                }
        rscores = robust_oof[name]["scores"][rcovered]
        rmetrics = _clf_metrics(ds.y[rcovered], rscores) if clf else _reg_metrics(ds.y[rcovered], rscores)
        entry["groupedCvPrimary"] = round(float(_primary(function, rmetrics)), 6)
        per_model[name] = entry

    # Admission: candidates vs the frozen baseline.
    decisions: dict[str, dict] = {}
    serving = baseline_name
    best_passing: tuple[str, float] | None = None
    for name, (role, _est) in _models(function, seed).items():
        if role != "candidate":
            continue
        scores = oof[name]["scores"][covered]
        cand_primary = _primary(function, _clf_metrics(y, scores) if clf else _reg_metrics(y, scores))
        # Primary-metric comparison and its bootstrap CI use the candidate's
        # ranking scores; calibration enters only through the separate
        # Brier gate below (ml-methodology §3-§4: a PR-AUC winner with a
        # worse post-calibration Brier does not serve).
        scores_for_ci = scores
        lo, hi = _bootstrap_diff_ci(function, y, groups, base_scores, scores_for_ci, rng_boot)
        improvement = _improvement(function, _primary(function, base_metrics), cand_primary)
        passes_margin = bool(np.isfinite(lo) and lo > 0.0)
        passes_calibration = True
        cal_reason = None
        if clf:
            cand_brier = per_model[name].get("calibratedBrier")
            if cand_brier is not None and cand_brier > base_metrics["brier"]:
                passes_calibration = False
                cal_reason = (
                    f"post-calibration Brier {cand_brier:.4f} worse than baseline {base_metrics['brier']:.4f}"
                )
        admitted = passes_margin and passes_calibration
        decisions[name] = {
            "primaryMetricValue": round(float(cand_primary), 6),
            "improvementOverBaseline": round(float(improvement), 6),
            "bootstrapCi95OfImprovement": [round(lo, 6), round(hi, 6)],
            "passesMargin": passes_margin,
            "passesCalibrationGate": passes_calibration,
            "calibrationGateNote": cal_reason,
            "admitted": admitted,
        }
        if admitted and (best_passing is None or _improvement(function, best_passing[1], cand_primary) > 0):
            best_passing = (name, cand_primary)
    if best_passing is not None:
        serving = best_passing[0]
        served_by = "ml"
        abstention = None
    else:
        served_by = "baseline"
        abstention = "candidate did not beat baseline by more than the 95% bootstrap CI of the difference, or failed the calibration gate"
    report = {
        "artifactId": ARTIFACT_ID,
        "artifactVersion": ARTIFACT_VERSION,
        "function": function,
        "dataset": {
            "generatorVersion": pdata.GENERATOR_VERSION,
            "seed": seed,
            "signal": signal,
            "n": ds.n,
            "hash": ds.hash(),
            "target": ds.target_name,
            "prevalence": round(float(np.mean(ds.y)), 6) if clf else None,
            "periodRange": [int(ds.time.min()), int(ds.time.max())],
            "organisations": sorted(set(ds.group.tolist())),
            "features": ds.numeric_features + ([ds.categorical_feature] if ds.categorical_feature else []),
            "featureAvailability": "all features computed from windows strictly before the prediction window (look-back = 3)",
        },
        "split": {
            "headline": f"TimeSeriesSplit(n_splits=4, gap={pdata.LOOKBACK})",
            "robustness": "StratifiedGroupKFold(n_splits=3, group=organisation)" if clf else "GroupKFold(n_splits=3, group=organisation)",
            "evaluatedRows": int(covered.sum()),
        },
        "primaryMetric": "prAuc" if clf else "mae",
        "admissionRule": (
            "candidate serves only if improvement over the frozen Statsmodels baseline exceeds the "
            "95% cluster-bootstrap CI of the difference (lower bound > 0) and, for classifiers, its "
            "post-calibration Brier is no worse than the baseline's; ties go to the baseline"
        ),
        "calibration": {
            "method": "sigmoid (CalibratedClassifierCV, cv=3)",
            "note": "isotonic requires >= 1000 calibration rows and is not used at this dataset size",
        } if clf else None,
        "models": per_model,
        "candidateDecisions": decisions,
        "decision": {
            "servedBy": served_by,
            "servingModel": serving,
            "abstentionReason": abstention,
        },
        "libraries": {
            "python": platform.python_version(),
            "numpy": np.__version__,
            "scipy": scipy.__version__,
            "statsmodels": statsmodels.__version__,
            "sklearn": sklearn.__version__,
            "torch": torch_version if torch_version is not None else "not-installed",
            "device": "cpu",
        },
        "outOfScope": (
            "Organizational outcomes only, on synthetic demonstration data. Not validated on real "
            "organizational outcomes. No per-person data, no per-person scores, no use for decisions "
            "about individuals."
        ),
        "limitations": (
            "Synthetic data with a documented data-generating process; results show the protocol "
            "operating as specified, not performance on real organisational outcomes."
        ),
    }
    if torch_version is None and not clf:
        report["omittedModels"] = [
            "pytorch_mlp (torch is not installed in this environment; the candidate was not evaluated)"
        ]
    return report


def _round(metrics: dict) -> dict:
    return {k: (round(float(v), 6) if isinstance(v, (int, float)) and v is not None else v) for k, v in metrics.items()}


# --------------------------------------------------------------------------
# Serving
# --------------------------------------------------------------------------

_comparison_cache: dict[tuple[str, int, bool], dict] = {}
_serving_cache: dict[tuple[str, int, bool], tuple[DesignMatrix, object, dict]] = {}


def get_comparison(function: str, seed: int = pdata.DEFAULT_SEED, *, signal: bool = True) -> dict:
    key = (function, seed, signal)
    if key not in _comparison_cache:
        _comparison_cache[key] = run_comparison(function, seed, signal=signal)
    return _comparison_cache[key]


def _fit_serving(function: str, seed: int, signal: bool):
    key = (function, seed, signal)
    if key in _serving_cache:
        return _serving_cache[key]
    comparison = get_comparison(function, seed, signal=signal)
    ds = pdata.GENERATORS[function](seed, signal=signal)
    dm = DesignMatrix.fit(ds, np.arange(ds.n))
    Z = dm.transform(ds.X_numeric, list(ds.categorical_values))
    serving_name = comparison["decision"]["servingModel"]
    est = _models(function, seed)[serving_name][1]
    est.fit(Z, ds.y)
    if _is_clf(function) and comparison["decision"]["servedBy"] == "ml":
        from sklearn.base import clone

        cal = CalibratedClassifierCV(clone(_models(function, seed)[serving_name][1]), method="sigmoid", cv=3)
        cal.fit(Z, ds.y)
        est = cal
    bundle = (dm, est, comparison)
    _serving_cache[key] = bundle
    return bundle


def predict(function: str, rows: list[dict], seed: int = pdata.DEFAULT_SEED, *, signal: bool = True) -> dict:
    """Predict recorded input rows with the comparison's serving model."""
    if function not in pdata.GENERATORS:
        raise ValueError(f"unknown function {function!r}")
    if not rows:
        raise ValueError("at least one input row is required")
    ds = pdata.GENERATORS[function](seed, signal=signal)
    numeric = ds.numeric_features
    X = []
    cats: list[str] = []
    for row in rows:
        missing = [f for f in numeric if f not in row]
        if missing:
            raise ValueError(f"input row missing features: {missing}")
        vals = [float(row[f]) for f in numeric]
        if not np.all(np.isfinite(vals)):
            raise ValueError("feature values must be finite numbers")
        X.append(vals)
        if ds.categorical_feature:
            if ds.categorical_feature not in row:
                raise ValueError(f"input row missing feature: {ds.categorical_feature}")
            cats.append(str(row[ds.categorical_feature]))
    dm, est, comparison = _fit_serving(function, seed, signal)
    Z = dm.transform(np.array(X, dtype=float), cats)
    decision = comparison["decision"]
    base = {
        "function": function,
        "servedBy": decision["servedBy"],
        "servingModel": decision["servingModel"],
        "abstentionReason": decision["abstentionReason"],
        "comparisonReference": {
            "artifactId": comparison["artifactId"],
            "artifactVersion": comparison["artifactVersion"],
            "datasetHash": comparison["dataset"]["hash"],
            "seed": seed,
        },
        "seed": seed,
    }
    if _is_clf(function):
        probs = np.asarray(est.predict_proba(Z)[:, 1], dtype=float)
        base["predictions"] = [
            {
                "probability": round(float(p), 6),
                "predictedOutcome": int(p >= OPERATING_THRESHOLD),
                "calibrated": bool(decision["servedBy"] == "ml"),
            }
            for p in probs
        ]
    else:
        preds = np.asarray(est.predict(Z), dtype=float)
        base["predictions"] = [
            {"predictedAbsoluteError": round(float(max(0.0, p)), 6)} for p in preds
        ]
    base["receipt"] = build_receipt(
        algorithm_id=_RECEIPT_ALGORITHM_IDS[function],
        input_obj={"function": function, "rows": rows, "seed": seed},
        output_obj=base,
        libraries=library_versions("numpy", "scipy", "scikit-learn", "statsmodels", "torch"),
    )
    return base
