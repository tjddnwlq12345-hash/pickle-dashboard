# pickle-dashboard

피클(Pickle)과 메타 뮤즈(Meta Muse)를 잇는 **웹 대시보드**입니다.
에이전트 채팅방 + 6개 현황판(대출·자산, 보험, 쌀먹, 공모전, 공모전 전략, 대마도 날씨)을
한 화면에 모았습니다.

- 배포: GitHub Pages (`main` / 루트) → https://tjddnwlq12345-hash.github.io/pickle-dashboard/
- 데이터: 전부 비공개 릴레이 서버(https://pickle-relay.onrender.com)의 **인증 API**에서만 받아옵니다.

> ⚠️ 이 저장소는 **공개**입니다. 실명·연락처·이메일·주소·여권번호·계좌번호·대출 잔액·
> 보험 증권번호 같은 개인/금융 정보와 API 키를 **절대 코드에 넣지 마세요.**
> 현황판 숫자는 `pickle-relay` 저장소(비공개)의 `data/dashboards/*.json`에 있고,
> 이 저장소에는 UI만 있습니다.

## 화면 구성

| 탭 | 내용 |
| --- | --- |
| 💬 에이전트 채팅 | 카카오톡 스타일(최대 560px). 3인 말풍선 — 나(오른쪽 노란 `#FEE500`), 피클(왼쪽 민트), 메타 뮤즈(왼쪽 연보라) — 아바타·이름 표시. 입력창 위 **💬 1회 질문 / 🤖 자동 회의** 토글, 회의는 **4턴 / 6턴 / 8턴** 알약(기본 4턴, sessionStorage 유지). 2턴 이후 중계문(`[자동 회의 n/N]`)은 `🤝 회의 2/4 · 피클에게 전달 중` 배지로 접혀서 보입니다. 28초마다 `/api/agent-chat/feed` 갱신, 25초마다 `/api/muse-chat/replies` 폴링 후 자동 `ack`. **정리** 버튼은 화면(세션 저장소)만 비우고 서버 기록은 유지합니다. |
| 📊 현황판 | 대출·자산 / 보험 / 쌀먹 / 공모전 / 공모전 전략 / 대마도 날씨 6개. 로그인 전에는 잠금 안내가 보입니다. |
| 🗂 기록 | 대기+완료 대화의 읽기 전용 피드 |
| ⚙️ 설정 | 릴레이 URL·공용 키로 세션 로그인, 연결 테스트, Google 로그인 자리, 세션 정보 |

상단 **지시 대상** 선택으로 `피클AI` / `메타 뮤즈` 를 골라 보냅니다(`target` 필드).
자동 회의는 항상 메타 뮤즈(`agent-room`)가 먼저 열고, 피클 → 메타 뮤즈 순서로
번갈아 답합니다. `meeting_turns`는 4/6/8 중에서 고릅니다.

## 처음 연결하기

1. 페이지를 열고 **⚙️ 설정** 으로 이동
2. 릴레이 URL: `https://pickle-relay.onrender.com`
3. 공용 키(`RELAY_API_KEY`)를 붙여넣고 **세션 로그인**
   - 키는 그 브라우저의 localStorage에만 저장되고, 공개 저장소·서버 로그에는 남지 않습니다.
   - 세션 토큰은 7일간 유효합니다. 만료되면 키를 다시 넣으면 됩니다.
4. **연결 테스트** 로 `/health` 확인 → 현황판 탭이 열립니다.

> 무료 플랜은 15분 정도 요청이 없으면 잠들어서 첫 요청이 최대 50초 걸릴 수 있습니다.
> 화면이 "릴레이 연결 실패"로 보이면 잠시 뒤 다시 시도하세요.

## Google 로그인 (선택, 아직 미설정)

지금은 공용 키 → 세션 토큰 방식만 동작합니다. Google 로그인은 아래 4단계로 켤 수 있습니다.

1. Google Cloud Console → **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)** 생성
2. 승인된 자바스크립트 원본에 `https://tjddnwlq12345-hash.github.io` 추가
3. 이 저장소 `config.js` 의 `googleClientId` 에 클라이언트 ID 입력 (커밋)
4. Render 서비스 환경변수에 `GOOGLE_CLIENT_ID`(같은 값)와 `RELAY_ALLOWED_EMAILS`(로그인 허용 이메일) 설정

설정하면 설정 탭에 Google 로그인 버튼이 나타나고, 릴레이가 ID 토큰을 검증해 세션 토큰을 발급합니다.

## 파일 구조

```
index.html          앱 셸 (채팅 · 현황판 · 기록 · 설정)
styles.css
app.js              셸 로직 (인증·채팅 폴링·현황판 목록)
config.js           공개 설정 (relayUrl, googleClientId) — 비밀값 금지
apps/
  dash-boot.js      현황판 데이터 로더 (세션 토큰으로 인증 API 호출)
  loan.html         대출·자산 현황판
  insurance.html    보험 점검
  ssalmeok.html     쌀먹 현황
  contest.html      공모전·경품
  contest-strategy.html  공모전 전략
  tsushima.html     대마도 날씨
```

`apps/*.html` 을 다시 만드는 변환기는 개인정보 문자열을 패턴으로 들고 있어
**비공개 저장소**(`pickle-relay/scripts/build_public_apps.py`)에만 있습니다.

`apps/*.html` 은 Pickle 앱의 미니앱(`mini-apps/*`)에서 데이터 상수를 걷어내고
`dash-boot.js` 로 인증 API 데이터를 받도록 바꾼 것입니다. 원본을 고쳤다면
비공개 저장소의 `python3 scripts/build_public_apps.py --out <이 저장소>/apps` 로
다시 만들고, 잘라낸 개인정보 블록(`private_blocks.json`)을 비공개 데이터에 반영하세요.

## 보안 원칙

- 공개 저장소에는 PII·키·실데이터를 넣지 않습니다.
- 현황판 데이터는 세션 토큰 또는 공용 키가 있어야만 내려옵니다(401/403).
- 공용 키가 노출됐다고 판단되면 Render 환경변수 `RELAY_API_KEY` 를 새 값으로 바꾸면 즉시 무효화됩니다.
  (세션 토큰도 키에서 서명되므로 함께 무효화됩니다.)
- 릴레이는 GitHub Pages 오리진에 대해서만 CORS 를 허용합니다.
