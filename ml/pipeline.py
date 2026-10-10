"""Big Five short-form pipeline: download -> clean -> order -> train -> evaluate -> export.

Usage:
    python ml/pipeline.py --data PATH/data-final.csv --out ml/artifacts --seed 42 [--sample N]

See SPEC.md (repo root) for the contract this produces (`ml/artifacts/model.json`).
"""
from __future__ import annotations

import argparse
import bisect
import datetime as _dt
import json
import math
import os
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

VERSION = "2.2.0"
DATA_URL = "https://openpsychometrics.org/_rawdata/IPIP-FFM-data-8Nov2018.zip"
DATASET_NAME = "Open Psychometrics IPIP-FFM (Big Five) responses, 8 Nov 2018"

TRAIT_KEYS = ["extraversion", "neuroticism", "agreeableness", "conscientiousness", "openness"]
TRAIT_CODES = ["EXT", "EST", "AGR", "CSN", "OPN"]
TRAIT_NAMES = ["Extraversion", "Neuroticism", "Agreeableness", "Conscientiousness", "Openness"]

# +1 forward, -1 reverse; items 1..10 per trait (SPEC.md, standard IPIP keying).
KEYS = {
    "EXT": [+1, -1, +1, -1, +1, -1, +1, -1, +1, -1],
    "EST": [+1, -1, +1, -1, +1, +1, +1, +1, +1, +1],
    "AGR": [-1, +1, -1, +1, -1, +1, -1, +1, +1, +1],
    "CSN": [+1, -1, +1, -1, +1, -1, +1, -1, +1, +1],
    "OPN": [+1, -1, +1, -1, +1, -1, +1, +1, +1, +1],
}

ITEM_IDS = [f"{c}{i}" for c in TRAIT_CODES for i in range(1, 11)]
ITEM_TRAIT = np.repeat(np.arange(5), 10)
ITEM_KEYED = np.array([k for c in TRAIT_CODES for k in KEYS[c]], dtype=int)

# Item text, index order (identical to the dataset codebook and the old data/questions.py).
ITEM_TEXT = [
    "I am the life of the party.",
    "I don't talk a lot.",
    "I feel comfortable around people.",
    "I keep in the background.",
    "I start conversations.",
    "I have little to say.",
    "I talk to a lot of different people at parties.",
    "I don't like to draw attention to myself.",
    "I don't mind being the center of attention.",
    "I am quiet around strangers.",
    "I get stressed out easily.",
    "I am relaxed most of the time.",
    "I worry about things.",
    "I seldom feel blue.",
    "I am easily disturbed.",
    "I get upset easily.",
    "I change my mood a lot.",
    "I have frequent mood swings.",
    "I get irritated easily.",
    "I often feel blue.",
    "I feel little concern for others.",
    "I am interested in people.",
    "I insult people.",
    "I sympathize with others' feelings.",
    "I am not interested in other people's problems.",
    "I have a soft heart.",
    "I am not really interested in others.",
    "I take time out for others.",
    "I feel others' emotions.",
    "I make people feel at ease.",
    "I am always prepared.",
    "I leave my belongings around.",
    "I pay attention to details.",
    "I make a mess of things.",
    "I get chores done right away.",
    "I often forget to put things back in their proper place.",
    "I like order.",
    "I shirk my duties.",
    "I follow a schedule.",
    "I am exacting in my work.",
    "I have a rich vocabulary.",
    "I have difficulty understanding abstract ideas.",
    "I have a vivid imagination.",
    "I am not interested in abstract ideas.",
    "I have excellent ideas.",
    "I do not have a good imagination.",
    "I am quick to understand things.",
    "I use difficult words.",
    "I spend time reflecting on things.",
    "I am full of ideas.",
]

BENCH_KS = [10, 15, 20, 25, 30, 40]
N_QUANTILES = 1001
TESTELAPSE_MIN, TESTELAPSE_MAX = 50, 3600
BAND_BINS = 12          # equal-count bins of predicted percentile for the conditional error band
BAND_Q = (0.16, 0.84)   # the band is the central 68% of the residuals (±1 SD for a normal)


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


# ----------------------------------------------------------------------------- data

def ensure_data(path: Path) -> Path:
    """Return path to data-final.csv, downloading and extracting the zip if absent."""
    if path.exists():
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    zpath = path.parent / "IPIP-FFM-data-8Nov2018.zip"
    if not zpath.exists():
        log(f"downloading {DATA_URL}")
        urllib.request.urlretrieve(DATA_URL, zpath)
    with zipfile.ZipFile(zpath) as zf:
        member = next(n for n in zf.namelist() if n.endswith("data-final.csv"))
        with zf.open(member) as src, open(path, "wb") as dst:
            while True:
                chunk = src.read(1 << 20)
                if not chunk:
                    break
                dst.write(chunk)
    return path


def load_raw(path: Path) -> pd.DataFrame:
    cols = ITEM_IDS + ["IPC", "testelapse"]
    df = pd.read_csv(path, sep="\t", usecols=cols, low_memory=False)
    for c in cols:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    return df[cols]


def clean(df: pd.DataFrame):
    """Apply the SPEC cleaning filters in order. Returns (clean_df, steps)."""
    steps = [{"step": "raw", "removed": 0, "remaining": int(len(df))}]

    def record(name, mask):
        nonlocal df
        before = len(df)
        df = df[mask]
        steps.append({"step": name, "removed": int(before - len(df)), "remaining": int(len(df))})

    record("IPC == 1 (one submission per IP)", df["IPC"] == 1)
    items = df[ITEM_IDS]
    record("no missing items (0 or NaN)", items.notna().all(axis=1) & (items != 0).all(axis=1))
    items = df[ITEM_IDS].to_numpy()
    record("valid range 1..5", ((items >= 1) & (items <= 5)).all(axis=1))
    items = df[ITEM_IDS].to_numpy()
    record("not a straight-liner (all 50 identical)", ~(items == items[:, :1]).all(axis=1))
    t = df["testelapse"]
    record(f"testelapse in [{TESTELAPSE_MIN}, {TESTELAPSE_MAX}] s", t.notna() & (t >= TESTELAPSE_MIN) & (t <= TESTELAPSE_MAX))
    return df.reset_index(drop=True), steps


def score_items(X: np.ndarray) -> np.ndarray:
    """Standard IPIP scoring. X: (n, 50) raw 1-5 answers in index order -> (n, 5) trait means."""
    X = np.asarray(X, dtype=float)
    keyed = np.where(ITEM_KEYED == 1, X, 6.0 - X)
    return keyed.reshape(len(X), 5, 10).mean(axis=2)


# ----------------------------------------------------------------------------- ordering

def moments(X: np.ndarray, Y: np.ndarray):
    mx, my = X.mean(0), Y.mean(0)
    Xc, Yc = X - mx, Y - my
    n = len(X)
    return {
        "mx": mx, "my": my,
        "Sxx": Xc.T @ Xc / n, "Sxy": Xc.T @ Yc / n, "vy": (Yc ** 2).mean(0),
    }


def r2_for_set(m, S) -> np.ndarray:
    S = list(S)
    Sxx = m["Sxx"][np.ix_(S, S)]
    Sxy = m["Sxy"][S]
    B = np.linalg.solve(Sxx, Sxy)
    explained = (Sxy * B).sum(0)
    return explained / m["vy"]


def greedy_order(m) -> tuple[list[int], list[float]]:
    """Greedy forward selection maximising mean in-sample R^2 across the 5 traits.

    Under a linear-Gaussian model the posterior covariance of the traits after
    observing item set S is Syy - Sys Sss^-1 Ssy, which does not depend on the
    answer values, so asking adaptively gains nothing over a fixed order. The
    order itself is greedy: a good approximation of the best item set at each k,
    not a guaranteed optimum (a one-swap local search finds slightly better sets,
    but those are not nested prefixes of one order).
    """
    order, gains = [], []
    remaining = list(range(m["Sxx"].shape[0]))
    while remaining:
        best, best_r2 = None, -np.inf
        for j in remaining:
            r2 = r2_for_set(m, order + [j]).mean()
            if r2 > best_r2 + 1e-12:
                best, best_r2 = j, r2
        order.append(best)
        remaining.remove(best)
        gains.append(float(best_r2))
    return order, gains


def fit_prefix(m, S):
    """OLS of all 5 traits on items S (from moments). Returns (intercept[5], coef[5, len(S)])."""
    S = list(S)
    B = np.linalg.solve(m["Sxx"][np.ix_(S, S)], m["Sxy"][S])  # (k, 5)
    intercept = m["my"] - m["mx"][S] @ B
    return intercept, B.T


def exact_stage(order):
    """k=50: the scoring formula itself, expressed as intercept + coef on raw answers."""
    intercept = np.zeros(5)
    coef = np.zeros((5, 50))
    for j, item in enumerate(order):
        t = ITEM_TRAIT[item]
        if ITEM_KEYED[item] == 1:
            coef[t, j] = 0.1
        else:
            coef[t, j] = -0.1
            intercept[t] += 0.6
    return intercept, coef


# ----------------------------------------------------------------------------- inference (mirrors src/lib/model.ts)

def round_sig(x: float, sig: int = 6) -> float:
    x = float(x)
    if x == 0 or not math.isfinite(x):
        return 0.0 if x == 0 else x
    return float(f"{x:.{sig - 1}e}")


def predict_scores(model: dict, k: int, answers: dict) -> list:
    """answers: {itemIndex: 1-5}. Uses the first k items of model['order']."""
    order = model["order"]
    stage = model["stages"][k - 1]
    out = []
    for t in range(5):
        st = stage["traits"][t]
        s = st["intercept"]
        for j in range(k):
            s += st["coef"][j] * answers[order[j]]
        out.append(min(5.0, max(1.0, s)))
    return out


def percentile_from_quantiles(q, s: float) -> float:
    """CDF lookup, 0..100. q is strictly increasing; linear interpolation between quantiles."""
    if s <= q[0]:
        return 0.0
    if s >= q[-1]:
        return 100.0
    i = bisect.bisect_right(q, s) - 1  # q[i] <= s < q[i+1]
    frac = (s - q[i]) / (q[i + 1] - q[i])
    return (i + frac) / (len(q) - 1) * 100.0


def percentiles_vec(q: np.ndarray, s: np.ndarray) -> np.ndarray:
    """Vectorised percentile_from_quantiles (identical for strictly increasing q)."""
    return np.interp(s, q, np.linspace(0, 100, len(q)))


def interp_clamped(x: float, xs, ys) -> float:
    """Piecewise-linear interpolation, constant beyond the ends (np.interp semantics; mirrored in TS)."""
    if x <= xs[0]:
        return float(ys[0])
    if x >= xs[-1]:
        return float(ys[-1])
    i = bisect.bisect_right(xs, x) - 1
    return float(ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]))


def fit_band(pred_pct: np.ndarray, res: np.ndarray, nb: int = BAND_BINS) -> dict:
    """Residual quantiles conditional on the predicted percentile.

    Sort by predicted percentile, cut into `nb` equal-count bins, and store each
    bin's mean predicted percentile (`at`, strictly increasing: bins whose rounded
    centres tie are merged) with the 16th / 84th residual percentiles (`lo`, `hi`,
    score points). `lo <= 0 <= hi`, so the band always contains the point estimate.
    """
    idx = np.argsort(pred_pct, kind="stable")
    groups = []  # [centre, indices]
    for chunk in np.array_split(idx, nb):
        if len(chunk) == 0:
            continue
        cen = round(float(pred_pct[chunk].mean()), 1)
        if groups and cen <= groups[-1][0]:
            merged = np.concatenate([groups[-1][1], chunk])
            groups[-1] = [round(float(pred_pct[merged].mean()), 1), merged]
        else:
            groups.append([cen, chunk])
    at, lo, hi = [], [], []
    for cen, g in groups:
        q_lo, q_hi = np.quantile(res[g], BAND_Q)
        at.append(cen)
        lo.append(round(min(float(q_lo), 0.0), 4))
        hi.append(round(max(float(q_hi), 0.0), 4))
    return {"at": at, "lo": lo, "hi": hi}


def score_band(model: dict, k: int, t: int, score: float):
    """Score-space band [lo, hi] for trait t after k answers (mirrors src/lib/model.ts).

    Uses the stage's conditional band when present, else the pooled ±rmse."""
    st = model["stages"][k - 1]["traits"][t]
    band = st.get("band")
    if band:
        p = percentile_from_quantiles(model["norms"][t]["quantiles"], score)
        d_lo, d_hi = interp_clamped(p, band["at"], band["lo"]), interp_clamped(p, band["at"], band["hi"])
    else:
        d_lo, d_hi = -st["rmse"], st["rmse"]
    return min(5.0, max(1.0, score + d_lo)), min(5.0, max(1.0, score + d_hi))


def strength_of(p: float, band) -> str:
    """Wording for a percentile and its band (mirrors strengthOf in src/lib/model.ts).

    "Strongly": the point is beyond the 85th (15th) percentile and the cautious end
    of the band is beyond the 80th (20th). "Clearly": beyond the 70th (30th), with
    the cautious end beyond the 65th (35th). Otherwise "Leaning". At k = 50 the band
    is the point, so this reduces to the point thresholds.
    """
    lo, hi = min(band[0], band[1], p), max(band[0], band[1], p)
    if p >= 50:
        if p >= 85 and lo >= 80:
            return "Strongly"
        if p >= 70 and lo >= 65:
            return "Clearly"
        return "Leaning"
    if p <= 15 and hi <= 20:
        return "Strongly"
    if p <= 30 and hi <= 35:
        return "Clearly"
    return "Leaning"


def strongly_vec(p: np.ndarray, lo: np.ndarray, hi: np.ndarray):
    """Vectorised "Strongly" test from strength_of: (strongly high, strongly low) masks."""
    lo, hi = np.minimum(lo, p), np.maximum(hi, p)
    return (p >= 85) & (lo >= 80), (p <= 15) & (hi <= 20)


def build_quantiles(y: np.ndarray, n: int = N_QUANTILES) -> np.ndarray:
    """Quantiles of a full-scale score with a continuity correction.

    True scores live on a 0.1 grid; each is treated as uniform on [v-0.05, v+0.05]
    so the CDF is continuous and the 1001 quantiles are strictly increasing
    (no ties for the interpolation to trip over).
    """
    v = np.round(y * 10).astype(int)  # 10..50
    counts = np.bincount(v - 10, minlength=41).astype(float)
    edges = np.arange(41 + 1) / 10 + 0.95  # 0.95 .. 5.05
    cdf = np.concatenate([[0.0], np.cumsum(counts) / counts.sum()])
    keep = np.concatenate([[True], np.diff(cdf) > 0])
    qs = np.interp(np.linspace(0, 1, n), cdf[keep], edges[keep])
    qs = np.round(qs, 5)
    for i in range(1, n):  # keep strictly increasing after rounding
        if qs[i] <= qs[i - 1]:
            qs[i] = round(qs[i - 1] + 1e-5, 5)
    return qs


# ----------------------------------------------------------------------------- metrics

def metrics(y: np.ndarray, p: np.ndarray) -> dict:
    res = y - p
    ss_res = (res ** 2).sum(0)
    ss_tot = ((y - y.mean(0)) ** 2).sum(0)
    r = [float(np.corrcoef(y[:, t], p[:, t])[0, 1]) if p[:, t].std() > 0 else 0.0 for t in range(y.shape[1])]
    return {
        "r2": (1 - ss_res / ss_tot).tolist(),
        "rmse": np.sqrt((res ** 2).mean(0)).tolist(),
        "mae": np.abs(res).mean(0).tolist(),
        "r": r,
    }


def prorated_baseline(X: np.ndarray, prefix, pop_mean: np.ndarray) -> np.ndarray:
    """Mean of the keyed answered items per trait; population mean when none answered."""
    out = np.tile(pop_mean, (len(X), 1)).astype(float)
    prefix = list(prefix)
    for t in range(5):
        items = [i for i in prefix if ITEM_TRAIT[i] == t]
        if items:
            keyed = np.where(ITEM_KEYED[items] == 1, X[:, items], 6.0 - X[:, items])
            out[:, t] = keyed.mean(1)
    return out


# ----------------------------------------------------------------------------- legacy

LEGACY_FILES = ["final_catboost_models.pkl", "scaler.pkl", "X_train_filled_means.npy", "cat_question_ranking.pkl"]


def legacy_dominant(legacy_dir: Path, X: np.ndarray):
    """Reproduce the old Streamlit pipeline on raw 1-5 answers (app/main.py, app/model_utils.py).

    Top-25 ranked items answered with raw values, the rest filled with the stored
    (centred) imputation means, StandardScaler, one CatBoost per trait, then a
    temperature-0.15 softmax across traits; the 'dominant' trait is its argmax.
    """
    import pickle
    import warnings

    with open(legacy_dir / "final_catboost_models.pkl", "rb") as f:
        models = pickle.load(f)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        with open(legacy_dir / "scaler.pkl", "rb") as f:
            scaler = pickle.load(f)
    means = np.load(legacy_dir / "X_train_filled_means.npy")
    with open(legacy_dir / "cat_question_ranking.pkl", "rb") as f:
        ranking = pickle.load(f)
    top25 = [int(i) for i in ranking[:25]]
    resp = np.tile(means, (len(X), 1)).astype(float)
    resp[:, top25] = X[:, top25]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        scaled = scaler.transform(resp)
    df = pd.DataFrame(scaled, columns=[str(i) for i in range(50)])
    keys = list(models.keys())
    assert keys == TRAIT_KEYS, keys
    preds = np.column_stack([np.asarray(models[k].predict(df), dtype=float) for k in keys])
    z = (preds - preds.max(1, keepdims=True)) / 0.15
    soft = np.exp(z) / np.exp(z).sum(1, keepdims=True)
    dom = soft.argmax(1)

    # constant-answer probe: all 1s..5s
    probe = {}
    for v in range(1, 6):
        r = means.copy()
        r[top25] = v
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            s = scaler.transform(r.reshape(1, -1))
        d = pd.DataFrame(s, columns=[str(i) for i in range(50)])
        probe[v] = [float(models[k].predict(d)[0]) for k in keys]

    # textbook profiles: asked EXT items at the extravert (or introvert) end, other asked items neutral
    profiles = {}
    for name, hi in (("extravert", True), ("introvert", False), ("allNeutral", None)):
        r = means.copy()
        r[top25] = 3
        if hi is not None:
            for i in top25:
                if ITEM_TRAIT[i] == 0:
                    r[i] = 5 if (ITEM_KEYED[i] == 1) == hi else 1
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            s = scaler.transform(r.reshape(1, -1))
        d = pd.DataFrame(s, columns=[str(i) for i in range(50)])
        profiles[name] = [float(models[k].predict(d)[0]) for k in keys]
    return dom, preds, probe, top25, profiles


# ----------------------------------------------------------------------------- nonlinear benchmarks

def fit_lightgbm(Xtr, Ytr, Xte, seed):
    import warnings

    import lightgbm as lgb

    warnings.filterwarnings("ignore", message="X does not have valid feature names")

    preds = []
    for t in range(5):
        model = lgb.LGBMRegressor(
            n_estimators=600, learning_rate=0.05, num_leaves=63, min_child_samples=50,
            subsample=0.8, subsample_freq=1, colsample_bytree=0.9, random_state=seed + t, n_jobs=os.cpu_count(), verbose=-1,
        )
        model.fit(Xtr, Ytr[:, t])
        preds.append(model.predict(Xte))
    return np.column_stack(preds)


def fit_mlp(Xtr, Ytr, Xte, seed):
    from sklearn.neural_network import MLPRegressor

    mu, sd = Xtr.mean(0), Xtr.std(0) + 1e-9
    ym, ys = Ytr.mean(0), Ytr.std(0)
    model = MLPRegressor(
        hidden_layer_sizes=(128, 64), alpha=1e-4, batch_size=512, learning_rate_init=1e-3,
        max_iter=40, early_stopping=True, n_iter_no_change=4, random_state=seed,
    )
    model.fit((Xtr - mu) / sd, (Ytr - ym) / ys)
    return model.predict((Xte - mu) / sd) * ys + ym


# ----------------------------------------------------------------------------- main

def r5(x):
    return [round(float(v), 5) for v in x]


def run(args):
    t0 = time.time()
    rng = np.random.default_rng(args.seed)
    out_dir = Path(args.out)
    rep_dir = Path(args.reports)
    out_dir.mkdir(parents=True, exist_ok=True)
    rep_dir.mkdir(parents=True, exist_ok=True)

    data_path = ensure_data(Path(args.data))
    log(f"loading {data_path}")
    raw = load_raw(data_path)
    if args.sample:
        raw = raw.sample(n=min(args.sample, len(raw)), random_state=args.seed).reset_index(drop=True)
    df, steps = clean(raw)
    for s in steps:
        log(f"  {s['step']}: removed {s['removed']:,} -> {s['remaining']:,}")

    X = df[ITEM_IDS].to_numpy(dtype=float)
    Y = score_items(X)
    n = len(X)
    perm = rng.permutation(n)
    n_test = max(int(round(n * args.test_frac)), 1)
    te_idx, tr_idx = np.sort(perm[:n_test]), np.sort(perm[n_test:])
    Xtr, Ytr, Xte, Yte = X[tr_idx], Y[tr_idx], X[te_idx], Y[te_idx]
    log(f"train {len(Xtr):,}  test {len(Xte):,}")

    # --- order + stages
    m = moments(Xtr, Ytr)
    order, train_r2 = greedy_order(m)
    log(f"greedy order: {order}")

    stages_full = []  # full-precision (intercept[5], coef[5,k])
    for k in range(1, 51):
        stages_full.append(exact_stage(order) if k == 50 else fit_prefix(m, order[:k]))

    # rounded (shipped) stages
    stages_json = []
    for k, (b0, B) in enumerate(stages_full, start=1):
        traits = []
        for t in range(5):
            traits.append({
                "intercept": round_sig(b0[t], 8),
                "coef": [round_sig(c, 6) for c in B[t]],
            })
        stages_json.append({"k": k, "traits": traits})

    def stage_predict(k, Xm):
        st = stages_json[k - 1]["traits"]
        cols = Xm[:, order[:k]]
        P = np.column_stack([st[t]["intercept"] + cols @ np.array(st[t]["coef"]) for t in range(5)])
        return np.clip(P, 1, 5)

    lin_metrics = {}
    for k in range(1, 51):
        P = stage_predict(k, Xte)
        mt = metrics(Yte, P)
        if k == 50:
            mt = {"r2": [1.0] * 5, "rmse": [0.0] * 5, "mae": [0.0] * 5, "r": [1.0] * 5}
        lin_metrics[k] = mt
        for t in range(5):
            stages_json[k - 1]["traits"][t]["rmse"] = round(float(mt["rmse"][t]), 6)
            stages_json[k - 1]["traits"][t]["r2"] = round(float(mt["r2"][t]), 6)
    log("linear R2 at k=25: " + ", ".join(f"{v:.4f}" for v in lin_metrics[25]["r2"]) +
        f" (mean {np.mean(lin_metrics[25]['r2']):.4f})")

    # --- norms
    norms = []
    for t in range(5):
        norms.append({
            "mean": round(float(Ytr[:, t].mean()), 6),
            "sd": round(float(Ytr[:, t].std()), 6),
            "quantiles": build_quantiles(Ytr[:, t]).tolist(),
        })
    Q = [np.array(nm["quantiles"]) for nm in norms]

    def pct_matrix(S):
        return np.column_stack([percentiles_vec(Q[t], S[:, t]) for t in range(5)])

    # --- conditional error bands (fit on the training split)
    # True scores sit on a 0.1 grid; as in the norms, each is spread uniformly over
    # ±0.05 (continuity correction) so the residual quantiles are not stuck on grid steps.
    band_rng = np.random.default_rng(args.seed + 1)
    Ytr_cont = Ytr + band_rng.uniform(-0.05, 0.05, Ytr.shape)
    for k in range(1, 50):
        Ptr = stage_predict(k, Xtr)
        Ptr_pct = pct_matrix(Ptr)
        for t in range(5):
            stages_json[k - 1]["traits"][t]["band"] = fit_band(Ptr_pct[:, t], Ytr_cont[:, t] - Ptr[:, t])
    log("fitted conditional error bands (k=1..49)")

    def band_pct(k, P, Ppct):
        """Percentile band [lo, hi] (n, 5) each, vectorised score_band + percentile lookup."""
        lo = np.empty_like(P)
        hi = np.empty_like(P)
        for t in range(5):
            if k == 50:
                lo[:, t] = hi[:, t] = Ppct[:, t]
                continue
            b = stages_json[k - 1]["traits"][t]["band"]
            lo[:, t] = percentiles_vec(Q[t], np.clip(P[:, t] + np.interp(Ppct[:, t], b["at"], b["lo"]), 1, 5))
            hi[:, t] = percentiles_vec(Q[t], np.clip(P[:, t] + np.interp(Ppct[:, t], b["at"], b["hi"]), 1, 5))
        return lo, hi

    # --- baseline + nonlinear benchmarks
    pop_mean = Ytr.mean(0)
    base_metrics = {k: metrics(Yte, prorated_baseline(Xte, order[:k], pop_mean)) for k in BENCH_KS}
    nl = {}
    if not args.skip_nonlinear:
        sub = rng.choice(len(Xtr), size=min(args.nl_train, len(Xtr)), replace=False)
        for k in BENCH_KS:
            cols = order[:k]
            ts = time.time()
            P = np.clip(fit_lightgbm(Xtr[sub][:, cols], Ytr[sub], Xte[:, cols], args.seed), 1, 5)
            nl.setdefault("LightGBM", {})[k] = metrics(Yte, P)
            log(f"  LightGBM k={k}: mean R2 {np.mean(nl['LightGBM'][k]['r2']):.4f} ({time.time() - ts:.0f}s)")
            if not args.skip_mlp:
                ts = time.time()
                P = np.clip(fit_mlp(Xtr[sub][:, cols], Ytr[sub], Xte[:, cols], args.seed), 1, 5)
                nl.setdefault("MLP", {})[k] = metrics(Yte, P)
                log(f"  MLP k={k}: mean R2 {np.mean(nl['MLP'][k]['r2']):.4f} ({time.time() - ts:.0f}s)")

    # --- bias check at k=25
    P25 = stage_predict(25, Xte)
    pct25 = pct_matrix(P25)
    pct_full = pct_matrix(Yte)
    top25 = pct25.argmax(1)
    top_full = pct_full.argmax(1)
    dominant_share = np.bincount(top25, minlength=5) / len(top25)
    dominant_agreement = float((top25 == top_full).mean())
    confusion = np.zeros((5, 5), dtype=int)
    np.add.at(confusion, (top_full, top25), 1)
    dist25 = np.abs(pct25 - 50).argmax(1)
    distinct_share = np.bincount(dist25, minlength=5) / len(dist25)
    dist_full = np.abs(pct_full - 50).argmax(1)
    distinct_agree = float((dist25 == dist_full).mean())
    full_share = np.bincount(top_full, minlength=5) / len(top_full)
    by_k = []
    for k in BENCH_KS:
        pk = pct25 if k == 25 else pct_matrix(stage_predict(k, Xte))
        dk = np.abs(pk - 50).argmax(1)
        by_k.append({  # full precision here; rounded only when written to model.json
            "k": k,
            "dominantShare": (np.bincount(pk.argmax(1), minlength=5) / len(pk)).tolist(),
            "dominantAgreement": float((pk.argmax(1) == top_full).mean()),
            "distinctiveShare": (np.bincount(dk, minlength=5) / len(dk)).tolist(),
            "distinctiveAgreement": float((dk == dist_full).mean()),
        })
        log(f"  k={k}: most-distinctive agreement {by_k[-1]['distinctiveAgreement']:.3f}, "
            f"share " + ", ".join(f"{v:.3f}" for v in by_k[-1]["distinctiveShare"]))

    # --- result wording ("Strongly high / low") on the test split, per k
    # Recall: of people truly >= 95th (<= 5th) percentile on the full test, the share
    # labelled "Strongly high" ("Strongly low"). Precision: of those labelled, the share
    # truly >= 70th (<= 30th). Coverage: share whose true percentile is inside the band.
    # "pooled" replays the previous rule (±1 pooled rmse, whole band beyond 85 / 15).
    strength = []
    for k in BENCH_KS:
        Pk = stage_predict(k, Xte)
        pk = pct_matrix(Pk)
        lo, hi = band_pct(k, Pk, pk)
        sh, sl = strongly_vec(pk, lo, hi)
        rm = np.array([stages_json[k - 1]["traits"][t]["rmse"] for t in range(5)])
        plo, phi = pct_matrix(np.clip(Pk - rm, 1, 5)), pct_matrix(np.clip(Pk + rm, 1, 5))
        osh, osl = (pk >= 50) & (plo >= 85), (pk < 50) & (phi <= 15)
        top, bot = pct_full >= 95, pct_full <= 5
        col = lambda M, S: [float(M[S[:, t], t].mean()) if S[:, t].any() else 0.0 for t in range(5)]
        strength.append({
            "k": k,
            "strongHighRecall": col(sh, top), "strongLowRecall": col(sl, bot),
            "strongHighPrecision": col(pct_full >= 70, sh), "strongLowPrecision": col(pct_full <= 30, sl),
            "coverage": [float(((pct_full[:, t] >= lo[:, t]) & (pct_full[:, t] <= hi[:, t])).mean()) for t in range(5)],
            "pooledHighRecall": col(osh, top), "pooledLowRecall": col(osl, bot),
            "pooledCoverage": [float(((pct_full[:, t] >= plo[:, t]) & (pct_full[:, t] <= phi[:, t])).mean())
                               for t in range(5)],
        })
        e = strength[-1]
        log(f"  k={k} Strongly high/low recall: " + ", ".join(
            f"{TRAIT_CODES[t]} {e['strongHighRecall'][t]:.2f}/{e['strongLowRecall'][t]:.2f}" for t in range(5))
            + "; coverage " + ", ".join(f"{v:.2f}" for v in e["coverage"]))

    # --- shrinkage of the shown percentile at short lengths (for the limitations)
    shrink = {}
    for k in (10, 20):
        pk = pct_matrix(stage_predict(k, Xte))
        top_bin = pk >= 90
        shrink[k] = {
            "max": pk.max(0).tolist(),
            "shareAbove90": (pk > 90).mean(0).tolist(),
            "topShownMedian": [float(np.median(pk[top_bin[:, t], t])) if top_bin[:, t].any() else 0.0
                               for t in range(5)],
            "topTrueMedian": [float(np.median(pct_full[top_bin[:, t], t])) if top_bin[:, t].any() else 0.0
                              for t in range(5)],
        }
    trait_corr = np.corrcoef(Y.T)

    # --- response style on the training split (for the web app's validity check)
    # Straight-liners were removed in cleaning, so constant or near-constant answer
    # patterns are out of distribution. Per prefix length k, store the 0.5% / 99.5%
    # quantiles of the mean raw answer and the 0.1% quantile of the answer SD.
    response_style = []
    for k in range(1, 51):
        A = Xtr[:, order[:k]]
        mu, sd = A.mean(1), A.std(1)
        response_style.append({
            "k": k,
            "meanLo": round(float(np.quantile(mu, 0.005)), 4),
            "meanHi": round(float(np.quantile(mu, 0.995)), 4),
            "sdLo": round(float(np.quantile(sd, 0.001)), 4),
        })
    rs20 = response_style[19]
    log(f"response style k=20: mean in [{rs20['meanLo']}, {rs20['meanHi']}], sd >= {rs20['sdLo']}")
    log("dominant share k=25: " + ", ".join(f"{v:.3f}" for v in dominant_share) + f"; agreement {dominant_agreement:.3f}")

    # --- legacy check
    legacy = None
    legacy_cache = rep_dir / "legacy_eval.json"
    legacy_dir = Path(args.legacy_dir)
    if all((legacy_dir / f).exists() for f in LEGACY_FILES):
        n_leg = min(args.legacy_n, len(Xte))
        Xl = Xte[:n_leg]
        dom, preds, probe, top25_items, profiles = legacy_dominant(legacy_dir, Xl)
        legacy = {
            "n": int(n_leg),
            "dominantShare": r5(np.bincount(dom, minlength=5) / n_leg),
            "agreementWithFullScale": round(float((dom == top_full[:n_leg]).mean()), 5),
            "meanRawPrediction": r5(preds.mean(0)),
            "sdRawPrediction": r5(preds.std(0)),
            "constantAnswerProbe": {str(k): r5(v) for k, v in probe.items()},
            "profileProbe": {k: r5(v) for k, v in profiles.items()},
            "top25Items": top25_items,
            "source": "test split rows, raw 1-5 answers -> old artifacts (final_catboost_models.pkl, scaler.pkl, X_train_filled_means.npy, cat_question_ranking.pkl top-25), temperature-0.15 softmax argmax",
        }
        legacy_cache.write_text(json.dumps(legacy, indent=2))
        log("legacy dominant share: " + ", ".join(f"{v:.3f}" for v in legacy["dominantShare"]))
    elif legacy_cache.exists():
        legacy = json.loads(legacy_cache.read_text())
        log("legacy artifacts absent; reusing cached " + str(legacy_cache))

    # --- model.json
    items = [{
        "index": i, "id": ITEM_IDS[i], "text": ITEM_TEXT[i], "trait": int(ITEM_TRAIT[i]),
        "keyed": int(ITEM_KEYED[i]), "mean": round(float(Xtr[:, i].mean()), 6),
    } for i in range(50)]
    evaluation = {
        "ks": BENCH_KS,
        "linear": [{"k": k, "r2": r5(lin_metrics[k]["r2"]), "rmse": r5(lin_metrics[k]["rmse"])} for k in BENCH_KS],
        "baseline": [{"k": k, "r2": r5(base_metrics[k]["r2"]), "rmse": r5(base_metrics[k]["rmse"])} for k in BENCH_KS],
        "dominantShare": r5(dominant_share),
        "dominantAgreement": round(dominant_agreement, 5),
        "distinctiveShare": r5(distinct_share),
        "distinctiveAgreement": round(distinct_agree, 5),
        "fullScaleDominantShare": r5(full_share),
        "byK": [{"k": e["k"], "dominantShare": r5(e["dominantShare"]),
                 "dominantAgreement": round(e["dominantAgreement"], 5),
                 "distinctiveShare": r5(e["distinctiveShare"]),
                 "distinctiveAgreement": round(e["distinctiveAgreement"], 5)} for e in by_k],
        "strength": [{"k": e["k"], **{f: r5(e[f]) for f in (
            "strongHighRecall", "strongLowRecall", "strongHighPrecision", "strongLowPrecision", "coverage")}}
            for e in strength],
        # full-scale trait correlations (all clean rows), for the bias-check explanation
        "traitCorrelation": [r5(row) for row in trait_corr],
        # how far the shown (point) percentile is pulled in at short lengths, on the test split
        "shrinkage": [{"k": k, "maxPercentile": r5(v["max"]), "shareAbove90": r5(v["shareAbove90"]),
                       "topShownMedian": r5(v["topShownMedian"]), "topTrueMedian": r5(v["topTrueMedian"])}
                      for k, v in shrink.items()],
    }
    if nl:
        evaluation["nonlinear"] = [
            {"name": name, "k": k, "r2": r5(mt["r2"]), "rmse": r5(mt["rmse"])}
            for name, byk in nl.items() for k, mt in byk.items()
        ]
    if legacy:
        evaluation["legacyDominantShare"] = legacy["dominantShare"]

    model = {
        "version": VERSION,
        "trainedAt": _dt.date.today().isoformat(),
        "dataset": {"name": DATASET_NAME, "url": DATA_URL, "nRaw": int(len(raw)), "nClean": int(n),
                    "nTrain": int(len(Xtr)), "nTest": int(len(Xte)), "cleaning": steps},
        "traits": [{"key": k, "code": c, "name": nm} for k, c, nm in zip(TRAIT_KEYS, TRAIT_CODES, TRAIT_NAMES)],
        "items": items,
        "order": [int(i) for i in order],
        "stages": stages_json,
        "norms": norms,
        "evaluation": evaluation,
        "responseStyle": response_style,
    }
    (out_dir / "model.json").write_text(json.dumps(model, separators=(",", ":")))
    log(f"wrote {out_dir / 'model.json'} ({(out_dir / 'model.json').stat().st_size / 1024:.0f} KB)")

    # --- parity cases (computed from the rounded, exported model)
    model = json.loads((out_dir / "model.json").read_text())
    cases = []
    ks = [1, 2, 5, 10, 10, 15, 20, 20, 25, 25, 25, 30, 30, 40, 49, 50, 50]
    ks += [int(v) for v in rng.integers(1, 51, size=30 - len(ks) - 3)]
    rows = rng.choice(len(Xte), size=len(ks), replace=False)
    for k, r in zip(ks, rows):
        cases.append({"k": k, "answers": {int(i): int(Xte[r, i]) for i in order[:k]}})
    cases.append({"k": 25, "answers": {int(i): 5 for i in order[:25]}})
    cases.append({"k": 25, "answers": {int(i): 1 for i in order[:25]}})
    cases.append({"k": 50, "answers": {int(i): (5 if ITEM_KEYED[i] == 1 else 1) for i in order}})
    for c in cases:
        sc = predict_scores(model, c["k"], c["answers"])
        c["scores"] = sc
        c["percentiles"] = [percentile_from_quantiles(model["norms"][t]["quantiles"], sc[t]) for t in range(5)]
        bands = [score_band(model, c["k"], t, sc[t]) for t in range(5)]
        c["percentileBands"] = [[percentile_from_quantiles(model["norms"][t]["quantiles"], b) for b in bands[t]]
                                for t in range(5)]
        c["strengths"] = [strength_of(c["percentiles"][t], c["percentileBands"][t]) for t in range(5)]
        c["answers"] = {str(i): v for i, v in c["answers"].items()}
    (out_dir / "parity_cases.json").write_text(json.dumps(cases, indent=1))
    log(f"wrote {len(cases)} parity cases")

    # --- report + plots
    report = {
        "steps": steps, "order": order, "train_r2": train_r2, "lin": lin_metrics, "base": base_metrics,
        "nl": nl, "dominant_share": dominant_share.tolist(), "dominant_agreement": dominant_agreement,
        "confusion": confusion.tolist(), "distinct_share": distinct_share.tolist(),
        "full_share": full_share.tolist(), "by_k": by_k, "response_style": response_style,
        "distinct_agree": distinct_agree, "legacy": legacy, "n": model["dataset"],
        "strength": strength, "shrink": shrink, "corr": trait_corr.tolist(),
        "nl_train": int(min(args.nl_train, len(Xtr))), "seed": args.seed, "sample": args.sample,
        "elapsed_min": (time.time() - t0) / 60,
    }
    write_report(report, rep_dir)
    log(f"done in {(time.time() - t0) / 60:.1f} min")
    return model


# ----------------------------------------------------------------------------- reporting

def fmt(x, d=3):
    return f"{x:.{d}f}"


def ordinal(x: float) -> str:
    v = int(round(x))
    suf = "th" if 11 <= v % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(v % 10, "th")
    return f"{v}{suf}"


def band_limitation(R) -> str:
    """Limitations bullet on the error band and the asymmetry left in the wording (numbers from the test split)."""
    by = {e["k"]: e for e in R["strength"]}

    def worst(k):
        e = by[k]
        t = int(np.argmax([e["strongLowRecall"][t] - e["strongHighRecall"][t] for t in range(5)]))
        return t, e["strongHighRecall"][t], e["strongLowRecall"][t]

    t20, h20, l20 = worst(20)
    t15, h15, l15 = worst(15)
    closed = next((k for k in sorted(by) if k >= 20 and all(
        abs(by[k]["strongHighRecall"][t] - by[k]["strongLowRecall"][t]) <= 0.1 for t in range(5))), None)
    return ("- The error band depends on the predicted percentile but not on the rest of the answer pattern, and it is "
            "a 68% band: about a third of people fall outside it. "
            "Near the top of the scale the short form separates people less well than near the bottom, because "
            "full-scale scores bunch up below the ceiling of 5 (most of all for Agreeableness and Openness), so high "
            "scores are worded more cautiously than low ones. At 20 statements the gap is small: "
            f"{h20 * 100:.0f}% of people truly in the top 5% for {TRAIT_NAMES[t20]} are told \"Strongly high\", "
            f"against {l20 * 100:.0f}% of the bottom 5% told \"Strongly low\". Finishing early makes it larger: at "
            f"15 statements it is {h15 * 100:.0f}% against {l15 * 100:.0f}% for {TRAIT_NAMES[t15]}"
            + (f"; by {closed} statements it is within 10 points for every trait" if closed else "")
            + ".\n")


def shrink_limitation(R) -> str:
    """Limitations bullet on the shrinkage of the shown percentile at short lengths."""
    s10, s20 = R["shrink"][10], R["shrink"][20]
    a, o = 2, 4
    return ("- The shown percentile is the percentile of the predicted score, and a short-form prediction is pulled "
            "toward the average. On the skewed traits this understates very high percentiles by a few points: at "
            f"10 statements nobody in the test split is shown above the {ordinal(s10['max'][a])} percentile for "
            f"Agreeableness or the {ordinal(s10['max'][o])} for Openness, and at 20 statements people shown at the "
            f"90th or above for Openness are truly at a median of {s20['topTrueMedian'][o]:.0f} "
            f"(shown {s20['topShownMedian'][o]:.0f}); for Agreeableness, {s20['topTrueMedian'][a]:.0f} "
            f"(shown {s20['topShownMedian'][a]:.0f}). The band reaches up to cover this.\n")


def write_report(R, rep_dir: Path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    colors = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4"]  # validated categorical slots 1-5
    ink, ink2, grid = "#0b0b0b", "#52514e", "#e4e3df"

    # R^2 vs k per trait (linear short form)
    ks = list(range(1, 51))
    fig, ax = plt.subplots(figsize=(8, 4.6), dpi=150)
    for t in range(5):
        r2 = [R["lin"][k]["r2"][t] for k in ks]
        ax.plot(ks, r2, color=colors[t], lw=2, label=TRAIT_NAMES[t])
    mean_r2 = [np.mean(R["lin"][k]["r2"]) for k in ks]
    ax.plot(ks, mean_r2, color=ink, lw=2, ls="--", label="Mean (linear)")
    bk = BENCH_KS
    ax.plot(bk, [np.mean(R["base"][k]["r2"]) for k in bk], color=ink2, lw=0, marker="o", ms=6,
            label="Mean, prorated baseline")
    if "LightGBM" in R["nl"]:
        ax.plot(bk, [np.mean(R["nl"]["LightGBM"][k]["r2"]) for k in bk], color=ink, lw=0, marker="x", ms=8,
                label="Mean, LightGBM")
    ax.axvline(25, color=grid, lw=1, zorder=0)
    ax.set_xlabel("Questions answered (k, greedy order)", color=ink2)
    ax.set_ylabel("Test R² vs full 50-item score", color=ink2)
    ax.set_title("Short-form accuracy by trait", color=ink, loc="left")
    ax.set_ylim(0, 1.01)
    ax.set_xlim(0, 51)
    ax.grid(axis="y", color=grid, lw=0.8)
    for s in ["top", "right"]:
        ax.spines[s].set_visible(False)
    ax.tick_params(colors=ink2)
    ax.legend(frameon=False, fontsize=8, loc="lower right")
    fig.tight_layout()
    fig.savefig(rep_dir / "r2_vs_k.png")
    plt.close(fig)

    # dominant share old vs new
    fig, ax = plt.subplots(figsize=(8, 4.2), dpi=150)
    x = np.arange(5)
    w = 0.38
    new = np.array(R["dominant_share"])
    series = [("New, k=25 (highest percentile)", new, colors[0])]
    if R["legacy"]:
        series.insert(0, ("Old Streamlit app (top-25)", np.array(R["legacy"]["dominantShare"]), colors[1]))
    for i, (lab, vals, col) in enumerate(series):
        off = (i - (len(series) - 1) / 2) * (w + 0.02)
        bars = ax.bar(x + off, vals * 100, width=w, color=col, label=lab)
        for b, v in zip(bars, vals):
            ax.text(b.get_x() + b.get_width() / 2, v * 100 + 1.2, f"{v * 100:.0f}%", ha="center", fontsize=8, color=ink2)
    ax.axhline(20, color=ink2, lw=1, ls=":", label="Uniform (20%)")
    ax.set_xticks(x)
    ax.set_xticklabels(TRAIT_NAMES, color=ink2)
    ax.set_ylabel("Share of test respondents (%)", color=ink2)
    ax.set_title("Which trait comes out on top?", color=ink, loc="left")
    ax.set_ylim(0, 108)
    ax.grid(axis="y", color=grid, lw=0.8)
    ax.set_axisbelow(True)
    for s in ["top", "right"]:
        ax.spines[s].set_visible(False)
    ax.tick_params(colors=ink2)
    ax.legend(frameon=False, fontsize=8, loc="upper left")
    fig.tight_layout()
    fig.savefig(rep_dir / "dominant_share.png")
    plt.close(fig)

    L = []
    ds = R["n"]
    L.append("# Short-form Big Five model: evaluation\n")
    L.append(f"Generated by `ml/pipeline.py` (seed {R['seed']}"
             + (f", **sample {R['sample']:,} rows: not the shipped model**" if R["sample"] else "")
             + f"). Runtime {R['elapsed_min']:.1f} min.\n")
    L.append(f"Dataset: {DATASET_NAME} ({DATA_URL}). Raw {ds['nRaw']:,}, clean {ds['nClean']:,}, "
             f"train {ds['nTrain']:,}, test {ds['nTest']:,} (random split).\n")

    L.append("## Cleaning\n")
    L.append("| Step | Removed | Remaining |\n|---|---:|---:|")
    for s in R["steps"]:
        L.append(f"| {s['step']} | {s['removed']:,} | {s['remaining']:,} |")
    L.append("\nThe testelapse bound (50 s to 1 h for 50 items) removes people who clicked through at under one second "
             "per item, and sessions that were left open.\n")

    L.append("## Ground truth\n")
    L.append("Each trait is the mean of its 10 keyed items on the 1-5 scale; a reverse-keyed item contributes `6 - x`. "
             "EST items are keyed toward Neuroticism. This is the standard IPIP scoring and it is what every model "
             "here predicts.\n")

    L.append("## Question order\n")
    L.append("Greedy forward selection on the training split: each step adds the item that most increases the mean "
             "R² across the five traits of an OLS model that predicts the full-scale scores from the selected items. "
             "Under a linear-Gaussian model, the posterior covariance of the traits after observing an item set S is "
             "`Σyy − ΣyS ΣSS⁻¹ ΣSy`. That does not depend on the answer values, so asking adaptively gains nothing over "
             "a fixed order. The order itself is chosen greedily: a good approximation of the best item set at each k, "
             "not a guaranteed optimum. (An independent one-swap local search on the same training moments finds "
             "item sets with slightly higher training R², about +0.005 at k=10 and k=20, but those sets are not "
             "nested prefixes of a single order, which the finish-early flow needs.)\n")
    L.append("| # | Item | Trait | Key | Text | Train mean R² after |\n|---:|---|---|:-:|---|---:|")
    for j, i in enumerate(R["order"]):
        L.append(f"| {j + 1} | {ITEM_IDS[i]} | {TRAIT_CODES[ITEM_TRAIT[i]]} | {'+' if ITEM_KEYED[i] == 1 else '−'} | "
                 f"{ITEM_TEXT[i]} | {R['train_r2'][j]:.4f} |")

    L.append("\n## Benchmark (held-out test split)\n")
    L.append("Linear = OLS on the first k items of the order (the shipped model). Baseline = prorated IPIP scoring of "
             "only the answered items for each trait, with the population mean when a trait has none. "
             f"Nonlinear models were trained on a {R['nl_train']:,}-row subsample of the training split and evaluated "
             "on the full test split. All predictions are clipped to [1, 5].\n")
    models = [("Linear (OLS)", R["lin"])] + [(nm, byk) for nm, byk in R["nl"].items()] + [("Prorated baseline", R["base"])]
    L.append("### Mean R² across traits\n")
    L.append("| Model | " + " | ".join(f"k={k}" for k in BENCH_KS) + " |\n|---|" + "---:|" * len(BENCH_KS))
    for nm, byk in models:
        L.append(f"| {nm} | " + " | ".join(fmt(np.mean(byk[k]["r2"])) for k in BENCH_KS) + " |")
    L.append("\n### Mean RMSE across traits (1-5 scale)\n")
    L.append("| Model | " + " | ".join(f"k={k}" for k in BENCH_KS) + " |\n|---|" + "---:|" * len(BENCH_KS))
    for nm, byk in models:
        L.append(f"| {nm} | " + " | ".join(fmt(np.mean(byk[k]["rmse"])) for k in BENCH_KS) + " |")

    L.append("\n### Per-trait metrics\n")
    for k in BENCH_KS:
        L.append(f"**k = {k}**\n")
        L.append("| Model | Metric | " + " | ".join(TRAIT_CODES) + " |\n|---|---|" + "---:|" * 5)
        for nm, byk in models:
            for met, lab in [("r2", "R²"), ("rmse", "RMSE"), ("mae", "MAE"), ("r", "Pearson r")]:
                L.append(f"| {nm} | {lab} | " + " | ".join(fmt(v) for v in byk[k][met]) + " |")
        L.append("")

    lin25 = np.mean(R["lin"][25]["r2"])
    L.append("## Which model ships\n")
    best_nl = None
    for nm, byk in R["nl"].items():
        v = np.mean(byk[25]["r2"])
        if best_nl is None or v > best_nl[1]:
            best_nl = (nm, v)
    if best_nl:
        gap = best_nl[1] - lin25
        L.append(f"At k=25 the linear model reaches mean R² {lin25:.4f}; the best nonlinear model ({best_nl[0]}) reaches "
                 f"{best_nl[1]:.4f}, a gap of {gap:+.4f}.\n")
        if gap > 0.01:
            L.append(f"That is above the 0.01 threshold. The linear model still ships, because it is exact to explain "
                     "and runs client-side, but the gap is real.\n")
            if gap > 0.03:
                L.append("### Decision needed\n\nThe nonlinear gap is large enough that shipping a nonlinear model "
                         "should be considered.\n")
        else:
            L.append("That is within the 0.01 threshold, so the linear model ships. It has tiny weights, it is exact to "
                     "explain, and it runs in the browser with no server.\n")
    else:
        L.append(f"Linear mean R² at k=25: {lin25:.4f}. Nonlinear benchmarks were skipped in this run.\n")
    L.append("At k=50 the shipped stage *is* the scoring formula (coefficients ±0.1, intercept 0.6 × number of "
             "reverse-keyed items), so its RMSE is 0.\n")
    L.append("Uncertainty: every stage stores the test-split residual SD (`rmse`) per trait, shown as the typical error. "
             "The band drawn around each result is conditional on the prediction: for every k < 50 and trait, the "
             f"training rows are cut into {BAND_BINS} equal-count bins of predicted percentile, and each bin stores the "
             "16th and 84th percentiles of the residual (true minus predicted score, with true scores spread over ±0.05 "
             "as in the norms) in `stages[k-1].traits[t].band` (`at` = bin centre, `lo` / `hi` = residual quantiles, "
             "interpolated linearly between centres and held constant beyond them). A pooled ±1 RMSE band is the "
             "wrong width near the ends of the scale: true scores cannot go above 5, and on skewed traits a fixed "
             "score band covers far more percentiles near the top than near the bottom.\n")
    L.append("### Result wording\n")
    L.append("The results page words each trait \"Strongly\", \"Clearly\" or \"Leaning\". \"Strongly high\" needs the "
             "point estimate at or above the 85th percentile and the cautious end of the band at or above the 80th; "
             "\"Clearly\" needs 70 and 65. The low side mirrors it (15 / 20, 30 / 35). The table checks this on the test "
             "split. Recall = share of people truly at or above the 95th (at or below the 5th) percentile on the full "
             "test who are told \"Strongly high\" (\"Strongly low\"); precision = share of those told \"Strongly high\" "
             "(\"low\") who are truly at or above the 70th (at or below the 30th); coverage = share whose true "
             "percentile lies inside the band (68% is the target). The \"pooled\" columns replay the previous rule "
             "(±1 pooled RMSE, whole band beyond 85 / 15), which almost never told high-Openness or "
             "high-Agreeableness people \"Strongly\" while telling most low scorers so.\n")
    L.append("| k | Trait | Strongly high recall | Strongly low recall | Precision high / low | Coverage | "
             "Pooled: high / low recall | Pooled coverage |\n|---:|---|---:|---:|---:|---:|---:|---:|")
    for e in R["strength"]:
        for t in range(5):
            L.append(f"| {e['k']} | {TRAIT_CODES[t]} | {e['strongHighRecall'][t] * 100:.1f}% | "
                     f"{e['strongLowRecall'][t] * 100:.1f}% | {e['strongHighPrecision'][t] * 100:.1f}% / "
                     f"{e['strongLowPrecision'][t] * 100:.1f}% | {e['coverage'][t] * 100:.1f}% | "
                     f"{e['pooledHighRecall'][t] * 100:.1f}% / {e['pooledLowRecall'][t] * 100:.1f}% | "
                     f"{e['pooledCoverage'][t] * 100:.1f}% |")
    L.append("")

    L.append("## Percentiles\n")
    L.append("The norms are the training-split full-scale scores. True scores fall on a 0.1 grid, so each is treated "
             "as uniform on ±0.05 (a continuity correction). That gives a continuous CDF and strictly increasing "
             "quantiles. We store 1001 quantiles (q = 0, 0.001, …, 1), rounded to 5 decimals. "
             "The lookup (Python `percentile_from_quantiles`, mirrored in `src/lib/model.ts`) works like this: "
             "if s ≤ q[0], return 0. If s ≥ q[1000], return 100. Otherwise find i with q[i] ≤ s < q[i+1] and return "
             "`100 · (i + (s − q[i]) / (q[i+1] − q[i])) / 1000`. Percentiles are on a 0-100 scale.\n")

    L.append("## Bias check: which trait comes out on top\n")
    ds_ = R["dominant_share"]
    L.append("Share of test respondents whose highest-percentile trait at k=25 is each trait. "
             "\"Most distinctive\" is shown as well (largest |percentile − 50|, which is what the results page uses).\n")
    L.append("| | " + " | ".join(TRAIT_CODES) + " |\n|---|" + "---:|" * 5)
    L.append("| New, k=25, highest percentile | " + " | ".join(f"{v * 100:.1f}%" for v in ds_) + " |")
    L.append("| New, k=25, most distinctive | " + " | ".join(f"{v * 100:.1f}%" for v in R["distinct_share"]) + " |")
    L.append("| Full 50-item scores, highest percentile (reference) | "
             + " | ".join(f"{v * 100:.1f}%" for v in R["full_share"]) + " |")
    if R["legacy"]:
        L.append(f"| Old Streamlit pipeline (n={R['legacy']['n']:,}) | "
                 + " | ".join(f"{v * 100:.1f}%" for v in R["legacy"]["dominantShare"]) + " |")
    fs = R["full_share"]
    C = np.array(R["corr"])
    rf = lambda a, b: f"{C[a, b]:+.2f}".replace("+", "").replace("-", "−")
    L.append("\nThe full 50-item row is the reference. Even with exact scores, the highest-percentile trait is not "
             "exactly uniform. That is not because the score distributions differ in shape: after the percentile "
             "transform every trait is close to uniform on 0-100. It comes from the correlations between traits "
             f"(full-scale scores, all {R['n']['nClean']:,} clean rows). Neuroticism runs opposite to Extraversion "
             f"(r = {rf(1, 0)}) and Conscientiousness (r = {rf(1, 3)}) and is barely related to Agreeableness "
             f"(r = {rf(1, 2)}) and Openness (r = {rf(1, 4)}). It has the most negative correlations with the other "
             "traits, so when the others are low, Neuroticism tends to be the maximum. Agreeableness correlates "
             f"positively with Extraversion (r = {rf(0, 2)}), so the two tend to be high together and split the wins. "
             f"With exact scores Neuroticism is the highest-percentile trait for {fs[1] * 100:.1f}% of "
             "people, and the short form tracks that reference, so this is not a model bias. Ranking by distance "
             "from 50, which is what the results page uses, is close to uniform at every length (table below).\n")
    L.append("| r | " + " | ".join(TRAIT_CODES) + " |\n|---|" + "---:|" * 5)
    for a in range(5):
        L.append(f"| {TRAIT_CODES[a]} | " + " | ".join(f"{C[a, b]:.3f}" for b in range(5)) + " |")
    L.append("")
    by25 = next(e for e in R["by_k"] if e["k"] == 25)
    L.append(f"The k=25 top trait matches the full-scale top trait for **{by25['dominantAgreement'] * 100:.1f}%** of test "
             f"respondents; chance is 20%. For the most-distinctive trait, which is what the results page shows, it "
             f"is {by25['distinctiveAgreement'] * 100:.1f}%.\n")
    L.append("By length (most-distinctive is the trait shown on the results card):\n")
    L.append("| k | Highest-percentile agreement | Most-distinctive agreement | Most-distinctive share "
             "(" + " / ".join(TRAIT_CODES) + ") |\n|---:|---:|---:|---|")
    for e in R["by_k"]:
        L.append(f"| {e['k']} | {e['dominantAgreement'] * 100:.1f}% | {e['distinctiveAgreement'] * 100:.1f}% | "
                 + " / ".join(f"{v * 100:.1f}%" for v in e["distinctiveShare"]) + " |")
    L.append("")
    L.append("Confusion (rows = full-scale top trait, columns = k=25 top trait; counts):\n")
    L.append("| full \\ k=25 | " + " | ".join(TRAIT_CODES) + " |\n|---|" + "---:|" * 5)
    for t in range(5):
        L.append(f"| {TRAIT_CODES[t]} | " + " | ".join(f"{v:,}" for v in R["confusion"][t]) + " |")

    L.append("\n## Legacy comparison\n")
    if R["legacy"]:
        lg = R["legacy"]
        L.append(f"We reran the old Streamlit pipeline on {lg['n']:,} test respondents. Their raw 1-5 answers went "
                 "through the old artifacts exactly as `app/main.py` did it: the top-25 items of "
                 "`cat_question_ranking.pkl`, the other items filled with `X_train_filled_means.npy`, then "
                 "`scaler.pkl`, then the five CatBoost models in `final_catboost_models.pkl`, then a "
                 "temperature-0.15 softmax with argmax.\n")
        L.append("| | " + " | ".join(TRAIT_CODES) + " |\n|---|" + "---:|" * 5)
        L.append("| Dominant share | " + " | ".join(f"{v * 100:.1f}%" for v in lg["dominantShare"]) + " |")
        L.append("| Mean raw output | " + " | ".join(fmt(v) for v in lg["meanRawPrediction"]) + " |")
        L.append("| SD raw output | " + " | ".join(fmt(v, 4) for v in lg["sdRawPrediction"]) + " |")
        for v, p in lg["constantAnswerProbe"].items():
            L.append(f"| All 25 answers = {v} | " + " | ".join(fmt(x) for x in p) + " |")
        for nm_, lab_ in (("extravert", "Textbook extravert"), ("introvert", "Textbook introvert"),
                          ("allNeutral", "All neutral")):
            if lg.get("profileProbe", {}).get(nm_):
                L.append(f"| {lab_} | " + " | ".join(fmt(x) for x in lg["profileProbe"][nm_]) + " |")
        win = int(np.argmax(lg["dominantShare"]))
        sat = lg["constantAnswerProbe"]["3"]
        L.append(f"\nThe old top trait agrees with the full-scale top trait for {lg['agreementWithFullScale'] * 100:.1f}% "
                 "of respondents; chance is 20%. The scaler and imputation means were fit on centred item data, so raw "
                 "1-5 answers land far outside the training range. Every constant answer from 2 to 5 gives identical "
                 "outputs, and the outputs barely move between respondents (SD about 0.12). The cross-trait softmax "
                 f"then hands the win to whichever trait has the highest saturated output. Here that is "
                 f"**{TRAIT_NAMES[int(np.argmax(sat))]}** ({max(sat):.3f}), which comes out on top for "
                 f"{lg['dominantShare'][win] * 100:.1f}% of real respondents.\n")
        pp = lg.get("profileProbe")
        if pp:
            L.append("Direction check: the textbook extravert profile (the asked EXT items answered at the extravert "
                     "end, other asked items neutral) gets an Extraversion output of "
                     f"{pp['extravert'][0]:.3f}, lower than the textbook introvert ({pp['introvert'][0]:.3f}) and lower "
                     f"than all-neutral answers ({pp['allNeutral'][0]:.3f}).\n")
        L.append("Note: SPEC.md says the old app almost always output Agreeableness. A faithful replay of the committed "
                 "HEAD code (`app/main.py` + `app/model_utils.py`, cross-checked call-for-call against those functions) "
                 f"gives {TRAIT_NAMES[win]} instead. Either way, the conclusion holds: the old output was essentially "
                 "constant.\n")
    else:
        L.append("The legacy artifacts were not available, so this was not reproduced in this run.\n")

    L.append("## Response style (validity check)\n")
    L.append("Straight-liners were removed in cleaning, so constant or near-constant answer patterns are outside the "
             "training data and their predictions are not meaningful. The web app flags a result when every answer is "
             "the same, when the answer SD is below the 0.1% training quantile for that k, or when the mean raw "
             "answer is outside the 0.5%-99.5% training range for that k (strong acquiescence or nay-saying). The "
             "thresholds are stored in `model.json` → `responseStyle`.\n")
    L.append("| k | Mean answer, 0.5% | Mean answer, 99.5% | Answer SD, 0.1% |\n|---:|---:|---:|---:|")
    for e in R["response_style"]:
        if e["k"] in BENCH_KS + [50]:
            L.append(f"| {e['k']} | {e['meanLo']:.3f} | {e['meanHi']:.3f} | {e['sdLo']:.3f} |")
    L.append("")
    L.append("## Plots\n")
    L.append("![R² vs k](r2_vs_k.png)\n")
    L.append("![Dominant trait share, old vs new](dominant_share.png)\n")
    first_rev_est = next(j for j, i in enumerate(R["order"]) if ITEM_TRAIT[i] == 1 and ITEM_KEYED[i] == -1)
    L.append("## Limitations\n")
    L.append("- The sample is a self-selected online sample (Open Psychometrics, 2016-2018), so the percentiles are "
             "relative to that population, not to a representative one.\n"
             "- The short form predicts the 50-item IPIP score, not a latent trait. Its error is measured against "
             "that score, which has measurement error of its own.\n"
             + band_limitation(R) + shrink_limitation(R) +
             f"- The first reverse-keyed Neuroticism item is question {first_rev_est + 1} of the order, so shorter "
             "forms have no balanced keying for Neuroticism and are sensitive to acquiescent answering. On real "
             "respondents the effect is small, because the cross-trait weights partly compensate, but degenerate "
             "patterns (agreeing with everything) push Neuroticism up. The validity check above flags those.\n")
    (rep_dir / "evaluation.md").write_text("\n".join(L) + "\n")


def main(argv=None):
    here = Path(__file__).resolve().parent
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--data", default=str(here / "data" / "data-final.csv"), help="path to data-final.csv (downloaded if absent)")
    p.add_argument("--out", default=str(here / "artifacts"))
    p.add_argument("--reports", default=str(here / "reports"))
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--sample", type=int, default=0, help="use a random sample of N raw rows (for quick runs)")
    p.add_argument("--test-frac", type=float, default=0.2)
    p.add_argument("--nl-train", type=int, default=300_000, help="training rows for the nonlinear benchmarks")
    p.add_argument("--skip-nonlinear", action="store_true")
    p.add_argument("--skip-mlp", action="store_true")
    p.add_argument("--legacy-dir", default=str(here / "legacy_eval"))
    p.add_argument("--legacy-n", type=int, default=5000)
    args = p.parse_args(argv)
    run(args)


if __name__ == "__main__":
    main()
