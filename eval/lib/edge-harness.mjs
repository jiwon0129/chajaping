// Edge Function(supabase/functions/ai/index.ts)을 '그대로' 로컬에서 실행하는 하네스.
// - Supabase DB 대신 메모리 속 가짜 DB를 쓴다 → 운영 DB에 읽기·쓰기 없음
// - Gemini 호출은 mode에 따라 실제로 보내거나(gemini) 막는다(rules: 서버의 'AI 실패 시 규칙 점수만' 경로)
// - 평가용 사진은 https://eval.local/<경로> 로 넣으면 eval/ 폴더의 파일을 읽어 준다
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";

const evalDir = fileURLToPath(new URL("..", import.meta.url));
const repoDir = join(evalDir, "..");

function fakeSupabase(db, log) {
  const query = (table) => {
    let rows = [...(db[table] || [])];
    let single = false, limitN = Infinity;
    const api = {
      select() { return api; },
      eq(k, v) { rows = rows.filter(r => r[k] === v); return api; },
      gte(k, v) { rows = rows.filter(r => r[k] >= v); return api; },
      limit(n) { limitN = n; return api; },
      single() { single = true; return api; },
      order() { return api; },
      then(res, rej) {
        const out = rows.slice(0, limitN);
        const val = single ? (out[0] ? { data: out[0], error: null } : { data: null, error: { message: "not found" } }) : { data: out, error: null };
        return Promise.resolve(val).then(res, rej);
      },
      async upsert(r) { log.upserts.push(...(Array.isArray(r) ? r : [r])); return { error: null }; },
      async insert(r) { log.upserts.push(...(Array.isArray(r) ? r : [r])); return { error: null }; },
    };
    return api;
  };
  return { from: query };
}

/**
 * @param {object} o
 * @param {"rules"|"gemini"} o.mode
 * @param {string} [o.edgePath] 평가할 Edge Function 파일 (프롬프트 실험용 사본도 가능)
 */
export async function loadEdge({ mode, edgePath = join(repoDir, "supabase/functions/ai/index.ts"), mock = null }) {
  const ts = readFileSync(edgePath, "utf8");
  const importLine = /import\s*\{\s*createClient\s*\}\s*from\s*["']npm:@supabase\/supabase-js@2["'];?/;
  if (!importLine.test(ts)) throw new Error("Edge Function의 supabase import 형식이 바뀌어 하네스를 고쳐야 해요");
  const js = stripTypeScriptTypes(ts.replace(importLine, "const { createClient } = globalThis.__evalSupabase;"));

  const state = { db: {}, log: { upserts: [], gemini: [], errors: [] } };
  let handler = null;
  globalThis.__evalSupabase = { createClient: () => fakeSupabase(state.db, state.log) };
  const env = { SUPABASE_URL: "https://eval.local", SUPABASE_SERVICE_ROLE_KEY: "eval-fake-key", GEMINI_MODEL: process.env.GEMINI_MODEL || "", GEMINI_API_KEY: mode === "gemini" ? (process.env.GEMINI_API_KEY || "") : mode === "mock" ? "eval-mock" : "eval-disabled" };
  globalThis.Deno = { env: { get: k => env[k] || undefined }, serve: h => { handler = h; } };

  const realFetch = globalThis.__realFetch || (globalThis.__realFetch = globalThis.fetch);
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.startsWith("https://eval.local/")) {
      const p = join(evalDir, decodeURIComponent(u.slice("https://eval.local/".length)));
      try {
        const buf = readFileSync(p);
        const type = { ".png": "image/png", ".webp": "image/webp" }[extname(p).toLowerCase()] || "image/jpeg";
        return new Response(buf, { status: 200, headers: { "content-type": type } });
      } catch { return new Response("missing", { status: 404 }); }
    }
    if (u.includes("generativelanguage.googleapis.com")) {
      if (mode === "mock" && mock) { // 가상 AI: 사진을 정확히 판단한다고 가정 (구조 비교용)
        const text = JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(mock(JSON.parse(init.body))) }] } }] });
        state.log.gemini.push({ status: 200, ms: 0, text });
        return new Response(text, { status: 200 });
      }
      if (mode !== "gemini") return new Response("Gemini disabled in rules mode", { status: 503 });
      const t0 = Date.now();
      const res = await realFetch(url, init);
      const text = await res.text();
      state.log.gemini.push({ status: res.status, ms: Date.now() - t0, text: text.slice(0, 4000) });
      return new Response(text, { status: res.status, headers: res.headers });
    }
    if (u.startsWith("https://eval.local")) return new Response("{}", { status: 200 });
    throw new Error(`평가 중 허용되지 않은 외부 요청: ${u}`);
  };

  await import("data:text/javascript;base64," + Buffer.from(js).toString("base64") + `#${Date.now()}${Math.random()}`);
  if (!handler) throw new Error("Edge Function이 Deno.serve로 핸들러를 등록하지 않았어요");

  const call = async (body) => {
    const origErr = console.error; // 함수 안의 console.error(예: 규칙 모드에서 일부러 막은 Gemini 오류)는 화면 대신 기록으로
    console.error = (...a) => state.log.errors.push(a.map(String).join(" ").slice(0, 300));
    try {
      const res = await handler(new Request("https://eval.local/functions/v1/ai", { method: "POST", body: JSON.stringify(body) }));
      return await res.json();
    } finally { console.error = origErr; }
  };
  return { state, call, restore: () => { globalThis.fetch = realFetch; } };
}
