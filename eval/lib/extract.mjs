// app.js(화면)와 index.ts(서버)에서 규칙 점수 함수를 그대로 꺼내 온다 — 복사본을 만들지 않기 위해.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

function block(src, startRe) {
  const m = startRe.exec(src);
  if (!m) throw new Error(`함수를 찾지 못함: ${startRe}`);
  let i = src.indexOf("{", m.index), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(m.index, j + 1);
  }
  throw new Error("중괄호 짝이 맞지 않음");
}

export function clientRuleScore(appJsPath) {
  const src = readFileSync(appJsPath, "utf8");
  const pets = (src.match(/const PETS = (\[[^\]]*\]);/) || [])[1];
  if (!pets) throw new Error("app.js에서 PETS를 찾지 못함");
  const code = `const PETS = ${pets};\n${block(src, /function km\(/g)}\n${block(src, /function ruleScore\(/g)}\nreturn ruleScore;`;
  return new Function(code)();
}

export function serverRuleScore(indexTsPath) {
  const src = stripTypeScriptTypes(readFileSync(indexTsPath, "utf8"));
  const code = `${block(src, /function km\(/g)}\n${block(src, /function ruleScore\(/g)}\nreturn ruleScore;`;
  return new Function(code)();
}
