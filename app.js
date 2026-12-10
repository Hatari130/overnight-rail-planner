/**
 * 追火车 · 主应用控制器
 * 纯静态零后端架构：按需读取 data/cities/{城市}.json 与 data/overnight_graph.json
 */
(function () {
  const HOT_HUBS = ["南京", "北京", "上海", "广州", "武汉", "西安", "成都", "郑州", "杭州", "沈阳", "重庆", "长沙"];

  const state = {
    theme: "day",
    mode: "overnight", // overnight | weekend | all | epic | loop
    originCity: "南京",
    travelDate: getUpcomingFriday(),

    // Filters
    searchQuery: "",
    trainType: "all", // all | znv | d
    maxBudget: 850, // 850 = unlimited
    includeLateNight: false,
    filterShort: true,
    sortBy: "recommend",

    // Loaded data
    cityIndex: [],
    telecodeMap: {},
    cityCoords: {},
    cityCache: {},
    currentCityData: null,
    overnightGraph: null,

    // Filtered & UI selection
    filteredDestinations: [],
    selectedDest: null,
    drawerDir: "outbound", // outbound | return
    drawerReturnData: null, // { dest, filteredTrains } | null

    // Loop planner state
    loopStops: 4,
    loopDir: "any",
    loopMustVisit: "",
    loopSeed: 1,
    loopCandidates: [],
    activeLoopIndex: 0
  };

  let mapInstance = null;

  // =========================================================================
  // Helpers
  // =========================================================================
  function getUpcomingFriday() {
    const now = new Date();
    const day = now.getDay(); // 0=Sun..5=Fri
    let diff = (5 - day + 7) % 7;
    if (diff === 0) diff = 7;
    const d = new Date(now.getTime() + diff * 86400000);
    return formatDate(d);
  }

  function addDays(dateStr, offset) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d + offset);
    return formatDate(dt);
  }

  function formatDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toMin(tStr) {
    if (!tStr) return 0;
    const [h, m] = tStr.split(":").map(Number);
    return h * 60 + m;
  }

  function fmtDur(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h}h${m}m` : `${h}h`;
  }

  function isRelaxedOvernight(t) {
    const dep = toMin(t.depart_time);
    const arr = toMin(t.arrive_time);
    const ds = t.day_span;
    const dur = t.duration_min;
    const okDep = (dep >= 17 * 60 && dep <= 1439 && ds === 1) || (dep <= 60 && ds === 0);
    return okDep && arr >= 5 * 60 && arr <= 12 * 60 && dur >= 300 && dur <= 1080;
  }

  function isTrainZNV(t) {
    return t.category === "普速卧铺" || ["Z", "N", "V", "T", "K"].includes(t.train_type);
  }

  function isTrainD(t) {
    return t.category === "动卧" || t.train_type === "D";
  }

  function getTrainPrice(t) {
    if (typeof t.yw_price === "number" && t.yw_price > 0) return t.yw_price;
    if (typeof t.srrb_price === "number" && t.srrb_price > 0) return t.srrb_price;
    if (typeof t.rw_price === "number" && t.rw_price > 0) return t.rw_price;
    return null;
  }

  function estimatePrice(t) {
    const rate = isTrainD(t) ? 0.68 : 0.36;
    return Math.max(95, Math.round((t.duration_min * rate) / 5) * 5);
  }

  function build12306Url(fromCity, fromCode, toCity, toCode, dateStr) {
    const fc = fromCode || state.telecodeMap[fromCity] || "";
    const tc = toCode || state.telecodeMap[toCity] || "";
    return `https://kyfw.12306.cn/otn/leftTicket/init?linktypeid=dc&fs=${encodeURIComponent(fromCity)},${fc}&ts=${encodeURIComponent(toCity)},${tc}&date=${dateStr}&flag=N,N,Y`;
  }

  /**
   * 计算「日落→星空→日出」睡眠时间条定位（轴范围：17:00 ~ 次日 12:00，共 19 小时 = 1140 分钟）
   */
  function renderSleepBarHtml(t, showTicks = false) {
    const windowStart = 17 * 60; // 17:00
    const windowSpan = 19 * 60;  // 17:00 -> next day 12:00

    let depAbs = toMin(t.depart_time);
    if (depAbs < 12 * 60 && t.day_span === 0) {
      depAbs += 24 * 60;
    }
    const arrAbs = depAbs + t.duration_min;

    const isNightish = depAbs >= 16 * 60 && depAbs <= 26 * 60;
    let leftPct = ((depAbs - windowStart) / windowSpan) * 100;
    let rightPct = ((arrAbs - windowStart) / windowSpan) * 100;

    leftPct = Math.max(0, Math.min(96, leftPct));
    rightPct = Math.max(leftPct + 6, Math.min(100, rightPct));
    const widthPct = rightPct - leftPct;

    const ticksHtml = showTicks
      ? `<div class="sleep-bar-ticks">
          <span>🌅 18:00</span>
          <span>✨ 00:00</span>
          <span>🌤 06:00</span>
          <span>☀️ 12:00</span>
        </div>`
      : "";

    return `
      <div class="sleep-bar-wrap">
        <div class="sleep-bar-track" title="发车 ${t.depart_time} → 到达 ${t.arrive_time}（历时 ${fmtDur(t.duration_min)}）">
          <div class="sleep-bar-fill ${isNightish ? "" : "daytime"}" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;"></div>
        </div>
        ${ticksHtml}
      </div>
    `;
  }

  // =========================================================================
  // Data Loading
  // =========================================================================
  async function loadCoreAssets() {
    const [indexRes, coordsRes, geoRes] = await Promise.all([
      fetch("data/city_index.json").then((r) => r.json()),
      fetch("data/city_coords.json").then((r) => r.json()),
      fetch("assets/china-geo.json").then((r) => r.json()).catch(() => null)
    ]);

    state.cityIndex = indexRes;
    state.cityCoords = coordsRes;
    for (const item of indexRes) {
      state.telecodeMap[item.city] = item.telecode;
    }

    mapInstance.setGeoData(geoRes, coordsRes, indexRes);
    renderOriginPopover();
    await switchOriginCity(state.originCity);
  }

  async function ensureCityData(city) {
    if (state.cityCache[city]) return state.cityCache[city];
    const url = `data/cities/${encodeURIComponent(city)}.json`;
    const data = await fetch(url).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    state.cityCache[city] = data;
    return data;
  }

  async function ensureOvernightGraph() {
    if (state.overnightGraph) return state.overnightGraph;
    const data = await fetch("data/overnight_graph.json").then((r) => r.json());
    state.overnightGraph = data;

    // Populate datalist for must-visit city autocomplete
    const dl = document.getElementById("graphCityDatalist");
    if (dl && dl.children.length === 0) {
      const cities = Object.keys(data).sort((a, b) => a.localeCompare(b, "zh-CN"));
      dl.innerHTML = cities.map((c) => `<option value="${c}"></option>`).join("");
    }
    return data;
  }

  async function switchOriginCity(city) {
    state.originCity = city;
    state.selectedDest = null;
    closeDrawer();

    document.getElementById("originCityLabel").textContent = city;
    document.getElementById("originCodeLabel").textContent = state.telecodeMap[city] || "---";
    document.getElementById("loopOriginName").textContent = city;
    document.getElementById("originPopover").classList.add("hidden");

    // Highlight hot chip
    document.querySelectorAll(".hot-chip").forEach((el) => {
      el.classList.toggle("active", el.dataset.city === city);
    });

    if (state.mode === "loop") {
      await runLoopPlanning();
      return;
    }

    document.getElementById("storySubline").textContent = `正在翻开 ${city} 的卧铺手账...`;
    try {
      state.currentCityData = await ensureCityData(city);
      applyFiltersAndRender();
    } catch (err) {
      document.getElementById("destCardList").innerHTML = `
        <div class="empty-state">
          <div class="empty-state-ico">🚂</div>
          未能读取 <strong>${city}</strong> 的车次数据，请确认通过本地静态服务器打开页面。
        </div>`;
    }
  }

  // =========================================================================
  // Direct Mode Filtering & Rendering
  // =========================================================================
  function applyFiltersAndRender() {
    const data = state.currentCityData;
    if (!data) return;

    const q = state.searchQuery.trim().toLowerCase();
    const budgetCap = state.maxBudget >= 850 ? Infinity : state.maxBudget;

    // Calculate late-night expansion hint
    let stdCount = 0;
    let relaxedCount = 0;
    for (const d of data.destinations) {
      if (d.has_overnight_ideal) stdCount++;
      if (d.has_overnight_ideal || d.trains.some(isRelaxedOvernight)) relaxedCount++;
    }
    const extraCount = relaxedCount - stdCount;
    const hintEl = document.getElementById("lateNightHint");
    hintEl.textContent = extraCount > 0 ? `(+${extraCount}城)` : "";

    const results = [];
    for (const d of data.destinations) {
      // Mode filter at destination / train level
      let trains = d.trains.slice();

      if (state.mode === "overnight") {
        trains = trains.filter((t) =>
          state.includeLateNight ? (t.is_overnight_ideal || isRelaxedOvernight(t)) : t.is_overnight_ideal
        );
      } else if (state.mode === "weekend") {
        if (!d.has_weekend_roundtrip) continue;
        const ovTrains = trains.filter((t) =>
          state.includeLateNight ? (t.is_overnight_ideal || isRelaxedOvernight(t)) : t.is_overnight_ideal
        );
        if (ovTrains.length) trains = ovTrains;
      } else if (state.mode === "epic") {
        trains = trains.filter((t) => t.duration_min >= 1440);
      }

      // Filter <5h short trips
      if (state.filterShort && state.mode !== "epic") {
        trains = trains.filter((t) => t.duration_min >= 300);
      }

      // Train type filter
      if (state.trainType === "znv") {
        trains = trains.filter(isTrainZNV);
      } else if (state.trainType === "d") {
        trains = trains.filter(isTrainD);
      }

      if (trains.length === 0) continue;

      // Search filter (city or train code)
      if (q) {
        const matchCity = d.to_city.toLowerCase().includes(q);
        const matchCode = trains.some((t) => (t.display_code || t.train_code).toLowerCase().includes(q));
        if (!matchCity && !matchCode) continue;
      }

      // Price calculation
      let bestRealPrice = Infinity;
      let bestEstPrice = Infinity;
      let minDur = Infinity;
      let maxDur = 0;

      for (const t of trains) {
        const rp = getTrainPrice(t);
        if (rp !== null && rp < bestRealPrice) bestRealPrice = rp;
        const ep = estimatePrice(t);
        if (ep < bestEstPrice) bestEstPrice = ep;
        if (t.duration_min < minDur) minDur = t.duration_min;
        if (t.duration_min > maxDur) maxDur = t.duration_min;
      }

      const effectivePrice = bestRealPrice < Infinity ? bestRealPrice : bestEstPrice;
      if (effectivePrice > budgetCap) continue;

      // Pick best representative train for the card preview
      trains.sort((a, b) => {
        if (a.is_overnight_ideal !== b.is_overnight_ideal) return a.is_overnight_ideal ? -1 : 1;
        return a.duration_min - b.duration_min;
      });

      const famousBonus = window.LoopPlanner.FAMOUS_CITIES.has(d.to_city) ? 20 : 0;
      const recScore =
        famousBonus +
        (d.has_weekend_roundtrip ? 16 : 0) +
        (d.has_overnight_ideal ? 12 : 0) +
        Math.min(12, trains.length * 1.5) -
        minDur / 180;

      results.push({
        ...d,
        filteredTrains: trains,
        bestTrain: trains[0],
        bestPrice: bestRealPrice < Infinity ? bestRealPrice : null,
        effectivePrice,
        isRealPrice: bestRealPrice < Infinity,
        minDurationMin: minDur,
        maxDurationMin: maxDur,
        recScore
      });
    }

    // Sort
    if (state.sortBy === "price") {
      results.sort((a, b) => a.effectivePrice - b.effectivePrice);
    } else if (state.sortBy === "duration") {
      results.sort((a, b) => a.minDurationMin - b.minDurationMin);
    } else {
      results.sort((a, b) => b.recScore - a.recScore);
    }

    state.filteredDestinations = results;
    updateStoryBanner(results.length);
    renderDestCards(results);
    mapInstance.setDirectData(state.originCity, results);
  }

  function updateStoryBanner(count) {
    const headline = document.getElementById("storyHeadline");
    const subline = document.getElementById("storySubline");
    const city = state.originCity;

    if (state.mode === "overnight") {
      headline.innerHTML = `从 <strong>${city}</strong> 睡一觉，可达 <strong class="accent-num">${count}</strong> 城`;
      subline.textContent = state.includeLateNight
        ? "已含凌晨深夜车（17:00–01:00 发车）"
        : "18:00–23:59 发车 · 次日 05:30–11:30 到达 · 省 1 晚酒店";
    } else if (state.mode === "weekend") {
      headline.innerHTML = `<strong>${city}</strong> 周末双向卧铺 · <strong class="accent-num">${count}</strong> 城`;
      subline.textContent = "周五晚睡过去 · 周日晚睡回来 · 周一早到家";
    } else if (state.mode === "epic") {
      headline.innerHTML = `<strong>${city}</strong> 24h+ 史诗长线 · <strong class="accent-num">${count}</strong> 城`;
      subline.textContent = "横跨山河的慢火车风景线";
    } else {
      headline.innerHTML = `<strong>${city}</strong> 卧铺直达 · <strong class="accent-num">${count}</strong> 城`;
      subline.textContent = "已聚合两地全部同城车站 · 点卡片看详情";
    }

    // Update active filter indicator dot
    const hasCustomFilter =
      state.trainType !== "all" ||
      state.maxBudget < 850 ||
      state.includeLateNight ||
      !state.filterShort;
    document.getElementById("activeFilterBadge").classList.toggle("hidden", !hasCustomFilter);
  }

  function renderDestCards(list) {
    const container = document.getElementById("destCardList");
    if (!list.length) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-ico">🍃</div>
          没有匹配的城市。<br/>点右上角「筛选」调高预算或打开含凌晨车试试。
        </div>`;
      return;
    }

    const html = list.map((d) => {
      const bt = d.bestTrain;
      const code = bt.display_code || bt.train_code;
      const spanHtml = bt.day_span > 0 ? `<span class="day-span-sup">+${bt.day_span}</span>` : "";

      // Show at most 1 clean high-signal badge per card
      let singleBadge = "";
      if (d.has_weekend_roundtrip) {
        singleBadge = `<span class="pill pill-red">周末往返</span>`;
      } else if (d.maxDurationMin >= 1440) {
        singleBadge = `<span class="pill pill-blue">24h+</span>`;
      } else if (d.has_sleeper_d && !d.has_sleeper_znv) {
        singleBadge = `<span class="pill pill-blue">动卧</span>`;
      }

      const priceHtml = d.isRealPrice
        ? `<div class="card-price">¥${d.bestPrice}</div>`
        : `<div class="card-price card-price-est">约¥${d.effectivePrice}</div>`;

      const isSel = state.selectedDest && state.selectedDest.to_city === d.to_city;

      return `
        <article class="dest-card ${isSel ? "selected" : ""}" data-city="${d.to_city}" role="listitem">
          <div class="card-top">
            <div class="card-city-wrap">
              <span class="card-city-name">${d.to_city}</span>
              ${singleBadge}
            </div>
            ${priceHtml}
          </div>
          <div class="train-preview-row">
            <span><span class="train-code-tag">${code}</span> · 共${d.filteredTrains.length}趟</span>
            <span class="train-times">${bt.depart_time} → ${bt.arrive_time}${spanHtml} · ${fmtDur(bt.duration_min)}</span>
          </div>
          ${renderSleepBarHtml(bt, false)}
        </article>
      `;
    }).join("");

    container.innerHTML = html;

    // Bind hover & click
    container.querySelectorAll(".dest-card").forEach((el) => {
      const city = el.dataset.city;
      const destObj = list.find((x) => x.to_city === city);
      el.addEventListener("mouseenter", () => mapInstance.setHoveredCity(city));
      el.addEventListener("mouseleave", () => mapInstance.setHoveredCity(null));
      el.addEventListener("click", () => openDestDrawer(destObj));
    });
  }

  // =========================================================================
  // Slide-over Ticket Detail Drawer (Supports Outbound & Return Tickets!)
  // =========================================================================
  function filterTrainsForCurrentMode(rawTrains) {
    let trains = (rawTrains || []).slice();
    if (state.mode === "overnight" || state.mode === "weekend") {
      const ov = trains.filter((t) =>
        state.includeLateNight ? (t.is_overnight_ideal || isRelaxedOvernight(t)) : t.is_overnight_ideal
      );
      if (ov.length || state.mode === "overnight") trains = ov;
    } else if (state.mode === "epic") {
      trains = trains.filter((t) => t.duration_min >= 1440);
    }
    if (state.filterShort && state.mode !== "epic") {
      trains = trains.filter((t) => t.duration_min >= 300);
    }
    if (state.trainType === "znv") trains = trains.filter(isTrainZNV);
    else if (state.trainType === "d") trains = trains.filter(isTrainD);

    trains.sort((a, b) => {
      if (a.is_overnight_ideal !== b.is_overnight_ideal) return a.is_overnight_ideal ? -1 : 1;
      return a.duration_min - b.duration_min;
    });
    return trains;
  }

  function renderDrawerContent() {
    const destObj = state.selectedDest;
    if (!destObj) return;

    const isReturn = state.drawerDir === "return";
    const fromCity = isReturn ? destObj.to_city : state.originCity;
    const toCity = isReturn ? state.originCity : destObj.to_city;
    const fromCode = isReturn ? destObj.to_telecode : state.currentCityData?.source_telecode;
    const toCode = isReturn ? state.currentCityData?.source_telecode : destObj.to_telecode;
    const queryDate = isReturn ? addDays(state.travelDate, 2) : state.travelDate;

    document.getElementById("drawerFromCity").textContent = fromCity;
    document.getElementById("drawerToCity").textContent = toCity;
    document.getElementById("drawerArrow").textContent = isReturn ? "⟵" : "⟶";

    document.querySelectorAll("#drawerDirTabs .drawer-dir-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.dir === state.drawerDir);
    });

    const link12306 = build12306Url(fromCity, fromCode, toCity, toCode, queryDate);
    const btn12306 = document.getElementById("drawer12306Btn");
    btn12306.href = link12306;
    btn12306.textContent = isReturn ? "🎫 12306 查返程余票" : "🎫 12306 查去程余票";

    document.getElementById("drawerPriceNote").textContent = isReturn
      ? `返程日：${queryDate}（出发+2天 · 周日晚返程）`
      : `去程日：${queryDate}（${fromCode || ""}→${toCode || ""}）`;

    const listEl = document.getElementById("drawerTrainList");

    if (isReturn && state.drawerReturnData === "loading") {
      document.getElementById("drawerMeta").textContent = `正在读取 ${destObj.to_city} → ${state.originCity} 返程车次...`;
      listEl.innerHTML = `<div class="empty-state">正在读取返程车次数据...</div>`;
      return;
    }

    const trains = isReturn
      ? (state.drawerReturnData && state.drawerReturnData.filteredTrains) || []
      : destObj.filteredTrains;

    const totalRaw = isReturn
      ? (state.drawerReturnData && state.drawerReturnData.dest ? state.drawerReturnData.dest.trains.length : 0)
      : destObj.trains.length;

    if (!trains.length) {
      document.getElementById("drawerMeta").textContent = `${fromCity} → ${toCity} · 暂无直达卧铺车次`;
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-ico">🚂</div>
          ${fromCity} ⟶ ${toCity} 当前暂无直达卧铺。<br/>
          可以点右上角 <strong>「设为出发地」</strong> 看看从 ${destObj.to_city} 出发能睡去哪！
        </div>`;
      return;
    }

    let minReal = Infinity;
    let minEst = Infinity;
    for (const t of trains) {
      const rp = getTrainPrice(t);
      if (rp !== null && rp < minReal) minReal = rp;
      const ep = estimatePrice(t);
      if (ep < minEst) minEst = ep;
    }
    const priceDesc = minReal < Infinity ? `硬卧 ¥${minReal} 起` : `参考约 ¥${minEst} 起`;
    document.getElementById("drawerMeta").textContent =
      `当前 ${trains.length} 趟 / 共 ${totalRaw} 趟 · ${priceDesc}`;

    listEl.innerHTML = trains.map((t) => {
      const code = t.display_code || t.train_code;
      const spanTxt = t.day_span > 0 ? `+${t.day_span}天` : "当日";
      const seats = [];
      if (t.yw_price) seats.push(`<span class="seat-chip">硬卧 <strong>¥${t.yw_price}</strong></span>`);
      if (t.rw_price) seats.push(`<span class="seat-chip">软卧 <strong>¥${t.rw_price}</strong></span>`);
      if (t.srrb_price) seats.push(`<span class="seat-chip">动卧 <strong>¥${t.srrb_price}</strong></span>`);
      if (t.yz_price) seats.push(`<span class="seat-chip">硬座 ¥${t.yz_price}</span>`);
      if (!seats.length) {
        seats.push(`<span class="seat-chip">预估卧铺 <strong>约¥${estimatePrice(t)}</strong></span>`);
      }

      return `
        <div class="train-ticket-item ${t.is_overnight_ideal ? "ideal" : ""}">
          <div class="ticket-head">
            <div class="ticket-code-group">
              <span class="ticket-code">${code}</span>
              <span class="pill ${isTrainD(t) ? "pill-blue" : "pill-green"}">${t.category}</span>
              ${t.is_overnight_ideal ? `<span class="pill pill-amber">睡一觉到</span>` : ""}
            </div>
            <span class="pill pill-red">${spanTxt}</span>
          </div>
          <div class="ticket-time-grid">
            <div class="time-col">
              <div class="t-val">${t.depart_time}</div>
              <div class="t-station">${t.from_station}</div>
            </div>
            <div class="dur-col">
              <div>${fmtDur(t.duration_min)}</div>
              <div class="dur-line"></div>
            </div>
            <div class="time-col right">
              <div class="t-val">${t.arrive_time}</div>
              <div class="t-station">${t.to_station}</div>
            </div>
          </div>
          ${renderSleepBarHtml(t, true)}
          <div class="ticket-prices">
            <div class="seat-chips">${seats.join("")}</div>
            <a class="ghost-mini-btn" href="${link12306}" target="_blank" rel="noopener noreferrer">12306 查票 ↗</a>
          </div>
        </div>
      `;
    }).join("");
  }

  async function openDestDrawer(destObj) {
    if (!destObj) return;
    state.selectedDest = destObj;
    state.drawerDir = "outbound";
    state.drawerReturnData = "loading";
    mapInstance.setSelectedCity(destObj.to_city);

    document.querySelectorAll(".dest-card").forEach((el) => {
      el.classList.toggle("selected", el.dataset.city === destObj.to_city);
    });

    document.getElementById("outboundCountTag").textContent = `(${destObj.filteredTrains.length}趟)`;
    document.getElementById("returnCountTag").textContent = `(读取中...)`;

    const drawer = document.getElementById("detailDrawer");
    drawer.classList.remove("hidden");
    renderDrawerContent();

    // Load real return trains from data/cities/{to_city}.json
    const targetCity = destObj.to_city;
    const originCity = state.originCity;
    try {
      const returnCityJson = await ensureCityData(targetCity);
      // Guard against user switching cities before fetch finished
      if (!state.selectedDest || state.selectedDest.to_city !== targetCity) return;
      const revDest = (returnCityJson.destinations || []).find((d) => d.to_city === originCity) || null;
      const revTrains = revDest ? filterTrainsForCurrentMode(revDest.trains) : [];
      state.drawerReturnData = { dest: revDest, filteredTrains: revTrains };
      document.getElementById("returnCountTag").textContent = `(${revTrains.length}趟)`;
      if (state.drawerDir === "return") {
        renderDrawerContent();
      }
    } catch {
      if (!state.selectedDest || state.selectedDest.to_city !== targetCity) return;
      state.drawerReturnData = { dest: null, filteredTrains: [] };
      document.getElementById("returnCountTag").textContent = `(0趟)`;
      if (state.drawerDir === "return") {
        renderDrawerContent();
      }
    }
  }

  function closeDrawer() {
    document.getElementById("detailDrawer").classList.add("hidden");
    state.selectedDest = null;
    if (mapInstance) mapInstance.setSelectedCity(null);
    document.querySelectorAll(".dest-card.selected").forEach((el) => el.classList.remove("selected"));
  }

  // =========================================================================
  // Multi-Day Loop Planner Mode
  // =========================================================================
  async function runLoopPlanning() {
    const container = document.getElementById("loopItineraryContainer");
    const tabsEl = document.getElementById("loopCandidateTabs");
    container.innerHTML = `<div class="empty-state"><div class="empty-state-ico">🧭</div>正在 6,419 条夕发朝至夜车网络中为您串起闭环...</div>`;
    tabsEl.innerHTML = "";

    const graph = await ensureOvernightGraph();
    if (!graph[state.originCity]) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-ico">🌙</div>
          <strong>${state.originCity}</strong> 暂无标准夕发朝至闭环出边。<br/>
          建议在左上角切换至附近的铁路大枢纽（如 南京 / 武汉 / 西安 / 北京 / 郑州 / 广州）体验多日卧铺大环线！
        </div>`;
      mapInstance.setLoopData(state.originCity, null);
      return;
    }

    const loops = window.LoopPlanner.planLoops({
      origin: state.originCity,
      stops: state.loopStops,
      direction: state.loopDir,
      mustVisit: state.loopMustVisit,
      seed: state.loopSeed,
      graph,
      coords: state.cityCoords,
      limit: 5
    });

    state.loopCandidates = loops;
    state.activeLoopIndex = 0;

    if (!loops.length) {
      const mustTip = state.loopMustVisit
        ? `从 <strong>${state.originCity}</strong> 出发经 <strong>${state.loopMustVisit}</strong> 的 ${state.loopStops} 城夕发朝至闭环暂未连通，试试调整天数（如 5天·4城）或清除必去城市。`
        : `当前条件下未找到可行闭环，试试调整游玩天数或方向偏好。`;
      container.innerHTML = `<div class="empty-state"><div class="empty-state-ico">🗺️</div>${mustTip}</div>`;
      mapInstance.setLoopData(state.originCity, null);
      return;
    }

    renderLoopTabs();
    renderActiveLoop();
  }

  function renderLoopTabs() {
    const tabsEl = document.getElementById("loopCandidateTabs");
    tabsEl.innerHTML = state.loopCandidates.map((lp, idx) => `
      <button class="loop-tab-btn ${idx === state.activeLoopIndex ? "active" : ""}" data-idx="${idx}" type="button">
        方案 ${idx + 1} · ¥${lp.totalPrice}
      </button>
    `).join("");

    tabsEl.querySelectorAll(".loop-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeLoopIndex = Number(btn.dataset.idx);
        renderLoopTabs();
        renderActiveLoop();
      });
    });
  }

  function renderActiveLoop() {
    const loop = state.loopCandidates[state.activeLoopIndex];
    const container = document.getElementById("loopItineraryContainer");
    if (!loop) return;

    mapInstance.setLoopData(state.originCity, loop);

    const firstLeg = loop.legs[0];
    const firstLegUrl = build12306Url(
      firstLeg.from,
      state.telecodeMap[firstLeg.from],
      firstLeg.to,
      state.telecodeMap[firstLeg.to],
      state.travelDate
    );

    let dayOffset = 0;

    const shortDate = (ds) => ds.slice(5).replace("-", "/");
    const stationHint = (city, station) => (station && station !== city ? ` (${station})` : "");

    let timelineHtml = `
      <div class="tl-node tl-node-origin">
        <span class="tl-dot tl-dot-origin"></span>
        <div class="tl-node-body">
          <div class="tl-city-row">
            <strong class="tl-city">${state.originCity}</strong>
            <span class="tl-date">${shortDate(state.travelDate)} 晚出发</span>
          </div>
        </div>
      </div>
    `;

    loop.legs.forEach((leg, i) => {
      const e = leg.edge;
      const legDate = addDays(state.travelDate, dayOffset);
      const url = build12306Url(
        leg.from,
        state.telecodeMap[leg.from],
        leg.to,
        state.telecodeMap[leg.to],
        legDate
      );
      const isReturn = i === loop.legs.length - 1;
      const depSt = stationHint(leg.from, e.fs);
      const arrSt = stationHint(leg.to, e.ts);
      const stNote = depSt || arrSt ? `${e.fs}→${e.ts} · ` : "";

      // Level 2: Quiet Night-Train Rail Connector
      timelineHtml += `
        <div class="tl-leg" data-leg="${i}">
          <div class="tl-leg-main">
            <span class="tl-train-code">${e.c}</span>
            <span class="tl-train-time">${e.dep}–${e.arr}</span>
            <span class="tl-train-dur">${fmtDur(e.dur)}</span>
            <span class="tl-train-price">¥${Math.round(e.p)}</span>
          </div>
          <div class="tl-leg-sub">
            <span>${stNote}${e.cat === "D" ? "动卧" : "硬卧"} · ${shortDate(legDate)}晚</span>
            <a class="tl-ticket-link" href="${url}" target="_blank" rel="noopener noreferrer">查票 ↗</a>
          </div>
        </div>
      `;

      dayOffset += 1;

      if (!isReturn) {
        const stayCity = leg.to;
        const stayDate = addDays(state.travelDate, dayOffset);
        const isPinned = state.loopMustVisit === stayCity;

        // Level 1: Primary City Node
        timelineHtml += `
          <div class="tl-node">
            <span class="tl-dot">${i + 1}</span>
            <div class="tl-node-body">
              <div class="tl-city-row">
                <div class="tl-city-left">
                  <strong class="tl-city">${stayCity}</strong>
                  <span class="tl-date">${shortDate(stayDate)} 游玩</span>
                </div>
                <button class="pin-must-btn ${isPinned ? "pinned" : ""}" data-pin="${stayCity}" type="button">
                  ${isPinned ? "已锁必去" : "设为必去"}
                </button>
              </div>
            </div>
          </div>
        `;
      } else {
        const homeDate = addDays(state.travelDate, dayOffset);
        timelineHtml += `
          <div class="tl-node tl-node-end">
            <span class="tl-dot tl-dot-origin"></span>
            <div class="tl-node-body">
              <div class="tl-city-row">
                <strong class="tl-city">${state.originCity}</strong>
                <span class="tl-date">${shortDate(homeDate)} 早回到起点</span>
              </div>
            </div>
          </div>
        `;
      }
    });

    container.innerHTML = `
      <div class="loop-summary-bar">
        <div class="loop-kpi-row">
          <div class="loop-kpi-price">¥${loop.totalPrice}</div>
          <div class="loop-kpi-meta">${loop.cities.length} 城 · ${loop.legs.length} 程夕发朝至卧铺</div>
        </div>
        <div class="loop-cta-row">
          <a class="btn-12306" style="flex:1" href="${firstLegUrl}" target="_blank" rel="noopener noreferrer">
            查第 1 程 (${firstLeg.from}→${firstLeg.to})
          </a>
          <button id="exportPostcardBtn" class="btn-secondary" type="button">明信片</button>
        </div>
      </div>
      <div class="loop-timeline">
        ${timelineHtml}
      </div>
    `;

    // Hover linkage: hovering a train leg in the timeline highlights that leg on the map
    container.querySelectorAll(".tl-leg").forEach((el) => {
      const idx = Number(el.dataset.leg);
      el.addEventListener("mouseenter", () => mapInstance.setHoveredLeg(idx));
      el.addEventListener("mouseleave", () => mapInstance.setHoveredLeg(-1));
    });

    // Pin must-visit city button
    container.querySelectorAll(".pin-must-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const city = btn.dataset.pin;
        state.loopMustVisit = state.loopMustVisit === city ? "" : city;
        document.getElementById("mustVisitInput").value = state.loopMustVisit;
        document.getElementById("clearMustVisitBtn").classList.toggle("hidden", !state.loopMustVisit);
        state.loopSeed += 1;
        runLoopPlanning();
      });
    });

    // Export postcard button
    const expBtn = document.getElementById("exportPostcardBtn");
    if (expBtn) {
      expBtn.addEventListener("click", () => openPostcardModal(loop));
    }
  }

  function openPostcardModal(loop) {
    const modal = document.getElementById("postcardModal");
    const canvas = document.getElementById("postcardCanvas");
    window.PostcardExport.renderLoopPostcard(
      canvas,
      loop,
      state.originCity,
      state.travelDate,
      state.cityCoords
    );
    modal.classList.remove("hidden");
  }

  // =========================================================================
  // Origin City Popover
  // =========================================================================
  function renderOriginPopover(filterText = "") {
    const hotEl = document.getElementById("hotOriginChips");
    if (hotEl.children.length === 0) {
      hotEl.innerHTML = HOT_HUBS.map((c) =>
        `<button class="hot-chip ${c === state.originCity ? "active" : ""}" data-city="${c}" type="button">${c}</button>`
      ).join("");
      hotEl.querySelectorAll(".hot-chip").forEach((btn) => {
        btn.addEventListener("click", () => switchOriginCity(btn.dataset.city));
      });
    }

    const q = filterText.trim().toLowerCase();
    const matched = state.cityIndex.filter((item) =>
      !q || item.city.toLowerCase().includes(q) || item.telecode.toLowerCase().includes(q)
    );

    document.getElementById("originCountBadge").textContent = `${matched.length} 城`;
    const listEl = document.getElementById("originCityList");
    listEl.innerHTML = matched.slice(0, 80).map((item) => `
      <button class="origin-item" data-city="${item.city}" type="button">
        <span><strong>${item.city}</strong> <small style="color:var(--ink-muted)">${item.telecode}</small></span>
        <span class="origin-item-meta">直达 ${item.destination_count} · 夜车 ${item.overnight_destination_count}</span>
      </button>
    `).join("");

    listEl.querySelectorAll(".origin-item").forEach((btn) => {
      btn.addEventListener("click", () => switchOriginCity(btn.dataset.city));
    });
  }

  // =========================================================================
  // Event Binding & Boot
  // =========================================================================
  function bindUI() {
    // Date input
    const dateInput = document.getElementById("travelDateInput");
    dateInput.value = state.travelDate;
    dateInput.addEventListener("change", (e) => {
      if (e.target.value) {
        state.travelDate = e.target.value;
        if (state.selectedDest) renderDrawerContent();
        if (state.mode === "loop" && state.loopCandidates.length) renderActiveLoop();
      }
    });

    // Theme toggle
    const themeBtn = document.getElementById("themeToggleBtn");
    themeBtn.addEventListener("click", () => {
      state.theme = state.theme === "day" ? "night" : "day";
      document.documentElement.setAttribute("data-theme", state.theme);
      document.getElementById("themeIcon").textContent = state.theme === "day" ? "🌙" : "☀️";
      mapInstance.setTheme(state.theme);
    });

    // Left floating island: side collapse on PC + 3-snap draggable bottom sheet (peek / mid / full) on mobile
    const leftIsland = document.getElementById("leftIsland");
    const collapseBtn = document.getElementById("collapseIslandBtn");
    if (leftIsland && collapseBtn) {
      let sheetSnap = "mid"; // "peek" | "mid" | "full"

      const getSnapHeights = () => {
        const vh = window.innerHeight;
        const topbarEl = document.querySelector(".floating-topbar");
        const topBottom = topbarEl ? topbarEl.getBoundingClientRect().bottom : 96;
        const peekH = 62;
        const midH = Math.round(vh * 0.46);
        const fullH = Math.max(midH + 100, Math.round(vh - topBottom - 10));
        return { peekH, midH, fullH };
      };

      const applySheetSnap = (snap, animate = true) => {
        if (window.innerWidth > 768) {
          leftIsland.style.removeProperty("--sheet-h");
          return;
        }
        sheetSnap = snap;
        const { peekH, midH, fullH } = getSnapHeights();
        const targetH = snap === "peek" ? peekH : snap === "full" ? fullH : midH;
        if (!animate) leftIsland.classList.add("dragging");
        leftIsland.style.setProperty("--sheet-h", `${targetH}px`);
        if (!animate) {
          requestAnimationFrame(() => leftIsland.classList.remove("dragging"));
        }
        // Re-frame map smoothly into the remaining visible middle area
        setTimeout(() => mapInstance.resetView(), 290);
      };

      const updateLayoutMode = () => {
        if (window.innerWidth <= 768) {
          leftIsland.classList.remove("collapsed");
          collapseBtn.textContent = "";
          applySheetSnap(sheetSnap, false);
        } else {
          leftIsland.style.removeProperty("--sheet-h");
          const isCollapsed = leftIsland.classList.contains("collapsed");
          collapseBtn.textContent = isCollapsed ? "›" : "‹";
        }
      };

      updateLayoutMode();
      window.addEventListener("resize", updateLayoutMode);

      // Click on handle: PC toggles left collapse; Mobile cycles peek <-> mid <-> full
      collapseBtn.addEventListener("click", () => {
        if (window.innerWidth > 768) {
          leftIsland.classList.toggle("collapsed");
          updateLayoutMode();
          mapInstance.resetView();
        } else {
          if (sheetSnap === "peek") applySheetSnap("mid");
          else if (sheetSnap === "mid") applySheetSnap("peek");
          else applySheetSnap("mid");
        }
      });

      // Touch & Pointer 1:1 Dragging on handle bar & panel header (mobile)
      let draggingSheet = false;
      let dragStartY = 0;
      let dragStartH = 0;
      let dragLastY = 0;
      let dragLastTime = 0;
      let dragVelocity = 0;

      const startDrag = (clientY) => {
        if (window.innerWidth > 768) return;
        draggingSheet = true;
        dragStartY = clientY;
        dragLastY = clientY;
        dragLastTime = performance.now();
        dragVelocity = 0;
        dragStartH = leftIsland.getBoundingClientRect().height;
        leftIsland.classList.add("dragging");
      };

      const moveDrag = (clientY) => {
        if (!draggingSheet) return;
        const { peekH, fullH } = getSnapHeights();
        const dy = dragStartY - clientY; // dragging UP increases height
        const nextH = Math.max(peekH, Math.min(fullH, dragStartH + dy));
        leftIsland.style.setProperty("--sheet-h", `${Math.round(nextH)}px`);

        const now = performance.now();
        const dt = Math.max(1, now - dragLastTime);
        dragVelocity = (dragLastY - clientY) / dt; // positive = flicking UP
        dragLastY = clientY;
        dragLastTime = now;
      };

      const endDrag = () => {
        if (!draggingSheet) return;
        draggingSheet = false;
        leftIsland.classList.remove("dragging");

        const curH = leftIsland.getBoundingClientRect().height;
        const { peekH, midH, fullH } = getSnapHeights();

        // Fast flick up/down takes priority
        if (dragVelocity > 0.45) {
          applySheetSnap(sheetSnap === "peek" ? "mid" : "full");
          return;
        }
        if (dragVelocity < -0.45) {
          applySheetSnap(sheetSnap === "full" ? "mid" : "peek");
          return;
        }

        // Otherwise snap to nearest detent (peek / mid / full)
        const dPeek = Math.abs(curH - peekH);
        const dMid = Math.abs(curH - midH);
        const dFull = Math.abs(curH - fullH);
        if (dPeek <= dMid && dPeek <= dFull) applySheetSnap("peek");
        else if (dFull <= dMid && dFull <= dPeek) applySheetSnap("full");
        else applySheetSnap("mid");
      };

      const dragZones = [collapseBtn, ...leftIsland.querySelectorAll(".panel-head")];
      dragZones.forEach((zone) => {
        zone.addEventListener("touchstart", (e) => {
          if (e.target.closest("button") && e.target !== collapseBtn) return;
          if (e.touches.length === 1) startDrag(e.touches[0].clientY);
        }, { passive: true });

        zone.addEventListener("touchmove", (e) => {
          if (!draggingSheet) return;
          e.preventDefault();
          moveDrag(e.touches[0].clientY);
        }, { passive: false });

        zone.addEventListener("touchend", endDrag);
        zone.addEventListener("touchcancel", endDrag);
      });

      // Also allow dragging down when list is scrolled to the very top
      [document.getElementById("destCardList"), document.getElementById("loopItineraryContainer")].forEach((listEl) => {
        if (!listEl) return;
        let listStartY = 0;
        listEl.addEventListener("touchstart", (e) => {
          if (window.innerWidth <= 768 && e.touches.length === 1) {
            listStartY = e.touches[0].clientY;
          }
        }, { passive: true });
        listEl.addEventListener("touchmove", (e) => {
          if (window.innerWidth > 768 || e.touches.length !== 1) return;
          const curY = e.touches[0].clientY;
          // Pulling down at top of list -> hand off to sheet drag
          if (!draggingSheet && listEl.scrollTop <= 0 && curY - listStartY > 10) {
            startDrag(curY);
          }
          if (draggingSheet) {
            e.preventDefault();
            moveDrag(curY);
          }
        }, { passive: false });
        listEl.addEventListener("touchend", endDrag);
      });
    }

    // Origin popover toggle
    const originBtn = document.getElementById("originPickerBtn");
    const originPop = document.getElementById("originPopover");
    const originSearch = document.getElementById("originSearchInput");

    originBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      originPop.classList.toggle("hidden");
      if (!originPop.classList.contains("hidden")) {
        originSearch.value = "";
        renderOriginPopover("");
        originSearch.focus();
      }
    });

    originSearch.addEventListener("input", (e) => renderOriginPopover(e.target.value));
    document.addEventListener("click", (e) => {
      if (!originPop.contains(e.target) && !originBtn.contains(e.target)) {
        originPop.classList.add("hidden");
      }
    });

    // 5 Mode Tabs
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", async () => {
        const nextMode = tab.dataset.mode;
        state.mode = nextMode;
        document.querySelectorAll(".mode-tab").forEach((t) => {
          const active = t.dataset.mode === nextMode;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", active ? "true" : "false");
        });

        closeDrawer();
        const isLoop = nextMode === "loop";
        document.getElementById("directView").classList.toggle("hidden", isLoop);
        document.getElementById("loopView").classList.toggle("hidden", !isLoop);

        // Late-night toggle only relevant in overnight / weekend
        document.getElementById("lateNightToggleWrap").style.opacity =
          nextMode === "overnight" || nextMode === "weekend" ? "1" : "0.45";

        if (isLoop) {
          await runLoopPlanning();
        } else {
          if (!state.currentCityData || state.currentCityData.source_city !== state.originCity) {
            state.currentCityData = await ensureCityData(state.originCity);
          }
          applyFiltersAndRender();
        }
      });
    });

    // Collapsible filter drawer toggle
    const toggleFilterBtn = document.getElementById("toggleFilterBtn");
    const filterDrawer = document.getElementById("filterDrawer");
    toggleFilterBtn.addEventListener("click", () => {
      const open = filterDrawer.classList.toggle("hidden") === false;
      toggleFilterBtn.classList.toggle("active", open);
      toggleFilterBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });

    // Direct filters
    document.getElementById("destSearchInput").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      applyFiltersAndRender();
    });

    document.getElementById("sortSelect").addEventListener("change", (e) => {
      state.sortBy = e.target.value;
      applyFiltersAndRender();
    });

    document.querySelectorAll("#trainTypeGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.trainType = btn.dataset.type;
        document.querySelectorAll("#trainTypeGroup .seg-btn").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        applyFiltersAndRender();
      });
    });

    const budgetSlider = document.getElementById("budgetSlider");
    const budgetLabel = document.getElementById("budgetValueLabel");
    budgetSlider.addEventListener("input", (e) => {
      state.maxBudget = Number(e.target.value);
      budgetLabel.textContent = state.maxBudget >= 850 ? "不限" : `≤ ¥${state.maxBudget}`;
      applyFiltersAndRender();
    });

    document.getElementById("includeLateNight").addEventListener("change", (e) => {
      state.includeLateNight = e.target.checked;
      applyFiltersAndRender();
    });

    document.getElementById("filterShort").addEventListener("change", (e) => {
      state.filterShort = e.target.checked;
      applyFiltersAndRender();
    });

    // Random destination button
    document.getElementById("randomDestBtn").addEventListener("click", () => {
      if (!state.filteredDestinations.length) return;
      const pick = state.filteredDestinations[Math.floor(Math.random() * state.filteredDestinations.length)];
      openDestDrawer(pick);
      const card = document.querySelector(`.dest-card[data-city="${pick.to_city}"]`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    // Loop controls
    document.querySelectorAll("#loopDaysGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.loopStops = Number(btn.dataset.stops);
        document.querySelectorAll("#loopDaysGroup .seg-btn").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        runLoopPlanning();
      });
    });

    document.querySelectorAll("#loopDirGroup .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.loopDir = btn.dataset.dir;
        document.querySelectorAll("#loopDirGroup .seg-btn").forEach((b) =>
          b.classList.toggle("active", b === btn)
        );
        runLoopPlanning();
      });
    });

    const mustInput = document.getElementById("mustVisitInput");
    const clearMust = document.getElementById("clearMustVisitBtn");
    mustInput.addEventListener("input", (e) => {
      state.loopMustVisit = e.target.value.trim();
      clearMust.classList.toggle("hidden", !state.loopMustVisit);
    });
    mustInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") runLoopPlanning();
    });
    clearMust.addEventListener("click", () => {
      mustInput.value = "";
      state.loopMustVisit = "";
      clearMust.classList.add("hidden");
      runLoopPlanning();
    });

    document.getElementById("planLoopBtn").addEventListener("click", () => runLoopPlanning());
    document.getElementById("shuffleLoopBtn").addEventListener("click", () => {
      state.loopSeed += 7;
      runLoopPlanning();
    });

    // Map controls
    document.getElementById("mapZoomIn").addEventListener("click", () => mapInstance.zoomBy(1.25));
    document.getElementById("mapZoomOut").addEventListener("click", () => mapInstance.zoomBy(0.8));
    document.getElementById("mapResetView").addEventListener("click", () => mapInstance.resetView());

    // Drawer close, set-as-origin & outbound/return tab switch (event delegation)
    document.getElementById("closeDrawerBtn").addEventListener("click", closeDrawer);
    document.getElementById("drawerSetOriginBtn").addEventListener("click", () => {
      if (state.selectedDest && state.selectedDest.to_city) {
        switchOriginCity(state.selectedDest.to_city);
      }
    });
    const dirTabs = document.getElementById("drawerDirTabs");
    if (dirTabs) {
      dirTabs.addEventListener("click", (e) => {
        const btn = e.target.closest(".drawer-dir-btn");
        if (!btn) return;
        e.stopPropagation();
        state.drawerDir = btn.dataset.dir;
        renderDrawerContent();
      });
    }

    // Postcard modal
    document.getElementById("closePostcardModalBtn").addEventListener("click", () => {
      document.getElementById("postcardModal").classList.add("hidden");
    });
    document.getElementById("postcardModal").addEventListener("click", (e) => {
      if (e.target.id === "postcardModal") {
        document.getElementById("postcardModal").classList.add("hidden");
      }
    });
    document.getElementById("downloadPostcardBtn").addEventListener("click", () => {
      const canvas = document.getElementById("postcardCanvas");
      const a = document.createElement("a");
      a.download = `追火车_${state.originCity}卧铺环线_${state.travelDate}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
    });
  }

  // Boot
  window.addEventListener("DOMContentLoaded", () => {
    mapInstance = new window.WatercolorMap(
      document.getElementById("watercolorMapCanvas"),
      document.getElementById("mapTooltip"),
      {
        onHoverCity(city) {
          document.querySelectorAll(".dest-card.highlighted").forEach((el) =>
            el.classList.remove("highlighted")
          );
          if (city) {
            const card = document.querySelector(`.dest-card[data-city="${city}"]`);
            if (card) card.classList.add("highlighted");
          }
        },
        onDoubleClickCity(hit) {
          if (!hit || !hit.city || hit.city === state.originCity) return;
          // 双击地图上任意城市：直接设为新的出发地
          switchOriginCity(hit.city);
        },
        onSelectCity(hit) {
          if (!hit || hit.isOrigin) return;
          if (hit.dest) {
            openDestDrawer(hit.dest);
            const card = document.querySelector(`.dest-card[data-city="${hit.city}"]`);
            if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
          }
          // In Loop mode, clicking any city pins it as must-visit and replans
          if (state.mode === "loop") {
            state.loopMustVisit = hit.city;
            const mustInput = document.getElementById("mustVisitInput");
            if (mustInput) mustInput.value = hit.city;
            const clr = document.getElementById("clearMustVisitBtn");
            if (clr) clr.classList.remove("hidden");
            runLoopPlanning();
            return;
          }
          // In Direct mode, clicking any background city selects it:
          // check if it has direct trains hidden by current filters, otherwise open clean selected drawer
          const rawDest = state.currentCityData?.destinations?.find((d) => d.to_city === hit.city);
          if (rawDest) {
            const trains = rawDest.trains.slice().sort((a, b) => a.duration_min - b.duration_min);
            openDestDrawer({
              ...rawDest,
              filteredTrains: trains,
              bestTrain: trains[0],
              bestPrice: rawDest.min_sleeper_price || null,
              effectivePrice: rawDest.min_sleeper_price || estimatePrice(trains[0]),
              isRealPrice: !!rawDest.min_sleeper_price
            });
          } else {
            openDestDrawer({
              to_city: hit.city,
              to_telecode: state.telecodeMap[hit.city] || "",
              trains: [],
              filteredTrains: [],
              bestPrice: null,
              effectivePrice: 0,
              isRealPrice: false
            });
          }
        }
      }
    );

    bindUI();
    loadCoreAssets();
  });
})();
