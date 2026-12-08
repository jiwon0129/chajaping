#!/usr/bin/env node
// 찾아PING 매칭 정확도 평가
//   npm run eval:rules                      → Gemini 없이(규칙 점수만) — 어디서나 실행 가능, 무료
//   GEMINI_API_KEY=... npm run eval:gemini  → 실제 Gemini로 사진 분석·매칭 평가 (내 컴퓨터에서, 키는 환경변수로만)
// 옵션: --cases eval/cases/sample.json  --edge 실험용/index.ts(프롬프트 바꾼 사본)  --label 메모
// 운영 Supabase DB에는 접속하지 않는다. 결과는 eval/results/ 에 저장(깃에 올라가지 않음).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEdge } from "./lib/edge-harness.mjs";
import { clientRuleScore, serverRuleScore } from "./lib/extract.mjs";

const evalDir = fileURLToPath(new URL(".", import.meta.url));
const repoDir = join(evalDir, "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > -1 ? process.argv[i + 1] : d; };
const mode = arg("--mode", "rules");
const edgePath = resolve(arg("--edge", join(repoDir, "supabase/functions/ai/index.ts")));
const label = arg("--label", "");
const caseFiles = arg("--cases") ? [resolve(arg("--cases"))] : readdirSync(join(evalDir, "cases")).filter(f => f.endsWith(".json")).map(f => join(evalDir, "cases", f));
const THRESHOLD = 55;

if (!existsSync(edgePath)) {
  console.log(`Edge Function 파일이 없어 평가를 건너뜀: ${edgePath}\n(supabase/ 백업은 공개 저장소에 올리지 않음 — 내 컴퓨터의 백업 위치를 --edge로 지정하거나 supabase/에 넣고 실행)`);
  process.exit(0);
}
if (mode === "gemini" && !process.env.GEMINI_API_KEY) {
  console.error("GEMINI_API_KEY 환경변수가 필요해요. 예) GEMINI_API_KEY=키 npm run eval:gemini  (키를 파일에 저장하거나 커밋하지 마세요)");
  process.exit(2);
}

// 0) 화면(app.js)과 서버(index.ts)의 규칙 점수가 같은지 — 다르면 데모 모드와 실제 서비스 결과가 달라진다
const cRule = clientRuleScore(join(repoDir, "app.js"));
const sRule = serverRuleScore(edgePath);
const base = { lat: 37.46, lng: 126.952 };
const off = (dist_m, bearing = 0) => ({ lat: base.lat + (dist_m / 111_320) * Math.cos(bearing), lng: base.lng + (dist_m / (111_320 * Math.cos(base.lat * Math.PI / 180))) * Math.sin(bearing) });
const iso = h => new Date(Date.now() + h * 36e5).toISOString();
let mismatch = 0;
{
  const cats = ["지갑", "강아지", "고양이", "기타", "우산"], cols = ["갈색", "흰색", "기타", null, "베이지", "회색"];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const a = { type: "lost", category: cats[i % 5], color: cols[i % 4], ...base, happened_at: iso(-10), search_radius_m: [null, 300, 1000, 3000, 10000][i % 5] };
    const b = { type: "sight", category: cats[Math.floor(rnd() * 5)], color: cols[Math.floor(rnd() * 6)], ...off(rnd() * 6000, rnd() * 6.28), happened_at: iso(-10 + (rnd() * 600 - 100)) };
    if (cRule(a, b) !== sRule(a, b)) mismatch++;
  }
}

// 1) 평가 세트 → 가짜 DB 핑으로 변환
let n = 0;
const toPing = (p, q) => {
  const h = p.hours_after ?? (p.hours_before != null ? -p.hours_before : 0);
  const t = q ? iso(-2 + h) : iso(-2);
  const loc = q ? off(p.dist_m ?? 0, (n % 8) * 0.785) : base;
  return { id: `p${++n}`, type: p.type, category: p.category, color: p.color ?? null, title: p.title ?? null, description: p.description ?? null,
    ai_description: null, ai_tags: p.features ?? null, search_radius_m: p.search_radius_m ?? null, photo_url: p.photo ? `https://eval.local/${p.photo}` : null,
    ...loc, happened_at: t, created_at: t, status: "open", owner_id: q ? "other" : "me", is_demo: false };
};

const pairs = [], analyzeRows = [], caseRows = [];
let geminiCalls = 0, geminiErrors = 0, latency = 0;
for (const file of caseFiles) {
  const set = JSON.parse(readFileSync(file, "utf8"));
  for (const c of set.match || []) {
    // mock 모드: 후보 제목으로 정답을 찾아, 같은 물건이면 90점·다르면 20점을 주는 '정확한 가상 AI'
    const labelByTitle = Object.fromEntries(c.candidates.map(x => [x.title, x.label]));
    const mock = body => {
      const txt = body.contents[0].parts.map(p => p.text || "").join("\n");
      const results = [...txt.matchAll(/\[후보 (\d+)\][^\n]*제목:([^/]*) \//g)].map(m => ({ index: +m[1], score: labelByTitle[m[2].trim()] === "same" ? 90 : 20, reason: "가상 AI" }));
      return { results };
    };
    const edge = await loadEdge({ mode, edgePath, mock });
    const q = toPing(c.query);
    const cands = c.candidates.map(x => ({ ...toPing(x, q), _label: x.label }));
    edge.state.db.pings = [q, ...cands];
    const t0 = Date.now();
    const out = await edge.call({ action: "match", ping_id: q.id });
    const ms = Date.now() - t0;
    edge.restore();
    if (out.error) throw new Error(`${c.id}: ${out.error}`);
    const g = edge.state.log.gemini; geminiCalls += g.length; geminiErrors += g.filter(x => x.status !== 200).length; latency += ms;
    // 서버와 같은 방식으로 후보 순서를 재구성해 AI 점수를 붙인다
    const ranked = cands.map(o => ({ o, rule: sRule(q, o) })).filter(x => x.rule >= 40).sort((a, b) => b.rule - a.rule).slice(0, 5);
    let aiRes = [];
    try { const t = JSON.parse(g.at(-1)?.text || "{}"); const txt = t?.candidates?.[0]?.content?.parts?.map(p => p.text ?? "").join("") ?? ""; aiRes = JSON.parse(txt.replace(/^```(?:json)?/m, "").replace(/```$/m, "").trim()).results || []; } catch {}
    const alerted = new Set(out.matches.map(m => (q.type === "lost" ? m.sight_id : m.lost_id)));
    for (const o of cands) {
      const rule = sRule(q, o), idx = ranked.findIndex(x => x.o.id === o.id);
      const ai = idx > -1 ? aiRes.find(r => Number(r.index) === idx) : null;
      const row = out.matches.find(m => (q.type === "lost" ? m.sight_id : m.lost_id) === o.id);
      pairs.push({ case: c.id, cand: o.title, label: o._label, rule, prefiltered: idx > -1, ai: ai ? Number(ai.score) : null,
        final: row ? row.score : (idx > -1 ? (ai ? Math.round(Number(ai.score) * 0.65 + rule * 0.35) : Math.round(rule * 0.8)) : null),
        alert: alerted.has(o.id), reason: row?.reason || ai?.reason || "" });
    }
    caseRows.push({ case: c.id, note: c.note || "", ms });
  }
  for (const a of set.analyze || []) {
    if (mode !== "gemini") { analyzeRows.push({ id: a.id, skipped: true }); continue; }
    const edge = await loadEdge({ mode, edgePath });
    const img = readFileSync(join(evalDir, a.photo)).toString("base64");
    const t0 = Date.now();
    const out = await edge.call({ action: "analyze", image: img, type: a.type || "sight" });
    edge.restore(); latency += Date.now() - t0; geminiCalls += edge.state.log.gemini.length;
    if (out.error) { geminiErrors++; analyzeRows.push({ id: a.id, error: out.error }); continue; }
    analyzeRows.push({ id: a.id, catOk: out.category === a.expect?.category, colorOk: out.color === a.expect?.color, got: `${out.category}/${out.color}`, want: `${a.expect?.category}/${a.expect?.color}`, title: out.title, privacy: out.privacy_warning || "" });
  }
}

// 2) 지표
const tp = pairs.filter(p => p.label === "same" && p.alert).length;
const fp = pairs.filter(p => p.label === "diff" && p.alert).length;
const fn = pairs.filter(p => p.label === "same" && !p.alert).length;
const tn = pairs.filter(p => p.label === "diff" && !p.alert).length;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const precision = pct(tp, tp + fp), recall = pct(tp, tp + fn);
const f1 = precision != null && recall != null && precision + recall ? Math.round((2 * precision * recall) / (precision + recall) * 10) / 10 : null;
const preRecall = pct(pairs.filter(p => p.label === "same" && p.prefiltered).length, pairs.filter(p => p.label === "same").length);
const an = analyzeRows.filter(r => !r.skipped && !r.error);

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const md = [
  `# 매칭 평가 결과 · ${mode}${label ? " · " + label : ""}`,
  `- 실행: ${new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · Edge Function: ${basename(edgePath)} · 세트: ${caseFiles.map(f => basename(f)).join(", ")}`,
  `- 모드: ${mode === "gemini" ? `실제 Gemini (${process.env.GEMINI_MODEL || "함수 기본 모델"})` : "규칙 점수만 (Gemini 꺼짐 → 서버의 AI 실패 대비 경로: 규칙×0.8)"}`,
  `- 화면·서버 규칙 점수 일치: ${mismatch ? `❌ 2000쌍 중 ${mismatch}쌍 다름` : "✅ 2000쌍 모두 같음"}`,
  "",
  `| 지표 | 값 |`, `|---|---|`,
  `| 알림 기준 | 최종 점수 ${THRESHOLD}점 이상 |`,
  `| 정밀도 (알림 중 진짜 비율) | ${precision ?? "-"}% (${tp}/${tp + fp}) |`,
  `| 재현율 (진짜 중 알림 비율) | ${recall ?? "-"}% (${tp}/${tp + fn}) |`,
  `| F1 | ${f1 ?? "-"} |`,
  `| 1차 후보 통과율 (규칙 40점↑·상위 5) | ${preRecall ?? "-"}% |`,
  `| 잘못된 알림 | ${fp}건 · 놓친 매칭 ${fn}건 · 올바른 무시 ${tn}건 |`,
  `| Gemini 호출 | ${geminiCalls}회 (오류 ${geminiErrors}) · 평균 ${caseRows.length ? Math.round(latency / (caseRows.length + an.length)) : 0}ms |`,
  ...(an.length ? [`| 사진 분석: 종류 정확도 | ${pct(an.filter(r => r.catOk).length, an.length)}% (${an.length}장) |`, `| 사진 분석: 색 정확도 | ${pct(an.filter(r => r.colorOk).length, an.length)}% |`] : []),
  "",
  "## 후보별 상세",
  "| 사례 | 후보 | 정답 | 규칙 | AI | 최종 | 알림 | 판정 |", "|---|---|---|---|---|---|---|---|",
  ...pairs.map(p => `| ${p.case} | ${p.cand} | ${p.label === "same" ? "같음" : "다름"} | ${p.rule} | ${p.ai ?? "-"} | ${p.final ?? "제외"} | ${p.alert ? "🔔" : ""} | ${(p.label === "same") === p.alert ? "✅" : p.alert ? "❌ 잘못된 알림" : "❌ 놓침"} |`),
  ...(analyzeRows.length ? ["", "## 사진 분석", "| 사진 | 결과 | 정답 | 종류 | 색 | 개인정보 경고 |", "|---|---|---|---|---|---|",
    ...analyzeRows.map(r => r.skipped ? `| ${r.id} | (규칙 모드라 건너뜀) | | | | |` : r.error ? `| ${r.id} | 오류: ${r.error} | | | | |` : `| ${r.id} | ${r.got} (${r.title}) | ${r.want} | ${r.catOk ? "✅" : "❌"} | ${r.colorOk ? "✅" : "❌"} | ${r.privacy} |`)] : []),
].join("\n");

mkdirSync(join(evalDir, "results"), { recursive: true });
const outBase = join(evalDir, "results", `${stamp}-${mode}${label ? "-" + label.replace(/[^\w가-힣-]/g, "_") : ""}`);
writeFileSync(outBase + ".md", md);
writeFileSync(outBase + ".json", JSON.stringify({ mode, label, edge: basename(edgePath), mismatch, precision, recall, f1, preRecall, tp, fp, fn, tn, pairs, analyze: analyzeRows }, null, 2));
console.log(md);
console.log(`\n저장: ${outBase}.md`);
process.exit(mismatch ? 1 : 0);
