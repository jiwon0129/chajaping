// 찾아PING 지도 어댑터 — 카카오맵(키가 있으면) / Leaflet+OSM(키가 없거나 로드 실패 시)
// app.js는 이 파일의 MapKit만 사용합니다. 지도 엔진을 바꿔도 app.js는 그대로예요.
(function () {
  const C = window.CHAJAPING_CONFIG || {};

  function loadKakao(key) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&libraries=services&autoload=false`;
      s.onload = () => (window.kakao && kakao.maps ? kakao.maps.load(res) : rej(new Error("kakao sdk")));
      s.onerror = () => rej(new Error("kakao sdk load failed"));
      document.head.appendChild(s);
      setTimeout(() => rej(new Error("kakao sdk timeout")), 8000);
    });
  }
  // 원(중심, 반지름 m)을 감싸는 네 점 — 지도를 원에 맞출 때 사용
  const circlePts = ([lat, lng], m) => { const dLat = m / 111320, dLng = m / (111320 * Math.cos(lat * Math.PI / 180)); return [[lat + dLat, lng], [lat - dLat, lng], [lat, lng + dLng], [lat, lng - dLng]]; };
  const el = html => { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild || d; };

  /* ---------- Kakao ---------- */
  function kakaoKit(container, center, zoom, opts = {}) {
    const K = kakao.maps, LL = (a, b) => new K.LatLng(a, b);
    const lv = z => Math.min(14, Math.max(1, 20 - z)); // Leaflet 줌 → 카카오 레벨 (17 ≈ 3)
    const fixed = !!opts.static; // 작은 미리보기 지도: 손가락으로 움직이지 않게(화면 스크롤 방해 방지)
    const map = new K.Map(container, { center: LL(center[0], center[1]), level: lv(zoom), draggable: !fixed, scrollwheel: !fixed, disableDoubleClickZoom: fixed });
    const geocoder = new K.services.Geocoder();
    function overlay(lat, lng, html, { onClick, anchor = "bottom", z = 3, clickable = true } = {}) {
      const node = el(html);
      if (onClick) { node.style.cursor = "pointer"; node.addEventListener("click", e => { e.stopPropagation(); onClick(); }); }
      const yA = anchor === "bottom" ? 1 : anchor === "below" ? -0.4 : 0.5;
      const o = new K.CustomOverlay({ position: LL(lat, lng), content: node, xAnchor: 0.5, yAnchor: yA, zIndex: z, clickable });
      o.setMap(map);
      return { remove: () => o.setMap(null), setLatLng: (a, b) => o.setPosition(LL(a, b)) };
    }
    return {
      engine: "kakao",
      setView: (ll, z) => { if (z != null) map.setLevel(lv(z)); map.setCenter(LL(ll[0], ll[1])); },
      panTo: ll => map.panTo(LL(ll[0], ll[1])),
      getCenter: () => { const c = map.getCenter(); return { lat: c.getLat(), lng: c.getLng() }; },
      onMoveEnd: fn => K.event.addListener(map, "idle", fn),
      relayout: () => map.relayout(),
      overlay,
      group() {
        const items = [];
        return {
          overlay: (...a) => { const o = overlay(...a); items.push(o); return o; },
          polyline: (pts, color) => { const p = new K.Polyline({ path: pts.map(x => LL(x[0], x[1])), strokeWeight: 4, strokeColor: color, strokeOpacity: .9, strokeStyle: "dash" }); p.setMap(map); items.push({ remove: () => p.setMap(null) }); },
          circle: (c, r, color) => { const k = new K.Circle({ center: LL(c[0], c[1]), radius: r, strokeWeight: 2, strokeColor: color, strokeOpacity: .9, fillColor: color, fillOpacity: .15 }); k.setMap(map); items.push({ remove: () => k.setMap(null) }); },
          clear: () => { items.forEach(i => i.remove()); items.length = 0; },
        };
      },
      search: (q, near) => new Promise(res => {
        new K.services.Places().keywordSearch(q, (r, st) => {
          if (st !== K.services.Status.OK) return res([]);
          res(r.map(p => ({ name: p.place_name, addr: p.road_address_name || p.address_name, cat: p.category_group_name || (p.category_name || "").split(" > ").pop(),
            lat: +p.y, lng: +p.x })));
        }, near ? { location: LL(near.lat, near.lng), size: 15 } : { size: 15 });
      }),
      fit(pts) { const b = new K.LatLngBounds(); pts.forEach(p => b.extend(LL(p[0], p[1]))); map.setBounds(b, 60, 40, 140, 40); },
      fitCircle(c, m, pad = 14) { const b = new K.LatLngBounds(); circlePts(c, m).forEach(p => b.extend(LL(p[0], p[1]))); map.setBounds(b, pad, pad, pad, pad); },
      reverse: ({ lat, lng }) => new Promise(res => {
        geocoder.coord2Address(lng, lat, (r, st) => {
          if (st !== K.services.Status.OK || !r[0]) return res("");
          const ra = r[0].road_address, a = r[0].address;
          if (ra && ra.building_name) return res(ra.building_name);
          if (ra) return res(`${ra.region_3depth_name || a?.region_3depth_name || ""} ${ra.road_name}`.trim());
          res(a ? `${a.region_2depth_name} ${a.region_3depth_name}` : "");
        });
      }),
    };
  }

  /* ---------- Leaflet (fallback) ---------- */
  function leafletKit(container, center, zoom, opts = {}) {
    const still = opts.static ? { dragging: false, scrollWheelZoom: false, touchZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false } : {};
    const map = L.map(container, { zoomControl: false, ...still }).setView(center, zoom);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    function overlay(lat, lng, html, { onClick, anchor = "bottom", z = 0, clickable = true } = {}, target = map) {
      const icon = L.divIcon({ className: "", html, iconSize: null, iconAnchor: null });
      const m = L.marker([lat, lng], { icon, interactive: clickable && !!onClick, zIndexOffset: z * 100 }).addTo(target);
      // 앵커: 내용 크기를 실측해 카카오와 동일하게 맞춤
      const fix = () => { const n = m.getElement(); if (!n) return; const w = n.offsetWidth, h = n.offsetHeight;
        n.style.marginLeft = -w / 2 + "px"; n.style.marginTop = (anchor === "bottom" ? -h : anchor === "below" ? 0.4 * h : -h / 2) + "px"; };
      fix(); requestAnimationFrame(fix);
      if (onClick) m.on("click", onClick);
      return { remove: () => m.remove(), setLatLng: (a, b) => m.setLatLng([a, b]) };
    }
    return {
      engine: "leaflet",
      setView: (ll, z) => map.setView(ll, z ?? map.getZoom()),
      panTo: ll => map.panTo(ll, { animate: true, duration: 0.35 }),
      getCenter: () => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
      onMoveEnd: fn => map.on("moveend", fn),
      relayout: () => map.invalidateSize(),
      overlay: (a, b, h, o) => overlay(a, b, h, o),
      group() {
        const g = L.layerGroup().addTo(map);
        return {
          overlay: (a, b, h, o) => overlay(a, b, h, o, g),
          polyline: (pts, color) => L.polyline(pts, { color, weight: 4, dashArray: "8 8" }).addTo(g),
          circle: (c, r, color) => L.circle(c, { radius: r, color, fillColor: color, fillOpacity: .15, weight: 2 }).addTo(g),
          clear: () => g.clearLayers(),
        };
      },
      fit: pts => map.fitBounds(L.latLngBounds(pts).pad(.4)),
      fitCircle: (c, m, pad = 14) => map.fitBounds(L.latLngBounds(circlePts(c, m)), { padding: [pad, pad] }),
      search: async (q, near) => {
        try {
          const vb = near ? `&viewbox=${near.lng - .05},${near.lat + .04},${near.lng + .05},${near.lat - .04}` : "";
          const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=ko&countrycodes=kr&limit=10&q=${encodeURIComponent(q)}${vb}`);
          return (await r.json()).map(p => ({ name: p.name || p.display_name.split(",")[0], addr: p.display_name.split(",").slice(1, 4).join(","), cat: "", lat: +p.lat, lng: +p.lon }));
        } catch { return []; }
      },
      reverse: async ({ lat, lng }) => {
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=ko&lat=${lat}&lon=${lng}`);
          const j = await r.json(), a = j.address || {};
          return j.name || [a.suburb || a.quarter || a.neighbourhood, a.road].filter(Boolean).join(" ") || a.city || "";
        } catch { return ""; }
      },
    };
  }

  window.MapKit = {
    engine: null,
    async create(id, center, zoom, opts) {
      const box = typeof id === "string" ? document.getElementById(id) : id;
      if (C.KAKAO_JS_KEY && this.engine !== "leaflet") {
        try {
          if (!(window.kakao && kakao.maps && kakao.maps.Map)) await loadKakao(C.KAKAO_JS_KEY); // 두 번째 지도부터는 다시 불러오지 않음
          this.engine = "kakao"; return kakaoKit(box, center, zoom, opts);
        } catch (e) { console.warn("카카오맵을 불러오지 못해 OpenStreetMap으로 대신 표시합니다:", e.message); }
      }
      this.engine = "leaflet";
      return leafletKit(box, center, zoom, opts);
    },
  };
})();
