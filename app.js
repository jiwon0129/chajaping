// 찾아PING v3 — 실제 지도(카카오맵, 없으면 OpenStreetMap) + Supabase 공유 DB + Gemini AI(Edge Function)
const C = window.CHAJAPING_CONFIG || {};
const LIVE = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);
const CENTER = C.DEFAULT_CENTER || [37.46, 126.952];

const CATS = [["지갑","wallet"],["휴대폰","smartphone"],["이어폰","headphones"],["가방","backpack"],["열쇠","key-round"],["카드/신분증","id-card"],["우산","umbrella"],["의류","shirt"],["전자기기","laptop"],["강아지","dog"],["고양이","cat"],["기타","package"]];
const COLORS = [["검정","#222"],["흰색","#fff"],["회색","#999"],["갈색","#8B5A2B"],["베이지","#E3D3B0"],["빨강","#D33"],["주황","#F08A24"],["노랑","#F2C531"],["초록","#3A9A4A"],["파랑","#2F6FE0"],["남색","#23306B"],["보라","#7A4BC2"],["분홍","#F08DB2"],["은색","#C8CCD0"],["금색","#C9A23A"],["기타","linear-gradient(45deg,#f66,#6cf)"]];
const PETS = ["강아지","고양이"];
const RANGES = [[300, "이 근처 · 300m"], [1000, "동네 · 1km"], [3000, "넓게 · 3km"], [10000, "잘 모르겠어요"]];
const rangeLabel = m => (RANGES.find(([x]) => x === +m) || [0, `${(+m / 1000).toFixed(1)}km`])[1];
const rangeM = p => Number(p.search_radius_m) || (PETS.includes(p.category) ? 1000 : 500); // 범위를 안 고른 예전 핑은 기본값
const walkLabel = m => m >= 10000 ? "반경 10km · 넓은 지역 전체" : `반경 ${m >= 1000 ? m / 1000 + "km" : m + "m"} · 걸어서 약 ${Math.max(5, Math.round(m / 67 / 5) * 5)}분 거리`;
// 작은 지도에 찾는 범위를 원으로 보여준다 (등록 화면·상세 화면)
async function rangePreview(box, center, m) {
  if (!box) return null;
  const mm = await MapKit.create(box, center, 15, { static: true }), g = mm.group();
  const draw = r => { g.clear(); g.circle(center, r, "#FFAA42"); g.overlay(center[0], center[1], `<div class="rng-dot"></div>`, { anchor: "center", clickable: false }); mm.fitCircle(center, r); };
  draw(m); setTimeout(() => { mm.relayout(); draw(m); }, 350); // 시트가 열리는 동안 크기가 바뀌어서 한 번 더 맞춤
  return { set: r => { m = r; draw(r); } };
}
const catIcon = c => (CATS.find(x => x[0] === c) || CATS[11])[1];
const emoji = (c, size = 24) => icon(catIcon(c), size); // 이름은 그대로 두고 Lucide 아이콘을 돌려줌
const typeIcon = (t, size = 18, sw = 2.1) => icon(t === "lost" ? "search" : "camera", size, sw);
const typeTag = t => `<span class="tag ${t}">${t === "lost" ? "분실" : "목격"}</span>`;
const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" })[ch]);
const safeUrl = u => (typeof u === "string" && (u.startsWith("https://") || u.startsWith("data:image/"))) ? u : "";
const $ = s => document.querySelector(s);
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const state = {
  me: { id: null, nick: store.get("cp_nick", "") },
  pings: [], matches: [], pos: null, placeLabel: "", focus: null,
  filter: { type: "all", cats: new Set(), colors: new Set(), days: 0 },
  feedSort: "new", openChat: null, route: null, lastSeen: store.get("cp_seen", 0),
};

/* ---------------- helpers ---------------- */
document.querySelectorAll("[data-ic]").forEach(el => { el.outerHTML = icon(el.dataset.ic, +(el.dataset.size || 20), +(el.dataset.sw || 2)); });
function km(a, b) {
  const R = 6371, r = d => d * Math.PI / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const here = () => state.pos || (map ? map.getCenter() : { lat: CENTER[0], lng: CENTER[1] });
const dist = p => { const d = km(here(), p); return d < 1 ? Math.round(d * 1000) + "m" : d.toFixed(1) + "km"; };
function ago(t) {
  const m = (Date.now() - new Date(t).getTime()) / 6e4;
  if (m < 1) return "방금"; if (m < 60) return Math.floor(m) + "분 전";
  if (m < 1440) return Math.floor(m / 60) + "시간 전"; return Math.floor(m / 1440) + "일 전";
}
const won = n => Number(n || 0).toLocaleString("ko-KR") + "원";
let toastT;
function toast(msg, ms = 2600, action) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  if (action) { // 예: { label: "되돌리기", run: () => … }
    t.classList.add("has-act"); ms = Math.max(ms, 6000);
    const b = document.createElement("button"); b.type = "button"; b.textContent = action.label;
    b.addEventListener("click", () => { t.remove(); action.run(); }); t.appendChild(b);
  }
  clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms);
}
const byId = id => state.pings.find(p => p.id === id);
const mine = p => p && p.owner_id === state.me.id;
const myMatch = m => mine(byId(m.lost_id)) || mine(byId(m.sight_id));
// 찾는 범위(분실핑): 정확한 위치를 몰라도 "이 근처 어딘가"로 받는다. 범위 안이면 거리 점수 만점, 밖이면 서서히 깎는다.
// 서버(supabase/functions/ai/index.ts)와 같은 규칙 — 하나를 바꾸면 다른 하나도 바꿀 것 (tests/unit/rules.spec.js가 확인)
const SIMILAR_COLORS = [["흰색","베이지"],["흰색","회색"],["흰색","은색"],["회색","은색"],["검정","남색"],["검정","회색"],["갈색","베이지"],["갈색","주황"],["노랑","금색"],["노랑","주황"],["빨강","분홍"],["빨강","주황"],["파랑","남색"],["보라","분홍"],["보라","남색"],["금색","베이지"]];
function rangeOf(a, b) {
  const lost = a.type === "lost" ? a : b, sight = a.type === "lost" ? b : a;
  const pet = PETS.includes(lost.category);
  const R = (Number(lost.search_radius_m) || (pet ? 1000 : 500)) / 1000; // km. 범위를 안 고른 예전 핑: 물건 500m, 반려동물 1km
  const F = Math.max(pet ? 4 : 1.5, R); // 범위 밖에서 점수가 0이 될 때까지의 거리
  const d = km(lost, sight);
  return { d, R, inside: d <= R, pts: d <= R ? 25 : Math.max(0, Math.round(25 * (1 - (d - R) / F))), tooFar: d > Math.max(30, R * 3) };
}
function ruleScore(a, b) {
  let s = 0;
  if (a.category === b.category) s += 40;
  else if (a.category === "기타" || b.category === "기타") s += 15;
  else if (PETS.includes(a.category) !== PETS.includes(b.category)) return 0;
  if (a.color && b.color && a.color === b.color) s += 20;
  else if (!a.color || !b.color || a.color === "기타" || b.color === "기타") s += 8;
  else if (SIMILAR_COLORS.some(([x, y]) => (x === a.color && y === b.color) || (x === b.color && y === a.color))) s += 10;
  const r = rangeOf(a, b);
  if (r.tooFar) return 0; // 너무 먼 곳(30km 또는 범위의 3배 초과)은 비교하지 않음
  s += r.pts;
  const lost = a.type === "lost" ? a : b, sight = a.type === "lost" ? b : a;
  const h = (new Date(sight.happened_at || sight.created_at) - new Date(lost.happened_at || lost.created_at)) / 36e5;
  if (h < -48) return 0; // 잃어버리기 이틀도 더 전에 목격된 건 제외
  s += h <= 72 ? 15 : h <= 336 ? 8 : 0;
  return s;
}

/* ---------------- API: live (Supabase) / demo (local) ---------------- */
function liveApi() {
  let sb;
  return {
    async init() {
      const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.45.4");
      sb = createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) throw new Error("익명 로그인 실패: Supabase에서 Anonymous sign-ins를 켜주세요");
        session = data.session;
      }
      return session.user.id;
    },
    async pings() { const { data, error } = await sb.from("pings").select("*").order("created_at", { ascending: false }).limit(800); if (error) throw error; return data; },
    async matches() { const { data } = await sb.from("matches").select("*").order("created_at", { ascending: false }).limit(800); return data || []; },
    async upload(blob) {
      const path = `${state.me.id}/${Date.now()}.jpg`;
      const { error } = await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      return sb.storage.from("photos").getPublicUrl(path).data.publicUrl;
    },
    async create(row) { const { data, error } = await sb.from("pings").insert(row).select().single(); if (error) throw error; return data; },
    async update(id, patch) { const { error } = await sb.from("pings").update(patch).eq("id", id); if (error) throw error; },
    async remove(id) { const { error } = await sb.from("pings").delete().eq("id", id); if (error) throw error; },
    async analyze(b64, type) {
      const { data, error } = await sb.functions.invoke("ai", { body: { action: "analyze", image: b64, type } });
      if (data?.error) throw new Error(data.error);
      if (error) { let msg = error.message; try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch { /* 본문 없음 */ } throw new Error(msg); }
      return data;
    },
    async match(id) { const { data, error } = await sb.functions.invoke("ai", { body: { action: "match", ping_id: id } }); if (error || data?.error) throw new Error(data?.error || error.message); return data; },
    async verdict(id, v) { const { error } = await sb.from("matches").update({ verdict: v, verdict_by: state.me.id }).eq("id", id); if (error) throw error; },
    async messages(mid) { const { data } = await sb.from("messages").select("*").eq("match_id", mid).order("created_at"); return data || []; },
    async send(mid, body, kind = "text") { const { error } = await sb.from("messages").insert({ match_id: mid, body, kind, nickname: state.me.nick || "익명" }); if (error) throw error; },
    async ranking() { const { data } = await sb.from("ranking").select("*"); return data || []; },
    log(name, meta) { sb.from("events").insert({ name, meta }).then(() => {}); },
    subscribe(h) {
      sb.channel("all")
        .on("postgres_changes", { event: "*", schema: "public", table: "pings" }, h.ping)
        .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, h.match)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, h.msg)
        .subscribe();
    },
  };
}

function demoApi() {
  const db = store.get("cp_demo", null) || seed();
  const save = () => store.set("cp_demo", db);
  function seed() {
    const [la, ln] = CENTER, t = h => new Date(Date.now() - h * 36e5).toISOString(), o = "demo-other";
    const P = (type, category, color, title, dl, dg, h, reward = 0, nickname = "예시 파인더") =>
      ({ id: crypto.randomUUID(), type, category, color, title, description: title + " (예시 데이터)", lat: la + dl, lng: ln + dg, created_at: t(h), happened_at: t(h), reward, nickname, owner_id: o, status: "open", is_demo: true, place_label: "캠퍼스 근처" });
    return { me: crypto.randomUUID(), pings: [
      P("lost","지갑","갈색","갈색 가죽 반지갑",.0012,-.0015,5,30000,"지갑주인"),
      P("sight","지갑","갈색","벤치 위 갈색 지갑",.0018,-.0006,2,0,"산책러"),
      P("lost","강아지","흰색","흰색 말티즈 '콩이'",-.002,.002,20,100000,"콩이네"),
      P("sight","강아지","흰색","목줄 없는 흰 강아지",-.0008,.0031,14),
      P("sight","강아지","흰색","편의점 앞 흰 강아지",.0004,.0045,8),
      P("sight","이어폰","흰색","에어팟 케이스",-.0015,-.0022,3),
      P("lost","우산","남색","남색 장우산",.0025,.0012,30,5000,"비오는날"),
    ], matches: [], messages: [] };
  }
  return {
    async init() { save(); return db.me; },
    async pings() { return [...db.pings].sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async matches() { return db.matches; },
    async upload(blob) { return await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); }); },
    async create(row) { const p = { ...row, id: crypto.randomUUID(), created_at: new Date().toISOString(), owner_id: db.me, status: "open", is_demo: false }; db.pings.push(p); save(); return p; },
    async update(id, patch) { Object.assign(db.pings.find(p => p.id === id), patch); save(); },
    async remove(id) { db.pings = db.pings.filter(p => p.id !== id); save(); },
    async analyze() { await new Promise(r => setTimeout(r, 700)); return { category: "기타", color: "기타", title: "", features: [], description: "", privacy_warning: "", demo: true }; },
    async match(id) {
      const p = db.pings.find(x => x.id === id);
      const rows = db.pings.filter(o => o.type !== p.type && o.status === "open").map(o => ({ o, s: ruleScore(p, o) })).filter(x => x.s >= 55 && rangeOf(p, x.o).inside)
        .map(x => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), lost_id: p.type === "lost" ? p.id : x.o.id, sight_id: p.type === "lost" ? x.o.id : p.id, score: x.s, rule_score: x.s, reason: "데모 모드: 카테고리·색·거리·시간 규칙 점수만 반영", verdict: null }));
      db.matches.push(...rows); save(); return { matches: rows, checked: db.pings.length };
    },
    async verdict(id, v) { db.matches.find(m => m.id === id).verdict = v; save(); },
    async messages(mid) { return db.messages.filter(m => m.match_id === mid); },
    async send(mid, body, kind = "text") { const m = { id: crypto.randomUUID(), match_id: mid, body, kind, sender_id: db.me, nickname: state.me.nick || "나", created_at: new Date().toISOString() }; db.messages.push(m); save(); handlers.msg({ new: m }); },
    async ranking() { const c = {}; db.pings.filter(p => !p.is_demo).forEach(p => { c[p.nickname] ??= { nickname: p.nickname, sightings: 0, total: 0 }; c[p.nickname].total++; if (p.type === "sight") c[p.nickname].sightings++; }); return Object.values(c).sort((a, b) => b.sightings - a.sightings); },
    log() {}, subscribe() {},
  };
}
const api = LIVE ? liveApi() : demoApi();

/* ---------------- map ---------------- */
let map, layer, rangeLayer, meMarker, routeLayer, cardPan = false;
async function initMap() {
  map = await MapKit.create("map", CENTER, 16);
  layer = map.group(); rangeLayer = map.group();
  document.body.dataset.map = map.engine;
  map.onMoveEnd(() => { if (cardPan) { cardPan = false; return; } if (!state.pos) renderCards(); });
}
function pinHtml(p) {
  const img = safeUrl(p.photo_url);
  return `<div class="pin ${p.type}${p.is_demo ? " demo" : ""}" data-pin="${esc(p.id)}" aria-label="${p.type === "lost" ? "분실핑" : "목격핑"}"><div class="c">${img ? `<img src="${esc(img)}" alt="">` : `<span>${typeIcon(p.type)}</span>`}</div>${p.type === "sight" ? '<div class="t"></div>' : ""}</div>`;
}
// 목격핑은 올린 사람만 상태를 바꿀 수 있어서(RLS), 분실한 분이 "이 목격핑 덕분에 찾았어요"를 고르면
// 그 매칭을 '맞아요'로 기록하고, 분실핑이 해결 상태인 동안 목격핑을 지도에서 숨긴다. 분실핑을 다시 열면 다시 보인다.
function returnedBy(p) {
  if (p.type !== "sight") return null;
  return state.matches.find(m => m.sight_id === p.id && m.verdict === "correct" && byId(m.lost_id)?.status === "resolved") || null;
}
const isOpen = p => p.status === "open" && !returnedBy(p);
function visible() {
  const f = state.filter, since = f.days ? Date.now() - f.days * 864e5 : 0;
  return state.pings.filter(p => isOpen(p)
    && (f.type === "all" || p.type === f.type)
    && (!f.cats.size || f.cats.has(p.category))
    && (!f.colors.size || f.colors.has(p.color))
    && new Date(p.created_at).getTime() >= since);
}
function renderMap() {
  if (!map) return;
  layer.clear();
  visible().forEach(p => layer.overlay(p.lat, p.lng, pinHtml(p), { onClick: () => openDetail(p.id) }));
  renderCards();
}
function renderCards() {
  const ref = state.focus || here();
  const list = visible().map(p => ({ p, d: km(ref, p) })).sort((a, b) => a.d - b.d).slice(0, 15);
  $("#cards").innerHTML = list.length ? list.map(({ p }) => `
    <button class="mini" data-id="${esc(p.id)}">${thumb(p)}
      <div style="overflow:hidden;flex:1"><div class="tags">${typeTag(p.type)}${p.reward ? `<span class="tag gold">사례금 ${won(p.reward)}</span>` : ""}${p.is_demo ? '<span class="tag demo">예시</span>' : ""}</div>
      <h4>${esc(p.title || p.category)}</h4><div class="meta">${esc(p.place_label ? p.place_label + " · " : "")}${dist(p)} · ${ago(p.created_at)}</div></div></button>`).join("")
    : `<div class="mini" style="justify-content:center"><span class="meta">조건에 맞는 핑이 없어요</span></div>`;
  state.cardFocus = list[0]?.p.id || null; // 첫 카드는 이미 기준 위치 근처라 지도를 옮기지 않는다
  rangeLayer?.clear();
  document.querySelectorAll(".pin.sel[data-pin]").forEach(x => x.classList.remove("sel"));
}
// 아래 카드를 옆으로 넘기면, 가운데에 온 카드의 핑 위치로 지도를 옮기고 그 핀을 강조한다.
function focusCenterCard() {
  const box = $("#cards"), cards = [...box.querySelectorAll(".mini[data-id]")]; if (!cards.length || !map) return;
  const mid = box.getBoundingClientRect().left + box.clientWidth / 2;
  const c = cards.reduce((a, b) => Math.abs(b.getBoundingClientRect().left + b.offsetWidth / 2 - mid) < Math.abs(a.getBoundingClientRect().left + a.offsetWidth / 2 - mid) ? b : a);
  if (c.dataset.id === state.cardFocus) return;
  const p = byId(c.dataset.id); if (!p) return;
  state.cardFocus = p.id;
  document.querySelectorAll(".pin.sel[data-pin]").forEach(x => x.classList.remove("sel"));
  document.querySelector(`.pin[data-pin="${CSS.escape(p.id)}"]`)?.classList.add("sel");
  rangeLayer.clear(); if (p.type === "lost") rangeLayer.circle([p.lat, p.lng], rangeM(p), "#FFAA42");
  cardPan = true; map.panTo([p.lat, p.lng]); setTimeout(() => { cardPan = false; }, 1500); // 지도가 안 움직여 이벤트가 없을 때 대비
  api.log("card_swipe", { type: p.type });
}
function thumb(p, size) {
  const img = safeUrl(p.photo_url), st = size ? `style="width:${size}px;height:${size}px"` : "";
  return `<div class="thumb ${p.type}" ${st}>${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : emoji(p.category)}</div>`;
}
function startGeo() {
  if (!navigator.geolocation) { $("#locLabel").textContent = "위치 사용 불가"; return; }
  let first = true;
  navigator.geolocation.watchPosition(pos => {
    state.pos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    if (!meMarker) meMarker = map.overlay(state.pos.lat, state.pos.lng, '<div class="me-dot"></div>', { anchor: "center", z: 5, clickable: false });
    else meMarker.setLatLng(state.pos.lat, state.pos.lng);
    if (first) { first = false; map.setView([state.pos.lat, state.pos.lng], 17); reverse(state.pos).then(l => { state.placeLabel = l; $("#locLabel").textContent = (l || "현재 위치") + " 근처"; }); }
    renderCards();
  }, () => { $("#locLabel").textContent = "위치 권한 없음 · 지도 중심 기준"; }, { enableHighAccuracy: true, maximumAge: 15000 });
}
const reverse = ll => map.reverse(ll);

/* ---------------- sheets ---------------- */
function sheet(html, onClose) {
  closeSheet();
  const v = document.createElement("div"); v.className = "veil"; v.id = "veil";
  v.innerHTML = `<div class="sheet" role="dialog"><div class="grab"></div><button class="close" aria-label="닫기">${icon("x", 18)}</button>${html}</div>`;
  v.addEventListener("click", e => { if (e.target === v || e.target.closest(".close")) { closeSheet(); onClose && onClose(); } });
  $("#sheetRoot").appendChild(v);
  return v.querySelector(".sheet");
}
function closeSheet() { $("#veil")?.remove(); state.openChat = null; }

/* filter */
function openFilter() {
  const f = state.filter, tmp = { cats: new Set(f.cats), colors: new Set(f.colors), days: f.days };
  const s = sheet(`<h3>필터</h3>
    <label class="f">종류</label><div class="chips" id="fc">${CATS.map(([c, e]) => `<button class="chip${tmp.cats.has(c) ? " on" : ""}" data-v="${c}">${icon(e, 16)}${c}</button>`).join("")}</div>
    <label class="f">색상</label><div class="chips" id="fo">${COLORS.map(([c, h]) => `<button class="chip${tmp.colors.has(c) ? " on" : ""}" data-v="${c}"><i class="sw" style="background:${h}"></i>${c}</button>`).join("")}</div>
    <label class="f">기간</label><div class="chips" id="fd">${[[0, "전체"], [1, "24시간"], [3, "3일"], [7, "7일"], [30, "30일"]].map(([d, l]) => `<button class="chip${tmp.days === d ? " on" : ""}" data-v="${d}">${l}</button>`).join("")}</div>
    <div class="btns"><button class="btn ghost" id="fReset">초기화</button><button class="btn" id="fApply">적용하기</button></div>`);
  const toggle = (box, set) => s.querySelector(box).addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; b.classList.toggle("on"); set.has(b.dataset.v) ? set.delete(b.dataset.v) : set.add(b.dataset.v); });
  toggle("#fc", tmp.cats); toggle("#fo", tmp.colors);
  s.querySelector("#fd").addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; s.querySelectorAll("#fd .chip").forEach(x => x.classList.remove("on")); b.classList.add("on"); tmp.days = +b.dataset.v; });
  s.querySelector("#fReset").onclick = () => { Object.assign(state.filter, { cats: new Set(), colors: new Set(), days: 0 }); afterFilter(); };
  s.querySelector("#fApply").onclick = () => { Object.assign(state.filter, tmp); api.log("filter_apply", { cats: [...tmp.cats], colors: [...tmp.colors], days: tmp.days }); afterFilter(); };
}
function afterFilter() {
  closeSheet(); renderMap();
  const n = state.filter.cats.size + state.filter.colors.size + (state.filter.days ? 1 : 0);
  $("#filterCount").textContent = n; $("#filterCount").classList.toggle("hidden", !n);
}

/* post form */
let draft = null;
function newDraft(type) {
  return { type, photoBlob: null, photoUrl: "", b64: "", ai: null, analyzing: false, category: "", color: "", title: "", description: "",
    lat: here().lat, lng: here().lng, place: state.pos ? state.placeLabel : "", whenLocal: toLocal(new Date()), reward: "" };
}
const toLocal = d => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
function openPost(type) {
  if (!state.me.nick) { askNick(() => openPost(type)); return; }
  if (!draft || draft.type !== type) draft = newDraft(type);
  renderPost();
}
function renderPost() {
  const d = draft, lost = d.type === "lost";
  const aiC = d.ai && !d.ai.demo && !d.ai.error ? d.ai : null;
  if (lost && !d.radius) d.radius = 1000;
  const s = sheet(`<h3>${lost ? "분실핑 등록" : "목격핑 올리기"} ${typeTag(d.type)}</h3>
    <div class="${d.analyzing ? "analyzing" : ""}"><button class="photo-drop" id="pDrop" type="button" style="width:100%">${d.photoUrl ? `<img src="${esc(d.photoUrl)}" alt="">` : `<div>${icon("image-plus", 28, 1.8)}<b>${lost ? "잃어버린 물건 사진 (있으면 매칭 정확도↑)" : "사진 찍기 / 고르기 (필수)"}</b><small>AI가 종류·색·특징을 자동으로 채워요</small></div>`}</button></div>
    <div id="aiBox">${aiBoxHtml()}</div>
    <label class="f">종류 <small>${aiC ? "AI가 골랐어요 · 틀리면 바꿔주세요" : "골라주세요"}</small></label><div class="chips" id="pc">${CATS.map(([c, e]) => `<button class="chip${d.category === c ? " on" : ""}${aiC && aiC.category === c ? " ai-pick" : ""}" data-v="${c}">${icon(e, 16)}${c}</button>`).join("")}</div>
    <label class="f">색상</label><div class="chips" id="po">${COLORS.map(([c, h]) => `<button class="chip${d.color === c ? " on" : ""}${aiC && aiC.color === c ? " ai-pick" : ""}" data-v="${c}"><i class="sw" style="background:${h}"></i>${c}</button>`).join("")}</div>
    <label class="f">제목 <small>${aiC ? "AI 제안 · 고쳐도 돼요" : "직접 입력"}</small></label><input class="in" id="pTitle" maxlength="30" value="${esc(d.title)}" placeholder="예: 갈색 가죽 반지갑">
    <label class="f">메모 <small>선택 · 직접 입력 · 비우면 AI 설명이 들어가요</small></label><textarea class="in" id="pDesc" maxlength="400" placeholder="${lost ? "특징, 잃어버린 상황 등" : "어디서 어떤 상태로 봤는지"}">${esc(d.description)}</textarea>
    <label class="f">${lost ? "어디서 잃어버렸나요?" : "어디서 봤나요?"} <small>직접 입력</small></label><div class="in" style="display:flex;align-items:center;gap:8px;overflow:hidden;white-space:nowrap">${icon("map-pin", 18)}<span style="overflow:hidden;text-overflow:ellipsis">${esc(d.place || "현재 위치")}</span></div>
    <div class="btns" style="margin-top:8px"><button class="btn ghost sm" id="pSearch">${icon("search", 16)}장소 검색</button><button class="btn ghost sm" id="pPick">${icon("map", 16)}지도에서 고르기</button></div>
    ${lost ? `<label class="f">찾는 범위 <small>정확한 곳을 몰라도 괜찮아요</small></label><div class="chips" id="pr">${RANGES.map(([m, l]) => `<button class="chip${+d.radius === m ? " on" : ""}" data-v="${m}">${l}</button>`).join("")}</div>
    <div class="range-map" id="pRangeMap" aria-label="찾는 범위 지도"></div><div class="range-cap" id="prWalk">${walkLabel(+d.radius)}</div>
    <div class="meta" style="margin-top:6px">이 범위 안의 목격핑과 먼저 비교해요. 범위 밖이어도 사진이 아주 비슷하면 따로 알려드려요.</div>` : ""}
    ${lost ? `<label class="f">잃어버린 시각 <small>직접 입력</small></label><input class="in" type="datetime-local" id="pWhen" value="${esc(d.whenLocal)}">
    <label class="f">사례금 <small>선택</small></label><input class="in" id="pReward" inputmode="numeric" placeholder="예: 30000" value="${esc(d.reward)}">` : ""}
    <button class="btn ${lost ? "lost" : "sight"}" id="pSubmit">${lost ? `${icon("search", 20)}분실핑 등록하기` : `${icon("camera", 22)}목격핑 등록하기`}</button>`, () => {});
  s.querySelector("#pDrop").onclick = () => { $("#fileInput").value = ""; $("#fileInput").click(); };
  const single = (box, key) => s.querySelector(box).addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; s.querySelectorAll(box + " .chip").forEach(x => x.classList.remove("on")); b.classList.add("on"); d[key] = b.dataset.v; });
  single("#pc", "category"); single("#po", "color");
  if (lost) {
    single("#pr", "radius");
    const prev = rangePreview(s.querySelector("#pRangeMap"), [d.lat, d.lng], +d.radius);
    s.querySelector("#pr").addEventListener("click", async e => { if (!e.target.closest(".chip")) return; s.querySelector("#prWalk").textContent = walkLabel(+d.radius); (await prev)?.set(+d.radius); });
  }
  if (lost) tip("reward", s.querySelector("#pReward"), "사례금은 선택이에요", `<p>사례금을 걸어 두면 본 사람이 더 적극적으로 핑을 올려 줘요.</p><p class="mut">물건을 찾은 뒤 채팅에서 전달해요. 지금은 실제 결제가 아닌 시뮬레이션이에요.</p>`);
  const sync = () => { d.title = s.querySelector("#pTitle").value; d.description = s.querySelector("#pDesc").value; if (lost) { d.whenLocal = s.querySelector("#pWhen").value; d.reward = s.querySelector("#pReward").value.replace(/\D/g, ""); } };
  s.addEventListener("input", sync);
  s.querySelector("#pPick").onclick = () => { sync(); closeSheet(); startPicker(d); };
  s.querySelector("#pSearch").onclick = () => { sync(); closeSheet();
    openSearch({ title: lost ? "어디서 잃어버렸나요?" : "어디서 봤나요?", near: d, onPick: pl => { d.lat = pl.lat; d.lng = pl.lng; d.place = pl.name; renderPost(); }, onCancel: renderPost }); };
  s.querySelector("#pSubmit").onclick = () => { sync(); submitPost(s.querySelector("#pSubmit")); };
  s.querySelector("#aiRetry")?.addEventListener("click", () => { sync(); runAnalyze(true); });
}
function aiBoxHtml() {
  const d = draft;
  if (d.analyzing) return `<div class="ai-box"><div class="hd"><span class="spin"></span>AI가 사진을 보고 있어요</div>종류·색·특징을 찾는 중이에요. 몇 초 걸려요.</div>`;
  if (!d.ai) return "";
  if (d.ai.error) {
    const busy = /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|quota/i.test(d.ai.error);
    return `<div class="warn">${icon("triangle-alert", 18)}<span>${busy ? "AI가 잠시 바빠요. 조금 뒤에 다시 분석하거나 직접 입력해주세요." : "AI가 사진을 분석하지 못했어요. 다시 시도하거나 직접 입력해주세요."}</span></div>
      <button class="btn soft" id="aiRetry" style="margin-top:8px">${icon("rotate-ccw", 18)}다시 분석하기</button>`;
  }
  if (d.ai.demo) return `<div class="ai-box"><div class="hd">${icon("sparkles", 16)}데모 모드</div>실제 AI 분석은 꺼져 있어요. Supabase 연결 후 동작해요.</div>`;
  return `<div class="ai-box"><div class="hd">${icon("sparkles", 16)}AI가 사진을 보고 채웠어요<small>틀리면 고쳐주세요</small></div><b style="color:var(--text)">${esc(d.ai.title)}</b> — ${esc(d.ai.description)}${(d.ai.features || []).length ? `<br><small>특징: ${esc(d.ai.features.join(", "))}</small>` : ""}</div>
    ${d.ai.privacy_warning ? `<div class="warn">${icon("triangle-alert", 18)}<span>개인정보가 보일 수 있어요: ${esc(d.ai.privacy_warning)}. 다시 찍는 걸 권장해요.</span></div>` : ""}`;
}
$("#fileInput").addEventListener("change", async e => {
  const file = e.target.files[0]; if (!file || !draft) return;
  try {
    const { blob, dataUrl } = await compress(file);
    Object.assign(draft, { photoBlob: blob, photoUrl: dataUrl, b64: dataUrl.split(",")[1], analyzing: true, ai: null });
    renderPost();
    await runAnalyze();
  } catch { toast("이 사진은 열 수 없어요. 다른 사진을 골라주세요"); }
});
async function runAnalyze(retry) {
  const d = draft; if (!d?.b64) return;
  d.analyzing = true; d.ai = null; if ($("#veil")) renderPost();
  const t0 = performance.now();
  try {
    const ai = await api.analyze(d.b64, d.type);
    d.ai = ai;
    if (!ai.demo) { d.category = ai.category; d.color = ai.color; if (!d.title) d.title = ai.title || ""; }
    api.log("ai_analyze", { ms: Math.round(performance.now() - t0), category: ai.category, color: ai.color, confidence: ai.confidence, privacy: !!ai.privacy_warning, retry: !!retry });
  } catch (err) { d.ai = { error: err.message }; api.log("ai_analyze_fail", { error: String(err.message).slice(0, 200), retry: !!retry }); }
  d.analyzing = false;
  if (draft === d && $("#veil")) renderPost();
}
function compress(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1024 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL("image/jpeg", .82);
      c.toBlob(blob => res({ blob, dataUrl }), "image/jpeg", .82);
    };
    img.onerror = rej; img.src = url;
  });
}
function startPicker(d) {
  ["#fabs", ".drawer"].forEach(s => $(s).classList.add("hidden"));
  $("#crosshair").classList.remove("hidden"); $("#pickerBar").classList.remove("hidden");
  map.setView([d.lat, d.lng], 18);
  const end = () => { ["#fabs", ".drawer"].forEach(s => $(s).classList.remove("hidden")); $("#crosshair").classList.add("hidden"); $("#pickerBar").classList.add("hidden"); };
  $("#pickCancel").onclick = () => { end(); renderPost(); };
  $("#pickOk").onclick = async () => {
    const c = map.getCenter(); d.lat = c.lat; d.lng = c.lng; d.place = "선택한 위치"; end(); renderPost();
    d.place = (await reverse({ lat: c.lat, lng: c.lng })) || "선택한 위치"; if ($("#veil") && draft === d) renderPost();
  };
}
async function submitPost(btn) {
  const d = draft, lost = d.type === "lost";
  if (!lost && !d.photoBlob) return toast("목격핑은 사진이 꼭 필요해요");
  if (!d.category) return toast("종류를 골라주세요");
  if (lost && !d.photoBlob && !d.title.trim()) return toast("사진이 없으면 제목을 적어주세요");
  if (d.analyzing) return toast("AI 분석이 끝날 때까지 잠시만요");
  btn.disabled = true; btn.innerHTML = '<span class="spin"></span>등록 중…';
  try {
    const photo_url = d.photoBlob ? await api.upload(d.photoBlob) : null;
    const ai = d.ai && !d.ai.error && !d.ai.demo ? d.ai : null;
    const row = {
      type: d.type, category: d.category, color: d.color || null,
      title: d.title.trim() || ai?.title || d.category, description: d.description.trim() || null,
      ai_description: ai?.description || null, ai_tags: ai?.features || null, photo_url,
      lat: d.lat, lng: d.lng, place_label: d.place || null, nickname: state.me.nick,
      happened_at: lost && d.whenLocal ? new Date(d.whenLocal).toISOString() : new Date().toISOString(),
      reward: lost ? Math.min(1e6, +d.reward || 0) : 0,
      ...(lost ? { search_radius_m: +d.radius || 1000 } : {}),
    };
    const p = await api.create(row);
    api.log("ping_created", { type: d.type, has_photo: !!photo_url, ai_used: !!ai,
      ai_category_kept: ai ? ai.category === d.category : null, ai_color_kept: ai ? ai.color === d.color : null,
      ai_title_kept: ai ? row.title === ai.title : null, desc_by_ai: ai ? !d.description.trim() : null });
    state.pings.unshift(p); draft = null; closeSheet(); renderAll();
    map.setView([p.lat, p.lng], 17);
    toast("등록됐어요. AI가 매칭 후보를 찾고 있어요");
    try {
      const r = await api.match(p.id);
      api.log("match_run", { ping: p.id, found: r.matches.length, checked: r.checked });
      state.matches = await api.matches(); renderAll();
      const best = matchesOf(p)[0];
      if (r.matches.length && best) showIsland(best);
      if (!(r.matches.length && best)) tip("alert", $("#bellBtn"), "매칭되면 여기로 알려드려요", `<p>비슷한 ${lost ? "목격핑" : "분실핑"}이 새로 올라와 AI가 매칭하면, 이 종과 화면 위 알림으로 알려드려요. 매칭된 상대와는 <b>채팅</b> 탭에서 바로 대화할 수 있어요.</p><p class="mut">지금은 이 페이지가 열려 있을 때 알림이 와요. 가끔 들어와 종을 확인해 주세요.</p>`, { wait: 1500 });
      else toast(r.matches.length ? `비슷한 ${lost ? "목격핑" : "분실핑"} ${r.matches.length}건을 찾았어요. 종 아이콘을 확인해보세요` : `아직 비슷한 핑이 없어요. 새로 올라오면 다시 비교해요`, 4000);
    } catch (err) { toast("매칭 중 오류: " + err.message, 4000); }
  } catch (err) { btn.disabled = false; btn.textContent = "다시 시도"; toast("등록 실패: " + err.message, 4000); }
}
function askNick(then) {
  const s = sheet(`<h3>닉네임을 정해주세요</h3><p class="sub">핑과 랭킹에 표시돼요. 실명은 피해주세요.</p>
    <input class="in" id="nk" maxlength="12" placeholder="예: 관악 파인더"><button class="btn" id="nkOk">시작하기</button>`);
  s.querySelector("#nkOk").onclick = () => { const v = s.querySelector("#nk").value.trim(); if (!v) return; setNick(v); closeSheet(); then && then(); };
}
function setNick(v) { state.me.nick = v.slice(0, 12); store.set("cp_nick", state.me.nick); $("#nickInput").value = state.me.nick; }

/* detail */
function matchesOf(p) { return state.matches.filter(m => m.lost_id === p.id || m.sight_id === p.id).sort((a, b) => b.score - a.score); }
function openDetail(id) {
  const p = byId(id); if (!p) return;
  const img = safeUrl(p.photo_url), ms = matchesOf(p), own = mine(p);
  const s = sheet(`
    ${img ? `<img class="hero-img" src="${esc(img)}" alt="">` : `<div class="hero-emoji thumb ${p.type}" style="width:100%">${emoji(p.category, 64)}</div>`}
    <div class="tags" style="margin-top:12px">${typeTag(p.type)}${p.reward ? `<span class="tag gold">사례금 ${won(p.reward)}</span>` : ""}${p.is_demo ? '<span class="tag demo">예시 데이터</span>' : ""}${p.status === "resolved" ? '<span class="tag done">해결됨</span>' : ""}</div>
    <h3 style="margin-top:6px">${esc(p.title || p.category)}</h3>
    <dl class="kv"><dt>종류</dt><dd style="display:flex;align-items:center;gap:6px">${emoji(p.category, 18)}${esc(p.category)}</dd><dt>색상</dt><dd>${esc(p.color || "-")}</dd>
      <dt>위치</dt><dd>${esc(p.place_label || "-")} · ${dist(p)}</dd>${p.type === "lost" ? `<dt>찾는 범위</dt><dd>${p.search_radius_m ? esc(rangeLabel(p.search_radius_m)) : "기본 범위"}</dd>` : ""}<dt>${p.type === "lost" ? "잃어버린 때" : "목격한 때"}</dt><dd>${ago(p.happened_at || p.created_at)}</dd><dt>올린 사람</dt><dd>${esc(p.nickname)}</dd></dl>
    ${p.type === "lost" ? `<div class="range-map" id="dRangeMap" aria-label="찾는 범위 지도"></div><div class="range-cap">${walkLabel(rangeM(p))}</div>` : ""}
    ${p.description ? `<p>${esc(p.description)}</p>` : ""}
    ${p.ai_description ? `<div class="ai-box"><div class="hd">${icon("sparkles", 16)}AI 사진 분석</div>${esc(p.ai_description)}${(p.ai_tags || []).length ? `<br><small>특징: ${esc(p.ai_tags.join(", "))}</small>` : ""}</div>` : ""}
    ${p.type === "lost" && PETS.includes(p.category) ? `<button class="btn ghost" id="dRoute">${icon("paw-print", 18)}목격 기록으로 이동 경로 보기</button>` : ""}
    <h3 style="font-size:19px;font-weight:700;margin-top:24px;justify-content:space-between">AI 매칭 ${ms.length}건${ms.length ? '<small class="meta" style="font-weight:500">유사도 높은 순</small>' : ""}</h3>
    <div id="dMatches">${ms.length ? ms.map(m => matchRow(m, p)).join("") : `<div class="meta">아직 매칭된 ${p.type === "lost" ? "목격핑" : "분실핑"}이 없어요.</div>`}</div>
    ${!own ? `<button class="btn ${p.type === "lost" ? "sight" : "lost"}" id="dHelp">${p.type === "lost" ? `${icon("camera", 22)}이거 본 것 같아요` : `${icon("search", 20)}내 물건 같아요`}</button>` : ""}
    ${returnedBy(p) ? `<div class="ai-box"><div class="hd">${icon("party-popper", 16)}주인이 찾았어요</div>분실한 분이 이 목격핑 덕분에 찾았다고 알려줬어요. 지도에서는 숨겨졌어요.</div>` : ""}
    ${own ? `<div class="btns">${p.status === "open"
      ? `<button class="btn" id="dDone">${icon("circle-check", 20)}${p.type === "lost" ? "찾았어요" : "주인에게 전달했어요"}</button>`
      : `<button class="btn soft" id="dReopen">${icon("rotate-ccw", 18)}다시 열기</button>`}<button class="btn ghost" id="dDel">${icon("trash-2", 18)}삭제</button></div>` : ""}`);
  s.querySelector("#dRoute")?.addEventListener("click", () => { closeSheet(); showRoute(p); });
  tip("route", s.querySelector("#dRoute"), "반려동물 이동 경로", `<p>목격핑이 이어질 때마다 시간 순서대로 경로를 그리고, 다음에 있을 만한 곳을 추정해 지도에 보여 줘요.</p>`);
  s.querySelector("#dHelp")?.addEventListener("click", () => { const t = p.type === "lost" ? "sight" : "lost"; draft = newDraft(t); draft.category = p.category; draft.color = p.color || ""; openPost(t); });
  s.querySelector("#dDone")?.addEventListener("click", () => (p.type === "lost" ? askHowFound(p) : resolvePing(p, null)));
  if (p.type === "lost") rangePreview(s.querySelector("#dRangeMap"), [p.lat, p.lng], rangeM(p));
  s.querySelector("#dReopen")?.addEventListener("click", () => reopenPing(p));
  s.querySelector("#dDel")?.addEventListener("click", async e => {
    if (e.target.dataset.sure !== "1") { e.target.dataset.sure = "1"; e.target.textContent = "한 번 더 누르면 삭제"; return; }
    await api.remove(p.id); state.pings = state.pings.filter(x => x.id !== p.id); closeSheet(); renderAll(); toast("삭제했어요");
  });
  s.querySelector("#dMatches").addEventListener("click", e => {
    const b = e.target.closest("button[data-act]"); if (!b) return;
    const m = state.matches.find(x => x.id === b.dataset.m);
    if (b.dataset.act === "open") openDetail(b.dataset.p);
    if (b.dataset.act === "chat") openChat(m);
    if (b.dataset.act === "yes" || b.dataset.act === "no") setVerdict(m, b.dataset.act === "yes" ? "correct" : "wrong", () => openDetail(p.id));
  });
}
/* 해결·되돌리기 */
function askHowFound(p) {
  const ms = matchesOf(p).filter(m => m.verdict !== "wrong" && byId(m.sight_id));
  if (!ms.length) return resolvePing(p, null);
  const s = sheet(`<h3>어떻게 찾았나요?</h3>
    <p class="meta" style="margin:4px 0 12px">목격핑 덕분에 찾았다면 골라주세요. 그 목격핑도 지도에서 함께 정리돼요.</p>
    ${ms.map(m => { const o = byId(m.sight_id); return `<button class="row" data-found="${esc(m.id)}">${thumb(o, 48)}<div class="grow"><h4 style="margin:0">${esc(o.title || o.category)}</h4><div class="meta">${esc(o.nickname)} · AI 유사도 ${Math.round(m.score)}</div></div>${icon("chevron-right", 18)}</button>`; }).join("")}
    <button class="btn ghost" data-found="none">${icon("circle-check", 18)}다른 방법으로 찾았어요</button>`);
  s.addEventListener("click", e => {
    const b = e.target.closest("[data-found]"); if (!b) return;
    resolvePing(p, b.dataset.found === "none" ? null : state.matches.find(m => m.id === b.dataset.found));
  });
}
async function resolvePing(p, viaMatch) {
  try {
    if (viaMatch && viaMatch.verdict !== "correct") { await api.verdict(viaMatch.id, "correct"); viaMatch.verdict = "correct"; }
    await api.update(p.id, { status: "resolved" }); p.status = "resolved";
    api.log("resolved", { type: p.type, reward: p.reward, via_match: viaMatch?.id || null, score: viaMatch?.score ?? null });
    closeSheet(); renderAll();
    toast(p.type === "lost" ? "축하해요! 찾은 걸로 표시했어요" : "고마워요! 전달 완료로 표시했어요", 6000, { label: "되돌리기", run: () => reopenPing(p, true) });
  } catch (e) { toast("저장 실패: " + e.message); }
}
async function reopenPing(p, undo) {
  try {
    await api.update(p.id, { status: "open" }); p.status = "open";
    api.log("reopened", { type: p.type, undo: !!undo });
    closeSheet(); renderAll(); toast("다시 열었어요. 지도에 다시 보여요");
  } catch (e) { toast("저장 실패: " + e.message); }
}
function matchRow(m, base) {
  const otherId = m.lost_id === base.id ? m.sight_id : m.lost_id, o = byId(otherId); if (!o) return "";
  const canAct = myMatch(m), sc = Math.max(0, Math.min(100, Math.round(m.score)));
  return `<div class="match">
    <button class="top-row" data-act="open" data-p="${esc(o.id)}">${thumb(o, 56)}<div class="grow">${typeTag(o.type)}<h4>${esc(o.title || o.category)}</h4><div class="meta">${dist(o)} · ${ago(o.created_at)} · ${esc(o.nickname)}</div></div>
      <div class="sim"><small>AI 유사도</small><b>${sc}<span>/100</span></b></div></button>
    <div class="bar"><i style="width:${sc}%"></i></div>
    ${rangeOf(base, o).inside ? "" : `<div class="out-range">${icon("map-pin", 14)}찾는 범위 밖(${rangeOf(base, o).d < 1 ? Math.round(rangeOf(base, o).d * 1000) + "m" : rangeOf(base, o).d.toFixed(1) + "km"})이지만 사진이 아주 비슷해요</div>`}
    ${m.reason ? `<div class="why"><b>왜 비슷한가요?</b>${esc(m.reason)}</div>` : ""}
    <div class="note">같은 물건일 확률이 아니라, 사진·위치·시간이 얼마나 비슷한지 나타낸 점수예요.</div>
    ${canAct && m.verdict !== "wrong" ? `<button class="btn" style="margin:0" data-act="chat" data-m="${esc(m.id)}">${icon("message-circle", 20)}채팅으로 확인하기</button>` : ""}
    ${canAct ? (m.verdict ? `<div class="meta">내 판정: ${m.verdict === "correct" ? "맞아요" : "아니에요"}</div>` : `<div class="fb"><span>이 매칭이 맞나요?</span><button class="btn soft" data-act="yes" data-m="${esc(m.id)}">맞아요</button><button class="btn ghost" data-act="no" data-m="${esc(m.id)}">아니에요</button></div>`) : ""}
  </div>`;
}
async function setVerdict(m, v, then) {
  try { await api.verdict(m.id, v); m.verdict = v; api.log("verdict", { match: m.id, score: m.score, rule: m.rule_score, verdict: v }); toast(v === "correct" ? "고마워요! 채팅으로 연결해볼까요?" : "알려줘서 고마워요. AI 개선에 쓸게요"); then && then(); }
  catch (e) { toast("저장 실패: " + e.message); }
}

/* pet route */
function showRoute(p) {
  routeLayer?.clear(); routeLayer = map.group();
  const sights = matchesOf(p).filter(m => m.verdict !== "wrong").map(m => byId(m.sight_id)).filter(Boolean)
    .sort((a, b) => new Date(a.happened_at || a.created_at) - new Date(b.happened_at || b.created_at));
  const pts = [p, ...sights].map(x => [x.lat, x.lng]);
  routeLayer.polyline(pts, css("--lost") || css("--primary-strong")); // --lost·--gold 토큰이 리뉴얼 때 없어져 색이 비던 문제 보완
  sights.forEach((s, i) => routeLayer.overlay(s.lat, s.lng, `<div class="pill route-tag">${i + 1} · ${ago(s.happened_at || s.created_at)}</div>`, { anchor: "below", clickable: false }));
  let center = pts[pts.length - 1], radius = 300, note = "목격 기록이 없어 잃어버린 곳 주변 300m를 표시했어요";
  if (sights.length >= 1) {
    const a = pts[pts.length - 2], b = pts[pts.length - 1];
    center = [b[0] + (b[0] - a[0]) * .5, b[1] + (b[1] - a[1]) * .5];
    radius = Math.max(150, km({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] }) * 1000 * .8);
    note = `최근 목격 ${sights.length}건의 방향을 이어 다음 위치를 단순 추정했어요 (반경 ${Math.round(radius)}m)`;
  }
  routeLayer.circle(center, radius, css("--gold") || css("--primary"));
  map.fit([...pts, center]);
  api.log("route_view", { ping: p.id, sightings: sights.length });
  toast(note, 5000);
  const bar = document.createElement("button"); bar.className = "pill"; bar.textContent = "경로 닫기  ✕";
  bar.style.cssText = "position:absolute;left:50%;top:60px;transform:translateX(-50%);z-index:600";
  bar.onclick = () => { routeLayer.clear(); bar.remove(); }; $("#s-map").appendChild(bar);
}

/* bell */
function myMatches() { return state.matches.filter(myMatch).sort((a, b) => b.created_at.localeCompare(a.created_at)); }
function updateBadges() {
  const n = myMatches().filter(m => new Date(m.created_at).getTime() > state.lastSeen).length;
  $("#bellBadge").textContent = n; $("#bellBadge").classList.toggle("hidden", !n);
}
function openBell() {
  const list = myMatches();
  state.lastSeen = Date.now(); store.set("cp_seen", state.lastSeen); updateBadges();
  const s = sheet(`<h3>AI 매칭 알림</h3>${list.length ? list.map(m => {
    const l = byId(m.lost_id), si = byId(m.sight_id); if (!l || !si) return "";
    const other = mine(l) ? si : l;
    return `<button class="row" data-p="${esc(other.id)}">${thumb(other, 56)}<div class="grow"><div class="tags">${typeTag(other.type)}<span class="tag ai">${icon("sparkles", 12)}AI 매칭</span></div><h4>${esc(other.title || other.category)}</h4><div class="meta">내 ${mine(l) ? "분실핑" : "목격핑"} “${esc((mine(l) ? l : si).title)}”과 비슷해요 · ${ago(m.created_at)}</div></div><div class="sim"><small>유사도</small><b>${Math.round(m.score)}</b></div></button>`;
  }).join("") : `<div class="empty">아직 매칭 알림이 없어요.<br>핑을 올리면 AI가 비슷한 핑을 찾아 알려드려요.</div>`}`);
  s.addEventListener("click", e => { const b = e.target.closest(".row"); if (b) openDetail(b.dataset.p); });
}

/* 새 매칭 알림 카드 — 흰 카드 + 버터 옐로우 (Cult UI「Dynamic Island」 흐름을 리뉴얼 색으로) */
let islandT;
function showIsland(m) {
  const l = byId(m.lost_id), si = byId(m.sight_id);
  if (!l || !si) { toast(`새 AI 매칭이 있어요 (유사도 ${Math.round(m.score)}) — 종 아이콘을 눌러보세요`, 4000); return; }
  const own = mine(l) ? l : si, other = own === l ? si : l, el = $("#island");
  document.querySelectorAll(".toast").forEach(t => t.remove());
  el.innerHTML = `<div class="top-row"><div class="th">${thumb(other, 48)}<span class="spark">${icon("sparkles", 11)}</span></div>
      <div style="min-width:0;flex:1"><div class="kicker">새 AI 매칭 · 유사도 ${Math.round(m.score)}</div><b>내 ${own.type === "lost" ? "분실핑" : "목격핑"}과 비슷한 ${other.type === "lost" ? "분실핑" : "목격핑"}</b></div>
      <button class="x" type="button" data-a="close" aria-label="알림 닫기">${icon("x", 18)}</button></div>
    <button class="btn" type="button" data-a="open">확인하기</button>`;
  el.classList.remove("hidden");
  el.onclick = e => {
    const a = e.target.closest("button")?.dataset.a;
    if (a === "open") { hideIsland(); api.log("island_open", { match: m.id, score: m.score }); openDetail(own.id); }
    if (a === "close") hideIsland();
  };
  clearTimeout(islandT); islandT = setTimeout(hideIsland, 12000);
  api.log("island_show", { match: m.id, score: m.score });
}
function hideIsland() { clearTimeout(islandT); $("#island").classList.add("hidden"); }

/* feed */
function renderFeed() {
  const q = $("#feedSearch").value.trim().toLowerCase();
  let list = state.pings.filter(p => p.type === "lost" && p.status === "open")
    .filter(p => !q || [p.title, p.description, p.ai_description, p.category, p.color, p.place_label].join(" ").toLowerCase().includes(q));
  if (state.feedSort === "near") list.sort((a, b) => km(here(), a) - km(here(), b));
  if (state.feedSort === "reward") list.sort((a, b) => b.reward - a.reward);
  $("#feedList").innerHTML = list.length ? list.map(p => `<button class="row" data-p="${esc(p.id)}">${thumb(p)}<div class="grow">
    <div>${p.reward ? `<span class="tag gold">${won(p.reward)}</span>` : ""}${p.is_demo ? '<span class="tag demo">예시</span>' : ""}<span class="tag lost">${esc(p.category)}</span></div>
    <h4>${esc(p.title)}</h4><div class="meta">${esc(p.place_label || "")} · ${dist(p)} · ${ago(p.created_at)} · 매칭 ${matchesOf(p).length}</div></div></button>`).join("")
    : `<div class="empty">${q ? "검색 결과가 없어요" : "아직 분실핑이 없어요"}</div>`;
}

/* chat */
function renderChatList() {
  const list = myMatches().filter(m => m.verdict !== "wrong");
  $("#chatList").innerHTML = list.length ? list.map(m => {
    const l = byId(m.lost_id), si = byId(m.sight_id); if (!l || !si) return "";
    const other = mine(l) ? si : l;
    return `<button class="row" data-m="${esc(m.id)}">${thumb(l)}<div class="grow"><h4>${esc(l.title)}</h4><div class="meta">${esc(other.nickname)} · 유사도 ${Math.round(m.score)}${l.reward ? " · 사례금 " + won(l.reward) : ""}</div></div>${icon("chevron-right", 20)}</button>`;
  }).join("") : `<div class="empty">매칭된 상대가 생기면 여기서 대화할 수 있어요.</div>`;
}
async function openChat(m) {
  const l = byId(m.lost_id), si = byId(m.sight_id), iAmLoser = mine(l);
  const s = sheet(`<h3>${esc(l.title)}</h3>
    <div class="chat"><div class="msgs" id="msgs"><div class="meta" style="text-align:center">불러오는 중…</div></div>
    ${iAmLoser && l.reward ? `<button class="btn ghost sm" id="rwBtn" style="margin-top:6px">${icon("gift", 18)}사례금 ${won(l.reward)} 보내기 (시뮬레이션)</button>` : ""}
    <form class="composer" id="cmp"><input class="in" id="cmpIn" maxlength="500" placeholder="메시지" autocomplete="off"><button class="btn" aria-label="전송">${icon("send", 18)}</button></form></div>`);
  state.openChat = m.id;
  const msgs = await api.messages(m.id);
  const box = s.querySelector("#msgs"); box.innerHTML = msgs.length ? "" : `<div class="meta" style="text-align:center">매칭된 상대에게 먼저 인사해보세요. 만날 땐 사람이 많은 공개된 장소에서!</div>`;
  msgs.forEach(appendMsg);
  s.querySelector("#cmp").onsubmit = async e => {
    e.preventDefault(); const v = s.querySelector("#cmpIn").value.trim(); if (!v) return;
    s.querySelector("#cmpIn").value = "";
    try { await api.send(m.id, v); api.log("chat_sent", { match: m.id }); } catch (err) { toast("전송 실패: " + err.message); }
  };
  s.querySelector("#rwBtn")?.addEventListener("click", async e => {
    if (e.target.dataset.sure !== "1") { e.target.dataset.sure = "1"; e.target.textContent = "한 번 더 누르면 전달 처리돼요"; return; }
    await api.send(m.id, `사례금 ${won(l.reward)} 전달 완료 (시뮬레이션 — 실제 결제 아님)`, "reward");
    api.log("reward_sent", { match: m.id, amount: l.reward }); e.target.remove();
  });
}
function appendMsg(msg) {
  const box = $("#msgs"); if (!box) return;
  box.querySelector(".meta")?.remove();
  const d = document.createElement("div");
  d.className = "msg" + (msg.kind === "reward" ? " reward" : msg.sender_id === state.me.id ? " me" : "");
  const sm = document.createElement("small"); sm.textContent = (msg.sender_id === state.me.id ? "나" : msg.nickname) + " · " + ago(msg.created_at);
  d.append(document.createTextNode(msg.body), sm); box.appendChild(d); box.scrollTop = box.scrollHeight;
}

/* me */
async function renderMe() {
  $("#nickInput").value = state.me.nick;
  const my = state.pings.filter(mine), mm = myMatches();
  $("#myStats").innerHTML = `<div><b>${my.length}</b><span>내 핑</span></div><div><b>${my.filter(p => p.type === "sight").length}</b><span>목격 제보</span></div><div><b>${mm.length}</b><span>AI 매칭</span></div>`;
  $("#myList").innerHTML = my.length ? my.map(p => `<button class="row" data-p="${esc(p.id)}">${thumb(p)}<div class="grow"><div class="tags">${typeTag(p.type)}${p.status === "resolved" ? '<span class="tag done">해결</span>' : returnedBy(p) ? '<span class="tag done">주인 찾음</span>' : ""}</div><h4>${esc(p.title)}</h4><div class="meta">${ago(p.created_at)} · 매칭 ${matchesOf(p).length}</div></div></button>`).join("") : `<div class="meta">아직 올린 핑이 없어요.</div>`;
  const r = await api.ranking();
  $("#rankList").innerHTML = r.length ? r.slice(0, 10).map((x, i) => `<div class="row"${x.nickname === state.me.nick ? ' style="border-color:var(--primary)"' : ""}><span class="rank${i < 3 ? " top" : ""}">${i + 1}</span><div class="grow"><h4 style="margin:0">${esc(x.nickname)}</h4></div><div class="meta">목격 ${x.sightings} · 전체 ${x.total}</div></div>`).join("") : `<div class="meta">첫 번째 파인더가 되어보세요!</div>`;
}

/* place search */
let spTimer, spSeq = 0, spOpts = null;
function openSearch(opts) {
  spOpts = opts;
  $("#spTitle").textContent = opts.title || "";
  $("#spInput").value = ""; $("#spList").innerHTML = spHint();
  $("#searchPanel").classList.remove("hidden");
  setTimeout(() => $("#spInput").focus(), 50);
  api.log("search_open", { mode: opts.title ? "post" : "map" });
}
function closeSearch(cancelled) {
  $("#searchPanel").classList.add("hidden"); $("#spInput").blur();
  const o = spOpts; spOpts = null; if (cancelled && o?.onCancel) o.onCancel();
}
function spHint() {
  return `<div class="meta" style="padding:6px 2px">건물 이름, 가게, 주소로 검색할 수 있어요.</div>` +
    (state.pos ? `<button class="place" data-i="here"><span class="ic-wrap">${icon("locate-fixed", 18)}</span><span style="flex:1;overflow:hidden"><b>현재 위치</b><small>${esc(state.placeLabel || "내 위치")}</small></span></button>` : "");
}
const nearCount = pl => state.pings.filter(p => isOpen(p) && km(pl, p) <= .3).length;
async function runSearch(q) {
  const seq = ++spSeq;
  if (!q.trim()) { $("#spList").innerHTML = spHint(); return; }
  $("#spList").innerHTML = `<div class="meta" style="padding:6px 2px"><span class="spin"></span> 찾는 중…</div>`;
  const near = spOpts?.near || state.pos || (map && map.getCenter());
  const res = map ? await map.search(q.trim(), near) : [];
  if (seq !== spSeq || !spOpts) return;
  spOpts.results = res;
  $("#spList").innerHTML = res.length ? res.map((pl, i) => {
    const n = nearCount(pl), d = state.pos ? km(state.pos, pl) : null;
    return `<button class="place" data-i="${i}"><span class="ic-wrap">${icon("map-pin", 18)}</span><span style="flex:1;overflow:hidden"><b>${esc(pl.name)}</b><small>${esc([pl.cat, pl.addr].filter(Boolean).join(" · "))}${d != null ? " · " + (d < 1 ? Math.round(d * 1000) + "m" : d.toFixed(1) + "km") : ""}</small></span>${n ? `<span class="near">핑 ${n}</span>` : ""}</button>`;
  }).join("") : `<div class="meta" style="padding:6px 2px">'${esc(q)}' 검색 결과가 없어요. 다른 이름으로 찾아보세요.</div>`;
}
function focusPlace(pl) {
  state.focus = pl; show("s-map");
  map.setView([pl.lat, pl.lng], 17);
  focusMarker?.remove(); focusMarker = map.overlay(pl.lat, pl.lng, `<div class="spot">${icon("map-pin", 14)}${esc(pl.name)}</div>`, { z: 6, clickable: false });
  const n = nearCount(pl);
  $("#focusChip").textContent = `${pl.name} 주변 핑 ${n}개  ✕`; $("#focusChip").classList.remove("hidden");
  renderCards();
}
let focusMarker = null;
function clearFocus() { state.focus = null; focusMarker?.remove(); focusMarker = null; $("#focusChip").classList.add("hidden"); renderCards(); }
{
  $("#spBack").onclick = () => closeSearch(true);
  $("#spInput").addEventListener("input", e => { clearTimeout(spTimer); spTimer = setTimeout(() => runSearch(e.target.value), 300); });
  $("#spInput").addEventListener("keydown", e => { if (e.key === "Enter") { clearTimeout(spTimer); runSearch(e.target.value); } if (e.key === "Escape") closeSearch(true); });
  $("#spList").addEventListener("click", e => {
    const b = e.target.closest(".place"); if (!b || !spOpts) return;
    const pl = b.dataset.i === "here" ? { name: state.placeLabel || "현재 위치", lat: state.pos.lat, lng: state.pos.lng } : spOpts.results[+b.dataset.i];
    const o = spOpts; api.log("search_pick", { mode: o.title ? "post" : "map", near_pings: nearCount(pl) });
    closeSearch(false); o.onPick(pl);
  });
}

/* ---------------- 사용법 안내 (처음 접속 시 한 번, 마이 탭에서 다시 보기) ----------------
   예시 매칭·예시 이동 경로는 화면에만 그렸다가 지운다. DB에는 아무것도 저장하지 않는다(진짜 분실자에게 가짜 알림이 가면 안 되므로). */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const onScreen = id => { if (!$("#" + id).classList.contains("on")) show(id); };
const unionRect = els => {
  const rs = els.filter(Boolean).map(e => e.getBoundingClientRect()).filter(r => r.width || r.height);
  if (!rs.length) return null;
  const l = Math.min(...rs.map(r => r.left)), t = Math.min(...rs.map(r => r.top)), r = Math.max(...rs.map(r => r.right)), b = Math.max(...rs.map(r => r.bottom));
  return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
};
function tourSteps() {
  let demoCard = null, demoRoute = null, savedView = null;
  return [
    { noCount: true, target: () => null, title: "찾아PING에 오신 걸 환영해요",
      body: `<p><span class="k-lost">잃어버렸다면</span> 분실핑을, <span class="k-sight">봤다면</span> 사진 한 장으로 목격핑을 올려 주세요. AI가 둘을 이어 드려요.</p><p class="mut">1분이면 끝나는 사용법을 먼저 볼까요?</p>`,
      nextLabel: "사용법 보기", before: () => onScreen("s-map") },
    { target: () => $("#cards"), title: "내 주변 핑",
      body: `<p>가까운 순으로 카드가 보여요. 옆으로 넘기면 지도도 그 핑으로 따라가요.</p><p class="mut">주황 핀은 분실핑, 청록 핀은 목격핑이에요.</p>`,
      before: () => onScreen("s-map") },
    { target: () => $(".map-top"), title: "필터로 골라 보기",
      body: `<p><b>분실 / 목격</b>을 눌러 한쪽만 볼 수 있어요.</p><p>왼쪽 <b>필터 버튼</b>으로 종류·색·기간을 골라 원하는 핑만 볼 수 있어요.</p>`,
      before: () => onScreen("s-map") },
    { target: () => $("#fabs"), title: "핑 올리기", pad: 10, wait: 320,
      body: `<p><span class="k-lost">잃어버렸어요</span> → 분실핑: 사진, 찾는 범위, 사례금을 정해요.</p><p><span class="k-sight">봤어요</span> → 목격핑: 사진만 찍으면 AI가 종류·색을 채워 줘요.</p>`,
      before: () => { onScreen("s-map"); setDial(true); }, after: () => setDial(false) },
    { target: () => demoCard, title: "AI 매칭 알림 → 채팅",
      body: `<p>목격핑이 올라와 AI가 내 분실핑과 비슷하다고 판단하면 이렇게 알림이 와요.</p><p>유사도와 이유를 확인하고, 채팅으로 만나 사례금까지 전달할 수 있어요.</p><p class="mut">위 화면은 예시예요. 실제로 저장되지 않아요.</p>`,
      before: () => {
        onScreen("s-map"); demoCard?.remove();
        demoCard = document.createElement("div"); demoCard.className = "tour-demo"; demoCard.setAttribute("aria-hidden", "true");
        demoCard.innerHTML = `<div class="top-row"><div class="th">${icon("camera", 22)}</div><div style="min-width:0;flex:1"><div class="kicker">${icon("sparkles", 12)} 새 AI 매칭 · 유사도 87</div><b>내 분실핑 ‘갈색 반지갑’과 비슷한 목격핑</b></div><span class="ex">예시</span></div>
          <div class="msgs"><div class="msg">중앙도서관 1층 데스크에 맡겨 뒀어요!</div><div class="msg me">감사해요! 지금 가 볼게요</div><div class="msg reward">사례금 20,000원 전달 완료</div></div>`;
        $("#app").appendChild(demoCard);
      },
      after: () => { demoCard?.remove(); demoCard = null; } },
    { target: () => unionRect([...document.querySelectorAll(".tour-route-tag, .tour-pin")]) || $("#map"), title: "반려동물 이동 경로", wait: 700, pad: 22,
      body: `<p>강아지·고양이를 잃어버렸다면, 목격핑이 이어질 때마다 <b>시간 순서대로 경로</b>를 그리고 다음에 있을 만한 곳(원)을 추정해요.</p><p class="mut">분실핑 상세의 ‘이동 경로 보기’ 버튼으로 열 수 있어요. 지금은 예시예요.</p>`,
      before: () => {
        onScreen("s-map"); if (!map) return;
        demoRoute?.clear(); savedView = map.getCenter(); demoRoute = map.group();
        const c = savedView, P = (dl, dg) => [c.lat + dl, c.lng + dg];
        const pts = [P(-.0024, -.0028), P(-.0011, -.0009), P(.0003, .0009), P(.0015, .0024)];
        const est = P(.0021 + .0006, .0031 + .0007);
        demoRoute.polyline(pts, css("--primary-strong")); demoRoute.circle(est, 160, css("--primary"));
        demoRoute.overlay(...pts[0], `<div class="tour-pin">${icon("dog", 18)}</div>`, { anchor: "center", clickable: false, z: 8 });
        ["3시간 전", "2시간 전", "40분 전"].forEach((t, i) => { const q = pts[i + 1];
          demoRoute.overlay(q[0], q[1], `<div class="tour-dot"></div>`, { anchor: "center", clickable: false, z: 8 });
          demoRoute.overlay(q[0], q[1], `<div class="tour-route-tag">${i + 1} · ${t}</div>`, { anchor: "below", clickable: false, z: 8 }); });
        map.fit([...pts, est]);
      },
      after: () => { demoRoute?.clear(); demoRoute = null; if (savedView && map) map.setView([savedView.lat, savedView.lng], 17); savedView = null; } },
    { target: () => unionRect([$("#rankList")?.previousElementSibling, $("#rankList")]), title: "우리 동네 파인더 랭킹", wait: 250,
      body: `<p>목격핑을 올려 누군가를 도울수록 랭킹이 올라가요. 마이 탭에서 내 핑과 매칭 수도 볼 수 있어요.</p>`,
      before: async () => { onScreen("s-me"); await renderMe(); $("#rankList").previousElementSibling.scrollIntoView({ block: "start" }); } },
    { target: () => $("#tourReplay"), title: "언제든 다시 볼 수 있어요", wait: 200,
      body: `<p>사용법이 기억나지 않으면 마이 탭의 <b>사용법 다시 보기</b>를 눌러 주세요.</p>`,
      before: () => { onScreen("s-me"); $("#tourReplay").scrollIntoView({ block: "center" }); } },
  ];
}
function startTour(first) {
  api.log("tour_start", { first });
  Tour.run(tourSteps(), {
    doneLabel: "시작하기",
    onEnd: (reason, step) => {
      Tour.markSeen(); api.log("tour_end", { reason, step, first });
      show("s-map"); $("#s-me").scrollTop = 0;
      if (!state.me.nick) askNick();
    },
  });
}
const tip = (key, el, title, body, o = {}) => window.Tour && Tour.tip(key, el, title, body, { ...o, onShow: () => api.log("tip_show", { key }) });

/* tabs & wiring */
function show(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("on", s.id === id));
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.s === id));
  setDial(false);
  if (id === "s-map") setTimeout(() => map?.relayout(), 50);
  if (id === "s-chat") $("#chatBadge").classList.add("hidden");
  renderAll();
}
function setDial(open) {
  $("#s-map").classList.toggle("dial-open", open);
  $("#dialBtn").setAttribute("aria-expanded", open); $("#dialBtn").setAttribute("aria-label", open ? "닫기" : "핑 올리기");
}
function renderAll() { renderMap(); renderFeed(); renderChatList(); updateBadges(); if ($("#s-me").classList.contains("on")) renderMe(); }
const handlers = {
  ping({ eventType, new: n, old }) {
    if (eventType === "DELETE") state.pings = state.pings.filter(p => p.id !== old.id);
    else { const i = state.pings.findIndex(p => p.id === n.id); i >= 0 ? state.pings[i] = n : state.pings.unshift(n); }
    renderAll();
  },
  match({ new: n }) {
    if (!n?.id) return;
    const i = state.matches.findIndex(m => m.id === n.id); i >= 0 ? state.matches[i] = n : state.matches.unshift(n);
    if (i < 0 && myMatch(n)) showIsland(n);
    renderAll();
  },
  msg({ new: n }) {
    if (state.openChat === n.match_id) appendMsg(n);
    else if (n.sender_id !== state.me.id) { $("#chatBadge").textContent = "•"; $("#chatBadge").classList.remove("hidden"); toast("새 메시지: " + n.body.slice(0, 30)); }
  },
};

{
  const mapReady = initMap();
  $("#tabs").addEventListener("click", e => { const b = e.target.closest("button"); if (b) show(b.dataset.s); });
  $("#typeSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; document.querySelectorAll("#typeSeg button").forEach(x => x.classList.toggle("on", x === b)); state.filter.type = b.dataset.v; renderMap(); });
  $("#filterBtn").onclick = openFilter;
  $("#searchBtn").onclick = () => openSearch({ onPick: focusPlace });
  $("#focusChip").onclick = clearFocus;
  $("#locateBtn").onclick = () => { clearFocus(); state.pos ? map.setView([state.pos.lat, state.pos.lng], 17) : toast("위치 권한을 허용해주세요"); };
  $("#dialBtn").onclick = () => { const o = !$("#s-map").classList.contains("dial-open"); setDial(o); if (o) api.log("dial_open", {}); };
  $("#dialScrim").onclick = () => setDial(false);
  $("#fabSight").onclick = () => { setDial(false); api.log("dial_pick", { type: "sight" }); openPost("sight"); };
  $("#fabLost").onclick = () => { setDial(false); api.log("dial_pick", { type: "lost" }); openPost("lost"); };
  $("#bellBtn").onclick = openBell;
  $("#tourReplay").onclick = () => startTour(false);
  let cardT;
  $("#cards").addEventListener("scroll", () => { clearTimeout(cardT); cardT = setTimeout(focusCenterCard, 140); }, { passive: true });
  $("#cards").addEventListener("click", e => { const b = e.target.closest(".mini[data-id]"); if (!b) return; const p = byId(b.dataset.id); map.setView([p.lat, p.lng], 18); openDetail(p.id); });
  $("#feedList").addEventListener("click", e => { const b = e.target.closest(".row"); if (b) openDetail(b.dataset.p); });
  $("#myList").addEventListener("click", e => { const b = e.target.closest(".row"); if (b) openDetail(b.dataset.p); });
  $("#chatList").addEventListener("click", e => { const b = e.target.closest(".row"); if (b) openChat(state.matches.find(m => m.id === b.dataset.m)); });
  $("#feedSearch").addEventListener("input", renderFeed);
  $("#feedSort").addEventListener("click", e => { const b = e.target.closest(".chip"); if (!b) return; document.querySelectorAll("#feedSort .chip").forEach(x => x.classList.toggle("on", x === b)); state.feedSort = b.dataset.v; renderFeed(); });
  $("#nickSave").onclick = () => { const v = $("#nickInput").value.trim(); if (v) { setNick(v); toast("저장했어요"); } };
  if (C.FEEDBACK_URL && C.FEEDBACK_URL.startsWith("https://")) { $("#feedbackLink").href = C.FEEDBACK_URL; $("#feedbackLink").classList.remove("hidden"); }
  if (!LIVE) { $("#modeBanner").textContent = "데모 모드 · 이 브라우저에만 저장되고 AI 분석은 꺼져 있어요"; $("#modeBanner").classList.remove("hidden"); }
  mapReady.then(() => { startGeo(); renderAll(); });
  (async () => {
    try {
      state.me.id = await api.init();
      [state.pings, state.matches] = await Promise.all([api.pings(), api.matches()]);
      api.subscribe(handlers);
      api.log("app_open", { live: LIVE, ua: navigator.userAgent.slice(0, 120) });
      renderAll();
      if (!Tour.off() && !Tour.seen()) { await mapReady; await sleep(400); startTour(true); }
      else if (!state.me.nick) askNick();
    } catch (e) {
      $("#modeBanner").textContent = "서버 연결 실패: " + e.message; $("#modeBanner").classList.remove("hidden");
    }
  })();
}
