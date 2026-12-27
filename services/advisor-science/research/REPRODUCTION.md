# Reproducing the model comparison

The artifacts in this directory — `model-comparison.json` and
`model-comparison.md` — are generated, not hand-written. To regenerate them
from the synthetic demonstration dataset and compare against the committed
artifacts:

```sh
cd services/advisor-science
python -m pip install -r requirements.txt
python scripts/run_model_comparison.py --seed 20261226
```

The script rewrites both artifacts in place. The seed defaults to
`20261226` (`app/prediction_data.py`, `DEFAULT_SEED`), so `--seed` may be
omitted; passing it explicitly is the recorded configuration. Output is
byte-stable for a given seed and library set: the comparison is fully
deterministic at this seed.

**Recorded verification (2026-12-26):** a clean re-run in a fresh
environment (Python 3.12; scikit-learn 1.6.1 and torch 2.6.0+cpu as pinned
in `requirements.txt`) regenerated both artifacts **byte-identical** to the
committed files — `model-comparison.json` md5 `228fefad72ac0824e8d36adbf245f127`,
`model-comparison.md` md5 `ff8f2526ba3c7919ee46cd29d4ed1e73`. The admission
outcomes recorded in the artifacts (interpretable baseline serves for
recurrence and remediation prediction; random forest serves for forecast
error) are the outcomes the re-run produced.
