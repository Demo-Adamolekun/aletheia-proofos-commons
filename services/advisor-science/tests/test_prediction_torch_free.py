"""Torch-less operation (Phase 4 hardening).

The service must import, compare, and serve in an environment where
torch is not installed: the classification zoos never contained a
torch model, and the forecast-error zoo's pytorch_mlp candidate is
optional. Before this change, run_comparison imported torch
unconditionally — for nothing but a version string — so even the two
classification functions failed torch-less.

The test simulates the torch-less environment in a subprocess (the
suite's own interpreter has torch): a meta-path finder refuses every
torch import before the service is imported, which is what an
environment without the package looks like to importlib. (Poisoning
sys.modules["torch"] = None instead would NOT simulate absence —
scipy's array-api probe dereferences the entry and crashes; a real
torch-less environment has no entry at all.)
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parents[1]

SNIPPET = r"""
import sys


class _TorchBlocker:
    def find_spec(self, name, path=None, target=None):
        if name == "torch" or name.startswith("torch."):
            raise ModuleNotFoundError("No module named 'torch' (simulated absence)")
        return None


sys.meta_path.insert(0, _TorchBlocker())

import json

from app.prediction import _models, _torch_available, predict, run_comparison

assert _torch_available() is False

# The classification zoos are unchanged (they never had a torch model).
assert "pytorch_mlp" not in _models("recurrence", 7)
assert "pytorch_mlp" not in _models("remediation_outcome", 7)
# The forecast zoo omits the torch candidate, and says so in its report.
assert "pytorch_mlp" not in _models("forecast_error", 7)

report = run_comparison("forecast_error", seed=99, signal=False)
assert report["libraries"]["torch"] == "not-installed"
assert any("pytorch_mlp" in note for note in report["omittedModels"])
assert report["decision"]["servingModel"] != "pytorch_mlp"

rows = {
    "recurrence": {
        "prior_failure_count": 2.0, "windows_since_last_failure": 1.0,
        "evidence_coverage": 0.35, "remediation_in_prior_window": 0.0,
        "organisation_log_size": 6.1, "family_base_rate": 0.10,
        "period_fraction": 0.5, "seasonal_sin": 0.0,
        "control_family": "access_control",
    },
    "remediation_outcome": {
        "severity": 4.0, "evidence_coverage": 0.4, "effort_log_days": 3.0,
        "prior_failure_count": 2.0, "implementation_window_days": 60.0,
        "organisation_log_size": 6.1, "intervention_type": "technical",
    },
    "forecast_error": {
        "horizon_days": 60.0, "historical_volatility": 0.6,
        "evidence_coverage": 0.4, "trend_magnitude": 1.0,
        "organisation_log_size": 6.1, "forecast_log_value": 5.0,
        "control_family": "access_control",
    },
}
receipts = {}
for function, row in rows.items():
    out = predict(function, [row], seed=99, signal=False)
    assert out["predictions"], function
    receipt = out["receipt"]
    assert receipt["algorithmId"].startswith("prediction."), receipt
    # The receipt's library block reads installed-distribution metadata
    # (importlib.metadata), which this simulation does not hide — the
    # import-based "not-installed" reporting is asserted on the
    # comparison report above, where it is computed from importability.
    assert isinstance(receipt["libraries"]["torch"], str), receipt
    receipts[function] = receipt["computationId"]
print(json.dumps({"ok": True, "receipts": receipts}))
"""


def test_service_runs_without_torch():
    env = dict(os.environ)
    env["PYTHONPATH"] = str(SERVICE_ROOT) + os.pathsep + env.get("PYTHONPATH", "")
    proc = subprocess.run(
        [sys.executable, "-c", SNIPPET],
        capture_output=True,
        text=True,
        env=env,
        timeout=600,
    )
    assert proc.returncode == 0, proc.stderr[-3000:]
    result = json.loads(proc.stdout.strip().splitlines()[-1])
    assert result["ok"] is True
    assert set(result["receipts"]) == {"recurrence", "remediation_outcome", "forecast_error"}
