// 테스트 전용 설정: Supabase·카카오 키를 비워 '데모 모드'로 실행한다.
// 실제 config.js 대신 이 파일이 주입되므로 테스트는 운영 DB·Gemini·카카오에 절대 접속하지 않는다.
window.CHAJAPING_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  KAKAO_JS_KEY: "",
  FEEDBACK_URL: "",
  DEFAULT_CENTER: [37.4600, 126.9520],
};
