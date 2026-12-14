/**
 * 追火车 · 直达探索与环线规划。城市与环线数据均按需读取。
 */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const all = selector => document.querySelectorAll(selector);
  const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const icon = (name, more = "") => `<svg class="icon ${more}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const mobile = window.WatercolorMap.sheetLayout;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const main = $("mainView");
  const HOT_HUBS = ["南京", "北京", "上海", "广州", "武汉", "西安", "成都", "郑州", "杭州", "沈阳", "重庆", "长沙"];
  const modes = {
    overnight: ["睡一觉，换座城", "睡一觉到", "18:00–23:59 发车，次日 05:30–11:30 到达。"],
    weekend: ["周末去哪里？", "周末往返", "去程和返程都有夕发朝至的卧铺。默认出发两天后返程，可在车次详情调整。"],
    all: ["下一站，去哪里？", "全部直达", "同城各车站合并展示。在筛选中关闭短途过滤，可查看 5 小时以内的车次。"],
    epic: ["坐火车，看山海", "史诗长线", "在火车上度过 24 小时或更久，不用换乘。"],
    loop: ["坐夜车，去旅行", "多日环线"]
  };
  const defaults = {
    trainType: "all", maxBudget: 850, includeLateNight: false, filterShort: true
  };
  const state = {
    theme: "day", mode: "overnight", originCity: "南京", travelDate: upcomingFriday(),
    ...defaults, searchQuery: "", sortBy: "recommend",
    cityIndex: [], cityCoords: {}, extraPoints: null, pendingSaved: false, telecodes: new Map(), cityData: null, graph: null,
    destinations: [], selected: null, direction: "outbound", returnData: null, returnDate: "",
    loopStops: 4, loopDir: "any", loopSeed: 1, loops: [], loopIndex: 0, mustVisit: "",
    saved: []
  };
  let map, toastTimer, loadId = 0, returnId = 0;
  const requests = new Map();

  function formatDate(d) {
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  }

  function upcomingFriday() {
    const date = new Date();
    date.setDate(date.getDate() + ((5 - date.getDay() + 7) % 7 || 7));
    return formatDate(date);
  }

  function addDays(date, n) {
    const d = new Date(date + "T12:00:00");
    d.setDate(d.getDate() + n);
    return formatDate(d);
  }

  function shortDate(value) {
    const d = new Date(value + "T12:00:00");
    return `${d.getMonth() + 1}月${d.getDate()}日 周${"日一二三四五六"[d.getDay()]}`;
  }

  function setDate(value) {
    state.travelDate = value;
    state.returnDate = addDays(value, 2);
    $("travelDateInput").value = value;
    updateDateLabel();
    if (state.mode === "loop") renderLoop();
    else if (state.selected) renderDrawer();
  }

  function updateDateLabel() {
    const date = shortDate(state.travelDate);
    const compact = date.replace("月", "/").replace("日", "");
    const length = state.originCity.length;
    $("journeyCover").classList.toggle("long-origin", length > 5);
    $("originCityLabel").classList.toggle("small", length >= 5);
    $("travelDateLabel").textContent = length > 5 ? compact.split(" ")[0] : length > 2 ? compact : date;
    $("travelDateInput").setAttribute("aria-label", `出发日期，${date}`);
  }

  function fmtDur(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return (h ? h + "小时" : "") + (m ? m + "分" : "");
  }

  function toast(message) {
    clearTimeout(toastTimer);
    $("toast").textContent = message;
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2200);
  }

  function empty(title, tip = "", action = "", label = "") {
    return `<div class="empty-state">${icon("train")}<strong>${title}</strong>${tip}
      ${action ? `<button class="btn soft-btn" data-action="${action}">${label}</button>` : ""}</div>`;
  }

  function active(selector, button) {
    all(selector).forEach(b => {
      const selected = b === button;
      b.classList.toggle("active", selected);
      b.setAttribute("aria-pressed", String(selected));
    });
  }

  // Cover both connecting and reading the response body. Some mobile WebViews
  // do not support aborting fetch, so still bound the promise the UI waits on.
  async function fetchJSON(url, retry) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer;
    try {
      const request = fetch(url, {
        signal: controller ? controller.signal : undefined,
        cache: retry ? "reload" : "default"
      }).then(response => {
        if (!response.ok) throw Object.assign(new Error(`${url}: ${response.status}`), { status: response.status });
        return response.json();
      });
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${url}: 请求超时`));
          if (controller) controller.abort();
        }, 6000);
      });
      return await Promise.race([request, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  function readData(url) {
    if (!requests.has(url)) {
      const request = fetchJSON(url, false).catch(error => {
        if (error.status >= 400 && error.status < 500) throw error;
        return fetchJSON(url, true);
      }).catch(error => {
        requests.delete(url);
        throw error;
      });
      requests.set(url, request);
    }
    return requests.get(url);
  }

  function cityData(city) {
    return readData(`data/cities/${encodeURIComponent(city)}.json`);
  }

  function updateStations() {
    // Additional points extend the map only. The planner uses the original coordinates.
    map.setLocations({ ...state.extraPoints, ...state.cityCoords }, state.cityIndex);
  }

  async function loadCoordinates() {
    const coords = await readData("data/city_coords.json");
    if (state.cityCoords !== coords) {
      state.cityCoords = coords;
      updateStations();
    }
  }

  function loadMapLayers() {
    // Rendering the list does not depend on any of the three map files.
    loadCoordinates().catch(error => console.warn("城市坐标未载入", error));
    readData("assets/station-points.json").then(points => {
      state.extraPoints = points;
      updateStations();
      if (state.pendingSaved) restoreSaved();
    }).catch(error => console.warn("补充站点未载入", error));
    readData("assets/china-geo.json").then(geo => map.setBoundaries(geo)).catch(error => {
      console.warn("底图未载入", error);
    });
  }

  async function loadCoreAssets() {
    $("storyHeadline").textContent = "正在载入城市…";
    $("destCardList").textContent = "";
    $("loopItineraryContainer").innerHTML = empty("正在载入城市…");
    $("shareBtn").disabled = $("randomDestBtn").disabled = true;
    try {
      const index = await readData("data/city_index.json");
      state.cityIndex = index;
      state.telecodes = new Map(index.map(d => [d.city, d.telecode]));
      $("originPickerBtn").disabled = false;
      $("hotOriginChips").innerHTML = HOT_HUBS.map(city =>
        `<button class="hot-chip" data-city="${city}">${city}</button>`).join("");
      restoreSaved();
      loadSelection();
      loadMapLayers();
    } catch (error) {
      console.error(error);
      $("storyHeadline").textContent = "数据未载入";
      const message = empty("暂时无法读取城市", location.protocol === "file:"
        ? "请使用 HTTP 静态服务器打开此页面。" : "请检查网络连接后重试。", "retry", "重新加载");
      $("destCardList").innerHTML = $("loopItineraryContainer").innerHTML = message;
    }
  }

  async function setOrigin(city) {
    if (!state.telecodes.has(city)) return;
    $("originPopover").close();
    if (mobile.matches && main.dataset.snap === "peek") snapTo("mid");
    if (main.classList.contains("is-collapsed")) togglePanel();
    $("originCityLabel").textContent = city;
    $("originPickerBtn").title = `出发城市 · ${city}`;
    $("originPickerBtn").setAttribute("aria-label", `选择出发城市，当前为${city}`);
    state.originCity = city;
    updateDateLabel();
    state.searchQuery = $("destSearchInput").value = "";
    closeDrawer();
    hideFilters();
    await loadSelection();
  }

  async function loadSelection() {
    const id = ++loadId;
    $("shareBtn").disabled = true;
    if (state.mode === "loop") {
      await planLoop(id);
      return;
    }
    state.cityData = null;
    state.destinations = [];
    $("randomDestBtn").disabled = true;
    $("storyHeadline").textContent = "正在查询…";
    $("destCardList").textContent = "";
    try {
      const data = await cityData(state.originCity);
      if (id !== loadId) return;
      state.cityData = data;
      filterAndRender();
    } catch (error) {
      if (id !== loadId) return;
      console.error(error);
      $("storyHeadline").textContent = "数据未载入";
      map.setDirectData(state.originCity, []);
      $("destCardList").innerHTML = empty("暂时无法读取车次", "请稍后再试，或切换出发城市。", "retry", "重新加载");
    }
  }

  function setMode(mode, reload = true) {
    closeDrawer();
    hideFilters();
    showInfo(false);
    state.mode = mode;
    const loop = mode === "loop";
    main.classList.toggle("is-loop", loop);
    $("leftIsland").querySelector(".island-inner").scrollTop = 0;
    active(".mode-tab", document.querySelector(`.mode-tab[data-mode="${mode}"]`));
    $("directView").classList.toggle("hidden", loop);
    $("loopView").classList.toggle("hidden", !loop);
    $("coverTitle").textContent = modes[mode][0];
    $("shareLabel").textContent = loop ? "分享环线" : "分享地图";
    $("lateNightToggleWrap").hidden = !["weekend", "overnight"].includes(mode);
    if (main.classList.contains("is-collapsed")) togglePanel();
    if (mobile.matches) {
      if (loop && innerHeight < 730) snapTo("full");
      else if (main.dataset.snap === "peek") snapTo("mid");
    }
    if (reload && state.cityIndex.length) return loadSelection();
  }

  const codeOf = t => t.display_code || t.train_code;
  const isD = t => t.category === "动卧" || t.train_type === "D";
  const isRegular = t => t.category === "普速卧铺" || ["Z", "N", "V", "T", "K"].includes(t.train_type);
  const realPrice = t => [t.yw_price, t.srrb_price, t.rw_price].find(p => typeof p === "number" && p > 0);
  const estimate = t => Math.max(95, Math.round(t.duration_min * (isD(t) ? .68 : .36) / 5) * 5);
  const priceOf = t => realPrice(t) ?? estimate(t);
  const nightMode = () => state.mode === "overnight" || state.mode === "weekend";

  function isRelaxed(t) {
    const dep = t.depart_time;
    return ((dep >= "17:00" && t.day_span === 1) || (dep <= "01:00" && t.day_span === 0)) &&
      t.arrive_time >= "05:00" && t.arrive_time <= "12:00" && t.duration_min >= 300 && t.duration_min <= 1080;
  }

  function compareTrains(a, b) {
    if (state.sortBy === "duration") return a.duration_min - b.duration_min;
    if (state.sortBy === "recommend" && !!a.is_overnight_ideal !== !!b.is_overnight_ideal) {
      return a.is_overnight_ideal ? -1 : 1;
    }
    // Prefer known fares in the same category, then the shortest train at that fare.
    return Number(!!realPrice(b)) - Number(!!realPrice(a)) || priceOf(a) - priceOf(b) || a.duration_min - b.duration_min;
  }

  function matchingTrains(trains, unfiltered = false) {
    return trains.filter(t => {
      if (unfiltered) return true;
      if (nightMode() && !t.is_overnight_ideal && !(state.includeLateNight && isRelaxed(t))) return false;
      if (state.mode === "epic" && t.duration_min < 1440) return false;
      if (state.filterShort && t.duration_min < 300) return false;
      if (state.trainType === "znv" && !isRegular(t)) return false;
      if (state.trainType === "d" && !isD(t)) return false;
      return state.maxBudget >= 850 || priceOf(t) <= state.maxBudget;
    }).sort(compareTrains);
  }

  function destination(raw, trains) {
    const bestTrain = trains[0];
    const known = trains.map(realPrice).filter(p => p != null);
    const bestPrice = known.length ? Math.min(...known) : null;
    const effectivePrice = bestPrice ?? Math.min(...trains.map(estimate));
    const minDurationMin = Math.min(...trains.map(t => t.duration_min));
    const maxDurationMin = Math.max(...trains.map(t => t.duration_min));
    const recScore = (window.LoopPlanner.FAMOUS_CITIES.has(raw.to_city) ? 20 : 0) +
      (raw.has_weekend_roundtrip ? 16 : 0) + (raw.has_overnight_ideal ? 12 : 0) +
      Math.min(12, trains.length * 1.5) - minDurationMin / 180;
    return { ...raw, filteredTrains: trains, bestTrain, bestPrice, effectivePrice, minDurationMin, maxDurationMin, recScore };
  }

  function filterAndRender() {
    const data = state.cityData;
    if (!data || state.mode === "loop") return;
    if (state.selected) closeDrawer();
    const q = state.searchQuery.trim().toUpperCase();
    const results = [];
    let extra = 0;
    for (const d of data.destinations) {
      if (state.mode === "weekend" && !d.has_weekend_roundtrip) continue;
      if (!d.has_overnight_ideal && d.trains.some(isRelaxed)) extra++;
      let trains = matchingTrains(d.trains);
      if (q && !d.to_city.includes(q)) {
        trains = trains.filter(t => codeOf(t).includes(q) || t.train_code.includes(q));
      }
      if (trains.length) results.push(destination(d, trains));
    }
    const score = d => state.sortBy === "price" ? d.effectivePrice :
      state.sortBy === "duration" ? d.minDurationMin : -d.recScore;
    results.sort((a, b) => score(a) - score(b));
    state.destinations = results;
    const count = results.length;
    $("storyHeadline").innerHTML = `可达 <b>${count}</b> 座城`;
    const rule = state.includeLateNight && nightMode() ? "含凌晨车，放宽至 17:00–次日 01:00 发车，05:00–12:00 到达。" : modes[state.mode][2];
    $("ruleText").textContent = `${rule} 时刻表来自 ${data.train_date}，日期用于查票和行程图。约价按时长估算，实际车次、票价以 12306 为准。`;
    const showExtra = extra && !q && state.trainType === "all" && state.maxBudget === defaults.maxBudget;
    $("lateNightHint").textContent = showExtra ? `+${extra}城` : "";
    $("activeFilterBadge").hidden = !hasFilters();
    $("doneFilterBtn").textContent = `查看 ${count} 座城`;
    $("randomDestBtn").disabled = $("shareBtn").disabled = !count;
    renderCards(results);
    map.setDirectData(state.originCity, results);
  }

  function hasFilters() {
    return state.trainType !== "all" || state.maxBudget < 850 ||
      (nightMode() && state.includeLateNight) || (state.mode === "all" && !state.filterShort);
  }

  function badge(d) {
    if (d.to_city.length > 4) return "";
    if (state.mode === "epic") return '<span class="pill pill-blue">24h+</span>';
    if (d.has_weekend_roundtrip) return '<span class="pill">周末往返</span>';
    if (isD(d.bestTrain)) return '<span class="pill pill-blue">动卧</span>';
    if (d.bestTrain.is_overnight_ideal) return '<span class="pill pill-amber">夕发朝至</span>';
    return "";
  }

  function renderCards(list) {
    const container = $("destCardList");
    container.scrollTop = 0;
    if (!list.length) {
      const filtered = state.trainType !== "all" || state.maxBudget < defaults.maxBudget || state.searchQuery.trim();
      const shortOnly = state.cityData.destinations.every(d => d.trains.every(t => t.duration_min < 300));
      container.innerHTML = filtered
        ? empty("没有符合条件的车次", "换个关键词，或试试放宽筛选条件。", "clear", "清除搜索和筛选")
        : shortOnly
        ? empty("目前只有短途直达车", `从${state.originCity}出发的直达车均不足 5 小时。`, "short", "查看短途车次")
        : empty("暂时没有匹配的目的地", `从${state.originCity}出发，试试其他出行方式。`,
          state.mode === "all" ? "short" : "all", state.mode === "all" ? "包含短途车次" : "查看全部直达");
      return;
    }
    container.innerHTML = list.map((d, i) => {
      const t = d.bestTrain;
      const city = d.to_city;
      const multiple = d.filteredTrains.length > 1;
      const starting = multiple && priceOf(t) === d.effectivePrice && (realPrice(t) || !d.bestPrice);
      const price = starting ? d.effectivePrice : priceOf(t);
      return `<article class="dest-card" data-city="${city}" data-index="${i}" role="listitem">
        <button class="card-main" aria-label="${city}，${codeOf(t)}，${t.depart_time} 出发，${t.day_span ? t.day_span + ' 天后' : '当日'} ${t.arrive_time} 到达，历时 ${fmtDur(t.duration_min)}，${realPrice(t) ? '' : '约'}${price} 元，共 ${d.filteredTrains.length} 趟">
          <span class="card-city-wrap">
            <span class="card-city-name ${city.length > 4 ? "long" : ""}">${city}</span>
            ${badge(d)}
          </span>
          <span class="card-times">${t.depart_time}${icon("arrow", "long-arrow")}${t.arrive_time}${t.day_span ? `<sup class="day-tag">+${t.day_span}</sup>` : ""}</span>
          <span class="card-price">${realPrice(t) ? "" : "<small>约</small>"}<i>¥</i>${price}${starting ? "<small>起</small>" : ""}</span>
          <span class="card-foot">${codeOf(t)} <i></i> ${fmtDur(t.duration_min)} <i></i> 共 ${d.filteredTrains.length} 趟</span>
        </button>
        <button class="round-btn heart-btn" data-save="${city}">${icon("heart")}</button>
      </article>`;
    }).join("") + `<p class="data-note">时刻表 ${state.cityData.train_date} · 票价和余票以 12306 为准</p>`;
    syncHearts();
  }

  function showInfo(show) {
    if (show && mobile.matches && $("directView").clientHeight < 310) snapTo("full");
    $("storySubline").classList.toggle("hidden", !show);
    $("infoBtn").setAttribute("aria-expanded", String(show));
  }

  function hideFilters() {
    $("filterDrawer").classList.add("hidden");
    $("toggleFilterBtn").classList.remove("active");
    $("toggleFilterBtn").setAttribute("aria-expanded", "false");
  }

  function resetFilters(clearSearch = false) {
    Object.assign(state, defaults);
    $("budgetSlider").value = state.maxBudget;
    $("budgetValueLabel").textContent = "不限";
    $("includeLateNight").checked = false;
    $("filterShort").checked = true;
    active("#trainTypeGroup button", document.querySelector('[data-type="all"]'));
    if (clearSearch) state.searchQuery = $("destSearchInput").value = "";
  }

  // The same date and city codes drive both the ticket drawer and the loop itinerary.
  const ticketForm = "https://kyfw.12306.cn/otn/leftTicket/init";
  function ticketURL(from, to, date, fromCode, toCode) {
    const fc = fromCode || state.telecodes.get(from);
    const tc = toCode || state.telecodes.get(to);
    if (!fc || !tc) return ticketForm;
    const start = encodeURIComponent(from) + "," + fc;
    const end = encodeURIComponent(to) + "," + tc;
    return `${ticketForm}?linktypeid=dc&fs=${start}&ts=${end}&date=${date}&flag=N,N,Y`;
  }

  function currentTrip() {
    const back = state.direction === "return";
    const from = back ? state.selected.to_city : state.originCity;
    const to = back ? state.originCity : state.selected.to_city;
    const data = back ? state.returnData : state.selected;
    const date = back ? state.returnDate : state.travelDate;
    const trains = data?.filteredTrains || [];
    const url = ticketURL(from, to, date, back ? state.selected.to_telecode : null, back ? null : state.selected.to_telecode);
    return { back, from, to, date, trains, url, data };
  }

  function trainTicket(t, url) {
    const seats = [["硬卧", t.yw_price], ["软卧", t.rw_price], ["动卧", t.srrb_price], ["硬座", t.yz_price]]
      .filter(([, price]) => price > 0);
    if (!realPrice(t)) seats.unshift(["卧铺约", estimate(t)]);
    const priceTags = seats.map(([name, price]) => `<span>${name} <strong>¥${price}</strong></span>`).join("");
    return `<article class="train-ticket-item">
      <div class="ticket-head"><strong>${codeOf(t)}</strong>
        <span class="pill ${isD(t) ? "pill-blue" : ""}">${t.category}</span>
        ${t.is_overnight_ideal ? '<span class="pill pill-amber">夕发朝至</span>' : ""}
        <small>${t.day_span > 1 ? `+${t.day_span} 天` : t.day_span ? "次日到" : "当日到"}</small>
      </div>
      <div class="ticket-time-grid">
        <div class="time-col"><strong>${t.depart_time}</strong>${t.from_station}</div>
        <div class="dur-col">${fmtDur(t.duration_min)}<div class="dur-line"></div></div>
        <div class="time-col right"><strong>${t.arrive_time}</strong>${t.to_station}</div>
      </div>
      <div class="ticket-prices"><div class="seat-chips">${priceTags}</div>
        <a class="text-btn" href="${url}" target="_blank" rel="noopener noreferrer">查票 ${icon("launch")}</a>
      </div>
    </article>`;
  }

  function renderDrawer() {
    if (!state.selected) return;
    const { back, from, to, date, trains, url, data } = currentTrip();
    const loading = back && !state.returnData;
    $("shareLabel").textContent = trains.length ? "分享行程" : "分享地图";
    $("shareBtn").disabled = !trains.length && !state.destinations.length;
    $("drawerFromCity").textContent = from;
    $("drawerToCity").textContent = to;
    $("routeTitle").classList.toggle("long", from.length + to.length > 8);
    $("drawerSetOriginBtn").textContent = `从${state.selected.to_city}出发`;
    $("drawerSetOriginBtn").hidden = !state.telecodes.has(state.selected.to_city);
    $("drawerPriceNote").textContent = (back ? "返程 " : "去程 ") + shortDate(date);
    $("drawerDateInput").value = date;
    $("drawer12306Btn").href = url;
    $("shareTicketBtn").disabled = !trains.length;
    $("dataNote").textContent = url === ticketForm ? "缺少车站电报码，请在 12306 手动选择车站和日期" :
      `时刻表 ${state.cityData.train_date} · 票价和余票以 12306 为准`;
    $("drawerMeta").textContent = loading ? "正在查找返程…" : !trains.length ? "暂无匹配车次" :
      `${trains.length} 趟车 · 卧铺${data.bestPrice ? "" : "约"} ¥${data.effectivePrice} 起`;
    active(".drawer-dir-btn", document.querySelector(`.drawer-dir-btn[data-dir="${state.direction}"]`));
    const list = $("drawerTrainList");
    list.scrollTop = 0;
    if (loading) list.innerHTML = empty("正在查找返程…");
    else if (data?.error) list.innerHTML = empty("返程数据读取失败", "请检查网络后重试。", "retry-return", "重新加载");
    else if (trains.length) list.innerHTML = trains.map(t => trainTicket(t, url)).join("");
    else if (data?.trains?.length) list.innerHTML = empty("当前条件下没有车次", "可查看这条线路的所有直达车次。", "expand-trains", "查看全部直达");
    else list.innerHTML = empty("暂无直达卧铺", "试试其他城市，或到 12306 查询最新车次。");
  }

  async function loadReturn() {
    const id = ++returnId;
    const target = state.selected.to_city;
    const origin = state.originCity;
    state.returnData = null;
    $("returnCountTag").textContent = "…";
    if (state.direction === "return") renderDrawer();
    try {
      const other = state.telecodes.has(target) ? await cityData(target) : null;
      if (id !== returnId) return;
      const reverse = other?.destinations.find(d => d.to_city === origin);
      const trains = reverse ? matchingTrains(reverse.trains, state.selected.unfiltered) : [];
      state.returnData = trains.length ? destination(reverse, trains) : { ...reverse, filteredTrains: [] };
      $("returnCountTag").textContent = `(${trains.length})`;
    } catch {
      if (id !== returnId) return;
      state.returnData = { error: true };
      $("returnCountTag").textContent = "";
    }
    if (state.direction === "return") renderDrawer();
  }

  function openDrawer(d, scroll = false) {
    if (!d) return;
    hideFilters();
    state.selected = d;
    state.direction = "outbound";
    state.returnDate = addDays(state.travelDate, 2);
    $("outboundCountTag").textContent = `(${d.filteredTrains.length})`;
    $("detailDrawer").classList.remove("hidden");
    $("drawerShade").classList.remove("hidden");
    main.classList.add("has-drawer");
    syncPanelInert();
    all(".dest-card").forEach(el => {
      const selected = el.dataset.city === d.to_city;
      el.classList.remove("highlighted");
      el.classList.toggle("selected", selected);
      if (selected && scroll) el.scrollIntoView({ block: "nearest", behavior: reducedMotion.matches ? "instant" : "smooth" });
    });
    map.setHoveredCity(null);
    map.setSelectedCity(d.to_city);
    renderDrawer();
    syncHearts();
    loadReturn();
    $("closeDrawerBtn").focus({ preventScroll: true });
  }

  function closeDrawer() {
    if (!state.selected) return;
    returnId++;
    const selected = document.querySelector(".dest-card.selected");
    const restoreFocus = $("detailDrawer").contains(document.activeElement);
    $("detailDrawer").classList.add("hidden");
    $("drawerShade").classList.add("hidden");
    main.classList.remove("has-drawer");
    state.selected = null;
    $("shareLabel").textContent = "分享地图";
    $("shareBtn").disabled = !state.destinations.length;
    state.returnData = null;
    syncPanelInert();
    map.setSelectedCity(null);
    selected?.classList.remove("selected");
    if (restoreFocus) (selected?.querySelector(".card-main") || $("originPickerBtn")).focus({ preventScroll: true });
  }

  // Multi-day loops reuse the existing planner and its ranking rules.
  async function planLoop(id = ++loadId) {
    if (state.mode !== "loop" || !state.cityIndex.length) return;
    const view = $("loopItineraryContainer");
    $("shareBtn").disabled = true;
    state.loops = [];
    state.loopIndex = 0;
    state.mustVisit = $("mustVisitInput").value.trim();
    $("loopCandidateTabs").textContent = "";
    view.innerHTML = empty("正在规划卧铺环线…");
    try {
      if (!state.graph) {
        const [graph] = await Promise.all([readData("data/overnight_graph.json"), loadCoordinates()]);
        state.graph = graph;
        const cities = Object.keys(state.graph).sort((a, b) => a.localeCompare(b, "zh-CN"));
        $("graphCityDatalist").innerHTML = cities.map(c => `<option value="${c}"></option>`).join("");
      }
      if (id !== loadId) return;
      const { graph, originCity, loopStops, loopDir, mustVisit, loopSeed, cityCoords } = state;
      if (!owns(graph, originCity)) {
        view.innerHTML = empty("这里暂时没有可选环线", "试试从附近的铁路枢纽出发。", "origin", "切换出发地");
      } else if (mustVisit && (!owns(graph, mustVisit) || mustVisit === originCity)) {
        view.innerHTML = empty("请换一个必去城市", "请选择候选列表中不同于出发地的城市。", "unpin", "清除必去城市");
      } else {
        state.loops = window.LoopPlanner.planLoops({
          origin: originCity, stops: loopStops, direction: loopDir, mustVisit, seed: loopSeed,
          graph, coords: cityCoords, limit: 5
        });
        if (!state.loops.length) {
          view.innerHTML = empty("没有找到可行的环线", "试试调整天数、出行方向或必去城市。",
            mustVisit ? "unpin" : "origin", mustVisit ? "清除必去城市" : "切换出发地");
        }
      }
      if (!state.loops.length) {
        map.setLoopData(originCity, null);
        return;
      }
      $("loopCandidateTabs").innerHTML = state.loops.map((lp, i) =>
        `<button class="loop-tab-btn" data-index="${i}" title="预计 ¥${lp.totalPrice}">方案 ${i + 1}</button>`).join("");
      $("shareBtn").disabled = false;
      renderLoop();
    } catch (err) {
      if (id !== loadId) return;
      console.error(err);
      view.innerHTML = empty("暂时无法规划环线", "请检查网络后重试。", "retry", "重新加载");
      map.setLoopData(state.originCity, null);
    }
  }

  function renderLoop() {
    const loop = state.loops[state.loopIndex];
    if (!loop) return;
    active(".loop-tab-btn", $("loopCandidateTabs").children[state.loopIndex]);
    map.setLoopData(state.originCity, loop);
    const dateAt = i => addDays(state.travelDate, i).slice(5).replace("-", "/");
    const start = state.originCity;
    const endDay = loop.legs.length;
    const home = (i, note) => `<div class="tl-node">
      <span class="tl-dot origin" aria-hidden="true"></span><strong class="tl-city">${start}</strong>
      <span class="tl-date">${dateAt(i)} ${note}</span></div>`;
    const timeline = loop.legs.map(({from, to, edge: e}, i) => {
      const url = ticketURL(from, to, addDays(state.travelDate, i));
      const pinned = state.mustVisit === to;
      const arrival = i === endDay - 1 ? home(endDay, "早回到起点") : `
        <div class="tl-node"><span class="tl-dot">${i + 1}</span>
          <strong class="tl-city">${to}</strong><span class="tl-date">${dateAt(i + 1)} 游玩</span>
          <button class="pin-must-btn ${pinned ? "pinned" : ""}" data-pin="${to}" aria-pressed="${pinned}">
            ${icon("pin")}${pinned ? "已设必去" : "设为必去"}</button>
        </div>`;
      return `<div class="tl-leg" data-leg="${i}"><div class="tl-leg-inner">
        <div class="tl-leg-main">${e.c} <span>${e.dep} – ${e.arr}</span><b>${e.real ? "" : "约 "}¥${e.p}</b></div>
        <div class="tl-leg-sub"><span>${e.fs || from} → ${e.ts || to} · ${e.cat === "D" ? "动卧" : "硬卧"} · ${fmtDur(e.dur)}</span>
          <a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="查第${i + 1}程车票">${url === ticketForm ? "手动选站" : "查票"} ${icon("launch")}</a>
        </div></div></div>${arrival}`;
    }).join("");
    $("loopItineraryContainer").scrollTop = 0;
    $("loopItineraryContainer").innerHTML = `
      <div class="loop-summary">
        <div><div class="card-price"><i>¥</i>${loop.totalPrice}<small>预计总票价</small></div>
        <p>${loop.cities.length} 城 · ${loop.legs.length} 程卧铺</p></div>
        <a class="btn soft-btn" href="${ticketURL(start, loop.legs[0].to, state.travelDate)}" target="_blank" rel="noopener noreferrer">查首程票</a>
        <button class="btn solid-btn" id="exportPostcardBtn" data-action="share">${icon("share")}明信片</button>
      </div>
      <div class="loop-timeline">${home(0, "晚出发")}${timeline}</div>
      <p class="data-note">部分为估算票价，实际车次与票价以 12306 为准</p>`;
    all(".tl-leg").forEach(leg => {
      leg.addEventListener("mouseenter", () => map.setHoveredLeg(Number(leg.dataset.leg)));
      leg.addEventListener("mouseleave", () => map.setHoveredLeg(-1));
    });
  }

  function pinCity(city) {
    $("mustVisitInput").value = state.mustVisit === city ? "" : city;
    state.loopSeed++;
    planLoop();
  }

  // Favorites contain only route identifiers, never a cached fare or date.
  const savedKey = "zhuihuoche.routes.v1";
  function restoreSaved() {
    try {
      const saved = JSON.parse(localStorage.getItem(savedKey) || "[]");
      state.pendingSaved = !state.extraPoints && saved.some(item => !state.telecodes.has(item.to));
      state.saved = saved.filter(item => state.telecodes.has(item.from) &&
        (state.telecodes.has(item.to) || owns(state.extraPoints || {}, item.to)) &&
        owns(modes, item.mode) && item.mode !== "loop");
    } catch { state.saved = []; }
    syncHearts();
  }

  function syncHearts() {
    $("savedDot").hidden = !state.saved.length;
    const saved = new Set(state.saved.filter(item => item.from === state.originCity).map(item => item.to));
    function mark(btn, city) {
      const yes = saved.has(city);
      btn.setAttribute("aria-pressed", String(yes));
      btn.setAttribute("aria-label", `${yes ? "取消收藏" : "收藏"}${state.originCity}到${city}`);
      btn.title = yes ? "取消收藏" : "收藏路线";
    }
    all("[data-save]").forEach(btn => mark(btn, btn.dataset.save));
    if (state.selected) {
      $("drawerFavoriteBtn").hidden = !state.selected.trains.length;
      mark($("drawerFavoriteBtn"), state.selected.to_city);
    }
  }

  function toggleSave(to, from = state.originCity) {
    const index = state.saved.findIndex(d => d.from === from && d.to === to);
    if (index >= 0) state.saved.splice(index, 1);
    else state.saved.unshift({ from, to, mode: state.mode, late: state.includeLateNight });
    try {
      localStorage.setItem(savedKey, JSON.stringify(state.saved));
      if (!$("savedDialog").open) toast(index >= 0 ? "已取消收藏" : "已加入我的收藏");
    } catch { toast("当前浏览器仅能在本次访问中保留收藏"); }
    syncHearts();
    if ($("savedDialog").open) renderSaved();
  }

  function renderSaved() {
    $("savedList").innerHTML = state.saved.length ? state.saved.map(({from, to, mode}, i) => `
      <div class="saved-row" data-index="${i}">
        <button class="saved-main">
          <span><strong>${from} → ${to}</strong><small>${modes[mode][1]} · 查看车次</small></span>
        </button>
        <button class="round-btn heart-btn" aria-label="取消收藏${from}到${to}" aria-pressed="true">${icon("heart")}</button>
      </div>`).join("") : empty("还没有收藏的路线", "在目的地旁点亮爱心，下一次就能在这里找到它。");
  }

  async function openSaved(item) {
    $("savedDialog").close();
    resetFilters(true);
    setMode(item.mode, false);
    state.includeLateNight = $("includeLateNight").checked = !!item.late;
    await setOrigin(item.from);
    if (state.originCity !== item.from || state.mode !== item.mode) return;
    selectMapCity({city: item.to, dest: state.destinations.find(d => d.to_city === item.to)});
  }

  function renderOrigins(filter = "") {
    const q = filter.trim().toUpperCase();
    $("hotOrigins").hidden = !!q;
    const cities = state.cityIndex.filter(item => !q || item.city.includes(q) || item.telecode?.includes(q));
    $("originCountBadge").textContent = `${cities.length} 城`;
    $("originCityList").scrollTop = 0;
    $("originCityList").innerHTML = cities.length ? cities.map(item => `
      <button class="origin-item" data-city="${item.city}">
        <span><strong>${item.city}</strong><small>${item.telecode}</small></span>
        <span class="origin-item-meta">直达 ${item.destination_count} · 夜车 ${item.overnight_destination_count}</span>
      </button>`).join("") : empty("没有找到出发城市", "试试城市名或车站电报码。");
  }

  function openOrigins() {
    $("originSearchInput").value = "";
    all(".hot-chip").forEach(el => el.classList.toggle("active", el.dataset.city === state.originCity));
    renderOrigins();
    $("originPickerBtn").setAttribute("aria-expanded", "true");
    $("originPopover").showModal();
  }

  let posterVersion = 0;
  async function share(ticket = false, trainIndex = 0) {
    const loop = state.mode === "loop" ? state.loops[state.loopIndex] : null;
    const trip = ticket ? currentTrip() : null;
    if (!(trip?.trains.length || loop || state.destinations.length)) return;
    const version = ++posterVersion;
    const modal = $("postcardModal");
    const preview = $("posterPreview");
    const save = $("downloadPostcardBtn");
    const status = $("posterStatus");
    const title = trip ? "卧铺行程单" : loop ? "环线明信片" : "我的旅行地图";
    $("posterTitle").textContent = title;
    status.hidden = false;
    status.textContent = "正在绘制…";
    save.disabled = true;
    preview.hidden = true;
    if (!modal.open) {
      $("posterTrainPicker").hidden = !trip || trip.trains.length < 2;
      $("posterTrain").textContent = "";
      trip?.trains.forEach((t, i) => $("posterTrain").add(new Option(codeOf(t), String(i))));
      modal.showModal();
    }
    try {
      const canvas = $("postcardCanvas");
      const train = trip?.trains[trainIndex];
      await window.PostcardExport.render(canvas, {
        loop, trip, train, map, origin: state.originCity, date: trip?.date || state.travelDate,
        headline: modes[state.mode][0], sort: state.sortBy,
        list: state.destinations, codeOf, realPrice, priceOf, shortDate, addDays, fmtDur
      });
      if (version !== posterVersion || !modal.open) return;
      preview.src = canvas.toDataURL("image/png");
      preview.alt = trip ? `${trip.from}至${trip.to}_${codeOf(train)}卧铺行程单` : `${state.originCity}出发 · ${title}`;
      save.dataset.file = `追火车_${preview.alt}_${trip?.date || state.travelDate}.png`;
      preview.hidden = false;
      status.hidden = true;
      save.disabled = false;
    } catch (error) {
      console.error(error);
      status.textContent = "这次未能生成海报，请关闭后重试。";
    }
  }

  function syncPanelInert() {
    const hidden = mobile.matches ? false : main.classList.contains("is-collapsed");
    const obscured = !!state.selected && matchMedia("(max-width: 1080px)").matches;
    $("leftIsland").inert = obscured;
    $("leftIsland").querySelector(".island-inner").inert = hidden;
    const expanded = mobile.matches ? main.dataset.snap !== "peek" : !hidden;
    $("collapseIslandBtn").setAttribute("aria-expanded", String(expanded));
    const label = mobile.matches && main.dataset.snap === "mid" ? "展开完整列表" : expanded ? "收起列表" : "展开列表";
    $("collapseIslandBtn").setAttribute("aria-label", label);
    $("collapseIslandBtn").title = label;
  }

  function snapTo(snap) {
    main.dataset.snap = snap;
    main.style.removeProperty("--sheet-h");
    main.classList.remove("dragging");
    syncPanelInert();
    map?.resetView();
  }

  function togglePanel() {
    if (mobile.matches) {
      snapTo(main.dataset.snap === "mid" ? "full" : main.dataset.snap === "full" ? "peek" : "mid");
    } else {
      main.classList.toggle("is-collapsed");
      syncPanelInert();
      map.resetView();
    }
  }

  function bindSheet() {
    let drag = null;
    const panel = $("leftIsland");
    const handle = $("collapseIslandBtn");
    const heights = () => {
      const previous = main.dataset.snap;
      const values = {};
      main.classList.add("dragging");
      for (const position of ["peek", "mid", "full"]) {
        main.dataset.snap = position;
        values[position] = panel.offsetHeight;
      }
      main.dataset.snap = previous;
      return values;
    };
    for (const el of [handle, $("journeyCover")]) {
      el.addEventListener("pointerdown", e => {
        if (!mobile.matches || !e.isPrimary || e.button !== 0) return;
        drag = { y: e.clientY, h: panel.offsetHeight, at: performance.now(), pointerId: e.pointerId };
        // Let date and city controls receive a tap. Capture only once a drag starts.
        if (!e.target.closest(".trip-input")) el.setPointerCapture(e.pointerId);
      });
      el.addEventListener("pointermove", e => {
        if (drag?.pointerId !== e.pointerId) return;
        const dy = drag.y - e.clientY;
        if (!drag.targets) {
          if (Math.abs(dy) <= 6) return;
          el.setPointerCapture(e.pointerId);
          drag.targets = heights();
        }
        const height = Math.max(drag.targets.peek, Math.min(drag.h + dy, drag.targets.full));
        main.style.setProperty("--sheet-h", height + "px");
      });
      function stop(e) {
        if (drag?.pointerId !== e.pointerId) return;
        const { targets, y, at } = drag;
        drag = null;
        if (!targets) return;
        if (e.type !== "pointerup") return snapTo(main.dataset.snap);
        const delta = y - e.clientY;
        const velocity = delta / Math.max(performance.now() - at, 1);
        const height = panel.offsetHeight;
        let projected = height + Math.max(-180, Math.min(180, velocity * 160));
        if (main.dataset.snap === "peek" && height < targets.mid) projected = Math.min(projected, targets.mid);
        if (main.dataset.snap === "full" && height > targets.mid) projected = Math.max(projected, targets.mid);
        const nearest = Object.keys(targets).sort((a,b) => Math.abs(projected - targets[a]) - Math.abs(projected - targets[b]))[0];
        snapTo(nearest);
        const suppress = click => { click.preventDefault(); click.stopPropagation(); };
        el.addEventListener("click", suppress, { once: true, capture: true });
        setTimeout(() => el.removeEventListener("click", suppress, true), 0);
      }
      el.addEventListener("pointerup", stop);
      el.addEventListener("pointercancel", stop);
    }
    handle.addEventListener("click", togglePanel);
    // Pulling down past the first result reveals more of the map.
    for (const el of [$("destCardList"), $("loopItineraryContainer")]) {
      let start = null;
      el.addEventListener("touchstart", e => {
        start = mobile.matches && el.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      }, { passive: true });
      el.addEventListener("touchend", e => {
        if (start !== null && el.scrollTop <= 0 && e.changedTouches[0].clientY - start > 70) {
          snapTo(main.dataset.snap === "full" ? "mid" : "peek");
        }
        start = null;
      }, { passive: true });
    }
    window.addEventListener("resize", syncPanelInert);
    const layoutChanged = () => {
      main.classList.remove("is-collapsed");
      snapTo("mid");
    };
    if (mobile.addEventListener) mobile.addEventListener("change", layoutChanged);
    else if (mobile.addListener) mobile.addListener(layoutChanged);
    syncPanelInert();
  }

  let mapClickTimer;
  function selectMapCity(hit, pointerType) {
    if (!hit || hit.city === state.originCity) return;
    if (state.mode === "loop") {
      pinCity(hit.city);
      if (mobile.matches && main.dataset.snap === "peek") snapTo("mid");
      return;
    }
    if (!state.cityData) return;
    // Keep a second mouse click on the map if the drawer opens over this city.
    if (pointerType === "mouse" && !state.selected) {
      main.classList.add("map-selecting");
      clearTimeout(mapClickTimer);
      mapClickTimer = setTimeout(() => main.classList.remove("map-selecting"), 320);
    }
    if (hit.dest) return openDrawer(hit.dest, true);
    const raw = state.cityData.destinations.find(d => d.to_city === hit.city);
    const d = raw ? destination(raw, matchingTrains(raw.trains, true)) :
      { to_city: hit.city, trains: [], filteredTrains: [] };
    openDrawer({ ...d, unfiltered: true });
  }

  function actions(event) {
    const btn = event.target.closest("button");
    if (!btn) return;
    if (btn.hasAttribute("data-close")) btn.closest("dialog").close();
    if (btn.dataset.pin) pinCity(btn.dataset.pin);
    switch (btn.dataset.action) {
      case "clear": resetFilters(true); filterAndRender(); break;
      case "all": setMode("all"); break;
      case "short":
        $("filterShort").checked = state.filterShort = false;
        if (state.mode !== "all") setMode("all");
        else filterAndRender();
        break;
      case "retry": state.cityIndex.length ? loadSelection() : loadCoreAssets(); break;
      case "retry-return": loadReturn(); break;
      case "expand-trains": {
        const data = state.returnData;
        state.returnData = destination(data, matchingTrains(data.trains, true));
        $("returnCountTag").textContent = `(${data.trains.length})`;
        renderDrawer();
        break;
      }
      case "unpin": pinCity(""); break;
      case "origin": openOrigins(); break;
      case "share": share(); break;
    }
  }

  function bindUI() {
    bindSheet();
    setDate(state.travelDate);
    $("originPickerBtn").disabled = true;
    $("travelDateInput").onchange = e => setDate(e.target.value || state.travelDate);
    $("drawerDateInput").onchange = e => {
      if (state.direction === "return") {
        state.returnDate = e.target.value || state.returnDate;
        renderDrawer();
      } else setDate(e.target.value || state.travelDate);
    };
    $("themeToggleBtn").onclick = () => {
      const night = state.theme === "day";
      state.theme = night ? "night" : "day";
      document.documentElement.dataset.theme = state.theme;
      document.querySelector('meta[name="theme-color"]').content = night ? "#14272e" : "#fffdf6";
      $("themeIcon").setAttribute("href", night ? "#i-sun" : "#i-moon");
      const btn = $("themeToggleBtn");
      btn.title = night ? "切换日间模式" : "切换夜间模式";
      btn.setAttribute("aria-label", btn.title);
      map.setTheme(state.theme);
    };
    all(".mode-tab").forEach(btn => btn.onclick = () => {
      if (state.mode !== btn.dataset.mode) setMode(btn.dataset.mode);
      else if (mobile.matches && main.dataset.snap === "peek") snapTo("mid");
    });

    $("originPickerBtn").onclick = openOrigins;
    $("originSearchInput").oninput = e => renderOrigins(e.target.value);
    $("originSearchInput").onkeydown = e => {
      if (e.key === "Enter" && !e.isComposing) $("originCityList").querySelector("button")?.click();
    };
    $("originPopover").onclick = e => {
      const city = e.target.closest("button")?.dataset.city;
      if (city) setOrigin(city);
    };
    $("originPopover").onclose = () => $("originPickerBtn").setAttribute("aria-expanded", "false");
    $("destSearchInput").oninput = e => { state.searchQuery = e.target.value; filterAndRender(); };
    $("destSearchInput").onsearch = () => $("destSearchInput").blur();
    $("infoBtn").onclick = () => showInfo($("storySubline").classList.contains("hidden"));
    $("toggleFilterBtn").onclick = () => {
      if (!$("filterDrawer").classList.contains("hidden")) { hideFilters(); return; }
      if (mobile.matches && $("directView").clientHeight < 350) snapTo("full");
      $("filterDrawer").classList.remove("hidden");
      $("toggleFilterBtn").classList.add("active");
      $("toggleFilterBtn").setAttribute("aria-expanded", "true");
    };
    $("resetFilterBtn").onclick = () => { resetFilters(); filterAndRender(); };
    $("doneFilterBtn").onclick = hideFilters;
    $("budgetSlider").oninput = e => {
      state.maxBudget = Number(e.target.value);
      $("budgetValueLabel").textContent = state.maxBudget >= 850 ? "不限" : `≤ ¥${state.maxBudget}`;
      filterAndRender();
    };
    for (const id of ["includeLateNight", "filterShort"]) {
      $(id).onchange = e => { state[id] = e.target.checked; filterAndRender(); };
    }
    function bindGroup(group, key, prop, update) {
      const selector = "#" + group + " button";
      all(selector).forEach(btn => {
        btn.setAttribute("aria-pressed", String(btn.classList.contains("active")));
        btn.onclick = () => {
          active(selector, btn);
          state[prop] = key === "stops" ? Number(btn.dataset[key]) : btn.dataset[key];
          update();
        };
      });
    }
    bindGroup("sortSelect", "sort", "sortBy", filterAndRender);
    bindGroup("trainTypeGroup", "type", "trainType", filterAndRender);
    bindGroup("loopDaysGroup", "stops", "loopStops", planLoop);
    bindGroup("loopDirGroup", "dir", "loopDir", planLoop);
    $("randomDestBtn").onclick = () => {
      const list = state.destinations.filter(d => d !== state.selected);
      openDrawer(list[Math.floor(Math.random() * list.length)] || state.destinations[0], true);
    };
    const list = $("destCardList");
    list.onclick = e => {
      const card = e.target.closest(".dest-card");
      if (!card) return;
      if (e.target.closest("[data-save]")) toggleSave(card.dataset.city);
      else openDrawer(state.destinations[Number(card.dataset.index)]);
    };
    list.onpointerover = e => {
      if (e.pointerType === "mouse") map.setHoveredCity(e.target.closest(".dest-card")?.dataset.city || null);
    };
    list.onpointerleave = () => map.setHoveredCity(null);
    $("savedBtn").onclick = () => { renderSaved(); $("savedDialog").showModal(); };
    $("savedList").onclick = e => {
      const row = e.target.closest(".saved-row");
      if (!row) return;
      const item = state.saved[Number(row.dataset.index)];
      if (e.target.closest(".heart-btn")) toggleSave(item.to, item.from);
      else openSaved(item);
    };
    $("drawerFavoriteBtn").onclick = () => toggleSave(state.selected.to_city);
    $("closeDrawerBtn").onclick = $("drawerShade").onclick = closeDrawer;
    $("drawerSetOriginBtn").onclick = () => setOrigin(state.selected.to_city);
    $("drawerDirTabs").onclick = e => {
      const btn = e.target.closest("button");
      if (btn) { state.direction = btn.dataset.dir; renderDrawer(); }
    };

    $("planLoopBtn").onclick = () => planLoop();
    $("shuffleLoopBtn").onclick = () => { state.loopSeed += 7; planLoop(); };
    $("mustVisitInput").onkeydown = e => {
      if (e.key === "Enter" && !e.isComposing) { e.target.blur(); planLoop(); }
    };
    $("mustVisitInput").oninput = e => {
      if (!e.target.value && state.mustVisit) planLoop();
    };
    $("loopCandidateTabs").onclick = e => {
      const btn = e.target.closest("button");
      if (btn) { state.loopIndex = Number(btn.dataset.index); renderLoop(); }
    };
    $("mapZoomIn").onclick = () => map.zoomBy(1.28);
    $("mapZoomOut").onclick = () => map.zoomBy(1 / 1.28);
    $("mapResetView").onclick = () => map.resetView();
    $("shareBtn").onclick = () => share(!!state.selected && !!currentTrip().trains.length);
    $("shareTicketBtn").onclick = () => share(true);
    $("posterTrain").onchange = e => share(true, Number(e.target.value));
    $("downloadPostcardBtn").onclick = e => {
      const a = document.createElement("a");
      a.download = e.currentTarget.dataset.file;
      a.href = $("posterPreview").src;
      a.click();
    };
    document.addEventListener("click", actions);
    document.addEventListener("pointerdown", e => {
      if (!e.target.closest("#filterDrawer, #toggleFilterBtn")) hideFilters();
      if (!e.target.closest("#storySubline, #infoBtn")) showInfo(false);
    });
    all("dialog").forEach(el => el.addEventListener("click", e => {
      if (e.target !== el) return;
      const rect = el.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) el.close();
    }));
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (!$("filterDrawer").classList.contains("hidden")) hideFilters();
      else if (state.selected) closeDrawer();
      else if (!$("storySubline").classList.contains("hidden")) showInfo(false);
      else if (mobile.matches && main.dataset.snap === "full") snapTo("mid");
    });
  }

  map = new window.WatercolorMap($("watercolorMapCanvas"), $("mapTooltip"), {
    onHoverCity(city) {
      all(".dest-card.highlighted").forEach(el => el.classList.remove("highlighted"));
      if (city) document.querySelector(`.dest-card[data-city="${CSS.escape(city)}"]`)?.classList.add("highlighted");
    },
    onDoubleClickCity(hit) {
      if (hit?.city && hit.city !== state.originCity) setOrigin(hit.city);
    },
    onBlank: closeDrawer,
    onSelectCity: selectMapCity
  });
  bindUI();
  const initialMode = new URLSearchParams(location.search).get("mode");
  if (owns(modes, initialMode)) {
    setMode(initialMode, false);
    if (mobile.matches && main.dataset.snap === "full") snapTo("peek");
  }
  loadCoreAssets();
})();
