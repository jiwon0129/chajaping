# 매칭 정확도 평가

`supabase/functions/ai/index.ts`(실제 Edge Function)를 **로컬에서 그대로** 실행해 평가한다.
이 파일은 프롬프트가 들어 있어 공개 저장소에 올리지 않는다. 없으면 평가를 건너뛰니, Claude 프로젝트의 비공개 사본을 그 경로에 넣고 실행한다.
DB는 메모리 속 가짜 DB를 써서 운영 Supabase에는 읽기·쓰기가 전혀 없다.

## 실행
```bash
npm run eval:rules                                  # Gemini 없이 (규칙 점수만, 무료)
GEMINI_API_KEY=키 npm run eval:gemini               # 실제 Gemini (내 컴퓨터 터미널에서)
GEMINI_API_KEY=키 npm run eval:gemini -- --edge eval/experiments/v2.ts --label v2   # 프롬프트 실험본
npm run eval:rules -- --cases eval/cases/내세트.json # 특정 세트만
```
결과는 `eval/results/`에 표(.md)와 원자료(.json)로 저장된다(깃 제외).

## 평가 세트 형식 (`eval/cases/*.json`)
```json
{
  "match": [
    { "id": "wallet-01", "note": "메모",
      "query": { "type": "lost", "category": "지갑", "color": "갈색", "title": "…", "description": "…", "photo": "photos/w1-lost.jpg" },
      "candidates": [
        { "label": "same", "type": "sight", "category": "지갑", "color": "갈색", "title": "…", "dist_m": 300, "hours_after": 2, "photo": "photos/w1-seen.jpg" },
        { "label": "diff", "type": "sight", "category": "지갑", "color": "검정", "title": "…", "dist_m": 200, "hours_after": 1 }
      ] }
  ],
  "analyze": [
    { "id": "w1", "photo": "photos/w1-seen.jpg", "type": "sight", "expect": { "category": "지갑", "color": "갈색" } }
  ]
}
```
- `type`: `lost`(분실) / `sight`(목격). 후보는 기준과 반대 유형.
- `category`·`color`: 앱의 목록과 같은 한국어 값 (지갑, 휴대폰, 이어폰, 가방, 열쇠, 카드/신분증, 우산, 의류, 전자기기, 강아지, 고양이, 기타 / 검정, 흰색, 회색, 갈색, 베이지, 빨강, 주황, 노랑, 초록, 파랑, 남색, 보라, 분홍, 은색, 금색, 기타)
- `dist_m`: 기준에서 떨어진 거리(m). `hours_after`(목격이 분실보다 몇 시간 뒤) 또는 `hours_before`.
- `photo`: `eval/` 기준 경로. 사진은 `eval/photos/`에 두면 깃에 올라가지 않는다.
- `label`: `same`(같은 물건) / `diff`(다른 물건).

## 지표
- **정밀도**: 알림이 간 것 중 진짜 같은 물건 비율 (낮으면 엉뚱한 알림이 많음)
- **재현율**: 진짜 같은 물건 중 알림이 간 비율 (낮으면 찾을 수 있는 걸 놓침)
- **1차 후보 통과율**: 규칙 점수 단계(40점↑·상위 5)를 통과한 비율 — 여기서 빠지면 Gemini가 볼 기회도 없음
- 첫 줄의 **화면·서버 규칙 점수 일치**가 ❌면 데모 모드와 실제 서비스 결과가 달라진 것
