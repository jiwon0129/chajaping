---
name: match-eval
description: 찾아PING AI 매칭·사진 분석의 정확도를 평가하고, Gemini 프롬프트를 바꿨을 때 전후를 비교한다. "매칭 정확도", "프롬프트 실험", "평가", "Gemini 성능" 요청에 사용한다.
---

# 매칭 정확도 평가

운영 DB·실제 서비스에는 영향이 없다. Edge Function 코드를 로컬에서 가짜 DB로 실행한다.
`supabase/functions/ai/index.ts`가 필요하다. 공개 저장소에는 없으므로, 없으면 Claude 프로젝트 '찾아ping'의 `backup/edge-function-ai.ts`를 그 경로에 저장해서 쓴다.

## 1. 평가 세트 준비
- 형식은 `eval/README.md`. 예시는 `eval/cases/sample.json`(사진 없음).
- 실제 사진은 `eval/photos/`에 넣는다(깃에 올라가지 않음 — 얼굴·카드번호 등 개인정보 사진은 쓰지 않거나 가린다).
- 균형: '같음'과 '다름'을 비슷하게, 헷갈리는 사례(같은 종류·다른 색, 비슷한 색·다른 브랜드, 반려동물)를 꼭 포함.

## 2. 실행
- Gemini 없이: `npm run eval:rules` (어디서나)
- 실제 Gemini: `GEMINI_API_KEY=… npm run eval:gemini` — 키는 사용자가 터미널에서 직접 넣는다. 파일·커밋·대화에 키를 남기지 않는다.
  - 무료 한도: 사례 하나당 Gemini 1회(매칭) + 사진 분석 1회. 20~30사례면 충분.
- 결과: `eval/results/<시각>-<모드>.md` (정밀도·재현율·F1·후보 통과율·사례별 표)

## 3. 프롬프트 실험 (전후 비교)
1. `supabase/functions/ai/index.ts`를 `eval/experiments/<이름>.ts`로 복사하고 프롬프트만 바꾼다.
2. 기준선: `npm run eval:gemini -- --label base`
3. 실험: `npm run eval:gemini -- --edge eval/experiments/<이름>.ts --label <이름>`
4. 두 결과의 정밀도·재현율·틀린 사례를 표로 비교 → 나아졌으면 사용자에게 보고하고, **운영 Edge Function 반영은 승인 후**.
5. Gemini 응답은 실행마다 조금씩 다르다. 차이가 작으면 2~3번 돌려 평균을 본다.

## 4. 보고
- Process Book '테스트 후 프롬프트 수정 내역'에 넣기 좋게: 무엇을 바꿨나 → 왜(틀린 사례) → 전후 숫자 → 남은 한계.
- 화면·서버 규칙 점수 일치 줄이 ❌이면 다른 것보다 먼저 보고한다.
