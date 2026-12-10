#!/usr/bin/env python3
"""mini-apps 의 현황판 HTML 을 공개 대시보드용 페이지로 변환합니다.

- 데이터 상수/초기값을 '인증 API에서 받아오기'로 바꿉니다 (dash-boot.js).
- 화면에 하드코딩돼 있던 개인정보(이름·생년월일·계좌/보험 금액·주소 등)를
  잘라내 `tools/private_blocks.json` 으로 옮깁니다. 이 조각들은 비공개 저장소
  (pickle-relay)의 data/dashboards/*.json 안 `copy` 필드로 들어가고,
  공개 페이지에서는 빈 자리만 남겨 두었다가 인증 후 채웁니다.

입력:  <workspace>/mini-apps/<app>/index.html
출력:  <dashboard>/apps/<id>.html
      <dashboard>/tools/private_blocks.json
"""

import json
import re
import sys
from pathlib import Path

WORKSPACE = Path("/workspace")
APPS = WORKSPACE / "mini-apps"
OUT = Path("/workspace/work/pickle-dashboard/apps")
BLOCKS_PATH = Path("/workspace/work/pickle-dashboard/tools/private_blocks.json")

HEAD_SNIPPET = """<script>window.__DASH_ID__='{id}';</script>
<script src="dash-boot.js"></script>
"""

FRAGMENTS = {}


def read(app):
    return (APPS / app / "index.html").read_text(encoding="utf-8")


def replace_once(text, old, new, label):
    if old not in text:
        raise SystemExit(f"[{label}] 패턴을 찾지 못했습니다: {old[:70]}")
    if text.count(old) > 1:
        raise SystemExit(f"[{label}] 패턴이 여러 번 나옵니다: {old[:70]}")
    return text.replace(old, new, 1)


def replace_all(text, old, new, label, expected=None):
    if old not in text:
        raise SystemExit(f"[{label}] 패턴을 찾지 못했습니다: {old[:70]}")
    count = text.count(old)
    if expected is not None and count != expected:
        raise SystemExit(f"[{label}] 치환 횟수 {count} (기대 {expected})")
    return text.replace(old, new)


def drop_literal(text, start_marker, end_marker, replacement, label):
    start = text.find(start_marker)
    if start < 0:
        raise SystemExit(f"[{label}] 시작을 찾지 못했습니다: {start_marker[:50]}")
    end = text.find(end_marker, start)
    if end < 0:
        raise SystemExit(f"[{label}] 끝을 찾지 못했습니다: {end_marker[:50]}")
    return text[:start] + replacement + text[end:]


def add_head(text, dash_id):
    return replace_once(text, "<head>", "<head>\n" + HEAD_SNIPPET.format(id=dash_id), dash_id)


def add_hook(text, hook_js, label):
    matches = list(re.finditer(r"\n([ \t]*)render\(\);\n([ \t]*)</script>", text))
    if not matches:
        raise SystemExit(f"[{label}] 마지막 render(); 를 찾지 못했습니다")
    match = matches[-1]
    indent = match.group(1)
    hook = "\n".join(
        (indent + line) if line.strip() else line for line in hook_js.strip("\n").split("\n")
    )
    replacement = f"\n{indent}render();\n{hook}\n{match.group(2)}</script>"
    return text[: match.start()] + replacement + text[match.end():]


def capture(text, app, key, start_marker, end_marker, placeholder, label):
    """조각을 잘라 비공개 블록으로 보관하고, 공개 페이지에는 빈 자리만 남깁니다."""
    start = text.find(start_marker)
    if start < 0:
        raise SystemExit(f"[{label}] 시작을 찾지 못했습니다: {start_marker[:70]}")
    end = text.find(end_marker, start)
    if end < 0:
        raise SystemExit(f"[{label}] 끝을 찾지 못했습니다: {end_marker[:70]}")
    fragment = text[start : end + len(end_marker)]
    FRAGMENTS.setdefault(app, {})[key] = fragment
    return text[:start] + placeholder + text[end + len(end_marker) :]


# --------------------------------------------------------------------------
# loan
# --------------------------------------------------------------------------

def build_loan():
    text = read("loan-dashboard")
    text = add_head(text, "loan")
    text = drop_literal(
        text,
        "const DEFAULT_LOANS = [",
        "const DEFAULT_ASSETS = [",
        "let DEFAULT_LOANS = [];\n\n    ",
        "loan/defaults",
    )
    text = drop_literal(
        text,
        "const DEFAULT_ASSETS = [",
        "let currentSort = \"maturity\";",
        "let DEFAULT_ASSETS = [];\n\n    ",
        "loan/assets",
    )
    text = replace_once(
        text,
        '<div class="header-sub">김성우 님 자산·부채·순자산 통합 원장 (2026-12-09 기준)</div>',
        '<div class="header-sub">자산·부채·순자산 통합 원장 · <span id="asOf">불러오는 중…</span></div>',
        "loan/header",
    )
    text = replace_once(
        text,
        'placeholder="예: 숭오화성파크, 금 목걸이"',
        'placeholder="예: 부동산, 예적금"',
        "loan/placeholder",
    )
    text = capture(
        text,
        "loan",
        "notice",
        '<div class="notice-bar">',
        "</div>",
        '<div class="notice-bar" id="noticeBar">불러오는 중…</div>',
        "loan/notice",
    )
    text = replace_once(
        text,
        "const maturitySavTotal = 18000000 + 4030000;",
        "const maturitySavTotal = Number((window.__DASH__ && window.__DASH__.savings_maturity_total) || 0);",
        "loan/maturity-total",
    )
    text = replace_all(
        text,
        'Number(localStorage.getItem("pension_monthly") || 1041050)',
        'Number(localStorage.getItem("pension_monthly") || ((window.__DASH__ && window.__DASH__.pension_monthly) || 0))',
        "loan/pension",
        expected=1,
    )
    text = replace_all(
        text,
        'Number(document.getElementById("pensionInput").value) || 1041050',
        'Number(document.getElementById("pensionInput").value) || ((window.__DASH__ && window.__DASH__.pension_monthly) || 0)',
        "loan/pension-input",
        expected=1,
    )
    text = replace_once(
        text,
        '<div class="loan-name">국민연금 노령연금 (1992.12.31생)</div>',
        '<div class="loan-name">국민연금 노령연금</div>',
        "loan/pension-name",
    )
    text = replace_once(
        text,
        'id="pensionMonthlyView">월 1,041,050원<',
        'id="pensionMonthlyView">—<',
        "loan/pension-monthly",
    )
    text = replace_once(
        text,
        'id="pensionTotalView">20년 수급 시 249,852,000원<',
        'id="pensionTotalView">—<',
        "loan/pension-total",
    )
    text = capture(
        text,
        "loan",
        "pension",
        '<div class="info-grid" style="margin-bottom:8px;">',
        '<div style="display:flex;gap:8px;align-items:center;">',
        '<div id="pensionInfo"></div>\n        ',
        "loan/pension-info",
    )
    text = capture(
        text,
        "loan",
        "extra_ins",
        '<div class="info-grid" style="margin-bottom:8px;">',
        "<!-- Tab 3: Simulator -->",
        '<div id="extraIns"></div>\n    </div>\n\n    ',
        "loan/extra-ins",
    )
    text = replace_once(
        text,
        'id="sumMaturitySav">22,030,000원<',
        'id="sumMaturitySav">—<',
        "loan/maturity-view",
    )
    text = replace_once(
        text,
        "② 적금 만기 시 예상 총자산 (2029.07~08 기준)",
        "② 적금 만기 시 예상 총자산",
        "loan/maturity-label",
    )
    text = replace_once(
        text,
        'id="simBalance" value="18921491"',
        'id="simBalance" value=""',
        "loan/sim-balance",
    )
    text = replace_once(
        text,
        'id="simPrepay" value="5000000"',
        'id="simPrepay" value=""',
        "loan/sim-prepay",
    )
    hook = """
    window.__dashReady.then(function (payload) {
      window.__DASH__ = payload || {};
      DEFAULT_LOANS = (payload && payload.loans) || [];
      DEFAULT_ASSETS = (payload && payload.assets) || [];
      const copy = (payload && payload.copy) || {};
      if (copy.notice) document.getElementById("noticeBar").innerHTML = copy.notice;
      if (copy.pension) document.getElementById("pensionInfo").innerHTML = copy.pension;
      if (copy.extra_ins) document.getElementById("extraIns").innerHTML = copy.extra_ins;
      const ids = getIds("loan_ids");
      if (!ids || !ids.length) {
        try { localStorage.removeItem("loan_ids"); localStorage.removeItem("asset_ids"); } catch (e) {}
        ensureSeeded("loan");
        ensureSeeded("asset");
      }
      const simBalance = document.getElementById("simBalance");
      const simPrepay = document.getElementById("simPrepay");
      if (simBalance && !simBalance.value) simBalance.value = (payload && payload.sim_defaults && payload.sim_defaults.balance) || 0;
      if (simPrepay && !simPrepay.value) simPrepay.value = (payload && payload.sim_defaults && payload.sim_defaults.prepay) || 0;
      if (window.__dashMeta && window.__dashMeta.updated_at) {
        const asOf = document.getElementById("asOf");
        if (asOf) asOf.textContent = new Date(window.__dashMeta.updated_at).toLocaleDateString("ko-KR") + " 기준";
      }
      render();
    }).catch(function () {});
"""
    text = add_hook(text, hook, "loan/hook")
    (OUT / "loan.html").write_text(text, encoding="utf-8")


# --------------------------------------------------------------------------
# insurance
# --------------------------------------------------------------------------

def build_insurance():
    text = read("insurance-dashboard")
    text = add_head(text, "insurance")
    text = drop_literal(
        text,
        "const DEFAULT_ITEMS = [",
        "function loadItems()",
        """let DEFAULT_ITEMS = [];

    // 데이터는 인증 API에서 받아옵니다 (dash-boot.js)
    function fmtWon(n) { return Math.round(Number(n) || 0).toLocaleString("ko-KR") + "원"; }
    function esc(s) {
      return String(s || "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    }

    """,
        "insurance/defaults",
    )
    text = replace_once(
        text,
        '<div class="sub">김성우(92.12.31) 피보험 기준 · 수정/추가는 자동 저장</div>',
        '<div class="sub">피보험자 기준 · 수정/추가는 자동 저장</div>',
        "insurance/header",
    )
    text = replace_once(
        text,
        '<div class="summary-label">김성우 계약자 (본인 납부)</div>',
        '<div class="summary-label">본인 계약자 (본인 납부)</div>',
        "insurance/summary-label",
    )
    text = replace_once(
        text,
        '<div class="summary-label">부모님 계약자 (박*숙 · 김*식)</div>',
        '<div class="summary-label" id="parentLabel">부모님 계약자</div>',
        "insurance/parent-label",
    )
    FRAGMENTS.setdefault("insurance", {})["parent_label"] = "부모님 계약자 (박*숙 · 김*식)"
    text = replace_once(
        text,
        'placeholder="김성우 / 박*숙 / 김*식"',
        'placeholder="예: 본인 / 가족"',
        "insurance/placeholder",
    )
    text = replace_once(
        text,
        'placeholder="예: 2009.06 가입 · 2048년 납입끝"',
        'placeholder="예: YYYY.MM 가입 · YYYY년 납입끝"',
        "insurance/payend-placeholder",
    )
    text = capture(
        text,
        "insurance",
        "coverage",
        '<div id="tab-coverage" class="panel">',
        '<div id="tab-check" class="panel">',
        '<div id="tab-coverage" class="panel"><div id="coverageSlot"></div></div>\n\n    ',
        "insurance/coverage",
    )
    text = capture(
        text,
        "insurance",
        "notes",
        '<div class="ins-memo" style="margin-top:0;">',
        "</div>",
        '<div class="ins-memo" style="margin-top:0;" id="insNotes">불러오는 중…</div>',
        "insurance/notes",
    )
    text = replace_all(
        text,
        'it.contractor : "김성우"',
        'it.contractor : ""',
        "insurance/modal-contractor",
        expected=1,
    )
    text = replace_all(
        text,
        'document.getElementById("fContractor").value.trim() || "김성우"',
        'document.getElementById("fContractor").value.trim()',
        "insurance/save-contractor",
        expected=1,
    )
    text = replace_all(
        text,
        'items.filter(x => x.selfPay || x.contractor === "김성우")',
        "items.filter(x => x.selfPay)",
        "insurance/self-pay",
        expected=1,
    )
    text = replace_all(
        text,
        'selfPay: contractor === "김성우",',
        "selfPay: prev ? !!prev.selfPay : false,",
        "insurance/self-pay-flag",
        expected=1,
    )
    hook = """
    window.__dashReady.then(function (payload) {
      window.__DASH__ = payload || {};
      DEFAULT_ITEMS = (payload && payload.items) || [];
      const copy = (payload && payload.copy) || {};
      const notes = document.getElementById("insNotes");
      if (notes && copy.notes) notes.innerHTML = copy.notes;
      const coverage = document.getElementById("coverageSlot");
      if (coverage && copy.coverage) coverage.innerHTML = copy.coverage;
      const parentLabel = document.getElementById("parentLabel");
      if (parentLabel && copy.parent_label) parentLabel.textContent = copy.parent_label;
      render();
    }).catch(function () {});
"""
    text = add_hook(text, hook, "insurance/hook")
    (OUT / "insurance.html").write_text(text, encoding="utf-8")


# --------------------------------------------------------------------------
# ssalmeok / contest / contest-strategy
# --------------------------------------------------------------------------

def build_ssalmeok():
    text = read("ssalmeok-dashboard")
    text = add_head(text, "ssalmeok")
    text = replace_once(
        text,
        "let serverData = window.initialData || { today: '', summary: {}, entries: [], targets: [] };",
        "let serverData = { today: '', summary: {}, entries: [], targets: [] };",
        "ssalmeok/init",
    )
    text = replace_once(
        text,
        """async function refreshFromApi() {
  try {
    const res = await fetch('api/load');
    if (res.ok) { serverData = await res.json(); render(); }
  } catch { location.reload(); }
}""",
        """async function refreshFromApi() {
  try {
    serverData = await window.__dashFetch();
    render();
  } catch (err) { /* 잠금 안내는 dash-boot.js 가 표시합니다 */ }
}""",
        "ssalmeok/refresh",
    )
    hook = """
    window.__dashReady.then(function (payload) {
      window.__DASH__ = payload || {};
      serverData = payload || serverData;
      render();
    }).catch(function () {});
"""
    text = add_hook(text, hook, "ssalmeok/hook")
    (OUT / "ssalmeok.html").write_text(text, encoding="utf-8")


def build_contest():
    text = read("contest-dashboard")
    text = add_head(text, "contest")
    text = replace_once(
        text,
        "let data = window.initialData || { today: '', entries: [], targets: [] };",
        "let data = { today: '', entries: [], targets: [] };",
        "contest/init",
    )
    text = replace_once(
        text,
        """async function refreshData() {
  try {
    const res = await fetch('api/load');
    if (res.ok) { data = await res.json(); render(); }
  } catch { location.reload(); }
}""",
        """async function refreshData() {
  try {
    data = await window.__dashFetch();
    render();
  } catch (err) { /* 잠금 안내는 dash-boot.js 가 표시합니다 */ }
}""",
        "contest/refresh",
    )
    hook = """
    window.__dashReady.then(function (payload) {
      window.__DASH__ = payload || {};
      data = payload || data;
      render();
    }).catch(function () {});
"""
    text = add_hook(text, hook, "contest/hook")
    (OUT / "contest.html").write_text(text, encoding="utf-8")


def build_contest_strategy():
    text = read("contest-strategy")
    text = add_head(text, "contest-strategy")
    text = replace_once(
        text,
        "let data = window.initialData || { summary: {}, items: [], profile: {} };",
        "let data = { summary: {}, items: [], profile: {} };",
        "cs/init",
    )
    text = replace_once(
        text,
        """document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    try {
      const res = await fetch("api/load");
      if (res.ok) {
        data = await res.json();
        render();
      }
    } catch (_) {}
  }
});""",
        """document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible") {
    try {
      data = await window.__dashFetch();
      render();
    } catch (_) {}
  }
});""",
        "cs/refresh",
    )
    hook = """
    window.__dashReady.then(function (payload) {
      window.__DASH__ = payload || {};
      data = payload || data;
      render();
    }).catch(function () {});
"""
    text = add_hook(text, hook, "cs/hook")
    (OUT / "contest-strategy.html").write_text(text, encoding="utf-8")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    build_loan()
    build_insurance()
    build_ssalmeok()
    build_contest()
    build_contest_strategy()
    BLOCKS_PATH.write_text(json.dumps(FRAGMENTS, ensure_ascii=False, indent=1), encoding="utf-8")
    for path in sorted(OUT.glob("*.html")):
        print(f"wrote {path} ({len(path.read_bytes()):,} bytes)")
    print(f"wrote {BLOCKS_PATH}")


if __name__ == "__main__":
    sys.exit(main())
