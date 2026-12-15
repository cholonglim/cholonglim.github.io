/* 임초롱Tr. 물리 · 학부모·학생 전용 경량 엣지 심 (교사 영역 100% 물리 분리) */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var BUILD_TAG = "20261215050701";
  var THEME_LS_KEY = "sci_ui_theme_v1";
  var CONTRAST_LS_KEY = "sci_ui_contrast_v1";
  var FS_LS_KEY = "sci_parent_fs_v1";
  var DEFAULT_VIEW_LS_KEY = "sci_parent_default_view_v1";
  var ALLOWED_PARENT_METHODS = {
    loginAndGetScienceReport: 1,
    changeScienceStudentKey: 1,
    saveScienceParentPreAbsence: 1,
    getScienceHandoutFile: 1,
    getScienceParentPushStatus: 1,
    registerScienceParentPushSub: 1,
    saveScienceParentPushPrefs: 1,
    unregisterScienceParentPushSub: 1
  };
  window.__CMS_SCI_PARENT_EDGE__ = true;
  var deferredInstallPrompt_ = null;
  var darkMq_ = null;

  function getSavedThemePref_() {
    try {
      var t = localStorage.getItem(THEME_LS_KEY);
      if (t === "light" || t === "dark" || t === "auto") return t;
    } catch (_) {}
    return "light";
  }

  function resolveThemeMode_(pref) {
    if (pref === "dark" || pref === "light") return pref;
    try {
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    } catch (_) {}
    return "light";
  }

  function applyThemeNow_(pref) {
    var p = (pref === "dark" || pref === "light" || pref === "auto") ? pref : getSavedThemePref_();
    try {
      document.documentElement.dataset.sciTheme = resolveThemeMode_(p);
      document.documentElement.dataset.sciThemePref = p;
    } catch (_) {}
  }

  function applyContrastNow_(on) {
    try {
      var val = (typeof on === "boolean") ? (on ? "1" : "0") : (localStorage.getItem(CONTRAST_LS_KEY) === "1" ? "1" : "0");
      document.documentElement.dataset.sciContrast = val === "1" ? "high" : "normal";
    } catch (_) {}
  }

  applyThemeNow_();
  applyContrastNow_();
  try { document.documentElement.dataset.sciDs = "v3"; } catch (_) {}
  try {
    if (window.matchMedia) {
      darkMq_ = window.matchMedia("(prefers-color-scheme: dark)");
      var onMqChange = function () { if (getSavedThemePref_() === "auto") applyThemeNow_("auto"); };
      if (darkMq_.addEventListener) darkMq_.addEventListener("change", onMqChange);
      else if (darkMq_.addListener) darkMq_.addListener(onMqChange);
    }
  } catch (_) {}

  window.addEventListener("beforeinstallprompt", function (ev) {
    try { ev.preventDefault(); deferredInstallPrompt_ = ev; } catch (_) {}
  });

  function showToast_(msg) {
    try {
      var el = document.getElementById("sciToast");
      if (!el) {
        el = document.createElement("div");
        el.id = "sciToast";
        el.className = "sci-toast no-print";
        document.body.appendChild(el);
      }
      el.textContent = String(msg || "");
      el.classList.add("is-show");
      clearTimeout(el._tid);
      el._tid = setTimeout(function () { el.classList.remove("is-show"); }, 3400);
    } catch (_) {}
  }

  function syncSettingsUi_() {
    var sheet = document.getElementById("sciSettingsSheet");
    if (!sheet) return;
    var themePref = getSavedThemePref_();
    sheet.querySelectorAll("[data-set-theme]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-set-theme") === themePref);
    });
    var fsVal = "md";
    try { fsVal = localStorage.getItem(FS_LS_KEY) || "md"; } catch (_) {}
    sheet.querySelectorAll("[data-set-fs]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-set-fs") === fsVal);
    });
    var dvVal = "home";
    try { dvVal = localStorage.getItem(DEFAULT_VIEW_LS_KEY) || "home"; } catch (_) {}
    sheet.querySelectorAll("[data-set-dv]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-set-dv") === dvVal);
    });
    var contrastEl = document.getElementById("sciSwitchContrast");
    if (contrastEl) {
      var isHigh = document.documentElement.dataset.sciContrast === "high";
      contrastEl.checked = isHigh;
      contrastEl.setAttribute("aria-checked", isHigh ? "true" : "false");
    }
    var isGuidePage = (window.location.pathname || "").toLowerCase().indexOf("/guide") === 0;
    var isLoggedParent = !isGuidePage && document.body && document.body.classList.contains("is-logged-in");
    var rowLogout = document.getElementById("sciSetRowLogout");
    if (rowLogout) rowLogout.style.display = isLoggedParent ? "flex" : "none";
    var rowPw = document.getElementById("sciSetRowPw");
    if (rowPw) rowPw.style.display = isGuidePage ? "none" : "flex";
    var rowGuide = document.getElementById("sciSetRowGuide");
    if (rowGuide) rowGuide.style.display = isGuidePage ? "none" : "flex";
  }

  function ensureSettingsSheet_() {
    if (document.getElementById("sciSettingsSheet") || !document.body) return;
    var backdrop = document.createElement("div");
    backdrop.id = "sciSettingsBackdrop";
    backdrop.className = "sci-settings-backdrop no-print";
    backdrop.addEventListener("click", function () { SCI_UI.closeSettings(); });

    var sheet = document.createElement("aside");
    sheet.id = "sciSettingsSheet";
    sheet.className = "sci-settings-sheet no-print";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "화면 및 계정 설정");

    var svgClose = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    var svgChev = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

    sheet.innerHTML = '' +
      '<div class="sci-set-head">' +
        '<div class="sci-set-handle" aria-hidden="true"></div>' +
        '<div class="sci-set-title-row">' +
          '<div><div class="sci-set-eyebrow">Preferences</div><h2 class="sci-set-title">화면 · 계정 설정</h2></div>' +
          '<button type="button" class="sci-set-close" aria-label="설정 닫기" data-sci-act="close">' + svgClose + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="sci-set-body">' +
        '<div class="sci-set-sec-label">화면 · 가독성</div>' +
        '<div class="sci-set-group">' +
          '<div class="sci-set-row is-col">' +
            '<div class="sci-set-row-top"><div><div class="sci-set-lbl">화면 테마</div><div class="sci-set-desc">주간·야간 환경에 맞춰 밝기를 전환합니다</div></div></div>' +
            '<div class="sci-set-seg" role="group" aria-label="화면 테마">' +
              '<button type="button" data-set-theme="light">라이트</button>' +
              '<button type="button" data-set-theme="auto">시스템 자동</button>' +
              '<button type="button" data-set-theme="dark">다크</button>' +
            '</div>' +
          '</div>' +
          '<div class="sci-set-row is-col">' +
            '<div class="sci-set-row-top"><div><div class="sci-set-lbl">글자 크기</div><div class="sci-set-desc">성적표와 출결 기록의 글씨 배율을 조절합니다</div></div></div>' +
            '<div class="sci-set-seg" role="group" aria-label="글자 크기">' +
              '<button type="button" data-set-fs="sm">작게</button>' +
              '<button type="button" data-set-fs="md">기본</button>' +
              '<button type="button" data-set-fs="lg">크게</button>' +
              '<button type="button" data-set-fs="xl">아주 크게</button>' +
            '</div>' +
          '</div>' +
          '<label class="sci-set-row" for="sciSwitchContrast">' +
            '<div><div class="sci-set-lbl">고대비 · 시인성 강화</div><div class="sci-set-desc">경계선과 텍스트 대비를 또렷하게 높입니다</div></div>' +
            '<span class="sci-switch-wrap"><input id="sciSwitchContrast" type="checkbox"><span class="sci-switch-ui"></span></span>' +
          '</label>' +
        '</div>' +
        '<div class="sci-set-sec-label">학습 · 편의</div>' +
        '<div class="sci-set-group">' +
          '<div class="sci-set-row is-col">' +
            '<div class="sci-set-row-top"><div><div class="sci-set-lbl">로그인 후 첫 화면</div><div class="sci-set-desc">로그인 직후 바로 열릴 메뉴를 지정합니다</div></div></div>' +
            '<div class="sci-set-seg" role="group" aria-label="로그인 후 첫 화면">' +
              '<button type="button" data-set-dv="home">홈 런처</button>' +
              '<button type="button" data-set-dv="report">과학 성적표</button>' +
              '<button type="button" data-set-dv="attendance">출석·보강</button>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="sci-set-row is-btn" data-sci-act="pwa">' +
            '<div><div class="sci-set-lbl">홈 화면에 앱 추가 (PWA)</div><div class="sci-set-desc">아이콘을 추가해 앱처럼 빠르게 실행합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
          '<a id="sciSetRowGuide" class="sci-set-row is-btn" href="/guide/" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:inherit;">' +
            '<div><div class="sci-set-lbl">학부모 포털 이용 설명서</div><div class="sci-set-desc">로그인 · 사전 결석 신청 · 보강 영상 · 성적표 안내</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</a>' +
        '</div>' +
        '<div class="sci-set-sec-label">문서 · 계정</div>' +
        '<div class="sci-set-group">' +
          '<button type="button" class="sci-set-row is-btn" data-sci-act="print">' +
            '<div><div class="sci-set-lbl">현재 화면 인쇄 / PDF 저장</div><div class="sci-set-desc">A4 용지 비율에 맞춰 깔끔하게 출력합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
          '<button type="button" id="sciSetRowPw" class="sci-set-row is-btn" data-sci-act="pw">' +
            '<div><div class="sci-set-lbl">비밀번호 변경</div><div class="sci-set-desc">로그인 화면에서 새 비밀번호로 변경합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
          '<button type="button" id="sciSetRowLogout" class="sci-set-row is-btn is-danger" style="display:none;" data-sci-act="logout">' +
            '<div><div class="sci-set-lbl">로그아웃</div><div class="sci-set-desc">현재 학생 세션을 안전하게 종료합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    sheet.addEventListener("click", function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest("button") : null;
      if (!btn) return;
      var t = btn.getAttribute("data-set-theme");
      if (t) { SCI_UI.setTheme(t); return; }
      var fs = btn.getAttribute("data-set-fs");
      if (fs) { SCI_UI.setFontSize(fs); return; }
      var dv = btn.getAttribute("data-set-dv");
      if (dv) { SCI_UI.setDefaultView(dv); return; }
      var act = btn.getAttribute("data-sci-act");
      if (act === "close") SCI_UI.closeSettings();
      else if (act === "pwa") SCI_UI.triggerPwaInstall();
      else if (act === "print") { SCI_UI.closeSettings(); setTimeout(function () { window.print(); }, 160); }
      else if (act === "pw") SCI_UI.openPwHelper();
      else if (act === "logout") { SCI_UI.closeSettings(); if (typeof doStudentLogout === "function") doStudentLogout(); }
    });
    sheet.addEventListener("change", function (ev) {
      if (ev.target && ev.target.id === "sciSwitchContrast") {
        SCI_UI.setContrast(ev.target.checked);
      }
    });

    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);
    syncSettingsUi_();
  }

  var SCI_UI = {
    openSettings: function () {
      ensureSettingsSheet_();
      syncSettingsUi_();
      var bd = document.getElementById("sciSettingsBackdrop");
      var sh = document.getElementById("sciSettingsSheet");
      if (bd) bd.classList.add("is-open");
      if (sh) sh.classList.add("is-open");
    },
    closeSettings: function () {
      var bd = document.getElementById("sciSettingsBackdrop");
      var sh = document.getElementById("sciSettingsSheet");
      if (bd) bd.classList.remove("is-open");
      if (sh) sh.classList.remove("is-open");
    },
    setTheme: function (pref) {
      var v = (pref === "dark" || pref === "auto") ? pref : "light";
      try { localStorage.setItem(THEME_LS_KEY, v); } catch (_) {}
      applyThemeNow_(v);
      syncSettingsUi_();
    },
    setContrast: function (on) {
      try { localStorage.setItem(CONTRAST_LS_KEY, on ? "1" : "0"); } catch (_) {}
      applyContrastNow_(!!on);
      syncSettingsUi_();
    },
    setFontSize: function (sz) {
      var v = (sz === "sm" || sz === "lg" || sz === "xl") ? sz : "md";
      try { localStorage.setItem(FS_LS_KEY, v); } catch (_) {}
      if (typeof window.setFontScale === "function") {
        try { window.setFontScale(v); } catch (_) {}
      } else if (document.body) {
        document.body.classList.remove("fs-sm", "fs-md", "fs-lg", "fs-xl");
        document.body.classList.add("fs-" + v);
      }
      syncSettingsUi_();
    },
    setDefaultView: function (dv) {
      var v = (dv === "report" || dv === "attendance") ? dv : "home";
      try { localStorage.setItem(DEFAULT_VIEW_LS_KEY, v); } catch (_) {}
      syncSettingsUi_();
      showToast_("로그인 후 기본 화면이 저장되었습니다");
    },
    triggerPwaInstall: function () {
      SCI_UI.closeSettings();
      if (deferredInstallPrompt_) {
        try {
          deferredInstallPrompt_.prompt();
          deferredInstallPrompt_.userChoice.then(function () { deferredInstallPrompt_ = null; }).catch(function () {});
        } catch (_) {}
      } else {
        showToast_("브라우저 공유·메뉴에서 '홈 화면에 추가'를 눌러 앱으로 설치할 수 있습니다");
      }
    },
    openPwHelper: function () {
      SCI_UI.closeSettings();
      var box = document.getElementById("pwChangeBox");
      if (box) {
        if (box.style.display !== "block" && typeof window.togglePwBox === "function") window.togglePwBox();
        try { box.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
      } else {
        showToast_("비밀번호 변경은 로그인 화면에서 이용할 수 있습니다");
      }
    },
    wipeSessionCaches: function () {},
    showToast: showToast_,
    syncSettingsUi: syncSettingsUi_
  };
  window.__SCI_UI__ = SCI_UI;

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") SCI_UI.closeSettings();
  });

  function enhanceParentChrome_() {
    try {
      var loginBox = document.getElementById("loginBox");
      if (loginBox && !loginBox.querySelector(".sci-login-split-grid")) {
        loginBox.classList.add("has-sci-art", "has-sci-split", "is-parent-split");
        var splitGrid = document.createElement("div");
        splitGrid.className = "sci-login-split-grid";
        var artCol = document.createElement("div");
        artCol.className = "sci-login-art is-parent-art no-print";
        artCol.setAttribute("aria-hidden", "true");
        var bodyCol = document.createElement("div");
        bodyCol.className = "sci-login-body";

        var brandRow = document.createElement("div");
        brandRow.className = "sci-login-brand-row no-print";
        brandRow.innerHTML =
          '<div class="sci-login-brand-left">' +
            '<span class="sci-cms-logo-box is-md" role="img" aria-label="CMS"></span>' +
            '<span class="sci-login-campus-pill">주말과학 · 물리학</span>' +
          '</div>' +
          '<img class="sci-login-brand-3d" src="/assets/art/sci-ic-orbit.webp" alt="" width="26" height="26" decoding="async" />';
        bodyCol.appendChild(brandRow);

        while (loginBox.firstChild) {
          bodyCol.appendChild(loginBox.firstChild);
        }

        var physStrip = document.createElement("div");
        physStrip.className = "sci-login-phys-strip no-print";
        physStrip.innerHTML =
          '<span class="sci-login-phys-chip"><img src="/assets/art/sci-ic-report.webp" alt="" width="18" height="18" decoding="async" /><span>성적표</span></span>' +
          '<span class="sci-login-phys-chip"><img src="/assets/art/sci-ic-attendance.webp" alt="" width="18" height="18" decoding="async" /><span>출석·영상</span></span>' +
          '<span class="sci-login-phys-chip"><img src="/assets/art/sci-ic-notes.webp" alt="" width="18" height="18" decoding="async" /><span>강의노트</span></span>';
        bodyCol.appendChild(physStrip);

        var foot = document.createElement("div");
        foot.className = "sci-login-foot no-print";
        foot.innerHTML = '<span class="sci-edge-dot"></span><span>CMS 주말과학 · 학부모 · 학생 전용 포털</span>';
        bodyCol.appendChild(foot);

        splitGrid.appendChild(artCol);
        splitGrid.appendChild(bodyCol);
        loginBox.appendChild(splitGrid);
      }

      var hubBox = document.getElementById("hubHomeBox");
      if (hubBox && !hubBox.querySelector(".sci-hub-art-hd")) {
        hubBox.classList.add("has-sci-hub-art");
        var hubHd = document.createElement("div");
        hubHd.className = "sci-hub-art-hd no-print";
        hubHd.setAttribute("aria-hidden", "true");
        hubHd.innerHTML =
          '<div class="sci-cms-lockup-inline">' +
            '<span class="sci-cms-logo-box is-sm"></span>' +
            '<span class="sci-cms-sep"></span>' +
            '<span class="sci-cms-lockup-txt">주말과학</span>' +
          '</div>';
        hubBox.insertBefore(hubHd, hubBox.firstChild);
      }

      var syncLoginStage = function () {
        if (!document.body) return;
        var lb = document.getElementById("loginBox");
        var isVis = false;
        try {
          if (lb) {
            var cs = window.getComputedStyle(lb);
            var wrap = lb.closest ? lb.closest(".public-login-shell") : null;
            var wrapVis = !wrap || window.getComputedStyle(wrap).display !== "none";
            isVis = cs.display !== "none" && wrapVis && !document.body.classList.contains("is-logged-in");
          }
        } catch (_) {}
        document.body.classList.toggle("sci-is-login-stage", isVis);
      };
      syncLoginStage();
      try {
        var mo = new MutationObserver(syncLoginStage);
        if (loginBox) mo.observe(loginBox, { attributes: true, attributeFilter: ["style", "class"] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      } catch (_) {}
    } catch (_) {}
  }

  document.addEventListener("DOMContentLoaded", function () {
    ensureSettingsSheet_();
    enhanceParentChrome_();
  }, { once: true });

  // 학부모 전용 경량 Service Worker 등록 (HTML Network-First + CDN 폰트/차트 캐시만 담당)
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw-parent.js", { scope: "/", updateViaCache: "none" })
        .then(function (reg) { if (reg && typeof reg.update === "function") return reg.update().catch(function () {}); })
        .catch(function () {});
    }, { once: true });
  }

  function invokeParentRpc(method, args, onOk, onErr, userObj) {
    var succeed = function (val) {
      if (typeof onOk === "function") {
        try { onOk(val, userObj); } catch (e) { console.error("[SCI-PARENT] onSuccess error", e); }
      }
    };
    var fail = function (err) {
      var errObj = err instanceof Error ? err : new Error(String(err || "요청 실패"));
      if (typeof onErr === "function") {
        try { onErr(errObj, userObj); } catch (e) { console.error("[SCI-PARENT] onFailure error", e); }
      }
    };
    if (!Object.prototype.hasOwnProperty.call(ALLOWED_PARENT_METHODS, method)) {
      fail(new Error("허용되지 않은 요청입니다."));
      return;
    }
    fetch(EDGE_API_URL, {
      method: "POST",
      mode: "cors",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "v2_sci_rpc",
        method: method,
        args: Array.isArray(args) ? args : []
      })
    }).then(function (resp) {
      return resp.text().then(function (txt) {
        var json = null;
        try { json = JSON.parse(txt); } catch (_) { throw new Error("서버 응답 해석 실패 (HTTP " + resp.status + ")"); }
        if (!json || !json.success) {
          throw new Error((json && json.message) || "서버 요청에 실패했습니다.");
        }
        return json.result;
      });
    }).then(succeed, fail);
  }

  function createParentRunner(onOk, onErr, userObj) {
    return new Proxy({}, {
      get: function (_t, prop) {
        if (prop === "withSuccessHandler") return function (fn) { return createParentRunner(fn, onErr, userObj); };
        if (prop === "withFailureHandler") return function (fn) { return createParentRunner(onOk, fn, userObj); };
        if (prop === "withUserObject") return function (obj) { return createParentRunner(onOk, onErr, obj); };
        if (typeof prop === "symbol" || prop === "then") return undefined;
        return function () {
          invokeParentRpc(String(prop), Array.prototype.slice.call(arguments), onOk, onErr, userObj);
        };
      }
    });
  }

  window.google = window.google || {};
  window.google.script = {
    run: createParentRunner(null, null, undefined),
    url: { getLocation: function (cb) { if (typeof cb === "function") cb({ hash: "", parameter: {}, parameters: {} }); } },
    host: { close: function () {}, setHeight: function () {}, setWidth: function () {} }
  };
})();
