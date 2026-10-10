"""Keying, scoring, cleaning, ordering and stage-fitting logic on hand-built data."""
import numpy as np
import pandas as pd
import pytest

import pipeline as P


def test_key_table_matches_spec():
    assert P.ITEM_IDS[0] == "EXT1" and P.ITEM_IDS[10] == "EST1" and P.ITEM_IDS[49] == "OPN10"
    assert "".join("+" if k == 1 else "-" for k in P.KEYS["EXT"]) == "+-+-+-+-+-"
    assert "".join("+" if k == 1 else "-" for k in P.KEYS["EST"]) == "+-+-++++++"
    assert "".join("+" if k == 1 else "-" for k in P.KEYS["AGR"]) == "-+-+-+-+++"
    assert "".join("+" if k == 1 else "-" for k in P.KEYS["CSN"]) == "+-+-+-+-++"
    assert "".join("+" if k == 1 else "-" for k in P.KEYS["OPN"]) == "+-+-+-++++"
    assert len(P.ITEM_TEXT) == 50
    assert P.ITEM_TEXT[0] == "I am the life of the party."
    assert P.ITEM_TEXT[49] == "I am full of ideas."


def test_all_threes_scores_three():
    assert np.allclose(P.score_items(np.full((1, 50), 3)), 3.0)


def test_reverse_keys_extreme_profiles():
    # Agree with every forward item and disagree with every reverse item -> 5 on every trait.
    hi = np.where(P.ITEM_KEYED == 1, 5, 1)[None, :]
    lo = np.where(P.ITEM_KEYED == 1, 1, 5)[None, :]
    assert np.allclose(P.score_items(hi), 5.0)
    assert np.allclose(P.score_items(lo), 1.0)
    # All 5s: each trait = (5*n_fwd + 1*n_rev) / 10
    n_fwd = (P.ITEM_KEYED.reshape(5, 10) == 1).sum(1)
    assert np.allclose(P.score_items(np.full((1, 50), 5)), (5 * n_fwd + (10 - n_fwd)) / 10)


def test_single_item_contribution_hand_computed():
    x = np.full(50, 3.0)
    x[1] = 5  # EXT2 "I don't talk a lot." (reverse) -> contributes 1 instead of 3
    x[10] = 5  # EST1 forward -> +2
    x[20] = 1  # AGR1 reverse -> 6-1 = 5, +2
    x[49] = 1  # OPN10 forward -> -2
    s = P.score_items(x[None, :])[0]
    assert np.allclose(s, [2.8, 3.2, 3.2, 3.0, 2.8])


def _row(items, ipc=1, t=300):
    d = {c: v for c, v in zip(P.ITEM_IDS, items)}
    d["IPC"] = ipc
    d["testelapse"] = t
    return d


def test_cleaning_filters():
    rng = np.random.default_rng(0)
    good = lambda: list(rng.integers(1, 6, 50))
    rows = [
        _row(good()),                          # keep
        _row(good(), ipc=2),                   # IPC
        _row([0] + good()[1:]),                # missing (0)
        _row([np.nan] + good()[1:]),           # missing (NaN)
        _row([3] * 50),                        # straight-liner
        _row(good(), t=20),                    # too fast
        _row(good(), t=7200),                  # too slow
        _row(good(), t=50),                    # boundary keep
        _row(good(), t=3600),                  # boundary keep
    ]
    df, steps = P.clean(pd.DataFrame(rows))
    assert len(df) == 3
    removed = {s["step"].split(" ")[0]: s["removed"] for s in steps}
    assert steps[0]["remaining"] == 9
    assert [s["removed"] for s in steps[1:]] == [1, 2, 0, 1, 2]
    assert steps[-1]["remaining"] == 3
    assert removed["raw"] == 0


def _synthetic(n=20000, seed=1):
    rng = np.random.default_rng(seed)
    latent = rng.normal(size=(n, 5))
    load = np.where(P.ITEM_KEYED == 1, 1.0, -1.0)
    noise = rng.normal(scale=1.0, size=(n, 50))
    X = np.clip(np.round(3 + 0.9 * (latent[:, P.ITEM_TRAIT] * load + noise * 0.8)), 1, 5)
    return X, P.score_items(X)


def test_stage50_equals_exact_scoring():
    X, Y = _synthetic(2000)
    order = list(np.random.default_rng(3).permutation(50))
    b0, B = P.exact_stage(order)
    pred = b0 + X[:, order] @ B.T
    assert np.allclose(pred, Y, atol=1e-12)


def test_greedy_r2_monotone_and_full_at_50():
    X, Y = _synthetic()
    m = P.moments(X, Y)
    order, r2 = P.greedy_order(m)
    assert sorted(order) == list(range(50))
    assert all(b >= a - 1e-9 for a, b in zip(r2, r2[1:]))
    assert r2[-1] == pytest.approx(1.0, abs=1e-8)


def test_fit_prefix_coef_alignment_with_order():
    # Y depends on known items with known weights; the fitted coefs must line up with order positions.
    rng = np.random.default_rng(5)
    X = rng.integers(1, 6, size=(5000, 50)).astype(float)
    W = np.zeros((5, 50))
    W[0, 7], W[1, 3], W[2, 40], W[3, 12], W[4, 7] = 0.5, -0.3, 0.2, 0.7, 0.1
    Y = 1.0 + X @ W.T
    m = P.moments(X, Y)
    order = [40, 3, 12, 7, 0, 1]
    b0, B = P.fit_prefix(m, order)
    assert np.allclose(b0, 1.0, atol=1e-8)
    for t in range(5):
        assert np.allclose(B[t], W[t, order], atol=1e-8)


def test_baseline_prorated_and_fallback():
    X = np.where(P.ITEM_KEYED == 1, 5, 1)[None, :].astype(float)
    pop = np.array([3.1, 2.9, 3.8, 3.3, 3.9])
    b = P.prorated_baseline(X, [0, 1, 10], pop)  # EXT1, EXT2 (rev), EST1
    assert np.allclose(b[0], [5.0, 5.0, 3.8, 3.3, 3.9])


def test_quantiles_strictly_increasing_and_percentile_lookup():
    rng = np.random.default_rng(0)
    y = np.round(np.clip(rng.normal(3.2, 0.7, 50000), 1, 5) * 10) / 10
    q = P.build_quantiles(y)
    assert len(q) == 1001 and np.all(np.diff(q) > 0)
    assert P.percentile_from_quantiles(q.tolist(), q[0] - 1) == 0.0
    assert P.percentile_from_quantiles(q.tolist(), 99) == 100.0
    assert P.percentile_from_quantiles(q.tolist(), q[500]) == pytest.approx(50.0)
    mid = (q[250] + q[251]) / 2
    assert P.percentile_from_quantiles(q.tolist(), mid) == pytest.approx(25.05)
    s = rng.uniform(1, 5, 500)
    assert np.allclose([P.percentile_from_quantiles(q.tolist(), v) for v in s], P.percentiles_vec(q, s))
    # empirical check: percentile of median ~ 50
    assert P.percentile_from_quantiles(q.tolist(), float(np.median(y))) == pytest.approx(50, abs=6)


def test_round_sig():
    assert P.round_sig(0.123456789) == 0.123457
    assert P.round_sig(-0.000123456789) == -0.000123457
    assert P.round_sig(0.0) == 0.0


def test_strength_of_rules():
    # point beyond 85 / 15 and cautious end beyond 80 / 20 -> Strongly; 70 / 30 with 65 / 35 -> Clearly
    assert P.strength_of(95, (88, 99)) == "Strongly"
    assert P.strength_of(95, (80, 99)) == "Strongly"
    assert P.strength_of(95, (78, 99)) == "Clearly"
    assert P.strength_of(95, (60, 99)) == "Leaning"
    assert P.strength_of(84, (82, 90)) == "Clearly"
    assert P.strength_of(3, (0, 20)) == "Strongly"
    assert P.strength_of(3, (0, 25)) == "Clearly"
    assert P.strength_of(1, (0, 40)) == "Leaning"
    # a point band (k = 50) reduces to the point thresholds
    for p_, want in [(85, "Strongly"), (84, "Clearly"), (70, "Clearly"), (69, "Leaning"),
                     (15, "Strongly"), (16, "Clearly"), (30, "Clearly"), (31, "Leaning"), (50, "Leaning")]:
        assert P.strength_of(p_, (p_, p_)) == want, p_
    # the band is order-insensitive and widened to include the point
    assert P.strength_of(90, (99, 86)) == "Strongly"
    assert P.strength_of(60, (90, 95)) == "Leaning"


def test_fit_band_and_interp():
    rng = np.random.default_rng(0)
    p = rng.uniform(0, 100, 20000)
    res = rng.normal(0, 0.1 + 0.003 * p)  # error grows with the predicted percentile
    b = P.fit_band(p, res, nb=10)
    assert len(b["at"]) == 10 and all(x < y for x, y in zip(b["at"], b["at"][1:]))
    assert all(lo <= 0 <= hi for lo, hi in zip(b["lo"], b["hi"]))
    assert b["hi"][-1] - b["lo"][-1] > 2 * (b["hi"][0] - b["lo"][0])
    assert b["hi"][0] == pytest.approx(0.1 + 0.003 * 5, rel=0.15)
    # few distinct predictions (k = 1): tied bin centres merge, centres stay strictly increasing
    p2 = rng.integers(0, 5, 10000).astype(float) * 20
    b2 = P.fit_band(p2, rng.normal(0, 0.3, 10000), nb=12)
    assert len(b2["at"]) <= 12 and all(x < y for x, y in zip(b2["at"], b2["at"][1:]))
    assert P.interp_clamped(-5, [0, 10], [1, 3]) == 1
    assert P.interp_clamped(5, [0, 10], [1, 3]) == pytest.approx(2)
    assert P.interp_clamped(50, [0, 10], [1, 3]) == 3
    assert P.interp_clamped(7, [7], [2]) == 2
