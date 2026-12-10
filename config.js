/* 공개 설정 — 이 파일은 공개 저장소에 들어갑니다.
 *
 * 절대 여기에 개인정보나 API 키를 넣지 마세요.
 * - relayUrl: 비어 있으면 사용자가 화면(설정 탭)에서 직접 입력합니다.
 *   기본값을 넣고 싶으면 주소만 적으세요 (키는 절대 금지).
 * - googleClientId: Google OAuth "웹 애플리케이션" 클라이언트 ID.
 *   값을 넣는 순간 설정 탭에 Google 로그인 버튼이 나타납니다.
 *   (릴레이 서버에도 GOOGLE_CLIENT_ID, RELAY_ALLOWED_EMAILS 를 같은 값으로 설정)
 */
window.PICKLE_CONFIG = {
  relayUrl: 'https://pickle-relay.onrender.com',
  googleClientId: ''
};
