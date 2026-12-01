// 찾아PING 설정 — Supabase 대시보드 → Project Settings → API 에서 복사해 붙여넣으세요.
// anon key는 공개돼도 되는 키예요(보안은 RLS 정책이 담당). service_role 키는 절대 넣지 마세요.
// 두 값이 비어 있으면 '데모 모드'(내 브라우저에만 저장, AI는 흉내)로 동작합니다.
window.CHAJAPING_CONFIG = {
  SUPABASE_URL: "https://hrdewpekjermaefxwdrx.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_AVNPl27687ywrWDefBzYIw_SyG_mKG6",
  KAKAO_JS_KEY: "ab8b3cbaa4b6a4470ccc1bbba9be9bdb", // 카카오 디벨로퍼스 → 내 애플리케이션 → 앱 키 → JavaScript 키 (비우면 OpenStreetMap)
  FEEDBACK_URL: "",                 // 테스트 후 설문(구글폼 등) 링크
  DEFAULT_CENTER: [37.4600, 126.9520], // 서울대 관악캠퍼스
};
