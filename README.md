# 追火车

**全国直达卧铺探索与多日环线规划** —— 面向穷游者、学生与「周末特种兵」的出行工具

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Build](https://img.shields.io/badge/build-none-brightgreen.svg)](#快速开始)
[![Data](https://img.shields.io/badge/12306_data-2026--12--06-blue.svg)](data/)

> **12306** 解决「我知道去哪，帮我买票」；
> **追火车** 解决「我在任意城市，预算有限 / 只有周末或 5 天假，睡一觉能去哪玩、怎么串成闭环」。

[快速开始](#快速开始) · [产品功能](#一产品核心功能说明) · [数据目录](#二数据目录与字段说明) · [数据更新](#三离线数据更新脚本) · [许可证](#四许可证与免责声明)

---

## 快速开始

纯静态站点，无需安装依赖与构建：

```bash
git clone https://github.com/Hatari130/overnight-rail-planner.git
cd overnight-rail-planner

# 任意静态服务器均可，以下以 Python 内置服务为例
python -m http.server 8000
```

浏览器打开 <http://localhost:8000> 即可使用。

> [!NOTE]
> 页面通过 `fetch()` 读取 `data/` 下的 JSON，请务必经 HTTP 服务访问；直接双击 `index.html`（`file://` 协议）会被浏览器拦截。

---

## 一、产品核心功能说明

### 1. 全国出发地与站点聚合

- 支持切换全国任意出发城市（已覆盖 **677 个出发城市**，底层聚合全国 **3,423 个车站**）。
- 同城多站（如南京 / 南京南、天津 / 天津西）自动聚合去重；复车次（如 `Z172/Z173`）按唯一 `train_no` 精确合并。

### 2. 直达探索与场景筛选

**四大核心出行模式**

| 模式 | 匹配规则 | 解决的问题 |
| :--- | :--- | :--- |
| **全部直达** | 从出发地可卧铺直达的全部城市 | 先看「能去哪」 |
| **睡一觉到（夕发朝至）** | 默认 `18:00–23:59` 发车、次日 `05:30–11:30` 到达，历时 `5–16h` | 省一晚酒店 |
| **周末往返** | 自动匹配**双向夕发朝至**城市（周五晚睡过去，周日晚睡回来，周一早到家） | 周末出行的完整闭环 |
| **史诗长线（24h+）** | 单独筛选进藏、进疆、东北等 24 小时以上跨省慢火车风景线 | 长线慢旅 |

**高阶筛选条件**

| 条件 | 说明 |
| :--- | :--- |
| 车种 | `全车种` / `绿皮普速 (Z/N/V)` / `跨夜动卧 (D)` |
| 硬卧预算上限 | 按硬卧价格过滤 |
| 含凌晨深夜车 | 打开后放宽至 `17:00–次日 01:00` 发车（以南京为例：33 城 → 51 城） |
| 过滤 `<5h` 短途 | 隐藏「在车上睡不够」的短途噪音 |

排序方式：**综合推荐** / **硬卧最低价** / **耗时最短**。

### 3. 单程车票详情与 12306 自动查票

展示城市间全部直达车次：车次号、车种、发到时刻、跨天数（`+1天` / `+2天`）、历时、起止站名、硬卧 / 软卧 / 动卧 / 硬座价格。

12306 官方直达查票链接规则（自动预填出发地、目的地与日期并触发查询）：

```text
https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc&fs={出发城市},{出发电报码}&ts={到达城市},{到达电报码}&date={YYYY-MM-DD}&flag=N,N,Y
```

### 4. 多日卧铺环线攻略规划器

**输入条件**

- 出发 / 终点城市
- 游玩天数：`3天·2城` / `5天·4城` / `7天·6城`
- 方向偏好：不限 / 往北 / 往南 / 往西 / 沿海
- 必去城市（可选）
- 体能节奏：`松弛洗漱版`（中途提示休整 1 晚）/ `极限 0 住宿`

**核心算法**

- 基于全国 **6,419 条**夕发朝至有向边（`data/overnight_graph.json`）毫秒级规划闭环路线；
- 常规模式：Beam Search（束搜索）+ 地理夹角防折返 + 热门文旅城市加权 + 多样性去重；
- 填写「必去城市」时自动切换**双向拼接搜索（Meet-in-the-middle）**，将行程拆为「起点 → 必去城」与「必去城 → 起点」两段拼接，只要存在可行闭环即 100% 命中；
- 支持「换一批」（随机微扰动）刷出不同城市组合；
- 环线主查票按钮默认预填并搜索**第 1 程**，每段行程均可独立查票。

---

## 二、数据目录与字段说明

> 数据基准日期：**2026-12-06** 12306 排班（无登录、纯静态 JSON 落盘）。

| 文件 / 目录 | 说明 | 规模 |
| :--- | :--- | :--- |
| `data/stations.json` | 全国车站字典（站名、电报码、拼音、城市码、所属城市） | 3,423 站 |
| `data/cities.json` | 全国城市字典（城市名、主站电报码、下属全部车站列表） | 431 城 |
| `data/city_coords.json` | 全国地级市、直辖市及热门铁路旅游城市经纬度 `[lng, lat]` | 921 条 |
| `data/trains_index_all.json` | 全国在运普速 `Z/N/V`（1,431 趟）+ 动卧候选 `D1–D999` 车次总表 | 1,739 趟 |
| `data/train_stops_cache.json` | 全部 1,739 趟车的完整经停站、到发时刻与跨天数缓存（支持断点续传） | 1,739 趟 |
| `data/nationwide_summary.json` | 全国卧铺直达总览统计与 Top 20 枢纽城市榜单 | 1,584 趟有效车次 / 30,410 条直达边 |
| `data/city_index.json` | 全国 677 个出发城市索引（直达城数、夕发朝至城数、周末往返城数、电报码） | 677 城 |
| `data/cities/{城市名}.json` | **按出发城市切分的静态直达数据**（全量 677 个文件，合计 28.41 MB；其中 `南京.json` 已补齐 149/167 城真实 12306 票价） | 677 个 JSON |
| `data/overnight_graph.json` | 轻量级「全国夕发朝至环线图」，供环线算法直接使用（仅 846 KB） | 304 城 / 6,419 条边 |

### 单城数据结构示例

`data/cities/{城市名}.json`，以南京为例：

```json
{
  "source_city": "南京",
  "source_telecode": "NJH",
  "train_date": "2026-12-06",
  "destination_count": 167,
  "overnight_destination_count": 33,
  "weekend_roundtrip_count": 21,
  "destinations": [
    {
      "to_city": "天津",
      "to_telecode": "TJP",
      "train_count": 2,
      "has_sleeper_znv": true,
      "has_sleeper_d": false,
      "has_overnight_ideal": true,
      "has_weekend_roundtrip": true,
      "min_duration_min": 528,
      "min_sleeper_price": 222.5,
      "price_source": "12306_real",
      "trains": [
        {
          "train_code": "Z173",
          "display_code": "Z172",
          "train_no": "550000Z17203",
          "category": "普速卧铺",
          "from_station": "南京",
          "to_station": "天津西",
          "depart_time": "22:27",
          "arrive_time": "07:15",
          "day_span": 1,
          "duration_min": 528,
          "is_overnight_ideal": true,
          "yw_price": 222.5,
          "rw_price": 348.5,
          "yz_price": 128.5
        }
      ]
    }
  ]
}
```

---

## 三、离线数据更新脚本

当铁路季度调图（1 / 4 / 7 / 10 月）或需要为更多城市补齐真实 12306 硬卧价时，按以下顺序执行（脚本位于 `pipeline/`）：

1. **全量采集全国车次与停靠站，生成 677 城静态 JSON**

   ```bash
   python pipeline/build_nationwide.py --date 2026-12-06 --workers 6
   ```

2. **导出全国夕发朝至环线图（`data/overnight_graph.json`）**

   ```bash
   python pipeline/export_overnight_graph.py
   ```

3. **为指定城市补齐 12306 真实硬卧 / 软卧 / 硬座票价**（示例：北京）

   ```bash
   python pipeline/prepare_web_assets.py --date 2026-12-06 --city 北京
   ```

4. **运行全国规则统计与环线验证**

   ```bash
   python pipeline/analyze_product_rules.py
   ```

---

## 四、许可证与免责声明

- 本项目基于 [MIT License](LICENSE) 开源，Copyright © 2026 Hatari130。
- 数据来源于 12306 公开时刻信息，仅供个人学习与出行参考；车次、票价与余票以 12306 官方实时信息为准，本项目不对其准确性作担保。
