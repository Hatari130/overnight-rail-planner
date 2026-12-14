/**
 * 追火车 · 可拖动、缩放的手绘旅行地图
 * 屏幕地图与竖版海报共用投影、底图、标注避让和路线样式。
 */
(function (global) {
  "use strict";
  const TIER1_CITIES = new Set([
    "北京", "上海", "广州", "深圳", "天津", "重庆",
    "南京", "杭州", "武汉", "成都", "西安", "郑州",
    "沈阳", "哈尔滨", "昆明", "拉萨", "乌鲁木齐", "青岛"
  ]);

  // 二级标注：其余省会/首府与计划单列市/港澳台
  const TIER2_CITIES = new Set([
    "石家庄", "太原", "呼和浩特", "长春", "合肥", "福州",
    "南昌", "济南", "长沙", "南宁", "海口", "贵阳",
    "兰州", "西宁", "银川", "大连", "厦门", "宁波",
    "香港", "澳门", "台北"
  ]);

  // 三级标注：热门文旅城市与重要铁路枢纽
  const TIER3_CITIES = new Set([
    "苏州", "无锡", "常州", "徐州", "扬州", "南通", "连云港", "盐城",
    "温州", "嘉兴", "绍兴", "金华", "台州", "义乌",
    "芜湖", "蚌埠", "黄山", "阜阳", "安庆",
    "泉州", "漳州", "武夷山", "南平", "三明",
    "九江", "赣州", "上饶", "景德镇", "吉安", "鹰潭",
    "烟台", "威海", "日照", "淄博", "潍坊", "济宁", "泰安", "临沂", "德州", "菏泽",
    "洛阳", "开封", "商丘", "信阳", "南阳", "安阳", "新乡", "驻马店",
    "襄阳", "宜昌", "十堰", "荆州", "恩施", "黄石",
    "岳阳", "衡阳", "株洲", "常德", "张家界", "怀化", "郴州", "永州",
    "珠海", "佛山", "东莞", "中山", "惠州", "汕头", "湛江", "韶关", "茂名",
    "桂林", "柳州", "北海", "百色", "玉林", "三亚",
    "绵阳", "乐山", "宜宾", "泸州", "达州", "广元", "攀枝花", "西昌", "南充",
    "遵义", "六盘水", "安顺", "凯里", "铜仁",
    "大理", "丽江", "曲靖", "玉溪", "西双版纳", "景洪",
    "宝鸡", "汉中", "延安", "榆林", "咸阳", "安康", "渭南",
    "天水", "张掖", "酒泉", "嘉峪关", "敦煌", "武威", "陇南", "格尔木", "中卫",
    "大同", "平遥", "运城", "临汾", "长治", "忻州",
    "唐山", "秦皇岛", "保定", "邯郸", "承德", "张家口", "沧州", "衡水",
    "包头", "赤峰", "通辽", "呼伦贝尔", "海拉尔", "满洲里", "乌兰察布", "鄂尔多斯",
    "锦州", "丹东", "鞍山", "营口", "辽阳", "吉林", "延吉", "四平", "通化",
    "齐齐哈尔", "牡丹江", "佳木斯", "大庆", "漠河", "黑河",
    "喀什", "吐鲁番", "哈密", "伊犁", "伊宁", "阿克苏", "库尔勒", "阿勒泰", "克拉玛依",
    "林芝", "日喀则", "那曲"
  ]);


  const SANS = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  const DEG = Math.cos(35.5 * Math.PI / 180);
  const full = Math.PI * 2;
  const $ = id => document.getElementById(id);
  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const overlaps = (a, b, gap = 0) =>
    a.l < b.r + gap && a.r + gap > b.l && a.t < b.b + gap && a.b + gap > b.t;
  const box = (p, w, h = w) => ({ l: p.x - w / 2, t: p.y - h / 2, r: p.x + w / 2, b: p.y + h / 2 });
  const tier = city => TIER1_CITIES.has(city) ? 1 : TIER2_CITIES.has(city) ? 2 : TIER3_CITIES.has(city) ? 3 : 4;
  const toPlane = ([lng, lat]) => ({ x: (lng - 104) * DEG, y: 35 - lat });
  const project = (pt, cam) => ({ x: cam.x + pt.x * cam.k, y: cam.y + pt.y * cam.k });

  const DAY = {
    water: ["#dceeed", "#c2e2e4", "#b2d9dd"], wave: "#83bdc6", foam: "#f9fcf4",
    land: ["#faf7e9", "#f9f6eb", "#f6f4e7", "#f7f4e8", "#f5f3e4"],
    coast: "#86bdba", border: "#c9c9b5", wash: "#9db99a",
    weekend: "#18775f", overnight: "#d58a23", epic: "#477aa9", other: "#668771",
    origin: "#d75d38", accent: "#bc4126", label: "#fffef7", ink: "#233f35", faint: "#7e8976", tint: "#fff9e8",
    edge: "#47543822", shadow: "#263c2933"
  };
  const NIGHT = {
    water: ["#0c1b2a", "#11273a", "#112a3f"], wave: "#285168", foam: "#264961",
    land: ["#223740", "#243d47", "#243844", "#25414b", "#253d45"],
    coast: "#122938", border: "#4a6266", wash: "#355f5c",
    weekend: "#7adbb6", overnight: "#f3bd67", epic: "#99c9ff", other: "#99bdae",
    origin: "#ff986d", accent: "#ffad84", label: "#183238", ink: "#fffae5", faint: "#9eafac", tint: "#163038",
    edge: "#e4f0cc40", shadow: "#07122466"
  };
  const legendNames = { weekend: "周末往返", overnight: "睡一觉到", epic: "24h+ 长线", other: "其他直达" };

  const seaMarks = [
    [123.5, 36.4], [126.2, 37.8], [124.8, 34.2], [128.3, 33.7], [123.6, 32.4],
    [126, 30.3], [123.3, 28.9], [127.8, 26.8], [122.5, 26], [123.7, 24.2],
    [118.7, 22.2], [114.9, 20.7], [120, 18.8], [110.7, 16.7], [117.1, 16.7]
  ];

  function circle(ctx, p, radius, fill, stroke, width = 1) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, full);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }

  // Some embedded browsers support Canvas and Path2D but lack roundRect.
  // Use the same path for map labels and exported cards in those browsers.
  function roundedPath(ctx, x, y, w, h, radius) {
    ctx.beginPath();
    if (ctx.roundRect) return ctx.roundRect(x, y, w, h, radius);
    const r = Math.min(radius, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function rect(ctx, area, r, fill, stroke) {
    roundedPath(ctx, area.l, area.t, area.r - area.l, area.b - area.t, r);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) { ctx.lineWidth = 1; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  // Keep the paper grain stable when the map is zoomed or panned.
  function paperTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(192, 192);
    let seed = 2048;
    for (let i = 0; i < image.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const value = seed >>> 24;
      image.data[i] = image.data[i+1] = image.data[i+2] = value;
      image.data[i+3] = 6;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  function geoPaths(geo) {
    return (geo?.features || []).map(feature => {
      const path = new Path2D();
      const geom = feature.geometry;
      const polygons = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
      for (const rings of polygons) {
        for (const ring of rings) {
          ring.forEach((pair, i) => {
            const p = toPlane(pair);
            if (i) path.lineTo(p.x, p.y);
            else path.moveTo(p.x, p.y);
          });
          path.closePath();
        }
      }
      return path;
    });
  }

  function paintLand(ctx, view, paths, grain) {
    const { w, h, cam, pal, night } = view;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, pal.water[0]);
    grad.addColorStop(.6, pal.water[1]);
    grad.addColorStop(1, pal.water[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = .75;
    ctx.strokeStyle = pal.wave;
    ctx.lineWidth = 1.2;
    for (const a of seaMarks) {
      const p = project(toPlane(a), cam);
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const x = p.x + (i - 1.5) * 8;
        ctx.moveTo(x, p.y);
        ctx.quadraticCurveTo(x + 4, p.y + 4, x + 8, p.y);
      }
      ctx.stroke();
    }
    if (night) {
      for (let n = 1; n <= 65; n++) {
        const p = { x: (n * 193.5 % w), y: (n * n * 72.3 % h) };
        circle(ctx, p, n % 3 ? .9 : 1.35, "#fff2b8");
      }
    }
    ctx.globalAlpha = 1;
    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.k, cam.k);
    for (const [color, weight, opacity] of [[pal.coast, 13, .27], [pal.foam, 8, .73], [pal.coast, 2.5, .53]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = weight / cam.k;
      ctx.globalAlpha = opacity;
      for (const path of paths) ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
    paths.forEach((path, i) => {
      ctx.fillStyle = pal.land[(i * 3 + 2) % pal.land.length];
      ctx.fill(path);
    });
    ctx.lineWidth = .78 / cam.k;
    ctx.strokeStyle = pal.border;
    for (const path of paths) ctx.stroke(path);
    ctx.restore();

    // Translucent washes soften the transition into mountain regions.
    ctx.save();
    for (const [lng, lat, span] of [[104, 38, 5.6], [110, 31, 4.5], [105, 26, 6.2],
      [117, 28, 3.8], [122, 44, 5], [99, 31, 6], [112, 41, 4], [116, 23, 4]]) {
      const p = project(toPlane([lng, lat]), cam);
      const wash = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, span * cam.k);
      wash.addColorStop(0, pal.wash + "52");
      wash.addColorStop(.68, pal.wash + "23");
      wash.addColorStop(1, pal.wash + "00");
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.fillStyle = ctx.createPattern(grain, "repeat");
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  function arcControl(a, b, curve) {
    return { x: (a.x + b.x) / 2 - (b.y - a.y) * curve, y: (a.y + b.y) / 2 + (b.x - a.x) * curve };
  }

  // Both curves meeting at a station share the same tangent. The shorter leg
  // limits the handle length so a nearby stop cannot make a long detour.
  function stationHandle(prev, here, next) {
    if (!prev || !here || !next) return { x: 0, y: 0 };
    const incoming = Math.atan2(here.y - prev.y, here.x - prev.x);
    const outgoing = Math.atan2(next.y - here.y, next.x - here.x);
    const delta = outgoing - incoming;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    const heading = incoming + turn / 2;
    const arm = Math.min(distance(prev, here), distance(here, next)) * (.31 - .1 * Math.abs(turn) / Math.PI);
    return { x: arm * Math.cos(heading), y: arm * Math.sin(heading) };
  }

  function cubicPoint(a, c, d, b, t) {
    const s = 1 - t;
    return {
      x: s*s*s*a.x + 3*s*s*t*c.x + 3*s*t*t*d.x + t*t*t*b.x,
      y: s*s*s*a.y + 3*s*s*t*c.y + 3*s*t*t*d.y + t*t*t*b.y
    };
  }

  function paintOrigin(ctx, view, origin) {
    const { pal, compact } = view;
    const r = compact ? 6 : 7.5;
    circle(ctx, origin, r + 4, pal.origin + "32");
    circle(ctx, origin, r, pal.origin, pal.label, 1.8);
    circle(ctx, origin, r * .34, "#fffaf1");
  }

  function mapName(ctx, name, x, y, color, outline, width) {
    ctx.lineJoin = "round";
    ctx.lineWidth = width;
    ctx.strokeStyle = outline;
    ctx.strokeText(name, x, y);
    ctx.fillStyle = color;
    ctx.fillText(name, x, y);
  }

  function routeType(dest) {
    if (dest.minDurationMin >= 1440) return "epic";
    if (dest.has_weekend_roundtrip) return "weekend";
    if (dest.has_overnight_ideal || dest.bestTrain?.is_overnight_ideal) return "overnight";
    return "other";
  }

  function frameCamera(points, frame, singleScale) {
    const { l, r, t, b } = frame;
    if (!points.length) points = [toPlane([85, 49]), toPlane([130, 21])];
    const xs = points.map(pt => pt.x), ys = points.map(pt => pt.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((r - l) / Math.max(1, x1 - x0), (b - t) / Math.max(1, y1 - y0), singleScale);
    return { k, x: (l + r - (x0 + x1) * k) / 2, y: (t + b - (y0 + y1) * k) / 2 };
  }

  function drawLabels(ctx, view, nodes, origin, background) {
    const { compact, pal, bounds, focus, cam, loop, w, h, poster } = view;
    const visible = n => n.x >= 0 && n.y >= 0 && n.x <= w && n.y <= h;
    const placed = [...view.reserved];
    // Hover changes ink only, never label order or hit areas.
    const priority = n => (n.city === view.selected ? -100 : 0) + tier(n.city) * 5 + n.rank * .15;
    const sorted = nodes.filter(visible).sort((a, b) => priority(a) - priority(b));
    if (origin && visible(origin)) sorted.unshift(origin);
    const dots = sorted.map(n => box(n, n.isOrigin || (loop && !n.small) ? 21 : compact ? 9 : 13));
    const anchor = loop && sorted.length ? {
      x: sorted.reduce((sum, n) => sum + n.x, 0) / sorted.length,
      y: sorted.reduce((sum, n) => sum + n.y, 0) / sorted.length
    } : origin || { x: w / 2, y: h / 2 };
    const onRail = area => view.rail?.some(p => p.x >= area.l && p.x <= area.r && p.y >= area.t && p.y <= area.b);
    const labelCount = compact ? clamp(Math.round((bounds.r - bounds.l) * (bounds.b - bounds.t) / 13000), 6, 16)
      : clamp(Math.round((bounds.r - bounds.l) * (bounds.b - bounds.t) / 38200), 10, 32);
    const budget = labelCount + Math.max(0, Math.round((cam.k - (compact ? 16 : 45)) / 4));
    let used = 0;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const node of sorted) {
      const target = node.city === focus;
      if (!target && !loop && !node.isOrigin && used >= budget) continue;
      const text = node.small ? `${node.step} ${node.city}` : node.city;
      const size = (compact ? 12 : 14) + (node.isOrigin ? 2 : loop ? 1 : 0);
      ctx.font = `${node.isOrigin || loop ? 700 : 600} ${size}px ${SANS}`;
      const width = Math.ceil(ctx.measureText(text).width) + 6;
      const height = size + 6;
      const gap = (node.isOrigin || (loop && !node.small)) ? (compact ? 10 : 12) : compact ? 5 : 7;
      const dx = width / 2 + gap, dy = height / 2 + gap;
      const dirX = Math.sign(node.x - anchor.x) || 1;
      const dirY = Math.sign(node.y - anchor.y) || -1;
      const offsets = [
        [dx * dirX, 0], [0, dy * dirY], [-dx * dirX, 0], [0, -dy * dirY],
        [dx * dirX * .82, dy * dirY], [-dx * dirX * .82, dy * dirY],
        [dx * dirX * .82, -dy * dirY], [-dx * dirX * .82, -dy * dirY]
      ];
      if (loop || node.isOrigin) {
        // Dense itineraries need a few extra positions beyond the eight
        // immediate neighbours. Prefer the nearest unobstructed one.
        for (const extra of [10, 22, 36]) {
          for (const sign of [-1, 1]) {
            offsets.push([0, sign * (dy + extra)], [sign * (dx + extra), 0],
              [-dx, sign * (dy + extra)], [dx, sign * (dy + extra)],
              [sign * (dx + extra), dy], [sign * (dx + extra), -dy]);
          }
        }
      }
      let label = null, best = Infinity, position;
      for (const [i, [ox, oy]] of offsets.entries()) {
        if (i >= best) break;
        const center = { x: node.x + ox, y: node.y + oy };
        if ((loop || node.isOrigin) && Math.abs(oy) >= dy) {
          center.x = clamp(center.x, bounds.l + width / 2, bounds.r - width / 2);
        }
        const area = box(center, width, height);
        if (area.l < bounds.l || area.t < bounds.t || area.r > bounds.r || area.b > bounds.b) continue;
        if (placed.some(other => overlaps(other, area, compact ? 4 : 7))) continue;
        const clash = dots.some((dot, k) => sorted[k] !== node && overlaps(area, dot));
        if (clash && !(node.isOrigin || node.city === view.selected || loop || node.rank < 3)) continue;
        const cost = i + (clash ? 100 : 0) + (onRail(area) ? 10 : 0);
        if (cost < best) {
          best = cost;
          label = area;
          position = center;
        }
      }
      if (!label) continue;
      if (!node.isOrigin) used++;
      placed.push(label);
      node.label = label;
      const color = node.isOrigin || target ? pal.accent : pal.ink;
      if (loop && best >= 8) {
        const to = { x: clamp(node.x, label.l, label.r), y: clamp(node.y, label.t, label.b) };
        const len = distance(node, to);
        if (len > gap + 7) {
          const start = (gap - 1) / len;
          ctx.beginPath();
          ctx.moveTo(node.x + (to.x - node.x) * start, node.y + (to.y - node.y) * start);
          ctx.lineTo(to.x, to.y);
          ctx.lineWidth = 1;
          ctx.strokeStyle = pal.faint;
          ctx.stroke();
        }
      }
      mapName(ctx, text, position.x, position.y + .5, color, pal.label + "ed", compact ? 3 : 3.5);
    }
    if (!poster || nodes.length < 10) {
      const avoid = placed.concat(dots);
      const step = compact ? 1.7 : 1;
      for (const n of background) {
        const selected = n.city === focus;
        if (!visible(n)) continue;
        const size = compact ? 10 : n.tier === 1 ? 13 : 12;
        ctx.font = `${selected ? 700 : 500} ${size}px ${SANS}`;
        const width = ctx.measureText(n.city).width;
        const area = box({ x:n.x, y:n.y - 6 }, width + 8, size + 12);
        if (area.l < bounds.l || area.r > bounds.r || area.t < bounds.t || area.b > bounds.b) continue;
        if (!selected && (avoid.some(other => overlaps(other, area, 6)) || onRail(area))) continue;
        n.label = area;
        avoid.push(box(n, width + (cam.k * step < 50 ? 44 : 20) + (loop ? 36 : 0), size + (loop ? 54 : 32)));
        const color = selected ? pal.origin : pal.faint;
        circle(ctx, n, selected ? 4.5 : 2.5, color, pal.tint, 1);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = pal.tint + "ce";
        ctx.strokeText(n.city, n.x, n.y - size / 2 - 5);
        ctx.fillStyle = color;
        ctx.fillText(n.city, n.x, n.y - size / 2 - 5);
      }
    }
    ctx.restore();
  }

  class WatercolorMap {
    constructor(canvas, tooltip, callbacks = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.tooltip = tooltip;
      this.callbacks = callbacks;
      this.paths = [];
      this.locations = new Map();
      this.stations = [];
      this.nodes = [];
      this.direct = [];
      this.loop = null;
      this.mode = "direct";
      this.theme = "day";
      this.originCity = "";
      this.hoveredCity = this.selectedCity = null;
      this.hoveredLeg = -1;
      this.cam = null;
      this.animation = null;
      this.frameId = 0;
      this.mobile = WatercolorMap.sheetLayout;
      this.overlays = canvas.parentElement.querySelectorAll(".compass, .map-legend, .map-controls, .map-note");
      this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
      this.paper = paperTexture();
      this.terrain = document.createElement("canvas");
      this.bindEvents();
      this.resize();
    }

    setBoundaries(geo) {
      this.paths = geoPaths(geo);
      this.cache = null;
      this.invalidate();
    }

    setLocations(coords, index) {
      const missing = this.hasData && this.cities().some(city => !this.locations.has(city));
      this.locations = new Map(Object.entries(coords).map(([name, pair]) => [name, toPlane(pair)]));
      this.stations = index.filter(d => this.locations.has(d.city)).map(d => ({
        city: d.city, tier: tier(d.city), count: d.destination_count, isBackground: true
      })).sort((a,b) => a.tier - b.tier || b.count - a.count);
      if (missing) {
        this.updateLegend();
        this.resetView(0);
      } else this.invalidate();
    }

    setTheme(theme) {
      this.theme = theme;
      this.updateLegend();
      this.invalidate();
    }

    setDirectData(origin, results) {
      this.mode = "direct";
      this.originCity = origin;
      this.direct = results;
      this.loop = null;
      this.updateData();
    }

    setLoopData(origin, loop) {
      this.mode = "loop";
      this.originCity = origin;
      this.direct = [];
      this.loop = loop;
      this.hoveredLeg = -1;
      this.updateData();
    }

    updateData() {
      this.hoveredCity = this.selectedCity = null;
      this.hideTooltip();
      this.updateLegend();
      this.resetView(!this.hasData ? 0 : 330);
      this.hasData = true;
    }

    updateLegend() {
      const pal = this.theme === "night" ? NIGHT : DAY;
      const kinds = this.mode === "loop" ? (this.loop ? ["leg", "home"] : []) :
        Object.keys(legendNames).filter(type => this.direct.some(d => routeType(d) === type));
      const origin = `<span class="legend-item"><i class="legend-dot legend-origin" style="--dot:${pal.origin}"></i>出发地</span>`;
      const legend = kinds.map(type => {
        if (type === "leg" || type === "home") {
          const home = type === "home";
          return `<span class="legend-item"><i class="legend-line${home ? " return" : ""}"></i>${home ? "返程" : "环线行程"}</span>`;
        }
        return `<span class="legend-item"><i class="legend-dot" style="--dot:${pal[type]}"></i>${legendNames[type]}</span>`;
      });
      $("mapLegend").classList.toggle("wide", kinds.length > 2);
      $("mapLegend").innerHTML = origin + legend.join("");
      const places = this.cities();
      const missing = places.filter(c => !this.locations.has(c));
      $("mapStatusNote").textContent = missing.length ? `${missing.length} 城暂无坐标 · 详见列表` : "线路示意图";
      $("mapStatusNote").title = missing.join("、");
    }

    setHoveredCity(city) {
      if (this.hoveredCity === city) return;
      this.hoveredCity = city;
      this.invalidate();
    }

    setHoveredLeg(index) {
      this.hoveredLeg = index;
      this.invalidate();
    }

    setSelectedCity(city) {
      this.hideTooltip();
      if (!this.selectedCity) this.previousCam = this.animation?.to || this.cam;
      this.selectedCity = city;
      if (this.w > 1080) {
        if (!city && this.previousCam) this.moveTo(this.previousCam, 290);
        else this.resetView();
      } else this.invalidate();
    }

    cities() {
      if (this.mode === "loop") return this.loop ? this.loop.path.slice(0, -1) : [this.originCity];
      return [this.originCity, ...this.direct.map(d => d.to_city)];
    }

    bounds() {
      const main = $("mainView");
      const w = this.w, h = this.h;
      if (this.mobile.matches) {
        const snap = main.dataset.snap;
        // Use the final snap height even while the CSS transition is still running.
        const space = snap === "full" ? h * .44 : h - this.sheetHeight($("leftIsland"));
        return { l: 5, r: w - 5, t: 5, b: Math.max(95, space - 5) };
      }
      const island = $("leftIsland");
      const left = main.classList.contains("is-collapsed") ? 24 : island.offsetLeft + island.offsetWidth + 22;
      const right = this.w > 1080 && this.selectedCity ? $("detailDrawer").offsetLeft - 10 : w - 12;
      return { l: left, t: 12, r: Math.max(left + 180, right), b: h - 12 };
    }

    sheetHeight(panel) {
      // The explicit target value is computed from the panel's CSS, including safe-area insets.
      const anim = panel.getAnimations?.().find(a => a.transitionProperty === "height");
      if (anim) {
        const frames = anim.effect.getKeyframes();
        const target = parseFloat(frames[frames.length - 1]?.height);
        if (Number.isFinite(target)) return target;
      }
      return panel.offsetHeight;
    }

    overlayAreas(bounds, compact) {
      // Use the actual control sizes. During a sheet transition its final
      // height is already known even though the controls are still moving.
      const areas = [];
      for (const el of this.overlays) {
        const w = el.offsetWidth, h = el.offsetHeight;
        if (!w || !h) continue;
        const x = el.offsetLeft;
        const bottom = el.classList.contains("map-legend") || el.classList.contains("map-note");
        const y = compact && !el.classList.contains("compass") ? bounds.b - 7 - h : el.offsetTop;
        areas.push({ l: x - 4, r: x + w + 4, t: y - 4, b: y + h + 4, bottom });
      }
      return areas;
    }

    fit(bounds, compact, exportCities) {
      const {l,r,t,b} = bounds;
      const selected = this.selectedCity && !exportCities && this.w > 1080;
      const cities = exportCities || (selected ? [this.originCity, this.selectedCity] : this.cities());
      const points = cities.map(city => this.locations.get(city)).filter(Boolean);
      const side = compact ? Math.min(40, (r-l)*.1) : Math.min(72, (r-l)*.16);
      const shortLoop = compact && this.loop && !exportCities && b - t < 215;
      const top = shortLoop ? 21 : compact ? Math.min(36, (b-t)*.22) : Math.min(68, (b-t)*.16);
      const bottom = exportCities ? 26 : shortLoop ? 21 : compact ? Math.min(53, (b-t)*.3) : Math.min(91, (b-t)*.2);
      const frame = { l: l + side, r: r - side - (compact ? 14 : 0), t: t + top, b: b - bottom };
      if (!exportCities && points.length) {
        // Leave room for a stop and its number if a control covers it.
        const trial = frameCamera(points, frame, compact ? 33 : 73);
        const areas = this.overlayAreas(bounds, compact);
        const stops = this.loop ? points : points.slice(0, 1);
        if (stops.some(pt => areas.some(area => overlaps(area, box(project(pt, trial), 24))))) {
          for (const area of areas) {
            if (area.bottom) frame.b = Math.max(frame.t + 45, Math.min(frame.b, area.t - 12));
            else frame.r = Math.max(frame.l + 50, Math.min(frame.r, area.l - 14));
          }
        }
      }
      return frameCamera(points, frame, compact ? 33 : 73);
    }

    resize() {
      const {width, height} = this.canvas.getBoundingClientRect();
      this.w = Math.max(1, width);
      this.h = Math.max(1, height);
      this.dpr = Math.min(devicePixelRatio || 1, this.mobile.matches ? 3 : 2);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.terrain.width = this.canvas.width;
      this.terrain.height = this.canvas.height;
      this.cache = null;
      this.previousCam = null;
      this.resetView(0);
    }

    resetView(duration = 330) {
      this.moveTo(this.fit(this.bounds(), this.mobile.matches), duration);
    }

    moveTo(cam, duration = 0) {
      this.hideTooltip();
      this.animation = null;
      if (duration > 0 && this.cam && !this.reduced.matches) {
        this.animation = { from: this.cam, to: cam, start: performance.now(), duration };
      } else this.cam = cam;
      this.invalidate();
    }

    zoomBy(factor, center = null, duration = 205) {
      const { l,r,t,b } = this.bounds();
      const p = center || { x:(l+r)/2, y:(b+t)/2 };
      const prev = this.animation?.to || this.cam;
      const k = clamp(prev.k * factor, Math.max(2, Math.min((r-l)/64,(b-t)/50)), 220);
      const x = p.x - (p.x - prev.x) * k / prev.k;
      const y = p.y - (p.y - prev.y) * k / prev.k;
      this.moveTo({x,y,k}, duration);
    }

    invalidate() {
      if (!this.frameId) this.frameId = requestAnimationFrame(now => this.render(now));
    }

    render(now) {
      this.frameId = 0;
      if (this.animation) {
        const { from, to, start, duration } = this.animation;
        const t = clamp((now - start) / duration, 0, 1);
        const mix = key => to[key] + (from[key] - to[key]) * (1 - t) ** 3;
        this.cam = { x:mix("x"), y:mix("y"), k:mix("k") };
        if (t === 1) this.animation = null;
        else this.invalidate();
      }
      const compact = this.mobile.matches;
      const bounds = this.bounds();
      const reserved = this.overlayAreas(bounds, compact);
      const view = {
        w:this.w, h:this.h, cam:this.cam, bounds, reserved,
        compact: compact || bounds.r - bounds.l < 320, night:this.theme === "night",
        pal:this.theme === "night" ? NIGHT : DAY, focus:this.hoveredCity || this.selectedCity,
        loop:this.loop, selected:this.selectedCity, poster:false
      };
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.nodes = this.paint(this.ctx, view);
      this.syncMarker(view);
    }

    // Animate only the marker and fade it out as it passes station numbers.
    syncMarker(view) {
      const pulse = $("loopPulse");
      pulse.hidden = !view.track || this.hoveredLeg !== -1 || !!view.focus || !!this.animation;
      if (!view.track || this.reduced.matches) {
        this.markerAnimation?.cancel();
        this.markerPath = null;
        return;
      }
      if (pulse.hidden || this.markerPath === view.track || !pulse.animate) return;
      this.markerAnimation?.cancel();
      this.markerPath = view.track;
      pulse.style.offsetPath = `path("${view.track}")`;
      const stops = view.distances;
      const length = stops[stops.length - 1];
      if (!length) return;
      const frames = [];
      function at(d, opacity) {
        const offset = d / length;
        frames.push({ offset, offsetDistance: `${offset * 100}%`, opacity });
      }
      at(0, 0);
      for (let i = 1; i < stops.length; i++) {
        const start = stops[i - 1], end = stops[i];
        if (end - start < 32) continue;
        at(start + 11, 0);
        if (end - start <= 40) at((start + end) / 2, 1);
        else {
          at(start + 20, 1);
          at(end - 20, 1);
        }
        at(end - 11, 0);
      }
      at(length, 0);
      this.markerAnimation = pulse.animate(frames, { duration: 17000, iterations: Infinity });
    }

    paint(ctx, view) {
      const { w, h, cam, pal, night, poster, loop, focus, compact } = view;
      ctx.save();
      if (poster) paintLand(ctx, view, this.paths, this.paper);
      else {
        // Rasterize the geographic layer only when the camera or palette changes.
        if (this.cache?.cam !== cam || this.cache?.night !== night) {
          const base = this.terrain.getContext("2d");
          base.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
          paintLand(base, view, this.paths, this.paper);
          this.cache = {cam, night};
        }
        ctx.drawImage(this.terrain, 0, 0, w, h);
      }
      const locate = city => this.locations.has(city) ? project(this.locations.get(city), cam) : null;
      const start = locate(this.originCity);
      const origin = start ? { ...start, city:this.originCity, isOrigin:true } : null;
      const nodes = [];
      if (loop) {
        loop.cities.forEach((city,i) => {
          const p = locate(city);
          if (p) nodes.push({ ...p, city, step:i+1, rank:i, leg:loop.legs[i] });
        });
      } else {
        this.direct.forEach((d,i) => {
          const p = locate(d.to_city);
          if (p) nodes.push({ ...p, city:d.to_city, rank:i, dest:d, color:pal[routeType(d)] });
        });
      }
      if (loop) this.paintLoop(ctx, view, nodes, locate);
      else if (origin) this.paintDirect(ctx, view, nodes, origin);
      if (origin) paintOrigin(ctx, view, origin);
      const maxTier = cam.k > (compact ? 40 : 75) ? 4 : cam.k > (compact ? 23 : 48) ? 3 : cam.k > (compact ? 12 : 22) ? 2 : 1;
      const mainCities = new Set([this.originCity,...nodes.map(n => n.city)]);
      const background = this.stations
        .filter(n => !mainCities.has(n.city) && (n.tier <= maxTier || focus === n.city))
        .map(n => ({...n, ...locate(n.city)}));
      drawLabels(ctx, view, nodes, origin, background);
      ctx.restore();
      return [...nodes, ...(origin ? [origin] : []), ...background.filter(n => n.label)];
    }

    paintDirect(ctx, view, nodes, origin) {
      const { pal, focus, compact } = view;
      const focused = nodes.find(n => n.city === focus);
      const busy = nodes.length > 50;
      const dense = nodes.length > 110;
      const sparse = nodes.length <= 4;
      const sorted = focused ? [...nodes.filter(n => n !== focused), focused] : nodes;
      ctx.save();
      ctx.lineCap = "round";
      for (const n of sorted) {
        const active = n === focused;
        const c = arcControl(origin, n, .111);
        ctx.lineWidth = active ? (compact ? 2 : 2.5) : (sparse ? 1.7 : dense ? .9 : compact ? 1.05 : 1.25);
        ctx.globalAlpha = active ? 1 : focused ? .11 : sparse ? .85 : dense ? .18 : busy ? .3 : .52;
        ctx.strokeStyle = active ? pal.origin : n.color;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.quadraticCurveTo(c.x, c.y, n.x, n.y);
        ctx.stroke();
      }
      for (const n of sorted) {
        const active = n === focused;
        const important = tier(n.city) <= 2 || n.rank < 6;
        const r = active ? 6 : (compact ? 3.9 : 5) - (busy && !important ? 1.15 : important ? 0 : .65);
        ctx.globalAlpha = !focused || active ? 1 : .52;
        if (active) circle(ctx, n, r + 4, pal.origin + "38");
        circle(ctx, n, r, active ? pal.origin : n.color, pal.label, compact ? 1.2 : 1.6);
      }
      ctx.restore();
    }

    paintLoop(ctx, view, nodes, locate) {
      const { pal, compact, loop, poster } = view;
      const points = loop.path.slice(0, -1).map(locate);
      const count = points.length;
      const handles = points.map((p, i) =>
        stationHandle(points[(i + count - 1) % count], p, points[(i + 1) % count]));
      const animate = !poster && points.length > 1 && points.every(Boolean);
      if (animate) view.track = `M${points[0].x} ${points[0].y}`;
      view.rail = [];
      view.distances = [0];
      let callout;
      ctx.save();
      ctx.lineCap = "round";
      loop.legs.forEach((leg, i) => {
        const j = (i + 1) % count;
        const a = points[i], b = points[j];
        if (!a || !b) return;
        const c = { x: a.x + handles[i].x, y: a.y + handles[i].y };
        const d = { x: b.x - handles[j].x, y: b.y - handles[j].y };
        if (animate) view.track += ` C${c.x} ${c.y} ${d.x} ${d.y} ${b.x} ${b.y}`;
        const hot = !poster && this.hoveredLeg === i;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo(c.x, c.y, d.x, d.y, b.x, b.y);
        ctx.strokeStyle = hot ? pal.origin : pal.weekend;
        ctx.lineWidth = (compact ? 1.9 : 2.25) + (hot ? .9 : 0);
        ctx.globalAlpha = hot || poster || this.hoveredLeg < 0 ? 1 : .32;
        ctx.setLineDash(j === 0 ? [5, 5] : []);
        ctx.stroke();

        // Keep names clear of the line, even inside a concave route.
        const steps = clamp(Math.ceil(distance(a, b) / 7), 6, 150);
        let last = a, total = view.distances[view.distances.length - 1];
        for (let n = 1; n < steps; n++) {
          const p = cubicPoint(a, c, d, b, n / steps);
          view.rail.push(p);
          total += distance(last, p);
          last = p;
        }
        view.distances.push(total + distance(last, b));
        if (hot) callout = { at: cubicPoint(a, c, d, b, .5), edge: leg.edge };
      });
      ctx.restore();
      if (callout) {
        const { at, edge } = callout;
        ctx.save();
        const label = `${edge.c} · ${edge.dep} – ${edge.arr}`;
        ctx.font = `600 13px ${SANS}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const area = box({x: at.x, y: at.y - 23}, ctx.measureText(label).width + 22, 28);
        rect(ctx, area, 10, pal.label, pal.edge);
        ctx.fillStyle = pal.ink;
        ctx.fillText(label, at.x, at.y - 23);
        view.reserved.push(area);
        ctx.restore();
      }
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `bold ${compact ? 10 : 12}px Arial, sans-serif`;
      const radius = compact ? 8 : 9.5;
      for (const n of nodes) {
        const near = points.some((p, i) => p && i !== n.step && distance(p, n) < 2 * radius + 2);
        n.small = near;
        const color = view.focus === n.city ? pal.origin : pal.weekend;
        circle(ctx, n, near ? 3.5 : radius, near ? color : pal.label, near ? pal.label : color, 1.6);
        if (!near) {
          ctx.fillStyle = color;
          ctx.fillText(n.step, n.x, n.y + .6);
        }
      }
      ctx.restore();
    }

    // Offscreen map uses its own camera, so exports are independent of the user's zoom and sheet position.
    drawPoster(ctx, width, height) {
      const factor = 1.95;
      const w = width / factor, h = height / factor;
      const bounds = {l:6, r:w-6, t:6, b:h-6};
      const cam = this.fit(bounds, true, this.cities());
      ctx.save();
      ctx.scale(factor, factor);
      const nodes = this.paint(ctx, { w, h, cam, bounds, reserved:[], compact:true, night:false, pal:DAY,
        focus:null, loop:this.loop, poster:true });
      const keys = Object.keys(legendNames).filter(k => this.direct.some(d => routeType(d) === k));
      if (keys.length > 1) {
        ctx.font = `600 11.5px ${SANS}`;
        const widths = keys.map(k => ctx.measureText(legendNames[k]).width + 26);
        const lw = widths.reduce((a, b) => a + b) + 4;
        const corners = [[w-lw-10, h-36], [10, h-36], [w-lw-10, 10], [10, 10]];
        // Omit the key if all four corners contain destinations.
        for (const [x, y] of corners) {
          const area = {l:x, t:y, r:x+lw, b:y+26};
          if (nodes.some(n => overlaps(area, box(n, 18)) || (n.label && overlaps(n.label, area, 4)))) continue;
          rect(ctx, area, 12, DAY.label, DAY.edge);
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillStyle = DAY.ink;
          let left = x + 13;
          keys.forEach((key, i) => {
            circle(ctx, {x:left, y:y+13}, 4, DAY[key]);
            ctx.fillStyle = DAY.ink;
            ctx.fillText(legendNames[key], left + 8, y + 13);
            left += widths[i];
          });
          break;
        }
      }
      ctx.restore();
    }

    hitAt(p, touch) {
      const label = this.nodes.find(n => n.label && overlaps(n.label, box(p, 1)));
      if (label) return label;
      let found = null, best = touch ? 18 : 10;
      for (const node of this.nodes) {
        const dist = distance(node, p);
        if (dist < best) { found = node; best = dist; }
      }
      return found;
    }

    hideTooltip() {
      this.tooltip.classList.add("hidden");
    }

    showTooltip(node, p) {
      let title = node.city, detail = "单击查看车次 · 双击设为出发地", price = "";
      if (node.isOrigin) detail = "当前出发地";
      else if (node.dest) {
        const d = node.dest, t = d.bestTrain;
        title = `${this.originCity} → ${d.to_city}`;
        price = `${d.bestPrice ? "" : "约 "}¥${d.effectivePrice} 起`;
        detail = `${t.display_code || t.train_code} · ${t.depart_time} → ${t.arrive_time} · ${d.filteredTrains.length} 趟`;
      } else if (node.leg) {
        const e = node.leg.edge;
        title = `第 ${node.step} 站 · ${node.city}`;
        detail = `${e.c} · ${e.dep} → ${e.arr} · 约 ¥${e.p}`;
      } else if (this.mode === "loop") detail = "单击设为必去城市";
      const el = this.tooltip;
      if (el.dataset.city !== node.city || el.classList.contains("hidden")) {
        el.dataset.city = node.city;
        el.innerHTML = `<div class="tooltip-title">${title}<b>${price}</b></div><div class="tooltip-sub">${detail}</div>`;
        el.classList.remove("hidden");
      }
      const bounds = this.bounds();
      const x = clamp(p.x + 16, bounds.l, bounds.r - el.offsetWidth);
      const y = p.y > el.offsetHeight + 28 ? p.y - el.offsetHeight - 19 : p.y + 19;
      el.style.left = x + "px";
      el.style.top = y + "px";
    }

    bindEvents() {
      const canvas = this.canvas;
      const pointers = new Map();
      let start, previousClick, dragged = false;
      const position = e => {
        const rect = canvas.getBoundingClientRect();
        return { x:e.clientX - rect.left, y:e.clientY - rect.top };
      };
      const hover = (node, p) => {
        const city = node?.city || null;
        if (city !== this.hoveredCity) {
          this.callbacks.onHoverCity?.(city);
          this.setHoveredCity(city);
        }
        canvas.style.cursor = node ? "pointer" : "grab";
        if (node) this.showTooltip(node, p);
        else this.hideTooltip();
      };
      window.addEventListener("resize", () => this.resize());
      $("leftIsland").addEventListener("transitionend", e => {
        if (e.target === $("leftIsland") && e.propertyName === "height") this.resetView(0);
      });
      canvas.addEventListener("wheel", e => {
        e.preventDefault();
        hover(null);
        this.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, position(e), 0);
      }, { passive:false });
      // Wait for the native click. Opening a drawer on touch-up can send the
      // browser's subsequent click to a button in the newly opened drawer.
      canvas.addEventListener("click", e => {
        if (dragged || !start) return;
        const p = position(e);
        if (e.detail === 2 && previousClick && distance(previousClick, p) < 8) {
          // The first selection may already have moved the camera.
          if (previousClick.node) this.callbacks.onDoubleClickCity?.(previousClick.node);
          else this.zoomBy(1.5, p);
          previousClick = null;
          return;
        }
        previousClick = start;
        if (start.node) this.callbacks.onSelectCity?.(start.node, e.pointerType);
        else this.callbacks.onBlank?.();
      });
      canvas.addEventListener("pointerdown", e => {
        if (e.button !== 0) return;
        this.animation = null;
        const p = position(e);
        if (pointers.size === 0) {
          dragged = false;
          start = { ...p, node: this.hitAt(p, e.pointerType !== "mouse") };
        }
        else dragged = true;
        pointers.set(e.pointerId, p);
        canvas.setPointerCapture(e.pointerId);
        this.hideTooltip();
      });
      canvas.addEventListener("pointermove", e => {
        const p = position(e);
        if (!pointers.has(e.pointerId)) {
          if (e.pointerType === "mouse" && !pointers.size) hover(this.hitAt(p, false), p);
          return;
        }
        const last = pointers.get(e.pointerId);
        if (!dragged && distance(p, start) <= 5) return;
        if (!dragged) hover(null);
        dragged = true;
        canvas.style.cursor = "grabbing";
        pointers.set(e.pointerId, p);
        const cam = this.cam;
        if (pointers.size === 1) {
          this.moveTo({x:cam.x + p.x - last.x, y:cam.y + p.y - last.y, k:cam.k});
        } else if (pointers.size === 2) {
          const other = Array.from(pointers.values()).find(v => v !== p);
          const ratio = distance(other,p) / Math.max(distance(other,last), 1);
          this.zoomBy(ratio, other, 0);
        }
      });
      const end = e => {
        if (!pointers.delete(e.pointerId)) return;
        if (e.type !== "pointerup") dragged = true;
        if (!pointers.size) canvas.style.cursor = "grab";
      };
      canvas.addEventListener("pointerup", end);
      canvas.addEventListener("pointercancel", end);
      canvas.addEventListener("lostpointercapture", end);
      canvas.addEventListener("pointerleave", () => { if (!pointers.size) hover(null); });
    }
  }

  WatercolorMap.roundedPath = roundedPath;
  WatercolorMap.sheetLayout = matchMedia("(max-width: 768px) and (min-height: 510px), (max-width: 520px)");
  global.WatercolorMap = WatercolorMap;
})(window);
