#!/usr/bin/env python3
"""Leakage and point-in-time checks for week_benchmark.py."""

import copy
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import week_benchmark as wb  # noqa: E402


def main():
    series, events = wb.load_inputs()
    frame, market_features, _, _ = wb.build_dataset(series, events)
    row_pos = 650
    row = frame.iloc[row_pos]

    # Changing the target-day close must change the label but not any feature
    # that was supposed to be known at the origin.
    changed = copy.deepcopy(series)
    for price_row in changed["GC"]:
        if price_row[0] == row["target_date"]:
            price_row[1] *= 0.7 if row["y"] == 1 else 1.3
            break
    changed_frame, _, _, _ = wb.build_dataset(changed, events)
    np.testing.assert_allclose(
        frame.iloc[row_pos][market_features].to_numpy(dtype=float),
        changed_frame.iloc[row_pos][market_features].to_numpy(dtype=float),
        rtol=0,
        atol=0,
    )
    assert changed_frame.iloc[row_pos]["y"] != row["y"]

    # Events dated on the origin day are not used, because most records do not
    # prove that they were public before the gold close. They become usable on
    # the next trading day.
    origin = row["date"]
    same_day = {
        **copy.deepcopy(events[0]),
        "id": "test-point-in-time-same-day",
        "date": origin,
        "title": "测试 袭击 升级",
        "weight": 100,
    }
    same_frame, _, _, _ = wb.build_dataset(series, [*events, same_day])
    np.testing.assert_allclose(
        frame.iloc[row_pos][wb.EVENT_FEATURES].to_numpy(dtype=float),
        same_frame.iloc[row_pos][wb.EVENT_FEATURES].to_numpy(dtype=float),
        rtol=0,
        atol=0,
    )

    next_positions = np.flatnonzero(frame["date"].to_numpy() > origin)
    if len(next_positions):
        next_pos = int(next_positions[0])
        assert not np.array_equal(
            frame.iloc[next_pos][wb.EVENT_FEATURES].to_numpy(dtype=float),
            same_frame.iloc[next_pos][wb.EVENT_FEATURES].to_numpy(dtype=float),
        )

    print("通过 · 五日特征不读取目标日价格，事件严格晚于发布日才可用")


if __name__ == "__main__":
    main()
