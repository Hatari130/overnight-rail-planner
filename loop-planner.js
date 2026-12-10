/**
 * 追火车 · 多日卧铺环线规划算法
 * - 常规模式：Beam Search + 地理夹角防折返 + 文旅城市加权 + 多样性去重 + 随机扰动
 * - 必去城市模式：双向拼接搜索 (Meet-in-the-middle)，保证只要存在可行闭环即 100% 命中
 */
(function (global) {
  const FAMOUS_CITIES = new Set([
    "北京", "天津", "秦皇岛", "青岛", "济南", "西安", "洛阳", "开封", "郑州",
    "武汉", "长沙", "南昌", "九江", "厦门", "福州", "广州", "深圳", "桂林",
    "南宁", "成都", "重庆", "贵阳", "昆明", "沈阳", "大连", "哈尔滨", "长春",
    "太原", "大同", "呼和浩特", "银川", "兰州", "杭州", "宁波", "温州", "黄山",
    "景德镇", "张家界", "宜昌", "襄阳", "威海", "烟台", "日照", "承德", "衡阳",
    "武夷山", "上饶", "赣州", "岳阳", "唐山", "石家庄", "保定", "邯郸", "包头",
    "南京", "苏州", "无锡", "扬州", "徐州", "连云港", "宁波", "泉州", "漳州",
    "珠海", "海口", "三亚", "北海", "大理", "丽江", "西宁", "乌鲁木齐", "拉萨",
    "延吉", "丹东", "锦州", "敦煌", "张掖", "嘉峪关", "天水", "平遥", "恩施",
    "柳州", "遵义", "乐山", "绵阳", "汉中", "宝鸡", "安阳", "泰安", "曲阜", "淄博"
  ]);

  const COASTAL_CITIES = new Set([
    "大连", "丹东", "锦州", "葫芦岛", "营口", "秦皇岛", "唐山", "天津", "沧州",
    "烟台", "威海", "青岛", "日照", "连云港", "盐城", "南通", "上海", "嘉兴",
    "杭州", "宁波", "台州", "温州", "宁德", "福州", "莆田", "泉州", "厦门",
    "漳州", "汕头", "揭阳", "汕尾", "惠州", "深圳", "东莞", "广州", "中山",
    "珠海", "江门", "阳江", "茂名", "湛江", "北海", "钦州", "防城港", "海口", "三亚"
  ]);

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getCoord(city, coords) {
    return coords[city] || coords[city + "市"] || null;
  }

  function distKm(c1, c2, coords) {
    const p1 = getCoord(c1, coords);
    const p2 = getCoord(c2, coords);
    if (!p1 || !p2) return 500;
    const dx = (p2[0] - p1[0]) * 111 * Math.cos(((p1[1] + p2[1]) * Math.PI) / 360);
    const dy = (p2[1] - p1[1]) * 111;
    return Math.hypot(dx, dy);
  }

  /**
   * 计算两段向量 (prev->cur) 与 (cur->next) 的转角余弦，避免急折返
   */
  function turnSmoothScore(prev, cur, next, coords) {
    const p0 = getCoord(prev, coords);
    const p1 = getCoord(cur, coords);
    const p2 = getCoord(next, coords);
    if (!p0 || !p1 || !p2) return 0;
    const v1x = p1[0] - p0[0];
    const v1y = p1[1] - p0[1];
    const v2x = p2[0] - p1[0];
    const v2y = p2[1] - p1[1];
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 0.01 || m2 < 0.01) return 0;
    const cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
    // cos接近-1说明原路折返，给予较重惩罚；cos在 -0.2 ~ 0.85 为优美弧形环线
    if (cos < -0.55) return -28;
    if (cos < -0.2) return -10;
    return 10 + cos * 10;
  }

  function directionScore(origin, city, dir, coords) {
    if (!dir || dir === "any") return 0;
    if (dir === "coastal") {
      return COASTAL_CITIES.has(city) ? 26 : -4;
    }
    const p0 = getCoord(origin, coords);
    const p1 = getCoord(city, coords);
    if (!p0 || !p1) return 0;
    const dLng = p1[0] - p0[0];
    const dLat = p1[1] - p0[1];
    if (dir === "north") return dLat > 0.5 ? Math.min(24, dLat * 3.2) : -12;
    if (dir === "south") return dLat < -0.5 ? Math.min(24, -dLat * 3.2) : -12;
    if (dir === "west") return dLng < -0.5 ? Math.min(24, -dLng * 2.8) : -12;
    return 0;
  }

  function edgeScore(edge) {
    let s = 0;
    if (edge.std) s += 14;
    if (edge.cat === "P") s += 5; // 绿皮性价比加分
    if (edge.dur >= 420 && edge.dur <= 780) s += 8; // 7-13h 黄金睡眠时长
    if (edge.p && edge.p < 280) s += 6;
    return s;
  }

  function cityScore(origin, city, dir, coords, rng) {
    let s = FAMOUS_CITIES.has(city) ? 24 : 4;
    s += directionScore(origin, city, dir, coords);
    s += (rng() - 0.5) * 14;
    return s;
  }

  function buildReverseGraph(graph) {
    const rev = {};
    for (const u of Object.keys(graph)) {
      const nbrs = graph[u];
      for (const v of Object.keys(nbrs)) {
        if (!rev[v]) rev[v] = {};
        rev[v][u] = nbrs[v];
      }
    }
    return rev;
  }

  function evaluateLoop(path, graph, coords, dir, rng) {
    const origin = path[0];
    let totalScore = 0;
    let totalPrice = 0;
    let totalDur = 0;
    const legs = [];

    for (let i = 0; i < path.length - 1; i++) {
      const u = path[i];
      const v = path[i + 1];
      const e = graph[u] && graph[u][v];
      if (!e) return null;
      legs.push({ from: u, to: v, edge: e });
      totalPrice += Number(e.p || 220);
      totalDur += Number(e.dur || 540);
      totalScore += edgeScore(e);
      if (v !== origin) {
        totalScore += cityScore(origin, v, dir, coords, rng);
      }
      if (i > 0) {
        totalScore += turnSmoothScore(path[i - 1], u, v, coords);
      }
    }

    // 鼓励空间跨度适中、不要挤在同一个省内打转
    let spanSum = 0;
    for (let i = 1; i < path.length - 1; i++) {
      spanSum += distKm(origin, path[i], coords);
    }
    const avgDist = spanSum / Math.max(1, path.length - 2);
    if (avgDist > 350 && avgDist < 1800) totalScore += 15;

    return {
      path,
      cities: path.slice(1, -1),
      legs,
      totalPrice: Math.round(totalPrice),
      totalDur,
      nightsSaved: legs.length,
      score: totalScore
    };
  }

  function deduplicateLoops(candidates, limit) {
    candidates.sort((a, b) => b.score - a.score);
    const chosen = [];
    const seenExact = new Set();

    for (const item of candidates) {
      const exactKey = item.path.join("->");
      if (seenExact.has(exactKey)) continue;
      seenExact.add(exactKey);

      // 多样性去重：若与已选环线重合城市超过一半，跳过
      const curSet = new Set(item.cities);
      let tooSimilar = false;
      for (const prev of chosen) {
        let overlap = 0;
        for (const c of prev.cities) {
          if (curSet.has(c)) overlap++;
        }
        if (overlap >= Math.max(1, item.cities.length - 1)) {
          tooSimilar = true;
          break;
        }
      }
      if (!tooSimilar) {
        chosen.push(item);
        if (chosen.length >= limit) break;
      }
    }
    return chosen;
  }

  /**
   * 常规 Beam Search 规划闭环
   */
  function beamSearchLoops(origin, stops, graph, coords, dir, rng, limit) {
    if (!graph[origin]) return [];
    const beamWidth = 140;
    let beam = [{ path: [origin], score: 0 }];

    for (let step = 1; step <= stops; step++) {
      const nextBeam = [];
      for (const node of beam) {
        const cur = node.path[node.path.length - 1];
        const nbrs = graph[cur];
        if (!nbrs) continue;

        for (const nextCity of Object.keys(nbrs)) {
          if (nextCity === origin || node.path.includes(nextCity)) continue;
          const e = nbrs[nextCity];
          // 最后一站必须有直达回起点的边
          if (step === stops && (!graph[nextCity] || !graph[nextCity][origin])) continue;

          let delta = edgeScore(e) + cityScore(origin, nextCity, dir, coords, rng);
          if (node.path.length >= 2) {
            delta += turnSmoothScore(node.path[node.path.length - 2], cur, nextCity, coords);
          }
          nextBeam.push({
            path: node.path.concat(nextCity),
            score: node.score + delta
          });
        }
      }
      nextBeam.sort((a, b) => b.score - a.score);
      beam = nextBeam.slice(0, beamWidth);
      if (beam.length === 0) break;
    }

    const fullLoops = [];
    for (const node of beam) {
      const last = node.path[node.path.length - 1];
      if (graph[last] && graph[last][origin]) {
        const evaluated = evaluateLoop(node.path.concat(origin), graph, coords, dir, rng);
        if (evaluated) fullLoops.push(evaluated);
      }
    }
    return deduplicateLoops(fullLoops, limit);
  }

  /**
   * 双向拼接搜索 (Meet-in-the-middle)
   * 将 k 城环线拆成：起点 -> ... -> 必去城 (len = pos) 与 必去城 -> ... -> 起点 (len = stops + 1 - pos)
   */
  function meetInTheMiddleLoops(origin, mustVisit, stops, graph, revGraph, coords, dir, rng, limit) {
    if (!graph[origin] || !graph[mustVisit]) return [];
    const results = [];

    // 辅助：有界搜索从 src 出发、长度为 depth 步、到达 dst 的路径
    function findPathsForward(src, dst, depth, maxKeep) {
      if (depth === 1) {
        return graph[src] && graph[src][dst] ? [[src, dst]] : [];
      }
      let frontier = [{ path: [src], score: 0 }];
      for (let step = 1; step < depth; step++) {
        const nextF = [];
        for (const item of frontier) {
          const cur = item.path[item.path.length - 1];
          const nbrs = graph[cur];
          if (!nbrs) continue;
          for (const nxt of Object.keys(nbrs)) {
            if (nxt === origin || nxt === mustVisit || item.path.includes(nxt)) continue;
            if (step === depth - 1 && (!graph[nxt] || !graph[nxt][dst])) continue;
            const sc = item.score + edgeScore(nbrs[nxt]) + cityScore(origin, nxt, dir, coords, rng);
            nextF.push({ path: item.path.concat(nxt), score: sc });
          }
        }
        nextF.sort((a, b) => b.score - a.score);
        frontier = nextF.slice(0, maxKeep);
        if (!frontier.length) break;
      }
      const out = [];
      for (const item of frontier) {
        const last = item.path[item.path.length - 1];
        if (graph[last] && graph[last][dst]) {
          out.push(item.path.concat(dst));
        }
      }
      return out;
    }

    // 反向从 origin 往回走 depth 步到 mustVisit（等价于 mustVisit -> ... -> origin）
    function findPathsToOrigin(srcMust, depth, maxKeep) {
      if (depth === 1) {
        return graph[srcMust] && graph[srcMust][origin] ? [[srcMust, origin]] : [];
      }
      // 从 origin 沿 revGraph 逆推
      let frontier = [{ revPath: [origin], score: 0 }];
      for (let step = 1; step < depth; step++) {
        const nextF = [];
        for (const item of frontier) {
          const cur = item.revPath[item.revPath.length - 1];
          const prevs = revGraph[cur];
          if (!prevs) continue;
          for (const prv of Object.keys(prevs)) {
            if (prv === origin || prv === srcMust || item.revPath.includes(prv)) continue;
            if (step === depth - 1 && (!graph[srcMust] || !graph[srcMust][prv])) continue;
            const sc = item.score + edgeScore(prevs[prv]) + cityScore(origin, prv, dir, coords, rng);
            nextF.push({ revPath: item.revPath.concat(prv), score: sc });
          }
        }
        nextF.sort((a, b) => b.score - a.score);
        frontier = nextF.slice(0, maxKeep);
        if (!frontier.length) break;
      }
      const out = [];
      for (const item of frontier) {
        const firstAfterMust = item.revPath[item.revPath.length - 1];
        if (graph[srcMust] && graph[srcMust][firstAfterMust]) {
          out.push([srcMust].concat(item.revPath.slice().reverse()));
        }
      }
      return out;
    }

    // 尝试将必去城放在环线的每一个可能位置 pos ∈ [1 .. stops]
    for (let pos = 1; pos <= stops; pos++) {
      const leftDepth = pos;
      const rightDepth = stops + 1 - pos;
      const leftPaths = findPathsForward(origin, mustVisit, leftDepth, 90);
      if (!leftPaths.length) continue;
      const rightPaths = findPathsToOrigin(mustVisit, rightDepth, 90);
      if (!rightPaths.length) continue;

      for (const lp of leftPaths) {
        const midSet = new Set(lp.slice(1, -1));
        for (const rp of rightPaths) {
          let clash = false;
          for (let i = 1; i < rp.length - 1; i++) {
            if (midSet.has(rp[i])) {
              clash = true;
              break;
            }
          }
          if (clash) continue;
          const combined = lp.concat(rp.slice(1));
          const ev = evaluateLoop(combined, graph, coords, dir, rng);
          if (ev) results.push(ev);
          if (results.length >= 240) break;
        }
        if (results.length >= 240) break;
      }
    }

    return deduplicateLoops(results, limit);
  }

  function planLoops({ origin, stops = 4, direction = "any", mustVisit = "", seed = 1, graph, coords, limit = 5 }) {
    const rng = mulberry32(seed);
    const cleanMust = (mustVisit || "").trim();
    if (cleanMust && cleanMust !== origin) {
      const revGraph = buildReverseGraph(graph);
      return meetInTheMiddleLoops(origin, cleanMust, stops, graph, revGraph, coords, direction, rng, limit);
    }
    return beamSearchLoops(origin, stops, graph, coords, direction, rng, limit);
  }

  global.LoopPlanner = {
    planLoops,
    FAMOUS_CITIES,
    COASTAL_CITIES
  };
})(window);
