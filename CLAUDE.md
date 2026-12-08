# 찾아PING — 프로젝트 안내 (Claude Code · Codex 공통)

잃어버린 물건·반려동물을 '목격핑'과 AI 매칭으로 찾는 웹앱. 대학 「AI 기반 창업 방법론」 기말 프로젝트(마감 2026-12-10 23:59 KST).
운영 사이트: https://jiwon0129.github.io/chajaping/ (GitHub Pages, `main` 브랜치 루트가 그대로 배포됨)

## 절대 규칙
1. **실제 배포(main에 push)와 운영 DB 변경은 사용자 승인 후에만.** 승인 없이 할 수 있는 건 로컬 수정·테스트·리뷰까지.
2. **비밀 키와 `supabase/`(프롬프트·DB 구조)를 공개 저장소에 넣지 않는다.** service_role / `sb_secret_` / Gemini(`AIza…`) 키는 Supabase Secrets에만 있다. `config.js`에는 공개용 값(Supabase URL, publishable 키, 카카오 JS 키)만.
3. **`config.js`의 운영 값은 지우거나 바꾸지 않는다.** 비우면 실제 사이트가 데모 모드가 된다. 테스트는 `tests/fixtures/demo-config.js`를 주입해서 데모 모드로 돈다.
4. **운영 Supabase에 쓰는 테스트 금지.** E2E는 외부 요청을 모두 막고, 매칭 평가는 Edge Function을 로컬에서 가짜 DB로 돌린다.
5. 기존 기능을 바꾸는 작업이면, 바꾸기 전과 후에 `npm test`가 통과해야 한다.
6. 사용자는 코딩을 전문으로 하지 않는다. 결과 보고는 한국어로, 파일·명령 대신 무엇이 바뀌는지 위주로.

## 구조
| 경로 | 내용 |
|---|---|
| `index.html` `style.css` `app.js` `map.js` `icons.js` | 앱 화면. 빌드 없음, React 없음. `app.js`는 ES 모듈 |
| `config.js` | 공개용 운영 설정 (위 규칙 2·3) |
| `logo-wordmark.svg` | 로고 글자(티머니 둥근바람 ExtraBold, 자간 −3%)를 윤곽선으로 바꾼 것. 폰트 파일은 배포하지 않는다(라이선스) |
| `supabase/` (**공개 저장소에 올리지 않음**, `.gitignore`) | Edge Function `ai` 코드(`functions/ai/index.ts`, 프롬프트 포함), DB 구조(`schema.sql`, 운영 DB에서 실행 금지), 읽기 전용 확인 조회(`backup-query.sql`). 원본은 Supabase 대시보드, 비공개 사본은 Claude 프로젝트 '찾아ping'의 `backup/` 문서. 작업할 컴퓨터에 이 폴더를 넣어 두면 서버 규칙 비교·매칭 평가가 켜진다 |
| `tests/` | Playwright: `e2e/`(데모 모드 화면 흐름), `unit/`(규칙 점수) |
| `eval/` | 매칭 정확도 평가 (`eval/README.md`) |
| `scripts/predeploy-check.mjs` | 배포 전 점검 |
| `.claude/skills/` `.claude/agents/` | 배포 점검·매칭 평가 스킬, 코드 리뷰·QA 서브에이전트 |
| `docs/ops-notes.md` | 운영 메모(배포 절차, 알려진 위험, 승인 대기 항목) |

## 동작 원리 (바꿀 때 같이 맞춰야 하는 것)
- 매칭 = 규칙 점수(종류 40·색 20·거리 25·시간 15) → 40점 이상 상위 5개 → Gemini 사진 비교 → **최종 = AI 65% + 규칙 35%**, 55점 이상이면 알림. Gemini 실패 시 규칙 × 0.8.
- 규칙 점수 함수는 **두 곳**에 있다: `app.js`의 `ruleScore`(데모 모드용)와 `supabase/functions/ai/index.ts`의 `ruleScore`(실제). 하나를 바꾸면 다른 하나도 바꾸고 `tests/unit/rules.spec.js`로 일치를 확인한다(로컬에 `supabase/`가 있을 때만 비교됨).
- 지도: 카카오맵 JS SDK, 실패하면 Leaflet/OpenStreetMap (`map.js` 어댑터).
- 로그: `api.log(이름, 메타)` → `events` 테이블. 기존 이벤트 이름을 바꾸지 말 것(검증자료에 쓰임).
- 디자인 토큰은 `style.css`의 `:root`. 색을 새로 넣기 전에 토큰부터 확인. 흰 글씨는 #00A1A8(19px 굵게) 위에서만, 오렌지·민트 위에는 차콜 글씨(명암 대비).

## 명령
```bash
npm install && npx playwright install chromium   # 처음 한 번
npm test                 # E2E + 규칙 단위 테스트 (데모 모드, 운영 서버 접속 없음)
npm run check            # 배포 전 점검 (비밀 키·config·참조 파일·문법·백업)
npm run check -- --e2e   # 점검 + 테스트 한 번에
npm run eval:rules       # 매칭 평가 (Gemini 없이)
GEMINI_API_KEY=… npm run eval:gemini   # 실제 Gemini로 평가 (키는 환경변수로만, 파일 저장 금지)
npm run serve            # http://localhost:4173 에서 앱 보기 (config.js 그대로라 운영 DB에 연결됨 — 핑을 올리지 말 것)
```

## 작업 흐름
1. 작업 전: 무엇을 바꿀지 한국어로 짧게 계획 → 큰 변경이면 사용자 확인.
2. 수정은 한 명(작성자)만. 검토는 `code-reviewer`·`qa-tester` 서브에이전트가 **읽기 전용**으로.
3. `npm run check -- --e2e` 통과 → 사용자에게 바뀐 점·테스트 결과·남은 위험을 보고 → **승인 후** 배포.
4. 배포 후 실제 사이트에서 확인(콘솔 오류, 지도·핀·등록 버튼). 휴대폰 캐시 때문에 옛 화면이 보일 수 있음을 안내.
5. Edge Function이나 DB를 바꿨다면 로컬 `supabase/`와 Claude 프로젝트의 `backup/` 사본도 같이 갱신.

## 배포 방법 (현재)
이 저장소는 사용자의 GitHub 계정 `jiwon0129`에만 쓰기 권한이 있다. Claude 작업 공간에 GitHub가 연결되지 않았을 때는 사용자 브라우저의 GitHub 'Upload files'(`/upload/main`)로 바뀐 파일을 올린다. 웹 편집기에 붙여넣기는 내용이 섞인 적이 있어 쓰지 않는다.
