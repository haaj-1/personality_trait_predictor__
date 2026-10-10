"""Checks that need the raw data (skipped without it): recompute the held-out test split and
evaluate the exported model.json exactly as the web app would.

Set PTP_DATA=/path/to/data-final.csv (or place it at ml/data/data-final.csv) to run.
"""
import os
from pathlib import Path

import numpy as np
import pytest

import pipeline as P

DATA = Path(os.environ.get("PTP_DATA", Path(__file__).resolve().parents[1] / "data" / "data-final.csv"))


@pytest.fixture(scope="module")
def split():
    if not DATA.exists():
        pytest.skip(f"{DATA} not found (set PTP_DATA)")
    df, _ = P.clean(P.load_raw(DATA))
    X = df[P.ITEM_IDS].to_numpy(dtype=float)
    Y = P.score_items(X)
    perm = np.random.default_rng(42).permutation(len(X))  # same split as pipeline.py --seed 42
    te = np.sort(perm[: int(round(len(X) * 0.2))])
    return X[te], Y[te]


def _labels(model, k, X):
    order, Q = model["order"], [np.array(n["quantiles"]) for n in model["norms"]]
    st = model["stages"][k - 1]["traits"]
    P_ = np.clip(np.column_stack([st[t]["intercept"] + X[:, order[:k]] @ np.array(st[t]["coef"]) for t in range(5)]), 1, 5)
    pct = np.column_stack([P.percentiles_vec(Q[t], P_[:, t]) for t in range(5)])
    lo, hi = np.empty_like(pct), np.empty_like(pct)
    for t in range(5):
        b = st[t]["band"]
        lo[:, t] = P.percentiles_vec(Q[t], np.clip(P_[:, t] + np.interp(pct[:, t], b["at"], b["lo"]), 1, 5))
        hi[:, t] = P.percentiles_vec(Q[t], np.clip(P_[:, t] + np.interp(pct[:, t], b["at"], b["hi"]), 1, 5))
    return P_, pct, lo, hi


def test_strongly_high_and_low_are_told_about_equally_often_at_k20(model, split):
    X, Y = split
    Q = [np.array(n["quantiles"]) for n in model["norms"]]
    true_pct = np.column_stack([P.percentiles_vec(Q[t], Y[:, t]) for t in range(5)])
    _, pct, lo, hi = _labels(model, 20, X)
    sh, sl = P.strongly_vec(pct, lo, hi)
    # spot-check the vectorised path against the scalar mirror of the TS code
    for r in range(0, len(X), 9973):
        for t in range(5):
            want = P.strength_of(pct[r, t], (lo[r, t], hi[r, t]))
            assert (want == "Strongly" and (pct[r, t] >= 50)) == bool(sh[r, t])
    for t in range(5):
        top, bot = true_pct[:, t] >= 95, true_pct[:, t] <= 5
        h, l_ = sh[top, t].mean(), sl[bot, t].mean()
        assert abs(h - l_) <= 0.25, (P.TRAIT_CODES[t], h, l_)
        assert (true_pct[sh[:, t], t] >= 70).mean() >= 0.9
        assert (true_pct[sl[:, t], t] <= 30).mean() >= 0.9


def test_band_coverage_holds_in_every_decile_of_prediction(model, split):
    X, Y = split
    Q = [np.array(n["quantiles"]) for n in model["norms"]]
    true_pct = np.column_stack([P.percentiles_vec(Q[t], Y[:, t]) for t in range(5)])
    _, pct, lo, hi = _labels(model, 20, X)
    for t in range(5):
        dec = np.minimum((pct[:, t] // 10).astype(int), 9)
        for d in range(10):
            s = dec == d
            if s.sum() < 2000:
                continue
            cov = ((true_pct[s, t] >= lo[s, t]) & (true_pct[s, t] <= hi[s, t])).mean()
            assert 0.55 <= cov <= 0.85, (P.TRAIT_CODES[t], d, cov)
