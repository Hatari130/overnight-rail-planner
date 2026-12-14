/**
 * 追火车 · 本地生成 1080 × 1440 旅行图。预览、长按和下载使用同一张 PNG。
 */
(function (global) {
  "use strict";
  const W = 1080, H = 1440;
  const sans = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  const digits = 'Arial, "PingFang SC", "Microsoft YaHei", sans-serif';
  const serif = 'Journal, "Songti SC", STSong, SimSun, serif';
  const ink = "#1b3d35", green = "#17664e", muted = "#52685e", orange = "#d9522b";
  const cream = "#fcfbf6", paper = "#fffef9", line = "#c7cdbd";
  const images = new Map();

  function asset(name) {
    if (!images.has(name)) {
      const image = new Image();
      const promise = new Promise(resolve => {
        image.onload = () => resolve(image);
        image.onerror = () => { images.delete(name); resolve(null); };
      });
      images.set(name, promise);
      if (name === "panorama") {
        // The inline scene includes its print colors. Night mode overrides them only on screen.
        const scene = document.getElementById("railPanorama");
        const svg = new XMLSerializer().serializeToString(scene);
        image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
      } else {
        image.src = "assets/" + name;
      }
    }
    return images.get(name);
  }

  function text(ctx, value, x, y, size, color = ink, weight = 500, align = "left", max = W, family = sans) {
    ctx.font = `${weight} ${size}px ${family}`;
    while (size > 20 && ctx.measureText(value).width > max) {
      ctx.font = `${weight} ${--size}px ${family}`;
    }
    ctx.textBaseline = "middle";
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  }

  function rounded(ctx, x, y, w, h, radius, fill) {
    global.WatercolorMap.roundedPath(ctx, x, y, w, h, radius);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  }

  function rule(ctx, x, y, end, color = line, width = 2, dash = []) {
    ctx.save();
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x,y); ctx.lineTo(end,y);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
  }

  function arrow(ctx, x, y, w, color, stroke = 3) {
    rule(ctx, x, y, x + w, color, stroke);
    ctx.beginPath();
    ctx.moveTo(x + w - Math.min(18,w*.24), y - Math.min(14,w*.16));
    ctx.lineTo(x+w,y);
    ctx.strokeStyle = color;
    ctx.lineWidth = stroke;
    ctx.stroke();
  }

  function brand(ctx, assets, x, y) {
    if (assets.logo) ctx.drawImage(assets.logo, x, y - 25, 50, 50);
    text(ctx, "追火车", x + 61, y, 42, ink, 730, "left", 150, serif);
    ctx.fillStyle = line;
    ctx.fillRect(x + 214, y - 14, 2, 28);
    text(ctx, "卧铺旅行地图", x + 241, y, 25, muted);
  }

  function heading(ctx, data, assets) {
    const sky = ctx.createLinearGradient(240, 0, W, 360);
    sky.addColorStop(0, cream);
    sky.addColorStop(1, "#f6f5eb");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, 360);
    if (assets.hero) ctx.drawImage(assets.hero, W - 640, 40, 640, 320);
    brand(ctx, assets, 47, 64);
    ctx.save();
    if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
    text(ctx, data.headline, 49, 176, 78, "#143c32", 630, "left", 664, serif);
    ctx.restore();
    const label = data.loop ? `${data.origin}出发 · ${data.loop.cities.length} 城卧铺环线` :
      `${data.origin}出发 · 可达 ${data.list.length} 座城`;
    text(ctx, label, 54, 282, 36, muted, 600, "left", 535);
  }

  function outerFooter(ctx, y = 1394) {
    text(ctx, "追火车", 52, y, 34, green, 700, "left", 130, serif);
    text(ctx, "行程仅供参考，实际车次、票价以 12306 为准", W - 52, y, 23, muted, 500, "right");
  }

  function drawAtlas(ctx, data, assets) {
    const { loop, list, map, date, shortDate, addDays, realPrice, codeOf, priceOf } = data;
    heading(ctx, data, assets);
    const routes = loop ? loop.legs : list.slice(0, 4);
    const mapHeight = loop && routes.length > 5 ? 409 : routes.length < 3 ? 626 : 488;
    const mapY = 384, mapW = W - 80;
    ctx.save();
    rounded(ctx, 40, mapY, mapW, mapHeight, 28);
    ctx.clip();
    ctx.translate(40, mapY);
    map.drawPoster(ctx, mapW, mapHeight);
    ctx.restore();
    ctx.strokeStyle = "#19362226";
    ctx.lineWidth = 2;
    rounded(ctx, 40, mapY, mapW, mapHeight, 28);
    ctx.stroke();

    const top = mapY + mapHeight;
    const title = loop ? `${loop.legs.length} 程卧铺` : routes.length === list.length ? "卧铺直达" : "卧铺目的地";
    text(ctx, title, 53, top + 56, 36, ink, 700);
    if (loop) {
      text(ctx, `预计总票价  ¥${loop.totalPrice}`, W - 52, top + 56, 32, orange, 700, "right");
    } else {
      if (routes.length < list.length) {
        const order = { recommend: "推荐", price: "低价", duration: "省时" }[data.sort];
        text(ctx, `${order} · 前 ${routes.length} 城`, 256, top + 59, 25, muted, 600);
      }
      text(ctx, `${shortDate(date)}出发`, W - 52, top + 56, 27, muted, 600, "right");
    }
    const table = top + 100;
    const rowH = (1347 - table) / routes.length;
    rule(ctx, 50, table, W - 50, green, 3);
    routes.forEach((item, i) => {
      const y = table + (i + .5) * rowH;
      const train = item.bestTrain;
      const e = item.edge;
      const price = loop ? e.p : priceOf(train);
      const known = loop ? e.real : realPrice(train);
      if (loop) {
        text(ctx, addDays(date, i).slice(5).replace("-", "/"), 54, y, 26, muted, 600, "left", 90, digits);
        text(ctx, `${item.from} → ${item.to}`, 152, y, 30, ink, 700, "left", 280);
      } else {
        text(ctx, item.to_city, 54, y, 36, ink, 700, "left", 340);
      }
      text(ctx, loop ? e.c : codeOf(train), 440, y, 29, green, 700, "left", 108, digits);
      text(ctx, loop ? e.dep : train.depart_time, 555, y, 32, ink, 700, "left", 95, digits);
      arrow(ctx, 651, y + 2, 55, muted);
      text(ctx, loop ? e.arr : train.arrive_time, 718, y, 32, ink, 700, "left", 92, digits);
      const days = loop ? 1 : train.day_span;
      if (days) text(ctx, `+${days}`, 806, y - 9, 20, green, 600, "left", 40, digits);
      text(ctx, `${known ? "" : "约 "}¥${price}`, W - 54, y, 32, orange, 700, "right", 176, digits);
      rule(ctx, 52, table + rowH * (i+1), W - 52, line, 2, i === routes.length - 1 ? [] : [7,7]);
    });
    outerFooter(ctx);
  }

  function postmark(ctx, x, y, date) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.19);
    ctx.globalAlpha = .91;
    ctx.strokeStyle = "#a43d27";
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(-235, i*22);
      ctx.bezierCurveTo(-190, i*22-25, -155, i*22+22, -102, i*22);
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
    for (const r of [92,84]) {
      ctx.beginPath(); ctx.arc(0,0,r,0,2*Math.PI);
      ctx.lineWidth = r > 90 ? 4 : 2;
      ctx.stroke();
    }
    rule(ctx,-77,-23,77,"#af412a",2);
    rule(ctx,-77,23,77,"#af412a",2);
    text(ctx,"追火车",0,-49,33,"#a43d27",650,"center",136,serif);
    text(ctx,date.replaceAll("-","."),0,0,25,"#a43d27",700,"center",151,digits);
    text(ctx,"旅行手帐",0,48,23,"#a43d27",600,"center",130);
    ctx.restore();
  }

  function drawTicket(ctx, data, assets) {
    const { trip, date, codeOf, shortDate, addDays, fmtDur, priceOf, realPrice } = data;
    const { from, to } = trip;
    const t = data.train;
    const base = "#f8f0dd";
    ctx.fillStyle = base;
    ctx.fillRect(0,0,W,H);
    if (assets.night) ctx.drawImage(assets.night, 0, 0, W, 810);
    ctx.save();
    ctx.shadowColor = "#1f354b40";
    ctx.shadowBlur = 7;
    const title = t.is_overnight_ideal ? "睡一觉，换座城" : "坐火车，看山海";
    text(ctx,title,54,108,66,assets.night ? "#fff9df" : ink,630,"left",450,serif);
    ctx.restore();
    postmark(ctx, 896, 346, date);
    ctx.save();
    ctx.shadowColor = "#23321f33";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 8;
    rounded(ctx, 46, 681, 988, 661, 34, paper);
    ctx.restore();

    text(ctx, `${shortDate(date)}出发`, 101, 751, 36, green, 700);
    const labels = [t.category, t.is_overnight_ideal ? "夕发朝至" : ""].filter(Boolean).join(" · ");
    text(ctx, labels, 979, 750, 31, muted, 500, "right");
    const size = 87;
    text(ctx, from, 100, 859, size, ink, 700, "left", 340);
    text(ctx, to, W - 100, 859, size, ink, 700, "right", 340);
    arrow(ctx, 457, 863, 166, green, 6);
    rule(ctx, 68, 947, 1012, "#adb7a6", 3, [10, 12]);
    for (const x of [46, 1034]) {
      ctx.fillStyle = base;
      ctx.beginPath(); ctx.arc(x,947,22,0,Math.PI*2); ctx.fill();
    }

    text(ctx, t.depart_time, 102, 1039, 73, ink, 700, "left", 245, digits);
    text(ctx, t.arrive_time, W-102, 1039, 73, ink, 700, "right", 245, digits);
    text(ctx, codeOf(t), W/2, 1021, 44, green, 700, "center", 245, digits);
    text(ctx, fmtDur(t.duration_min), W/2, 1080, 31, muted, 500, "center", 255);
    text(ctx, t.from_station + "站", 102, 1118, 33, muted, 500, "left", 287);
    text(ctx, t.to_station + "站", W-102, 1118, 33, muted, 500, "right", 287);
    rule(ctx, 100, 1182, 980);
    const seat = t.yw_price ? "硬卧" : t.srrb_price ? "动卧" : t.rw_price ? "软卧" : "卧铺";
    text(ctx, `${seat}${realPrice(t) ? "参考价" : "估价"}  ¥${priceOf(t)}`, 102, 1261, 41, orange, 700, "left", 365, digits);
    text(ctx, `${shortDate(addDays(date, t.day_span))}到达`, W-102, 1261, 32, ink, 600, "right", 420);
    outerFooter(ctx);
  }

  async function render(canvas, data) {
    const [hero, logo, night] = await Promise.all([
      data.trip ? null : asset("panorama"), data.trip ? null : asset("locomotive.svg?v=32"),
      data.trip ? asset("kiki-postcard-hero.jpg") : null,
      document.fonts?.load("630 40px Journal", "睡一觉，换座城").catch(() => {})
    ]);
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = cream;
    ctx.fillRect(0,0,W,H);
    ctx.imageSmoothingQuality = "high";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const assets = { hero, logo, night };
    if (data.trip) drawTicket(ctx, data, assets);
    else drawAtlas(ctx, data, assets);
  }
  global.PostcardExport = { render };
})(window);
