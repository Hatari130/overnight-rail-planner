#!/usr/bin/env python3
"""
导出轻量级「全国夕发朝至环线图」data/overnight_graph.json
供前端在浏览器内毫秒级规划任意城市的 3天 / 5天 / 7天 卧铺闭环路线。
同时支持：
- 标准夕发朝至：18:00-23:59 发，次日 05:30-11:30 到，5-16h
- 宽松含凌晨车：17:00-次日01:00 发，次日 05:00-12:00 到，5-18h
"""

import json
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
CITIES_DIR = BASE_DIR / "data" / "cities"
DATA_DIR = BASE_DIR / "data"


def to_min(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def estimate_price(dur_min: int, is_d: bool) -> float:
    hours = max(dur_min / 60.0, 2.0)
    rate = 42.0 if is_d else 21.5
    raw = max(160.0 if is_d else 68.0, hours * rate)
    return round(raw / 5.0) * 5.0


def classify_overnight(t: dict):
    """返回 (is_standard, is_relaxed)"""
    dep = to_min(t["depart_time"])
    arr = to_min(t["arrive_time"])
    ds = t["day_span"]
    dur = t["duration_min"]

    is_std = (
        (18 * 60 <= dep <= 23 * 60 + 59)
        and (5 * 60 + 30 <= arr <= 11 * 60 + 30)
        and ds == 1
        and (300 <= dur <= 960)
    )
    ok_dep_rel = (17 * 60 <= dep <= 23 * 60 + 59 and ds == 1) or (
        dep <= 60 and ds == 0
    )
    is_rel = ok_dep_rel and (5 * 60 <= arr <= 12 * 60) and (300 <= dur <= 1080)
    return is_std, is_rel


def main():
    graph = {}
    std_edges = 0
    rel_edges = 0

    for f in sorted(CITIES_DIR.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        src = d["source_city"]
        edges = {}

        for dst in d.get("destinations", []):
            to = dst["to_city"]
            best_std = None
            best_rel = None

            for t in dst.get("trains", []):
                is_std, is_rel = classify_overnight(t)
                if not is_rel:
                    continue
                is_d = t.get("category") == "动卧"
                real_p = t.get("yw_price") or t.get("srrb_price") or t.get("rw_price")
                price = real_p if real_p is not None else estimate_price(t["duration_min"], is_d)
                rec = {
                    "c": t.get("display_code") or t["train_code"],
                    "cat": "D" if is_d else "P",
                    "fs": t["from_station"],
                    "ts": t["to_station"],
                    "dep": t["depart_time"],
                    "arr": t["arrive_time"],
                    "dur": t["duration_min"],
                    "p": price,
                    "real": real_p is not None,
                    "std": is_std,
                }
                # 优选接近 8~11 小时睡眠最舒适的车次（普速优先）
                score = abs(t["duration_min"] - 570) + (80 if is_d else 0)
                if is_std:
                    if best_std is None or score < best_std[0]:
                        best_std = (score, rec)
                if best_rel is None or score < best_rel[0]:
                    best_rel = (score, rec)

            chosen = best_std[1] if best_std else (best_rel[1] if best_rel else None)
            if chosen:
                edges[to] = chosen
                rel_edges += 1
                if chosen["std"]:
                    std_edges += 1

        if edges:
            graph[src] = edges

    out_path = DATA_DIR / "overnight_graph.json"
    out_path.write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = out_path.stat().st_size / 1024.0
    print(
        f"Exported {out_path.name}: {len(graph)} cities, "
        f"{rel_edges} relaxed overnight edges ({std_edges} standard), size={size_kb:.1f} KB"
    )


if __name__ == "__main__":
    main()
