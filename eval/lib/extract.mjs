// app.js(화면)와 index.ts(서버)에서 규칙 점수 함수를 그대로 꺼내 온다 — 복사본을 만들지 않기 위해.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

function block(src, startRe, required = true) {
  const m = startRe.exec(src);
  if (!m) { if (required) throw new Error(`함수를 찾지 못함: ${startRe}`); return ""; }
  let i = src.indexOf("{", m.index), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(m.index, j + 1);
  }
  throw new Error("중괄호 짝이 맞지 않음");
}
const line = (src, re) => (src.match(re) || [""])[0];

function build(src) {
  const pets = line(src, /const PETS = \[[^\]]*\];/);
  const similar = line(src, /const SIMILAR_COLORS = \[.*\];/);
  const code = `${pets || 'const PETS = ["강아지","고양이"];'}\n${similar}\n${block(src, /function km\(/g)}\n${block(src, /function rangeOf\(/g, false)}\n${block(src, /function ruleScore\(/g)}\nreturn { ruleScore, rangeOf: typeof rangeOf === "function" ? rangeOf : null };`;
  return new Function(code)();
}
export const clientRules = (appJsPath) => build(readFileSync(appJsPath, "utf8"));
export const serverRules = (indexTsPath) => build(stripTypeScriptTypes(readFileSync(indexTsPath, "utf8")));
export const clientRuleScore = (p) => clientRules(p).ruleScore;
export const serverRuleScore = (p) => serverRules(p).ruleScore;
