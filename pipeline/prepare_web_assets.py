#!/usr/bin/env python3
"""
准备 C 端 Web MVP 所需的地图资产与票价数据：
1. 下载阿里 DataV 中国标准矢量地图 GeoJSON -> web/assets/china.json
2. 并发拉取全国 34 个省级行政区的下级地市质心坐标 -> data/city_coords.json
3. 并发补齐指定出发城市（默认南京）全部直达城市的真实 12306 硬卧/软卧/动卧/硬座票价
"""

import argparse
import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Dict, Optional, Tuple

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
WEB_ASSETS_DIR = BASE_DIR / "web" / "assets"
WEB_ASSETS_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0.0.0 Safari/537.36"
    ),
    "Referer": "https://kyfw.12306.cn/otn/leftTicket/init",
}

_tl = threading.local()


def get_12306_session() -> requests.Session:
    if not hasattr(_tl, "s"):
        s = requests.Session()
        s.headers.update(HEADERS)
        try:
            s.get("https://kyfw.12306.cn/otn/leftTicket/init", timeout=15)
        except Exception:
            pass
        _tl.s = s
    return _tl.s


def normalize_city_name(name: str) -> str:
    """将 '南京市' / '延边朝鲜族自治州' / '阿勒泰地区' 归一化为与 12306 匹配的简称"""
    if not name:
        return ""
    for suffix in (
        "特别行政区",
        "维吾尔自治区",
        "壮族自治区",
        "回族自治区",
        "自治区",
        "自治州",
        "地区",
        "盟",
        "市",
        "县",
    ):
        if name.endswith(suffix) and len(name) > len(suffix) + 1:
            name = name[: -len(suffix)]
            break
    # 常见自治州民族后缀进一步简称
    for ethnic in (
        "朝鲜族",
        "蒙古族藏族",
        "土家族苗族",
        "苗族侗族",
        "布依族苗族",
        "哈尼族彝族",
        "壮族苗族",
        "傣族景颇族",
        "白族",
        "傣族",
        "彝族",
        "藏族羌族",
        "藏族",
        "回族",
        "蒙古族",
        "哈萨克",
        "柯尔克孜",
        "傈僳族",
    ):
        if name.endswith(ethnic) and len(name) > len(ethnic) + 1:
            name = name[: -len(ethnic)]
    return name


def build_china_map_and_coords():
    print("[1/3] 下载中国标准矢量地图 (Aliyun DataV)...")
    china_url = "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json"
    r = requests.get(china_url, headers={"User-Agent": HEADERS["User-Agent"]}, timeout=20)
    r.raise_for_status()
    china_geo = r.json()
    (WEB_ASSETS_DIR / "china.json").write_text(
        json.dumps(china_geo, ensure_ascii=False), encoding="utf-8"
    )
    print(f"      -> 已保存 web/assets/china.json ({len(china_geo.get('features', []))} 个省级区域)")

    print("[2/3] 并发拉取全国地级市/直辖市经纬度坐标...")
    coords: Dict[str, list] = {}
    prov_adcodes = []

    for feat in china_geo.get("features", []):
        props = feat.get("properties", {})
        name = props.get("name", "")
        adcode = props.get("adcode")
        center = props.get("centroid") or props.get("center")
        if name and center:
            short = normalize_city_name(name)
            coords[short] = [round(center[0], 4), round(center[1], 4)]
            coords[name] = [round(center[0], 4), round(center[1], 4)]
        if adcode and str(adcode) != "100000":
            prov_adcodes.append((adcode, name))

    def _fetch_prov(adcode):
        url = f"https://geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json"
        try:
            resp = requests.get(url, headers={"User-Agent": HEADERS["User-Agent"]}, timeout=15)
            if resp.status_code != 200:
                return []
            feats = resp.json().get("features", [])
            out = []
            for f in feats:
                p = f.get("properties", {})
                nm = p.get("name", "")
                c = p.get("centroid") or p.get("center")
                if nm and c:
                    out.append((nm, [round(c[0], 4), round(c[1], 4)]))
            return out
        except Exception:
            return []

    with ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(_fetch_prov, ad) for ad, _ in prov_adcodes]
        for fut in as_completed(futs):
            for nm, c in fut.result():
                short = normalize_city_name(nm)
                if short not in coords:
                    coords[short] = c
                if nm not in coords:
                    coords[nm] = c

    # 补充常见铁路枢纽/旅游县级市精确经纬度（12306 独立城市名）
    extra_rail_cities = {
        "昆山": [120.9807, 31.3856],
        "义乌": [120.0750, 29.3068],
        "曲阜": [116.9864, 35.5809],
        "泰山": [117.0876, 36.2003],
        "武夷山": [118.0353, 27.7566],
        "井冈山": [114.2895, 26.7481],
        "山海关": [119.7754, 40.0022],
        "北戴河": [119.4845, 39.8351],
        "敦煌": [94.6619, 40.1421],
        "吐鲁番": [89.1898, 42.9513],
        "哈密": [93.5149, 42.8185],
        "格尔木": [94.9033, 36.4024],
        "满洲里": [117.3787, 49.5978],
        "海拉尔": [119.7363, 49.2122],
        "漠河": [122.5362, 52.9720],
        "亚布力": [128.4562, 44.9228],
        "延吉": [129.5089, 42.8913],
        "敦化": [128.2325, 43.3728],
        "大理": [100.2257, 25.5894],
        "丽江": [100.2330, 26.8721],
        "西双版纳": [100.7979, 22.0017],
        "景洪": [100.7979, 22.0017],
        "张家界": [110.4792, 29.1171],
        "凤凰": [109.5989, 27.9482],
        "吉首": [109.6980, 28.2625],
        "怀化": [109.9985, 27.5550],
        "恩施": [109.4869, 30.2831],
        "神农架": [110.6715, 31.7444],
        "武当山": [111.1322, 32.4956],
        "十堰": [110.7879, 32.6475],
        "襄阳": [112.1224, 32.0090],
        "宜昌": [111.2865, 30.6920],
        "九江": [116.0019, 29.7051],
        "景德镇": [117.1784, 29.2687],
        "婺源": [117.8610, 29.2484],
        "黄山": [118.3375, 29.7147],
        "芜湖": [118.4329, 31.3529],
        "马鞍山": [118.5067, 31.6705],
        "徐州": [117.2841, 34.2058],
        "连云港": [119.2216, 34.5967],
        "扬州": [119.4129, 32.3942],
        "镇江": [119.4258, 32.1878],
        "常州": [119.9741, 31.8112],
        "无锡": [120.3119, 31.4912],
        "苏州": [120.5853, 31.2990],
        "嘉兴": [120.7555, 30.7461],
        "绍兴": [120.5803, 30.0298],
        "宁波": [121.5440, 29.8683],
        "温州": [120.6994, 27.9943],
        "厦门": [118.0894, 24.4798],
        "泉州": [118.6757, 24.8741],
        "福州": [119.2965, 26.0745],
        "桂林": [110.2902, 25.2736],
        "柳州": [109.4159, 24.3255],
        "南宁": [108.3665, 22.8170],
        "北海": [109.1199, 21.4813],
        "海口": [110.1983, 20.0440],
        "三亚": [109.5119, 18.2528],
        "湛江": [110.3594, 21.2707],
        "深圳": [114.0579, 22.5431],
        "珠海": [113.5767, 22.2707],
        "东莞": [113.7518, 23.0207],
        "佛山": [113.1214, 23.0215],
        "惠州": [114.4162, 23.1118],
        "汕头": [116.6819, 23.3541],
        "潮州": [116.6226, 23.6569],
        "香港": [114.1694, 22.3193],
        "喀什": [75.9897, 39.4704],
        "阿克苏": [80.2606, 41.1688],
        "库尔勒": [86.1746, 41.7259],
        "伊宁": [81.3241, 43.9169],
        "克拉玛依": [84.8892, 45.5799],
        "拉萨": [91.1172, 29.6469],
        "日喀则": [88.8806, 29.2669],
        "林芝": [94.3615, 29.6491],
        "西宁": [101.7782, 36.6171],
        "兰州": [103.8343, 36.0611],
        "天水": [105.7249, 34.5808],
        "张掖": [100.4498, 38.9259],
        "嘉峪关": [98.2892, 39.7731],
        "酒泉": [98.4944, 39.7325],
        "银川": [106.2309, 38.4872],
        "中卫": [105.1968, 37.5003],
        "包头": [109.8404, 40.6574],
        "鄂尔多斯": [109.7813, 39.6083],
        "赤峰": [118.8869, 42.2578],
        "通辽": [122.2430, 43.6529],
        "齐齐哈尔": [123.9182, 47.3543],
        "牡丹江": [129.6332, 44.5517],
        "佳木斯": [130.3189, 46.7999],
        "大庆": [125.1038, 46.5893],
        "哈尔滨": [126.5349, 45.8038],
        "长春": [125.3235, 43.8171],
        "吉林": [126.5496, 43.8379],
        "大连": [121.6147, 38.9140],
        "丹东": [124.3544, 40.0005],
        "锦州": [121.1270, 41.1068],
        "秦皇岛": [119.6005, 39.9354],
        "唐山": [118.1802, 39.6309],
        "承德": [117.9624, 40.9525],
        "张家口": [114.8875, 40.8244],
        "保定": [115.4646, 38.8740],
        "邯郸": [114.5390, 36.6256],
        "大同": [113.3001, 40.0768],
        "平遥": [112.1755, 37.1892],
        "运城": [111.0070, 35.0264],
        "临汾": [111.5189, 36.0880],
        "洛阳": [112.4540, 34.6197],
        "开封": [114.3076, 34.7973],
        "商丘": [115.6564, 34.4142],
        "南阳": [112.5283, 32.9908],
        "安阳": [114.3928, 36.0976],
        "信阳": [114.0913, 32.1470],
        "青岛": [120.3826, 36.0671],
        "烟台": [121.4479, 37.4638],
        "威海": [122.1204, 37.5131],
        "日照": [119.5269, 35.4164],
        "济宁": [116.5872, 35.4149],
        "临沂": [118.3564, 35.1047],
        "潍坊": [119.1618, 36.7068],
        "淄博": [118.0549, 36.8135],
        "聊城": [115.9854, 36.4567],
        "菏泽": [115.4807, 35.2337],
        "枣庄": [117.3237, 34.8105],
        "宝鸡": [107.2375, 34.3619],
        "延安": [109.4897, 36.5854],
        "汉中": [107.0233, 33.0675],
        "榆林": [109.7345, 38.2853],
        "绵阳": [104.6791, 31.4675],
        "乐山": [103.7656, 29.5521],
        "峨眉": [103.4844, 29.6012],
        "西昌": [102.2641, 27.8944],
        "攀枝花": [101.7186, 26.5823],
        "宜宾": [104.6434, 28.7518],
        "南充": [106.1107, 30.8378],
        "达州": [107.4680, 31.2096],
        "广元": [105.8434, 32.4354],
        "遵义": [106.9274, 27.7257],
        "安顺": [105.9476, 26.2531],
        "凯里": [107.9813, 26.5669],
        "六盘水": [104.8304, 26.5927],
        "曲靖": [103.7962, 25.4900],
        "玉溪": [102.5465, 24.3518],
        "保山": [99.1618, 25.1120],
        "昭通": [103.7175, 27.3383],
        "衡阳": [112.5720, 26.8938],
        "株洲": [113.1338, 27.8274],
        "岳阳": [113.1289, 29.3571],
        "常德": [111.6985, 29.0316],
        "郴州": [113.0147, 25.7705],
        "永州": [111.6134, 26.4203],
        "韶关": [113.5975, 24.8104],
        "赣州": [114.9336, 25.8319],
        "吉安": [114.9929, 27.1138],
        "上饶": [117.9434, 28.4549],
        "鹰潭": [117.0692, 28.2602],
        "萍乡": [113.8543, 27.6229],
        "宜春": [114.4168, 27.8156],
        "抚州": [116.3583, 27.9492],
        "阜阳": [115.8142, 32.8897],
        "蚌埠": [117.3897, 32.9163],
        "淮南": [116.9999, 32.6255],
        "宿州": [116.9641, 33.6461],
        "亳州": [115.7787, 33.8446],
        "安庆": [117.0635, 30.5429],
        "六安": [116.5197, 31.7337],
        "滁州": [118.3335, 32.2552],
        "宣城": [118.7588, 30.9407],
        "池州": [117.4916, 30.6648],
        "铜陵": [117.8121, 30.9454],
        "金华": [119.6474, 29.0791],
        "衢州": [118.8595, 28.9701],
        "丽水": [119.9228, 28.4676],
        "台州": [121.4208, 28.6564],
        "湖州": [120.0868, 30.8943],
        "盐城": [120.1636, 33.3474],
        "南通": [120.8943, 31.9802],
        "泰州": [119.9231, 32.4558],
        "淮安": [119.0153, 33.6104],
        "宿迁": [118.2755, 33.9632],
    }
    for k, v in extra_rail_cities.items():
        if k not in coords:
            coords[k] = v

    (DATA_DIR / "city_coords.json").write_text(
        json.dumps(coords, ensure_ascii=False), encoding="utf-8"
    )
    print(f"      -> 共生成 {len(coords)} 条城市/地名坐标索引 -> data/city_coords.json")


def parse_price_fen10(val: str) -> Optional[float]:
    if not val or val in ("--", ""):
        return None
    try:
        return round(int(val) / 10.0, 1)
    except ValueError:
        return None


def enrich_city_prices(city_name: str, train_date: str, workers: int = 4):
    city_file = DATA_DIR / "cities" / f"{city_name}.json"
    if not city_file.exists():
        print(f"[ERR] 未找到城市文件: {city_file}")
        return

    payload = json.loads(city_file.read_text(encoding="utf-8"))
    src_code = payload.get("source_telecode")
    dests = payload.get("destinations", [])
    print(f"[3/3] 并发补齐「{city_name}({src_code})」全部 {len(dests)} 个直达城市真实硬卧票价...")

    def _fetch_dst(dst: dict) -> Tuple[str, dict, dict]:
        to_code = dst.get("to_telecode")
        if not to_code:
            return dst["to_city"], {}, {}
        url = (
            "https://kyfw.12306.cn/otn/leftTicketPrice/query"
            f"?leftTicketDTO.train_date={train_date}"
            f"&leftTicketDTO.from_station={src_code}"
            f"&leftTicketDTO.to_station={to_code}"
            "&purpose_codes=ADULT"
        )
        for attempt in range(2):
            try:
                s = get_12306_session()
                r = s.get(url, timeout=15)
                items = r.json().get("data", []) or []
                by_exact, by_tno = {}, {}
                for it in items:
                    dto = it.get("queryLeftNewDTO", {})
                    tno = dto.get("train_no", "")
                    if not tno:
                        continue
                    yw = parse_price_fen10(dto.get("yw_price", ""))
                    rw = parse_price_fen10(dto.get("rw_price", ""))
                    srrb = parse_price_fen10(dto.get("srrb_price", ""))
                    yz = parse_price_fen10(dto.get("yz_price", ""))
                    if any(p is not None for p in (yw, rw, srrb, yz)):
                        rec = {
                            "display_code": dto.get("station_train_code", ""),
                            "yw_price": yw,
                            "rw_price": rw,
                            "srrb_price": srrb,
                            "yz_price": yz,
                        }
                        by_exact[(tno, dto.get("from_station_name", ""), dto.get("to_station_name", ""))] = rec
                        if tno not in by_tno:
                            by_tno[tno] = rec
                time.sleep(0.18)
                return dst["to_city"], by_exact, by_tno
            except Exception:
                time.sleep(0.6 * (attempt + 1))
        return dst["to_city"], {}, {}

    price_results = {}
    done = 0
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(_fetch_dst, d): d["to_city"] for d in dests}
        for fut in as_completed(futs):
            to_city, by_exact, by_tno = fut.result()
            price_results[to_city] = (by_exact, by_tno)
            done += 1
            if done % 30 == 0 or done == len(dests):
                print(f"      ...price progress {done}/{len(dests)}")

    matched_cities = 0
    for dst in dests:
        by_exact, by_tno = price_results.get(dst["to_city"], ({}, {}))
        yw_list = []
        for tr in dst.get("trains", []):
            tno = tr["train_no"]
            p = by_exact.get((tno, tr["from_station"], tr["to_station"])) or by_tno.get(tno, {})
            if p:
                tr["display_code"] = p.get("display_code") or tr["train_code"]
                tr["yw_price"] = p.get("yw_price")
                tr["rw_price"] = p.get("rw_price")
                tr["srrb_price"] = p.get("srrb_price")
                tr["yz_price"] = p.get("yz_price")
                best_sleeper = p.get("yw_price") or p.get("srrb_price") or p.get("rw_price")
                if best_sleeper is not None:
                    yw_list.append(best_sleeper)
        if yw_list:
            dst["min_sleeper_price"] = min(yw_list)
            dst["price_source"] = "12306_real"
            matched_cities += 1

    payload["real_price_coverage"] = f"{matched_cities}/{len(dests)}"
    city_file.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    print(f"      -> 完成！「{city_name}」已补齐 {matched_cities}/{len(dests)} 个城市的真实 12306 卧铺票价")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", default="2026-12-06")
    parser.add_argument("--city", default="南京")
    args = parser.parse_args()

    build_china_map_and_coords()
    enrich_city_prices(args.city, args.date, workers=4)


if __name__ == "__main__":
    main()
