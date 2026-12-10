#!/usr/bin/env python3
"""
基于全国 677 城全量卧铺直达数据，分析三个核心产品问题：
1. 「夕发朝至」不同时间窗口定义的数据覆盖对比
2. 超长耗时车次（24h+ / 36h+）的真实占比与分层策略
3. 南京出发「游玩 5 天 · 全程夕发朝至 · 0 住宿费」真实卧铺环线实测
"""

import json
from collections import Counter
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
CITIES_DIR = BASE_DIR / "data" / "cities"


def to_min(s: str) -> int:
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def main():
    all_segs = []
    adj = {}

    for f in CITIES_DIR.glob("*.json"):
        d = json.loads(f.read_text(encoding="utf-8"))
        src = d["source_city"]
        adj[src] = {}
        for dst in d["destinations"]:
            to = dst["to_city"]
            for t in dst["trains"]:
                all_segs.append((src, to, t))
            cands = [t for t in dst["trains"] if t.get("is_overnight_ideal")]
            if cands:
                adj[src][to] = sorted(cands, key=lambda x: x["duration_min"])[0]

    total = len(all_segs)
    print(f"全国有向车次区间总数: {total}")

    # 1. 历时分布
    buckets = Counter()
    nj_buckets = Counter()
    nj_long_examples = []
    for src, to, t in all_segs:
        m = t["duration_min"]
        if m < 360:
            k = "<6h (短途/睡不够)"
        elif m <= 900:
            k = "6-15h (一晚黄金卧铺)"
        elif m <= 1440:
            k = "15-24h (跨日长途)"
        elif m <= 2160:
            k = "24-36h (一天一夜)"
        else:
            k = ">36h (多日超长线)"
        buckets[k] += 1
        if src == "南京":
            nj_buckets[k] += 1
            if m > 1440:
                nj_long_examples.append((to, t["train_code"], m, t["day_span"]))

    print("\n=== 1. 全国卧铺区间历时分布 ===")
    order = [
        "<6h (短途/睡不够)",
        "6-15h (一晚黄金卧铺)",
        "15-24h (跨日长途)",
        "24-36h (一天一夜)",
        ">36h (多日超长线)",
    ]
    for k in order:
        v = buckets[k]
        nv = nj_buckets[k]
        print(f"  {k:22s}: 全国 {v:5d} ({v/total*100:4.1f}%) | 南京出发 {nv:3d}")

    nj_long_examples.sort(key=lambda x: -x[2])
    print("  南京最远长途样例:", [(x[0], x[1], f"{x[2]//60}h{x[2]%60}m", f"+{x[3]}天") for x in nj_long_examples[:8]])

    # 2. 不同「夕发朝至」定义对比
    defs = [
        ("黄金严选 (19:00-23:30发, 次日06:00-10:00到, 6-14h)", 19 * 60, 23 * 60 + 30, 6 * 60, 10 * 60, 360, 840),
        ("标准舒适 (18:00-23:59发, 次日05:30-11:30到, 5-16h)", 18 * 60, 23 * 60 + 59, 5 * 60 + 30, 11 * 60 + 30, 300, 960),
        ("宽松穷游 (17:00-01:00发, 次日05:00-12:00到, 5-18h)", 17 * 60, 25 * 60, 5 * 60, 12 * 60, 300, 1080),
    ]
    print("\n=== 2. 不同「夕发朝至」时间定义覆盖对比 ===")
    for name, d1, d2, a1, a2, m1, m2 in defs:
        pairs = set()
        nj_pairs = set()
        for src, to, t in all_segs:
            dep = to_min(t["depart_time"])
            arr = to_min(t["arrive_time"])
            ds = t["day_span"]
            dur = t["duration_min"]
            ok_dep = (d1 <= dep <= min(d2, 1439) and ds == 1) or (
                d2 > 1440 and dep <= (d2 - 1440) and ds == 0
            )
            if ok_dep and (a1 <= arr <= a2) and (m1 <= dur <= m2):
                pairs.add((src, to))
                if src == "南京":
                    nj_pairs.add(to)
        print(f"  {name}")
        print(f"    -> 全国城市对: {len(pairs)} | 南京直达: {len(nj_pairs)} 城")

    # 3. 南京出发 5 天游玩（5夜4城 或 6夜5城 全程夕发朝至环线）
    famous = {
        "北京", "天津", "秦皇岛", "青岛", "济南", "西安", "洛阳", "开封", "郑州",
        "武汉", "长沙", "南昌", "九江", "厦门", "福州", "广州", "深圳", "桂林",
        "南宁", "成都", "重庆", "贵阳", "昆明", "沈阳", "大连", "哈尔滨", "长春",
        "太原", "大同", "呼和浩特", "银川", "兰州", "杭州", "宁波", "温州", "黄山",
        "景德镇", "张家界", "宜昌", "襄阳", "威海", "烟台", "日照", "承德", "衡阳",
        "武夷山", "上饶", "赣州", "岳阳", "唐山", "石家庄", "保定", "邯郸", "包头",
    }

    # 搜寻 5 天游玩环线（4 城 5 晚：周五晚出发 -> D1城1 -> D2城2 -> D3城3 -> D4城4 -> D5早回南京；以及 5 城 6 晚）
    loops_4city = []
    used_first = Counter()

    def dfs(path, target_stops, results):
        if len(results) >= 40:
            return
        cur = path[-1]
        if len(path) == target_stops + 1:
            if "南京" in adj.get(cur, {}):
                results.append(path + ["南京"])
            return
        cands = [c for c in adj.get(cur, {}) if c in famous and c not in path and c != "南京"]
        # 优先不同方向，避免全是同一个第一站
        for c in cands:
            if len(path) == 1 and used_first[c] >= 4:
                continue
            if len(path) == 1:
                used_first[c] += 1
            dfs(path + [c], target_stops, results)

    dfs(["南京"], 4, loops_4city)
    print(f"\n=== 3. 南京出发「全程夕发朝至 · 0住宿」4城5晚环线 (采样找到 {len(loops_4city)} 条) ===")
    shown_sigs = set()
    shown = 0
    for lp in loops_4city:
        sig = (lp[1], lp[2])
        if sig in shown_sigs:
            continue
        shown_sigs.add(sig)
        shown += 1
        legs = []
        for i in range(len(lp) - 1):
            a, b = lp[i], lp[i + 1]
            t = adj[a][b]
            legs.append(f"{a}→{b}({t['train_code']} {t['depart_time']}-{t['arrive_time']})")
        print(f"  路线{shown}: " + " | ".join(legs))
        if shown >= 6:
            break


if __name__ == "__main__":
    main()
