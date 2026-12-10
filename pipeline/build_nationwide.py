#!/usr/bin/env python3
"""
全国卧铺直达全量数据构建管道（Z/N/V 普速 + 跨夜 D 动卧）
- 并发安全采集全部停靠站（支持断点续传与失败重试）
- 自动过滤日间动车，仅保留跨夜 D 字头动卧/动集
- 构建全国任意城市 -> 直达城市连通图，计算「夕发朝至」与「周末往返可行」标记
- 输出面向 C 端静态分发的按城切分 JSON + 全国索引
"""

import argparse
import datetime
import json
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
CITIES_OUT_DIR = DATA_DIR / "cities"
DATA_DIR.mkdir(parents=True, exist_ok=True)
CITIES_OUT_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Referer": "https://kyfw.12306.cn/otn/leftTicket/init",
}

_thread_local = threading.local()


def get_thread_session() -> requests.Session:
    if not hasattr(_thread_local, "session"):
        s = requests.Session()
        s.headers.update(HEADERS)
        try:
            s.get("https://kyfw.12306.cn/otn/leftTicket/init", timeout=15)
        except Exception:
            pass
        _thread_local.session = s
    return _thread_local.session


def fetch_stations(session: requests.Session) -> Tuple[Dict[str, dict], Dict[str, dict]]:
    st_path = DATA_DIR / "stations.json"
    ct_path = DATA_DIR / "cities.json"
    if st_path.exists() and ct_path.exists():
        return (
            json.loads(st_path.read_text(encoding="utf-8")),
            json.loads(ct_path.read_text(encoding="utf-8")),
        )
    url = "https://kyfw.12306.cn/otn/resources/js/framework/station_name.js"
    resp = session.get(url, timeout=15)
    resp.raise_for_status()
    stations_by_name, cities_map = {}, {}
    for item in resp.text.split("@")[1:]:
        parts = item.split("|")
        if len(parts) < 8:
            continue
        name, telecode, pinyin, city_code = (
            parts[1].strip(),
            parts[2].strip(),
            parts[3].strip(),
            parts[6].strip(),
        )
        city_name = parts[7].strip() or name
        stations_by_name[name] = {
            "name": name,
            "telecode": telecode,
            "pinyin": pinyin,
            "city_code": city_code,
            "city": city_name,
        }
        if city_name not in cities_map:
            cities_map[city_name] = {
                "city": city_name,
                "city_code": city_code,
                "primary_station": name,
                "primary_telecode": telecode,
                "stations": [],
            }
        cities_map[city_name]["stations"].append({"name": name, "telecode": telecode})
        if name == city_name:
            cities_map[city_name]["primary_station"] = name
            cities_map[city_name]["primary_telecode"] = telecode

    st_path.write_text(json.dumps(stations_by_name, ensure_ascii=False, indent=2), encoding="utf-8")
    ct_path.write_text(json.dumps(cities_map, ensure_ascii=False, indent=2), encoding="utf-8")
    return stations_by_name, cities_map


def search_prefix_recursive(
    session: requests.Session,
    prefix: str,
    date_compact: str,
    seen: Dict[str, dict],
    max_code_len: Optional[int] = None,
    delay: float = 0.06,
):
    url = f"https://search.12306.cn/search/v1/train/search?keyword={prefix}&date={date_compact}"
    try:
        r = session.get(url, timeout=15)
        data = r.json().get("data", []) or []
    except Exception as e:
        print(f"  [WARN] prefix={prefix} failed: {e}")
        return

    for item in data:
        code = item.get("station_train_code", "")
        tno = item.get("train_no", "")
        if not tno or not code.startswith(prefix):
            continue
        if max_code_len is not None and len(code) > max_code_len:
            continue
        seen[tno] = {
            "train_no": tno,
            "train_code": code,
            "train_type": code[0] if code and code[0].isalpha() else "P",
            "from_station": item.get("from_station", ""),
            "to_station": item.get("to_station", ""),
            "total_stops": int(item.get("total_num", 0) or 0),
            "date": item.get("date", date_compact),
        }

    # 若触发 200 条上限且未超长度上限，则递归向下细分
    max_depth = max_code_len if max_code_len is not None else 4
    if len(data) >= 200 and len(prefix) < max_depth:
        for d in "0123456789":
            time.sleep(delay)
            search_prefix_recursive(session, prefix + d, date_compact, seen, max_code_len, delay)


def discover_all_candidate_trains(session: requests.Session, date_compact: str) -> List[dict]:
    """发现全国所有 Z/N/V 普速车次 + D1~D999 动卧候选车次"""
    seen: Dict[str, dict] = {}
    # 1. 优先复用已有 Z/N/V 索引（同日期）
    idx_path = DATA_DIR / "trains_index.json"
    if idx_path.exists():
        old = json.loads(idx_path.read_text(encoding="utf-8"))
        if old.get("date") == date_compact:
            for t in old.get("trains", []):
                if t.get("train_type") in ("Z", "N", "V"):
                    seen[t["train_no"]] = t

    if not seen:
        for p in ("Z", "N", "V"):
            search_prefix_recursive(session, p, date_compact, seen, max_code_len=None)

    znv_count = len(seen)
    # 2. 补充 D1~D999（1~3 位数字动车，覆盖全部动卧 D9xx、绿巨人动卧 D7xx、跨局夕发朝至动集 D1~D99）
    d_seen: Dict[str, dict] = {}
    for digit in "123456789":
        search_prefix_recursive(session, f"D{digit}", date_compact, d_seen, max_code_len=4)
    seen.update(d_seen)

    trains = sorted(seen.values(), key=lambda x: x["train_code"])
    by_type = defaultdict(int)
    for t in trains:
        by_type[t["train_type"]] += 1

    (DATA_DIR / "trains_index_all.json").write_text(
        json.dumps(
            {
                "date": date_compact,
                "count": len(trains),
                "znv_count": znv_count,
                "d_candidate_count": len(d_seen),
                "by_type": dict(by_type),
                "trains": trains,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"      -> 普速 Z/N/V: {znv_count} 趟, 动卧候选 D1-D999: {len(d_seen)} 趟, 合计: {len(trains)} 趟")
    return trains


def fetch_one_train_stops(tno: str, train_date: str, delay: float = 0.12) -> Tuple[str, Optional[List[dict]]]:
    url = (
        "https://kyfw.12306.cn/otn/queryTrainInfo/query"
        f"?leftTicketDTO.train_no={tno}&leftTicketDTO.train_date={train_date}&rand_code="
    )
    for attempt in range(3):
        try:
            s = get_thread_session()
            r = s.get(url, timeout=15)
            raw_stops = r.json().get("data", {}).get("data", []) or []
            cleaned = [
                {
                    "station_no": st.get("station_no", ""),
                    "station_name": st.get("station_name", ""),
                    "arrive_time": st.get("arrive_time", ""),
                    "start_time": st.get("start_time", ""),
                    "arrive_day_diff": int(st.get("arrive_day_diff", 0) or 0),
                    "running_time": st.get("running_time", ""),
                    "train_class_name": st.get("train_class_name", ""),
                }
                for st in raw_stops
            ]
            time.sleep(delay)
            return tno, cleaned if cleaned else None
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return tno, None


def fetch_all_stops_concurrent(
    trains: List[dict], train_date: str, workers: int = 6
) -> Dict[str, List[dict]]:
    cache_path = DATA_DIR / "train_stops_cache.json"
    if cache_path.exists():
        stops_cache: Dict[str, List[dict]] = json.loads(cache_path.read_text(encoding="utf-8"))
    else:
        stops_cache = {}

    todo = [t["train_no"] for t in trains if t["train_no"] not in stops_cache]
    print(f"      -> 已缓存: {len(stops_cache)}, 待抓取: {len(todo)} (workers={workers})")

    if not todo:
        return stops_cache

    t0 = time.time()
    done_cnt = 0
    failed_cnt = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futures = {ex.submit(fetch_one_train_stops, tno, train_date): tno for tno in todo}
        for fut in as_completed(futures):
            tno, stops = fut.result()
            done_cnt += 1
            if stops:
                stops_cache[tno] = stops
            else:
                failed_cnt += 1

            if done_cnt % 150 == 0 or done_cnt == len(todo):
                cache_path.write_text(json.dumps(stops_cache, ensure_ascii=False), encoding="utf-8")
                elapsed = time.time() - t0
                rate = done_cnt / max(elapsed, 0.1)
                print(
                    f"      ...progress {done_cnt}/{len(todo)} "
                    f"(cached={len(stops_cache)}, failed={failed_cnt}, {rate:.1f} req/s)"
                )

    return stops_cache


def parse_hhmm(hhmm: str) -> Optional[int]:
    if not hhmm or ":" not in hhmm:
        return None
    try:
        h, m = hhmm.split(":")
        return int(h) * 60 + int(m)
    except ValueError:
        return None


def build_and_export_nationwide(
    trains: List[dict],
    stops_cache: Dict[str, List[dict]],
    stations_by_name: Dict[str, dict],
    cities_map: Dict[str, dict],
    train_date: str,
):
    train_meta = {t["train_no"]: t for t in trains}
    # 过滤车次：Z/N/V 全部保留；D 字头仅保留「跨夜动卧/夜间动集」（最大 arrive_day_diff >= 1）
    kept_trains = {}
    kept_by_type = defaultdict(int)
    skipped_daytime_d = 0

    for t in trains:
        tno = t["train_no"]
        stops = stops_cache.get(tno)
        if not stops or len(stops) < 2:
            continue
        max_day = max(s["arrive_day_diff"] for s in stops)
        if t["train_type"] == "D":
            if max_day < 1:
                skipped_daytime_d += 1
                continue
        kept_trains[tno] = t
        kept_by_type[t["train_type"]] += 1

    print(
        f"      -> 有效卧铺/跨夜车次: {len(kept_trains)} 趟 "
        f"(分类: {dict(kept_by_type)}, 已自动剔除日间 D 车: {skipped_daytime_d} 趟)"
    )

    # 构建 (from_city -> to_city -> train_no -> best_segment)
    graph: Dict[str, Dict[str, Dict[str, dict]]] = defaultdict(lambda: defaultdict(dict))

    for tno, meta in kept_trains.items():
        stops = stops_cache[tno]
        train_code = meta["train_code"]
        train_type = meta["train_type"]
        category = "动卧" if train_type == "D" else "普速卧铺"

        enriched = []
        for s in stops:
            st_info = stations_by_name.get(s["station_name"])
            city = st_info["city"] if st_info else s["station_name"]
            enriched.append(
                {
                    **s,
                    "city": city,
                    "arr_min": parse_hhmm(s["arrive_time"]),
                    "dep_min": parse_hhmm(s["start_time"]),
                    "run_min": parse_hhmm(s["running_time"]),
                }
            )

        n = len(enriched)
        for i in range(n - 1):
            src = enriched[i]
            if src["dep_min"] is None:
                continue
            for j in range(i + 1, n):
                dst = enriched[j]
                if dst["city"] == src["city"] or dst["arr_min"] is None:
                    continue

                if src["run_min"] is not None and dst["run_min"] is not None:
                    stopover = 0
                    if src["arr_min"] is not None:
                        diff = src["dep_min"] - src["arr_min"]
                        stopover = diff if diff >= 0 else diff + 1440
                    duration_min = dst["run_min"] - (src["run_min"] + stopover)
                else:
                    duration_min = (dst["arrive_day_diff"] - src["arrive_day_diff"]) * 1440 + (
                        dst["arr_min"] - src["dep_min"]
                    )
                if duration_min <= 0:
                    continue

                day_span = dst["arrive_day_diff"] - src["arrive_day_diff"]
                is_overnight_ideal = (
                    (18 * 60 <= src["dep_min"] <= 23 * 60 + 59)
                    and (5 * 60 + 30 <= dst["arr_min"] <= 11 * 60 + 30)
                    and (day_span == 1)
                    and (300 <= duration_min <= 960)
                )

                seg = {
                    "train_code": train_code,
                    "train_no": tno,
                    "train_type": train_type,
                    "category": category,
                    "from_station": src["station_name"],
                    "to_station": dst["station_name"],
                    "depart_time": src["start_time"],
                    "arrive_time": dst["arrive_time"],
                    "day_span": day_span,
                    "duration_min": duration_min,
                    "is_overnight_ideal": is_overnight_ideal,
                }

                # 同城多站去重：保留历时更短的站点组合
                existing = graph[src["city"]][dst["city"]].get(tno)
                if existing is None or seg["duration_min"] < existing["duration_min"]:
                    graph[src["city"]][dst["city"]][tno] = seg

    # 预先计算每条有向边是否有「夕发朝至」，用于快速判断「周末往返可行」
    overnight_pairs = set()
    for src_city, dsts in graph.items():
        for dst_city, tmap in dsts.items():
            if any(seg["is_overnight_ideal"] for seg in tmap.values()):
                overnight_pairs.add((src_city, dst_city))

    # 导出每个出发城市的静态 JSON + 全国城市索引
    city_index = []
    total_edges = 0

    for src_city, dsts in sorted(graph.items()):
        src_info = cities_map.get(src_city, {})
        destinations = []
        overnight_dst_cnt = 0
        weekend_dst_cnt = 0

        for dst_city, tmap in dsts.items():
            total_edges += 1
            dst_info = cities_map.get(dst_city, {})
            tlist = sorted(
                tmap.values(),
                key=lambda x: (not x["is_overnight_ideal"], x["duration_min"], x["depart_time"]),
            )
            has_overnight = (src_city, dst_city) in overnight_pairs
            has_weekend_rt = has_overnight and ((dst_city, src_city) in overnight_pairs)
            if has_overnight:
                overnight_dst_cnt += 1
            if has_weekend_rt:
                weekend_dst_cnt += 1

            destinations.append(
                {
                    "to_city": dst_city,
                    "to_telecode": dst_info.get("primary_telecode", ""),
                    "train_count": len(tlist),
                    "has_sleeper_znv": any(x["category"] == "普速卧铺" for x in tlist),
                    "has_sleeper_d": any(x["category"] == "动卧" for x in tlist),
                    "has_overnight_ideal": has_overnight,
                    "has_weekend_roundtrip": has_weekend_rt,
                    "min_duration_min": min(x["duration_min"] for x in tlist),
                    "trains": tlist,
                }
            )

        destinations.sort(
            key=lambda x: (
                not x["has_weekend_roundtrip"],
                not x["has_overnight_ideal"],
                -x["train_count"],
                x["min_duration_min"],
            )
        )

        city_payload = {
            "source_city": src_city,
            "source_telecode": src_info.get("primary_telecode", ""),
            "train_date": train_date,
            "destination_count": len(destinations),
            "overnight_destination_count": overnight_dst_cnt,
            "weekend_roundtrip_count": weekend_dst_cnt,
            "destinations": destinations,
        }
        (CITIES_OUT_DIR / f"{src_city}.json").write_text(
            json.dumps(city_payload, ensure_ascii=False), encoding="utf-8"
        )

        city_index.append(
            {
                "city": src_city,
                "telecode": src_info.get("primary_telecode", ""),
                "city_code": src_info.get("city_code", ""),
                "destination_count": len(destinations),
                "overnight_destination_count": overnight_dst_cnt,
                "weekend_roundtrip_count": weekend_dst_cnt,
            }
        )

    city_index.sort(key=lambda x: (-x["destination_count"], -x["weekend_roundtrip_count"]))

    (DATA_DIR / "city_index.json").write_text(
        json.dumps(city_index, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    summary = {
        "generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
        "train_date": train_date,
        "effective_sleeper_trains": len(kept_trains),
        "by_type": dict(kept_by_type),
        "skipped_daytime_d_trains": skipped_daytime_d,
        "covered_departure_cities": len(city_index),
        "total_directed_city_pairs": total_edges,
        "total_overnight_directed_pairs": len(overnight_pairs),
        "top_20_hub_cities": city_index[:20],
        "nanjing_stats": next((c for c in city_index if c["city"] == "南京"), None),
    }
    (DATA_DIR / "nationwide_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(
        f"      -> 全国落盘完成！覆盖出发城市: {len(city_index)} 个, "
        f"全国直达城市对: {total_edges} 条, 夕发朝至城市对: {len(overnight_pairs)} 条"
    )
    nj = summary["nanjing_stats"]
    if nj:
        print(
            f"      -> 南京数据速览: 直达 {nj['destination_count']} 城 | "
            f"夕发朝至 {nj['overnight_destination_count']} 城 | "
            f"周末往返可行 {nj['weekend_roundtrip_count']} 城"
        )


def main():
    parser = argparse.ArgumentParser(description="全国卧铺直达全量数据构建")
    parser.add_argument("--date", default="2026-12-06", help="查询日期 YYYY-MM-DD")
    parser.add_argument("--workers", type=int, default=6, help="并发线程数")
    args = parser.parse_args()

    train_date = args.date
    date_compact = train_date.replace("-", "")

    print(f"[1/4] 加载全国车站与城市字典 (date={train_date})...")
    session = get_thread_session()
    stations_by_name, cities_map = fetch_stations(session)

    print("[2/4] 发现全国 Z/N/V 普速车次 + D1-D999 动卧候选车次...")
    trains = discover_all_candidate_trains(session, date_compact)

    print("[3/4] 并发全量采集停靠站与时刻（自动复用缓存）...")
    stops_cache = fetch_all_stops_concurrent(trains, train_date, workers=args.workers)

    print("[4/4] 过滤跨夜动卧、构建全国直达图与周末往返数据、按城切分落盘...")
    build_and_export_nationwide(trains, stops_cache, stations_by_name, cities_map, train_date)


if __name__ == "__main__":
    main()
