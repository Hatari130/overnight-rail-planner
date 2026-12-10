#!/usr/bin/env python3
"""
全国卧铺直达数据管道（12306 实测版）
功能：
1. 拉取全国车站与所属城市字典（station_name.js）
2. 前缀递归拉取全国在运车次清单（search.12306.cn，防 200 条截断）
3. 拉取车次经停站与到发时刻（queryTrainInfo/query，支持本地缓存与断点续传）
4. 构建「全国任意城市 -> 直达城市」连通图，自动识别夕发朝至
5. 调用票价接口（leftTicketPrice/query）补齐硬卧/软卧/硬座真实票价，输出 C 端静态 JSON
"""

import argparse
import datetime
import json
import os
import time
from collections import defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/javascript, */*; q=0.01",
    "Referer": "https://kyfw.12306.cn/otn/leftTicket/init",
}


def create_session() -> requests.Session:
    session = requests.Session()
    session.headers.update(HEADERS)
    # 访问一次初始化页获取基础 Cookie（无需登录）
    session.get("https://kyfw.12306.cn/otn/leftTicket/init", timeout=15)
    return session


def fetch_stations(session: requests.Session) -> Tuple[Dict[str, dict], Dict[str, dict]]:
    """拉取全国车站与所属城市字典"""
    url = "https://kyfw.12306.cn/otn/resources/js/framework/station_name.js"
    resp = session.get(url, timeout=15)
    resp.raise_for_status()
    raw_items = resp.text.split("@")[1:]

    stations_by_name: Dict[str, dict] = {}
    cities_map: Dict[str, dict] = {}

    for item in raw_items:
        parts = item.split("|")
        if len(parts) < 8:
            continue
        name = parts[1].strip()
        telecode = parts[2].strip()
        pinyin = parts[3].strip()
        city_code = parts[6].strip()
        city_name = parts[7].strip() or name

        station_obj = {
            "name": name,
            "telecode": telecode,
            "pinyin": pinyin,
            "city_code": city_code,
            "city": city_name,
        }
        stations_by_name[name] = station_obj

        if city_name not in cities_map:
            cities_map[city_name] = {
                "city": city_name,
                "city_code": city_code,
                "primary_station": name,
                "primary_telecode": telecode,
                "stations": [],
            }
        cities_map[city_name]["stations"].append({"name": name, "telecode": telecode})
        # 优先把与城市同名的站（如“南京”而非“南京南”）设为主站代表电报码
        if name == city_name:
            cities_map[city_name]["primary_station"] = name
            cities_map[city_name]["primary_telecode"] = telecode

    (DATA_DIR / "stations.json").write_text(
        json.dumps(stations_by_name, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (DATA_DIR / "cities.json").write_text(
        json.dumps(cities_map, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return stations_by_name, cities_map


def fetch_trains_by_prefixes(
    session: requests.Session,
    date_compact: str,
    prefixes: List[str],
    delay: float = 0.08,
) -> Tuple[List[dict], dict]:
    """通过前缀递归拉取全国在运车次清单，自动规避单次 200 条上限"""
    seen: Dict[str, dict] = {}
    stats = {"requests": 0, "by_prefix": {}}

    def _recurse(prefix: str):
        url = f"https://search.12306.cn/search/v1/train/search?keyword={prefix}&date={date_compact}"
        stats["requests"] += 1
        try:
            r = session.get(url, timeout=15)
            data = r.json().get("data", []) or []
        except Exception as e:
            print(f"  [WARN] prefix={prefix} failed: {e}")
            return

        for item in data:
            code = item.get("station_train_code", "")
            train_no = item.get("train_no", "")
            if train_no and code.startswith(prefix):
                seen[train_no] = {
                    "train_no": train_no,
                    "train_code": code,
                    "train_type": code[0] if code and code[0].isalpha() else "P",
                    "from_station": item.get("from_station", ""),
                    "to_station": item.get("to_station", ""),
                    "total_stops": int(item.get("total_num", 0) or 0),
                    "date": item.get("date", date_compact),
                }

        # 如果返回达到 200 条上限，向下递归一位数字（防截断）
        if len(data) >= 200 and len(prefix) < 4:
            for digit in "0123456789":
                time.sleep(delay)
                _recurse(prefix + digit)

    for p in prefixes:
        before = len(seen)
        _recurse(p)
        stats["by_prefix"][p] = len(seen) - before
        time.sleep(delay)

    trains = sorted(seen.values(), key=lambda x: x["train_code"])
    (DATA_DIR / "trains_index.json").write_text(
        json.dumps(
            {"date": date_compact, "stats": stats, "count": len(trains), "trains": trains},
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return trains, stats


def parse_hhmm_to_minutes(hhmm: str) -> Optional[int]:
    if not hhmm or ":" not in hhmm:
        return None
    try:
        h, m = hhmm.split(":")
        return int(h) * 60 + int(m)
    except ValueError:
        return None


def fetch_train_stops(
    session: requests.Session,
    trains: List[dict],
    train_date: str,
    limit: Optional[int] = None,
    delay: float = 0.2,
) -> Dict[str, List[dict]]:
    """拉取车次完整停靠站与时刻（支持断点续传缓存）"""
    cache_path = DATA_DIR / "train_stops_cache.json"
    if cache_path.exists():
        stops_cache: Dict[str, List[dict]] = json.loads(cache_path.read_text(encoding="utf-8"))
    else:
        stops_cache = {}

    target_trains = trains[:limit] if limit else trains
    fetched_new = 0
    failed = 0

    for idx, tr in enumerate(target_trains, 1):
        tno = tr["train_no"]
        if tno in stops_cache:
            continue

        url = (
            "https://kyfw.12306.cn/otn/queryTrainInfo/query"
            f"?leftTicketDTO.train_no={tno}&leftTicketDTO.train_date={train_date}&rand_code="
        )
        try:
            r = session.get(url, timeout=15)
            raw_stops = r.json().get("data", {}).get("data", []) or []
            cleaned = []
            for st in raw_stops:
                cleaned.append(
                    {
                        "station_no": st.get("station_no", ""),
                        "station_name": st.get("station_name", ""),
                        "arrive_time": st.get("arrive_time", ""),
                        "start_time": st.get("start_time", ""),
                        "arrive_day_diff": int(st.get("arrive_day_diff", 0) or 0),
                        "running_time": st.get("running_time", ""),
                        "train_class_name": st.get("train_class_name", ""),
                    }
                )
            if cleaned:
                stops_cache[tno] = cleaned
                fetched_new += 1
            else:
                failed += 1
        except Exception as e:
            failed += 1
            print(f"  [WARN] train {tr['train_code']} ({tno}) failed: {e}")

        if fetched_new > 0 and fetched_new % 25 == 0:
            cache_path.write_text(
                json.dumps(stops_cache, ensure_ascii=False), encoding="utf-8"
            )
            print(f"  ...progress {idx}/{len(target_trains)} (new={fetched_new}, failed={failed})")
        time.sleep(delay)

    cache_path.write_text(json.dumps(stops_cache, ensure_ascii=False), encoding="utf-8")
    print(f"Stops fetch done: total_cached={len(stops_cache)}, fetched_new={fetched_new}, failed={failed}")
    return stops_cache


def build_city_graph(
    trains: List[dict],
    stops_cache: Dict[str, List[dict]],
    stations_by_name: Dict[str, dict],
) -> Dict[str, Dict[str, List[dict]]]:
    """
    从「车次 -> 停靠站」展开为「出发城市 -> 到达城市 -> 车次列表」的全国直达图
    """
    train_meta = {t["train_no"]: t for t in trains}
    graph: Dict[str, Dict[str, List[dict]]] = defaultdict(lambda: defaultdict(list))

    for tno, stops in stops_cache.items():
        if len(stops) < 2:
            continue
        meta = train_meta.get(tno, {})
        train_code = meta.get("train_code", tno)
        train_type = meta.get("train_type", "")

        # 计算每站相对始发的累计分钟数
        enriched = []
        for s in stops:
            st_info = stations_by_name.get(s["station_name"])
            city = st_info["city"] if st_info else s["station_name"]
            arr_min = parse_hhmm_to_minutes(s["arrive_time"])
            dep_min = parse_hhmm_to_minutes(s["start_time"])
            day_diff = s["arrive_day_diff"]
            run_min = parse_hhmm_to_minutes(s["running_time"])
            enriched.append(
                {
                    **s,
                    "city": city,
                    "arr_min": arr_min,
                    "dep_min": dep_min,
                    "day_diff": day_diff,
                    "run_min": run_min,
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

                # 计算区间历时（分钟）
                if src["run_min"] is not None and dst["run_min"] is not None:
                    # 发车时的累计时间 = 到达累计时间 + 停站时间
                    stopover = 0
                    if src["arr_min"] is not None:
                        diff = src["dep_min"] - src["arr_min"]
                        stopover = diff if diff >= 0 else diff + 1440
                    duration_min = dst["run_min"] - (src["run_min"] + stopover)
                else:
                    duration_min = (dst["day_diff"] - src["day_diff"]) * 1440 + (
                        dst["arr_min"] - src["dep_min"]
                    )
                if duration_min <= 0:
                    continue

                # 夕发朝至判定：18:00-23:59 出发，次日 05:30-11:30 到达，且历时 5~16 小时
                day_span = dst["day_diff"] - src["day_diff"]
                # 如果出发时间在 00:00 之前且跨天
                is_overnight_ideal = (
                    (18 * 60 <= src["dep_min"] <= 23 * 60 + 59)
                    and (5 * 60 + 30 <= dst["arr_min"] <= 11 * 60 + 30)
                    and (day_span == 1)
                    and (300 <= duration_min <= 960)
                )

                graph[src["city"]][dst["city"]].append(
                    {
                        "train_code": train_code,
                        "train_no": tno,
                        "train_type": train_type,
                        "from_station": src["station_name"],
                        "to_station": dst["station_name"],
                        "depart_time": src["start_time"],
                        "arrive_time": dst["arrive_time"],
                        "day_span": day_span,
                        "duration_min": duration_min,
                        "is_overnight_ideal": is_overnight_ideal,
                    }
                )

    return graph


def parse_price_fen10(val: str) -> Optional[float]:
    """12306 票价字符串（单位：角，如 '02275'）转元（227.5）"""
    if not val or val in ("--", ""):
        return None
    try:
        return round(int(val) / 10.0, 1)
    except ValueError:
        return None


def fetch_pair_prices(
    session: requests.Session,
    from_telecode: str,
    to_telecode: str,
    train_date: str,
) -> Tuple[Dict[Tuple[str, str, str], dict], Dict[str, dict]]:
    """
    调用 leftTicketPrice/query 获取两个城市间所有卧铺车次的硬卧/软卧/硬座/动卧票价。
    同时建立 (train_no, from_station, to_station) 精确索引 与 train_no 兜底索引，
    解决复车次（如 Z172/Z173 共享同一 train_no）无法按车次号匹配的问题。
    """
    url = (
        "https://kyfw.12306.cn/otn/leftTicketPrice/query"
        f"?leftTicketDTO.train_date={train_date}"
        f"&leftTicketDTO.from_station={from_telecode}"
        f"&leftTicketDTO.to_station={to_telecode}"
        "&purpose_codes=ADULT"
    )
    r = session.get(url, timeout=15)
    items = r.json().get("data", []) or []
    by_exact: Dict[Tuple[str, str, str], dict] = {}
    by_train_no: Dict[str, dict] = {}

    for it in items:
        dto = it.get("queryLeftNewDTO", {})
        tno = dto.get("train_no", "")
        if not tno:
            continue
        yw = parse_price_fen10(dto.get("yw_price", ""))
        rw = parse_price_fen10(dto.get("rw_price", ""))
        yz = parse_price_fen10(dto.get("yz_price", ""))
        srrb = parse_price_fen10(dto.get("srrb_price", ""))  # 动卧
        if any(p is not None for p in (yw, rw, srrb)):
            rec = {
                "train_no": tno,
                "display_code": dto.get("station_train_code", ""),
                "yw_price": yw,
                "rw_price": rw,
                "srrb_price": srrb,
                "yz_price": yz,
                "from_station": dto.get("from_station_name", ""),
                "to_station": dto.get("to_station_name", ""),
                "depart_time": dto.get("start_time", ""),
                "arrive_time": dto.get("arrive_time", ""),
                "lishi": dto.get("lishi", ""),
            }
            by_exact[(tno, rec["from_station"], rec["to_station"])] = rec
            if tno not in by_train_no:
                by_train_no[tno] = rec
    return by_exact, by_train_no


def main():
    parser = argparse.ArgumentParser(description="全国卧铺直达 12306 数据管道")
    parser.add_argument("--date", default="2026-12-06", help="查询日期 YYYY-MM-DD")
    parser.add_argument(
        "--prefixes",
        default="Z,N,V",
        help="要拉取的车次前缀，逗号分隔（2026 实测普速卧铺字头为 Z,N,V，另可选 Y,D）",
    )
    parser.add_argument(
        "--stops-limit",
        type=int,
        default=100,
        help="本次实测最多拉取多少趟车的停靠站（0 表示全量）",
    )
    parser.add_argument(
        "--sample-city",
        default="南京",
        help="用于生成 C 端数据结构样例并实测票价的出发城市",
    )
    parser.add_argument(
        "--price-limit",
        type=int,
        default=8,
        help="样例城市最多实测拉取多少个目标城市的真实票价",
    )
    args = parser.parse_args()

    train_date = args.date
    date_compact = train_date.replace("-", "")
    prefixes = [p.strip() for p in args.prefixes.split(",") if p.strip()]

    print(f"[1/5] 初始化 12306 会话 (date={train_date})...")
    session = create_session()

    print("[2/5] 拉取全国车站与所属城市字典...")
    stations_by_name, cities_map = fetch_stations(session)
    print(f"      -> 车站总数: {len(stations_by_name)}, 城市总数: {len(cities_map)}")

    print(f"[3/5] 前缀递归拉取全国车次清单 (prefixes={prefixes})...")
    trains, train_stats = fetch_trains_by_prefixes(session, date_compact, prefixes)
    print(f"      -> 共发现 {len(trains)} 趟在运车次，请求次数: {train_stats['requests']}，分类统计: {train_stats['by_prefix']}")

    limit = args.stops_limit if args.stops_limit > 0 else None
    print(f"[4/5] 拉取车次经停站与时刻 (limit={limit or 'ALL'})...")
    stops_cache = fetch_train_stops(session, trains, train_date, limit=limit)

    print("[5/5] 构建全国城市直达图并生成 C 端数据结构样例...")
    graph = build_city_graph(trains, stops_cache, stations_by_name)
    total_edges = sum(len(dsts) for dsts in graph.values())
    print(f"      -> 基于当前 {len(stops_cache)} 趟车已构建: 覆盖出发城市 {len(graph)} 个, 城市直达边 {total_edges} 条")

    # 生成样例出发城市的 C 端静态 JSON（含实测硬卧票价 + 同城同车次去重）
    sample_city = args.sample_city
    src_city_info = cities_map.get(sample_city)
    sample_output = {
        "meta": {
            "generated_at": datetime.datetime.now().isoformat(timespec="seconds"),
            "train_date": train_date,
            "source_city": sample_city,
            "source_telecode": src_city_info["primary_telecode"] if src_city_info else "",
            "stops_crawled_trains": len(stops_cache),
            "total_nationwide_sleeper_candidates": len(trains),
            "by_prefix": train_stats["by_prefix"],
        },
        "destinations": [],
    }

    if src_city_info and sample_city in graph:
        dst_items = sorted(
            graph[sample_city].items(),
            key=lambda kv: (-sum(1 for t in kv[1] if t["is_overnight_ideal"]), -len(kv[1])),
        )
        for dst_city, train_list in dst_items[: args.price_limit]:
            dst_info = cities_map.get(dst_city)
            by_exact, by_train_no = {}, {}
            if dst_info:
                try:
                    by_exact, by_train_no = fetch_pair_prices(
                        session,
                        src_city_info["primary_telecode"],
                        dst_info["primary_telecode"],
                        train_date,
                    )
                    time.sleep(0.35)
                except Exception as e:
                    print(f"  [WARN] price {sample_city}->{dst_city} failed: {e}")

            # 同一趟车在目标城市停靠多站（如 天津西+天津）时去重，保留耗时最短的站点
            dedup_by_tno: Dict[str, dict] = {}
            for t in sorted(train_list, key=lambda x: x["duration_min"]):
                tno = t["train_no"]
                if tno in dedup_by_tno:
                    continue
                p = by_exact.get((tno, t["from_station"], t["to_station"])) or by_train_no.get(tno, {})
                dedup_by_tno[tno] = {
                    **t,
                    "display_code": p.get("display_code") or t["train_code"],
                    "yw_price": p.get("yw_price"),
                    "rw_price": p.get("rw_price"),
                    "yz_price": p.get("yz_price"),
                }

            enriched_trains = list(dedup_by_tno.values())
            yw_prices = [t["yw_price"] for t in enriched_trains if t["yw_price"] is not None]
            min_yw = min(yw_prices) if yw_prices else None

            sample_output["destinations"].append(
                {
                    "to_city": dst_city,
                    "to_telecode": dst_info["primary_telecode"] if dst_info else "",
                    "train_count": len(enriched_trains),
                    "has_overnight_ideal": any(t["is_overnight_ideal"] for t in enriched_trains),
                    "min_yw_price": min_yw,
                    "trains": enriched_trains,
                }
            )

    out_file = DATA_DIR / f"c_end_sample_{sample_city}.json"
    out_file.write_text(json.dumps(sample_output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"      -> 已输出 C 端样例数据结构: {out_file}")


if __name__ == "__main__":
    main()
