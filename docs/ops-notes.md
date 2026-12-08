# 운영 메모

## 승인 대기 (사용자가 결정)
| 항목 | 내용 | 위험 | 상태 |
|---|---|---|---|
| DB 권한 정리 | 운영 DB의 `anon`·`authenticated`에 REFERENCES·TRIGGER·TRUNCATE 권한이 남아 있음(새 프로젝트 기본값으로 추정). 앱의 REST API로는 쓸 수 없는 권한이라 당장 위험은 낮음 | 낮음 | 보류 — 제출 후 검토 |
| Gemini 실패 시 알림 기준 | Gemini가 실패하면 최종 점수 = 규칙 × 0.8이라 색이 다른 같은 종류도 55점을 넘어 알림이 갈 수 있음(평가 세트에서 잘못된 알림 3/8) | 중간 | 보류 — 실제 사진 평가 후 판단 |
| 2km 밖 물건 | (해결 예정) 분실핑 '찾는 범위' 도입: 범위 안 거리 만점, 밖은 서서히 감점, 범위 밖은 AI 75점 이상일 때만 알림 | - | 운영 반영 승인 대기 |

권한 정리 SQL (승인 후, SQL Editor에서):
```sql
revoke references, trigger, truncate on all tables in schema public from anon, authenticated;
```

## 배포 절차
1. `npm run check -- --e2e` 통과
2. 사용자에게 변경 요약·테스트 결과 보고 → 승인
3. GitHub 'Upload files'로 바뀐 파일만 올림 → 커밋 메시지에 무엇을 바꿨는지
4. 저장소를 다시 받아 파일이 로컬과 같은지 확인, 실제 사이트에서 콘솔 오류·지도·핀·등록 버튼 확인

## Supabase 백업 갱신 (공개 저장소에 올리지 않음)
- 보관 위치: 작업 컴퓨터의 `supabase/`(.gitignore) + Claude 프로젝트 '찾아ping'의 `backup/` 문서 3개
- Edge Function: 대시보드 → Edge Functions → ai → Code 내용을 `supabase/functions/ai/index.ts`에 그대로 (비밀 키는 코드에 없고 Secrets에만 있음)
- DB 구조: SQL Editor에서 `supabase/backup-query.sql` 실행(읽기 전용) → 결과를 `schema.sql`과 비교
- 마지막 확인: 2026-12-08 — Edge Function 바이트 단위 일치(sha256 672f1df4…), DB 구조 일치(컬럼 40·제약 14·정책 11)
