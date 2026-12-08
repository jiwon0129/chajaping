// 규칙 점수: 화면(app.js 데모 모드)과 서버(Edge Function)가 같은 결과를 내는지, 핵심 규칙이 지켜지는지
import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { clientRules, serverRules } from "../../eval/lib/extract.mjs";

// supabase/ 백업은 공개 저장소에 올리지 않는다(.gitignore). 없으면 화면(app.js) 규칙만 검사한다.
const SERVER = "supabase/functions/ai/index.ts";
const hasServer = existsSync(SERVER);
const C = clientRules("app.js");
const S = hasServer ? serverRules(SERVER) : C;
const at = (h) => new Date(Date.UTC(2026, 11, 1) + h * 36e5).toISOString();
const N = (m) => 37.46 + m / 111_320; // 북쪽으로 m미터
const lost = (o = {}) => ({ type: "lost", category: "지갑", color: "갈색", lat: 37.46, lng: 126.952, happened_at: at(0), ...o });
const sight = (o = {}) => ({ type: "sight", category: "지갑", color: "갈색", lat: 37.46, lng: 126.952, happened_at: at(2), ...o });

test("같은 위치·같은 종류·같은 색·바로 목격 = 100점", () => {
  for (const R of [C, S]) expect(R.ruleScore(lost(), sight())).toBe(100);
});
test("찾는 범위 안이면 거리 점수 만점, 범위 밖은 서서히 감점", () => {
  for (const R of [C, S]) {
    expect(R.ruleScore(lost({ search_radius_m: 1000 }), sight({ lat: N(900) }))).toBe(100);
    const out = R.ruleScore(lost({ search_radius_m: 1000 }), sight({ lat: N(1800) }));
    expect(out).toBeGreaterThan(75); expect(out).toBeLessThan(100);
    expect(R.rangeOf(lost({ search_radius_m: 1000 }), sight({ lat: N(1800) })).inside).toBe(false);
  }
});
test("범위를 안 고른 예전 핑: 물건 500m·반려동물 1km 안이 만점, 2km 넘어도 바로 탈락하지 않음", () => {
  for (const R of [C, S]) {
    expect(R.ruleScore(lost(), sight({ lat: N(450) }))).toBe(100);
    expect(R.ruleScore(lost(), sight({ lat: N(2500) }))).toBeGreaterThanOrEqual(40);
    expect(R.ruleScore(lost({ category: "강아지" }), sight({ category: "강아지", lat: N(950) }))).toBe(100);
  }
});
test("너무 먼 곳(30km 또는 범위의 3배 초과)·이틀 넘게 먼저 목격·반려동물↔물건은 0점", () => {
  for (const R of [C, S]) {
    expect(R.ruleScore(lost({ search_radius_m: 10000 }), sight({ lat: N(31000) }))).toBe(0);
    expect(R.ruleScore(lost(), sight({ happened_at: at(-49) }))).toBe(0);
    expect(R.ruleScore(lost({ category: "강아지" }), sight({ category: "지갑" }))).toBe(0);
  }
});
test("비슷한 색은 부분 점수(10), 다른 색은 0", () => {
  for (const R of [C, S]) {
    expect(R.ruleScore(lost({ color: "베이지" }), sight({ color: "갈색" }))).toBe(90);
    expect(R.ruleScore(lost({ color: "검정" }), sight({ color: "갈색" }))).toBe(80);
  }
});
test("화면과 서버의 규칙 점수가 무작위 2000쌍에서 모두 같다", () => {
  test.skip(!hasServer, "supabase/ 백업이 없는 환경(공개 저장소·CI)");
  const cats = ["지갑", "강아지", "고양이", "기타", "우산"], cols = ["갈색", "흰색", "기타", null, "베이지", "회색", "검정"];
  let seed = 42; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const a = lost({ category: cats[i % 5], color: cols[i % 7], search_radius_m: [null, 300, 1000, 3000, 10000][i % 5] });
    const b = sight({ category: cats[Math.floor(r() * 5)], color: cols[Math.floor(r() * 7)], lat: 37.46 + (r() - 0.5) * 0.3, lng: 126.952 + (r() - 0.5) * 0.3, happened_at: at(r() * 600 - 100) });
    expect(C.ruleScore(a, b), JSON.stringify([a, b])).toBe(S.ruleScore(a, b));
  }
});
