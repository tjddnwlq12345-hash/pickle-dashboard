/* 피클 · 메타 뮤즈 대시보드 — 앱 셸
 *
 * 이 파일에는 개인정보가 없습니다. 모든 데이터는 릴레이 서버의
 * 인증 API(/api/...)를 통해서만 받아옵니다.
 */
(function () {
  'use strict';

  var PUBLIC_CONFIG = window.PICKLE_CONFIG || {};
  var CONFIG_KEY = 'pickle.dashboard.config.v1';
  var CHAT_KEY = 'pickle.dashboard.chat.v1';
  var COMPOSE_KEY = 'pickle.dashboard.compose.v1';
  var FEED_INTERVAL = 28000;   // 28초마다 피드 갱신
  var REPLY_INTERVAL = 25000;  // 25초마다 답변 폴링 + ack

  var TARGET_LABEL = { 'pickle-ai': '피클AI', 'meta-muse': '메타 뮤즈' };
  var SPEAKERS = {
    user: { name: '나', emoji: '🙋' },
    pickle: { name: '피클', emoji: '🥒' },
    muse: { name: '메타 뮤즈', emoji: '🎧' }
  };
  var MEETING_TURNS = [4, 6, 8];

  var DEFAULTS = {
    relayUrl: (PUBLIC_CONFIG.relayUrl || '').replace(/\/+$/, ''),
    sessionToken: '',
    expiresAt: 0,
    via: '',
    subject: '',
    target: 'meta-muse'
  };

  var state = {
    cfg: loadConfig(),
    compose: loadCompose(),
    feed: [],
    cleared: new Set(loadCleared()),
    dashboards: [],
    dashLoaded: false,
    openDash: null,
    feedTimer: null,
    replyTimer: null,
    lastSync: null,
    version: ''
  };

  /* ------------------------------------------------------------------ */
  /* 저장소                                                              */
  /* ------------------------------------------------------------------ */
  function loadConfig() {
    var cfg = Object.assign({}, DEFAULTS);
    try {
      var raw = localStorage.getItem(CONFIG_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        Object.keys(cfg).forEach(function (key) {
          if (saved[key] !== undefined && saved[key] !== null) cfg[key] = saved[key];
        });
      }
    } catch (err) { /* ignore */ }
    return cfg;
  }

  function saveConfig() {
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(state.cfg)); } catch (err) { /* ignore */ }
  }

  function loadCleared() {
    try { return JSON.parse(sessionStorage.getItem(CHAT_KEY + '.cleared') || '[]'); } catch (err) { return []; }
  }

  /* 보내기 방식(1회 질문 / 자동 회의)과 턴 수는 sessionStorage에만 저장한다. */
  function loadCompose() {
    var base = { mode: 'single', turns: 4 };
    try {
      var raw = sessionStorage.getItem(COMPOSE_KEY);
      if (raw) {
        var saved = JSON.parse(raw) || {};
        if (saved.mode === 'meeting' || saved.mode === 'single') base.mode = saved.mode;
        var turns = Number(saved.turns);
        if (MEETING_TURNS.indexOf(turns) >= 0) base.turns = turns;
      }
    } catch (err) { /* ignore */ }
    return base;
  }

  function saveCompose() {
    try { sessionStorage.setItem(COMPOSE_KEY, JSON.stringify(state.compose)); } catch (err) { /* ignore */ }
  }

  function saveCleared() {
    try { sessionStorage.setItem(CHAT_KEY + '.cleared', JSON.stringify(Array.from(state.cleared))); } catch (err) { /* ignore */ }
  }

  function persistFeed() {
    try { sessionStorage.setItem(CHAT_KEY + '.feed', JSON.stringify(state.feed.slice(-80))); } catch (err) { /* ignore */ }
  }

  function restoreFeed() {
    try {
      var raw = sessionStorage.getItem(CHAT_KEY + '.feed');
      if (raw) state.feed = JSON.parse(raw) || [];
    } catch (err) { state.feed = []; }
  }

  /* ------------------------------------------------------------------ */
  /* 유틸                                                                */
  /* ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }

  function esc(text) {
    return String(text == null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function toast(message, ms) {
    var el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { el.hidden = true; }, ms || 2600);
  }

  function timeLabel(iso) {
    if (!iso) return '';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
  }

  function dateKey(iso) {
    if (!iso) return '';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  }

  function dateLabel(key) {
    if (!key) return '';
    var parts = key.split('-').map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    var weekday = ['일', '월', '화', '수', '목', '금', '토'][date.getUTCDay()];
    return parts[0] + '년 ' + parts[1] + '월 ' + parts[2] + '일 (' + weekday + ')';
  }

  function won(value) {
    var num = Number(value);
    if (!isFinite(num)) return '-';
    if (Math.abs(num) >= 100000000) return (num / 100000000).toFixed(2) + '억';
    if (Math.abs(num) >= 10000) return Math.round(num / 10000).toLocaleString('ko-KR') + '만';
    return num.toLocaleString('ko-KR');
  }

  function relTime(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    var diff = (Date.now() - date.getTime()) / 1000;
    if (diff < 60) return '방금';
    if (diff < 3600) return Math.floor(diff / 60) + '분 전';
    if (diff < 86400) return Math.floor(diff / 3600) + '시간 전';
    return Math.floor(diff / 86400) + '일 전';
  }

  /* ------------------------------------------------------------------ */
  /* API                                                                 */
  /* ------------------------------------------------------------------ */
  function relayBase() {
    return (state.cfg.relayUrl || '').replace(/\/+$/, '');
  }

  function isLoggedIn() {
    return !!state.cfg.sessionToken && (!state.cfg.expiresAt || state.cfg.expiresAt * 1000 > Date.now() - 60000);
  }

  function api(path, options) {
    options = options || {};
    var base = relayBase();
    if (!base) return Promise.reject(new Error('relay_not_configured'));
    var headers = { 'Accept': 'application/json' };
    var token = options.token !== undefined ? options.token : state.cfg.sessionToken;
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var init = { method: options.method || 'GET', headers: headers, mode: 'cors', cache: 'no-store' };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch(base + path, init).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (err) { data = null; }
        if (response.status === 401) {
          handleUnauthorized();
          throw new Error('unauthorized');
        }
        if (!response.ok) {
          var message = (data && data.message) || ('HTTP ' + response.status);
          var error = new Error(message);
          error.code = (data && data.error) || 'http_error';
          error.status = response.status;
          throw error;
        }
        return data;
      });
    });
  }

  function handleUnauthorized() {
    state.cfg.sessionToken = '';
    state.cfg.expiresAt = 0;
    saveConfig();
    setConn('로그인이 필요합니다', false);
    renderSessionInfo();
    showView('settings');
    toast('세션이 만료되었습니다. 설정에서 다시 로그인하세요.');
  }

  function setConn(text, ok) {
    var el = $('connState');
    el.textContent = text;
    el.style.color = ok ? 'var(--ok)' : 'var(--danger)';
  }

  /* ------------------------------------------------------------------ */
  /* 뷰 전환                                                             */
  /* ------------------------------------------------------------------ */
  function showView(name) {
    document.querySelectorAll('.view').forEach(function (view) {
      view.classList.toggle('is-active', view.id === 'view-' + name);
    });
    document.querySelectorAll('.tab, .bbtn').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.view === name);
    });
    if (name === 'dash') loadDashboards();
    if (name === 'feed') loadFeedList();
  }

  /* ------------------------------------------------------------------ */
  /* 지시 대상                                                           */
  /* ------------------------------------------------------------------ */
  function applyTarget() {
    document.querySelectorAll('#targetPicker .seg').forEach(function (btn) {
      var active = btn.dataset.target === state.cfg.target;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $('targetBadge').textContent = '→ ' + (TARGET_LABEL[state.cfg.target] || state.cfg.target);
    $('peerName').textContent = 'AI 비서실';
  }

  /* ------------------------------------------------------------------ */
  /* 보내기 방식                                                         */
  /* ------------------------------------------------------------------ */
  function applyCompose() {
    document.querySelectorAll('#modePicker .seg').forEach(function (btn) {
      var active = btn.dataset.mode === state.compose.mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    $('turnsPills').hidden = state.compose.mode !== 'meeting';
    document.querySelectorAll('#turnsPills .pill-btn').forEach(function (btn) {
      var active = Number(btn.dataset.turns) === state.compose.turns;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    var area = $('chatText');
    if (state.compose.mode === 'meeting') {
      area.placeholder = '회의 주제를 입력하세요 · ' + state.compose.turns + '턴 동안 메타 뮤즈 ↔ 피클';
      $('composerHint').textContent = '🤝 자동 회의 ' + state.compose.turns + '턴 · 메타 뮤즈가 먼저, 피클이 이어서 답합니다.';
    } else {
      area.placeholder = '메시지를 입력하세요 (최대 4,000자)';
      $('composerHint').textContent = '한 번 묻고 한 번 답합니다.';
    }
  }

  function meetingOf(item) {
    if (item.meeting) return item.meeting;
    if (!item.meeting_id) return null;
    return {
      meeting_id: item.meeting_id,
      topic: item.topic,
      turn_index: item.turn_index,
      max_turns: item.max_turns,
      turns_left: item.turns_left
    };
  }

  function replySpeaker(item) {
    if (item.source === 'pickle') return 'pickle';
    if (item.source === 'agent-room') return 'muse';
    return item.target === 'pickle-ai' ? 'pickle' : 'muse';
  }

  function topicOf(text) {
    var first = String(text || '').split('\n')[0].trim();
    return first.length > 120 ? first.slice(0, 119) + '…' : first;
  }

  /* ------------------------------------------------------------------ */
  /* 채팅                                                                */
  /* ------------------------------------------------------------------ */
  function renderChat() {
    var log = $('chatLog');
    var rows = state.feed.filter(function (item) { return !state.cleared.has(item.id); });

    if (!rows.length) {
      log.innerHTML = '';
      var empty = document.createElement('div');
      empty.className = 'chat-empty';
      empty.innerHTML = '<div class="empty-emoji">💬</div><p>아직 주고받은 메시지가 없습니다.</p>' +
        '<p class="muted small">아래 입력창에 지시할 내용을 적으면 <strong>지시 대상</strong>에게 전달됩니다.</p>';
      log.appendChild(empty);
      updatePeerSub();
      return;
    }

    var html = '';
    var lastDate = null;
    rows.forEach(function (item) {
      var createdIso = item.created_at_iso || (item.created_at ? new Date(item.created_at * 1000).toISOString() : '');
      var key = dateKey(createdIso);
      if (key && key !== lastDate) {
        html += '<div class="date-sep">' + esc(dateLabel(key)) + '</div>';
        lastDate = key;
      }

      var meeting = meetingOf(item);
      var turnIndex = meeting ? Number(meeting.turn_index) : 0;
      var maxTurns = meeting ? Number(meeting.max_turns) : 0;
      var pending = item.status === 'pending';

      if (meeting && turnIndex >= 2) {
        /* 2턴 이후 중계문은 접어서 배지로만 보여 준다. */
        var toLabel = item.source === 'pickle' ? '메타 뮤즈' : '피클';
        var stateText = pending ? '대기' : ((meeting.turns_left === 0) ? '종료' : '완료');
        var stateClass = pending ? '' : ((meeting.turns_left === 0) ? ' end' : ' done');
        html += '<div class="relay-row"><details class="relay-card">' +
          '<summary><span class="relay-badge">🤝 회의 ' + turnIndex + '/' + maxTurns + '</span>' +
          '<span>· ' + esc(toLabel) + (pending ? '에게 전달 중' : ' 답변 완료') + '</span>' +
          '<span class="relay-state' + stateClass + '">' + stateText + '</span></summary>' +
          '<div class="relay-body">' + esc(item.message) + '</div>' +
          '</details></div>';
      } else {
        var target = TARGET_LABEL[item.target] || item.target || '';
        var tag = meeting
          ? '<span class="meeting-tag">🤝 회의 1/' + maxTurns + '</span>'
          : (target ? '<span class="msg-tag">' + esc(target) + '</span><br>' : '');
        html += '<div class="msg-row mine">' +
          '<div class="msg-meta">' + (pending ? '<span class="unread">1</span>' : '') +
          '<span>' + esc(timeLabel(createdIso)) + '</span></div>' +
          '<div class="msg-col">' + tag +
          '<div class="bubble">' + esc(item.message) + '</div>' +
          '</div></div>';
      }

      if (item.reply) {
        var speaker = replySpeaker(item);
        var repliedIso = item.replied_at_iso || (item.replied_at ? new Date(item.replied_at * 1000).toISOString() : createdIso);
        html += '<div class="msg-row theirs ' + speaker + '">' +
          '<div class="avatar ' + speaker + '">' + SPEAKERS[speaker].emoji + '</div>' +
          '<div class="msg-col">' +
          '<div class="speaker-name ' + speaker + '">' + esc(SPEAKERS[speaker].name) + '</div>' +
          '<div class="bubble">' + esc(item.reply) + '</div>' +
          '<div class="msg-meta"><span>' + esc(timeLabel(repliedIso)) + '</span></div>' +
          '</div></div>';
      }
    });
    log.innerHTML = html;
    log.scrollTop = log.scrollHeight;
    updatePeerSub();
  }

  function runningMeeting() {
    var running = state.feed.filter(function (item) {
      return item.status === 'pending' && meetingOf(item) && !state.cleared.has(item.id);
    });
    if (!running.length) return null;
    return meetingOf(running[running.length - 1]);
  }

  function updatePeerSub() {
    var pending = state.feed.filter(function (item) { return item.status === 'pending' && !state.cleared.has(item.id); }).length;
    var answered = state.feed.filter(function (item) { return item.reply; }).length;
    var meeting = runningMeeting();
    if (meeting) {
      $('peerSub').textContent = '🤝 자동 회의 ' + meeting.turn_index + '/' + meeting.max_turns + ' 진행 중 · 대기 ' + pending + '건';
    } else {
      $('peerSub').textContent = pending
        ? '답변 대기 중인 메시지 ' + pending + '건'
        : (answered ? '주고받은 대화 ' + answered + '건 · 모두 답변됨' : '새 메시지를 보내보세요');
    }
    $('peerDot').className = 'peer-dot' + (pending ? '' : ' online');
  }

  function mergeFeed(items) {
    if (!Array.isArray(items)) return;
    var byId = {};
    state.feed.forEach(function (item) { byId[item.id] = item; });
    items.forEach(function (item) { byId[item.id] = item; });
    var merged = Object.keys(byId).map(function (id) { return byId[id]; });
    merged.sort(function (a, b) {
      return (a.created_at || 0) - (b.created_at || 0);
    });
    state.feed = merged;
    state.lastSync = new Date().toISOString();
    persistFeed();
  }

  function refreshFeed(silent) {
    if (!relayBase() || !state.cfg.sessionToken) return Promise.resolve();
    return api('/api/agent-chat/feed?limit=60').then(function (data) {
      mergeFeed((data && data.items) || []);
      renderChat();
      setConn('릴레이 연결됨', true);
    }).catch(function (err) {
      if (err.message !== 'unauthorized') {
        setConn('릴레이 연결 실패', false);
        if (!silent) toast('피드를 불러오지 못했습니다: ' + err.message);
      }
    });
  }

  function pollReplies() {
    if (!relayBase() || !state.cfg.sessionToken) return;
    api('/api/muse-chat/replies?limit=20').then(function (data) {
      var items = (data && data.items) || [];
      if (!items.length) return;
      var chain = Promise.resolve();
      items.forEach(function (item) {
        chain = chain.then(function () {
          return api('/api/muse-chat/ack', { method: 'POST', body: { id: item.id } }).catch(function () { /* ignore */ });
        });
      });
      return chain.then(function () {
        toast('새 답변 ' + items.length + '건을 받았습니다.');
        return refreshFeed(true);
      });
    }).catch(function () { /* 조용히 무시 */ });
  }

  function sendMessage(text) {
    var meetingMode = state.compose.mode === 'meeting';
    var body = {
      message: text,
      source: 'web',
      target: state.cfg.target
    };
    if (meetingMode) {
      body.meeting_turns = state.compose.turns;
      body.topic = topicOf(text);
    }
    setSending(true);
    api('/api/muse-chat/send', { method: 'POST', body: body }).then(function (res) {
      var local = {
        id: (res && res.id) || ('local-' + Date.now()),
        message: text,
        source: (res && res.source) || (meetingMode ? 'agent-room' : 'web'),
        target: (res && res.target) || (meetingMode ? 'meta-muse' : state.cfg.target),
        status: 'pending',
        created_at: Date.now() / 1000,
        created_at_iso: new Date().toISOString(),
        reply: null
      };
      if (res && res.meeting) {
        local.meeting = res.meeting;
        local.meeting_id = res.meeting.meeting_id;
        local.topic = res.meeting.topic;
        local.turn_index = res.meeting.turn_index;
        local.max_turns = res.meeting.max_turns;
        local.turns_left = res.meeting.turns_left;
      }
      mergeFeed([local]);
      renderChat();
      $('chatText').value = '';
      $('chatText').style.height = 'auto';
      updateCounter();
      if (meetingMode && local.meeting) {
        toast('🤝 자동 회의 ' + local.max_turns + '턴을 시작했습니다.', 3200);
      }
      return refreshFeed(true);
    }).catch(function (err) {
      if (err.message !== 'unauthorized') toast('전송 실패: ' + err.message, 4200);
    }).then(function () { setSending(false); });
  }

  function setSending(busy) {
    state.busy = busy;
    $('btnSend').disabled = busy;
  }

  function updateCounter() {
    var len = $('chatText').value.length;
    $('charCount').textContent = len + ' / 4000';
  }

  /* ------------------------------------------------------------------ */
  /* 현황판                                                              */
  /* ------------------------------------------------------------------ */
  function loadDashboards() {
    var locked = !isLoggedIn() || !relayBase();
    $('dashLock').hidden = !locked;
    $('dashBody').hidden = locked;
    if (locked) return;
    if (state.dashLoaded && state.dashboards.length) return renderDashCards();
    api('/api/dashboards').then(function (data) {
      state.dashboards = (data && data.items) || [];
      state.dashLoaded = true;
      renderDashCards();
    }).catch(function (err) {
      if (err.message !== 'unauthorized') toast('현황판 목록을 불러오지 못했습니다: ' + err.message);
    });
  }

  function statsChips(id, stats) {
    stats = stats || {};
    var chips = [];
    if (id === 'loan') {
      if (stats.loans) chips.push('대출 ' + stats.loans + '건');
      if (stats.balance_krw) chips.push('잔액 ' + won(stats.balance_krw) + '원');
      if (stats.net_krw !== undefined) chips.push('순자산 ' + won(stats.net_krw) + '원');
    } else if (id === 'insurance') {
      if (stats.policies) chips.push('계약 ' + stats.policies + '건');
      if (stats.monthly_premium_krw) chips.push('월 ' + won(stats.monthly_premium_krw) + '원');
    } else if (id === 'ssalmeok') {
      if (stats.targets) chips.push('응모 대상 ' + stats.targets);
      if (stats.entries) chips.push('응모 기록 ' + stats.entries);
      if (stats.panels) chips.push('패널 ' + stats.panels);
    } else if (id === 'contest') {
      if (stats.targets) chips.push('추천 ' + stats.targets);
      if (stats.entries) chips.push('기록 ' + stats.entries);
    } else if (id === 'contest-strategy') {
      if (stats.explored) chips.push('탐색 ' + stats.explored);
      if (stats.d7_due) chips.push('7일 내 ' + stats.d7_due);
      if (stats.final_wait) chips.push('결과 대기 ' + stats.final_wait);
    } else if (id === 'tsushima') {
      chips.push('실시간 조회');
    }
    return chips.map(function (text) { return '<span class="stat-chip">' + esc(text) + '</span>'; }).join('');
  }

  function renderDashCards() {
    var box = $('dashCards');
    box.innerHTML = state.dashboards.map(function (item) {
      var disabled = !item.available;
      return '<button type="button" class="dash-card" data-dash="' + esc(item.id) + '"' + (disabled ? ' disabled style="opacity:.55;cursor:not-allowed"' : '') + '>' +
        '<div class="dash-card-top"><span class="dash-card-emoji">' + esc(item.tab || '📊') + '</span>' +
        '<span class="dash-card-title">' + esc(item.title) + '</span></div>' +
        '<div class="dash-card-desc">' + esc(item.description) + '</div>' +
        '<div class="dash-stats">' + statsChips(item.id, item.stats) + '</div>' +
        '<div class="dash-card-foot"><span>' + (disabled ? '데이터 없음' : (item.live ? '실시간' : '갱신 ' + relTime(item.updated_at))) + '</span>' +
        '<span>' + (disabled ? '' : '열기 →') + '</span></div>' +
        '</button>';
    }).join('');
  }

  function openDashboard(id) {
    var meta = state.dashboards.filter(function (row) { return row.id === id; })[0];
    if (!meta || !meta.available) return;
    state.openDash = id;
    $('dashFrameWrap').hidden = false;
    $('dashFrameTitle').textContent = (meta.tab || '') + ' ' + meta.title;
    $('dashFrameMeta').textContent = meta.live ? '실시간' : '갱신 ' + relTime(meta.updated_at);
    $('dashFrame').src = 'apps/' + id + '.html?ts=' + Date.now();
    $('dashFrameWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ------------------------------------------------------------------ */
  /* 기록 피드                                                           */
  /* ------------------------------------------------------------------ */
  function loadFeedList() {
    if (!isLoggedIn() || !relayBase()) {
      $('feedList').innerHTML = '<div class="card muted">로그인하면 기록을 볼 수 있습니다.</div>';
      return;
    }
    api('/api/agent-chat/feed?limit=60').then(function (data) {
      var items = ((data && data.items) || []).slice().reverse();
      if (!items.length) {
        $('feedList').innerHTML = '<div class="card muted">기록이 없습니다.</div>';
        return;
      }
      $('feedList').innerHTML = items.map(function (item) {
        var iso = item.created_at_iso || '';
        var target = TARGET_LABEL[item.target] || item.target || '';
        var meeting = meetingOf(item);
        var label = meeting
          ? '🤝 회의 ' + meeting.turn_index + '/' + meeting.max_turns + (item.source === 'pickle' ? ' · 피클' : ' · 메타 뮤즈')
          : target;
        return '<div class="feed-item">' +
          '<div class="feed-item-head"><span>' + esc(label) + ' · ' + esc(dateLabel(dateKey(iso))) + ' ' + esc(timeLabel(iso)) + '</span>' +
          '<span class="status-pill ' + (item.status === 'pending' ? 'status-pending' : 'status-done') + '">' +
          (item.status === 'pending' ? '대기' : '완료') + '</span></div>' +
          '<div class="feed-item-msg">' + esc(item.message) + '</div>' +
          (item.reply ? '<div class="feed-item-reply">' + esc(item.reply) + '</div>' : '') +
          '</div>';
      }).join('');
    }).catch(function (err) {
      if (err.message !== 'unauthorized') $('feedList').innerHTML = '<div class="card muted">불러오지 못했습니다: ' + esc(err.message) + '</div>';
    });
  }

  /* ------------------------------------------------------------------ */
  /* 로그인 · 설정                                                       */
  /* ------------------------------------------------------------------ */
  function startPolling() {
    if (state.feedTimer) clearInterval(state.feedTimer);
    if (state.replyTimer) clearInterval(state.replyTimer);
    state.feedTimer = setInterval(function () {
      if (!document.hidden) refreshFeed(true);
    }, FEED_INTERVAL);
    state.replyTimer = setInterval(function () {
      if (!document.hidden) pollReplies();
    }, REPLY_INTERVAL);
    pollReplies();
  }

  function setStatus(el, message, kind) {
    el.textContent = message;
    el.className = 'status-line' + (kind ? ' ' + kind : '');
  }

  function doLogin() {
    var url = ($('inpRelay').value || '').trim().replace(/\/+$/, '');
    var key = ($('inpKey').value || '').trim();
    if (!url) { setStatus($('loginStatus'), '릴레이 URL을 입력하세요.', 'err'); return; }
    if (!key) { setStatus($('loginStatus'), '공용 키를 입력하세요.', 'err'); return; }
    state.cfg.relayUrl = url;
    saveConfig();
    setStatus($('loginStatus'), '로그인 중…');
    api('/api/session/login', { method: 'POST', body: { access_key: key }, token: '' }).then(function (data) {
      if (!data || !data.token) throw new Error('토큰을 받지 못했습니다.');
      state.cfg.sessionToken = data.token;
      state.cfg.expiresAt = Math.floor(Date.now() / 1000) + (data.expires_in || 0);
      state.cfg.via = data.via || 'key';
      state.cfg.subject = data.subject || '';
      saveConfig();
      $('inpKey').value = '';
      setStatus($('loginStatus'), '로그인되었습니다. 세션 토큰이 저장되었습니다.', 'ok');
      setConn('릴레이 연결됨', true);
      renderSessionInfo();
      state.dashLoaded = false;
      refreshFeed(true);
      startPolling();
    }).catch(function (err) {
      setStatus($('loginStatus'), '로그인 실패: ' + (err.message || '알 수 없는 오류'), 'err');
    });
  }

  function doHealth() {
    if (!relayBase()) { setStatus($('loginStatus'), '릴레이 URL을 먼저 입력하세요.', 'err'); return; }
    setStatus($('loginStatus'), '확인 중…');
    api('/health', { token: state.cfg.sessionToken }).then(function (data) {
      state.version = (data && data.version) || '';
      setStatus($('loginStatus'), '연결됨 · ' + (data.service || 'relay') + ' v' + state.version +
        ' · 대기 ' + ((data.counts && data.counts.pending) || 0) + '건', 'ok');
      setConn('릴레이 연결됨 (v' + state.version + ')', true);
      renderSessionInfo();
    }).catch(function (err) {
      setStatus($('loginStatus'), '연결 실패: ' + (err.message || '알 수 없는 오류'), 'err');
      setConn('릴레이 연결 실패', false);
    });
  }

  function doLogout() {
    state.cfg.sessionToken = '';
    state.cfg.expiresAt = 0;
    state.cfg.via = '';
    state.cfg.subject = '';
    saveConfig();
    state.dashLoaded = false;
    renderSessionInfo();
    setConn('로그인 안 됨', false);
    setStatus($('loginStatus'), '로그아웃했습니다.', '');
    showView('settings');
  }

  function renderSessionInfo() {
    var logged = isLoggedIn();
    $('kvState').textContent = logged ? '로그인됨' : '로그인 전';
    $('kvVia').textContent = state.cfg.via === 'google' ? 'Google' : (state.cfg.via === 'key' ? '공용 키 → 세션 토큰' : '—');
    $('kvSubject').textContent = state.cfg.subject || '—';
    $('kvExpiry').textContent = state.cfg.expiresAt ? new Date(state.cfg.expiresAt * 1000).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '—';
    $('kvVersion').textContent = state.version || '—';
    if (!logged) setConn('로그인 안 됨', false);
  }

  /* -------- Google 로그인 -------- */
  function initGoogle(clientId) {
    var pill = $('googlePill');
    if (!clientId) {
      pill.textContent = '준비됨 · Client ID 필요';
      $('googleButtonSlot').innerHTML = '<div class="muted small">config.js 의 <code>googleClientId</code> 에 값을 넣으면 Google 로그인 버튼이 나타납니다.</div>';
      return;
    }
    pill.textContent = '사용 가능';
    $('googleButtonSlot').innerHTML = '<div id="gsiButton"></div>';
    var script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = function () {
      if (!window.google || !window.google.accounts) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: function (response) {
          api('/api/session/login', { method: 'POST', body: { google_id_token: response.credential }, token: '' })
            .then(function (data) {
              state.cfg.sessionToken = data.token;
              state.cfg.expiresAt = Math.floor(Date.now() / 1000) + (data.expires_in || 0);
              state.cfg.via = 'google';
              state.cfg.subject = data.subject || '';
              saveConfig();
              setStatus($('googleStatus'), 'Google 계정으로 로그인했습니다: ' + (data.subject || ''), 'ok');
              renderSessionInfo();
              setConn('릴레이 연결됨', true);
              state.dashLoaded = false;
              refreshFeed(true);
              startPolling();
            })
            .catch(function (err) { setStatus($('googleStatus'), 'Google 로그인 실패: ' + err.message, 'err'); });
        }
      });
      window.google.accounts.id.renderButton($('gsiButton'), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'ko' });
    };
    document.head.appendChild(script);
  }

  /* ------------------------------------------------------------------ */
  /* 이벤트 연결                                                         */
  /* ------------------------------------------------------------------ */
  function bind() {
    document.querySelectorAll('.tab, .bbtn').forEach(function (btn) {
      btn.addEventListener('click', function () { showView(btn.dataset.view); });
    });
    document.querySelectorAll('[data-goto]').forEach(function (btn) {
      btn.addEventListener('click', function () { showView(btn.dataset.goto); });
    });
    document.querySelectorAll('#targetPicker .seg').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.cfg.target = btn.dataset.target;
        saveConfig();
        applyTarget();
      });
    });

    document.querySelectorAll('#modePicker .seg').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.compose.mode = btn.dataset.mode === 'meeting' ? 'meeting' : 'single';
        saveCompose();
        applyCompose();
        $('chatText').focus();
      });
    });

    document.querySelectorAll('#turnsPills .pill-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var turns = Number(btn.dataset.turns);
        if (MEETING_TURNS.indexOf(turns) < 0) return;
        state.compose.turns = turns;
        saveCompose();
        applyCompose();
      });
    });

    $('chatForm').addEventListener('submit', function (event) {
      event.preventDefault();
      var text = $('chatText').value.trim();
      if (!text || state.busy) return;
      if (!relayBase() || !state.cfg.sessionToken) {
        toast('먼저 설정에서 릴레이에 로그인하세요.');
        showView('settings');
        return;
      }
      sendMessage(text);
    });

    $('chatText').addEventListener('input', function () {
      updateCounter();
      var el = $('chatText');
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 132) + 'px';
    });
    $('chatText').addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        $('chatForm').requestSubmit();
      }
    });

    $('btnClear').addEventListener('click', function () {
      state.feed.forEach(function (item) { state.cleared.add(item.id); });
      saveCleared();
      renderChat();
      toast('화면에서만 정리했습니다. 서버 기록은 그대로 남아 있습니다.');
    });
    $('btnReload').addEventListener('click', function () {
      state.cleared = new Set();
      saveCleared();
      refreshFeed().then(function () { toast('서버 기록을 다시 불러왔습니다.'); });
    });

    $('btnLogin').addEventListener('click', doLogin);
    $('btnHealth').addEventListener('click', doHealth);
    $('btnLogout').addEventListener('click', doLogout);

    $('btnFeedReload').addEventListener('click', loadFeedList);
    $('dashCards').addEventListener('click', function (event) {
      var card = event.target.closest('[data-dash]');
      if (card) openDashboard(card.dataset.dash);
    });
    $('btnDashClose').addEventListener('click', function () {
      $('dashFrameWrap').hidden = true;
      $('dashFrame').src = 'about:blank';
      state.openDash = null;
    });
    $('btnDashReload').addEventListener('click', function () {
      if (state.openDash) openDashboard(state.openDash);
    });
  }

  /* ------------------------------------------------------------------ */
  /* 시작                                                                */
  /* ------------------------------------------------------------------ */
  function start() {
    bind();
    applyTarget();
    applyCompose();
    restoreFeed();
    renderChat();
    renderSessionInfo();
    $('inpRelay').value = state.cfg.relayUrl || (PUBLIC_CONFIG.relayUrl || '');
    initGoogle(PUBLIC_CONFIG.googleClientId || '');

    if (relayBase()) {
      api('/health', { token: state.cfg.sessionToken }).then(function (data) {
        state.version = (data && data.version) || '';
        setConn('릴레이 연결됨 (v' + state.version + ')', true);
        renderSessionInfo();
      }).catch(function () { setConn('릴레이 연결 실패', false); });
    } else {
      setConn('릴레이 URL을 설정하세요', false);
    }

    if (isLoggedIn()) {
      refreshFeed(true);
      startPolling();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
