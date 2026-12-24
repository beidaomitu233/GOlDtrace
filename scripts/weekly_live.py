#!/usr/bin/env python3
"""Build the current five-trading-day GoldTrace model-II forecast."""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone

import week_benchmark as wb

ROOT = Path(__file__).resolve().parents[1]
MODEL_NAMES = {
    "market_logit": "逻辑回归",
    "market_ridge": "岭回归",
    "market_lda": "线性判别",
    "market_knn": "邻近样本",
}


def live_frame(events, start="2012-01-01", end=None, use_cache=True):
    raw = wb.fetch_extended_market(start=start, end=end, use_cache=use_cache)
    if len(raw):
        now_ny = pd.Timestamp.now(tz="America/New_York")
        latest_session = raw.index[-1].date()
        if latest_session == now_ny.date() and (now_ny.hour, now_ny.minute) < (17, 30):
            raw = raw.iloc[:-1]
    frame = wb.extended_market_features(raw)
    frame["GC"] = raw["XAU_USD"]
    prepared = wb.prepare_events(events, frame)
    frame = wb.add_event_features(frame, prepared)
    frame["fwd_ret"] = np.expm1(frame["target_ret"])
    frame["target_date"] = frame.index.to_series().shift(-wb.HORIZON).dt.strftime("%Y-%m-%d")
    frame["y"] = (frame["target_ret"] > 0).astype(float)

    excluded = {"target_ret", "fwd_ret", "target_date", "y", "GC", *wb.EVENT_FEATURES, *wb.EXTENDED_RAW_COLUMNS}
    market_features = [column for column in frame.columns if column not in excluded]
    market_features = [column for column in market_features if frame[column].notna().any()]
    frame = frame.dropna(subset=market_features).copy()
    frame["date"] = frame.index.strftime("%Y-%m-%d")
    return frame, market_features, prepared


def fit_live(frame, market_features):
    train = frame.dropna(subset=["target_ret"]).copy()
    latest = frame.iloc[-1]
    x = train[market_features].to_numpy()
    y = train["y"].to_numpy().astype(int)
    x_now = frame[market_features].iloc[[-1]].to_numpy()
    factories = wb.model_factories()
    result = {}
    for key, factory_key in [
        ("market_logit", "logit"),
        ("market_ridge", "ridge"),
        ("market_lda", "lda"),
        ("market_knn", "knn"),
    ]:
        model = clone(factories[factory_key]()).fit(x, y)
        result[key] = float(wb.probability(model, x_now)[0])

    linear = [result["market_logit"], result["market_ridge"], result["market_lda"]]
    robust = [*linear, result["market_knn"]]
    ensemble = float(np.mean(linear))
    consensus_p = float(np.mean(robust))
    signs = [p >= 0.5 for p in robust]
    direction = "涨" if ensemble >= 0.5 else "跌"
    confidence = max(ensemble, 1.0 - ensemble)
    return {
        "date": str(latest["date"]),
        "base": float(latest["GC"]),
        "direction": direction,
        "ensemble_p": ensemble,
        "confidence": confidence,
        "consensus_p": consensus_p,
        "consensus": len(set(signs)) == 1,
        "agreement": int(sum(signs)) if direction == "涨" else int(sum(not sign for sign in signs)),
        "model_count": len(robust),
        "participation": len(set(signs)) == 1,
        "high_confidence": confidence >= wb.CONFIDENCE,
        "models": [
            {"key": key, "name": MODEL_NAMES[key], "p": result[key], "direction": "涨" if result[key] >= 0.5 else "跌"}
            for key in MODEL_NAMES
        ],
        "training_rows": int(len(train)),
        "training_end": str(train["date"].iloc[-1]),
    }


def benchmark_summary():
    path = ROOT / "reports" / "weekly_benchmark.json"
    if not path.exists():
        return {}, []
    report = json.loads(path.read_text(encoding="utf-8"))
    metrics = {row["model"]: row for row in report.get("metrics", [])}
    recent = []
    for row in report.get("predictions", [])[-90:]:
        p = row.get("linear_mean_p")
        if p is None:
            continue
        pred = int(p >= 0.5)
        recent.append({
            "date": row["date"],
            "p": float(p),
            "pred": pred,
            "y": int(row["y"]),
            "hit": pred == int(row["y"]),
            "fwd_ret": float(row["fwd_ret"]),
        })
    keys = ["linear_mean", "robust_consensus", "market_mean", "always_up"]
    return {key: metrics.get(key) for key in keys if key in metrics}, recent


def clean_json(value):
    if isinstance(value, dict):
        return {key: clean_json(item) for key, item in value.items()}
    if isinstance(value, list):
        return [clean_json(item) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True)
    parser.add_argument("--no-cache", action="store_true")
    args = parser.parse_args()

    _, events = wb.load_inputs()
    frame, market_features, _ = live_frame(events, use_cache=not args.no_cache)
    forecast = fit_live(frame, market_features)
    metrics, recent = benchmark_summary()
    recent_hits = [row["hit"] for row in recent[-60:]]
    payload = {
        "status": "ok",
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "horizon_trading_days": wb.HORIZON,
        "forecast": forecast,
        "metrics": metrics,
        "recent": recent,
        "recent60_accuracy": float(np.mean(recent_hits)) if recent_hits else None,
        "method": "市场特征线性集成；逻辑回归、岭回归、线性判别取均值，邻近样本参与一致性检查。事件自动特征不计入当前上线版本。",
    }
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(clean_json(payload), ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
    print("written", out, forecast["date"], forecast["direction"], round(forecast["ensemble_p"], 4), "consensus", forecast["consensus"])


if __name__ == "__main__":
    main()
