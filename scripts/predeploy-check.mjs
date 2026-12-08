#!/usr/bin/env node
// 찾아PING 배포 전 점검 — `npm run check` (E2E 테스트까지: `npm run check -- --e2e`)
// 실패 항목이 하나라도 있으면 종료 코드 1. 운영 서버에는 접속하지 않는다.
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { execSync, spawnSync } from "node:child_process";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = f => readFileSync(join(root, f), "utf8");
const results = [];
const ok = (name, detail = "") => results.push({ level: "OK", name, detail });
const fail = (name, detail = "") => results.push({ level: "FAIL", name, detail });
const warn = (name, detail = "") => results.push({ level: "WARN", name, detail });

// 1) 배포 대상 파일 목록 (git이 추적하는 파일, 없으면 폴더 전체)
let files;
try { files = execSync("git ls-files --cached --others --exclude-standard", { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean); }
catch {
  const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); if (/node_modules|\.git$|test-results/.test(p)) return []; return statSync(p).isDirectory() ? walk(p) : [relative(root, p)]; });
  files = walk(root);
}

// 2) 비밀 키 검사 — 공개 저장소에 들어가면 안 되는 값
const jwtRole = tok => { try { return JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString()).role; } catch { return null; } };
const secretHits = [];
for (const f of files) {
  if (/\.(png|jpe?g|gif|woff2?|ico|zip)$/i.test(f) || !existsSync(join(root, f)) || !statSync(join(root, f)).isFile()) continue;
  const t = read(f);
  if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(t)) secretHits.push(`${f}: Supabase secret 키(sb_secret_)`);
  if (/AIza[0-9A-Za-z_-]{30,}/.test(t)) secretHits.push(`${f}: Google/Gemini API 키(AIza…)`);
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) secretHits.push(`${f}: 개인 키`);
  for (const m of t.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g))
    if (jwtRole(m[0]) === "service_role") secretHits.push(`${f}: service_role JWT`);
  if (/GEMINI_API_KEY\s*[=:]\s*["']?[A-Za-z0-9_-]{20,}/.test(t) && !f.endsWith(".example")) secretHits.push(`${f}: GEMINI_API_KEY 값`);
}
secretHits.length ? fail("비밀 키 노출 없음", secretHits.join("; ")) : ok("비밀 키 노출 없음", `${files.length}개 파일 검사`);

// 2-1) GitHub Pages(Jekyll)가 마크다운을 처리하다 깨지지 않도록 Liquid 문법 검사
const liquid = files.filter(f => /\.(md|html)$/i.test(f) && existsSync(join(root, f)) && statSync(join(root, f)).isFile() && /\{\{|\{%/.test(read(f)));
liquid.length ? fail("GitHub Pages 빌드 안전", "Liquid 문법({{ 또는 {%) 발견: " + liquid.join(", ")) : ok("GitHub Pages 빌드 안전");

// 3) config.js — 운영 모드 설정이 살아 있는지 (비어 있으면 실제 사이트가 데모 모드가 됨)
const cfg = read("config.js");
const val = k => (cfg.match(new RegExp(`${k}\\s*:\\s*"([^"]*)"`)) || [])[1] ?? null;
const url = val("SUPABASE_URL"), anon = val("SUPABASE_ANON_KEY"), kakao = val("KAKAO_JS_KEY");
if (!url || !anon) fail("config.js 운영 설정", "SUPABASE_URL/ANON_KEY가 비어 있음 → 실제 사이트가 데모 모드로 바뀜");
else if (!/^https:\/\/hrdewpekjermaefxwdrx\.supabase\.co$/.test(url)) warn("config.js 운영 설정", `예상과 다른 Supabase URL: ${url}`);
else if (!/^(sb_publishable_|eyJ)/.test(anon)) fail("config.js 운영 설정", "ANON_KEY 형식이 공개용(publishable/anon)이 아님");
else if (anon.startsWith("eyJ") && jwtRole(anon) !== "anon") fail("config.js 운영 설정", `ANON_KEY의 role이 ${jwtRole(anon)}`);
else ok("config.js 운영 설정", "Supabase URL·공개 키 정상");
kakao ? ok("카카오맵 키", "설정됨") : warn("카카오맵 키", "비어 있음 → OpenStreetMap으로 대체됨");

// 4) index.html이 참조하는 로컬 파일이 모두 있는지
const html = read("index.html");
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|data:|#|mailto:)/.test(u));
const missing = refs.filter(r => !existsSync(join(root, r.split("?")[0])));
missing.length ? fail("index.html 참조 파일", "없음: " + missing.join(", ")) : ok("index.html 참조 파일", refs.join(", "));
const untracked = refs.filter(r => !files.includes(r.split("?")[0]));
if (untracked.length) warn("index.html 참조 파일", "git에 아직 추가 안 됨: " + untracked.join(", "));

// 5) 자바스크립트 문법
for (const f of ["app.js", "map.js", "icons.js", "config.js"]) {
  const r = spawnSync(process.execPath, ["--check", join(root, f)], { encoding: "utf8" });
  r.status === 0 ? ok(`문법 ${f}`) : fail(`문법 ${f}`, (r.stderr || "").split("\n").slice(0, 4).join(" "));
}

// 6) 서버 코드 백업 — 로컬에만 두고 공개 저장소에는 올리지 않는다
const leaked = files.filter(f => f.startsWith("supabase/") || /^eval\/experiments\/.*\.ts$/.test(f)); // 프롬프트가 든 서버 코드·실험본
leaked.length ? fail("supabase/ 비공개 유지", "공개 저장소에 올라갈 예정: " + leaked.join(", ") + " (.gitignore 확인)") : ok("supabase/ 비공개 유지", "깃 대상 아님");
for (const f of ["supabase/functions/ai/index.ts", "supabase/schema.sql"])
  existsSync(join(root, f)) ? ok(`로컬 백업 ${f}`) : warn(`로컬 백업 ${f}`, "이 컴퓨터에 없음 — 서버 규칙 비교·매칭 평가는 건너뜀");

// 7) (선택) E2E 테스트
if (process.argv.includes("--e2e")) {
  const r = spawnSync("npx", ["playwright", "test", "--reporter=line"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  const tail = (r.stdout || "").trim().split("\n").slice(-3).join(" ");
  r.status === 0 ? ok("E2E 테스트", tail) : fail("E2E 테스트", tail || r.stderr);
}

// 출력
const icon = { OK: "✅", WARN: "⚠️ ", FAIL: "❌" };
for (const r of results) console.log(`${icon[r.level]} ${r.name}${r.detail ? " — " + r.detail : ""}`);
const failed = results.filter(r => r.level === "FAIL").length;
console.log(failed ? `\n배포 금지: 실패 ${failed}건` : "\n배포 전 점검 통과 (사용자 승인 후 배포)");
process.exit(failed ? 1 : 0);
