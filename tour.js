// 찾아PING 사용법 안내(코치마크) — 화면을 어둡게 덮고 설명할 곳만 밝게 비춘 뒤 말풍선으로 설명한다.
// 외부 라이브러리 없이 동작한다. app.js가 window.Tour.run()/tip()으로 부른다.
// 처음 한 번만 보여주는 기록은 localStorage에 남는다(cp_tour_done, cp_tip_<이름>). cp_tour_off가 있으면 아예 띄우지 않는다(자동 테스트용).
(function () {
  const has = k => { try { return localStorage.getItem(k) != null; } catch { return true; } };
  const mark = k => { try { localStorage.setItem(k, "1"); } catch {} };
  const off = () => has("cp_tour_off");
  const escH = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  let active = null;

  // steps: [{ target: () => Element | DOMRect | null, title, body(HTML), before: async fn, after: fn, pad }]
  // opts: { onEnd(reason, stepIndex), counter: true, doneLabel, single }
  function run(steps, opts = {}) {
    if (active) active.end("replaced");
    const root = document.createElement("div");
    root.className = "tour"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true");
    root.innerHTML = `<div class="tour-hole"></div><div class="tour-card" tabindex="-1"></div>`;
    document.body.appendChild(root);
    const hole = root.querySelector(".tour-hole"), card = root.querySelector(".tour-card");
    let i = -1, cur = null, ended = false, busy = false;
    const counted = steps.filter(s => !s.noCount).length;

    function targetRect(s) {
      const t = s.target ? s.target() : null;
      if (!t) return null;
      const r = t instanceof Element ? t.getBoundingClientRect() : t;
      if (!r || (!r.width && !r.height)) return null;
      return r;
    }
    function place() {
      if (!cur) return;
      const r = targetRect(cur), pad = cur.pad ?? 8, vw = innerWidth, vh = innerHeight;
      if (!r) { hole.classList.add("none"); Object.assign(hole.style, { left: vw / 2 + "px", top: vh / 2 + "px", width: "0px", height: "0px" }); }
      else {
        hole.classList.remove("none");
        const L = Math.max(4, r.left - pad), T = Math.max(4, r.top - pad);
        const R = Math.min(vw - 4, r.right + pad), B = Math.min(vh - 4, r.bottom + pad);
        Object.assign(hole.style, { left: L + "px", top: T + "px", width: Math.max(0, R - L) + "px", height: Math.max(0, B - T) + "px" });
      }
      // 말풍선: 대상이 화면 위쪽이면 아래에, 아래쪽이면 위에. 대상이 없으면 가운데.
      const cw = Math.min(340, vw - 24); card.style.width = cw + "px";
      const ch = card.offsetHeight;
      let left, top;
      if (!r) { left = (vw - cw) / 2; top = Math.max(12, (vh - ch) / 2); card.dataset.pos = "center"; }
      else {
        left = Math.min(vw - cw - 12, Math.max(12, r.left + r.width / 2 - cw / 2));
        const below = r.bottom + pad + 14, above = r.top - pad - 14 - ch;
        const roomBelow = vh - below - 12 >= ch, roomAbove = above >= 12;
        if (roomBelow && (!roomAbove || r.top + r.height / 2 < vh / 2)) { top = below; card.dataset.pos = "below"; }
        else if (roomAbove) { top = above; card.dataset.pos = "above"; }
        else { top = Math.max(12, vh - ch - 12); card.dataset.pos = "over"; } // 대상이 화면을 거의 다 차지할 때
        card.style.setProperty("--arrow-x", Math.min(cw - 24, Math.max(24, r.left + r.width / 2 - left)) + "px");
      }
      card.style.left = left + "px"; card.style.top = top + "px";
    }
    function render() {
      const s = cur, n = steps.slice(0, i + 1).filter(x => !x.noCount).length, last = i === steps.length - 1;
      card.innerHTML = `
        <div class="tour-head">${opts.single ? `<span class="tour-kicker">처음이라면</span>` : s.noCount ? "<span></span>" : `<span class="tour-step">${n} / ${counted}</span>`}
          <button class="tour-x" type="button" data-t="close" aria-label="안내 닫기">${window.icon ? icon("x", 18) : "✕"}</button></div>
        ${s.title ? `<h4>${escH(s.title)}</h4>` : ""}
        <div class="tour-body">${s.body || ""}</div>
        <div class="tour-foot">
          ${opts.single ? "" : last ? "<span></span>" : `<button class="tour-skip" type="button" data-t="skip">건너뛰기</button>`}
          <span class="tour-nav">
            ${i > 0 && !opts.single && !s.noBack ? `<button class="tour-btn ghost" type="button" data-t="prev">이전</button>` : ""}
            <button class="tour-btn" type="button" data-t="next">${escH(s.nextLabel || (last ? (opts.doneLabel || "시작하기") : "다음"))}</button>
          </span>
        </div>`;
      if (!opts.single && counted > 1) {
        const dots = document.createElement("div"); dots.className = "tour-dots";
        dots.innerHTML = steps.filter(x => !x.noCount).map((_, k) => `<i class="${k < n ? "on" : ""}"></i>`).join("");
        card.querySelector(".tour-head").after(dots);
      }
      place(); setTimeout(place, 350); // 시트가 올라오는 중이면 자리를 한 번 더 맞춤
      card.focus({ preventScroll: true });
    }
    async function go(k) {
      if (busy || ended) return;
      busy = true;
      try {
        if (cur && cur.after) await cur.after();
        if (k >= steps.length) { finish("done"); return; }
        i = k; cur = steps[i];
        root.classList.add("moving");
        if (cur.before) await cur.before();
        if (ended) return;
        await new Promise(r => setTimeout(r, cur.wait ?? 60));
        render();
        root.classList.remove("moving");
      } finally { busy = false; }
    }
    async function finish(reason) {
      if (ended) return;
      ended = true;
      if (reason !== "done" && cur && cur.after) { try { await cur.after(); } catch {} }
      cleanup();
      opts.onEnd && opts.onEnd(reason, i);
    }
    function cleanup() {
      removeEventListener("resize", place); removeEventListener("scroll", place, true); document.removeEventListener("keydown", onKey, true);
      root.remove(); if (active === api) active = null;
    }
    const onKey = e => {
      if (e.key === "Escape") { e.preventDefault(); finish(opts.single ? "done" : "close"); }
      else if (e.key === "ArrowRight" || e.key === "Enter") { if (e.target.closest?.(".tour-card button")) return; e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowLeft" && i > 0 && !opts.single) { e.preventDefault(); go(i - 1); }
    };
    root.addEventListener("click", e => {
      const t = e.target.closest("[data-t]")?.dataset.t;
      if (t === "next") go(i + 1);
      else if (t === "prev") go(i - 1);
      else if (t === "skip") finish("skip");
      else if (t === "close") finish(opts.single ? "done" : "close");
    });
    addEventListener("resize", place); addEventListener("scroll", place, true); document.addEventListener("keydown", onKey, true);
    const api = { end: finish, refresh: place };
    active = api;
    go(0);
    return api;
  }

  // 그 기능을 처음 볼 때 한 번만 뜨는 짧은 팁. el이 화면에 보이면(스크롤해서 나타나면) 띄운다.
  function tip(key, el, title, body, { onShow, wait = 350 } = {}) {
    if (!el || off() || has("cp_tip_" + key) || active) return;
    const show = () => {
      if (active || has("cp_tip_" + key) || !el.isConnected) return;
      mark("cp_tip_" + key);
      onShow && onShow();
      run([{ target: () => el, title, body, nextLabel: "알겠어요" }], { single: true });
    };
    if (!("IntersectionObserver" in window)) { setTimeout(show, wait); return; }
    const io = new IntersectionObserver(es => {
      if (es.some(x => x.isIntersecting && x.intersectionRatio > 0.9)) { io.disconnect(); setTimeout(show, wait); }
    }, { threshold: [0.9, 1] });
    io.observe(el);
    // 시트를 닫으면 관찰도 끝
    const stop = setInterval(() => { if (!el.isConnected) { io.disconnect(); clearInterval(stop); } }, 1000);
  }

  window.Tour = { run, tip, off, seen: () => has("cp_tour_done"), markSeen: () => mark("cp_tour_done"), isOpen: () => !!active };
})();
