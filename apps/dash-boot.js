/* dash-boot.js — 현황판 데이터 로더 (인증 필요)
 *
 * 공개 저장소에는 어떤 개인정보도 넣지 않습니다. 각 현황판 페이지는 이 스크립트를
 * 먼저 불러와 릴레이 서버의 인증 API에서 데이터를 받아온 뒤 화면을 그립니다.
 *
 *   window.__dashReady  : Promise<data>   데이터 1회 로드
 *   window.__dashFetch(): Promise<data>   다시 불러오기
 *   window.__dashMeta   : {updated_at, title, stats}
 *   window.__dashError  : 실패 코드 (없으면 null)
 */
(function () {
  'use strict';
  var CONFIG_KEY = 'pickle.dashboard.config.v1';
  var id = window.__DASH_ID__ || '';

  window.__dashMeta = null;
  window.__dashError = null;

  function readConfig() {
    var cfg = {};
    try { cfg = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {}; } catch (err) { cfg = {}; }
    var publicCfg = window.PICKLE_CONFIG || {};
    return {
      base: String(cfg.relayUrl || publicCfg.relayUrl || '').replace(/\/+$/, ''),
      token: cfg.sessionToken || ''
    };
  }

  function endpoint(id) {
    if (!id) return '';
    if (id === 'tsushima') return '/api/dashboards/tsushima/live';
    return '/api/dashboards/' + encodeURIComponent(id);
  }

  function lockText(code) {
    var map = {
      unauthenticated: '로그인이 필요합니다. 대시보드의 <b>설정</b> 탭에서 릴레이에 로그인하면 현황판이 열립니다.',
      unauthorized: '세션이 만료되었습니다. 대시보드의 <b>설정</b> 탭에서 다시 로그인하세요.',
      relay_not_configured: '릴레이 주소가 설정되어 있지 않습니다. 대시보드의 <b>설정</b> 탭에서 먼저 연결하세요.',
      forbidden: '이 데이터에 접근할 권한이 없습니다.',
      network_error: '릴레이 서버에 연결하지 못했습니다. (무료 플랜은 첫 요청에 최대 50초 걸릴 수 있습니다)'
    };
    return map[code] || '데이터를 불러오지 못했습니다.';
  }

  function showLock(code) {
    if (document.getElementById('dashLockOverlay')) return;
    var box = document.createElement('div');
    box.id = 'dashLockOverlay';
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(16,18,20,.72)';
    box.innerHTML =
      '<div style="max-width:430px;background:#fff;color:#191f28;border-radius:16px;padding:24px;text-align:center;' +
      'font-family:-apple-system,\'Apple SD Gothic Neo\',\'Noto Sans KR\',sans-serif;box-shadow:0 18px 44px rgba(0,0,0,.32)">' +
      '<div style="font-size:30px">🔒</div>' +
      '<div style="font-weight:800;font-size:16px;margin:8px 0 6px">현황판 잠김</div>' +
      '<div style="font-size:13px;line-height:1.65;color:#4e5968">' + lockText(code) + '</div>' +
      '<button type="button" id="dashLockRetry" style="margin-top:14px;border:0;background:#ffd43b;color:#191f28;' +
      'font-weight:800;padding:10px 18px;border-radius:10px;cursor:pointer;font-size:13px">다시 시도</button>' +
      '<div style="font-size:11px;color:#8b95a1;margin-top:10px">code: ' + String(code) + '</div></div>';
    (document.body || document.documentElement).appendChild(box);
    var retry = document.getElementById('dashLockRetry');
    if (retry) retry.addEventListener('click', function () { location.reload(); });
  }

  function fetchData() {
    var cfg = readConfig();
    if (!cfg.base) return Promise.reject('relay_not_configured');
    if (!cfg.token) return Promise.reject('unauthenticated');
    return fetch(cfg.base + endpoint(id), {
      headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/json' },
      cache: 'no-store'
    }).then(function (response) {
      if (response.status === 401) throw 'unauthorized';
      if (response.status === 403) throw 'forbidden';
      if (!response.ok) throw 'http_' + response.status;
      return response.json().then(function (json) {
        window.__dashMeta = {
          updated_at: json.updated_at || null,
          title: json.title || '',
          stats: json.stats || {}
        };
        window.__dashError = null;
        return (json && json.data) || {};
      });
    }).catch(function (err) {
      var code = typeof err === 'string' ? err : 'network_error';
      window.__dashError = code;
      throw code;
    });
  }

  window.__dashFetch = function () {
    return fetchData().catch(function (code) { showLock(code); throw code; });
  };

  window.__dashReady = window.__dashFetch();
  window.__dashReady.catch(function () { /* 잠금 화면으로 안내 */ });
})();
