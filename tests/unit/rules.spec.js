// 규칙 점수: 화면(app.js 데모 모드)과 서버(Edge Function)가 같은 결과를 내는지, 핵심 규칙이 지켜지는지
import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { clientRuleScore, serverRuleScore } from "../../eval/lib/extract.mjs";

// supabase/ 백업은 공개 저장소에 올리지 않는다(.gitignore). 없으면 화면(app.js) 규칙만 검사한다.
const SERVER = "supabase/functions/ai/index.ts";
const hasServer = existsSync(SERVER);
const client = clientRuleScore("app.js");
const server = hasServer ? serverRuleScore(SERVER) : client;
const at = (h) => new Date(Date.UTC(2026, 11, 1) + h * 36e5).toISOString();
const lost = (o = {}) => ({ type: "lost", category: "지갑", color: "갈색", lat: 37.46, lng: 126.952, happened_at: at(0), ...o });
const sight = (o = {}) => ({ type: "sight", category: "지갑", color: "갈색", lat: 37.46, lng: 126.952, happened_at: at(2), ...o });

test("같은 위치·같은 종류·같은 색·바로 목격 = 100점", () => {
  for (const f of [client, server]) expect(f(lost(), sight())).toBe(100);
});
test("물건은 2km, 반려동물은 5km를 넘으면 0점", () => {
  for (const f of [client, server]) {
    expect(f(lost(), sight({ lat: 37.46 + 0.0185 }))).toBe(0); // 약 2.06km
    expect(f(lost({ category: "강아지" }), sight({ category: "강아지", lat: 37.46 + 0.0185 }))).toBeGreaterThan(0);
    expect(f(lost({ category: "강아지" }), sight({ category: "강아지", lat: 37.46 + 0.046 }))).toBe(0); // 약 5.1km
  }
});
test("잃어버리기 이틀 넘게 전에 목격된 건 0점, 반려동물↔물건은 0점", () => {
  for (const f of [client, server]) {
    expect(f(lost(), sight({ happened_at: at(-49) }))).toBe(0);
    expect(f(lost({ category: "강아지" }), sight({ category: "지갑" }))).toBe(0);
  }
});
test("화면과 서버의 규칙 점수가 무작위 1000쌍에서 모두 같다", () => {
  test.skip(!hasServer, "supabase/ 백업이 없는 환경(공개 저장소·CI)");
  const cats = ["지갑", "강아지", "고양이", "기타", "우산"], cols = ["갈색", "흰색", "기타", null];
  let seed = 42; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1000; i++) {
    const a = lost({ category: cats[i % 5], color: cols[i % 4] });
    const b = sight({ category: cats[Math.floor(r() * 5)], color: cols[Math.floor(r() * 4)], lat: 37.46 + (r() - 0.5) * 0.1, lng: 126.952 + (r() - 0.5) * 0.1, happened_at: at(r() * 600 - 100) });
    expect(client(a, b), JSON.stringify([a, b])).toBe(server(a, b));
  }
});
