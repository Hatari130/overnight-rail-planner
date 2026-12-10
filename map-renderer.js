/**
 * 追火车 · 《魔女宅急便》手绘水彩中国铁道地图引擎 (HTML5 Canvas)
 */
(function (global) {
  // 一级标注：全国核心锚点大城（超全景视野，约 18 城，画面极简透气）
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

  class WatercolorMap {
    constructor(canvas, tooltipEl, callbacks = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.tooltipEl = tooltipEl;
      this.callbacks = callbacks;

      this.geoData = null;
      this.coords = {};
      this.allCities = []; // 全国 677 城站点列表，用于三级缩放背景标注
      this.theme = "day";
      this.mode = "direct"; // "direct" | "loop"

      // Direct mode data
      this.originCity = "南京";
      this.destinations = []; // filtered destination objects
      this.hoveredCity = null;
      this.selectedCity = null;

      // Loop mode data
      this.activeLoop = null;
      this.hoveredLegIndex = -1;
      this.trainPhase = 0;

      // Viewport transform (pan + zoom) & silky camera animation state
      this.zoom = 1.0;
      this.panX = 0;
      this.panY = 0;
      this.camAnim = null; // { startTime, duration, fromZ, fromX, fromY, toZ, toX, toY }
      this.isDragging = false;
      this.dragMoved = false;
      this.lastMouse = { x: 0, y: 0 };

      // Starfield for night mode
      this.stars = Array.from({ length: 75 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: Math.random() * 1.3 + 0.4,
        a: Math.random() * 0.6 + 0.25
      }));

      // Hit-test cache
      this.renderedNodes = [];

      this._bindEvents();
      this._resize();
      this._startAnimLoop();
    }

    setGeoData(geoData, coords, allCities) {
      this.geoData = geoData;
      this.coords = coords || {};
      if (allCities) this.allCities = allCities;
      this.render();
    }

    getZoomTier() {
      if (this.zoom >= 5.6) return 5;
      if (this.zoom >= 4.0) return 4;
      if (this.zoom >= 2.8) return 3;
      if (this.zoom >= 1.8) return 2;
      return 1;
    }

    getCityTier(city, dest, indexItem) {
      if (TIER1_CITIES.has(city)) return 1;
      if (TIER2_CITIES.has(city)) return 2;
      if (TIER3_CITIES.has(city)) return 3;
      if ((dest && (dest.train_count >= 4 || dest.has_overnight_ideal)) || (indexItem && indexItem.destination_count >= 45)) {
        return 4;
      }
      return 5;
    }

    setTheme(theme) {
      this.theme = theme;
      this.render();
    }

    setDirectData(originCity, destinations, autoFit = true) {
      this.mode = "direct";
      this.originCity = originCity;
      this.destinations = destinations || [];
      if (autoFit) {
        const cities = [originCity].concat(this.destinations.map((d) => d.to_city));
        this.fitToCities(cities, 560);
      } else {
        this.render();
      }
    }

    setLoopData(originCity, loop, autoFit = true) {
      this.mode = "loop";
      this.originCity = originCity;
      this.activeLoop = loop || null;
      this.trainPhase = 0;
      if (autoFit) {
        const cities = loop && loop.path ? loop.path : [originCity];
        this.fitToCities(cities, 600);
      } else {
        this.render();
      }
    }

    setHoveredLeg(legIndex) {
      if (this.hoveredLegIndex !== legIndex) {
        this.hoveredLegIndex = legIndex;
        this.render();
      }
    }

    setHoveredCity(city) {
      if (this.hoveredCity !== city) {
        this.hoveredCity = city;
        this.render();
      }
    }

    setSelectedCity(city) {
      this.selectedCity = city;
      this.render();
    }

    animateCameraTo(toZ, toX, toY, duration = 520) {
      const clampedZ = Math.max(0.75, Math.min(10.0, toZ));
      if (
        Math.abs(clampedZ - this.zoom) < 0.004 &&
        Math.abs(toX - this.panX) < 0.5 &&
        Math.abs(toY - this.panY) < 0.5
      ) {
        this.render();
        return;
      }
      this.camAnim = {
        startTime: performance.now(),
        duration,
        fromZ: this.zoom,
        fromX: this.panX,
        fromY: this.panY,
        toZ: clampedZ,
        toX,
        toY
      };
    }

    fitToCities(cities, duration = 560) {
      if (!this.width || !this.height) return;
      const pts = [];
      for (const c of cities || []) {
        const co = this.getCoord(c);
        if (co) pts.push(this._projectBase(co[0], co[1]));
      }
      if (pts.length === 0) {
        this.animateCameraTo(1.0, 0, 0, duration);
        return;
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x0 < minX) minX = p.x0;
        if (p.x0 > maxX) maxX = p.x0;
        if (p.y0 < minY) minY = p.y0;
        if (p.y0 > maxY) maxY = p.y0;
      }

      // Compute visible open area avoiding floating left island / mobile bottom sheet, top bar, bottom legend
      const leftIsland = document.getElementById("leftIsland");
      const leftCollapsed = leftIsland && leftIsland.classList.contains("collapsed");
      const drawerEl = document.getElementById("detailDrawer");
      const drawerOpen = drawerEl && !drawerEl.classList.contains("hidden");
      const isMobile = this.width <= 768;

      let leftSafe, rightSafe, topSafe, botSafe;
      if (isMobile) {
        const topbarEl = document.querySelector(".floating-topbar");
        const topbarH = topbarEl ? topbarEl.getBoundingClientRect().bottom : 100;
        const sheetH = leftIsland ? leftIsland.getBoundingClientRect().height : Math.round(this.height * 0.46);
        leftSafe = 16;
        rightSafe = 16;
        topSafe = Math.round(topbarH) + 14;
        // If sheet is dragged up to near-full, still keep a reasonable minimum map area
        botSafe = Math.min(Math.round(this.height * 0.72), Math.round(sheetH) + 12);
      } else {
        leftSafe = this.width > 900 && !leftCollapsed ? 392 : 44;
        rightSafe = this.width > 1100 && drawerOpen ? 428 : 56;
        topSafe = 86;
        botSafe = 72;
      }

      const safeW = Math.max(220, this.width - leftSafe - rightSafe);
      const safeH = Math.max(200, this.height - topSafe - botSafe);
      const safeCX = leftSafe + safeW / 2;
      const safeCY = topSafe + safeH / 2;

      const bw = Math.max(55, maxX - minX);
      const bh = Math.max(55, maxY - minY);
      const cx0 = (minX + maxX) / 2;
      const cy0 = (minY + maxY) / 2;

      let targetZ = Math.min((safeW * 0.78) / bw, (safeH * 0.76) / bh);
      if (pts.length === 1) targetZ = 2.0;
      targetZ = Math.max(0.92, Math.min(3.4, targetZ));

      const targetX = safeCX - this.width / 2 - (cx0 - this.width / 2) * targetZ;
      const targetY = safeCY - this.height / 2 - (cy0 - this.height / 2) * targetZ;

      this.animateCameraTo(targetZ, targetX, targetY, duration);
    }

    zoomBy(factor) {
      const targetZ = Math.max(0.75, Math.min(10.0, this.zoom * factor));
      const ratio = targetZ / this.zoom;
      this.animateCameraTo(targetZ, this.panX * ratio, this.panY * ratio, 260);
    }

    resetView() {
      const cities =
        this.mode === "loop" && this.activeLoop && this.activeLoop.path
          ? this.activeLoop.path
          : [this.originCity].concat(this.destinations.map((d) => d.to_city));
      this.fitToCities(cities, 500);
    }

    getCoord(city) {
      return this.coords[city] || this.coords[city + "市"] || null;
    }

    _projectBase(lng, lat) {
      const w = this.width;
      const h = this.height;
      const minLng = 72.5;
      const maxLng = 136.5;
      const minLat = 16.5;
      const maxLat = 54.5;

      const leftOffset = w > 1100 ? 155 : 0;
      const padX = 48;
      const padY = 64;
      const availW = Math.max(240, w - leftOffset - padX * 2);
      const availH = Math.max(240, h - padY * 2);

      const cosLat = Math.cos((35.5 * Math.PI) / 180);
      const spanX = (maxLng - minLng) * cosLat;
      const spanY = maxLat - minLat;
      const baseScale = Math.min(availW / spanX, availH / spanY);

      const centerLng = 104.5;
      const centerLat = 35.6;
      const originScreenX = w / 2 + leftOffset * 0.45;
      const originScreenY = h / 2 + 12;

      return {
        x0: originScreenX + (lng - centerLng) * cosLat * baseScale,
        y0: originScreenY - (lat - centerLat) * baseScale
      };
    }

    /**
     * Mercator-like projection centered on China (104.5°E, 35.5°N)
     */
    project(lng, lat) {
      const { x0, y0 } = this._projectBase(lng, lat);
      return {
        x: this.width / 2 + (x0 - this.width / 2) * this.zoom + this.panX,
        y: this.height / 2 + (y0 - this.height / 2) * this.zoom + this.panY
      };
    }

    _resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(300, rect.width);
      this.height = Math.max(300, rect.height);
      this.canvas.width = Math.round(this.width * dpr);
      this.canvas.height = Math.round(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.render();
    }

    _bindEvents() {
      window.addEventListener("resize", () => this._resize());

      this.canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        this.camAnim = null; // 用户手动滚轮时立刻交出镜头控制权
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const prevZoom = this.zoom;
        const nextZoom = Math.max(0.75, Math.min(10.0, prevZoom * factor));
        const ratio = nextZoom / prevZoom;
        this.panX = mx - this.width / 2 - (mx - this.width / 2 - this.panX) * ratio;
        this.panY = my - this.height / 2 - (my - this.height / 2 - this.panY) * ratio;
        this.zoom = nextZoom;
        this.render();
      }, { passive: false });

      this.canvas.addEventListener("dblclick", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        let hit = null;
        let bestD = 16;
        for (const node of this.renderedNodes) {
          const d = Math.hypot(mx - node.x, my - node.y);
          if (d < bestD) {
            bestD = d;
            hit = node;
          }
        }

        if (hit && this.callbacks.onDoubleClickCity) {
          this.callbacks.onDoubleClickCity(hit);
          return;
        }

        // 双击地图空白处：以鼠标为中心丝滑放大一级
        const prevZoom = this.zoom;
        const nextZoom = Math.min(10.0, prevZoom * 1.55);
        const ratio = nextZoom / prevZoom;
        const nextPanX = mx - this.width / 2 - (mx - this.width / 2 - this.panX) * ratio;
        const nextPanY = my - this.height / 2 - (my - this.height / 2 - this.panY) * ratio;
        this.animateCameraTo(nextZoom, nextPanX, nextPanY, 340);
      });

      this.canvas.addEventListener("mousedown", (e) => {
        this.camAnim = null;
        this.isDragging = true;
        this.dragMoved = false;
        this.lastMouse = { x: e.clientX, y: e.clientY };
      });

      // Touch support for mobile: 1-finger pan/tap + 2-finger pinch-to-zoom
      let touchMode = null; // "pan" | "pinch"
      let lastTouch = null;
      let touchMoved = false;
      let lastPinchDist = 0;

      this.canvas.addEventListener("touchstart", (e) => {
        this.camAnim = null;
        if (e.touches.length === 1) {
          touchMode = "pan";
          touchMoved = false;
          lastTouch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else if (e.touches.length === 2) {
          touchMode = "pinch";
          touchMoved = true;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          lastPinchDist = Math.hypot(dx, dy);
        }
      }, { passive: true });

      this.canvas.addEventListener("touchmove", (e) => {
        if (touchMode === "pan" && e.touches.length === 1 && lastTouch) {
          e.preventDefault();
          const tx = e.touches[0].clientX;
          const ty = e.touches[0].clientY;
          const dx = tx - lastTouch.x;
          const dy = ty - lastTouch.y;
          if (Math.hypot(dx, dy) > 4) touchMoved = true;
          this.panX += dx;
          this.panY += dy;
          lastTouch = { x: tx, y: ty };
          this.render();
        } else if (touchMode === "pinch" && e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0];
          const t1 = e.touches[1];
          const dist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
          if (lastPinchDist > 10) {
            const factor = dist / lastPinchDist;
            const rect = this.canvas.getBoundingClientRect();
            const mx = (t0.clientX + t1.clientX) / 2 - rect.left;
            const my = (t0.clientY + t1.clientY) / 2 - rect.top;
            const prevZoom = this.zoom;
            const nextZoom = Math.max(0.75, Math.min(10.0, prevZoom * factor));
            const ratio = nextZoom / prevZoom;
            this.panX = mx - this.width / 2 - (mx - this.width / 2 - this.panX) * ratio;
            this.panY = my - this.height / 2 - (my - this.height / 2 - this.panY) * ratio;
            this.zoom = nextZoom;
            this.render();
          }
          lastPinchDist = dist;
        }
      }, { passive: false });

      this.canvas.addEventListener("touchend", (e) => {
        if (touchMode === "pan" && !touchMoved && lastTouch) {
          const rect = this.canvas.getBoundingClientRect();
          const mx = lastTouch.x - rect.left;
          const my = lastTouch.y - rect.top;
          let hit = null;
          let bestD = 22; // Slightly larger touch tap radius on mobile
          for (const node of this.renderedNodes) {
            const d = Math.hypot(mx - node.x, my - node.y);
            if (d < bestD) {
              bestD = d;
              hit = node;
            }
          }
          if (hit && this.callbacks.onSelectCity) {
            this.selectedCity = hit.city;
            this.render();
            this.callbacks.onSelectCity(hit);
          }
        }
        if (e.touches.length === 0) {
          touchMode = null;
          lastTouch = null;
        }
      });

      window.addEventListener("mousemove", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        if (this.isDragging) {
          const dx = e.clientX - this.lastMouse.x;
          const dy = e.clientY - this.lastMouse.y;
          if (Math.hypot(dx, dy) > 2) this.dragMoved = true;
          this.panX += dx;
          this.panY += dy;
          this.lastMouse = { x: e.clientX, y: e.clientY };
          this.render();
          return;
        }

        if (mx < 0 || my < 0 || mx > this.width || my > this.height) {
          this._hideTooltip();
          return;
        }

        // Hit test city nodes
        let hit = null;
        let bestD = 15;
        for (const node of this.renderedNodes) {
          const d = Math.hypot(mx - node.x, my - node.y);
          if (d < bestD) {
            bestD = d;
            hit = node;
          }
        }

        if (hit) {
          this.canvas.style.cursor = "pointer";
          if (this.hoveredCity !== hit.city) {
            this.hoveredCity = hit.city;
            if (this.callbacks.onHoverCity) this.callbacks.onHoverCity(hit.city);
            this.render();
          }
          this._showTooltip(hit, mx, my);
        } else {
          this.canvas.style.cursor = this.isDragging ? "grabbing" : "grab";
          if (this.hoveredCity !== null) {
            this.hoveredCity = null;
            if (this.callbacks.onHoverCity) this.callbacks.onHoverCity(null);
            this.render();
          }
          this._hideTooltip();
        }
      });

      window.addEventListener("mouseup", (e) => {
        if (!this.isDragging) return;
        this.isDragging = false;
        if (!this.dragMoved) {
          const rect = this.canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          let hit = null;
          let bestD = 16;
          for (const node of this.renderedNodes) {
            const d = Math.hypot(mx - node.x, my - node.y);
            if (d < bestD) {
              bestD = d;
              hit = node;
            }
          }
          if (hit && this.callbacks.onSelectCity) {
            this.selectedCity = hit.city;
            this.render();
            this.callbacks.onSelectCity(hit);
          } else if (hit && hit.dest && this.callbacks.onSelectDest) {
            this.callbacks.onSelectDest(hit.dest);
          }
        }
      });
    }

    _showTooltip(node, x, y) {
      if (!this.tooltipEl) return;
      let html = "";
      if (node.isOrigin) {
        html = `<div class="tooltip-title"><span>📍 ${node.city}</span><span class="tooltip-price">出发地</span></div>
                <div class="tooltip-sub">今晚从这里坐上卧铺出发</div>`;
      } else if (node.dest) {
        const d = node.dest;
        const priceStr = d.bestPrice ? `¥${d.bestPrice}` : "查实时价";
        const bt = d.bestTrain;
        const timeStr = bt ? `${bt.display_code || bt.train_code} · ${bt.depart_time}→${bt.arrive_time}` : `${d.train_count} 趟直达`;
        html = `<div class="tooltip-title"><span>${this.originCity} → ${d.to_city}</span><span class="tooltip-price">${priceStr}</span></div>
                <div class="tooltip-sub">${timeStr} · 共 ${d.filteredTrains.length} 趟</div>`;
      } else if (node.loopInfo) {
        html = `<div class="tooltip-title"><span>第 ${node.loopInfo.step} 站 · ${node.city}</span></div>
                <div class="tooltip-sub">${node.loopInfo.sub}</div>`;
      } else if (node.isBackground) {
        html = `<div class="tooltip-title"><span>${node.city}</span><span class="tooltip-price">单击选中</span></div>
                <div class="tooltip-sub">双击直接设为出发地</div>`;
      }
      if (!html) return;
      this.tooltipEl.innerHTML = html;
      this.tooltipEl.style.left = `${Math.min(this.width - 210, Math.max(10, x))}px`;
      this.tooltipEl.style.top = `${Math.max(40, Math.min(this.height - 40, y))}px`;
      this.tooltipEl.classList.remove("hidden");
    }

    _hideTooltip() {
      if (this.tooltipEl) this.tooltipEl.classList.add("hidden");
    }

    _startAnimLoop() {
      const tick = (now) => {
        let needsRender = false;

        // Silky cubic ease-out camera transition
        if (this.camAnim) {
          const elapsed = now - this.camAnim.startTime;
          const rawT = Math.min(1, elapsed / this.camAnim.duration);
          // Smooth quintic-cubic easeOut
          const ease = 1 - Math.pow(1 - rawT, 3.2);
          this.zoom = this.camAnim.fromZ + (this.camAnim.toZ - this.camAnim.fromZ) * ease;
          this.panX = this.camAnim.fromX + (this.camAnim.toX - this.camAnim.fromX) * ease;
          this.panY = this.camAnim.fromY + (this.camAnim.toY - this.camAnim.fromY) * ease;
          if (rawT >= 1) {
            this.zoom = this.camAnim.toZ;
            this.panX = this.camAnim.toX;
            this.panY = this.camAnim.toY;
            this.camAnim = null;
          }
          needsRender = true;
        }

        if (this.mode === "loop" && this.activeLoop && this.activeLoop.legs.length > 0) {
          this.trainPhase = (this.trainPhase + 0.0028) % 1;
          needsRender = true;
        }

        if (needsRender) {
          this.render();
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    _palette() {
      if (this.theme === "night") {
        return {
          seaTop: "#0D1624",
          seaBot: "#152438",
          grid: "rgba(180, 210, 240, 0.06)",
          landFill: "#203149",
          landStroke: "#3B5578",
          landShadow: "rgba(5, 10, 18, 0.45)",
          origin: "#E06A50",
          weekend: "#E87A61",
          overnight: "#F2C97D",
          epic: "#6BB0D6",
          other: "#6CA884",
          labelBg: "rgba(22, 34, 53, 0.88)",
          labelText: "#F6EFE0"
        };
      }
      return {
        seaTop: "#DCEBF0",
        seaBot: "#C7DFE8",
        grid: "rgba(63, 118, 148, 0.09)",
        landFill: "#FAF4E5",
        landStroke: "#C7B79B",
        landShadow: "rgba(63, 118, 148, 0.16)",
        origin: "#C84B31",
        weekend: "#C84B31",
        overnight: "#D4882A",
        epic: "#3F7694",
        other: "#4E7A5B",
        labelBg: "rgba(255, 253, 248, 0.92)",
        labelText: "#3A291F"
      };
    }

    _drawArc(p1, p2, curvature = 0.18) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const cx = mx - dy * curvature;
      const cy = my + dx * curvature;
      return { cx, cy };
    }

    _pointOnQuad(p1, c, p2, t) {
      const mt = 1 - t;
      return {
        x: mt * mt * p1.x + 2 * mt * t * c.cx + t * t * p2.x,
        y: mt * mt * p1.y + 2 * mt * t * c.cy + t * t * p2.y
      };
    }

    render() {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      if (!w || !h) return;

      const pal = this._palette();
      this.renderedNodes = [];

      // 1. Flat Adriatic Ocean Background
      ctx.fillStyle = pal.seaTop;
      ctx.fillRect(0, 0, w, h);

      // Night stars
      if (this.theme === "night") {
        for (const s of this.stars) {
          ctx.fillStyle = `rgba(242, 201, 125, ${s.a})`;
          ctx.beginPath();
          ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle nautical grid lines
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      for (let lng = 75; lng <= 135; lng += 10) {
        const a = this.project(lng, 16);
        const b = this.project(lng, 54);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let lat = 20; lat <= 50; lat += 10) {
        const a = this.project(72, lat);
        const b = this.project(136, lat);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 2. Editorial Flat China Landmass with Coastal Foam Halo & Subtle Province Tints
      if (this.geoData && this.geoData.features) {
        const provinceTints = this.theme === "night"
          ? ["#1E2F46", "#21344D", "#1C2C42", "#243752"]
          : ["#FBF7EC", "#F7F1E2", "#F9F4E7", "#F4ECDB"];
        const foamStroke = this.theme === "night"
          ? "rgba(106, 174, 211, 0.14)"
          : "rgba(255, 253, 249, 0.65)";

        const traceFeature = (feat) => {
          const geom = feat.geometry;
          if (!geom) return false;
          const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
          ctx.beginPath();
          for (const poly of polys) {
            for (const ring of poly) {
              if (!ring || ring.length < 2) continue;
              const step = ring.length > 180 ? 2 : 1;
              for (let i = 0; i < ring.length; i += step) {
                const pt = this.project(ring[i][0], ring[i][1]);
                if (i === 0) ctx.moveTo(pt.x, pt.y);
                else ctx.lineTo(pt.x, pt.y);
              }
              ctx.closePath();
            }
          }
          return true;
        };

        // Pass A: Soft coastal sea-foam outer ring
        ctx.save();
        ctx.strokeStyle = foamStroke;
        ctx.lineWidth = 7;
        ctx.lineJoin = "round";
        for (const feat of this.geoData.features) {
          if (traceFeature(feat)) ctx.stroke();
        }
        ctx.restore();

        // Pass B: Alternating subtle editorial province fills + crisp 0.9px hairlines
        ctx.save();
        ctx.strokeStyle = pal.landStroke;
        ctx.lineWidth = 0.9;
        ctx.lineJoin = "round";
        this.geoData.features.forEach((feat, idx) => {
          if (!traceFeature(feat)) return;
          ctx.fillStyle = provinceTints[idx % provinceTints.length];
          ctx.fill();
          ctx.stroke();
        });
        ctx.restore();
      }

      // 3. Routes & Cities
      if (this.mode === "loop") {
        this._renderLoopLayer(ctx, pal);
      } else {
        this._renderDirectLayer(ctx, pal);
      }

      // 4. Update 5-tier zoom indicator in map legend
      const statusEl = document.getElementById("mapStatusNote");
      if (statusEl) {
        const tier = this.getZoomTier();
        const tierDesc =
          tier === 1
            ? "一级·核心大城"
            : tier === 2
              ? "二级·省会首府"
              : tier === 3
                ? "三级·枢纽文旅"
                : tier === 4
                  ? "四级·区域地市"
                  : "五级·省域全量小城";
        statusEl.textContent = `${tierDesc} (${this.zoom.toFixed(1)}x)`;
      }
    }

    /**
     * 在当前缩放级别下，绘制全国背景站点与五级渐进式地名标注（放大到单省大小展开全部小城市）
     */
    _renderTieredBackgroundCities(ctx, pal, placedBoxes, labeledSet, directCitySet) {
      const tier = this.getZoomTier();
      // 1-2级只看大城/省会；3级看枢纽文旅；4级看区域地市；5级（单省放大）展开全部 677 个小城站点
      const maxBgTier = tier <= 2 ? tier : tier === 3 ? 3 : tier === 4 ? 4 : 5;
      const minGap = tier === 1 ? 66 : tier === 2 ? 56 : tier === 3 ? 46 : tier === 4 ? 34 : 22;

      const candidates = [];
      for (const item of this.allCities) {
        const city = item.city;
        if (labeledSet.has(city) || directCitySet.has(city)) continue;
        const cTier = this.getCityTier(city, null, item);
        if (cTier > maxBgTier) continue;
        const coord = this.getCoord(city);
        if (!coord) continue;
        const p = this.project(coord[0], coord[1]);
        // 视口裁剪
        if (p.x < -30 || p.x > this.width + 30 || p.y < -20 || p.y > this.height + 20) continue;
        candidates.push({ city, p, cTier });
      }

      candidates.sort((a, b) => a.cTier - b.cTier);

      for (const item of candidates) {
        const isSel = item.city === this.selectedCity;
        const isHov = item.city === this.hoveredCity;

        // 绘制站点圆点（选中/悬停时高亮）
        ctx.save();
        if (isSel || isHov) {
          ctx.beginPath();
          ctx.arc(item.p.x, item.p.y, 7.5, 0, Math.PI * 2);
          ctx.strokeStyle = pal.origin;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(item.p.x, item.p.y, isSel || isHov ? 4.2 : (item.cTier === 1 ? 2.4 : 1.8), 0, Math.PI * 2);
        ctx.fillStyle = isSel || isHov
          ? pal.origin
          : (this.theme === "night" ? "rgba(197, 185, 165, 0.35)" : "rgba(111, 89, 73, 0.28)");
        ctx.fill();
        ctx.restore();

        // 注册到点击命中列表，确保地图上任意可见城市都可点击选中
        this.renderedNodes.push({ city: item.city, x: item.p.x, y: item.p.y, isBackground: true });

        if (isSel || isHov) {
          this._drawCityPill(ctx, item.city, item.p.x, item.p.y - 11, pal, true);
          placedBoxes.push({ x: item.p.x, y: item.p.y });
          labeledSet.add(item.city);
          continue;
        }

        // 防重叠文字标注
        const tooClose = placedBoxes.some((b) => Math.hypot(b.x - item.p.x, b.y - item.p.y) < minGap);
        if (tooClose) continue;

        ctx.save();
        ctx.font = `${item.cTier === 1 ? "600 10.5px" : "400 10px"} "Noto Sans SC", sans-serif`;
        ctx.fillStyle = this.theme === "night" ? "rgba(197, 185, 165, 0.58)" : "rgba(111, 89, 73, 0.62)";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(item.city, item.p.x, item.p.y - 4);
        ctx.restore();

        placedBoxes.push({ x: item.p.x, y: item.p.y });
        labeledSet.add(item.city);
      }
    }

    _renderDirectLayer(ctx, pal) {
      const originCoord = this.getCoord(this.originCity);
      if (!originCoord) return;
      const pOrigin = this.project(originCoord[0], originCoord[1]);

      const tier = this.getZoomTier();
      const minGap = tier === 1 ? 62 : tier === 2 ? 52 : tier === 3 ? 42 : tier === 4 ? 30 : 20;

      // Draw arcs first (non-highlighted, then highlighted on top)
      const normalDests = [];
      const focusDests = [];
      const directCitySet = new Set([this.originCity]);

      for (const d of this.destinations) {
        directCitySet.add(d.to_city);
        const c = this.getCoord(d.to_city);
        if (!c) continue;
        const p = this.project(c[0], c[1]);
        const isFocus = d.to_city === this.hoveredCity || d.to_city === this.selectedCity;
        const item = { d, p, cTier: this.getCityTier(d.to_city, d) };
        if (isFocus) focusDests.push(item);
        else normalDests.push(item);
      }

      const drawOneArc = ({ d, p }, focus) => {
        let color = pal.other;
        let isDashed = false;
        if (d.has_weekend_roundtrip) color = pal.weekend;
        else if (d.has_overnight_ideal) color = pal.overnight;
        else if (d.maxDurationMin >= 1440) {
          color = pal.epic;
          isDashed = true;
        }

        const ctrl = this._drawArc(pOrigin, p, 0.16);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pOrigin.x, pOrigin.y);
        ctx.quadraticCurveTo(ctrl.cx, ctrl.cy, p.x, p.y);
        ctx.strokeStyle = color;
        ctx.globalAlpha = focus ? 0.96 : (this.hoveredCity ? 0.14 : 0.36);
        ctx.lineWidth = focus ? 2.6 : 1.2;
        if (isDashed && !focus) ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();

        // Destination Dot
        ctx.save();
        const r = focus ? 5.8 : (d.has_weekend_roundtrip ? 4.2 : 3.2);
        if (d.has_weekend_roundtrip || focus) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, r + 3, 0, Math.PI * 2);
          ctx.strokeStyle = color;
          ctx.globalAlpha = focus ? 0.65 : 0.35;
          ctx.lineWidth = 1.3;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = focus ? 1 : (this.hoveredCity ? 0.35 : 0.92);
        ctx.fill();
        ctx.strokeStyle = this.theme === "night" ? "#131E2E" : "#FFFDF8";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();

        this.renderedNodes.push({ city: d.to_city, x: p.x, y: p.y, dest: d });
      };

      for (const item of normalDests) drawOneArc(item, false);
      for (const item of focusDests) drawOneArc(item, true);

      // 3-Tier Progressive Labeling for Direct Destinations
      const labeled = new Set([this.originCity]);
      const placedBoxes = [{ x: pOrigin.x, y: pOrigin.y }];

      // Always label focused/selected city first
      for (const item of focusDests) {
        this._drawCityPill(ctx, item.d.to_city, item.p.x, item.p.y - 12, pal, true);
        labeled.add(item.d.to_city);
        placedBoxes.push({ x: item.p.x, y: item.p.y });
      }

      // Sort reachable destinations by tier (1 -> 2 -> 3) so capitals/major cities win collision slots
      const sortedForLabel = normalDests
        .filter((item) => item.cTier <= tier)
        .sort((a, b) => a.cTier - b.cTier || (b.d.train_count || 0) - (a.d.train_count || 0));

      for (const item of sortedForLabel) {
        if (labeled.has(item.d.to_city)) continue;
        if (item.p.x < -30 || item.p.x > this.width + 30 || item.p.y < -20 || item.p.y > this.height + 20) continue;
        const tooClose = placedBoxes.some((b) => Math.hypot(b.x - item.p.x, b.y - item.p.y) < minGap);
        if (tooClose) continue;
        this._drawCityPill(ctx, item.d.to_city, item.p.x, item.p.y - 10, pal, item.cTier === 1);
        placedBoxes.push({ x: item.p.x, y: item.p.y });
        labeled.add(item.d.to_city);
      }

      // Also draw tiered nationwide background stations (capitals at Tier 1, hubs at Tier 2, all 677 at Tier 3)
      this._renderTieredBackgroundCities(ctx, pal, placedBoxes, labeled, directCitySet);

      // Draw Origin Pin on top
      this._drawOriginPin(ctx, this.originCity, pOrigin, pal);
      this.renderedNodes.push({ city: this.originCity, x: pOrigin.x, y: pOrigin.y, isOrigin: true });
    }

    _renderLoopLayer(ctx, pal) {
      const originCoord = this.getCoord(this.originCity);
      if (originCoord) {
        const pOrigin = this.project(originCoord[0], originCoord[1]);
        if (!this.activeLoop || !this.activeLoop.legs.length) {
          this._drawOriginPin(ctx, this.originCity, pOrigin, pal);
          return;
        }
      }

      const loop = this.activeLoop;
      if (!loop || !loop.legs.length) return;

      // Compute screen centroid of all loop stops so arcs always bow gently OUTWARD (never tangled inward!)
      const stopPts = [];
      for (let i = 0; i < loop.path.length - 1; i++) {
        const c = this.getCoord(loop.path[i]);
        if (c) stopPts.push(this.project(c[0], c[1]));
      }
      let centroidX = 0, centroidY = 0;
      for (const sp of stopPts) { centroidX += sp.x; centroidY += sp.y; }
      if (stopPts.length) {
        centroidX /= stopPts.length;
        centroidY /= stopPts.length;
      }

      const legGeoms = [];
      for (let i = 0; i < loop.legs.length; i++) {
        const leg = loop.legs[i];
        const c1 = this.getCoord(leg.from);
        const c2 = this.getCoord(leg.to);
        if (!c1 || !c2) continue;
        const p1 = this.project(c1[0], c1[1]);
        const p2 = this.project(c2[0], c2[1]);

        // Choose outward curvature sign relative to loop centroid
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const nx = -dy;
        const ny = dx;
        const outDot = (mx - centroidX) * nx + (my - centroidY) * ny;
        const curv = (outDot >= 0 ? 1 : -1) * 0.13;
        const ctrl = this._drawArc(p1, p2, curv);
        legGeoms.push({ leg, p1, p2, ctrl, index: i });
      }

      // Draw each leg: unified crisp solid terracotta route (dim non-hovered legs when hovering a leg)
      const hasHoverLeg = this.hoveredLegIndex >= 0;
      for (const g of legGeoms) {
        const isFocus = g.index === this.hoveredLegIndex;
        const isLastLeg = g.index === legGeoms.length - 1;
        const mainColor = isFocus ? pal.origin : (isLastLeg ? pal.epic : pal.origin);
        const alpha = hasHoverLeg ? (isFocus ? 1 : 0.25) : 0.88;

        ctx.save();
        // Soft track halo
        ctx.beginPath();
        ctx.moveTo(g.p1.x, g.p1.y);
        ctx.quadraticCurveTo(g.ctrl.cx, g.ctrl.cy, g.p2.x, g.p2.y);
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = isFocus ? 9 : 6;
        ctx.lineCap = "round";
        ctx.globalAlpha = isFocus ? 0.22 : 0.12;
        ctx.stroke();

        // Crisp solid inner route curve
        ctx.beginPath();
        ctx.moveTo(g.p1.x, g.p1.y);
        ctx.quadraticCurveTo(g.ctrl.cx, g.ctrl.cy, g.p2.x, g.p2.y);
        ctx.strokeStyle = mainColor;
        ctx.lineWidth = isFocus ? 3.2 : 2.3;
        ctx.lineCap = "round";
        ctx.globalAlpha = alpha;
        ctx.stroke();
        ctx.restore();

        // Midpoint directional chevron
        const mid = this._pointOnQuad(g.p1, g.ctrl, g.p2, 0.52);
        const midPrev = this._pointOnQuad(g.p1, g.ctrl, g.p2, 0.46);
        const ang = Math.atan2(mid.y - midPrev.y, mid.x - midPrev.x);
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(ang);
        ctx.strokeStyle = mainColor;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(-4, -3.8);
        ctx.lineTo(2.5, 0);
        ctx.lineTo(-4, 3.8);
        ctx.stroke();
        ctx.restore();

        // If hovering this leg in the left timeline, show train pill right on the arc midpoint
        if (isFocus) {
          const e = g.leg.edge;
          this._drawCityPill(ctx, `${e.c} · ${e.dep}–${e.arr}`, mid.x, mid.y - 16, pal, true, true);
        }
      }

      // Draw sleek luminous comet bead gliding smoothly along the loop (replaces boxy cartoon train)
      if (legGeoms.length > 0 && !hasHoverLeg) {
        const scaled = this.trainPhase * legGeoms.length;
        const idx = Math.min(legGeoms.length - 1, Math.floor(scaled));
        const localT = scaled - idx;
        const g = legGeoms[idx];

        // Soft luminous comet tail (5 trailing dots)
        for (let k = 5; k >= 1; k--) {
          const tt = Math.max(0, localT - k * 0.022);
          const tp = this._pointOnQuad(g.p1, g.ctrl, g.p2, tt);
          ctx.save();
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, 4.2 - k * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = this.theme === "night" ? "#F5CE82" : "#C74A32";
          ctx.globalAlpha = (6 - k) * 0.1;
          ctx.fill();
          ctx.restore();
        }

        // Crisp glowing lead bead
        const pos = this._pointOnQuad(g.p1, g.ctrl, g.p2, localT);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 8, 0, Math.PI * 2);
        ctx.fillStyle = this.theme === "night" ? "rgba(245, 206, 130, 0.25)" : "rgba(199, 74, 50, 0.20)";
        ctx.fill();

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = this.theme === "night" ? "#F5CE82" : "#FFFDF9";
        ctx.strokeStyle = pal.origin;
        ctx.lineWidth = 2.2;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Draw refined hollow-ring stops + integrated numbered pills ("01 天津")
      const loopLabeled = new Set([this.originCity]);
      const loopPlaced = [];
      if (originCoord) {
        const pO = this.project(originCoord[0], originCoord[1]);
        loopPlaced.push({ x: pO.x, y: pO.y });
      }
      for (let i = 1; i < loop.path.length - 1; i++) {
        const city = loop.path[i];
        const c = this.getCoord(city);
        if (!c) continue;
        const p = this.project(c[0], c[1]);
        loopLabeled.add(city);
        loopPlaced.push({ x: p.x, y: p.y });

        const isCityHover = city === this.hoveredCity;

        // Refined hollow-ring node (clean & cohesive with flat aesthetic)
        ctx.save();
        if (isCityHover) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 9.5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(199, 74, 50, 0.18)";
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, isCityHover ? 6.2 : 5.2, 0, Math.PI * 2);
        ctx.fillStyle = this.theme === "night" ? "#1B2A3E" : "#FFFDF9";
        ctx.fill();
        ctx.strokeStyle = pal.origin;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();

        // Push pill slightly outward from centroid so labels never crowd the inside of the loop
        const ox = p.x - centroidX;
        const oy = p.y - centroidY;
        const omag = Math.hypot(ox, oy) || 1;
        const labelX = p.x + (ox / omag) * 14;
        const labelY = p.y + (oy / omag) * 16 - (oy > 0 ? 0 : 4);

        this._drawCityPill(ctx, `0${i} ${city}`, labelX, labelY, pal, true);
        const legIn = loop.legs[i - 1];
        this.renderedNodes.push({
          city,
          x: p.x,
          y: p.y,
          loopInfo: {
            step: i,
            sub: `${legIn.edge.c} · ${legIn.edge.dep}→${legIn.edge.arr} · 约¥${Math.round(legIn.edge.p)}`
          }
        });
      }

      // Also show tiered background cities in loop mode
      this._renderTieredBackgroundCities(ctx, pal, loopPlaced, loopLabeled, loopLabeled);

      // Origin pin
      if (originCoord) {
        const pOrigin = this.project(originCoord[0], originCoord[1]);
        this._drawOriginPin(ctx, this.originCity, pOrigin, pal);
        this.renderedNodes.push({ city: this.originCity, x: pOrigin.x, y: pOrigin.y, isOrigin: true });
      }
    }

    _drawOriginPin(ctx, city, p, pal) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = this.theme === "night" ? "rgba(224, 106, 80, 0.28)" : "rgba(200, 75, 49, 0.22)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = pal.origin;
      ctx.fill();
      ctx.strokeStyle = "#FFFDF8";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      this._drawCityPill(ctx, `★ ${city}`, p.x, p.y - 17, pal, true, true);
    }

    _drawCityPill(ctx, text, x, y, pal, bold = false, isOrigin = false) {
      ctx.save();
      ctx.font = `${bold ? "700" : "500"} ${bold ? 12 : 11}px "Noto Sans SC", sans-serif`;
      const tw = ctx.measureText(text).width;
      const pw = tw + 10;
      const ph = 18;
      ctx.fillStyle = isOrigin ? pal.origin : pal.labelBg;
      ctx.beginPath();
      ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 5);
      ctx.fill();
      if (!isOrigin) {
        ctx.strokeStyle = this.theme === "night" ? "rgba(242, 201, 125, 0.28)" : "rgba(74, 52, 38, 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = isOrigin ? "#FFFDF8" : pal.labelText;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    }
  }

  global.WatercolorMap = WatercolorMap;
})(window);
