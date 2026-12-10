/**
 * 追火车 · 《魔女宅急便》扁平插画风 3:4 复古旅行明信片生成器 (1050 × 1400)
 */
(function (global) {
  function drawScallopedStamp(ctx, x, y, w, h, nightsSaved) {
    ctx.save();
    // Scalloped stamp silhouette
    ctx.fillStyle = "#FFFDF8";
    ctx.strokeStyle = "rgba(58, 41, 31, 0.22)";
    ctx.lineWidth = 1.5;

    const r = 6;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.fill();

    // Inner terracotta art frame
    const pad = 10;
    ctx.fillStyle = "#C84B31";
    ctx.fillRect(x + pad, y + pad, w - pad * 2, h - pad * 2);

    // Subtle cream inner border
    ctx.strokeStyle = "rgba(255, 253, 248, 0.55)";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + pad + 5, y + pad + 5, w - (pad + 5) * 2, h - (pad + 5) * 2);

    // Minimal flat black cat silhouette inside stamp (Kiki homage)
    const cx = x + w / 2;
    const cy = y + 58;
    ctx.fillStyle = "#2A1E17";
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy - 5);
    ctx.lineTo(cx - 20, cy - 24);
    ctx.lineTo(cx - 5, cy - 13);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 16, cy - 5);
    ctx.lineTo(cx + 20, cy - 24);
    ctx.lineTo(cx + 5, cy - 13);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 19, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFFDF8";
    ctx.beginPath();
    ctx.arc(cx - 7, cy - 1, 3.5, 0, Math.PI * 2);
    ctx.arc(cx + 7, cy - 1, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2A1E17";
    ctx.beginPath();
    ctx.arc(cx - 6.5, cy - 1, 1.6, 0, Math.PI * 2);
    ctx.arc(cx + 7.5, cy - 1, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Stamp caption (larger, crisp at phone scale)
    ctx.fillStyle = "#FFFDF8";
    ctx.textAlign = "center";
    ctx.font = "700 18px 'Noto Serif SC', 'Songti SC', serif";
    ctx.fillText("省下房费", cx, y + 108);
    ctx.font = "700 28px 'JetBrains Mono', monospace";
    ctx.fillText(`${nightsSaved} 晚`, cx, y + 144);

    // Punch out semicircular perforations around all 4 edges with paper color
    ctx.fillStyle = "#F7F1E3";
    const step = 16;
    for (let px = x + step / 2; px < x + w; px += step) {
      ctx.beginPath(); ctx.arc(px, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px, y + h, r, 0, Math.PI * 2); ctx.fill();
    }
    for (let py = y + step / 2; py < y + h; py += step) {
      ctx.beginPath(); ctx.arc(x, py, r, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x + w, py, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawPostmark(ctx, cx, cy, dateStr) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.18);
    ctx.strokeStyle = "rgba(58, 41, 31, 0.32)";
    ctx.fillStyle = "rgba(58, 41, 31, 0.36)";
    ctx.lineWidth = 1.6;

    // Double circle
    ctx.beginPath(); ctx.arc(0, 0, 48, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 38, 0, Math.PI * 2); ctx.stroke();

    // Wavy cancellation lines to the left
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      const yy = i * 13;
      ctx.moveTo(-116, yy);
      ctx.bezierCurveTo(-96, yy - 7, -78, yy + 7, -56, yy);
      ctx.stroke();
    }

    ctx.textAlign = "center";
    ctx.font = "700 12px 'JetBrains Mono', monospace";
    ctx.fillText("SLEEPER POST", 0, -13);
    ctx.font = "700 13.5px 'JetBrains Mono', monospace";
    ctx.fillText(dateStr, 0, 6);
    ctx.font = "700 12.5px 'Noto Serif SC', 'Songti SC', serif";
    ctx.fillText("追火车邮局", 0, 24);
    ctx.restore();
  }

  let cachedHeroImg = null;
  function loadHeroImage() {
    if (cachedHeroImg && cachedHeroImg.complete && cachedHeroImg.naturalWidth > 0) {
      return Promise.resolve(cachedHeroImg);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        cachedHeroImg = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = "assets/kiki-postcard-hero.jpg";
    });
  }

  function drawGhibliHeroScene(ctx, x, y, w, h, loop, coords, heroImg) {
    ctx.save();
    // Clip rounded art frame
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.clip();

    if (heroImg) {
      // Draw real hand-painted Studio Ghibli watercolor artwork with cover fit
      const imgRatio = heroImg.naturalWidth / heroImg.naturalHeight;
      const boxRatio = w / h;
      let dw = w, dh = h, dx = x, dy = y;
      if (imgRatio > boxRatio) {
        dh = h;
        dw = h * imgRatio;
        dx = x - (dw - w) / 2;
      } else {
        dw = w;
        dh = w / imgRatio;
        dy = y - (dh - h) / 2;
      }
      ctx.drawImage(heroImg, dx, dy, dw, dh);
      // Subtle twilight sky scrim at top so the route constellation reads with crystal clarity
      ctx.fillStyle = "rgba(22, 37, 58, 0.16)";
      ctx.fillRect(x, y, w, h * 0.64);
    } else {
      // Fallback flat twilight sky
      ctx.fillStyle = "#2C4866";
      ctx.fillRect(x, y, w, h);
    }

    // Route Loop Constellation floating gracefully in the upper 58% sky
    const pts = [];
    for (const c of loop.path) {
      const co = coords[c] || coords[c + "市"];
      if (co) pts.push({ city: c, lng: co[0], lat: co[1] });
    }
    if (pts.length >= 2) {
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (const p of pts) {
        if (p.lng < minLng) minLng = p.lng;
        if (p.lng > maxLng) maxLng = p.lng;
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
      }
      const padLng = Math.max(2.2, (maxLng - minLng) * 0.36);
      const padLat = Math.max(1.8, (maxLat - minLat) * 0.36);
      minLng -= padLng; maxLng += padLng;
      minLat -= padLat; maxLat += padLat;

      const mapPadX = 95;
      const mapTop = y + 66;
      const mapBot = y + h * 0.58;

      const proj = (lng, lat) => ({
        x: x + mapPadX + ((lng - minLng) / (maxLng - minLng)) * (w - mapPadX * 2),
        y: mapBot - ((lat - minLat) / (maxLat - minLat)) * (mapBot - mapTop)
      });

      // Draw sleek solid luminous route curves (no jagged dashes!)
      for (let i = 0; i < pts.length - 1; i++) {
        const p1 = proj(pts[i].lng, pts[i].lat);
        const p2 = proj(pts[i + 1].lng, pts[i + 1].lat);
        const cx = (p1.x + p2.x) / 2 - (p2.y - p1.y) * 0.16;
        const cy = (p1.y + p2.y) / 2 + (p2.x - p1.x) * 0.16;
        const isLast = i === pts.length - 2;
        const strokeCol = isLast ? "#FFF8E7" : "#F5B895";

        // Soft outer luminous halo
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(cx, cy, p2.x, p2.y);
        ctx.strokeStyle = "rgba(255, 248, 231, 0.25)";
        ctx.lineWidth = 7;
        ctx.lineCap = "round";
        ctx.stroke();

        // Crisp solid inner route line
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(cx, cy, p2.x, p2.y);
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 2.4;
        ctx.lineCap = "round";
        ctx.stroke();

        // Delicate midpoint directional chevron
        const t = 0.52;
        const mt = 1 - t;
        const mx = mt * mt * p1.x + 2 * mt * t * cx + t * t * p2.x;
        const my = mt * mt * p1.y + 2 * mt * t * cy + t * t * p2.y;
        const t0 = 0.46;
        const mt0 = 1 - t0;
        const mx0 = mt0 * mt0 * p1.x + 2 * mt0 * t0 * cx + t0 * t0 * p2.x;
        const my0 = mt0 * mt0 * p1.y + 2 * mt0 * t0 * cy + t0 * t0 * p2.y;
        const ang = Math.atan2(my - my0, mx - mx0);
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.strokeStyle = "#FFFDF9";
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(-4, -4);
        ctx.lineTo(2.5, 0);
        ctx.lineTo(-4, 4);
        ctx.stroke();
        ctx.restore();
      }

      // Minimalist station tags (refined hollow ring + crisp flat label pill)
      for (let i = 0; i < pts.length - 1; i++) {
        const p = proj(pts[i].lng, pts[i].lat);
        const isOrigin = i === 0;

        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, isOrigin ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fillStyle = isOrigin ? "#C74A32" : "#22324A";
        ctx.fill();
        ctx.strokeStyle = "#FFFDF9";
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const label = isOrigin ? `${pts[i].city}` : `0${i} ${pts[i].city}`;
        ctx.font = `700 22px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
        const tw = ctx.measureText(label).width;
        const pw = tw + 22;
        const ph = 36;
        const py = p.y - 28;

        ctx.fillStyle = isOrigin ? "#C74A32" : "rgba(255, 253, 249, 0.95)";
        ctx.beginPath();
        ctx.roundRect(p.x - pw / 2, py - ph / 2, pw, ph, 18);
        ctx.fill();

        ctx.fillStyle = isOrigin ? "#FFFDF9" : "#2F241D";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, p.x, py + 1);
        ctx.restore();
      }
    }

    // Minimal top-left caption inside art frame
    ctx.fillStyle = "rgba(255, 253, 249, 0.92)";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = "700 18px 'JetBrains Mono', monospace";
    ctx.fillText(`SLEEPER EXPRESS  ·  ${loop.cities.length} CITIES LOOP`, x + 28, y + 40);

    ctx.restore();
  }

  async function renderLoopPostcard(canvas, loop, originCity, travelDate, coords) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const heroImg = await loadHeroImage();
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;

    const SERIF = `"Noto Serif SC", "Songti SC", "STSong", Georgia, serif`;
    const SANS = `"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
    const MONO = `"JetBrains Mono", "SFMono-Regular", Consolas, monospace`;

    // 1. Clean warm postcard paper base (pure flat)
    ctx.fillStyle = "#F7F1E3";
    ctx.fillRect(0, 0, W, H);

    // Delicate inner hairline frame
    ctx.strokeStyle = "rgba(47, 36, 29, 0.14)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(26, 26, W - 52, H - 52);

    // 2. Top Real Studio Ghibli Watercolor Hero + Route Ribbon
    const padX = 50;
    const heroY = 48;
    const heroW = W - padX * 2;
    const heroH = 540;
    drawGhibliHeroScene(ctx, padX, heroY, heroW, heroH, loop, coords, heroImg);

    // 3. Bottom Editorial Postcard Section (large, poster-legible typography)
    const secY = heroY + heroH + 50;

    // Right side: Scalloped Stamp + Postmark
    drawScallopedStamp(ctx, W - padX - 144, secY - 14, 144, 170, loop.nightsSaved);
    drawPostmark(ctx, W - padX - 172, secY + 46, travelDate);

    // Left side: Editorial Title & Route Ribbon
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#C74A32";
    ctx.font = `700 19px ${MONO}`;
    ctx.fillText(`ZHUICHUHUOCHE  ·  ${travelDate}`, padX, secY + 12);

    ctx.fillStyle = "#2F241D";
    ctx.font = `700 44px ${SERIF}`;
    ctx.fillText(`${originCity}出发 · ${loop.cities.length}城卧铺环线`, padX, secY + 68);

    // Route chain
    ctx.fillStyle = "#685648";
    ctx.font = `600 22px ${SANS}`;
    const chainStr = loop.path.join(" · ");
    ctx.fillText(chainStr.length > 26 ? chainStr.slice(0, 26) + "…" : chainStr, padX, secY + 114);

    // Summary stats line
    ctx.fillStyle = "#3C728F";
    ctx.font = `700 22px ${SANS}`;
    ctx.fillText(`预估硬卧 ¥${loop.totalPrice}   ·   ${loop.legs.length} 程夕发朝至卧铺`, padX, secY + 154);

    // Divider hairline
    const tableY = secY + 186;
    ctx.strokeStyle = "rgba(47, 36, 29, 0.18)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, tableY);
    ctx.lineTo(W - padX, tableY);
    ctx.stroke();

    // 4. Clean Non-Overlapping 3-Column Editorial Timetable (Large Legible Fonts)
    const maxRows = loop.legs.length;
    const availH = H - tableY - 96;
    const rowH = Math.min(76, Math.floor(availH / Math.max(1, maxRows)));

    loop.legs.forEach((leg, i) => {
      const e = leg.edge;
      const ry = tableY + i * rowH;
      const midY = ry + rowH * 0.6;

      ctx.strokeStyle = "rgba(47, 36, 29, 0.10)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padX, ry + rowH);
      ctx.lineTo(W - padX, ry + rowH);
      ctx.stroke();

      // Column 1 (Left): Index + City Pair
      ctx.textAlign = "left";
      ctx.fillStyle = "#988677";
      ctx.font = `700 20px ${MONO}`;
      ctx.fillText(`0${i + 1}`, padX, midY);

      ctx.fillStyle = "#2F241D";
      ctx.font = `700 26px ${SANS}`;
      ctx.fillText(`${leg.from} → ${leg.to}`, padX + 46, midY);

      // Column 2 (Right-aligned before price): Train Code + Time Window
      ctx.textAlign = "right";
      ctx.fillStyle = "#5A493C";
      ctx.font = `600 22px ${MONO}`;
      ctx.fillText(`${e.c} · ${e.dep}–${e.arr}`, W - padX - 135, midY);

      // Column 3 (Far Right): Price
      ctx.fillStyle = "#C74A32";
      ctx.font = `700 26px ${MONO}`;
      ctx.fillText(`¥${Math.round(e.p)}`, W - padX, midY);

      ctx.textAlign = "left";
    });

    // 5. Editorial Footer
    ctx.fillStyle = "#7D6959";
    ctx.font = `500 19px ${SANS}`;
    ctx.textAlign = "left";
    ctx.fillText("背上小包，坐上夜车，在铁轨声里醒在下一座陌生的城。", padX, H - 46);

    ctx.textAlign = "right";
    ctx.font = `700 17px ${MONO}`;
    ctx.fillText("追火车 · SLEEPER JOURNAL", W - padX, H - 46);
    ctx.textAlign = "left";
  }

  global.PostcardExport = { renderLoopPostcard };
})(window);
