#!/usr/bin/env python3
"""Strict walk-forward benchmark for five-trading-day gold direction.

Research utility only: it reads the checked-in JSON data and does not write to
the dashboard database. Event features use only events dated before the origin
trading day, and each training fold requires the five-day label to be complete
before the first test origin.
"""

from __future__ import annotations

import argparse
import json
import math
import re
from bisect import bisect_left
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
from sklearn.linear_model import LogisticRegression, RidgeClassifier
from sklearn.metrics import accuracy_score, balanced_accuracy_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import TimeSeriesSplit
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

try:
    from lightgbm import LGBMClassifier
except Exception:  # pragma: no cover - optional research dependency
    LGBMClassifier = None

ROOT = Path(__file__).resolve().parents[1]
HORIZON = 5
INITIAL_TRAIN = 500
TEST_STEP = 60
CONFIDENCE = 0.60


def load_inputs(root: Path = ROOT):
    history = json.loads((root / "data" / "history.json").read_text(encoding="utf-8"))
    geopolitics = json.loads((root / "data" / "geopolitics.json").read_text(encoding="utf-8"))
    research = json.loads((root / "data" / "research.json").read_text(encoding="utf-8"))

    by_id = {}
    for event in [*history.get("events", []), *geopolitics, *research.get("events", [])]:
        by_id[event["id"]] = event
    return history["series"], list(by_id.values())


def market_frame(series):
    dates = pd.to_datetime([row[0] for row in series["GC"]])
    frame = pd.DataFrame(index=dates)
    for symbol, rows in series.items():
        values = pd.Series(
            [float(row[1]) for row in rows],
            index=pd.to_datetime([row[0] for row in rows]),
        ).sort_index()
        frame[symbol] = values.reindex(dates).ffill()

    gc_ret = frame["GC"].pct_change()
    out = pd.DataFrame(index=dates)
    for symbol in series:
        out[symbol] = frame[symbol]
    out["fwd_ret"] = frame["GC"].shift(-HORIZON) / frame["GC"] - 1.0
    out["target_pos"] = np.arange(len(frame)) + HORIZON
    out["target_date"] = dates.to_series().shift(-HORIZON).dt.strftime("%Y-%m-%d")

    for window in [1, 3, 5, 10, 20, 60]:
        out[f"gc_ret{window}"] = frame["GC"].pct_change(window)
    for window in [5, 20, 60]:
        out[f"gc_vol{window}"] = gc_ret.rolling(window).std()
    out["gc_vol_ratio"] = out["gc_vol5"] / out["gc_vol20"]

    for symbol in ["DX", "SI", "FX", "SH"]:
        for window in [1, 5, 20]:
            out[f"{symbol.lower()}_ret{window}"] = frame[symbol].pct_change(window)
    for window in [1, 5, 20]:
        out[f"tn_chg{window}"] = frame["TN"].diff(window)

    ratio = frame["GC"] / frame["SI"]
    for window in [5, 20]:
        out[f"gs_ratio_ret{window}"] = ratio.pct_change(window)
    out["sh_sync_gap5"] = out["sh_ret5"] - out["gc_ret5"] - out["fx_ret5"]
    out["sh_sync_gap20"] = out["sh_ret20"] - out["gc_ret20"] - out["fx_ret20"]

    weekday = dates.dayofweek.to_numpy()
    out["dow_sin"] = np.sin(2 * np.pi * weekday / 5)
    out["dow_cos"] = np.cos(2 * np.pi * weekday / 5)
    return out.replace([np.inf, -np.inf], np.nan)


INDICATOR_RE = re.compile(
    r"(核心\s*)?(CPI|PPI|PCE)|非农|失业率|初请|零售销售|(?:制造业|服务业)\s*PMI|GDP|LPR|外汇储备",
    re.IGNORECASE,
)
ESCALATION_RE = re.compile("袭击|遇袭|空袭|打击|轰炸|交火|开火|发射|攻击|升级|制裁|禁运|关税|战争|冲突|封锁|军事")
DEESCALATION_RE = re.compile("停火|休战|停战|恢复通行|复航|恢复运输|恢复通航|缓和|达成协议|签署|谈判|磋商|会谈")
POLICY_RE = re.compile("美联储|降息|加息|利率|降准|LPR|央行政策")
DEMAND_RE = re.compile("购金|黄金储备|增持|ETF|持仓|实物需求|进口")
POLITICAL_RE = re.compile("选举|停摆|债务上限|财政|信用评级|弹劾|党派|司法调查")
ENERGY_RE = re.compile("石油|油价|原油|天然气|炼油|航运|红海|霍尔木兹|港口|油轮|船舶")


def topic_for(event):
    title = event.get("title", "")
    if re.search("俄乌|乌克兰|俄罗斯", title):
        return "俄乌局势"
    if re.search("胡塞|红海|也门", title):
        return "红海与也门"
    if re.search("伊朗|霍尔木兹|美伊|以伊|伊以|海峡|美以|海湾", title):
        return "伊朗与海湾"
    if re.search("加沙|巴勒斯坦|以黎|黎以|黎巴嫩|中东", title):
        return "中东与巴以"
    if re.search("关税|贸易|经贸|进口税", title):
        return "贸易政策"
    if re.search("非农|就业|失业|初请|职位空缺", title):
        return "就业市场"
    if re.search("通胀|物价|CPI|PCE|PPI", title, re.IGNORECASE):
        return "通胀数据"
    if re.search("黄金储备|增持|央行购金", title):
        return "央行购金"
    if re.search("保证金|交易所|芝商所|上金所|休市", title):
        return "交易风控"
    if re.search("ETF|持仓", title):
        return "持仓与资金"
    if re.search("选举|停摆|司法调查|信用评级", title):
        return "政治与财政"
    if re.search("美联储|降息|加息|利率|降准|LPR", title):
        return "货币政策"
    return event.get("topic") or event.get("category") or "其他"


def indicator_for(title):
    match = INDICATOR_RE.search(title)
    if not match:
        return None
    return re.sub(r"\s", "", match.group(0)).upper()


def prepare_events(events, market):
    dates = market.index
    gc_ret5 = market["GC"].pct_change(HORIZON).shift(-HORIZON)
    prepared = []
    for event in events:
        try:
            event_date = pd.Timestamp(event["date"])
        except Exception:
            continue
        pos = dates.searchsorted(event_date)
        if pos >= len(dates) - HORIZON:
            outcome = np.nan
            completion = pd.Timestamp.max
        else:
            outcome = float(gc_ret5.iloc[pos]) if pd.notna(gc_ret5.iloc[pos]) else np.nan
            completion = dates[pos + HORIZON]
        title = event.get("title", "")
        topic = topic_for(event)
        indicator = indicator_for(title)
        action = event.get("action") or event.get("stage") or event.get("category") or ""
        specific = f"ind:{indicator}" if indicator else f"ta:{topic}|{action}"
        prepared.append(
            {
                **event,
                "dt": event_date,
                "topic_derived": topic,
                "indicator": indicator,
                "sim_key": specific,
                "topic_key": f"topic:{topic}",
                "outcome5": outcome,
                "completion": completion,
                "escalation": bool(ESCALATION_RE.search(title)),
                "deescalation": bool(DEESCALATION_RE.search(title)),
                "policy": bool(POLICY_RE.search(title)),
                "demand": bool(DEMAND_RE.search(title)),
                "political": bool(POLITICAL_RE.search(title)),
                "energy": bool(ENERGY_RE.search(title)),
            }
        )
    prepared.sort(key=lambda row: (row["dt"], row["id"]))
    return prepared


def similarity_lookup(events):
    groups = defaultdict(list)
    for event in events:
        if not np.isfinite(event["outcome5"]):
            continue
        for key in [event["sim_key"], event["topic_key"]]:
            groups[key].append((event["completion"], event["outcome5"], max(float(event.get("weight", 50)), 1.0)))
    lookup = {}
    for key, rows in groups.items():
        rows.sort(key=lambda row: row[0])
        lookup[key] = {
            "dates": [row[0] for row in rows],
            "returns": np.array([row[1] for row in rows], dtype=float),
            "weights": np.array([row[2] for row in rows], dtype=float),
            "cum_ret": np.cumsum([row[1] * row[2] for row in rows]),
            "cum_weight": np.cumsum([row[2] for row in rows]),
        }
    return lookup


def group_mean(group, before):
    n = bisect_left(group["dates"], before)
    if n < 2 or group["cum_weight"][n - 1] == 0:
        return np.nan, 0
    return float(group["cum_ret"][n - 1] / group["cum_weight"][n - 1]), n


def add_event_features(market, events):
    frame = market.copy()
    dates = frame.index
    lookup = similarity_lookup(events)
    windows = [1, 3, 10]
    result = {name: np.zeros(len(frame)) for name in [
        "ev_weight1", "ev_weight3", "ev_weight10",
        "ev_geo_weight3", "ev_high3", "ev_escalation3", "ev_deescalation3",
        "ev_policy3", "ev_demand10", "ev_political10", "ev_energy3",
        "ev_similar_ret", "ev_similar_count", "ev_recent_weight",
    ]}

    event_dates = [event["dt"] for event in events]
    for i, origin in enumerate(dates):
        # Conservative point-in-time rule: only events strictly before the origin date.
        # All rolling windows are at most ten calendar days, so only that slice is needed.
        first = bisect_left(event_dates, origin - pd.Timedelta(days=10))
        last = bisect_left(event_dates, origin)
        prior = events[first:last]
        recent3 = [event for event in prior if event["dt"] >= origin - pd.Timedelta(days=3)]
        for window in windows:
            subset = [event for event in prior if event["dt"] >= origin - pd.Timedelta(days=window)]
            result[f"ev_weight{window}"][i] = sum((float(event.get("weight", 50)) - 50.0) / 50.0 for event in subset)
        result["ev_geo_weight3"][i] = sum(
            (float(event.get("weight", 50)) - 50.0) / 50.0 for event in recent3 if event.get("category") == "地缘局势"
        )
        result["ev_high3"][i] = sum(float(event.get("weight", 50)) >= 70 for event in recent3)
        result["ev_escalation3"][i] = sum(event["escalation"] for event in recent3)
        result["ev_deescalation3"][i] = sum(event["deescalation"] for event in recent3)
        result["ev_policy3"][i] = sum(event["policy"] for event in recent3)
        result["ev_demand10"][i] = sum(
            event["demand"] for event in prior if event["dt"] >= origin - pd.Timedelta(days=10)
        )
        result["ev_political10"][i] = sum(
            event["political"] for event in prior if event["dt"] >= origin - pd.Timedelta(days=10)
        )
        result["ev_energy3"][i] = sum(event["energy"] for event in recent3)
        result["ev_recent_weight"][i] = sum(float(event.get("weight", 50)) / 100.0 for event in recent3)

        weighted_signal = 0.0
        total_weight = 0.0
        total_count = 0
        for event in recent3:
            if float(event.get("weight", 50)) < 50:
                continue
            mean, count = group_mean(lookup.get(event["sim_key"], {"dates": []}), origin)
            if not np.isfinite(mean) or count < 2:
                mean, count = group_mean(lookup.get(event["topic_key"], {"dates": []}), origin)
            if np.isfinite(mean) and count >= 2:
                weight = float(event.get("weight", 50)) / 100.0
                weighted_signal += weight * mean
                total_weight += weight
                total_count += count
        if total_weight:
            result["ev_similar_ret"][i] = weighted_signal / total_weight
            result["ev_similar_count"][i] = min(total_count, 50) / 50.0

    for key, values in result.items():
        frame[key] = values
    return frame



EXTENDED_TICKERS = {
    "XAU_USD": "GC=F", "EUR_USD": "EURUSD=X", "SILVER": "SI=F",
    "OIL_WTI": "CL=F", "COPPER": "HG=F", "PLATINUM": "PL=F",
    "PALLADIUM": "PA=F", "SP500": "^GSPC", "VIX": "^VIX",
    "NASDAQ": "^IXIC", "USD_JPY": "USDJPY=X", "USD_CNY": "CNY=X",
    "BONDS_20": "TLT", "TIPS_10Y": "TIP", "HY_ETF": "HYG", "IG_ETF": "LQD",
}
EXTENDED_FRED = {
    "US_10Y": "DGS10", "US_2Y": "DGS2", "US_REAL10": "DFII10",
    "DXY": "DTWEXBGS", "FED_RATE": "FEDFUNDS", "ECB_RATE": "ECBDFR",
}
EXTENDED_RAW_COLUMNS = set(EXTENDED_TICKERS) | set(EXTENDED_FRED) | {"XAU_HIGH", "XAU_LOW", "XAU_VOL"}


def fetch_extended_market(start="2012-01-01", end=None, use_cache=True):
    """Download free market/macro data, with a local parquet cache.

    Sources are Yahoo Finance and FRED. Slow FRED policy series are shifted by
    five trading days and the broad dollar index by one day as a conservative
    publication-lag adjustment.
    """
    if end is None:
        end = (pd.Timestamp.today().normalize() + pd.Timedelta(days=1)).strftime("%Y-%m-%d")
    cache_dir = Path.home() / ".cache" / "goldtrace"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache = cache_dir / f"extended_market_v2_{start}_{end}.parquet"
    if use_cache and cache.exists():
        return pd.read_parquet(cache)

    import yfinance as yf
    reverse = {symbol: name for name, symbol in EXTENDED_TICKERS.items()}
    raw = yf.download(
        list(EXTENDED_TICKERS.values()), start=start, end=end,
        auto_adjust=True, progress=False, threads=True,
    )
    if raw.empty:
        raise RuntimeError("Yahoo Finance returned no market data")
    close = raw["Close"].copy()
    failed = [
        symbol for symbol in EXTENDED_TICKERS.values()
        if symbol not in close.columns or close[symbol].dropna().empty
    ]
    for symbol in failed:
        try:
            retry = yf.download(symbol, start=start, end=end, auto_adjust=True, progress=False, threads=False)
            if retry.empty:
                continue
            series = retry["Close"][symbol] if isinstance(retry.columns, pd.MultiIndex) else retry["Close"]
            close[symbol] = series
        except Exception:
            pass
    close.columns = [reverse.get(col, col) for col in close.columns]
    high = raw["High"]["GC=F"].rename("XAU_HIGH")
    low = raw["Low"]["GC=F"].rename("XAU_LOW")
    volume = raw["Volume"]["GC=F"].rename("XAU_VOL")

    fred_series = []
    for name, series_id in EXTENDED_FRED.items():
        url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}&cosd={start}&coed={end}"
        try:
            data = pd.read_csv(url)
            data["observation_date"] = pd.to_datetime(data["observation_date"])
            values = data.set_index("observation_date")[series_id].replace(".", np.nan).astype(float).rename(name)
        except Exception:
            values = pd.Series(dtype=float, name=name)
        fred_series.append(values)
    fred = pd.concat(fred_series, axis=1)

    # Retain true COMEX sessions rather than synthetic business days, so the
    # five-step target really is five gold trading sessions.
    trade_dates = set(close["XAU_USD"].dropna().index)
    merged = pd.concat([close, high, low, volume, fred], axis=1).sort_index().resample("B").last()
    merged = merged[merged.index.isin(trade_dates)]
    market_cols = list(EXTENDED_TICKERS) + ["XAU_HIGH", "XAU_LOW", "XAU_VOL"]
    merged[market_cols] = merged[market_cols].ffill(limit=2)
    merged[list(EXTENDED_FRED)] = merged[list(EXTENDED_FRED)].ffill()
    merged[["FED_RATE", "ECB_RATE"]] = merged[["FED_RATE", "ECB_RATE"]].shift(5)
    merged["DXY"] = merged["DXY"].shift(1)
    # Gold's own OHLC is known at the close, but most cross-market and FRED
    # series are final later (or use a different close time). Use their prior
    # session values so the benchmark does not depend on a timing loophole.
    gold_columns = {"XAU_USD", "XAU_HIGH", "XAU_LOW", "XAU_VOL"}
    non_gold = [column for column in merged.columns if column not in gold_columns]
    merged[non_gold] = merged[non_gold].shift(1)
    merged = merged.dropna(subset=["XAU_USD"])
    if use_cache:
        merged.to_parquet(cache)
    return merged


def _rsi(price, period=14):
    diff = price.diff()
    gain = diff.clip(lower=0).rolling(period).mean()
    loss = (-diff.clip(upper=0)).rolling(period).mean()
    return 100 - 100 / (1 + gain / (loss + 1e-9))


def extended_market_features(raw):
    """Compact XAU/USD feature set across technical, macro and cross-asset channels."""
    out = pd.DataFrame(index=raw.index)
    price = raw["XAU_USD"]
    log_ret = np.log(price / price.shift(1))
    out["target_ret"] = np.log(price.shift(-HORIZON) / price)

    for window in [1, 2, 3, 5, 10, 20, 40, 60]:
        out[f"ret{window}"] = np.log(price / price.shift(window))
    out["rsi14"] = _rsi(price)
    out["rsi7"] = _rsi(price, 7)
    out["rsi_div"] = out["rsi7"] - out["rsi14"]
    fast = price.ewm(span=12, adjust=False).mean()
    slow = price.ewm(span=26, adjust=False).mean()
    macd = fast - slow
    signal = macd.ewm(span=9, adjust=False).mean()
    out["macd_diff"] = macd - signal
    out["macd_slope"] = out["macd_diff"].diff(3)

    ma20 = price.rolling(20).mean()
    sd20 = price.rolling(20).std()
    out["bb_width"] = 4 * sd20 / price
    out["bb_pos"] = (price - (ma20 - 2 * sd20)) / (4 * sd20 + 1e-9)
    hi14 = price.rolling(14).max()
    lo14 = price.rolling(14).min()
    out["stoch"] = 100 * (price - lo14) / (hi14 - lo14 + 1e-9)
    true_range = pd.concat([
        raw["XAU_HIGH"] - raw["XAU_LOW"],
        (raw["XAU_HIGH"] - price.shift()).abs(),
        (raw["XAU_LOW"] - price.shift()).abs(),
    ], axis=1).max(axis=1)
    out["atr14"] = true_range.rolling(14).mean() / price

    for fast_n, slow_n in [(10, 30), (20, 50), (50, 200)]:
        fast_ma = price.rolling(fast_n).mean()
        slow_ma = price.rolling(slow_n).mean()
        out[f"ma{fast_n}_{slow_n}"] = (fast_ma - slow_ma) / (slow_ma + 1e-9)
    out["price_vs200"] = (price - price.rolling(200).mean()) / (price.rolling(200).mean() + 1e-9)
    out["z60"] = (price - price.rolling(60).mean()) / (price.rolling(60).std() + 1e-9)
    out["pos52w"] = (price - price.rolling(252).min()) / (price.rolling(252).max() - price.rolling(252).min() + 1e-9)

    for window in [5, 20, 60]:
        out[f"vol{window}"] = log_ret.rolling(window).std() * np.sqrt(252)
    out["vol_ratio"] = out["vol5"] / (out["vol20"] + 1e-9)
    out["vol_z"] = (out["vol20"] - out["vol20"].rolling(252).mean()) / (out["vol20"].rolling(252).std() + 1e-9)
    out["parkinson"] = np.sqrt((np.log(raw["XAU_HIGH"] / raw["XAU_LOW"]) ** 2).rolling(20).mean() / (4 * np.log(2))) * np.sqrt(252)

    for column, prefix in [("EUR_USD", "eurusd"), ("USD_JPY", "usdjpy"), ("DXY", "dxy")]:
        for window in [1, 5, 20]:
            out[f"{prefix}_ret{window}"] = np.log(raw[column] / raw[column].shift(window))
    out["dxy_z60"] = (raw["DXY"] - raw["DXY"].rolling(60).mean()) / (raw["DXY"].rolling(60).std() + 1e-9)
    out["us10y"] = raw["US_10Y"]
    out["us10y_chg5"] = raw["US_10Y"].diff(5)
    out["us10y_chg20"] = raw["US_10Y"].diff(20)
    out["us2y_chg5"] = raw["US_2Y"].diff(5)
    out["curve"] = raw["US_10Y"] - raw["US_2Y"]
    out["curve_chg"] = out["curve"].diff(10)
    out["real_yield"] = raw["US_REAL10"]
    out["real_yield_chg"] = raw["US_REAL10"].diff(5)
    out["fed_rate"] = raw["FED_RATE"]

    for column, prefix in [
        ("SP500", "sp500"), ("VIX", "vix"), ("NASDAQ", "nasdaq"), ("BONDS_20", "bonds"),
        ("SILVER", "silver"), ("OIL_WTI", "oil"), ("COPPER", "copper"), ("PLATINUM", "platinum"),
        ("PALLADIUM", "palladium"), ("TIPS_10Y", "tips"), ("HY_ETF", "hy"), ("IG_ETF", "ig"),
        ("USD_CNY", "cny"),
    ]:
        for window in [5, 20]:
            out[f"{prefix}_ret{window}"] = np.log(raw[column] / raw[column].shift(window))
    out["vix_level"] = raw["VIX"]
    out["vix_z60"] = (raw["VIX"] - raw["VIX"].rolling(60).mean()) / (raw["VIX"].rolling(60).std() + 1e-9)
    out["gs_ratio"] = price / raw["SILVER"]
    out["gs_ratio_z"] = (out["gs_ratio"] - out["gs_ratio"].rolling(60).mean()) / (out["gs_ratio"].rolling(60).std() + 1e-9)

    for column, name in [("SP500", "sp500"), ("VIX", "vix"), ("BONDS_20", "bonds"), ("DXY", "dxy")]:
        asset_return = np.log(raw[column] / raw[column].shift()) if column != "VIX" else raw[column].pct_change()
        for window in [20, 60]:
            out[f"corr_{name}{window}"] = log_ret.rolling(window).corr(asset_return)

    out["dow"] = raw.index.dayofweek / 4
    out["month"] = raw.index.month / 12
    return out.replace([np.inf, -np.inf], np.nan)


def build_extended_dataset(events, start="2012-01-01", end=None, use_cache=True):
    raw = fetch_extended_market(start=start, end=end, use_cache=use_cache)
    frame = extended_market_features(raw)
    frame["GC"] = raw["XAU_USD"]
    prepared = prepare_events(events, frame)
    frame = add_event_features(frame, prepared)
    frame["fwd_ret"] = np.expm1(frame["target_ret"])
    frame["target_date"] = frame.index.to_series().shift(-HORIZON).dt.strftime("%Y-%m-%d")
    frame["y"] = (frame["target_ret"] > 0).astype(float)

    excluded = {"target_ret", "fwd_ret", "target_date", "y", "GC", *EVENT_FEATURES, *EXTENDED_RAW_COLUMNS}
    market_features = [column for column in frame.columns if column not in excluded]
    frame = frame.dropna(subset=["target_ret", *market_features]).copy()
    frame["date"] = frame.index.strftime("%Y-%m-%d")
    return frame, market_features, EVENT_FEATURES, prepared

EVENT_FEATURES = [
    "ev_weight1", "ev_weight3", "ev_weight10", "ev_geo_weight3", "ev_high3",
    "ev_escalation3", "ev_deescalation3", "ev_policy3", "ev_demand10",
    "ev_political10", "ev_energy3", "ev_similar_ret", "ev_similar_count", "ev_recent_weight",
]


def build_dataset(series, events):
    market = market_frame(series)
    prepared = prepare_events(events, market)
    frame = add_event_features(market, prepared)
    frame["y"] = (frame["fwd_ret"] > 0).astype(float)
    market_features = [
        col for col in frame.columns
        if col not in {"fwd_ret", "target_pos", "target_date", "y", *EVENT_FEATURES, *series.keys()}
    ]
    frame = frame.dropna(subset=["fwd_ret", *market_features]).copy()
    frame["date"] = frame.index.strftime("%Y-%m-%d")
    return frame, market_features, EVENT_FEATURES, prepared


def probability(model, x):
    if hasattr(model, "predict_proba"):
        return model.predict_proba(x)[:, 1]
    if hasattr(model, "decision_function"):
        z = model.decision_function(x)
        return 1.0 / (1.0 + np.exp(-np.clip(z, -30, 30)))
    return model.predict(x).astype(float)


def model_factories():
    factories = {
        "logit": lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.5, max_iter=3000, class_weight="balanced")),
        "ridge": lambda: make_pipeline(StandardScaler(), RidgeClassifier(alpha=5.0, class_weight="balanced")),
        "lda": lambda: make_pipeline(StandardScaler(), LinearDiscriminantAnalysis()),
        "knn": lambda: make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=35, weights="distance")),
        "hgb": lambda: HistGradientBoostingClassifier(
            max_iter=80, learning_rate=0.04, max_leaf_nodes=4,
            l2_regularization=20.0, random_state=42,
        ),
        "rf": lambda: RandomForestClassifier(
            n_estimators=60,
            min_samples_leaf=15,
            max_features="sqrt",
            class_weight="balanced_subsample",
            random_state=42,
            n_jobs=-1,
        ),
    }
    if LGBMClassifier is not None:
        factories["lgbm"] = lambda: LGBMClassifier(
            n_estimators=80,
            learning_rate=0.04,
            num_leaves=8,
            min_child_samples=35,
            subsample=0.8,
            colsample_bytree=0.7,
            reg_lambda=10.0,
            random_state=42,
            verbose=-1,
        )
    return factories


def fit_stack(x, y, factories):
    x = np.asarray(x)
    y = np.asarray(y).astype(int)
    names = list(factories)
    if len(x) < 160:
        meta = LogisticRegression(C=0.5, max_iter=3000, class_weight="balanced")
        fitted = {name: clone(factory()).fit(x, y) for name, factory in factories.items()}
        def predict(xnew):
            probs = np.column_stack([probability(model, xnew) for model in fitted.values()])
            return probs.mean(axis=1)
        return predict

    splitter = TimeSeriesSplit(n_splits=3, gap=HORIZON)
    oof = np.full((len(x), len(names)), np.nan)
    for train_idx, valid_idx in splitter.split(x):
        for j, (name, factory) in enumerate(factories.items()):
            model = clone(factory()).fit(x[train_idx], y[train_idx])
            oof[valid_idx, j] = probability(model, x[valid_idx])
    valid = np.isfinite(oof).all(axis=1)
    meta = LogisticRegression(C=0.5, max_iter=3000, class_weight="balanced")
    meta.fit(oof[valid], y[valid])
    fitted = {name: clone(factory()).fit(x, y) for name, factory in factories.items()}

    def predict(xnew):
        probs = np.column_stack([probability(model, xnew) for model in fitted.values()])
        return meta.predict_proba(probs)[:, 1]

    return predict


def metric_row(name, y, p, forced=None):
    pred = np.asarray(forced if forced is not None else (p >= 0.5).astype(int))
    row = {
        "model": name,
        "accuracy": accuracy_score(y, pred),
        "balanced_accuracy": balanced_accuracy_score(y, pred),
        "brier": brier_score_loss(y, np.clip(p, 0, 1)) if p is not None else np.nan,
        "auc": roc_auc_score(y, p) if p is not None and len(np.unique(y)) > 1 else np.nan,
    }
    high = (p >= CONFIDENCE) | (p <= 1 - CONFIDENCE) if p is not None else np.zeros(len(y), dtype=bool)
    row["coverage"] = float(high.mean())
    row["high_conf_accuracy"] = accuracy_score(y[high], pred[high]) if high.any() else np.nan
    sweep = {}
    if p is not None:
        for threshold in [0.55, 0.60, 0.65, 0.70]:
            selected = (p >= threshold) | (p <= 1 - threshold)
            sweep[f"{threshold:.2f}"] = {
                "coverage": float(selected.mean()),
                "accuracy": float(accuracy_score(y[selected], pred[selected])) if selected.any() else None,
            }
    row["confidence_sweep"] = sweep
    return row


def consensus_metric_row(name, y, probabilities, selected):
    probabilities = np.asarray(probabilities)
    selected = np.asarray(selected, dtype=bool)
    pred = (probabilities >= 0.5).astype(int)
    row = {
        "model": name,
        "accuracy": accuracy_score(y[selected], pred[selected]) if selected.any() else np.nan,
        "balanced_accuracy": balanced_accuracy_score(y[selected], pred[selected]) if selected.any() else np.nan,
        "brier": brier_score_loss(y[selected], np.clip(probabilities[selected], 0, 1)) if selected.any() else np.nan,
        "auc": roc_auc_score(y, probabilities) if len(np.unique(y)) > 1 else np.nan,
        "coverage": float(selected.mean()),
        "high_conf_accuracy": accuracy_score(y[selected], pred[selected]) if selected.any() else np.nan,
        "confidence_sweep": {},
        "consensus_only": True,
    }
    return row


def walkforward(frame, market_features, event_features, initial_train=INITIAL_TRAIN, test_start=None):
    rows = []
    predictions = []
    all_features = market_features + event_features
    factories = model_factories()

    x_market_all = frame[market_features].to_numpy()
    x_event_all = frame[event_features].to_numpy()
    x_full_all = frame[all_features].to_numpy()
    y_all = frame["y"].to_numpy().astype(int)
    date_values = frame["date"].to_numpy()

    if test_start:
        matches = np.flatnonzero(date_values >= test_start)
        first_test = int(matches[0]) if len(matches) else len(frame)
    else:
        first_test = initial_train
    persistence_column = "gc_ret5" if "gc_ret5" in frame.columns else "ret5"

    for start in range(first_test, len(frame), TEST_STEP):
        end = min(start + TEST_STEP, len(frame))
        first_test_date = frame["date"].iloc[start]
        base_train_idx = np.flatnonzero(frame["target_date"].to_numpy() < first_test_date)
        test_idx = np.arange(start, end)
        if len(base_train_idx) < 300 or not len(test_idx):
            continue
        if frame["target_date"].iloc[base_train_idx].max() >= first_test_date:
            raise AssertionError("Training label crosses test boundary")

        y_train = y_all[base_train_idx]
        majority = float(y_train.mean() >= 0.5)
        block_rows = []
        for i in test_idx:
            persistence = float(frame[persistence_column].iloc[i] > 0)
            block_rows.append({
                "date": frame["date"].iloc[i],
                "year": frame["date"].iloc[i][:4],
                "y": int(y_all[i]),
                "fwd_ret": float(frame["fwd_ret"].iloc[i]),
                "always_up_p": 1.0,
                "majority_p": float(y_train.mean()),
                "majority_pred": majority,
                "persistence_p": persistence,
                "persistence_pred": persistence,
            })

        configs = [
            ("event_logit", x_event_all, factories["logit"], "2022-01-01"),
            ("market_logit", x_market_all, factories["logit"], None),
            ("market_ridge", x_market_all, factories["ridge"], None),
            ("market_lda", x_market_all, factories["lda"], None),
            ("market_knn", x_market_all, factories["knn"], None),
            ("market_hgb", x_market_all, factories["hgb"], None),
            ("market_rf", x_market_all, factories["rf"], None),
            ("full_logit", x_full_all, factories["logit"], None),
            ("recent_full_logit", x_full_all, factories["logit"], "2022-01-01"),
        ]
        if "lgbm" in factories:
            configs.append(("market_lgbm", x_market_all, factories["lgbm"], None))

        for name, xall, factory, train_start in configs:
            train_idx = base_train_idx
            if train_start:
                train_idx = train_idx[date_values[train_idx] >= train_start]
            minimum = 200 if train_start else 300
            if len(train_idx) < minimum:
                continue
            model = clone(factory()).fit(xall[train_idx], y_all[train_idx])
            probs = probability(model, xall[test_idx])
            for row, p in zip(block_rows, probs):
                row[name + "_p"] = float(p)

        # Fixed transparent ensembles. They are deliberately simple so the
        # aggregation rule itself cannot be fitted on the test period.
        for row in block_rows:
            linear = [row.get(key) for key in ["market_logit_p", "market_ridge_p", "market_lda_p"]]
            if all(value is not None for value in linear):
                row["linear_mean_p"] = float(np.mean(linear))
            hybrid = [row.get(key) for key in ["market_lda_p", "event_logit_p", "recent_full_logit_p"]]
            if all(value is not None for value in hybrid):
                row["hybrid_mean_p"] = float(np.mean(hybrid))
            robust = [row.get(key) for key in [
                "market_logit_p", "market_ridge_p", "market_lda_p", "market_knn_p",
            ]]
            if all(value is not None for value in robust):
                row["robust_mean_p"] = float(np.mean(robust))
                row["robust_std"] = float(np.std(robust))
            all_market = [row.get(key) for key in [
                "market_logit_p", "market_ridge_p", "market_lda_p", "market_knn_p",
                "market_hgb_p", "market_rf_p", "market_lgbm_p",
            ] if row.get(key) is not None]
            if all_market:
                row["market_mean_p"] = float(np.mean(all_market))
                row["market_std"] = float(np.std(all_market))

        # Linear/KNN stacking is the learned aggregation lane. Tree models are
        # evaluated separately but excluded here to keep the meta-model small.
        stack_factories = {
            key: factories[key]
            for key in ["logit", "ridge", "lda", "knn"]
            if key in factories
        }
        if len(base_train_idx) >= 300:
            market_stack = fit_stack(x_market_all[base_train_idx], y_train, stack_factories)
            for row, p in zip(block_rows, market_stack(x_market_all[test_idx])):
                row["market_stack_p"] = float(p)

        predictions.extend(block_rows)

    pred = pd.DataFrame(predictions)
    y = pred["y"].to_numpy()
    specs = [
        ("always_up", "always_up_p", np.ones(len(pred), dtype=int)),
        ("majority", "majority_p", pred["majority_pred"].to_numpy().astype(int)),
        ("persistence", "persistence_p", pred["persistence_pred"].to_numpy().astype(int)),
    ]
    for col in pred.columns:
        if col.endswith("_p") and col not in {"always_up_p", "majority_p", "persistence_p"}:
            specs.append((col[:-2], col, None))
    for name, col, forced in specs:
        rows.append(metric_row(name, y, pred[col].to_numpy(), forced))

    for consensus_name, columns in {
        "robust_consensus": ["market_logit_p", "market_ridge_p", "market_lda_p", "market_knn_p"],
        "diverse_consensus": [
            "market_logit_p", "market_ridge_p", "market_lda_p", "market_knn_p",
            "market_hgb_p", "market_rf_p", "market_lgbm_p",
        ],
    }.items():
        available = [column for column in columns if column in pred.columns]
        if len(available) < 3:
            continue
        probabilities = pred[available].mean(axis=1).to_numpy()
        signs = (pred[available].to_numpy() >= 0.5).astype(int)
        selected = np.ptp(signs, axis=1) == 0
        rows.append(consensus_metric_row(consensus_name, y, probabilities, selected))

    yearly = []
    for year, group in pred.groupby("year"):
        yy = group["y"].to_numpy()
        row = {"year": year, "n": len(group)}
        for name, col, forced in specs:
            p = group[col].to_numpy()
            if name == "always_up":
                cls = np.ones(len(group), dtype=int)
            elif name in {"majority", "persistence"}:
                cls = group[name + "_pred"].to_numpy().astype(int)
            else:
                cls = (p >= 0.5).astype(int)
            row[name] = accuracy_score(yy, cls)
        yearly.append(row)

    return pd.DataFrame(rows).sort_values("balanced_accuracy", ascending=False), pred, pd.DataFrame(yearly)

def print_report(metrics, predictions, yearly):
    display = metrics.copy()
    for col in ["accuracy", "balanced_accuracy", "brier", "auc", "coverage", "high_conf_accuracy"]:
        display[col] = display[col].map(lambda x: "" if pd.isna(x) else round(float(x), 4))
    print("\n=== 未来5个交易日方向：严格滚动样本外结果 ===")
    print(display.to_string(index=False))
    print("\n=== 年度准确率 ===")
    print(yearly.round(3).to_string(index=False))
    print("\n样本", len(predictions), predictions["date"].min(), "至", predictions["date"].max(), "上涨占比", round(predictions["y"].mean(), 4))
    preferred = "market_stack_p" if "market_stack_p" in predictions else ("hybrid_mean_p" if "hybrid_mean_p" in predictions else None)
    best = predictions[["date", "y", "fwd_ret", preferred]].tail(5) if preferred else predictions.tail(5)
    print("\n最近5条样本外预测")
    print(best.to_string(index=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(ROOT / "reports" / "weekly_benchmark.json"))
    parser.add_argument("--initial-train", type=int, default=INITIAL_TRAIN)
    parser.add_argument("--market-source", choices=["extended", "builtin"], default="extended")
    parser.add_argument("--market-start", default="2012-01-01")
    parser.add_argument("--market-end", default=None)
    parser.add_argument("--test-start", default="2024-01-01")
    parser.add_argument("--no-cache", action="store_true")
    args = parser.parse_args()

    series, events = load_inputs()
    market_source = args.market_source
    if market_source == "extended":
        try:
            frame, market_features, event_features, prepared = build_extended_dataset(
                events, start=args.market_start, end=args.market_end, use_cache=not args.no_cache,
            )
        except Exception as exc:
            print("扩展行情下载失败，退回内置行情:", exc)
            market_source = "builtin"
    if market_source == "builtin":
        frame, market_features, event_features, prepared = build_dataset(series, events)

    metrics, predictions, yearly = walkforward(
        frame, market_features, event_features,
        initial_train=args.initial_train, test_start=args.test_start,
    )
    print_report(metrics, predictions, yearly)

    output = {
        "horizon_trading_days": HORIZON,
        "market_source": market_source,
        "test_start": args.test_start,
        "initial_train": args.initial_train,
        "test_step": TEST_STEP,
        "confidence_threshold": CONFIDENCE,
        "event_count": len(prepared),
        "rows": len(frame),
        "market_features": market_features,
        "event_features": event_features,
        "metrics": metrics.to_dict(orient="records"),
        "yearly": yearly.to_dict(orient="records"),
        "predictions": predictions.to_dict(orient="records"),
    }
    path = Path(args.output)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print("\n已写入", path)


if __name__ == "__main__":
    main()
