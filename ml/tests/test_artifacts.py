"""The exported model.json obeys the SPEC contract, reproduces its parity cases and behaves sensibly."""
import math

import numpy as np
import pytest

import pipeline as P

TRAIT_KEYS = ["extraversion", "neuroticism", "agreeableness", "conscientiousness", "openness"]
TRAIT_CODES = ["EXT", "EST", "AGR", "CSN", "OPN"]


def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _five(xs):
    return isinstance(xs, list) and len(xs) == 5 and all(_num(v) for v in xs)


def validate(m):
    """Hand-written validator for the SPEC ModelJSON type."""
    assert set(m) >= {"version", "trainedAt", "dataset", "traits", "items", "order", "stages", "norms", "evaluation"}
    assert isinstance(m["version"], str) and isinstance(m["trainedAt"], str)
    ds = m["dataset"]
    assert isinstance(ds["name"], str) and ds["url"].startswith("https://")
    for f in ("nRaw", "nClean", "nTrain", "nTest"):
        assert isinstance(ds[f], int) and ds[f] > 0
    assert ds["nRaw"] >= ds["nClean"] == ds["nTrain"] + ds["nTest"]

    assert [t["key"] for t in m["traits"]] == TRAIT_KEYS
    assert [t["code"] for t in m["traits"]] == TRAIT_CODES
    assert all(isinstance(t["name"], str) and t["name"] for t in m["traits"])

    assert len(m["items"]) == 50
    for i, it in enumerate(m["items"]):
        assert it["index"] == i
        assert it["id"] == P.ITEM_IDS[i]
        assert isinstance(it["text"], str) and it["text"]
        assert it["trait"] == i // 10
        assert it["keyed"] in (1, -1) and it["keyed"] == P.ITEM_KEYED[i]
        assert 1 <= it["mean"] <= 5

    assert sorted(m["order"]) == list(range(50))

    assert len(m["stages"]) == 50
    for k, st in enumerate(m["stages"], start=1):
        assert st["k"] == k and len(st["traits"]) == 5
        for tr in st["traits"]:
            assert _num(tr["intercept"]) and _num(tr["rmse"]) and _num(tr["r2"])
            assert isinstance(tr["coef"], list) and len(tr["coef"]) == k and all(_num(c) for c in tr["coef"])
            assert tr["rmse"] >= 0 and tr["r2"] <= 1
            if "band" in tr:  # optional (v2.2+): residual quantiles conditional on the predicted percentile
                b = tr["band"]
                assert len(b["at"]) == len(b["lo"]) == len(b["hi"]) >= 1
                assert all(_num(v) for v in b["at"] + b["lo"] + b["hi"])
                assert all(x < y for x, y in zip(b["at"], b["at"][1:]))
                assert all(0 <= x <= 100 for x in b["at"])
                assert all(lo <= 0 <= hi for lo, hi in zip(b["lo"], b["hi"]))

    assert len(m["norms"]) == 5
    for nm in m["norms"]:
        assert _num(nm["mean"]) and _num(nm["sd"]) and nm["sd"] > 0
        assert len(nm["quantiles"]) == 1001 and all(_num(q) for q in nm["quantiles"])

    ev = m["evaluation"]
    assert ev["ks"] == [10, 15, 20, 25, 30, 40]
    for key in ("linear", "baseline"):
        assert [e["k"] for e in ev[key]] == ev["ks"]
        assert all(_five(e["r2"]) and _five(e["rmse"]) for e in ev[key])
    for e in ev.get("nonlinear", []):
        assert isinstance(e["name"], str) and e["k"] in ev["ks"] and _five(e["r2"]) and _five(e["rmse"])
    assert _five(ev["dominantShare"]) and abs(sum(ev["dominantShare"]) - 1) < 1e-3
    assert _num(ev["dominantAgreement"]) and 0 <= ev["dominantAgreement"] <= 1
    if "legacyDominantShare" in ev:
        assert _five(ev["legacyDominantShare"]) and abs(sum(ev["legacyDominantShare"]) - 1) < 1e-3
    # optional extras (v2.1+): most-distinctive stats per k, response-style thresholds
    if "byK" in ev:
        assert [e["k"] for e in ev["byK"]] == ev["ks"]
        for e in ev["byK"]:
            assert _five(e["dominantShare"]) and _five(e["distinctiveShare"])
            assert 0 <= e["dominantAgreement"] <= 1 and 0 <= e["distinctiveAgreement"] <= 1
    if "traitCorrelation" in ev:
        C = np.array(ev["traitCorrelation"])
        assert C.shape == (5, 5) and np.allclose(np.diag(C), 1) and np.allclose(C, C.T, atol=1e-5)
    for e in ev.get("shrinkage", []):
        assert _five(e["maxPercentile"]) and _five(e["topShownMedian"]) and _five(e["topTrueMedian"])
    if "responseStyle" in m:
        rs = m["responseStyle"]
        assert [e["k"] for e in rs] == list(range(1, 51))
        for e in rs:
            assert 1 <= e["meanLo"] <= e["meanHi"] <= 5 and 0 <= e["sdLo"] < 2


def test_model_json_contract(model):
    validate(model)


def test_stage50_is_exact_scoring(model):
    st = model["stages"][49]
    order = model["order"]
    for t in range(5):
        tr = st["traits"][t]
        assert tr["rmse"] == 0 and tr["r2"] == 1
        n_rev = sum(1 for i in range(50) if i // 10 == t and P.ITEM_KEYED[i] == -1)
        assert tr["intercept"] == pytest.approx(0.6 * n_rev, abs=1e-12)
        for j, item in enumerate(order):
            want = 0.1 * P.ITEM_KEYED[item] if item // 10 == t else 0.0
            assert tr["coef"][j] == pytest.approx(want, abs=1e-12)
    rng = np.random.default_rng(0)
    for _ in range(50):
        x = rng.integers(1, 6, 50)
        got = P.predict_scores(model, 50, {i: int(x[i]) for i in range(50)})
        assert np.allclose(got, P.score_items(x[None, :])[0], atol=1e-9)


def test_coef_alignment_with_order(model):
    # At every k >= 10, each trait's own-item coefficients carry the item's key sign,
    # and the largest-magnitude coefficient belongs to an item of that trait.
    order = model["order"]
    for k in (10, 25, 40):
        for t in range(5):
            coef = model["stages"][k - 1]["traits"][t]["coef"]
            own = [j for j in range(k) if order[j] // 10 == t]
            assert own, (k, t)
            for j in own:
                assert np.sign(coef[j]) == P.ITEM_KEYED[order[j]], (k, t, order[j])
            assert order[int(np.argmax(np.abs(coef)))] // 10 == t


def test_quantiles_monotone(model):
    for nm in model["norms"]:
        q = np.array(nm["quantiles"])
        assert np.all(np.diff(q) > 0)
        assert q[0] < 1.0 and q[-1] > 5.0  # continuity-corrected support covers [1, 5]
        assert q[0] <= nm["mean"] <= q[-1]


def test_rmse_shrinks_and_r2_high(model):
    for t in range(5):
        rm = [model["stages"][k - 1]["traits"][t]["rmse"] for k in range(1, 51)]
        assert rm[-1] == 0 and rm[24] < rm[9] < rm[0]
    r2_25 = np.mean([tr["r2"] for tr in model["stages"][24]["traits"]])
    assert 0.85 <= r2_25 <= 0.97


def test_dominant_share_roughly_uniform(model):
    ds = model["evaluation"]["dominantShare"]
    assert all(0.12 <= v <= 0.30 for v in ds), ds
    assert model["evaluation"]["dominantAgreement"] > 0.6


def test_most_distinctive_share_uniform_and_agreement_grows(model):
    ev = model["evaluation"]
    assert "byK" in ev and "distinctiveShare" in ev
    assert all(0.15 <= v <= 0.25 for v in ev["distinctiveShare"]), ev["distinctiveShare"]
    agree = [e["distinctiveAgreement"] for e in ev["byK"]]
    assert agree == sorted(agree) and agree[0] > 0.4
    for e in ev["byK"]:
        assert all(0.15 <= v <= 0.25 for v in e["distinctiveShare"]), e
        assert e["distinctiveAgreement"] <= e["dominantAgreement"] + 0.02


def test_response_style_flags_constant_answers(model):
    rs = model["responseStyle"]
    for k in (10, 20, 30, 50):
        e = rs[k - 1]
        assert e["sdLo"] > 0.2  # any all-identical prefix (sd 0) is flagged
        assert e["meanLo"] < 3 < e["meanHi"]  # all-3s fails only the SD check
        assert e["meanHi"] < 4.5 and e["meanLo"] > 1.5  # all-5s / all-1s fail the mean check too


def test_parity_cases_reproduce(model, parity_cases):
    assert len(parity_cases) >= 25
    for c in parity_cases:
        answers = {int(i): v for i, v in c["answers"].items()}
        assert set(answers) == set(model["order"][: c["k"]])
        sc = P.predict_scores(model, c["k"], answers)
        assert np.allclose(sc, c["scores"], atol=1e-9)
        pc = [P.percentile_from_quantiles(model["norms"][t]["quantiles"], sc[t]) for t in range(5)]
        assert np.allclose(pc, c["percentiles"], atol=1e-9)
        assert all(1 <= s <= 5 for s in sc) and all(0 <= p <= 100 for p in pc)
        bands = [P.score_band(model, c["k"], t, sc[t]) for t in range(5)]
        pb = [[P.percentile_from_quantiles(model["norms"][t]["quantiles"], b) for b in bands[t]] for t in range(5)]
        assert np.allclose(pb, c["percentileBands"], atol=1e-9)
        assert [P.strength_of(pc[t], pb[t]) for t in range(5)] == c["strengths"]
        for t in range(5):
            assert pb[t][0] <= pc[t] + 1e-9 and pc[t] <= pb[t][1] + 1e-9  # the band contains the point


def test_every_short_form_has_a_conditional_band(model):
    for k in range(1, 50):
        for tr in model["stages"][k - 1]["traits"]:
            assert "band" in tr, k
    # where the model is accurate the band is narrower than where it is not
    for t in range(5):
        w = lambda k: np.mean(np.array(model["stages"][k - 1]["traits"][t]["band"]["hi"])
                              - np.array(model["stages"][k - 1]["traits"][t]["band"]["lo"]))
        assert w(30) < w(10)


def test_band_coverage_is_about_68_percent(model):
    for e in model["evaluation"]["strength"]:
        for t, cov in enumerate(e["coverage"]):
            if model["stages"][e["k"] - 1]["traits"][t]["rmse"] == 0:
                continue  # trait fully answered at this k: exact
            assert 0.62 <= cov <= 0.76, (e["k"], TRAIT_CODES[t], cov)


def test_strongly_wording_is_symmetric_at_quick_length(model):
    """At k=20 (Quick), people truly in the top 5% must be told "Strongly high" about as often as people
    truly in the bottom 5% are told "Strongly low" (within 25 points), and the label must stay right."""
    e = next(e for e in model["evaluation"]["strength"] if e["k"] == 20)
    for t in range(5):
        hi, lo = e["strongHighRecall"][t], e["strongLowRecall"][t]
        assert abs(hi - lo) <= 0.25, (TRAIT_CODES[t], hi, lo)
        assert e["strongHighPrecision"][t] >= 0.9 and e["strongLowPrecision"][t] >= 0.9, (TRAIT_CODES[t], e)
    for e in model["evaluation"]["strength"]:
        if e["k"] >= 30:
            assert min(e["strongHighRecall"] + e["strongLowRecall"]) >= 0.85, e


def _profile(trait, high=True, k=25, model=None):
    """Answer the first k items: target-trait items at the keyed extreme, everything else neutral (3)."""
    ans = {}
    for i in model["order"][:k]:
        if i // 10 == trait:
            fwd = P.ITEM_KEYED[i] == 1
            ans[i] = (5 if fwd else 1) if high else (1 if fwd else 5)
        else:
            ans[i] = 3
    sc = P.predict_scores(model, k, ans)
    return [P.percentile_from_quantiles(model["norms"][t]["quantiles"], sc[t]) for t in range(5)]


@pytest.mark.parametrize("trait", range(5))
@pytest.mark.parametrize("k", [20, 25, 30, 50])
def test_sanity_profiles(model, trait, k):
    hi = _profile(trait, True, k, model)
    lo = _profile(trait, False, k, model)
    assert hi[trait] >= 85, (TRAIT_CODES[trait], k, hi)  # OPN is negatively skewed: its ceiling is compressed
    assert lo[trait] <= 10, (TRAIT_CODES[trait], k, lo)
    # the targeted trait is the most extreme one in both directions
    assert int(np.argmax(np.abs(np.array(hi) - 50))) == trait
    assert int(np.argmax(np.abs(np.array(lo) - 50))) == trait


def test_extravert_textbook_profile(model):
    # All E+ items 5, all E- items 1 (the case the old app got backwards).
    for k in (20, 25, 30, 50):
        ans = {}
        for i in model["order"][:k]:
            ans[i] = (5 if P.ITEM_KEYED[i] == 1 else 1) if i // 10 == 0 else 3
        sc = P.predict_scores(model, k, ans)
        assert sc[0] > 4.3


def test_contributions_sum_to_prediction(model):
    # contribution_j = coef_j * (answer - item mean); intercept + coef . mean is the baseline.
    rng = np.random.default_rng(1)
    k = 25
    order = model["order"][:k]
    means = [model["items"][i]["mean"] for i in order]
    ans = {i: int(rng.integers(1, 6)) for i in order}
    raw = []
    for t in range(5):
        tr = model["stages"][k - 1]["traits"][t]
        base = tr["intercept"] + sum(c * mu for c, mu in zip(tr["coef"], means))
        contrib = [c * (ans[i] - mu) for c, i, mu in zip(tr["coef"], order, means)]
        raw.append(base + sum(contrib))
    sc = P.predict_scores(model, k, ans)
    assert np.allclose(np.clip(raw, 1, 5), sc, atol=1e-9)


def test_model_json_small():
    from conftest import ARTIFACTS
    p = ARTIFACTS / "model.json"
    if not p.exists():
        pytest.skip("not built")
    assert p.stat().st_size < 300_000
