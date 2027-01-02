/* 임초롱Tr. 물리 · 학부모·학생 전용 경량 엣지 심 (교사 영역 100% 물리 분리) */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var BUILD_TAG = "20270102105154";
  var THEME_LS_KEY = "sci_ui_theme_v1";
  var CONTRAST_LS_KEY = "sci_ui_contrast_v1";
  var FS_LS_KEY = "sci_parent_fs_v1";
  var DEFAULT_VIEW_LS_KEY = "sci_parent_default_view_v1";
  var ALLOWED_PARENT_METHODS = {
    loginAndGetScienceReport: 1,
    changeScienceStudentKey: 1,
    saveScienceParentPreAbsence: 1,
    requestScienceParentVideoAccess: 1,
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
    return "auto";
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
    var resolved = resolveThemeMode_(p);
    try {
      document.documentElement.dataset.sciTheme = resolved;
      document.documentElement.dataset.theme = resolved;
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
    var isLoggedParent = document.body && document.body.classList.contains("is-logged-in");
    var rowLogout = document.getElementById("sciSetRowLogout");
    if (rowLogout) rowLogout.style.display = isLoggedParent ? "flex" : "none";
    var rowPw = document.getElementById("sciSetRowPw");
    if (rowPw) rowPw.style.display = "flex";
    var helpAlwaysOffEl = document.getElementById("sciSwitchHelpAlwaysOff");
    var autoOff = false;
    if (typeof window.__sciIsHelpAlwaysOff_ === "function") {
      autoOff = Boolean(window.__sciIsHelpAlwaysOff_());
    } else {
      try { autoOff = (localStorage.getItem("SCI_PARENT_HELPER_AUTO_OFF_V1") === "1"); } catch (_) {}
    }
    if (helpAlwaysOffEl) {
      helpAlwaysOffEl.checked = autoOff;
      helpAlwaysOffEl.setAttribute("aria-checked", autoOff ? "true" : "false");
    }
    var helpOnNow = (typeof window.__sciIsHelpEnabled_ === "function") ? Boolean(window.__sciIsHelpEnabled_()) : !autoOff;
    var openHelpRow = document.getElementById("sciSetRowOpenHelp");
    if (openHelpRow) {
      var lblEl = openHelpRow.querySelector(".sci-set-lbl");
      var descEl = openHelpRow.querySelector(".sci-set-desc");
      if (lblEl) lblEl.textContent = helpOnNow ? "지금 화면 도우미 끄기" : "지금 화면 도우미 켜기";
      if (descEl) descEl.textContent = helpOnNow
        ? "현재 화면 도우미가 켜져 있습니다 (누르면 이번 화면에서 잠시 끕니다)"
        : (autoOff ? "현재 항상 꺼짐 상태입니다 (누르면 지금 화면에서만 다시 켭니다)" : "현재 화면의 버튼과 기능을 실시간으로 안내받습니다");
    }
    var curDark = (document.documentElement.dataset.sciTheme === "dark");
    document.querySelectorAll('[data-sci-theme-btn="1"]').forEach(function (b) {
      b.classList.toggle("is-dark", curDark);
      b.setAttribute("aria-pressed", curDark ? "true" : "false");
    });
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
    sheet.inert = true;
    sheet.setAttribute("aria-hidden", "true");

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
          '<label class="sci-set-row" for="sciSwitchHelpAlwaysOff">' +
            '<div><div class="sci-set-lbl">도우미 항상 끄기</div><div class="sci-set-desc">기본은 접속 시 자동 켜짐입니다. 켜두면 다음 접속부터 자동으로 열리지 않습니다.</div></div>' +
            '<span class="sci-switch-wrap"><input id="sciSwitchHelpAlwaysOff" type="checkbox" switch role="switch"><span class="sci-switch-ui"></span></span>' +
          '</label>' +
          '<button type="button" id="sciSetRowOpenHelp" class="sci-set-row is-btn" data-sci-act="open-help">' +
            '<div><div class="sci-set-lbl">지금 화면 도우미 켜기</div><div class="sci-set-desc">현재 화면의 버튼과 기능을 실시간으로 안내받습니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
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
      else if (act === "open-help") {
        SCI_UI.closeSettings();
        var curOn = (typeof window.__sciIsHelpEnabled_ === "function") ? Boolean(window.__sciIsHelpEnabled_()) : false;
        if (typeof window.__sciSetHelpMode_ === "function") window.__sciSetHelpMode_(!curOn, false);
      }
      else if (act === "print") { SCI_UI.closeSettings(); setTimeout(function () { window.print(); }, 160); }
      else if (act === "pw") SCI_UI.openPwHelper();
      else if (act === "logout") { SCI_UI.closeSettings(); if (typeof doStudentLogout === "function") doStudentLogout(); }
    });
    sheet.addEventListener("change", function (ev) {
      if (ev.target && ev.target.id === "sciSwitchContrast") {
        SCI_UI.setContrast(ev.target.checked);
      } else if (ev.target && ev.target.id === "sciSwitchHelpAlwaysOff") {
        var alwaysOffNow = Boolean(ev.target.checked);
        if (typeof window.__sciSetHelpAlwaysOff_ === "function") {
          window.__sciSetHelpAlwaysOff_(alwaysOffNow, { showToast: true, openNow: !alwaysOffNow });
        } else {
          try {
            if (alwaysOffNow) localStorage.setItem("SCI_PARENT_HELPER_AUTO_OFF_V1", "1");
            else localStorage.removeItem("SCI_PARENT_HELPER_AUTO_OFF_V1");
          } catch (_) {}
          syncSettingsUi_();
        }
      }
    });

    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);
    syncSettingsUi_();
  }

  var lastSciSettingsTriggerEl_ = null;
  var SCI_UI = {
    openSettings: function () {
      lastSciSettingsTriggerEl_ = (document.activeElement && typeof document.activeElement.focus === "function") ? document.activeElement : null;
      ensureSettingsSheet_();
      syncSettingsUi_();
      var bd = document.getElementById("sciSettingsBackdrop");
      var sh = document.getElementById("sciSettingsSheet");
      if (bd) bd.classList.add("is-open");
      if (sh) {
        sh.inert = false;
        sh.removeAttribute("aria-hidden");
        sh.classList.add("is-open");
        var focusTarget = sh.querySelector(".sci-set-close") || sh.querySelector("#sciSwitchHelpAlwaysOff");
        if (focusTarget && typeof focusTarget.focus === "function") {
          setTimeout(function () { try { focusTarget.focus({ preventScroll: true }); } catch (_) {} }, 60);
        }
      }
    },
    closeSettings: function () {
      var bd = document.getElementById("sciSettingsBackdrop");
      var sh = document.getElementById("sciSettingsSheet");
      if (bd) bd.classList.remove("is-open");
      if (sh) {
        sh.classList.remove("is-open");
        sh.inert = true;
        sh.setAttribute("aria-hidden", "true");
      }
      if (lastSciSettingsTriggerEl_ && lastSciSettingsTriggerEl_.isConnected && typeof lastSciSettingsTriggerEl_.focus === "function") {
        try { lastSciSettingsTriggerEl_.focus({ preventScroll: true }); } catch (_) {}
      }
      lastSciSettingsTriggerEl_ = null;
    },
    setTheme: function (pref) {
      var v = (pref === "dark" || pref === "auto") ? pref : "light";
      try { localStorage.setItem(THEME_LS_KEY, v); } catch (_) {}
      applyThemeNow_(v);
      syncSettingsUi_();
    },
    toggleThemeQuick: function () {
      var isDark = document.documentElement.dataset.sciTheme === "dark";
      SCI_UI.setTheme(isDark ? "light" : "dark");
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
    if (ev.key === "Escape") {
      var sh = document.getElementById("sciSettingsSheet");
      if (sh && sh.classList.contains("is-open")) {
        ev.preventDefault();
        if (typeof ev.stopImmediatePropagation === "function") ev.stopImmediatePropagation();
        SCI_UI.closeSettings();
      }
    }
  });

  function enhanceParentChrome_() {
    try {
      var loginBox = document.getElementById("loginBox");
      if (loginBox && !loginBox.querySelector(".sci-login-split-grid")) {
        loginBox.classList.add("has-sci-art", "has-sci-split", "is-parent-split");
        var splitGrid = document.createElement("div");
        splitGrid.className = "sci-login-split-grid";
        var artCol = document.createElement("div");
        artCol.id = "sciAtelierStage";
        artCol.className = "sci-login-art is-parent-art no-print";
        artCol.setAttribute("data-spread", "0");
        artCol.setAttribute("aria-label", "임초롱 T 물리 인터랙티브 물리 아틀리에");
        var isInitDark = document.documentElement.getAttribute("data-sci-theme") === "dark";
        var svgHelp = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="currentColor" fill-opacity="0.12"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5.05.9c0 1.7-2.55 2.15-2.55 3.65"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/></svg>';
        var svgTheme = '<svg class="ic-moon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.8 6.8 0 0 0 9.8 9.8Z" fill="currentColor" fill-opacity="0.14"/></svg><svg class="ic-sun" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity="0.16"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
        var svgSet = '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>';
        var svgPause = '<svg class="ic-pause" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="9" y1="6" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="18"/></svg><svg class="ic-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="8 6 19 12 8 18 8 6"/></svg>';

        artCol.innerHTML =
          '<img class="sci-at-base-img" id="sciAtelierBaseImg" src="' + (isInitDark ? "/assets/art/sci-phys-login-dark.webp?v=42c9f2d7" : "/assets/art/sci-phys-parent-poster.webp?v=7f9fa790") + '" alt="" fetchpriority="high" decoding="async">' +
          '<canvas class="sci-at-canvas" id="sciAtelierCanvas" aria-hidden="true"></canvas>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierBook" title="책장을 눌러 다음 물리 노트로 넘겨 보세요" aria-label="물리 노트 책장 넘기기"></button>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierPrismBtn" title="유리 프리즘 · 볼록렌즈 굴절광 보기" aria-label="유리 프리즘과 볼록렌즈"></button>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierGyroBtn" title="황동 자이로스코프 · 다음 물리 도면 펼침 보기" aria-label="황동 자이로스코프"></button>' +
          '<div class="sci-at-folio-bar" id="sciAtelierFolioBar">' +
            '<div class="sci-at-folio-pill" role="tablist" aria-label="물리 아틀리에 노트 페이지">' +
              '<button type="button" class="sci-at-dot active" data-at-spread="0" aria-selected="true" aria-label="1장 역학 · 빗면·단진자" title="01 역학 · 빗면·단진자">1</button>' +
              '<button type="button" class="sci-at-dot" data-at-spread="1" aria-selected="false" aria-label="2장 전자기 · 자기장·회로" title="02 전자기 · 자기장·회로">2</button>' +
              '<button type="button" class="sci-at-dot" data-at-spread="2" aria-selected="false" aria-label="3장 파동·광학 · 프리즘·렌즈" title="03 파동·광학 · 프리즘·렌즈">3</button>' +
            '</div>' +
            '<div class="sci-at-folio-actions">' +
              '<button type="button" class="sci-at-pause-btn" data-sci-motion-pause="1" aria-label="배경 움직임 일시정지" title="배경 움직임 일시정지">' + svgPause + '</button>' +
              '<button type="button" class="sci-at-turn-btn" id="sciAtelierNextBtn">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M9 10h6"/><path d="M13 7l3 3-3 3"/></svg>' +
                '<span id="sciAtelierTurnLbl">책장 넘기기</span>' +
              '</button>' +
            '</div>' +
          '</div>';
        var bodyCol = document.createElement("div");
        bodyCol.className = "sci-login-body";

        var brandRow = document.createElement("div");
        brandRow.className = "sci-login-brand-row no-print";
        brandRow.innerHTML =
          '<div class="sci-login-brand-left">' +
            '<span class="sci-teacher-wm is-md" aria-label="임초롱 T 물리">' +
              '<svg class="sci-wm-mark" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity="0.22"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(28 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-28 12 12)"/></svg>' +
              '<span class="sci-wm-txt"><strong>임초롱</strong><span class="sci-wm-t">T</span><span class="sci-wm-subj">물리</span></span>' +
            '</span>' +
          '</div>' +
          '<div class="sci-home-util-group">' +
            '<button type="button" class="sci-home-util-btn sci-help-trigger-btn" data-sci-help-btn="1" onclick="window.__sciToggleHelp_ && window.__sciToggleHelp_()" aria-pressed="false" title="실시간 사용 도우미 켜기 · 끄기">' + svgHelp + '<span class="hub-help-lbl-full">도우미</span></button>' +
            '<button type="button" class="sci-home-util-btn sci-theme-quick-btn" data-sci-theme-btn="1" onclick="window.__SCI_UI__ && window.__SCI_UI__.toggleThemeQuick()" aria-label="라이트·다크 테마 전환" title="라이트 · 다크 테마 전환">' + svgTheme + '</button>' +
            '<button type="button" class="sci-home-util-btn" onclick="window.__SCI_UI__ && window.__SCI_UI__.openSettings()" aria-label="화면 설정" title="화면 · 글자 크기 설정">' + svgSet + '<span>설정</span></button>' +
          '</div>';
        bodyCol.appendChild(brandRow);

        while (loginBox.firstChild) {
          bodyCol.appendChild(loginBox.firstChild);
        }

        // 폼 중간 힌트(#initialPwHint)를 카드 하단 1줄 콜로폰으로 통합 + 우측 보조 CMS 소속 로고
        var pwHintEl = bodyCol.querySelector("#initialPwHint");
        var foot = document.createElement("div");
        foot.className = "sci-login-foot no-print";
        var footLeft = document.createElement("div");
        footLeft.className = "sci-login-foot-left";
        if (pwHintEl) {
          pwHintEl.classList.add("sci-login-hint-inline");
          footLeft.appendChild(pwHintEl);
        } else {
          var fallbackHint = document.createElement("span");
          fallbackHint.className = "sci-login-hint-inline";
          fallbackHint.textContent = "초기 비밀번호는 안내 문자를 확인해 주세요.";
          footLeft.appendChild(fallbackHint);
        }
        foot.appendChild(footLeft);
        var cmsSubMark = document.createElement("span");
        cmsSubMark.className = "sci-cms-sub-mark";
        cmsSubMark.setAttribute("role", "img");
        cmsSubMark.setAttribute("aria-label", "CMS 입시");
        foot.appendChild(cmsSubMark);
        bodyCol.appendChild(foot);

        splitGrid.appendChild(artCol);
        splitGrid.appendChild(bodyCol);
        loginBox.appendChild(splitGrid);
        (function defineSciVeoMount_() {
          if (typeof window.sciMountVeoBackdrop_ === "function") return;
          window.sciMountVeoBackdrop_ = function(stageEl, clipSpec) {
            if (!stageEl || !clipSpec) return null;
            if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
            if (navigator.connection && navigator.connection.saveData) return null;
            var cfg = (typeof clipSpec === "string")
              ? (/-light\.mp4/i.test(clipSpec) ? { light: clipSpec } : { dark: clipSpec })
              : clipSpec;
            if (!cfg || (!cfg.dark && !cfg.light)) return null;
            if (stageEl.querySelector(".sci-veo-video")) return stageEl.querySelector(".sci-veo-video");
            var v = document.createElement("video");
            v.className = "sci-veo-video";
            v.muted = true; v.loop = true; v.playsInline = true; v.preload = "none";
            v.setAttribute("aria-hidden", "true");
            var curUrl = "", ready = false, inV = true;
            var pickUrl = function() {
              var dk = document.documentElement.getAttribute("data-sci-theme") === "dark";
              return dk ? (cfg.dark || "") : (cfg.light || "");
            };
            var syncPlay = function() {
              var target = pickUrl();
              if (!target || document.hidden || !inV || isSciAmbientOff_()) {
                v.style.opacity = "0";
                try { v.pause(); } catch (_) {}
                return;
              }
              if (curUrl !== target) {
                curUrl = target; ready = false; v.style.opacity = "0";
                v.src = String(target); v.load();
              } else if (ready) {
                v.style.opacity = "1";
              }
              var pr = v.play(); if (pr && pr.catch) pr.catch(function() {});
            };
            v.addEventListener("canplaythrough", function() {
              ready = true;
              if (!document.hidden && inV && !isSciAmbientOff_() && pickUrl() === curUrl) v.style.opacity = "1";
            });
            v.addEventListener("error", function() { v.style.opacity = "0"; try { v.pause(); } catch (_) {} });
            var cvEl = stageEl.querySelector(".sci-at-canvas");
            stageEl.insertBefore(v, cvEl || stageEl.firstChild);
            if (typeof IntersectionObserver !== "undefined") {
              new IntersectionObserver(function(es) { inV = Boolean(es[0] && es[0].isIntersecting); syncPlay(); }, { threshold: 0.05 }).observe(stageEl);
            } else syncPlay();
            if (typeof MutationObserver !== "undefined") {
              new MutationObserver(syncPlay).observe(document.documentElement, { attributes: true, attributeFilter: ["data-sci-theme", "data-theme"] });
            }
            document.addEventListener("visibilitychange", syncPlay);
            sciMotionPauseListeners_.push(syncPlay);
            return v;
          };
        })();
        if (window.__SCI_VEO_CLIPS__ && window.__SCI_VEO_CLIPS__.login) {
          window.sciMountVeoBackdrop_(artCol, window.__SCI_VEO_CLIPS__.login);
        }
        bindParentPhysicsAtelier_();
      }

      var hubBox = document.getElementById("hubHomeBox");
      if (hubBox && !hubBox.querySelector(".sci-home-hero")) {
        hubBox.classList.add("has-sci-hub-art", "has-sci-folio-hero");
        var svgHelpH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="currentColor" fill-opacity="0.12"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5.05.9c0 1.7-2.55 2.15-2.55 3.65"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/></svg>';
        var svgThemeH = '<svg class="ic-moon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.8 6.8 0 0 0 9.8 9.8Z" fill="currentColor" fill-opacity="0.14"/></svg><svg class="ic-sun" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor" fill-opacity="0.16"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/></svg>';
        var svgSetH = '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>';
        var svgPauseH = '<svg class="ic-pause" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="9" y1="6" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="18"/></svg><svg class="ic-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="8 6 19 12 8 18 8 6"/></svg>';
        var heroEl = document.createElement("div");
        heroEl.id = "sciHomeHero";
        heroEl.className = "sci-home-hero";
        heroEl.innerHTML =
          '<div class="sci-home-top-row no-print">' +
            '<div class="sci-cms-lockup-inline">' +
              '<span class="sci-teacher-wm is-sm" aria-label="임초롱 T 물리">' +
                '<svg class="sci-wm-mark" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity="0.22"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(28 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-28 12 12)"/></svg>' +
                '<span class="sci-wm-txt"><strong>임초롱</strong><span class="sci-wm-t">T</span><span class="sci-wm-subj">물리</span></span>' +
              '</span>' +
            '</div>' +
            '<div class="sci-home-util-group">' +
              '<button type="button" class="sci-home-util-btn sci-help-trigger-btn" data-sci-help-btn="1" onclick="window.__sciToggleHelp_ && window.__sciToggleHelp_()" aria-pressed="false" title="실시간 사용 도우미 켜기 · 끄기">' +
                svgHelpH + '<span class="hub-help-lbl-full">도우미</span>' +
              '</button>' +
              '<button type="button" class="sci-home-util-btn sci-theme-quick-btn" data-sci-theme-btn="1" onclick="window.__SCI_UI__ && window.__SCI_UI__.toggleThemeQuick()" aria-label="라이트·다크 테마 전환" title="라이트 · 다크 테마 전환">' +
                svgThemeH +
              '</button>' +
              '<button type="button" class="sci-home-util-btn" onclick="window.__SCI_UI__ && window.__SCI_UI__.openSettings()" title="화면 크기 · 다크모드 · 계정 설정">' +
                svgSetH + '<span>설정</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="sci-home-canvas-band">' +
            '<div class="sci-home-stage" id="sciHomeStage">' +
              '<div class="sci-home-scene-box" id="sciHomeSceneBox">' +
                '<img class="sci-home-plate" id="sciHomePlateImg" src="/assets/art/sci-home-folio-banner.webp?v=17e2707c" alt="" decoding="async">' +
                '<canvas class="sci-home-draft-canvas" id="sciHomeDraftCanvas" aria-hidden="true"></canvas>' +
                '<div class="sci-home-scene-fade" aria-hidden="true"></div>' +
                '<button type="button" class="sci-home-book-hit" id="sciHomeBookBtn" title="클릭하여 물리 학습 노트 책장 넘기기" aria-label="물리 학습 노트 책장 넘기기"></button>' +
              '</div>' +
              '<div class="sci-home-readability-veil" aria-hidden="true"></div>' +
            '</div>' +
            '<div class="sci-home-book-ctrl no-print" id="sciHomeBookCtrl">' +
              '<div class="sci-home-sp-dots" role="tablist" aria-label="물리 노트 펼침">' +
                '<button type="button" class="sci-home-sp-dot active" data-home-sp="0" aria-selected="true" aria-label="기본 도면">1</button>' +
                '<button type="button" class="sci-home-sp-dot" data-home-sp="1" aria-selected="false" aria-label="출석·보강 도면">2</button>' +
                '<button type="button" class="sci-home-sp-dot" data-home-sp="2" aria-selected="false" aria-label="성적표 도면">3</button>' +
                '<button type="button" class="sci-home-sp-dot" data-home-sp="3" aria-selected="false" aria-label="강의노트 도면">4</button>' +
              '</div>' +
              '<button type="button" class="sci-at-pause-btn" data-sci-motion-pause="1" aria-label="배경 움직임 일시정지" title="배경 움직임 일시정지">' + svgPauseH + '</button>' +
            '</div>' +
            '<div class="sci-home-hero-copy" id="sciHomeHeroCopy">' +
              '<div class="sci-home-greeting-row"><span class="sci-home-jade-seal" aria-hidden="true">물리</span></div>' +
            '</div>' +
          '</div>';
        var copyHost = heroEl.querySelector("#sciHomeHeroCopy");
        var greetRow = heroEl.querySelector(".sci-home-greeting-row");
        var greetEl = hubBox.querySelector(".hub-stu-greeting");
        var metaEl = hubBox.querySelector(".hub-stu-meta");
        if (greetEl && greetRow) greetRow.appendChild(greetEl);
        var metaRow = document.createElement("div");
        metaRow.className = "sci-hub-meta-row";
        if (metaEl) metaRow.appendChild(metaEl);
        if (copyHost) copyHost.appendChild(metaRow);
        var capSlot = document.createElement("div");
        capSlot.className = "sci-home-caption-slot";
        var capSizer = document.createElement("div");
        capSizer.className = "sci-home-caption-sizer";
        capSizer.setAttribute("aria-hidden", "true");
        capSizer.textContent = "■ 이수 체계 · 12주 물리 커리큘럼";
        capSlot.appendChild(capSizer);
        var cap = document.createElement("div");
        cap.id = "sciHomeDraftCaption";
        cap.className = "sci-home-draft-caption";
        cap.setAttribute("aria-live", "polite");
        cap.innerHTML = '<span class="sci-home-draft-dot"></span><span id="sciHomeDraftCaptionTxt">&nbsp;</span>';
        capSlot.appendChild(cap);
        if (copyHost) copyHost.appendChild(capSlot);
        hubBox.insertBefore(heroEl, hubBox.firstChild);

        bindSciMotionPauseBtns_();
        bindSciLoginUx_();
        bindSciHomeHero_();
        bindSciHomeTiles_();
        syncSettingsUi_();
      } else {
        bindSciMotionPauseBtns_();
        bindSciLoginUx_();
        syncSettingsUi_();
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
        if (isVis && typeof window.__sciKickLoginAtelier === "function") window.__sciKickLoginAtelier();
        if (!isVis && typeof window.__sciKickHomeHero === "function") window.__sciKickHomeHero();
      };
      syncLoginStage();
      try {
        var mo = new MutationObserver(syncLoginStage);
        if (loginBox) mo.observe(loginBox, { attributes: true, attributeFilter: ["style", "class"] });
        if (hubBox) mo.observe(hubBox, { attributes: true, attributeFilter: ["style", "class"] });
        if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
      } catch (_) {}
    } catch (_) {}
  }

  // =========================================================================
  // Living Physics Editorial Atelier — 60fps 실사 곡면 책장 넘김 + 시폰 커튼 미풍 + 광학 코스틱
  // (공통 디자인·모션 엔진 양방향 공유, CMS 주말과학 물리 실사 3펼침 전용)
  // =========================================================================
  function sciBilerp_(p00, p10, p11, p01, u, v) {
    var u1 = 1 - u, v1 = 1 - v;
    return {
      x: p00.x * u1 * v1 + p10.x * u * v1 + p11.x * u * v + p01.x * u1 * v,
      y: p00.y * u1 * v1 + p10.y * u * v1 + p11.y * u * v + p01.y * u1 * v
    };
  }
  function sciDrawTexTri_(c, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
    var denom = (sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1));
    if (Math.abs(denom) < 1e-4) return;
    var cx = (dx0 + dx1 + dx2) / 3, cy = (dy0 + dy1 + dy2) / 3;
    var exp = function (x, y) {
      var vx = x - cx, vy = y - cy;
      var len = Math.hypot(vx, vy) || 1;
      return [x + (vx / len) * 0.72, y + (vy / len) * 0.72];
    };
    var e0 = exp(dx0, dy0), e1 = exp(dx1, dy1), e2 = exp(dx2, dy2);
    var m11 = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / denom;
    var m12 = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / denom;
    var m21 = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / denom;
    var m22 = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / denom;
    var m31 = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / denom;
    var m32 = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / denom;
    c.save();
    c.beginPath();
    c.moveTo(e0[0], e0[1]); c.lineTo(e1[0], e1[1]); c.lineTo(e2[0], e2[1]);
    c.closePath();
    c.clip();
    c.transform(m11, m12, m21, m22, m31, m32);
    c.drawImage(img, 0, 0);
    c.restore();
  }
  function sciExtractQuadTex_(img, quad, w, h, subdiv) {
    var oc = document.createElement("canvas");
    oc.width = w; oc.height = h;
    var octx = oc.getContext("2d");
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = "high";
    var G = subdiv || 10;
    for (var j = 0; j < G; j++) {
      var v0 = j / G, v1 = (j + 1) / G;
      for (var i = 0; i < G; i++) {
        var u0 = i / G, u1 = (i + 1) / G;
        var s00 = sciBilerp_(quad[0], quad[1], quad[2], quad[3], u0, v0);
        var s10 = sciBilerp_(quad[0], quad[1], quad[2], quad[3], u1, v0);
        var s11 = sciBilerp_(quad[0], quad[1], quad[2], quad[3], u1, v1);
        var s01 = sciBilerp_(quad[0], quad[1], quad[2], quad[3], u0, v1);
        sciDrawTexTri_(octx, img, s00.x, s00.y, s10.x, s10.y, s11.x, s11.y, u0 * w, v0 * h, u1 * w, v0 * h, u1 * w, v1 * h);
        sciDrawTexTri_(octx, img, s00.x, s00.y, s11.x, s11.y, s01.x, s01.y, u0 * w, v0 * h, u1 * w, v1 * h, u0 * w, v1 * h);
      }
    }
    return oc;
  }
  function sciDrawRectToQuad_(c, texCanvas, q00, q10, q11, q01, cols, rows) {
    var tw = texCanvas.width, th = texCanvas.height;
    for (var j = 0; j < rows; j++) {
      var v0 = j / rows, v1 = (j + 1) / rows;
      for (var i = 0; i < cols; i++) {
        var u0 = i / cols, u1 = (i + 1) / cols;
        var p00 = sciBilerp_(q00, q10, q11, q01, u0, v0);
        var p10 = sciBilerp_(q00, q10, q11, q01, u1, v0);
        var p11 = sciBilerp_(q00, q10, q11, q01, u1, v1);
        var p01 = sciBilerp_(q00, q10, q11, q01, u0, v1);
        var su0 = u0 * tw, su1 = u1 * tw, sv0 = v0 * th, sv1 = v1 * th;
        sciDrawTexTri_(c, texCanvas, su0, sv0, su1, sv0, su1, sv1, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
        sciDrawTexTri_(c, texCanvas, su0, sv0, su1, sv1, su0, sv1, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
      }
    }
  }

  // =========================================================================
  // WCAG 2.2.2 배경 모션 영구 일시정지 + 로그인 스텝 레일/비밀번호 토글 + 세그먼트 글라이더 + 스크롤 프로그레스
  // =========================================================================
  var SCI_MOTION_PAUSE_KEY_ = "SCI_ATELIER_MOTION_PAUSED_V1";
  var sciReducedMotion_ = false;
  try { sciReducedMotion_ = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (_) {}
  var sciMotionPaused_ = false;
  try { sciMotionPaused_ = (localStorage.getItem(SCI_MOTION_PAUSE_KEY_) === "1"); } catch (_) {}
  var sciMotionPauseListeners_ = [];
  function isSciAmbientOff_() { return Boolean(sciReducedMotion_ || sciMotionPaused_); }
  function syncSciMotionPauseBtns_() {
    var paused = isSciAmbientOff_();
    var lbl = paused ? "배경 움직임 재생" : "배경 움직임 일시정지";
    document.querySelectorAll('[data-sci-motion-pause="1"]').forEach(function (btn) {
      btn.classList.toggle("is-paused", paused);
      btn.setAttribute("aria-label", lbl);
      btn.setAttribute("title", lbl);
    });
  }
  function setSciMotionPaused_(nextPaused) {
    sciMotionPaused_ = Boolean(nextPaused);
    try {
      if (sciMotionPaused_) localStorage.setItem(SCI_MOTION_PAUSE_KEY_, "1");
      else localStorage.removeItem(SCI_MOTION_PAUSE_KEY_);
    } catch (_) {}
    syncSciMotionPauseBtns_();
    sciMotionPauseListeners_.forEach(function (fn) { try { fn(isSciAmbientOff_()); } catch (_) {} });
  }
  window.__sciSetAtelierMotionPaused_ = setSciMotionPaused_;
  window.__sciIsAtelierMotionPaused_ = isSciAmbientOff_;
  function bindSciMotionPauseBtns_() {
    document.querySelectorAll('[data-sci-motion-pause="1"]').forEach(function (btn) {
      if (btn._sciPauseBound) return;
      btn._sciPauseBound = true;
      btn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        setSciMotionPaused_(!sciMotionPaused_);
      });
    });
    syncSciMotionPauseBtns_();
  }
  function bindSciLoginUx_() {
    var rail = document.getElementById("sciLoginStepRail");
    if (rail && !rail._sciBound) {
      rail._sciBound = true;
      var items = Array.prototype.slice.call(rail.querySelectorAll("[data-ls-for]"));
      var syncRail_ = function (focusId) {
        items.forEach(function (it) {
          var id = it.getAttribute("data-ls-for");
          var inp = id ? document.getElementById(id) : null;
          var filled = Boolean(inp && String(inp.value || "").trim().length > 0);
          it.classList.toggle("is-filled", filled);
          it.classList.toggle("is-focus", Boolean(focusId && focusId === id));
        });
      };
      items.forEach(function (it) {
        var id = it.getAttribute("data-ls-for");
        var inp = id ? document.getElementById(id) : null;
        if (!inp) return;
        inp.addEventListener("focus", function () { syncRail_(id); });
        inp.addEventListener("blur", function () { syncRail_(""); });
        inp.addEventListener("input", function () { syncRail_(document.activeElement === inp ? id : ""); });
        inp.addEventListener("change", function () { syncRail_(document.activeElement === inp ? id : ""); });
      });
      syncRail_("");
      setTimeout(function () { syncRail_(""); }, 240);
    }
    var eyeBtn = document.getElementById("sciLoginPwEyeBtn");
    var pwInp = document.getElementById("sKey");
    if (eyeBtn && pwInp && !eyeBtn._sciBound) {
      eyeBtn._sciBound = true;
      eyeBtn.addEventListener("click", function () {
        var show = pwInp.type === "password";
        pwInp.type = show ? "text" : "password";
        eyeBtn.classList.toggle("is-shown", show);
        var lbl = show ? "비밀번호 숨기기" : "비밀번호 보기";
        eyeBtn.setAttribute("aria-label", lbl);
        eyeBtn.setAttribute("title", lbl);
      });
    }
  }
  function syncSciSegGlider_() {
    var seg = document.getElementById("hubAppSeg");
    var glider = document.getElementById("hubSegGlider");
    if (!seg || !glider) return;
    var act = seg.querySelector(".hub-seg-btn.active");
    if (!act || act.offsetWidth <= 0) {
      glider.classList.remove("is-ready");
      glider.style.transform = "translate3d(0, 0, 0) scaleX(0)";
      return;
    }
    glider.style.transform = "translate3d(" + act.offsetLeft + "px, 0, 0) scaleX(" + act.offsetWidth + ")";
    glider.classList.add("is-ready");
  }
  window.__sciSyncSegGlider_ = syncSciSegGlider_;
  window.addEventListener("resize", function () { requestAnimationFrame(syncSciSegGlider_); }, { passive: true });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { requestAnimationFrame(syncSciSegGlider_); }).catch(function () {});
  }
  function initSciScrollProgFallback_() {
    var bar = document.getElementById("sciScrollProg");
    if (!bar || bar._sciScrollBound) return;
    bar._sciScrollBound = true;
    var supported = false;
    try { supported = Boolean(window.CSS && CSS.supports && CSS.supports("animation-timeline", "scroll()")); } catch (_) {}
    if (supported) return;
    var raf = 0;
    var sync = function () {
      raf = 0;
      var doc = document.documentElement;
      var max = Math.max(0, (doc.scrollHeight || 0) - (window.innerHeight || 0));
      var r = max > 0 ? Math.max(0, Math.min(1, (window.scrollY || doc.scrollTop || 0) / max)) : 0;
      bar.style.transform = "scaleX(" + r.toFixed(4) + ")";
    };
    window.addEventListener("scroll", function () { if (!raf) raf = requestAnimationFrame(sync); }, { passive: true });
    window.addEventListener("resize", function () { if (!raf) raf = requestAnimationFrame(sync); }, { passive: true });
  }

  function bindParentPhysicsAtelier_() {
    var stage = document.getElementById("sciAtelierStage");
    var canvas = document.getElementById("sciAtelierCanvas");
    var baseImgEl = document.getElementById("sciAtelierBaseImg");
    var folioBar = document.getElementById("sciAtelierFolioBar");
    if (!stage || !canvas || stage._sciAtelierBound) return;
    stage._sciAtelierBound = true;
    var ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) {}

    // sci-phys-parent-poster.webp (760x1013) 실측 ±1px 오픈 물리 노트 6꼭짓점 & 창가 시폰 커튼 사각형
    var SRC_W = 760, SRC_H = 1013;
    var TEX_W = 460, TEX_H = 620;
    var LT = { x: 202, y: 700 }, ST = { x: 371, y: 653 }, RT = { x: 524, y: 602 };
    var LB = { x: 326, y: 876 }, SB = { x: 515, y: 815 }, RB = { x: 682, y: 751 };
    var UP_X = -0.22, UP_Y = -0.975;
    var CURT_QUAD = [
      { x: 96,  y: 0 },
      { x: 404, y: 0 },
      { x: 404, y: 392 },
      { x: 96,  y: 512 }
    ];
    var SPREAD_URLS = [
      "/assets/art/sci-phys-parent-poster.webp?v=7f9fa790",
      "/assets/art/sci-atelier-p2-open.webp?v=fbc21efb",
      "/assets/art/sci-atelier-p3-open.webp?v=2f2cb825"
    ];
    var spreadTex = [null, null, null];
    var curtainTex = null;
    var catMarginImg = null;
    var catStampImg = null;
    var catBrassTintCanvas = null;

    function buildBrassTintCat_(im) {
      try {
        var c = document.createElement("canvas");
        c.width = 160; c.height = 160;
        var cx = c.getContext("2d");
        cx.drawImage(im, 0, 0, 160, 160);
        cx.globalCompositeOperation = "source-in";
        cx.fillStyle = "#e6c484";
        cx.fillRect(0, 0, 160, 160);
        cx.globalCompositeOperation = "source-over";
        return c;
      } catch (_) { return null; }
    }
    function stampNotebookMarginCat_(pageCanvas, img, x, y, size, alpha) {
      if (!pageCanvas || !img || !img.complete || !img.naturalWidth || pageCanvas._catStamped) return false;
      try {
        var pc = pageCanvas.getContext("2d");
        pc.save();
        pc.globalCompositeOperation = "multiply";
        pc.globalAlpha = alpha;
        pc.drawImage(img, x, y, size, size);
        pc.restore();
        pageCanvas._catStamped = true;
        return true;
      } catch (_) { return false; }
    }
    function applyAllLoginCats_() {
      var changed = false;
      if (spreadTex[0] && spreadTex[0].R) changed = stampNotebookMarginCat_(spreadTex[0].R, catMarginImg, 328, 472, 104, 0.44) || changed;
      if (spreadTex[1] && spreadTex[1].R) changed = stampNotebookMarginCat_(spreadTex[1].R, catStampImg, 336, 480, 96, 0.40) || changed;
      if (spreadTex[2] && spreadTex[2].R) changed = stampNotebookMarginCat_(spreadTex[2].R, catMarginImg, 330, 474, 100, 0.42) || changed;
      return changed;
    }

    var sunMotes = [
      { bx: 168, by: 175, r: 1.40, vx: 12, vy: 7, ph: 0.2, spd: 0.34, a: 0.30 },
      { bx: 256, by: 225, r: 1.15, vx: 11, vy: 6, ph: 1.4, spd: 0.28, a: 0.26 },
      { bx: 352, by: 162, r: 1.50, vx: 13, vy: 8, ph: 2.3, spd: 0.31, a: 0.28 },
      { bx: 458, by: 248, r: 1.10, vx: 11, vy: 5, ph: 3.6, spd: 0.25, a: 0.24 },
      { bx: 230, by: 365, r: 1.30, vx: 12, vy: 7, ph: 4.5, spd: 0.29, a: 0.24 },
      { bx: 395, by: 395, r: 1.20, vx: 10, vy: 6, ph: 5.2, spd: 0.33, a: 0.26 },
      { bx: 520, by: 345, r: 1.05, vx: 11, vy: 6, ph: 0.9, spd: 0.27, a: 0.24 },
      { bx: 315, by: 488, r: 1.05, vx: 9,  vy: 5, ph: 2.8, spd: 0.35, a: 0.24 },
      { bx: 185, by: 455, r: 1.15, vx: 10, vy: 6, ph: 1.9, spd: 0.26, a: 0.22 },
      { bx: 558, by: 468, r: 1.10, vx: 10, vy: 6, ph: 4.1, spd: 0.30, a: 0.22 }
    ];

    function sampleMarginRgb_(oc) {
      var c = oc.getContext("2d");
      var data = c.getImageData(0, 0, oc.width, oc.height).data;
      var sr = 0, sg = 0, sb = 0, cnt = 0;
      var pts = [[0.14, 0.10], [0.50, 0.08], [0.86, 0.10], [0.12, 0.90], [0.50, 0.92], [0.86, 0.90], [0.88, 0.35], [0.88, 0.65]];
      for (var k = 0; k < pts.length; k++) {
        var cx = Math.round(pts[k][0] * oc.width);
        var cy = Math.round(pts[k][1] * oc.height);
        for (var dy = -3; dy <= 3; dy++) {
          for (var dx = -3; dx <= 3; dx++) {
            var idx = ((cy + dy) * oc.width + (cx + dx)) * 4;
            if (idx >= 0 && idx + 2 < data.length) {
              sr += data[idx]; sg += data[idx + 1]; sb += data[idx + 2]; cnt += 1;
            }
          }
        }
      }
      return cnt > 0 ? [sr / cnt, sg / cnt, sb / cnt] : null;
    }
    function matchExposureToRef_(targetOc, refRgb) {
      try {
        var curRgb = sampleMarginRgb_(targetOc);
        if (!curRgb || !refRgb) return;
        var gr = Math.max(0.90, Math.min(1.12, refRgb[0] / Math.max(1, curRgb[0])));
        var gg = Math.max(0.90, Math.min(1.12, refRgb[1] / Math.max(1, curRgb[1])));
        var gb = Math.max(0.90, Math.min(1.12, refRgb[2] / Math.max(1, curRgb[2])));
        if (Math.abs(gr - 1) < 0.005 && Math.abs(gg - 1) < 0.005 && Math.abs(gb - 1) < 0.005) return;
        var c = targetOc.getContext("2d");
        var imgData = c.getImageData(0, 0, targetOc.width, targetOc.height);
        var d = imgData.data;
        for (var i = 0; i < d.length; i += 4) {
          d[i]     = Math.min(255, Math.round(d[i]     * gr));
          d[i + 1] = Math.min(255, Math.round(d[i + 1] * gg));
          d[i + 2] = Math.min(255, Math.round(d[i + 2] * gb));
        }
        c.putImageData(imgData, 0, 0);
      } catch (_) {}
    }

    var curSpread = 0;
    var prevDarkSpread = 0;
    var darkSheetAnim = 1;
    var darkSheetStart = 0;
    var anim = null;
    var queuedTurn = null;
    var turnEndAt = -9999;
    var hoverTarget = 0, hoverCur = 0, hoverVel = 0;
    var lastVisualLift = 0;
    var prismEnergy = 0, prismTarget = 0;
    var gyroEnergy = 0, gyroTarget = 0;
    var rafId = 0, lastTs = 0, startEpoch = null;
    var canvasReady = false;
    var isStageVisible = true;

    var bookBtn = document.getElementById("sciAtelierBook");
    var prismBtn = document.getElementById("sciAtelierPrismBtn");
    var gyroBtn = document.getElementById("sciAtelierGyroBtn");
    var nextBtn = document.getElementById("sciAtelierNextBtn");
    var turnLbl = document.getElementById("sciAtelierTurnLbl");
    var dots = Array.prototype.slice.call(stage.querySelectorAll("[data-at-spread]"));

    function isDark_() {
      return document.documentElement.getAttribute("data-sci-theme") === "dark";
    }
    function syncThemeMode_() {
      var dark = isDark_();
      if (dark && (anim || queuedTurn)) {
        curSpread = queuedTurn ? queuedTurn.nextSp : anim.toSp;
        anim = null;
        queuedTurn = null;
        lastVisualLift = 0;
        syncDots_(curSpread);
      }
      if (baseImgEl) {
        var want = dark ? "/assets/art/sci-phys-login-dark.webp?v=42c9f2d7" : "/assets/art/sci-phys-parent-poster.webp?v=7f9fa790";
        if (baseImgEl.getAttribute("src") !== want) baseImgEl.setAttribute("src", want);
      }
      // 다크 모드에서도 홀로그램 물리 도면 3종 + 일시정지 바를 항상 표시!
      if (folioBar) folioBar.style.display = "flex";
      if (turnLbl) turnLbl.textContent = dark ? "도면 넘기기" : "책장 넘기기";
    }
    function drawParentDarkBlueprint_(c, kind, alpha) {
      if (alpha <= 0.01) return;
      c.save();
      c.translate(0, -24);
      c.globalAlpha = Math.max(0, Math.min(1, alpha));
      // 상단 암실 물리 제도판 오버레이 (x 74..686, y 148..454)
      c.strokeStyle = "rgba(169, 148, 230, 0.22)";
      c.lineWidth = 1.1;
      for (var gx = 100; gx <= 660; gx += 40) {
        c.beginPath(); c.moveTo(gx, 162); c.lineTo(gx, 444); c.stroke();
      }
      for (var gy = 170; gy <= 440; gy += 40) {
        c.beginPath(); c.moveTo(92, gy); c.lineTo(668, gy); c.stroke();
      }
      // 4코너 황동 L-브래킷
      c.strokeStyle = "rgba(207, 161, 90, 0.62)";
      c.lineWidth = 1.65;
      var corners = [[92, 162, 1, 1], [668, 162, -1, 1], [92, 444, 1, -1], [668, 444, -1, -1]];
      for (var ci = 0; ci < corners.length; ci++) {
        var cx0 = corners[ci][0], cy0 = corners[ci][1], dx0 = corners[ci][2], dy0 = corners[ci][3];
        c.beginPath(); c.moveTo(cx0 + dx0 * 18, cy0); c.lineTo(cx0, cy0); c.lineTo(cx0, cy0 + dy0 * 18); c.stroke();
      }
      c.lineCap = "round";
      c.lineJoin = "round";
      if (kind === 0) {
        // SHEET 01 · MECHANICS (빗면 도르래 & 자유물체도 · 물리 기하 정밀 정합)
        c.strokeStyle = "rgba(169, 148, 230, 0.78)";
        c.lineWidth = 2.0;
        c.beginPath(); c.moveTo(148, 384); c.lineTo(448, 384); c.lineTo(448, 204); c.closePath(); c.stroke();
        c.strokeStyle = "rgba(207, 161, 90, 0.76)";
        c.lineWidth = 1.4;
        c.beginPath(); c.arc(148, 384, 42, -0.54042, 0); c.stroke();
        c.fillStyle = "rgba(207, 161, 90, 0.94)";
        c.font = "600 13px ui-monospace, Menlo, monospace";
        c.fillText("θ", 197, 376);
        c.strokeStyle = "rgba(207, 161, 90, 0.90)";
        c.lineWidth = 1.8;
        c.beginPath(); c.moveTo(448, 204); c.lineTo(455.5, 197.1); c.stroke();
        c.beginPath(); c.arc(455.5, 197.1, 14, 0, Math.PI * 2); c.stroke();
        c.save();
        c.translate(298, 294);
        c.rotate(-0.54042);
        c.strokeStyle = "rgba(241, 239, 247, 0.88)";
        c.lineWidth = 1.8;
        c.strokeRect(-26, -32, 52, 32);
        c.fillStyle = "rgba(241, 239, 247, 0.92)";
        c.font = "600 13px ui-monospace, Menlo, monospace";
        c.fillText("m₁", -8, -11);
        c.restore();
        c.strokeStyle = "rgba(241, 239, 247, 0.74)";
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(312.1, 266.9); c.lineTo(448.3, 185.1); c.stroke();
        c.beginPath(); c.moveTo(469.5, 197.1); c.lineTo(469.5, 304); c.stroke();
        c.strokeStyle = "rgba(241, 239, 247, 0.86)";
        c.lineWidth = 1.8;
        c.strokeRect(451.5, 304, 36, 38);
        c.fillStyle = "rgba(241, 239, 247, 0.92)";
        c.font = "600 13px ui-monospace, Menlo, monospace";
        c.fillText("m₂", 462, 328);
        c.strokeStyle = "rgba(198, 182, 246, 0.94)";
        c.lineWidth = 1.9;
        c.beginPath(); c.moveTo(289.8, 280.3); c.lineTo(289.8, 344); c.stroke();
        c.beginPath(); c.moveTo(283.8, 336); c.lineTo(289.8, 344); c.lineTo(295.8, 336); c.stroke();
        c.fillStyle = "rgba(241, 239, 247, 0.90)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 01 · MECHANICS", 122, 188);
        c.fillStyle = "rgba(198, 182, 246, 0.94)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("T - m₁g sinθ = m₁a", 122, 214);
        c.fillStyle = "rgba(207, 161, 90, 0.94)";
        c.fillText("a = (m₂ - m₁ sinθ)g / (m₁+m₂)", 122, 238);
      } else if (kind === 1) {
        // SHEET 02 · ELECTROMAGNETISM (4저항 휘트스톤 브리지 & 직선전류 오른나사 동심 자기장)
        var wx = 278, wy = 330, wr = 82;
        var drawZigP_ = function (x0, y0, x1, y1) {
          var dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1;
          var ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
          var l0 = L * 0.24, l1 = L * 0.76, peaks = 4, nSeg = peaks * 2, amp = 7.2;
          c.beginPath();
          c.moveTo(x0, y0); c.lineTo(x0 + ux * l0, y0 + uy * l0);
          for (var zi = 0; zi < nSeg; zi++) {
            var zt = l0 + (l1 - l0) * ((zi + 0.5) / nSeg);
            var zs = (zi % 2 === 0) ? 1 : -1;
            c.lineTo(x0 + ux * zt + nx * amp * zs, y0 + uy * zt + ny * amp * zs);
          }
          c.lineTo(x0 + ux * l1, y0 + uy * l1); c.lineTo(x1, y1);
          c.stroke();
        };
        c.strokeStyle = "rgba(169, 148, 230, 0.86)";
        c.lineWidth = 1.9;
        c.beginPath(); c.moveTo(148, wy); c.lineTo(wx - wr, wy); c.moveTo(wx + wr, wy); c.lineTo(408, wy); c.stroke();
        c.beginPath(); c.arc(144, wy, 4, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.arc(412, wy, 4, 0, Math.PI * 2); c.stroke();
        drawZigP_(wx - wr, wy, wx, wy - wr);
        drawZigP_(wx, wy - wr, wx + wr, wy);
        drawZigP_(wx - wr, wy, wx, wy + wr);
        drawZigP_(wx, wy + wr, wx + wr, wy);
        c.strokeStyle = "rgba(207, 161, 90, 0.92)";
        c.lineWidth = 1.85;
        c.beginPath(); c.moveTo(wx, wy - wr); c.lineTo(wx, wy - 16); c.moveTo(wx, wy + 16); c.lineTo(wx, wy + wr); c.stroke();
        c.fillStyle = "#161420";
        c.beginPath(); c.arc(wx, wy, 16, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = "rgba(207, 161, 90, 0.96)";
        c.font = "700 15px ui-monospace, Menlo, monospace";
        c.fillText("G", wx - 5, wy + 5);
        c.fillStyle = "rgba(241, 239, 247, 0.78)";
        c.font = "600 12px ui-monospace, Menlo, monospace";
        c.fillText("R₁", wx - 64, wy - 44); c.fillText("R₂", wx + 46, wy - 44);
        c.fillText("R₃", wx - 64, wy + 54); c.fillText("R₄", wx + 46, wy + 54);
        var bx = 542, by = 330;
        c.strokeStyle = "rgba(198, 182, 246, 0.62)";
        c.lineWidth = 1.5;
        for (var r0 = 26; r0 <= 74; r0 += 24) {
          c.beginPath(); c.arc(bx, by, r0, 0, Math.PI * 2); c.stroke();
          c.beginPath(); c.moveTo(bx + 5, by - r0 - 4); c.lineTo(bx - 3, by - r0); c.lineTo(bx + 5, by - r0 + 4); c.stroke();
          c.beginPath(); c.moveTo(bx - 5, by + r0 - 4); c.lineTo(bx + 3, by + r0); c.lineTo(bx - 5, by + r0 + 4); c.stroke();
        }
        c.strokeStyle = "rgba(207, 161, 90, 0.92)";
        c.fillStyle = "#161420";
        c.beginPath(); c.arc(bx, by, 9, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = "rgba(207, 161, 90, 0.98)";
        c.beginPath(); c.arc(bx, by, 3, 0, Math.PI * 2); c.fill();
        c.fillStyle = "rgba(241, 239, 247, 0.85)";
        c.fillText("I", bx + 12, by + 4);
        c.fillStyle = "rgba(198, 182, 246, 0.92)";
        c.fillText("B", bx + 68, by - 52);
        c.fillStyle = "rgba(241, 239, 247, 0.88)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 02 · ELECTROMAGNETISM", 122, 196);
        c.fillStyle = "rgba(198, 182, 246, 0.94)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("R₁R₄ = R₂R₃   |   B = μ₀I / 2πr", 122, 224);
      } else {
        // SHEET 03 · WAVES & OPTICS (좌: 이중슬릿 간섭 / 우: 볼록렌즈 2f 결상 정밀 광선작도)
        c.strokeStyle = "rgba(169, 148, 230, 0.84)";
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(156, 256); c.lineTo(156, 304);
        c.moveTo(156, 316); c.lineTo(156, 344);
        c.moveTo(156, 356); c.lineTo(156, 404);
        c.stroke();
        c.strokeStyle = "rgba(241, 239, 247, 0.36)";
        c.lineWidth = 1.3;
        c.beginPath(); c.moveTo(126, 272); c.lineTo(126, 388); c.moveTo(140, 272); c.lineTo(140, 388); c.stroke();
        c.strokeStyle = "rgba(198, 182, 246, 0.56)";
        c.lineWidth = 1.35;
        for (var wr2 = 22; wr2 <= 88; wr2 += 22) {
          c.beginPath(); c.arc(156, 310, wr2, -0.78, 0.78); c.stroke();
          c.beginPath(); c.arc(156, 350, wr2, -0.78, 0.78); c.stroke();
        }
        c.strokeStyle = "rgba(241, 239, 247, 0.44)";
        c.lineWidth = 1.35;
        c.setLineDash([6, 6]);
        c.beginPath(); c.moveTo(286, 330); c.lineTo(646, 330); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = "rgba(169, 148, 230, 0.90)";
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(462, 256); c.quadraticCurveTo(486, 330, 462, 404);
        c.quadraticCurveTo(438, 330, 462, 256);
        c.stroke();
        c.fillStyle = "rgba(207, 161, 90, 0.94)";
        c.beginPath(); c.arc(384, 330, 3.2, 0, Math.PI * 2); c.arc(540, 330, 3.2, 0, Math.PI * 2); c.fill();
        c.font = "600 12px ui-monospace, Menlo, monospace";
        c.fillText("F", 380, 348); c.fillText("F'", 536, 318);
        c.strokeStyle = "rgba(241, 239, 247, 0.92)";
        c.lineWidth = 2.1;
        c.beginPath(); c.moveTo(306, 330); c.lineTo(306, 284); c.moveTo(300, 293); c.lineTo(306, 284); c.lineTo(312, 293); c.stroke();
        c.beginPath(); c.moveTo(618, 330); c.lineTo(618, 376); c.moveTo(612, 367); c.lineTo(618, 376); c.lineTo(624, 367); c.stroke();
        c.strokeStyle = "rgba(207, 161, 90, 0.90)";
        c.lineWidth = 1.75;
        c.beginPath(); c.moveTo(306, 284); c.lineTo(462, 284); c.lineTo(618, 376); c.stroke();
        c.beginPath(); c.moveTo(306, 284); c.lineTo(618, 376); c.stroke();
        c.fillStyle = "rgba(241, 239, 247, 0.88)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 03 · WAVES & OPTICS", 122, 196);
        c.fillStyle = "rgba(198, 182, 246, 0.94)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("1/f = 1/a + 1/b   |   d sinθ = mλ", 122, 224);
      }
      if (false && catBrassTintCanvas) {
        c.save();
        c.globalAlpha = 0.32 * Math.max(0, Math.min(1, alpha));
        c.drawImage(catBrassTintCanvas, 578, 356, 76, 76);
        c.restore();
      }
      c.restore();
    }
    function getCoverMetrics_() {
      var cw = stage.clientWidth || 340;
      var ch = stage.clientHeight || 454;
      var posX = 0.5, posY = (cw < 520 && ch < 280) ? 0.68 : 0.50;
      if (baseImgEl && window.getComputedStyle) {
        try {
          var op = window.getComputedStyle(baseImgEl).objectPosition || "";
          var parts = op.trim().split(/\s+/);
          if (parts.length >= 2) {
            if (parts[0].endsWith("%")) posX = parseFloat(parts[0]) / 100;
            if (parts[1].endsWith("%")) posY = parseFloat(parts[1]) / 100;
          }
        } catch (_) {}
      }
      var scale = Math.max(cw / SRC_W, ch / SRC_H);
      var ox = (cw - SRC_W * scale) * posX;
      var oy = (ch - SRC_H * scale) * posY;
      return { cw: cw, ch: ch, scale: scale, ox: ox, oy: oy };
    }
    function placeHit_(el, m, x0, y0, w, h) {
      if (!el) return;
      el.style.left = Math.round(m.ox + x0 * m.scale) + "px";
      el.style.top = Math.round(m.oy + y0 * m.scale) + "px";
      el.style.width = Math.max(24, Math.round(w * m.scale)) + "px";
      el.style.height = Math.max(24, Math.round(h * m.scale)) + "px";
    }
    function syncHits_(m) {
      if (isDark_()) {
        if (bookBtn) bookBtn.style.display = "none";
        placeHit_(prismBtn, m, 180, 455, 290, 315);
        placeHit_(gyroBtn, m, 435, 535, 165, 165);
      } else {
        if (bookBtn) bookBtn.style.display = "";
        placeHit_(bookBtn, m, 195, 598, 495, 285);
        placeHit_(prismBtn, m, 130, 470, 360, 170);
        placeHit_(gyroBtn, m, 515, 450, 145, 130);
      }
    }
    function resizeCanvas_() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var m = getCoverMetrics_();
      var pw = Math.max(1, Math.round(m.cw * dpr));
      var ph = Math.max(1, Math.round(m.ch * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      syncHits_(m);
      return { dpr: dpr, m: m };
    }

    var LAG_U = 0.24, LAG_V = 0.14, LAG_MAX = 0.38;
    function pageCurvePt_(u, v, p, breezePhase) {
      var lag = (1 - u) * LAG_U + (1 - v) * LAG_V;
      var pe = (p * (1 + LAG_MAX) - lag);
      if (pe < 0) pe = 0; else if (pe > 1) pe = 1;
      var th = pe * Math.PI;
      var cs = Math.cos(th), sn = Math.sin(th);
      var spine = { x: ST.x + (SB.x - ST.x) * v, y: ST.y + (SB.y - ST.y) * v };
      var rPt = sciBilerp_(ST, RT, RB, SB, u, v);
      var lPt = sciBilerp_(ST, LT, LB, SB, u, v);
      var bx = cs >= 0 ? (spine.x + (rPt.x - spine.x) * cs) : (spine.x + (lPt.x - spine.x) * (-cs));
      var by = cs >= 0 ? (spine.y + (rPt.y - spine.y) * cs) : (spine.y + (lPt.y - spine.y) * (-cs));
      var pageSpan = Math.hypot(rPt.x - spine.x, rPt.y - spine.y);
      var ripple = breezePhase ? (Math.sin(breezePhase * 2.1 + v * 2.5 - u * 1.9) * 1.2 * sn * u) : 0;
      var lift = Math.max(0, sn * pageSpan * (0.52 + 0.05 * Math.sin(u * Math.PI)) + ripple);
      return { x: bx + UP_X * lift, y: by + UP_Y * lift, gx: bx, gy: by, lift: lift, pe: pe };
    }
    function renderFlatSpread_(c, sp) {
      var t = spreadTex[sp];
      if (!t) return;
      sciDrawRectToQuad_(c, t.L, LT, ST, SB, LB, 5, 5);
      sciDrawRectToQuad_(c, t.R, ST, RT, RB, SB, 5, 5);
    }
    function renderTurn_(c, leftSp, rightSp, frontTex, backTex, p, breezePhase) {
      var tL = spreadTex[leftSp], tR = spreadTex[rightSp];
      if (!tL || !tR || !frontTex || !backTex) return;
      if (p <= 0.0005) {
        sciDrawRectToQuad_(c, tL.L, LT, ST, SB, LB, 5, 5);
        sciDrawRectToQuad_(c, frontTex, ST, RT, RB, SB, 5, 5);
        return;
      }
      if (p >= 0.9995) {
        sciDrawRectToQuad_(c, backTex, LT, ST, SB, LB, 5, 5);
        sciDrawRectToQuad_(c, tR.R, ST, RT, RB, SB, 5, 5);
        return;
      }
      sciDrawRectToQuad_(c, tL.L, LT, ST, SB, LB, 5, 5);
      sciDrawRectToQuad_(c, tR.R, ST, RT, RB, SB, 5, 5);

      var sinP = Math.sin(Math.PI * p);
      var COLS = 22, ROWS = 6;
      var grid = [];
      for (var j = 0; j <= ROWS; j++) {
        var row = [], v = j / ROWS;
        for (var i = 0; i <= COLS; i++) row.push(pageCurvePt_(i / COLS, v, p, breezePhase));
        grid.push(row);
      }

      var shX = 0.24, shY = 0.20, maxLift = 0;
      for (var j0 = 0; j0 <= ROWS; j0++) if (grid[j0][COLS].lift > maxLift) maxLift = grid[j0][COLS].lift;
      if (maxLift > 1.2) {
        var shAlpha = Math.min(0.18, (maxLift / 108) * 0.16 * (0.45 + 0.55 * sinP));
        c.save();
        c.beginPath();
        c.moveTo(LT.x, LT.y); c.lineTo(ST.x, ST.y); c.lineTo(RT.x, RT.y);
        c.lineTo(RB.x, RB.y); c.lineTo(SB.x, SB.y); c.lineTo(LB.x, LB.y);
        c.closePath();
        c.clip();
        if ("filter" in c) c.filter = "blur(8px)";
        c.beginPath();
        for (var i1 = 0; i1 <= COLS; i1++) {
          var pt = grid[0][i1];
          if (i1 === 0) c.moveTo(pt.gx + pt.lift * shX, pt.gy + pt.lift * shY);
          else c.lineTo(pt.gx + pt.lift * shX, pt.gy + pt.lift * shY);
        }
        for (var j1 = 1; j1 <= ROWS; j1++) { var pt2 = grid[j1][COLS]; c.lineTo(pt2.gx + pt2.lift * shX, pt2.gy + pt2.lift * shY); }
        for (var i2 = COLS - 1; i2 >= 0; i2--) { var pt3 = grid[ROWS][i2]; c.lineTo(pt3.gx + pt3.lift * shX, pt3.gy + pt3.lift * shY); }
        for (var j2 = ROWS - 1; j2 >= 0; j2--) { var pt4 = grid[j2][0]; c.lineTo(pt4.gx + pt4.lift * shX, pt4.gy + pt4.lift * shY); }
        c.closePath();
        c.fillStyle = "rgba(42, 33, 24, " + shAlpha.toFixed(3) + ")";
        c.fill();
        if ("filter" in c) c.filter = "none";
        c.restore();
      }

      var cells = [];
      for (var ci = 0; ci < COLS; ci++) {
        for (var cj = 0; cj < ROWS; cj++) {
          var p00 = grid[cj][ci], p10 = grid[cj][ci + 1], p11 = grid[cj + 1][ci + 1], p01 = grid[cj + 1][ci];
          var area = (p10.x - p00.x) * (p01.y - p00.y) - (p10.y - p00.y) * (p01.x - p00.x);
          var avgPe = (p00.pe + p10.pe + p11.pe + p01.pe) * 0.25;
          var avgLift = (p00.lift + p10.lift + p11.lift + p01.lift) * 0.25;
          var isFront = Math.abs(area) > 0.08 ? (area > 0) : (avgPe <= 0.5);
          cells.push({ i: ci, j: cj, lift: avgLift, isFront: isFront });
        }
      }
      cells.sort(function (a, b) { return a.lift - b.lift; });

      for (var k = 0; k < cells.length; k++) {
        var cell = cells[k], ii = cell.i, jj = cell.j, fr = cell.isFront;
        var u0 = ii / COLS, u1 = (ii + 1) / COLS, v0 = jj / ROWS, v1 = (jj + 1) / ROWS;
        var q00 = grid[jj][ii], q10 = grid[jj][ii + 1], q11 = grid[jj + 1][ii + 1], q01 = grid[jj + 1][ii];
        var tex = fr ? frontTex : backTex;
        var su0 = (fr ? u0 : (1 - u0)) * TEX_W, su1 = (fr ? u1 : (1 - u1)) * TEX_W;
        var sv0 = v0 * TEX_H, sv1 = v1 * TEX_H;
        sciDrawTexTri_(c, tex, su0, sv0, su1, sv0, su1, sv1, q00.x, q00.y, q10.x, q10.y, q11.x, q11.y);
        sciDrawTexTri_(c, tex, su0, sv0, su1, sv1, su0, sv1, q00.x, q00.y, q11.x, q11.y, q01.x, q01.y);
      }

      var shadeSide_ = function (wantFront) {
        var count = 0;
        c.save();
        c.beginPath();
        for (var sk = 0; sk < cells.length; sk++) {
          var sc = cells[sk];
          if (sc.isFront !== wantFront) continue;
          var a0 = grid[sc.j][sc.i], a1 = grid[sc.j][sc.i + 1], a2 = grid[sc.j + 1][sc.i + 1], a3 = grid[sc.j + 1][sc.i];
          var cx = (a0.x + a1.x + a2.x + a3.x) * 0.25, cy = (a0.y + a1.y + a2.y + a3.y) * 0.25;
          var ex = function (pt) { var dx = pt.x - cx, dy = pt.y - cy, d = Math.hypot(dx, dy) || 1; return [pt.x + (dx / d) * 0.45, pt.y + (dy / d) * 0.45]; };
          var e0 = ex(a0), e1 = ex(a1), e2 = ex(a2), e3 = ex(a3);
          c.moveTo(e0[0], e0[1]); c.lineTo(e1[0], e1[1]); c.lineTo(e2[0], e2[1]); c.lineTo(e3[0], e3[1]); c.closePath();
          count += 1;
        }
        if (count > 0) {
          var midRow = Math.floor(ROWS / 2);
          var gStart = grid[midRow][0], gEnd = grid[midRow][COLS];
          var sg = c.createLinearGradient(gStart.x, gStart.y, gEnd.x, gEnd.y);
          var lf = Math.min(1, maxLift / 65) * sinP;
          if (wantFront) {
            sg.addColorStop(0, "rgba(44, 35, 26, " + (0.09 * lf).toFixed(3) + ")");
            sg.addColorStop(0.35, "rgba(44, 35, 26, 0)");
            sg.addColorStop(0.76, "rgba(255, 253, 244, " + (0.10 * lf).toFixed(3) + ")");
            sg.addColorStop(1, "rgba(62, 50, 38, " + (0.06 * lf).toFixed(3) + ")");
          } else {
            sg.addColorStop(0, "rgba(48, 39, 29, " + (0.11 * lf).toFixed(3) + ")");
            sg.addColorStop(0.42, "rgba(255, 252, 242, " + (0.08 * lf).toFixed(3) + ")");
            sg.addColorStop(0.84, "rgba(48, 39, 29, " + (0.05 * lf).toFixed(3) + ")");
            sg.addColorStop(1, "rgba(255, 253, 246, " + (0.12 * lf).toFixed(3) + ")");
          }
          c.fillStyle = sg;
          c.fill();
        }
        c.restore();
      };
      shadeSide_(true);
      shadeSide_(false);

      var strokeEdge_ = function (pts) {
        c.save();
        c.lineCap = "round"; c.lineJoin = "round";
        for (var idx = 0; idx < pts.length - 1; idx++) {
          var pa = pts[idx], pb = pts[idx + 1], sl = (pa.lift + pb.lift) * 0.5;
          if (sl < 1.2) continue;
          var vis = Math.min(1, (sl - 1.2) / 14);
          c.strokeStyle = "rgba(76, 62, 46, " + (0.28 * vis).toFixed(3) + ")";
          c.lineWidth = 1.35;
          c.beginPath(); c.moveTo(pa.x + 0.5, pa.y + 0.8); c.lineTo(pb.x + 0.5, pb.y + 0.8); c.stroke();
          c.strokeStyle = "rgba(255, 253, 246, " + (0.55 * vis).toFixed(3) + ")";
          c.lineWidth = 0.95;
          c.beginPath(); c.moveTo(pa.x, pa.y); c.lineTo(pb.x, pb.y); c.stroke();
        }
        c.restore();
      };
      var rPts = [], bPts = [];
      for (var rj = 0; rj <= ROWS; rj++) rPts.push(grid[rj][COLS]);
      for (var bi = 0; bi <= COLS; bi++) bPts.push(grid[ROWS][bi]);
      strokeEdge_(rPts);
      strokeEdge_(bPts);
    }

    function drawCurtainBreeze_(c, tSec, gust) {
      if (!curtainTex) return;
      var cols = 10, rows = 8, tw = curtainTex.width, th = curtainTex.height;
      var amp = 0.52 + gust * 0.92;
      var pts = [];
      for (var j = 0; j <= rows; j++) {
        var row = [], v = j / rows;
        for (var i = 0; i <= cols; i++) {
          var u = i / cols;
          var base = sciBilerp_(CURT_QUAD[0], CURT_QUAD[1], CURT_QUAD[2], CURT_QUAD[3], u, v);
          var envX = Math.sin(Math.PI * u);
          var envY = Math.pow(Math.sin(Math.PI * v), 1.15) * (0.25 + 0.75 * v);
          var env = envX * envY;
          if (env < 0.001) {
            row.push(base);
          } else {
            var w1 = Math.sin(tSec * 1.04 - u * 4.0 + v * 1.4);
            var w2 = Math.sin(tSec * 1.70 - u * 6.0 + v * 1.9);
            var dx = (w1 * 3.8 + w2 * 1.35 + gust * 2.2) * env * amp;
            var dy = (Math.cos(tSec * 0.88 - u * 3.2) * 1.5 - gust * 1.35) * env * amp;
            row.push({ x: base.x + dx, y: base.y + dy });
          }
        }
        pts.push(row);
      }
      for (var j1 = 0; j1 < rows; j1++) {
        var sv0 = (j1 / rows) * th, sv1 = ((j1 + 1) / rows) * th;
        for (var i1 = 0; i1 < cols; i1++) {
          var su0 = (i1 / cols) * tw, su1 = ((i1 + 1) / cols) * tw;
          var p00 = pts[j1][i1], p10 = pts[j1][i1 + 1], p11 = pts[j1 + 1][i1 + 1], p01 = pts[j1 + 1][i1];
          sciDrawTexTri_(c, curtainTex, su0, sv0, su1, sv0, su1, sv1, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
          sciDrawTexTri_(c, curtainTex, su0, sv0, su1, sv1, su0, sv1, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
        }
      }
      c.save();
      c.beginPath();
      c.moveTo(CURT_QUAD[0].x, CURT_QUAD[0].y); c.lineTo(CURT_QUAD[1].x, CURT_QUAD[1].y);
      c.lineTo(CURT_QUAD[2].x, CURT_QUAD[2].y); c.lineTo(CURT_QUAD[3].x, CURT_QUAD[3].y);
      c.closePath();
      c.clip();
      var sheenX = 235 + Math.sin(tSec * 0.76) * 58 + gust * 22;
      var foldGrad = c.createLinearGradient(sheenX - 105, 0, sheenX + 105, 340);
      foldGrad.addColorStop(0, "rgba(255, 253, 245, 0)");
      foldGrad.addColorStop(0.45, "rgba(255, 253, 245, " + (0.07 + gust * 0.06).toFixed(3) + ")");
      foldGrad.addColorStop(0.75, "rgba(218, 210, 195, " + (0.035 + gust * 0.025).toFixed(3) + ")");
      foldGrad.addColorStop(1, "rgba(255, 253, 245, 0)");
      c.fillStyle = foldGrad;
      c.fillRect(92, 0, 316, 516);
      c.restore();
    }

    function drawLightPhysicsAmbience_(c, tSec, gust) {
      c.save();
      c.globalCompositeOperation = "screen";
      // 1) 창가 햇살 드리프트
      var driftX = Math.sin(tSec * 0.62) * 18 + gust * 10;
      var driftY = Math.cos(tSec * 0.46) * 8;
      c.save();
      c.translate(295 + driftX, 340 + driftY);
      c.rotate(0.42);
      c.scale(1.45, 0.80);
      var beam1 = c.createRadialGradient(0, 0, 18, 0, 0, 205);
      beam1.addColorStop(0, "rgba(255, 250, 232, " + (0.058 + gust * 0.038).toFixed(3) + ")");
      beam1.addColorStop(0.55, "rgba(255, 251, 238, " + (0.025 + gust * 0.018).toFixed(3) + ")");
      beam1.addColorStop(1, "rgba(255, 248, 228, 0)");
      c.fillStyle = beam1;
      c.beginPath(); c.arc(0, 0, 205, 0, Math.PI * 2); c.fill();
      c.restore();

      // 2) 투명 유리 프리즘 무지개 분산광 + 에메랄드 볼록렌즈 코스틱 호흡
      var ambP = 0.22 + 0.12 * Math.sin(tSec * 0.90) + gust * 0.10;
      var effP = Math.min(1, ambP + prismEnergy * 0.85);
      if (effP > 0.01) {
        var sx = Math.sin(tSec * 0.78) * 5.0;
        var sy = Math.cos(tSec * 0.68) * 2.6;
        // 프리즘 -> 노트 좌측 페이지 무지개 반점 (295,622 & 378,768)
        var gRain = c.createLinearGradient(245 + sx, 605 + sy, 412 + sx, 792 + sy);
        gRain.addColorStop(0, "rgba(255, 255, 255, 0)");
        gRain.addColorStop(0.28, "rgba(251, 146, 60, " + (0.18 * effP).toFixed(3) + ")");
        gRain.addColorStop(0.50, "rgba(253, 224, 71, " + (0.20 * effP).toFixed(3) + ")");
        gRain.addColorStop(0.72, "rgba(56, 189, 248, " + (0.20 * effP).toFixed(3) + ")");
        gRain.addColorStop(1, "rgba(167, 139, 250, 0)");
        c.fillStyle = gRain;
        c.beginPath(); c.ellipse(330 + sx, 695 + sy, 108, 34, 0.82, 0, Math.PI * 2); c.fill();

        // 자수정 볼록렌즈 중심 굴절광 (404, 526)
        var gEm = c.createRadialGradient(402 + sx * 0.8, 522 + sy, 6, 404 + sx * 0.8, 532 + sy, 98);
        gEm.addColorStop(0, "rgba(196, 178, 245, " + (0.32 * effP).toFixed(3) + ")");
        gEm.addColorStop(0.48, "rgba(241, 235, 255, " + (0.16 * effP).toFixed(3) + ")");
        gEm.addColorStop(1, "rgba(109, 86, 164, 0)");
        c.fillStyle = gEm;
        c.beginPath(); c.ellipse(404 + sx * 0.8, 530 + sy, 94, 54, 0, 0, Math.PI * 2); c.fill();
      }

      // 3) 황동 자이로스코프 미세 금속 광택 (575, 514)
      var ambG = 0.16 + 0.10 * Math.sin(tSec * 0.82 + 1.2);
      var effG = Math.min(1, ambG + gyroEnergy * 0.85);
      if (effG > 0.01) {
        var gx = 572 + Math.cos(tSec * 1.15) * 14;
        var gy = 510 + Math.sin(tSec * 1.15) * 10;
        var gGyro = c.createRadialGradient(gx, gy, 2, gx, gy, 56);
        gGyro.addColorStop(0, "rgba(255, 246, 212, " + (0.26 * effG).toFixed(3) + ")");
        gGyro.addColorStop(0.55, "rgba(245, 208, 132, " + (0.12 * effG).toFixed(3) + ")");
        gGyro.addColorStop(1, "rgba(245, 208, 132, 0)");
        c.fillStyle = gGyro;
        c.beginPath(); c.arc(gx, gy, 56, 0, Math.PI * 2); c.fill();
      }

      // 4) 오후 햇살 속 미세 먼지 입자
      for (var m = 0; m < sunMotes.length; m++) {
        var mt = sunMotes[m];
        var x = mt.bx + Math.sin(tSec * mt.spd + mt.ph) * mt.vx + gust * 7;
        var y = mt.by + Math.cos(tSec * (mt.spd * 0.82) + mt.ph * 1.3) * mt.vy;
        var al = mt.a * (0.55 + 0.45 * Math.sin(tSec * 0.95 + mt.ph * 2.1)) * (0.75 + gust * 0.45);
        c.fillStyle = "rgba(255, 250, 232, " + al.toFixed(3) + ")";
        c.beginPath(); c.arc(x, y, mt.r, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    function drawDarkPhysicsAmbience_(c, tSec) {
      c.save();
      c.globalCompositeOperation = "screen";
      var ambP = 0.28 + 0.14 * Math.sin(tSec * 0.90);
      var effP = Math.min(1, ambP + prismEnergy * 0.82);
      var ambG = 0.22 + 0.14 * Math.sin(tSec * 0.78 + 1.1);
      var effG = Math.min(1, ambG + gyroEnergy * 0.82);
      var px = Math.sin(tSec * 0.78) * 6.0;
      var py = Math.cos(tSec * 0.62) * 3.2;

      var gAmethyst = c.createRadialGradient(246 + px, 648 + py, 6, 215 + px, 725 + py, 145);
      gAmethyst.addColorStop(0, "rgba(196, 178, 245, " + (0.28 * effP).toFixed(3) + ")");
      gAmethyst.addColorStop(0.48, "rgba(169, 148, 230, " + (0.16 * effP).toFixed(3) + ")");
      gAmethyst.addColorStop(1, "rgba(109, 86, 164, 0)");
      c.fillStyle = gAmethyst;
      c.beginPath(); c.ellipse(215 + px, 725 + py, 136, 56, -0.58, 0, Math.PI * 2); c.fill();

      var gLens = c.createRadialGradient(382 - px * 0.6, 712 + py, 8, 376, 712, 106);
      gLens.addColorStop(0, "rgba(237, 231, 255, " + (0.22 * effP).toFixed(3) + ")");
      gLens.addColorStop(0.55, "rgba(169, 148, 230, " + (0.11 * effP).toFixed(3) + ")");
      gLens.addColorStop(1, "rgba(169, 148, 230, 0)");
      c.fillStyle = gLens;
      c.beginPath(); c.ellipse(376, 712, 102, 50, 0.04, 0, Math.PI * 2); c.fill();

      var gx = 508 + Math.cos(tSec * 0.85) * 18;
      var gy = 602 + Math.sin(tSec * 0.85) * 14;
      var gGyro = c.createRadialGradient(gx, gy, 2, gx, gy, 72);
      gGyro.addColorStop(0, "rgba(253, 230, 168, " + (0.24 * effG).toFixed(3) + ")");
      gGyro.addColorStop(0.55, "rgba(217, 178, 92, " + (0.10 * effG).toFixed(3) + ")");
      gGyro.addColorStop(1, "rgba(217, 178, 92, 0)");
      c.fillStyle = gGyro;
      c.beginPath(); c.arc(gx, gy, 72, 0, Math.PI * 2); c.fill();

      for (var m = 0; m < sunMotes.length; m++) {
        var mt = sunMotes[m];
        var mx = (mt.bx * 0.85 + 36) + Math.sin(tSec * mt.spd + mt.ph) * mt.vx;
        var my = (mt.by * 0.68 + 380) + Math.cos(tSec * mt.spd * 0.84 + mt.ph) * mt.vy;
        var al = mt.a * (0.48 + 0.52 * Math.sin(tSec * 0.92 + mt.ph * 1.9));
        c.fillStyle = "rgba(232, 224, 250, " + al.toFixed(3) + ")";
        c.beginPath(); c.arc(mx, my, mt.r, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    function gustAt_(t) {
      var w1 = 0.5 + 0.5 * Math.sin(t * 0.37 - 0.5);
      var w2 = 0.5 + 0.5 * Math.sin(t * 0.60 + 1.1);
      var w3 = 0.5 + 0.5 * Math.sin(t * 0.97 + 2.4);
      return Math.pow(w1 * 0.50 + w2 * 0.32 + w3 * 0.18, 2.05);
    }

    function drawFrame_(now) {
      rafId = 0;
      if (startEpoch === null) startEpoch = now;
      var dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;
      var tSec = Math.max(0, (now - startEpoch) / 1000);

      var loginVisible = !!(stage.offsetParent !== null && isStageVisible);
      if (!loginVisible) { lastTs = 0; return; }

      var sz = resizeCanvas_();
      var dpr = sz.dpr, m = sz.m;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      var stiff = 98, damp = 16.5;
      var effHoverTarget = anim ? 0 : hoverTarget;
      hoverVel += ((effHoverTarget - hoverCur) * stiff - hoverVel * damp) * dt;
      hoverCur += hoverVel * dt;
      if (Math.abs(effHoverTarget - hoverCur) < 0.0004 && Math.abs(hoverVel) < 0.0015) { hoverCur = effHoverTarget; hoverVel = 0; }

      prismEnergy += (prismTarget - prismEnergy) * Math.min(1, dt * 5.6);
      if (prismTarget > 0 && prismEnergy > 0.92) prismTarget = 0;
      if (prismEnergy < 0.003 && prismTarget === 0) prismEnergy = 0;

      gyroEnergy += (gyroTarget - gyroEnergy) * Math.min(1, dt * 5.6);
      if (gyroTarget > 0 && gyroEnergy > 0.92) gyroTarget = 0;
      if (gyroEnergy < 0.003 && gyroTarget === 0) gyroEnergy = 0;

      ctx.setTransform(dpr * m.scale, 0, 0, dpr * m.scale, dpr * m.ox, dpr * m.oy);

      var ambOff = isSciAmbientOff_();
      if (isDark_()) {
        if (darkSheetAnim < 1) {
          var rawD = Math.max(0, Math.min(1, (now - darkSheetStart) / 360));
          darkSheetAnim = 1 - Math.pow(1 - rawD, 3);
        }
        if (darkSheetAnim < 0.999) {
          drawParentDarkBlueprint_(ctx, prevDarkSpread, 1 - darkSheetAnim);
          drawParentDarkBlueprint_(ctx, curSpread, darkSheetAnim);
        } else {
          drawParentDarkBlueprint_(ctx, curSpread, 1);
        }
        if (!ambOff) drawDarkPhysicsAmbience_(ctx, tSec);
      } else {
        var curtGust = ambOff ? 0 : gustAt_(tSec);
        var bookGust = ambOff ? 0 : gustAt_(tSec - 0.24);
        var flutter = 0.5 + 0.5 * Math.sin(tSec * 1.92 + Math.sin(tSec * 0.68) * 0.75);
        var breezeLift = ambOff ? 0 : (0.006 + bookGust * (0.018 + 0.020 * flutter));

        if (!ambOff && canvasReady) {
          drawCurtainBreeze_(ctx, tSec, curtGust);
        }
        if (canvasReady) {
          if (anim) {
            if (anim.startAt === null) anim.startAt = now;
            var raw = Math.max(0, Math.min(1, (now - anim.startAt) / anim.dur));
            var sineEase = 0.5 - 0.5 * Math.cos(Math.PI * raw);
            var cubicEase = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
            var eased = sineEase * 0.55 + cubicEase * 0.45;
            var startP = anim.startP || 0;
            if (anim.dir >= 0) {
              var curP = startP + (1 - startP) * eased;
              lastVisualLift = curP;
              renderTurn_(ctx, anim.fromSp, anim.toSp, spreadTex[anim.fromSp].R, spreadTex[anim.toSp].L, curP, tSec);
            } else {
              var curP2 = (1 - startP) * (1 - eased);
              lastVisualLift = curP2;
              renderTurn_(ctx, anim.toSp, anim.fromSp, spreadTex[anim.toSp].R, spreadTex[anim.fromSp].L, curP2, tSec);
            }
            if (raw >= 1) {
              curSpread = anim.toSp;
              anim = null;
              turnEndAt = now;
              lastVisualLift = 0;
              renderFlatSpread_(ctx, curSpread);
              if (queuedTurn !== null) {
                var qt = queuedTurn;
                queuedTurn = null;
                if (qt.nextSp !== curSpread) startTurnNow_(curSpread, qt.nextSp, qt.dir, 0);
              }
            }
          } else {
            var postFade = Math.max(0, Math.min(1, (now - turnEndAt) / 950));
            var smFade = postFade * postFade * (3 - 2 * postFade);
            var idleLift = ambOff ? 0 : (breezeLift * smFade);
            var combinedLift = Math.max(hoverCur, idleLift);
            lastVisualLift = combinedLift;
            if (combinedLift > 0.002) {
              var nextSp = (curSpread + 1) % 3;
              renderTurn_(ctx, curSpread, nextSp, spreadTex[curSpread].R, spreadTex[nextSp].L, combinedLift, tSec);
            } else {
              renderFlatSpread_(ctx, curSpread);
            }
          }
        }
        if (!ambOff && canvasReady) {
          drawLightPhysicsAmbience_(ctx, tSec, curtGust);
        }
      }

      var keep = loginVisible && (!ambOff || Boolean(anim) || darkSheetAnim < 0.999 || Math.abs(hoverCur - effHoverTarget) > 0.0005 || prismEnergy > 0.004 || gyroEnergy > 0.004);
      if (keep) rafId = requestAnimationFrame(drawFrame_);
      else lastTs = 0;
    }

    function kick_() {
      syncThemeMode_();
      if (!rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(drawFrame_);
      }
    }
    window.__sciKickLoginAtelier = kick_;

    sciMotionPauseListeners_.push(function (pausedNow) {
      if (pausedNow) {
        hoverTarget = 0; hoverCur = 0; hoverVel = 0;
        prismTarget = 0; prismEnergy = 0;
        gyroTarget = 0; gyroEnergy = 0;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        kick_(); // 1회 정지 프레임 렌더 후 자동 정지
      } else if (isStageVisible) {
        kick_();
      }
    });

    function syncDots_(sp) {
      stage.setAttribute("data-spread", String(sp));
      dots.forEach(function (d) {
        var isAct = Number(d.getAttribute("data-at-spread")) === sp;
        d.classList.toggle("active", isAct);
        d.setAttribute("aria-selected", isAct ? "true" : "false");
      });
    }
    function startTurnNow_(fromSp, nextSp, dir, startLift) {
      var safeStartP = (dir >= 0 && startLift > 0.003 && startLift < 0.24) ? startLift : 0;
      anim = {
        fromSp: fromSp,
        toSp: nextSp,
        dir: dir,
        startP: safeStartP,
        startAt: null,
        dur: Math.round(1040 * (1 - safeStartP * 0.55))
      };
      kick_();
    }
    function turnToSpread_(targetIdx, forcedDir) {
      var nextSp = ((targetIdx % 3) + 3) % 3;
      if (isDark_()) {
        if (anim || queuedTurn) {
          curSpread = queuedTurn ? queuedTurn.nextSp : anim.toSp;
          anim = null;
          queuedTurn = null;
          lastVisualLift = 0;
        }
        if (curSpread === nextSp) {
          syncDots_(nextSp);
          if (!isSciAmbientOff_()) { prismTarget = 0.85; gyroTarget = 0.75; kick_(); }
          return;
        }
        prevDarkSpread = curSpread;
        curSpread = nextSp;
        syncDots_(nextSp);
        if (isSciAmbientOff_()) {
          darkSheetAnim = 1;
        } else {
          darkSheetAnim = 0;
          darkSheetStart = performance.now();
          prismTarget = 0.72;
          gyroTarget = 0.62;
        }
        kick_();
        return;
      }
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      if (logicalCur === nextSp) return;
      syncDots_(nextSp);
      hoverTarget = 0;
      if (isSciAmbientOff_() || !canvasReady) {
        curSpread = nextSp;
        anim = null;
        queuedTurn = null;
        kick_();
        return;
      }
      var dir = typeof forcedDir === "number"
        ? forcedDir
        : ((nextSp === 0 && logicalCur === 2) ? 1 : (nextSp >= logicalCur ? 1 : -1));
      if (anim) {
        queuedTurn = { nextSp: nextSp, dir: dir };
        return;
      }
      startTurnNow_(curSpread, nextSp, dir, lastVisualLift);
    }

    var loadedCnt = 0;
    SPREAD_URLS.forEach(function (url, idx) {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.decoding = "async";
      im.onload = function () {
        try {
          if (idx === 0) {
            curtainTex = sciExtractQuadTex_(im, CURT_QUAD, 308, 460, 10);
          }
          spreadTex[idx] = {
            L: sciExtractQuadTex_(im, [LT, ST, SB, LB], TEX_W, TEX_H, 12),
            R: sciExtractQuadTex_(im, [ST, RT, RB, SB], TEX_W, TEX_H, 12)
          };
        } catch (_) {}
        loadedCnt += 1;
        if (loadedCnt === 3 && spreadTex[0] && spreadTex[1] && spreadTex[2]) {
          try {
            var refL = sampleMarginRgb_(spreadTex[0].L);
            var refR = sampleMarginRgb_(spreadTex[0].R);
            matchExposureToRef_(spreadTex[1].L, refL);
            matchExposureToRef_(spreadTex[1].R, refR);
            matchExposureToRef_(spreadTex[2].L, refL);
            matchExposureToRef_(spreadTex[2].R, refR);
          } catch (_) {}
          applyAllLoginCats_();
          canvasReady = true;
          kick_();
        }
      };
      im.src = url;
    });
    (function preloadLoginInkCats_() {
      /* 로그인 화면 정숙화 정책: 로그인 아틀리에에서는 고양이를 표시하지 않습니다. */
      return;
      var imM = new Image();
      imM.crossOrigin = "anonymous";
      imM.decoding = "async";
      imM.onload = function () {
        catMarginImg = imM;
        catBrassTintCanvas = buildBrassTintCat_(imM);
        if (applyAllLoginCats_() || isDark_()) kick_();
      };
      imM.src = "/assets/art/sci-cat-ink-margin.webp?v=548345aa";
      var imS = new Image();
      imS.crossOrigin = "anonymous";
      imS.decoding = "async";
      imS.onload = function () {
        catStampImg = imS;
        if (applyAllLoginCats_()) kick_();
      };
      imS.src = "/assets/art/sci-cat-ink-stamp.webp?v=e4acb62e";
    })();

    if (bookBtn) {
      bookBtn.addEventListener("pointerenter", function (ev) { if (!isSciAmbientOff_() && ev.pointerType !== "touch") { hoverTarget = 0.135; kick_(); } });
      bookBtn.addEventListener("pointerleave", function () { hoverTarget = 0; if (!isSciAmbientOff_()) kick_(); });
      bookBtn.addEventListener("click", function () {
        var cur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
        turnToSpread_(cur + 1, 1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("pointerenter", function (ev) { if (!isSciAmbientOff_() && ev.pointerType !== "touch") { hoverTarget = 0.11; kick_(); } });
      nextBtn.addEventListener("pointerleave", function () { hoverTarget = 0; if (!isSciAmbientOff_()) kick_(); });
      nextBtn.addEventListener("click", function () {
        var cur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
        turnToSpread_(cur + 1, 1);
      });
    }
    dots.forEach(function (d) {
      d.addEventListener("click", function () {
        turnToSpread_(parseInt(d.getAttribute("data-at-spread"), 10) || 0);
      });
    });
    if (prismBtn) {
      prismBtn.addEventListener("pointerenter", function (ev) { if (!isSciAmbientOff_() && ev.pointerType !== "touch") { prismTarget = 0.72; kick_(); } });
      prismBtn.addEventListener("click", function () { if (!isSciAmbientOff_()) { prismTarget = 1.0; kick_(); } });
    }
    if (gyroBtn) {
      gyroBtn.addEventListener("pointerenter", function (ev) { if (!isSciAmbientOff_() && ev.pointerType !== "touch") { gyroTarget = 0.75; kick_(); } });
      gyroBtn.addEventListener("click", function () {
        if (!isSciAmbientOff_()) gyroTarget = 1.0;
        var cur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
        turnToSpread_(cur === 1 ? 2 : 1);
      });
    }

    [{ id: "sName", sp: 0 }, { id: "sErp", sp: 1 }, { id: "sKey", sp: 2 }].forEach(function (item) {
      var inp = document.getElementById(item.id);
      if (inp) {
        inp.addEventListener("focus", function () {
          var cur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
          if (cur !== item.sp) turnToSpread_(item.sp);
        });
      }
    });

    document.addEventListener("visibilitychange", function () {
      isStageVisible = !document.hidden;
      if (isStageVisible && !isSciAmbientOff_()) kick_();
    });
    if (typeof IntersectionObserver !== "undefined") {
      try {
        var io = new IntersectionObserver(function (entries) {
          isStageVisible = Boolean(entries && entries[0] && entries[0].isIntersecting);
          if (isStageVisible && !isSciAmbientOff_()) kick_();
        }, { threshold: 0.05 });
        io.observe(stage);
      } catch (_) {}
    }
    try {
      var themeMo = new MutationObserver(function () { syncThemeMode_(); kick_(); });
      themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sci-theme"] });
    } catch (_) {}
    window.addEventListener("resize", kick_, { passive: true });
    syncThemeMode_();
    kick_();
  }

  // =========================================================================
  // 학부모 홈 히어로 60fps 실사 3D 오픈 물리 노트 책장 넘김 & 자연 미풍 엔진
  // =========================================================================
  var setSciHomeMenuMode_ = function () {};
  function bindSciHomeHero_() {
    var hero = document.getElementById("sciHomeHero");
    var sceneBox = document.getElementById("sciHomeSceneBox");
    var dCanvas = document.getElementById("sciHomeDraftCanvas");
    var capEl = document.getElementById("sciHomeDraftCaption");
    var capTxt = document.getElementById("sciHomeDraftCaptionTxt");
    var bookBtn = document.getElementById("sciHomeBookBtn");
    if (!hero || !sceneBox || !dCanvas || hero._sciHeroBound) return;
    hero._sciHeroBound = true;
    var ctx = dCanvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) {}

    var SRC_W = 1024, SRC_H = 656;
    var TEX_W = 420, TEX_H = 610;
    var LT = { x: 372, y: 144 }, ST = { x: 608, y: 178 }, RT = { x: 836, y: 212 };
    var LB = { x: 320, y: 488 }, SB = { x: 557, y: 526 }, RB = { x: 784, y: 562 };
    var UP_X = -0.14, UP_Y = -0.58;
    var RIB_QUAD = [
      { x: 534, y: 533 },
      { x: 584, y: 540 },
      { x: 576, y: 636 },
      { x: 522, y: 628 }
    ];

    var MODES = {
      rest:       { sp: 0, caption: "" },
      attendance: { sp: 1, caption: "출결 리듬 · 결석 보강 영상" },
      report:     { sp: 2, caption: "실력 추이 · 단원·문항 성적 분석" },
      notes:      { sp: 3, caption: "핵심 개념 · 물리 공식 요약 노트" },
      roadmap:    { sp: 4, caption: "이수 체계 · 12주 물리 커리큘럼" }
    };
    var SP_CAPTIONS = ["", MODES.attendance.caption, MODES.report.caption, MODES.notes.caption, MODES.roadmap.caption];

    function drawFlatAffine_(c, texCanvas, q00, q10, q11, q01) {
      var tw = texCanvas.width, th = texCanvas.height;
      var m11 = (q10.x - q00.x) / tw, m12 = (q10.y - q00.y) / tw;
      var m21 = (q01.x - q00.x) / th, m22 = (q01.y - q00.y) / th;
      c.save();
      c.beginPath();
      c.moveTo(q00.x, q00.y); c.lineTo(q10.x, q10.y); c.lineTo(q11.x, q11.y); c.lineTo(q01.x, q01.y);
      c.closePath();
      c.clip();
      c.transform(m11, m12, m21, m22, q00.x, q00.y);
      c.drawImage(texCanvas, 0, 0);
      c.restore();
    }
    var isSciHomeDark_ = function () {
      return document.documentElement.getAttribute("data-sci-theme") === "dark";
    };
    var sciHomeIsDark = isSciHomeDark_();
    function composePage_(basePaper, drawFn) {
      var oc = document.createElement("canvas");
      oc.width = TEX_W; oc.height = TEX_H;
      var c = oc.getContext("2d");
      c.drawImage(basePaper, 0, 0);
      c.save();
      c.globalCompositeOperation = sciHomeIsDark ? "source-over" : "multiply";
      c.lineCap = "round";
      c.lineJoin = "round";
      drawFn(c, TEX_W, TEX_H);
      c.restore();
      return oc;
    }
    function drawHeader_(c, w, isRight) {
      c.strokeStyle = sciHomeIsDark ? "rgba(232, 228, 214, 0.24)" : "rgba(38, 50, 62, 0.24)";
      c.lineWidth = 3.0;
      c.beginPath(); c.moveTo(46, 72); c.lineTo(w - 46, 72); c.stroke();
      c.fillStyle = sciHomeIsDark ? "rgba(169, 148, 230, 0.90)" : "rgba(109, 86, 164, 0.82)";
      c.beginPath(); c.arc(isRight ? (w - 54) : 54, 50, 5.5, 0, Math.PI * 2); c.fill();
      c.strokeStyle = sciHomeIsDark ? "rgba(232, 228, 214, 0.52)" : "rgba(38, 50, 62, 0.44)";
      c.lineWidth = 4.4;
      c.beginPath();
      if (isRight) { c.moveTo(w - 72, 50); c.lineTo(w - 168, 50); }
      else { c.moveTo(72, 50); c.lineTo(176, 50); }
      c.stroke();
    }
    function buildPhysicsSpreads_(baseL, baseR) {
      var ink = sciHomeIsDark ? "rgba(236, 232, 218, 0.78)" : "rgba(34, 44, 54, 0.64)";
      var inkSoft = sciHomeIsDark ? "rgba(236, 232, 218, 0.30)" : "rgba(42, 54, 66, 0.30)";
      var tl = sciHomeIsDark ? "rgba(169, 148, 230, 0.90)" : "rgba(109, 86, 164, 0.84)";
      var tlSoft = sciHomeIsDark ? "rgba(169, 148, 230, 0.22)" : "rgba(109, 86, 164, 0.17)";
      var tlMid = sciHomeIsDark ? "rgba(207, 161, 90, 0.58)" : "rgba(109, 86, 164, 0.38)";

      // Spread 0: 기본 펼침 (프리즘 광학 굴절[스넬 법칙 준수] + 조화 진동·단진자)
      var s0L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        c.strokeStyle = ink; c.lineWidth = 3.8;
        c.beginPath(); c.moveTo(210, 174); c.lineTo(106, 396); c.lineTo(314, 396); c.closePath(); c.stroke();
        // 좌측 입사광선(우상향 입사) -> 프리즘 내부에서 밑면 방향으로 굴절 -> 출사면에서 추가 하향 분산(스넬의 법칙)
        c.strokeStyle = inkSoft; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(52, 330); c.lineTo(154, 294); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 3.5;
        c.beginPath();
        c.moveTo(154, 294); c.lineTo(259, 296); c.lineTo(364, 308);
        c.moveTo(154, 294); c.lineTo(265, 308); c.lineTo(364, 340);
        c.moveTo(154, 294); c.lineTo(271, 320); c.lineTo(364, 374);
        c.stroke();
        c.fillStyle = tl;
        c.beginPath(); c.arc(154, 294, 5.2, 0, Math.PI * 2); c.fill();
      });
      var s0R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        // 상단 단진자 호
        c.strokeStyle = inkSoft; c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(135, 132); c.lineTo(285, 132); c.stroke();
        c.beginPath(); c.arc(210, 132, 136, Math.PI * 0.28, Math.PI * 0.72); c.stroke();
        c.strokeStyle = ink; c.lineWidth = 3.6;
        c.beginPath(); c.moveTo(210, 132); c.lineTo(148, 254); c.stroke();
        c.fillStyle = tlSoft; c.strokeStyle = tl; c.lineWidth = 3.6;
        c.beginPath(); c.arc(148, 254, 16, 0, Math.PI * 2); c.fill(); c.stroke();
        // 하단 조화 파동
        c.strokeStyle = inkSoft; c.lineWidth = 2.4;
        c.beginPath(); c.moveTo(56, 424); c.lineTo(364, 424); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 4.2;
        c.beginPath();
        for (var i = 0; i <= 60; i++) {
          var t = i / 60;
          var x = 58 + t * 304;
          var y = 424 - Math.sin(t * Math.PI * 2.5) * 62;
          if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
        }
        c.stroke();
      });

      // Spread 1: 출석부 · 결석 보강 영상
      var s1L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        var gx = 54, gy = 116, gw = 312, gh = 388, cols = 5, rows = 6;
        c.strokeStyle = inkSoft; c.lineWidth = 2.6;
        c.strokeRect(gx, gy, gw, gh);
        for (var i = 1; i < cols; i++) { var x = gx + (gw / cols) * i; c.beginPath(); c.moveTo(x, gy); c.lineTo(x, gy + gh); c.stroke(); }
        for (var j = 1; j < rows; j++) { var y = gy + (gh / rows) * j; c.beginPath(); c.moveTo(gx, y); c.lineTo(gx + gw, y); c.stroke(); }
        [[0, 1, 2], [2, 1, 2], [4, 2, 2], [1, 3, 1], [3, 4, 1]].forEach(function (b) {
          var bx = gx + b[0] * (gw / cols) + 6, by = gy + b[1] * (gh / rows) + 6;
          var bw = (gw / cols) - 12, bh = b[2] * (gh / rows) - 12;
          c.fillStyle = tlSoft; c.fillRect(bx, by, bw, bh);
          c.strokeStyle = tl; c.lineWidth = 3.2; c.strokeRect(bx, by, bw, bh);
        });
      });
      var s1R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        var cx = 210, cy = 224, r = 82;
        c.strokeStyle = inkSoft; c.lineWidth = 9;
        c.beginPath(); c.arc(cx, cy, r, Math.PI * 0.78, Math.PI * 2.22); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 9;
        c.beginPath(); c.arc(cx, cy, r, Math.PI * 0.78, Math.PI * 2.02); c.stroke();
        // 영상 재생 삼각형 심볼
        c.fillStyle = tl;
        c.beginPath(); c.moveTo(cx - 12, cy - 18); c.lineTo(cx + 22, cy); c.lineTo(cx - 12, cy + 18); c.closePath(); c.fill();
        for (var k = 0; k < 4; k++) {
          var y = 354 + k * 46;
          c.strokeStyle = tl; c.lineWidth = 4.0;
          c.beginPath(); c.moveTo(62, y); c.lineTo(72, y + 10); c.lineTo(88, y - 9); c.stroke();
          c.strokeStyle = ink; c.lineWidth = 3.4;
          c.beginPath(); c.moveTo(108, y); c.lineTo(k % 2 === 0 ? 338 : 292, y); c.stroke();
        }
      });

      // Spread 2: 과학 성적표 (점수 추이 + 5영역 물리 역량 레이더)
      var s2L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        var ox = 62, oy = 476, axW = 298, axH = 310;
        c.strokeStyle = ink; c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(ox, oy - axH); c.lineTo(ox, oy); c.lineTo(ox + axW, oy); c.stroke();
        c.strokeStyle = inkSoft; c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(ox, oy - 168); c.lineTo(ox + axW, oy - 168); c.stroke();
        var vals = [0.54, 0.66, 0.64, 0.82, 0.94], pts = [];
        vals.forEach(function (v, i) {
          var bx = ox + 22 + i * 56, bh = v * 265;
          c.fillStyle = i === vals.length - 1 ? tlMid : tlSoft;
          c.fillRect(bx, oy - bh, 34, bh);
          c.strokeStyle = i === vals.length - 1 ? tl : ink;
          c.lineWidth = 2.8; c.strokeRect(bx, oy - bh, 34, bh);
          pts.push([bx + 17, oy - bh]);
        });
        c.strokeStyle = tl; c.lineWidth = 4.6;
        c.beginPath();
        pts.forEach(function (p, i) { if (i === 0) c.moveTo(p[0], p[1]); else c.lineTo(p[0], p[1]); });
        c.stroke();
        pts.forEach(function (p) {
          c.fillStyle = "#faf6ec"; c.strokeStyle = tl; c.lineWidth = 3.8;
          c.beginPath(); c.arc(p[0], p[1], 7.5, 0, Math.PI * 2); c.fill(); c.stroke();
        });
      });
      var s2R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        var cx = 210, cy = 326, rMax = 132;
        [0.35, 0.68, 1.0].forEach(function (sc) {
          c.strokeStyle = inkSoft; c.lineWidth = 2.6;
          c.beginPath();
          for (var i = 0; i < 5; i++) {
            var a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
            var x = cx + Math.cos(a) * rMax * sc, y = cy + Math.sin(a) * rMax * sc;
            if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
          }
          c.closePath(); c.stroke();
        });
        for (var i2 = 0; i2 < 5; i2++) {
          var a2 = -Math.PI / 2 + (i2 * Math.PI * 2) / 5;
          c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a2) * rMax, cy + Math.sin(a2) * rMax); c.stroke();
        }
        var scores = [0.90, 0.94, 0.80, 0.86, 0.92];
        c.fillStyle = tlSoft; c.strokeStyle = tl; c.lineWidth = 4.4;
        c.beginPath();
        scores.forEach(function (sc, i) {
          var a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
          var x = cx + Math.cos(a) * rMax * sc, y = cy + Math.sin(a) * rMax * sc;
          if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
        });
        c.closePath(); c.fill(); c.stroke();
      });

      // Spread 3: 강의노트 요약 (빗면 도르래 역학 정밀 도면 + 쌍극자 자기력선 공식 카드)
      var s3L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        // 빗면(64,444)-(296,444)-(296,232) 밀착 물체 + 접선 도르래 + 수직 추
        c.strokeStyle = ink; c.lineWidth = 3.8;
        c.beginPath(); c.moveTo(64, 444); c.lineTo(296, 444); c.lineTo(296, 232); c.closePath(); c.stroke();
        var ang3 = Math.atan2(212, 232);
        var ux3 = Math.cos(ang3), uy3 = -Math.sin(ang3), nx3 = -Math.sin(ang3), ny3 = -Math.cos(ang3);
        var pR3 = 17, pCx3 = 296 + ux3 * 18, pCy3 = 232 + uy3 * 18;
        c.strokeStyle = ink; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(296, 232); c.lineTo(pCx3, pCy3); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 3.8;
        c.beginPath(); c.arc(pCx3, pCy3, pR3, 0, Math.PI * 2); c.stroke();
        var mx3 = 180, my3 = 338;
        c.save();
        c.translate(mx3, my3);
        c.rotate(-ang3);
        c.fillStyle = tlSoft; c.fillRect(-28, -34, 56, 34);
        c.strokeStyle = tl; c.lineWidth = 3.4; c.strokeRect(-28, -34, 56, 34);
        c.restore();
        var stx3 = mx3 + ux3 * 28 + nx3 * 17, sty3 = my3 + uy3 * 28 + ny3 * 17;
        var ptx3 = pCx3 + nx3 * pR3, pty3 = pCy3 + ny3 * pR3;
        var vx3 = pCx3 + pR3;
        c.strokeStyle = ink; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(stx3, sty3); c.lineTo(ptx3, pty3); c.moveTo(vx3, pCy3); c.lineTo(vx3, 330); c.stroke();
        c.fillStyle = tlMid; c.fillRect(vx3 - 18, 330, 36, 44);
        c.strokeStyle = ink; c.lineWidth = 3.0; c.strokeRect(vx3 - 18, 330, 36, 44);
      });
      var s3R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        // 핵심 공식 박스 + N->S 막대자석 쌍극자 자기력선(극면 진출입 정합)
        c.fillStyle = tlSoft; c.strokeStyle = tl; c.lineWidth = 3.2;
        c.fillRect(62, 122, 296, 94); c.strokeRect(62, 122, 296, 94);
        c.strokeStyle = ink; c.lineWidth = 4.2;
        c.beginPath(); c.moveTo(96, 158); c.lineTo(256, 158); c.stroke();
        c.strokeStyle = inkSoft; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(96, 186); c.lineTo(318, 186); c.stroke();
        var cx = 210, cy = 376, hw = 48, hh = 17;
        c.fillStyle = tlSoft; c.fillRect(cx - hw, cy - hh, hw, hh * 2);
        c.strokeStyle = tl; c.lineWidth = 3.4;
        c.strokeRect(cx - hw, cy - hh, hw * 2, hh * 2);
        c.beginPath(); c.moveTo(cx, cy - hh); c.lineTo(cx, cy + hh); c.stroke();
        [[6, 48, 36], [12, 86, 62], [15, 126, 90]].forEach(function (t, idx) {
          c.strokeStyle = idx === 0 ? tl : inkSoft; c.lineWidth = idx === 0 ? 3.0 : 2.6;
          [-1, 1].forEach(function (sgn) {
            c.beginPath();
            c.moveTo(cx - hw, cy + sgn * t[0]);
            c.bezierCurveTo(cx - hw - t[2], cy + sgn * t[1], cx + hw + t[2], cy + sgn * t[1], cx + hw, cy + sgn * t[0]);
            c.stroke();
          });
        });
        c.strokeStyle = inkSoft; c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(cx - hw, cy); c.lineTo(cx - hw - 52, cy); c.moveTo(cx + hw, cy); c.lineTo(cx + hw + 52, cy); c.stroke();
      });

      // Spread 4: 물리학 로드맵 (이수 단계 노드 + 궤도 마일스톤)
      var s4L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        var nodes = [[210, 148], [134, 266], [286, 266], [134, 392], [286, 392], [210, 494]];
        var edges = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5], [1, 2]];
        c.strokeStyle = inkSoft; c.lineWidth = 3.2;
        edges.forEach(function (e) {
          c.beginPath(); c.moveTo(nodes[e[0]][0], nodes[e[0]][1]); c.lineTo(nodes[e[1]][0], nodes[e[1]][1]); c.stroke();
        });
        nodes.forEach(function (n, idx) {
          c.fillStyle = idx < 3 ? tlMid : tlSoft;
          c.strokeStyle = idx < 3 ? tl : ink;
          c.lineWidth = 3.6;
          c.beginPath(); c.arc(n[0], n[1], 24, 0, Math.PI * 2); c.fill(); c.stroke();
        });
      });
      var s4R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        var cx = 210, cy = 324;
        [126, 86, 46].forEach(function (r, idx) {
          c.strokeStyle = idx === 2 ? tl : inkSoft;
          c.lineWidth = idx === 2 ? 4.0 : 2.8;
          c.beginPath(); c.ellipse(cx, cy, r, r * 0.72, -0.28, 0, Math.PI * 2); c.stroke();
        });
        c.fillStyle = tl;
        c.beginPath(); c.arc(cx, cy, 9, 0, Math.PI * 2); c.fill();
        c.fillStyle = ink;
        c.beginPath(); c.arc(cx + 82, cy - 28, 6.5, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(cx - 108, cy + 44, 7.5, 0, Math.PI * 2); c.fill();
      });

      return [
        { L: s0L, R: s0R },
        { L: s1L, R: s1R },
        { L: s2L, R: s2R },
        { L: s3L, R: s3R },
        { L: s4L, R: s4R }
      ];
    }

    var LAG_U = 0.24, LAG_V = 0.14, LAG_MAX = 0.38;
    function pageCurvePt_(u, v, p, breezePhase) {
      var lag = (1 - u) * LAG_U + (1 - v) * LAG_V;
      var pe = (p * (1 + LAG_MAX) - lag);
      if (pe < 0) pe = 0; else if (pe > 1) pe = 1;
      var th = pe * Math.PI;
      var cs = Math.cos(th), sn = Math.sin(th);
      var spine = { x: ST.x + (SB.x - ST.x) * v, y: ST.y + (SB.y - ST.y) * v };
      var rPt = sciBilerp_(ST, RT, RB, SB, u, v);
      var lPt = sciBilerp_(ST, LT, LB, SB, u, v);
      var bx = cs >= 0 ? (spine.x + (rPt.x - spine.x) * cs) : (spine.x + (lPt.x - spine.x) * (-cs));
      var by = cs >= 0 ? (spine.y + (rPt.y - spine.y) * cs) : (spine.y + (lPt.y - spine.y) * (-cs));
      var pageSpan = Math.hypot(rPt.x - spine.x, rPt.y - spine.y);
      var ripple = breezePhase ? (Math.sin(breezePhase * 2.0 + v * 2.4 - u * 1.8) * 1.0 * sn * u) : 0;
      var lift = Math.max(0, sn * pageSpan * (0.42 + 0.04 * Math.sin(u * Math.PI)) + ripple);
      return { x: bx + UP_X * lift, y: by + UP_Y * lift, gx: bx, gy: by, lift: lift, pe: pe };
    }

    var spreads = null, ribbonTex = null, canvasReady = false;
    var curSpread = 0, anim = null, queuedTurn = null, turnEndAt = -9999;
    var lastVisualLift = 0, hoverTarget = 0, hoverCur = 0, hoverVel = 0;
    var rafId = 0, lastTs = 0, startEpoch = null, isStageVisible = true;
    var activeMode = "rest", leaveTimer = 0, manualBrowse = false;

    function renderFlat_(c, sp) {
      var t = spreads && spreads[sp];
      if (!t) return;
      drawFlatAffine_(c, t.L, LT, ST, SB, LB);
      drawFlatAffine_(c, t.R, ST, RT, RB, SB);
    }
    function renderTurn_(c, leftSp, rightSp, frontTex, backTex, p, breezePhase) {
      var tL = spreads[leftSp], tR = spreads[rightSp];
      if (!tL || !tR || !frontTex || !backTex) return;
      if (p <= 0.0005) { drawFlatAffine_(c, tL.L, LT, ST, SB, LB); drawFlatAffine_(c, frontTex, ST, RT, RB, SB); return; }
      if (p >= 0.9995) { drawFlatAffine_(c, backTex, LT, ST, SB, LB); drawFlatAffine_(c, tR.R, ST, RT, RB, SB); return; }
      drawFlatAffine_(c, tL.L, LT, ST, SB, LB);
      drawFlatAffine_(c, tR.R, ST, RT, RB, SB);

      var sinP = Math.sin(Math.PI * p);
      var COLS = 20, ROWS = 6, grid = [];
      for (var j = 0; j <= ROWS; j++) {
        var row = [], v = j / ROWS;
        for (var i = 0; i <= COLS; i++) row.push(pageCurvePt_(i / COLS, v, p, breezePhase));
        grid.push(row);
      }
      var maxLift = 0;
      for (var j0 = 0; j0 <= ROWS; j0++) if (grid[j0][COLS].lift > maxLift) maxLift = grid[j0][COLS].lift;
      if (maxLift > 1.2) {
        var shX = 0.16, shY = 0.22;
        var shAlpha = Math.min(0.16, (maxLift / 96) * 0.14 * (0.45 + 0.55 * sinP));
        c.save();
        c.beginPath();
        c.moveTo(LT.x, LT.y); c.lineTo(ST.x, ST.y); c.lineTo(RT.x, RT.y);
        c.lineTo(RB.x, RB.y); c.lineTo(SB.x, SB.y); c.lineTo(LB.x, LB.y);
        c.closePath(); c.clip();
        if ("filter" in c) c.filter = "blur(7px)";
        c.beginPath();
        for (var i1 = 0; i1 <= COLS; i1++) { var pt = grid[0][i1]; if (i1 === 0) c.moveTo(pt.gx + pt.lift * shX, pt.gy + pt.lift * shY); else c.lineTo(pt.gx + pt.lift * shX, pt.gy + pt.lift * shY); }
        for (var j1 = 1; j1 <= ROWS; j1++) { var pt2 = grid[j1][COLS]; c.lineTo(pt2.gx + pt2.lift * shX, pt2.gy + pt2.lift * shY); }
        for (var i2 = COLS - 1; i2 >= 0; i2--) { var pt3 = grid[ROWS][i2]; c.lineTo(pt3.gx + pt3.lift * shX, pt3.gy + pt3.lift * shY); }
        for (var j2 = ROWS - 1; j2 >= 0; j2--) { var pt4 = grid[j2][0]; c.lineTo(pt4.gx + pt4.lift * shX, pt4.gy + pt4.lift * shY); }
        c.closePath();
        c.fillStyle = "rgba(38, 34, 28, " + shAlpha.toFixed(3) + ")";
        c.fill();
        if ("filter" in c) c.filter = "none";
        c.restore();
      }
      var cells = [];
      for (var ci = 0; ci < COLS; ci++) {
        for (var cj = 0; cj < ROWS; cj++) {
          var p00 = grid[cj][ci], p10 = grid[cj][ci + 1], p11 = grid[cj + 1][ci + 1], p01 = grid[cj + 1][ci];
          var area = (p10.x - p00.x) * (p01.y - p00.y) - (p10.y - p00.y) * (p01.x - p00.x);
          var avgPe = (p00.pe + p10.pe + p11.pe + p01.pe) * 0.25;
          var avgLift = (p00.lift + p10.lift + p11.lift + p01.lift) * 0.25;
          cells.push({ i: ci, j: cj, lift: avgLift, isFront: Math.abs(area) > 0.08 ? (area > 0) : (avgPe <= 0.5) });
        }
      }
      cells.sort(function (a, b) { return a.lift - b.lift; });
      for (var k = 0; k < cells.length; k++) {
        var cell = cells[k], ii = cell.i, jj = cell.j, fr = cell.isFront;
        var u0 = ii / COLS, u1 = (ii + 1) / COLS, v0 = jj / ROWS, v1 = (jj + 1) / ROWS;
        var q00 = grid[jj][ii], q10 = grid[jj][ii + 1], q11 = grid[jj + 1][ii + 1], q01 = grid[jj + 1][ii];
        var tex = fr ? frontTex : backTex;
        var su0 = (fr ? u0 : (1 - u0)) * TEX_W, su1 = (fr ? u1 : (1 - u1)) * TEX_W;
        var sv0 = v0 * TEX_H, sv1 = v1 * TEX_H;
        sciDrawTexTri_(c, tex, su0, sv0, su1, sv0, su1, sv1, q00.x, q00.y, q10.x, q10.y, q11.x, q11.y);
        sciDrawTexTri_(c, tex, su0, sv0, su1, sv1, su0, sv1, q00.x, q00.y, q11.x, q11.y, q01.x, q01.y);
      }
      var shadeHome_ = function (wantFront) {
        var count = 0;
        c.save();
        c.beginPath();
        for (var sk = 0; sk < cells.length; sk++) {
          var sc = cells[sk];
          if (sc.isFront !== wantFront) continue;
          var a0 = grid[sc.j][sc.i], a1 = grid[sc.j][sc.i + 1], a2 = grid[sc.j + 1][sc.i + 1], a3 = grid[sc.j + 1][sc.i];
          var cx = (a0.x + a1.x + a2.x + a3.x) * 0.25, cy = (a0.y + a1.y + a2.y + a3.y) * 0.25;
          var ex = function (pt) { var dx = pt.x - cx, dy = pt.y - cy, d = Math.hypot(dx, dy) || 1; return [pt.x + (dx / d) * 0.45, pt.y + (dy / d) * 0.45]; };
          var e0 = ex(a0), e1 = ex(a1), e2 = ex(a2), e3 = ex(a3);
          c.moveTo(e0[0], e0[1]); c.lineTo(e1[0], e1[1]); c.lineTo(e2[0], e2[1]); c.lineTo(e3[0], e3[1]); c.closePath();
          count += 1;
        }
        if (count > 0) {
          var midRow = Math.floor(ROWS / 2);
          var gStart = grid[midRow][0], gEnd = grid[midRow][COLS];
          var sg = c.createLinearGradient(gStart.x, gStart.y, gEnd.x, gEnd.y);
          var lf = Math.min(1, maxLift / 60) * sinP;
          if (wantFront) {
            sg.addColorStop(0, "rgba(44, 38, 30, " + (0.08 * lf).toFixed(3) + ")");
            sg.addColorStop(0.35, "rgba(44, 38, 30, 0)");
            sg.addColorStop(0.78, "rgba(255, 253, 246, " + (0.10 * lf).toFixed(3) + ")");
            sg.addColorStop(1, "rgba(56, 48, 38, " + (0.05 * lf).toFixed(3) + ")");
          } else {
            sg.addColorStop(0, "rgba(46, 40, 32, " + (0.10 * lf).toFixed(3) + ")");
            sg.addColorStop(0.45, "rgba(255, 253, 244, " + (0.08 * lf).toFixed(3) + ")");
            sg.addColorStop(1, "rgba(255, 254, 248, " + (0.11 * lf).toFixed(3) + ")");
          }
          c.fillStyle = sg;
          c.fill();
        }
        c.restore();
      };
      shadeHome_(true);
      shadeHome_(false);
      var strokeHomeEdge_ = function (pts) {
        c.save();
        c.lineCap = "round"; c.lineJoin = "round";
        for (var idx = 0; idx < pts.length - 1; idx++) {
          var pa = pts[idx], pb = pts[idx + 1], sl = (pa.lift + pb.lift) * 0.5;
          if (sl < 1.1) continue;
          var vis = Math.min(1, (sl - 1.1) / 14);
          c.strokeStyle = "rgba(72, 64, 52, " + (0.28 * vis).toFixed(3) + ")";
          c.lineWidth = 1.45;
          c.beginPath(); c.moveTo(pa.x + 0.5, pa.y + 0.8); c.lineTo(pb.x + 0.5, pb.y + 0.8); c.stroke();
          c.strokeStyle = "rgba(255, 253, 248, " + (0.58 * vis).toFixed(3) + ")";
          c.lineWidth = 1.0;
          c.beginPath(); c.moveTo(pa.x, pa.y); c.lineTo(pb.x, pb.y); c.stroke();
        }
        c.restore();
      };
      var rPts = [], bPts = [];
      for (var rj = 0; rj <= ROWS; rj++) rPts.push(grid[rj][COLS]);
      for (var bi = 0; bi <= COLS; bi++) bPts.push(grid[ROWS][bi]);
      strokeHomeEdge_(rPts);
      strokeHomeEdge_(bPts);
    }
    function drawRibbonBreeze_(c, tSec, gust) {
      if (!ribbonTex) return;
      var cols = 4, rows = 5, tw = ribbonTex.width, th = ribbonTex.height;
      var amp = 0.55 + gust * 0.95, pts = [];
      for (var j = 0; j <= rows; j++) {
        var row = [], v = j / rows;
        for (var i = 0; i <= cols; i++) {
          var u = i / cols;
          var base = sciBilerp_(RIB_QUAD[0], RIB_QUAD[1], RIB_QUAD[2], RIB_QUAD[3], u, v);
          var env = Math.sin(Math.PI * u) * Math.sin(Math.PI * v) * Math.pow(v, 0.55);
          var sway = env > 0.001 ? ((Math.sin(tSec * 1.52 - v * 2.2) * 3.8 + Math.sin(tSec * 2.65) * 1.1) * env * amp) : 0;
          row.push({ x: base.x + sway, y: base.y - sway * 0.16 });
        }
        pts.push(row);
      }
      for (var j1 = 0; j1 < rows; j1++) {
        var sv0 = (j1 / rows) * th, sv1 = ((j1 + 1) / rows) * th;
        for (var i1 = 0; i1 < cols; i1++) {
          var su0 = (i1 / cols) * tw, su1 = ((i1 + 1) / cols) * tw;
          var p00 = pts[j1][i1], p10 = pts[j1][i1 + 1], p11 = pts[j1 + 1][i1 + 1], p01 = pts[j1 + 1][i1];
          sciDrawTexTri_(c, ribbonTex, su0, sv0, su1, sv0, su1, sv1, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
          sciDrawTexTri_(c, ribbonTex, su0, sv0, su1, sv1, su0, sv1, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
        }
      }
    }
    function resizeCanvas_() {
      var dpr = Math.min(3, Math.max(window.devicePixelRatio || 1, 2));
      var cw = sceneBox.clientWidth || 306;
      var ch = sceneBox.clientHeight || 196;
      var pw = Math.max(1, Math.round(cw * dpr));
      var ph = Math.max(1, Math.round(ch * dpr));
      if (dCanvas.width !== pw || dCanvas.height !== ph) { dCanvas.width = pw; dCanvas.height = ph; }
      return { dpr: dpr, cw: cw, ch: ch };
    }
    function gustAt_(t) {
      var w1 = 0.5 + 0.5 * Math.sin(t * 0.37 - 0.3);
      var w2 = 0.5 + 0.5 * Math.sin(t * 0.60 + 1.4);
      var w3 = 0.5 + 0.5 * Math.sin(t * 0.97 + 2.6);
      return Math.pow(w1 * 0.50 + w2 * 0.32 + w3 * 0.18, 2.05);
    }
    function syncCaption_(sp) {
      if (!capEl || !capTxt) return;
      var txt = SP_CAPTIONS[sp] || "";
      if (txt) { capTxt.textContent = txt; capEl.classList.add("is-visible"); }
      else { capEl.classList.remove("is-visible"); }
    }
    function kick_() {
      if (!rafId) { lastTs = 0; rafId = requestAnimationFrame(drawFrame_); }
    }
    function startTurnNow_(fromSp, nextSp, dir, startLift) {
      var safeStartP = (dir >= 0 && startLift > 0.003 && startLift < 0.22) ? startLift : 0;
      anim = { fromSp: fromSp, toSp: nextSp, dir: dir, startP: safeStartP, startAt: null, dur: Math.round(820 * (1 - safeStartP * 0.5)) };
      kick_();
    }
    var homeDots = Array.prototype.slice.call(hero.querySelectorAll("[data-home-sp]"));
    function syncHomeDots_(sp) {
      homeDots.forEach(function (d) {
        var isAct = Number(d.getAttribute("data-home-sp")) === sp;
        d.classList.toggle("active", isAct);
        d.setAttribute("aria-selected", isAct ? "true" : "false");
      });
    }
    function turnToSpread_(targetSp, forcedDir) {
      if (!spreads) return;
      var nSp = spreads.length;
      var nextSp = ((targetSp % nSp) + nSp) % nSp;
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      if (logicalCur === nextSp) return;
      hoverTarget = 0;
      syncHomeDots_(nextSp);
      if (isSciAmbientOff_() || !canvasReady) { curSpread = nextSp; anim = null; queuedTurn = null; kick_(); return; }
      var dir = typeof forcedDir === "number" ? forcedDir : (nextSp >= logicalCur ? 1 : -1);
      if (anim) { queuedTurn = { nextSp: nextSp, dir: dir }; return; }
      startTurnNow_(curSpread, nextSp, dir, lastVisualLift);
    }
    function drawFrame_(now) {
      rafId = 0;
      if (startEpoch === null) startEpoch = now;
      var dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;
      var tSec = Math.max(0, (now - startEpoch) / 1000);
      var homeVisible = !!(hero.offsetParent !== null && isStageVisible);
      if (!homeVisible) { lastTs = 0; return; }

      var sz = resizeCanvas_();
      var sx = (sz.cw * sz.dpr) / SRC_W, sy = (sz.ch * sz.dpr) / SRC_H;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, dCanvas.width, dCanvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.setTransform(sx, 0, 0, sy, 0, 0);

      var stiff = 98, damp = 16.5;
      var effHover = anim ? 0 : hoverTarget;
      hoverVel += ((effHover - hoverCur) * stiff - hoverVel * damp) * dt;
      hoverCur += hoverVel * dt;
      if (Math.abs(effHover - hoverCur) < 0.0004 && Math.abs(hoverVel) < 0.0015) { hoverCur = effHover; hoverVel = 0; }

      var ambOff = isSciAmbientOff_();
      var bookGust = ambOff ? 0 : gustAt_(tSec);
      var ribGust = ambOff ? 0 : gustAt_(tSec - 0.25);

      if (canvasReady) {
        if (!ambOff) drawRibbonBreeze_(ctx, tSec, ribGust);
        if (anim) {
          if (anim.startAt === null) anim.startAt = now;
          var raw = Math.max(0, Math.min(1, (now - anim.startAt) / anim.dur));
          var sineEase = 0.5 - 0.5 * Math.cos(Math.PI * raw);
          var cubicEase = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
          var eased = sineEase * 0.55 + cubicEase * 0.45;
          var startP = anim.startP || 0;
          if (anim.dir >= 0) {
            var curP = startP + (1 - startP) * eased;
            lastVisualLift = curP;
            renderTurn_(ctx, anim.fromSp, anim.toSp, spreads[anim.fromSp].R, spreads[anim.toSp].L, curP, tSec);
          } else {
            var curP2 = (1 - startP) * (1 - eased);
            lastVisualLift = curP2;
            renderTurn_(ctx, anim.toSp, anim.fromSp, spreads[anim.toSp].R, spreads[anim.fromSp].L, curP2, tSec);
          }
          if (raw >= 1) {
            curSpread = anim.toSp; anim = null; turnEndAt = now; lastVisualLift = 0;
            renderFlat_(ctx, curSpread);
            if (queuedTurn !== null) {
              var qt = queuedTurn; queuedTurn = null;
              if (qt.nextSp !== curSpread) startTurnNow_(curSpread, qt.nextSp, qt.dir, 0);
            }
          }
        } else {
          var postFade = Math.max(0, Math.min(1, (now - turnEndAt) / 900));
          var smFade = postFade * postFade * (3 - 2 * postFade);
          var flutter = 0.5 + 0.5 * Math.sin(tSec * 2.35 + Math.sin(tSec * 0.85) * 0.8);
          var idleLift = ambOff ? 0 : ((0.006 + bookGust * (0.018 + 0.020 * flutter)) * smFade);
          var combinedLift = Math.max(hoverCur, idleLift);
          lastVisualLift = combinedLift;
          if (combinedLift > 0.002) {
            var nextSp = (curSpread + 1) % spreads.length;
            renderTurn_(ctx, curSpread, nextSp, spreads[curSpread].R, spreads[nextSp].L, combinedLift, tSec);
          } else {
            renderFlat_(ctx, curSpread);
          }
        }
      }

      var keep = homeVisible && (!ambOff || Boolean(anim) || Math.abs(hoverCur - effHover) > 0.0005);
      if (keep) rafId = requestAnimationFrame(drawFrame_);
      else lastTs = 0;
    }

    var sciPlateEl = document.getElementById("sciHomePlateImg");
    var sciPlateGen = 0;
    var homeBasePair_ = null;
    var homeCatImg_ = null;
    var homeCatTint_ = null;
    function stampHomeMarginCat_(pageCanvas) {
      /* 기존 홈 노트에는 정적 잉크 고양이 대신 하단 레지의 살아있는 동행 아이콘을 배치합니다. */
      return;
      if (!pageCanvas || !homeCatImg_ || !homeCatImg_.complete || !homeCatImg_.naturalWidth) return;
      try {
        var pc = pageCanvas.getContext("2d");
        pc.save();
        if (sciHomeIsDark && homeCatTint_) {
          pc.globalCompositeOperation = "source-over";
          pc.globalAlpha = 0.34;
          pc.drawImage(homeCatTint_, 312, 470, 82, 82);
        } else {
          pc.globalCompositeOperation = "multiply";
          pc.globalAlpha = 0.48;
          pc.drawImage(homeCatImg_, 312, 470, 82, 82);
        }
        pc.restore();
      } catch (_) {}
    }
    (function preloadHomeInkCat_() {
      var im = new Image();
      im.crossOrigin = "anonymous";
      im.decoding = "async";
      im.onload = function () {
        homeCatImg_ = im;
        try {
          var tc = document.createElement("canvas");
          tc.width = 160; tc.height = 160;
          var tx = tc.getContext("2d");
          tx.drawImage(im, 0, 0, 160, 160);
          tx.globalCompositeOperation = "source-in";
          tx.fillStyle = "#e6c484";
          tx.fillRect(0, 0, 160, 160);
          homeCatTint_ = tc;
        } catch (_) {}
        if (homeBasePair_) {
          spreads = buildPhysicsSpreads_(homeBasePair_.L, homeBasePair_.R);
          stampHomeMarginCat_(spreads[0].R);
          stampHomeMarginCat_(spreads[3].R);
          kick_();
        }
      };
      im.src = "/assets/art/sci-cat-ink-margin.webp?v=548345aa";
    })();
    function loadSciHomePlate_(wantDark) {
      sciHomeIsDark = Boolean(wantDark);
      var myGen = ++sciPlateGen;
      var srcUrl = sciHomeIsDark ? "/assets/art/sci-home-folio-banner-dark.webp?v=96c0d41a" : "/assets/art/sci-home-folio-banner.webp?v=17e2707c";
      if (sciPlateEl) sciPlateEl.src = srcUrl;
      var plateIm = new Image();
      plateIm.crossOrigin = "anonymous";
      plateIm.decoding = "async";
      plateIm.onload = function () {
        if (myGen !== sciPlateGen) return;
        try {
          var baseL = sciExtractQuadTex_(plateIm, [LT, ST, SB, LB], TEX_W, TEX_H, 10);
          var baseR = sciExtractQuadTex_(plateIm, [ST, RT, RB, SB], TEX_W, TEX_H, 10);
          homeBasePair_ = { L: baseL, R: baseR };
          spreads = buildPhysicsSpreads_(baseL, baseR);
          stampHomeMarginCat_(spreads[0].R);
          stampHomeMarginCat_(spreads[3].R);
          ribbonTex = sciExtractQuadTex_(plateIm, RIB_QUAD, 64, 112, 6);
          canvasReady = true;
          kick_();
        } catch (_) {}
      };
      plateIm.src = srcUrl;
    }
    loadSciHomePlate_(sciHomeIsDark);
    if (typeof MutationObserver !== "undefined") {
      try {
        new MutationObserver(function () {
          var nowDark = isSciHomeDark_();
          if (nowDark !== sciHomeIsDark) loadSciHomePlate_(nowDark);
        }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-sci-theme"] });
      } catch (_) {}
    }

    sciMotionPauseListeners_.push(function (pausedNow) {
      if (pausedNow) {
        hoverTarget = 0; hoverCur = 0; hoverVel = 0;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (canvasReady) kick_();
      } else if (isStageVisible && canvasReady) {
        kick_();
      }
    });

    document.addEventListener("visibilitychange", function () {
      isStageVisible = !document.hidden;
      if (isStageVisible && canvasReady && !isSciAmbientOff_()) kick_();
    });
    if (typeof IntersectionObserver !== "undefined") {
      try {
        var io = new IntersectionObserver(function (entries) {
          isStageVisible = Boolean(entries && entries[0] && entries[0].isIntersecting);
          if (isStageVisible && canvasReady && !isSciAmbientOff_()) kick_();
        }, { threshold: 0.05 });
        io.observe(hero);
      } catch (_) {}
    }
    window.addEventListener("resize", kick_, { passive: true });

    homeDots.forEach(function (d) {
      d.addEventListener("click", function (ev) {
        ev.stopPropagation();
        var sp = parseInt(d.getAttribute("data-home-sp"), 10) || 0;
        manualBrowse = true;
        if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = 0; }
        syncHomeDots_(sp);
        syncCaption_(sp);
        turnToSpread_(sp);
      });
    });

    function cycleBookSpread_() {
      manualBrowse = true;
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = 0; }
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      var nextSp = (logicalCur + 1) % 5;
      syncHomeDots_(nextSp);
      syncCaption_(nextSp);
      turnToSpread_(nextSp, 1);
    }
    if (bookBtn) {
      bookBtn.addEventListener("pointerenter", function (ev) { if (!isSciAmbientOff_() && ev.pointerType !== "touch") { hoverTarget = 0.11; kick_(); } });
      bookBtn.addEventListener("pointerleave", function () { hoverTarget = 0; if (!isSciAmbientOff_()) kick_(); });
      bookBtn.addEventListener("click", function (ev) { ev.stopPropagation(); cycleBookSpread_(); });
    }
    hero.addEventListener("click", function (ev) {
      if (!bookBtn || (ev.target && ev.target.closest && ev.target.closest("button, a, input, [role='button']"))) return;
      var r = bookBtn.getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) cycleBookSpread_();
    });

    setSciHomeMenuMode_ = function (modeName) {
      var next = MODES[modeName] ? modeName : "rest";
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = 0; }
      if (next === "rest") {
        if (manualBrowse) return;
        leaveTimer = setTimeout(function () {
          leaveTimer = 0;
          activeMode = "rest";
          syncCaption_(0);
          turnToSpread_(0, -1);
        }, 680);
        return;
      }
      manualBrowse = false;
      if (next === activeMode) return;
      activeMode = next;
      var targetSp = MODES[next].sp;
      syncCaption_(targetSp);
      turnToSpread_(targetSp);
    };
    window.__sciSetHomeHeroMode = setSciHomeMenuMode_;
    window.__sciKickHomeHero = kick_;
  }

  function bindSciHomeTiles_() {
    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) {}
    var tiles = document.querySelectorAll("#hubHomeBox .ios-app-item");
    tiles.forEach(function (tile) {
      if (tile._sciTiltBound) return;
      tile._sciTiltBound = true;
      var oc = String(tile.getAttribute("onclick") || "");
      var mode = "rest";
      if (oc.indexOf("attendance") !== -1) mode = "attendance";
      else if (oc.indexOf("report") !== -1) mode = "report";
      else if (oc.indexOf("notes") !== -1) mode = "notes";
      else if (oc.indexOf("roadmap") !== -1) mode = "roadmap";
      tile.setAttribute("data-sci-app", mode);

      var rafId = 0;
      var tgtRx = 0, tgtRy = 0, tgtGx = 50, tgtGy = 35;
      var curRx = 0, curRy = 0, active = false;
      var stepTilt_ = function () {
        rafId = 0;
        var k = 0.14;
        curRx += (tgtRx - curRx) * k;
        curRy += (tgtRy - curRy) * k;
        tile.style.setProperty("--rx", curRx.toFixed(3) + "deg");
        tile.style.setProperty("--ry", curRy.toFixed(3) + "deg");
        tile.style.setProperty("--gx", tgtGx.toFixed(1) + "%");
        tile.style.setProperty("--gy", tgtGy.toFixed(1) + "%");
        var err = Math.abs(tgtRx - curRx) + Math.abs(tgtRy - curRy);
        if (active || err > 0.015) {
          rafId = requestAnimationFrame(stepTilt_);
        } else {
          curRx = 0; curRy = 0;
          tile.style.setProperty("--rx", "0deg");
          tile.style.setProperty("--ry", "0deg");
          tile.classList.remove("is-tilting");
        }
      };
      tile.addEventListener("pointerenter", function (ev) {
        if (ev.pointerType === "touch") return;
        setSciHomeMenuMode_(mode);
      });
      tile.addEventListener("focus", function () { setSciHomeMenuMode_(mode); });
      if (!reduced) {
        tile.addEventListener("pointermove", function (ev) {
          if (ev.pointerType === "touch") return;
          var rect = tile.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          var px = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          var py = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
          tgtRx = (0.5 - py) * 1.5;
          tgtRy = (px - 0.5) * 1.7;
          tgtGx = px * 100;
          tgtGy = py * 100;
          active = true;
          tile.classList.add("is-tilting");
          if (!rafId) rafId = requestAnimationFrame(stepTilt_);
        });
      }
      tile.addEventListener("pointerleave", function () {
        active = false;
        tgtRx = 0; tgtRy = 0;
        tile.classList.remove("is-pressed");
        setSciHomeMenuMode_("rest");
        if (!rafId) rafId = requestAnimationFrame(stepTilt_);
      });
      tile.addEventListener("blur", function () { setSciHomeMenuMode_("rest"); });
      tile.addEventListener("pointerdown", function () { tile.classList.add("is-pressed"); });
      tile.addEventListener("pointerup", function () { setTimeout(function () { tile.classList.remove("is-pressed"); }, 140); });
    });
  }

  // =========================================================================
  // 학부모 · 학생 실시간 인터랙티브 사용 도우미 (별도 설명서 대체 · 첫 접속 기본 ON · '도우미 항상 끄기' 설정)
  // =========================================================================
  function initSciParentHelper_() {
    var HELP_AUTO_OFF_KEY = "SCI_PARENT_HELPER_AUTO_OFF_V1";
    var HELP_SESS_OFF_KEY = "SCI_PARENT_HELPER_SESS_OFF_V1";
    var isGuideRedirect = (window.location.pathname || "").toLowerCase().indexOf("/guide") === 0;
    if (isGuideRedirect) return;

    var helpAutoOff = false;
    var helpEnabled = true;
    try {
      helpAutoOff = (localStorage.getItem(HELP_AUTO_OFF_KEY) === "1");
      var sessOff = (sessionStorage.getItem(HELP_SESS_OFF_KEY) === "1");
      var urlForceOn = /[?&]helper=1(?:&|$)/.test(String(location.search || ""));
      if (urlForceOn) {
        helpEnabled = true;
        sessionStorage.removeItem(HELP_SESS_OFF_KEY);
      } else {
        helpEnabled = (!helpAutoOff && !sessOff);
      }
    } catch (_) {
      helpEnabled = true;
    }

    var activeViewKey = "";
    var activeSteps = [];
    var activeIdx = 0;
    var visitedStepsMap = {};
    var feedbackText = "";
    var feedbackTimer = 0;
    var spotlightEl = null;
    var dockEl = null;
    var posRaf = 0;
    var hoverTimer = 0;
    var lastHoverIdx = -1;
    var lastHoverAt = 0;
    var lastPtrType = "";
    var mobLoginExpanded = false;

    function isVis_(el) {
      if (!el || !el.isConnected) return false;
      var st = window.getComputedStyle(el);
      if (!st || st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0) return false;
      var r = el.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    }

    function detectView_() {
      if (isVis_(document.getElementById("attendanceView"))) return "attendance";
      if (isVis_(document.getElementById("dashboard"))) return "report";
      if (isVis_(document.getElementById("notesView"))) return "notes";
      if (isVis_(document.getElementById("roadmapView"))) return "roadmap";
      if (isVis_(document.getElementById("hubHomeBox"))) return "home";
      if (isVis_(document.getElementById("loginBox"))) return "login";
      return "";
    }

    var VIEW_LABELS = {
      login: "로그인 도우미",
      home: "홈 화면 도우미",
      attendance: "출석·보강 도우미",
      report: "과학 성적표 도우미",
      notes: "강의노트 도우미",
      roadmap: "로드맵 도우미"
    };

    function getStepDefs_(viewKey) {
      if (viewKey === "login") {
        return [
          {
            selector: "#sName, #sErp",
            matchSelectors: "#sName, #sErp, #sKey",
            preferAbove: true,
            title: "학생 정보 입력",
            desc: "학생 이름, 고유번호(ERP ID), 비밀번호 3가지를 입력해 로그인합니다. 최초 비밀번호는 안내 문자를 확인해 주세요.",
            tip: "로그인하시면 홈·출석부·성적표·강의노트까지 화면 도우미가 이어집니다."
          },
          {
            selector: "#btnTogglePw",
            title: "비밀번호 변경 · 테마 전환",
            desc: "비밀번호 변경 버튼으로 새 암호를 직접 설정할 수 있고, 상단 달/해 아이콘으로 라이트·다크 테마를 1초 전환합니다.",
            tip: "앞으로 도우미를 항상 끄고 싶다면 아래 [도우미 항상 끄기]를 체크하거나 상단 [설정]에서 변경하세요."
          }
        ];
      }
      if (viewKey === "home") {
        return [
          {
            selector: "#sciBtnAttendance",
            preferSide: "left",
            title: "출석부 · 결석 보강 영상 · 사전 결석",
            desc: "주간 출결 달력을 확인하고, 결석 수업의 보강 영상 시청 및 사전 결석 신청을 한 곳에서 바로 처리합니다.",
            tip: "아이콘을 직접 누르시면 출석부 안에서도 도우미가 이어집니다."
          },
          {
            selector: "#sciBtnReport",
            preferSide: "right",
            title: "과학 성적표 · 단원/문항 정밀 분석",
            desc: "회차별 점수와 반 평균·백분위, 세부 단원 성취도, 문항별 정오 분석과 선생님 총평을 한눈에 확인합니다.",
            tip: "상단 탭으로 출석부·강의노트·로드맵을 1초 만에 오갈 수 있습니다."
          },
          {
            selector: "#sciBtnNotes",
            preferSide: "left",
            title: "강의노트 요약 · 핵심 개념과 공식",
            desc: "수업 핵심 개념, 공식 메모장, 30초 복습 퀴즈와 구간 점프 영상을 깔끔한 요약 시트로 복습합니다.",
            tip: "결석 보강 수업과 제공된 복습 노트가 자동으로 정리됩니다."
          },
          {
            selector: "#sciBtnRoadmap",
            preferSide: "right",
            title: "물리학 로드맵 · 12주 이수 체계",
            desc: "현재 수강 과정과 지난 이수 이력, 다음 단계 12주 커리큘럼 흐름을 시각적 로드맵으로 확인합니다.",
            tip: "단계 카드를 눌러 세부 단원 계획을 살펴보세요."
          },
          {
            topic: "push",
            selector: "#hubPushBanner",
            preferAbove: true,
            title: "실시간 무료 알림 (성적·보강·총평 5종)",
            desc: "성적표, 보강 영상, 요약 강의노트, 선생님 총평이 올라오면 무료 알림을 받습니다. 아이폰은 Safari [공유 → 홈 화면에 추가] 후 켜실 수 있어요.",
            tip: "[항목 설정]에서 받고 싶은 알림만 골라 켤 수 있습니다."
          }
        ];
      }
      if (viewKey === "attendance") {
        return [
          {
            selector: "#hubSubNav .btn-hub-home",
            matchSelectors: "#hubSubNav .btn-hub-home, #hubSubNav .hub-app-seg",
            title: "홈으로 돌아가기 · 메뉴 1초 전환",
            desc: "왼쪽 [홈] 버튼으로 첫 화면으로 돌아가거나, 가운데 탭에서 성적표·강의노트·로드맵으로 바로 전환합니다.",
            tip: "상단 [도우미] 버튼으로 언제든 켜고 끌 수 있습니다."
          },
          {
            selector: "#attendanceView",
            title: "출결 달력 · 결석 보강 영상 · 사전 결석",
            desc: "과목 필터로 수업을 고르고 날짜별 출결 상태와 보강 영상 재생 기한(2주), 사전 결석 신청을 확인하세요.",
            tip: "영상이 등록된 날짜를 누르면 플레이어가 바로 열립니다."
          }
        ];
      }
      if (viewKey === "report") {
        return [
          {
            selector: "#hubSubNav .btn-hub-home",
            matchSelectors: "#hubSubNav .btn-hub-home, #hubSubNav .hub-app-seg",
            title: "홈 돌아가기 · 상단 탭 전환",
            desc: "왼쪽 [홈]으로 이동하거나 가운데 탭으로 출석부·강의노트·로드맵을 바로 오갈 수 있습니다.",
            tip: "상단 달/해 아이콘으로 다크모드를 즉시 전환할 수 있어요."
          },
          {
            selector: "#dashboard .filter-box, #reportContent .main-score-box",
            title: "회차 선택 · 핵심 점수 & 백분위",
            desc: "최신 회차가 자동 표시되며, 드롭다운으로 지난 시험과 비교할 수 있습니다. 백분율은 낮을수록 최상위권입니다.",
            tip: "아래에서 선생님 총평과 문항별 정오 분석까지 이어서 확인하세요."
          }
        ];
      }
      if (viewKey === "notes") {
        return [
          {
            selector: "#stuNotesPickerBar, #stuNotesToolbar",
            title: "강의노트 선택 · 글꼴과 용지 테마",
            desc: "위 목록에서 복습할 수업 노트를 고르고, 글꼴(고양체/고딕)과 용지 테마, 인쇄를 자유롭게 조절합니다.",
            tip: "개념 옆 시간 링크를 누르면 해당 설명 구간으로 바로 이동합니다."
          },
          {
            selector: "#stuNotesSheetHost",
            title: "핵심 개념 · 공식 메모 · 30초 퀴즈",
            desc: "오늘 꼭 챙길 한 줄, 개념별 비유 설명, 공식 카드, 자주 틀리는 함정과 30초 복습 퀴즈로 빠르게 정리하세요.",
            tip: "[정답 확인] 버튼으로 퀴즈 풀이를 바로 점검할 수 있습니다."
          }
        ];
      }
      if (viewKey === "roadmap") {
        return [
          {
            selector: "#roadmapView",
            title: "물리학 12주 로드맵 · 이수 현황",
            desc: "현재 수강 중인 과정과 이수 완료 단계, 앞으로 이어질 물리학 트랙을 한눈에 확인합니다.",
            tip: "각 과정 카드를 누르면 주차별 세부 주제를 볼 수 있습니다."
          }
        ];
      }
      return [];
    }

    function resolveEl_(def) {
      if (!def || !def.selector) return null;
      var sels = String(def.selector).split(",");
      for (var i = 0; i < sels.length; i++) {
        var s = sels[i].trim();
        if (!s) continue;
        var list = document.querySelectorAll(s);
        for (var j = 0; j < list.length; j++) {
          if (isVis_(list[j])) return list[j];
        }
      }
      return null;
    }

    function buildSteps_(viewKey) {
      var defs = getStepDefs_(viewKey);
      var out = [];
      for (var i = 0; i < defs.length; i++) {
        var el = resolveEl_(defs[i]);
        if (el) out.push({ def: defs[i], el: el });
      }
      return out;
    }

    function clearSpot_() {
      if (spotlightEl) {
        spotlightEl.classList.remove("sci-help-spotlight");
        spotlightEl = null;
      }
    }

    function syncButtons_() {
      document.querySelectorAll('[data-sci-help-btn="1"]').forEach(function (btn) {
        btn.classList.toggle("is-active", helpEnabled);
        btn.setAttribute("aria-pressed", helpEnabled ? "true" : "false");
        btn.title = helpEnabled
          ? "실시간 화면 도우미 끄기"
          : (helpAutoOff ? "실시간 화면 도우미 켜기 (현재: 항상 끄기 설정됨)" : "실시간 화면 도우미 켜기");
        var full = btn.querySelector(".hub-help-lbl-full");
        var sh = btn.querySelector(".hub-help-lbl-short");
        if (full) full.textContent = "도우미";
        if (sh) sh.textContent = "도우미";
      });
      syncSettingsUi_();
    }

    function ensureDock_() {
      if (!dockEl) {
        dockEl = document.createElement("aside");
        dockEl.id = "sciHelpDock";
        dockEl.setAttribute("role", "region");
        dockEl.setAttribute("aria-label", "실시간 사용 도우미");
        document.body.appendChild(dockEl);
      }
    }

    function positionDock_(instant) {
      if (!dockEl || !dockEl.classList.contains("show")) return;
      var cur = activeSteps[activeIdx];
      if (!cur || !cur.el || !isVis_(cur.el)) return;
      if (instant) dockEl.classList.add("no-glide");
      else dockEl.classList.remove("no-glide");

      var vw = Math.min(window.innerWidth || 1024, (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 1024);
      var vh = Math.min(window.innerHeight || 768, (document.documentElement && document.documentElement.clientHeight) || window.innerHeight || 768);
      if (vw <= 768) {
        dockEl.classList.remove("dir-top", "dir-bottom", "dir-left", "dir-right");
        dockEl.style.left = "";
        dockEl.style.top = "";
        return;
      }
      var nav = document.getElementById("hubSubNav");
      var topSafe = (nav && isVis_(nav) ? nav.getBoundingClientRect().bottom : 0) + 12;
      var margin = 12, gap = 14;
      var r = cur.el.getBoundingClientRect();
      var dr = dockEl.getBoundingClientRect();
      var pw = Math.min(vw - margin * 2, Math.max(244, Math.round(dr.width || dockEl.offsetWidth || Math.min(288, vw - 24))));
      var ph = Math.min(vh - topSafe - margin, Math.max(124, Math.round(dr.height || dockEl.offsetHeight || 195)));
      var tCx = Math.max(margin, Math.min(vw - margin, r.left + r.width / 2));
      var tCy = Math.max(topSafe, Math.min(vh - margin, r.top + r.height / 2));

      var spaceBelow = vh - r.bottom - margin;
      var spaceAbove = r.top - topSafe;
      var spaceRight = vw - r.right - margin;
      var spaceLeft = r.left - margin;
      var canRight = (vw >= 860 && spaceRight >= pw + gap + 14);
      var canLeft = (vw >= 860 && spaceLeft >= pw + gap + margin);
      var wantSide = (cur.def && cur.def.preferSide) || "";
      var wantAbove = Boolean(cur.def && cur.def.preferAbove);

      var left = vw - pw - 14, top = vh - ph - margin, dir = "none";
      var isTile = Boolean(cur.el.classList && cur.el.classList.contains("ios-app-item"));
      var loginCardEl = (activeViewKey === "login") ? document.getElementById("loginBox") : null;
      var loginCardR = (loginCardEl && isVis_(loginCardEl)) ? loginCardEl.getBoundingClientRect() : null;
      if (loginCardR && vw >= 960) {
        if (vw - loginCardR.right - 14 >= pw + 10) {
          dir = "left"; left = loginCardR.right + 12; top = tCy - ph / 2;
        } else if (loginCardR.left - margin >= pw + 10) {
          dir = "right"; left = loginCardR.left - 12 - pw; top = tCy - ph / 2;
        } else if (vh - loginCardR.bottom - margin >= ph + 10) {
          dir = "none"; left = loginCardR.right - pw; top = loginCardR.bottom + 10;
        } else {
          dir = "left"; left = vw - pw - 14; top = tCy - ph / 2;
        }
      } else if (isTile) {
        var grid = document.getElementById("sciIosAppGrid");
        var gr = grid ? grid.getBoundingClientRect() : null;
        if (wantSide === "left" && canLeft) { dir = "right"; left = r.left - gap - pw; top = tCy - ph / 2; }
        else if (wantSide === "right" && canRight) { dir = "left"; left = r.right + gap; top = tCy - ph / 2; }
        else if (gr && gr.bottom + gap + ph <= vh - margin) { dir = "top"; left = tCx - pw / 2; top = gr.bottom + gap; }
        else if (gr && gr.top - gap - ph >= topSafe) { dir = "bottom"; left = tCx - pw / 2; top = gr.top - gap - ph; }
        else { dir = "none"; left = vw - pw - 14; top = vh - ph - margin; }
      } else if (wantAbove && canRight) { dir = "left"; left = r.right + gap; top = tCy - ph / 2; }
      else if (wantAbove && spaceAbove >= ph + gap) { dir = "bottom"; left = tCx - pw / 2; top = r.top - gap - ph; }
      else if (spaceBelow >= ph + gap) { dir = "top"; left = tCx - pw / 2; top = r.bottom + gap; }
      else if (canRight) { dir = "left"; left = r.right + gap; top = tCy - ph / 2; }
      else if (canLeft) { dir = "right"; left = r.left - gap - pw; top = tCy - ph / 2; }
      else { dir = "none"; left = vw - pw - 14; top = vh - ph - margin; }

      left = Math.max(margin, Math.min(vw - pw - 14, left));
      top = Math.max(topSafe, Math.min(vh - ph - margin, top));
      dockEl.classList.remove("dir-top", "dir-bottom", "dir-left", "dir-right");
      if (dir !== "none") dockEl.classList.add("dir-" + dir);
      dockEl.style.left = Math.round(left) + "px";
      dockEl.style.top = Math.round(top) + "px";
      if (dir === "top" || dir === "bottom") {
        dockEl.style.setProperty("--caret-x", Math.round(Math.max(22, Math.min(pw - 22, tCx - left))) + "px");
      } else if (dir === "left" || dir === "right") {
        dockEl.style.setProperty("--caret-y", Math.round(Math.max(22, Math.min(ph - 22, tCy - top))) + "px");
      }
    }

    function isMobSlimActive_() {
      var vw = Math.min(window.innerWidth || 1024, (document.documentElement && document.documentElement.clientWidth) || window.innerWidth || 1024);
      return Boolean(helpEnabled && activeViewKey === "login" && !mobLoginExpanded && vw <= 768);
    }

    function syncMobSlimClass_() {
      if (!dockEl) return;
      var slim = isMobSlimActive_();
      dockEl.classList.toggle("is-mob-slim", slim);
      document.body.classList.toggle("sci-help-dock-slim", slim);
      var expBtn = dockEl.querySelector('[data-hd-act="expand"]');
      if (expBtn) expBtn.textContent = slim ? "펼치기" : "접기";
    }

    function renderDock_(animateStep) {
      if (!dockEl) return;
      if (!helpEnabled || !activeSteps.length) {
        dockEl.classList.remove("show", "is-mob-slim");
        document.body.classList.remove("sci-help-dock-open", "sci-help-dock-slim");
        return;
      }
      var cur = activeSteps[activeIdx] || activeSteps[0];
      var total = activeSteps.length;
      var pct = Math.round(((activeIdx + 1) / Math.max(1, total)) * 100);
      var vLabel = VIEW_LABELS[activeViewKey] || "실시간 도우미";
      var slimNow = isMobSlimActive_();
      var dotsHtml = "";
      for (var i = 0; i < total; i++) {
        var done = Boolean(visitedStepsMap[activeViewKey + ":" + i]);
        var inner = (done && i !== activeIdx)
          ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>'
          : String(i + 1);
        dotsHtml += '<button type="button" class="sci-hd-step-dot' + (i === activeIdx ? ' active' : '') + (done ? ' done' : '') + '" data-hd-step="' + i + '" aria-label="' + (i + 1) + '번 안내">' + inner + '</button>';
      }
      var wasShown = dockEl.classList.contains("show");
      dockEl.innerHTML =
        '<span class="sci-hd-caret" aria-hidden="true"></span>' +
        '<div class="sci-hd-top" style="padding-top:10px;">' +
          '<div class="sci-hd-meta">' +
            '<span class="sci-hd-badge"><span class="sci-hd-live-dot"></span><span>' + vLabel + '</span></span>' +
            '<span style="font-size:11px;font-weight:600;opacity:0.78;font-variant-numeric:tabular-nums;">' + (activeIdx + 1) + '/' + total + ' 단계</span>' +
            (feedbackText ? '<span class="sci-hd-feedback">' + feedbackText + '</span>' : '') +
          '</div>' +
          '<div class="sci-hd-top-acts">' +
            (activeViewKey === "login" ? '<button type="button" class="sci-hd-mini-btn sci-hd-expand-btn" data-hd-act="expand">' + (slimNow ? '펼치기' : '접기') + '</button>' : '') +
            '<button type="button" class="sci-hd-mini-btn" data-hd-act="close">끄기</button>' +
          '</div>' +
        '</div>' +
        '<div class="sci-hd-content"' + (animateStep ? '' : ' style="animation:none;"') + '>' +
          '<div class="sci-hd-title">' + (activeIdx + 1) + '. ' + cur.def.title + '</div>' +
          '<div class="sci-hd-desc">' + cur.def.desc + '</div>' +
          (cur.def.tip ? '<div class="sci-hd-tip"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg><span>' + cur.def.tip + '</span></div>' : '') +
        '</div>' +
        '<div class="sci-hd-foot">' +
          '<div class="sci-hd-steps">' + dotsHtml + '</div>' +
          '<div class="sci-hd-nav">' +
            '<button type="button" class="sci-hd-nav-btn" data-hd-act="prev">이전</button>' +
            '<button type="button" class="sci-hd-nav-btn primary" data-hd-act="next">' + (activeIdx < total - 1 ? '다음' : '처음으로') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="sci-hd-opt-row">' +
          '<label class="sci-hd-opt-chk" for="sciHdAutoOffChk">' +
            '<input type="checkbox" id="sciHdAutoOffChk"' + (helpAutoOff ? ' checked' : '') + '>' +
            '<span>도우미 항상 끄기</span>' +
          '</label>' +
          '<span class="sci-hd-opt-hint">' + (helpAutoOff ? '항상 꺼짐 설정됨' : '설정에서 언제든 변경') + '</span>' +
        '</div>';

      dockEl.querySelectorAll("[data-hd-step]").forEach(function (b) {
        b.addEventListener("click", function () {
          selectStep_(parseInt(b.getAttribute("data-hd-step"), 10) || 0, true, false);
        });
      });
      var btnExpand = dockEl.querySelector('[data-hd-act="expand"]');
      var btnClose = dockEl.querySelector('[data-hd-act="close"]');
      var btnPrev = dockEl.querySelector('[data-hd-act="prev"]');
      var btnNext = dockEl.querySelector('[data-hd-act="next"]');
      var autoOffChk = dockEl.querySelector("#sciHdAutoOffChk");
      if (btnExpand) btnExpand.addEventListener("click", function () {
        mobLoginExpanded = !mobLoginExpanded;
        syncMobSlimClass_();
        schedulePos_(true);
      });
      if (btnClose) btnClose.addEventListener("click", function () { window.__sciSetHelpMode_(false, false); });
      if (btnPrev) btnPrev.addEventListener("click", function () { selectStep_((activeIdx - 1 + total) % total, true, false); });
      if (btnNext) btnNext.addEventListener("click", function () {
        visitedStepsMap[activeViewKey + ":" + activeIdx] = true;
        selectStep_((activeIdx + 1) % total, true, false);
      });
      if (autoOffChk) {
        autoOffChk.addEventListener("change", function () {
          window.__sciSetHelpAlwaysOff_(Boolean(autoOffChk.checked), { showToast: true });
        });
      }
      dockEl.classList.add("show");
      document.body.classList.add("sci-help-dock-open");
      syncMobSlimClass_();
      positionDock_(!wasShown || Boolean(dockEl._sciForceInstant));
      dockEl._sciForceInstant = false;
    }

    function selectStep_(idx, scrollIntoView, instantPos) {
      if (!activeSteps.length) { clearSpot_(); renderDock_(false); return; }
      activeIdx = Math.max(0, Math.min(activeSteps.length - 1, idx));
      clearSpot_();
      var cur = activeSteps[activeIdx];
      if (cur && cur.el && isVis_(cur.el)) {
        spotlightEl = cur.el;
        spotlightEl.classList.add("sci-help-spotlight");
        if (scrollIntoView) {
          try {
            var r = spotlightEl.getBoundingClientRect();
            var vh = window.innerHeight || 768;
            if (r.top < 74 || r.bottom > vh - 220) spotlightEl.scrollIntoView({ behavior: "smooth", block: "center" });
          } catch (_) {}
        }
      }
      if (dockEl && instantPos) dockEl._sciForceInstant = true;
      renderDock_(true);
      schedulePos_(Boolean(instantPos));
    }

    function schedulePos_(instant) {
      if (posRaf) return;
      posRaf = requestAnimationFrame(function () {
        posRaf = 0;
        positionDock_(Boolean(instant));
      });
    }

    function findStepIdx_(targetEl) {
      if (!targetEl || !activeSteps.length) return -1;
      for (var i = 0; i < activeSteps.length; i++) {
        var st = activeSteps[i];
        if (st.el && (st.el === targetEl || st.el.contains(targetEl))) return i;
        if (st.def && st.def.matchSelectors && targetEl.closest) {
          try { if (targetEl.closest(st.def.matchSelectors)) return i; } catch (_) {}
        }
      }
      return -1;
    }

    window.__sciRefreshHelp_ = function (resetStep) {
      syncButtons_();
      ensureDock_();
      var v = detectView_();
      var changed = (v !== activeViewKey);
      activeViewKey = v;
      if (changed) mobLoginExpanded = false;
      if (!helpEnabled) {
        clearSpot_();
        if (dockEl) dockEl.classList.remove("show", "is-mob-slim");
        document.body.classList.remove("sci-help-dock-open", "sci-help-dock-slim");
        return;
      }
      activeSteps = buildSteps_(v);
      if (resetStep || changed) activeIdx = 0;
      else if (activeIdx >= activeSteps.length) activeIdx = 0;
      selectStep_(activeIdx, false, changed);
    };

    window.__sciIsHelpEnabled_ = function () {
      return Boolean(helpEnabled);
    };

    window.__sciIsHelpAlwaysOff_ = function () {
      return Boolean(helpAutoOff);
    };

    window.__sciSetHelpAlwaysOff_ = function (alwaysOff, opts) {
      var nextOff = Boolean(alwaysOff);
      var o = opts || {};
      helpAutoOff = nextOff;
      var persisted = true;
      try {
        if (helpAutoOff) localStorage.setItem(HELP_AUTO_OFF_KEY, "1");
        else localStorage.removeItem(HELP_AUTO_OFF_KEY);
      } catch (_) {
        persisted = false;
      }
      if (helpAutoOff) {
        window.__sciSetHelpMode_(false, true);
        if (o.showToast) {
          showToast_(persisted
            ? "도우미 항상 끄기가 설정되었습니다 (상단 [도우미] 또는 [설정]에서 언제든 변경)"
            : "브라우저 저장 제한으로 이번 접속에만 적용됩니다");
        }
      } else {
        if (o.openNow) {
          window.__sciSetHelpMode_(true, true);
        } else {
          syncButtons_();
          if (helpEnabled && dockEl && dockEl.classList.contains("show")) renderDock_(false);
        }
        if (o.showToast) {
          showToast_(persisted
            ? "접속 시 도우미가 기본으로 켜지도록 설정되었습니다"
            : "브라우저 저장 제한으로 이번 접속에만 적용됩니다");
        }
      }
      syncSettingsUi_();
    };

    window.__sciSetHelpMode_ = function (on, silent) {
      helpEnabled = Boolean(on);
      try {
        if (helpEnabled) sessionStorage.removeItem(HELP_SESS_OFF_KEY);
        else sessionStorage.setItem(HELP_SESS_OFF_KEY, "1");
      } catch (_) {}
      window.__sciRefreshHelp_(true);
      if (!silent) {
        showToast_(helpEnabled ? "실시간 도우미 켜짐 — 마우스를 올리거나 [다음]으로 안내를 확인하세요" : "이번 세션에서 도우미를 껐습니다 (상단 [도우미]로 재실행)");
      }
    };

    window.__sciToggleHelp_ = function () {
      window.__sciSetHelpMode_(!helpEnabled, false);
    };

    window.__sciOpenHelpStep_ = function (topic) {
      helpEnabled = true;
      try { sessionStorage.removeItem(HELP_SESS_OFF_KEY); } catch (_) {}
      window.__sciRefreshHelp_(true);
      if (topic && activeSteps.length) {
        var idx = activeSteps.findIndex(function (s) { return s.def && s.def.topic === topic; });
        if (idx >= 0) selectStep_(idx, true, true);
      }
    };

    document.addEventListener("pointerdown", function (ev) { if (ev && ev.pointerType) lastPtrType = ev.pointerType; }, true);
    document.addEventListener("pointerover", function (ev) {
      if (!helpEnabled) return;
      if (ev.pointerType && ev.pointerType !== "mouse" && ev.pointerType !== "pen") return;
      var t = ev.target;
      if (!t || (dockEl && dockEl.contains(t))) { clearTimeout(hoverTimer); lastHoverIdx = -1; return; }
      var idx = findStepIdx_(t);
      if (idx < 0 || idx === activeIdx || idx === lastHoverIdx) return;
      var waitMs = Math.max(130, 320 - (Date.now() - lastHoverAt));
      lastHoverIdx = idx;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function () {
        lastHoverIdx = -1;
        if (!helpEnabled || idx < 0 || idx >= activeSteps.length) return;
        lastHoverAt = Date.now();
        visitedStepsMap[activeViewKey + ":" + idx] = true;
        selectStep_(idx, false, false);
      }, waitMs);
    }, true);

    // 모바일에서도 첫 터치로 타일·버튼이 즉시 열리도록 클릭 가로채기 제거 (단계 전환은 [이전]/[다음] 및 단계 버튼으로 조작)
    function syncKbdCompact_() {
      if (!dockEl) return;
      var ae = document.activeElement;
      var isTyping = Boolean(ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA") && ae.type !== "checkbox");
      dockEl.classList.toggle("is-kbd-compact", Boolean(isTyping && (window.innerWidth || 1024) <= 768));
    }
    document.addEventListener("focusin", syncKbdCompact_, true);
    document.addEventListener("focusout", function () { setTimeout(syncKbdCompact_, 60); }, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") {
        var openSet = document.getElementById("sciSettingsSheet");
        if (openSet && openSet.classList.contains("is-open")) {
          SCI_UI.closeSettings();
          return;
        }
        if (helpEnabled) { window.__sciSetHelpMode_(false, true); return; }
      }
      if (!helpEnabled || !activeSteps.length) return;
      var tag = (document.activeElement && document.activeElement.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (ev.key === "ArrowRight") { visitedStepsMap[activeViewKey + ":" + activeIdx] = true; selectStep_((activeIdx + 1) % activeSteps.length, true, false); }
      else if (ev.key === "ArrowLeft") { selectStep_((activeIdx - 1 + activeSteps.length) % activeSteps.length, true, false); }
    });
    window.addEventListener("scroll", function () { schedulePos_(true); }, { passive: true });
    window.addEventListener("resize", function () { syncMobSlimClass_(); schedulePos_(true); }, { passive: true });

    syncButtons_();
    if (helpEnabled) {
      setTimeout(function () { window.__sciRefreshHelp_(true); }, 240);
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    ensureSettingsSheet_();
    enhanceParentChrome_();
    initSciScrollProgFallback_();
    initSciParentHelper_();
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
    var isReadRetryOk = (method === "loginAndGetScienceReport" || method === "getScienceParentPushStatus" || method === "getScienceHandoutFile");
    var runParentAttempt = function (attempt) {
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 30000) : null;
      var opts = {
        method: "POST",
        mode: "cors",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "v2_sci_rpc",
          method: method,
          args: Array.isArray(args) ? args : []
        })
      };
      if (ctrl) opts.signal = ctrl.signal;
      return fetch(EDGE_API_URL, opts).then(function (resp) {
        if (tm) clearTimeout(tm);
        if (isReadRetryOk && resp.status >= 502 && resp.status <= 504 && attempt < 2) {
          return new Promise(function (r) { setTimeout(r, 800); }).then(function () { return runParentAttempt(attempt + 1); });
        }
        return resp.text().then(function (txt) {
          var json = null;
          try { json = JSON.parse(txt); } catch (_) { throw new Error("서버 응답 해석 실패 (HTTP " + resp.status + ")"); }
          if (!json || !json.success) {
            throw new Error((json && json.message) || "서버 요청에 실패했습니다.");
          }
          return json.result;
        });
      }, function (err) {
        if (tm) clearTimeout(tm);
        if (isReadRetryOk && err && err.name !== "AbortError" && attempt < 2) {
          return new Promise(function (r) { setTimeout(r, 900); }).then(function () { return runParentAttempt(attempt + 1); });
        }
        if (err && err.name === "AbortError") {
          throw new Error("서버 응답 시간이 초과되었습니다(30초). 잠시 후 다시 시도해 주세요.");
        }
        throw err;
      });
    };
    runParentAttempt(1).then(succeed, fail);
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

  // =========================================================================
  // Living Cat Choreography Engine (5 varied styles + quiet idle micro-life)
  // Login screens stay 100% cat-free via body.sci-is-login-stage guard.
  // =========================================================================
  (function initSciLivingCats_() {
    if (window.__SCI_LIVING_CATS_INIT__) return;
    window.__SCI_LIVING_CATS_INIT__ = true;
    var activeCtrl_ = null;
    var syncMochiFn_ = null;
    var lastStyle_ = "";
    var history_ = [];

    function isDark_() {
      return document.documentElement.getAttribute("data-sci-theme") === "dark";
    }
    function isLoginStage_() {
      return Boolean(document.body && document.body.classList.contains("sci-is-login-stage"));
    }
    function isReduced_() {
      try { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { return false; }
    }
    function isPaused_() {
      try { return localStorage.getItem("SCI_MOTION_PAUSED") === "1"; } catch (_) { return false; }
    }
    function isLiveOk_() {
      return !isLoginStage_() && !document.hidden && !isReduced_() && !isPaused_();
    }
    function setStripFrame_(el, idx, total) {
      if (!el || total <= 1) return;
      var i = Math.max(0, Math.min(total - 1, idx));
      el.dataset.catFrame = String(i);
      if (el._catImg) {
        el._catImg.style.transform = "translate3d(" + (-(i * 100) / total).toFixed(4) + "%,0,0)";
      }
    }
    function createSpriteEl_(cls, url, total, initIdx, label) {
      var el = document.createElement("span");
      el.className = cls + " sci-cat-sp";
      var img = document.createElement("img");
      img.className = "sci-cat-strip-img";
      img.src = url;
      img.alt = "";
      img.decoding = "sync";
      img.draggable = false;
      img.style.width = (total * 100) + "%";
      img.style.height = "100%";
      el._catImg = img;
      el.appendChild(img);
      if (label) el.setAttribute("aria-label", label);
      else el.setAttribute("aria-hidden", "true");
      setStripFrame_(el, initIdx || 0, total);
      return el;
    }

    function pickStyle_(dx) {
      var pool = Math.abs(dx) > 100
        ? ["sprint_skid", "double_hop", "stalk_pounce", "hop"]
        : ["hop", "stalk_pounce", "double_hop", "sprint_skid"];
      var filtered = pool.filter(function (s) { return s !== lastStyle_; });
      var chosen = filtered[history_.length % filtered.length] || pool[0];
      return chosen;
    }

    function attachRailChoreo_(container, actor, inner, targets, initIdx, actorW, tag, slotFracs) {
      var curIdx = initIdx || 0;
      var curX = 0;
      var rafId = 0;
      var settleTimer = 0;
      var landingTimer = 0;
      var idleSubTimer = 0;
      var idleTimer = 0;
      var movingToIdx = -1;
      var lastPeekTs = 0;
      var spTick = 0;

      function stopTimers_() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        movingToIdx = -1;
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; }
        if (landingTimer) { clearTimeout(landingTimer); landingTimer = 0; }
        if (idleSubTimer) { clearTimeout(idleSubTimer); idleSubTimer = 0; }
      }
      function targetXOf_(idx) {
        var cr = container.getBoundingClientRect();
        if (!cr.width) return 4;
        if (slotFracs && slotFracs.length) {
          var frac = slotFracs[Math.max(0, Math.min(slotFracs.length - 1, idx))];
          return Math.max(4, Math.min(cr.width - actorW - 4, cr.width * frac - actorW * 0.5));
        }
        var tEl = targets[idx];
        if (!tEl) return 4;
        var tr = tEl.getBoundingClientRect();
        if (!tr.width) return 4;
        return Math.max(2, Math.min(cr.width - actorW - 2, (tr.left - cr.left) + tr.width * 0.5 - actorW * 0.5));
      }
      function snap_(idx) {
        stopTimers_();
        curIdx = idx;
        curX = targetXOf_(idx);
        actor.style.left = curX.toFixed(1) + "px";
        actor.style.transform = "translate3d(0,0,0)";
        inner.style.transform = "scaleX(1)";
        setStripFrame_(inner, 22, 23);
      }
      function spawnSkidSpark_() {
        var s = document.createElement("span");
        s.className = "sci-cat-spark";
        actor.appendChild(s);
        setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 280);
      }
      function scheduleIdle_() {
        clearTimeout(idleTimer);
        var wait = 10000 + ((history_.length * 1373) % 4000);
        idleTimer = setTimeout(function () {
          if (!isLiveOk_() || rafId) { scheduleIdle_(); return; }
          var gesture = (++spTick) % 3;
          if (gesture === 0) {
            inner.style.transform = "scale(1.04, 0.96)";
            idleSubTimer = setTimeout(function () {
              idleSubTimer = 0;
              if (rafId) return;
              inner.style.transform = "scaleX(1)";
            }, 380);
          } else if (gesture === 1) {
            inner.style.transform = "rotate(" + (spTick % 2 ? 5 : -5) + "deg)";
            idleSubTimer = setTimeout(function () {
              idleSubTimer = 0;
              if (rafId) return;
              inner.style.transform = "scaleX(1)";
            }, 460);
          } else {
            setStripFrame_(inner, 21, 23);
            idleSubTimer = setTimeout(function () {
              idleSubTimer = 0;
              if (rafId) return;
              setStripFrame_(inner, 22, 23);
            }, 620);
          }
          scheduleIdle_();
        }, wait);
      }

      function moveTo_(idx, forcedStyle) {
        var startX = curX || targetXOf_(curIdx);
        var endX = targetXOf_(idx);
        var dx = endX - startX;
        if (!forcedStyle && rafId && movingToIdx === idx) return;
        var sameSlot = (idx === curIdx && Math.abs(dx) < 8);
        if (!forcedStyle && sameSlot && tag === "teacher_nav") return;
        if (!forcedStyle && sameSlot && (Date.now() - lastPeekTs) < 900) return;

        stopTimers_();
        curIdx = idx;

        if (!isLiveOk_()) {
          snap_(idx);
          return;
        }
        var style = forcedStyle || (sameSlot ? "turn_peek" : pickStyle_(dx));
        if (!forcedStyle && tag === "teacher_nav" && Math.abs(dx) < 160 && style === "stalk_pounce") {
          style = "hop";
        }
        lastStyle_ = style;
        history_.push(style);
        if (history_.length > 24) history_.shift();

        if (style === "turn_peek") {
          lastPeekTs = Date.now();
          setStripFrame_(inner, 21, 23);
          inner.style.transform = "translateY(-3px) scale(1.08, 0.92)";
          landingTimer = setTimeout(function () {
            landingTimer = 0;
            if (rafId) return;
            inner.style.transform = "scaleX(1)";
          }, 160);
          settleTimer = setTimeout(function () {
            settleTimer = 0;
            if (rafId) return;
            setStripFrame_(inner, 22, 23);
          }, 640);
          return;
        }

        var dir = dx >= 0 ? 1 : -1;
        var dist = Math.abs(dx);
        var dur = style === "stalk_pounce"
          ? Math.min(1180, Math.max(760, dist * 1.45))
          : style === "sprint_skid"
            ? Math.min(920, Math.max(540, dist * 1.05))
            : style === "double_hop"
              ? Math.min(980, Math.max(600, dist * 1.25))
              : Math.min(680, Math.max(420, dist * 0.95));
        var t0 = performance.now();
        var skidDone = false;
        movingToIdx = idx;

        var isTopBar = (tag === "teacher_nav");
        var step = function (now) {
          var elapsed = Math.max(0, (now - t0) / 1000);
          var t = Math.max(0, Math.min(1, (now - t0) / dur));
          var cx = startX;
          var yOff = 0;
          var sx = 1, sy = 1, rot = 0;
          var fIdx = 0;

          if (style === "hop") {
            if (t < 0.12) {
              cx = startX; sy = 0.86; sx = 1.12; fIdx = 0;
            } else {
              var u = (t - 0.12) / 0.88;
              cx = startX + dx * u;
              yOff = -4 * (isTopBar ? 8 : Math.min(26, 13 + dist * 0.03)) * u * (1 - u);
              fIdx = 6 + Math.min(8, Math.floor(u * 9));
              sx = 0.96; sy = 1.05;
            }
          } else if (style === "sprint_skid") {
            var easeS = t < 0.82 ? (t / 0.82) * 0.94 : 0.94 + 0.06 * (1 - Math.pow(1 - (t - 0.82) / 0.18, 2));
            cx = startX + dx * easeS;
            fIdx = Math.floor(elapsed * 20) % 21;
            if (t >= 0.82) {
              rot = -9;
              if (!skidDone) { skidDone = true; spawnSkidSpark_(); }
            }
          } else if (style === "stalk_pounce") {
            if (t < 0.45) {
              var u1 = t / 0.45;
              cx = startX + dx * 0.28 * u1;
              sy = 0.91; sx = 1.06;
              fIdx = Math.floor(elapsed * 10) % 6;
            } else if (t < 0.56) {
              cx = startX + dx * 0.28;
              sy = 0.85; sx = 1.12;
              rot = Math.sin(((t - 0.45) / 0.11) * Math.PI) * 2.5;
              fIdx = 0;
            } else {
              var u2 = (t - 0.56) / 0.44;
              cx = startX + dx * (0.28 + 0.72 * u2);
              yOff = -4 * (isTopBar ? 9 : Math.min(28, 15 + dist * 0.03)) * u2 * (1 - u2);
              fIdx = 7 + Math.min(7, Math.floor(u2 * 8));
            }
          } else {
            // double_hop
            var easeH = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
            cx = startX + dx * easeH;
            yOff = -Math.abs(Math.sin(t * Math.PI * 2)) * (isTopBar ? 7 : Math.min(20, 10 + dist * 0.025));
            fIdx = 4 + (Math.floor(elapsed * 18) % 12);
          }

          curX = cx;
          actor.style.left = cx.toFixed(1) + "px";
          actor.style.transform = "translate3d(0," + yOff.toFixed(1) + "px,0)";
          inner.style.transform = "scaleX(" + (dir * sx).toFixed(3) + ") scaleY(" + sy.toFixed(3) + ") rotate(" + rot.toFixed(1) + "deg)";
          setStripFrame_(inner, fIdx, 23);

          if (t < 1) {
            rafId = requestAnimationFrame(step);
          } else {
            rafId = 0;
            movingToIdx = -1;
            curX = endX;
            actor.style.left = endX.toFixed(1) + "px";
            actor.style.transform = "translate3d(0,0,0)";
            inner.style.transform = "scaleX(1) scale(1.12, 0.88)";
            setStripFrame_(inner, 21, 23);
            landingTimer = setTimeout(function () {
              landingTimer = 0;
              if (rafId) return;
              inner.style.transform = "scaleX(1)";
            }, 140);
            settleTimer = setTimeout(function () {
              settleTimer = 0;
              if (rafId) return;
              setStripFrame_(inner, 22, 23);
            }, 680);
          }
        };
        rafId = requestAnimationFrame(step);
      }

      scheduleIdle_();
      return {
        moveTo: moveTo_,
        snap: snap_,
        getIdx: function () { return curIdx; },
        getX: function () { return curX; },
        isAnimating: function () { return Boolean(rafId); },
        isDetached: function () { return !actor.isConnected; },
        tag: tag
      };
    }

    var ROADMAP_COURSE_META_ = {
      step:          { frac: 0.14, stage: 1, label: "STEP 물리" },
      phys_high:     { frac: 0.36, stage: 2, label: "물리학(상)" },
      phys_low:      { frac: 0.48, stage: 2, label: "물리학(하)" },
      phys_ft:       { frac: 0.57, stage: 2, label: "물리학 FT" },
      phys_adv:      { frac: 0.72, stage: 3, label: "물리심화" },
      creative_mech: { frac: 0.80, stage: 3, label: "창의물리 역학" },
      creative:      { frac: 0.86, stage: 3, label: "창의물리 전자기" },
      tpl_mid:       { frac: 0.90, stage: 3, label: "TPL 중급" }
    };

    function syncRoadmapCompanionLane_(canvas, diagKey, isTeacherRm) {
      if (!canvas) return;
      var legacyActor = canvas.querySelector(".sci-cat-rm-actor");
      if (legacyActor && legacyActor.parentNode) legacyActor.parentNode.removeChild(legacyActor);
      var parent = canvas.parentNode;
      if (!parent) return;

      var lane = (canvas.nextSibling && canvas.nextSibling.nodeType === 1 && canvas.nextSibling.classList.contains("sci-cat-rm-lane"))
        ? canvas.nextSibling
        : parent.querySelector(".sci-cat-rm-lane");
      if (!lane) {
        lane = document.createElement("div");
        lane.className = "sci-cat-live sci-cat-rm-lane no-print" + (isTeacherRm ? " is-teacher-rm-lane" : " is-parent-rm-lane");
        lane.setAttribute("aria-hidden", "true");
        lane.innerHTML =
          '<div class="sci-cat-rm-track">' +
            '<span class="sci-cat-rm-axis"></span>' +
            '<span class="sci-cat-rm-fill"></span>' +
            '<span class="sci-cat-rm-dot" data-rm-dot="1" style="left:14%"></span>' +
            '<span class="sci-cat-rm-dot" data-rm-dot="2" style="left:48%"></span>' +
            '<span class="sci-cat-rm-dot" data-rm-dot="3" style="left:84%"></span>' +
          '</div>' +
          '<div class="sci-cat-rm-meta">' +
            '<span class="sci-cat-rm-stages">' +
              '<span class="sci-cat-rm-st" data-rm-stage="1">01 입문</span>' +
              '<span class="sci-cat-rm-st" data-rm-stage="2">02 정규·FT</span>' +
              '<span class="sci-cat-rm-st" data-rm-stage="3">03 심화·경시</span>' +
            '</span>' +
            '<span class="sci-cat-rm-readout"></span>' +
          '</div>';
        parent.insertBefore(lane, canvas.nextSibling);
      } else if (canvas.nextSibling !== lane) {
        parent.insertBefore(lane, canvas.nextSibling);
      }

      var track = lane.querySelector(".sci-cat-rm-track");
      if (!track) return;
      var actor = track.querySelector(".sci-cat-rm-actor");
      var inner = null;
      if (!actor) {
        actor = document.createElement("span");
        actor.className = "sci-cat-live sci-cat-rm-actor no-print" + (isTeacherRm ? " is-teacher-rm" : "");
        actor.setAttribute("aria-hidden", "true");
        var sh = document.createElement("span");
        sh.className = "sci-cat-contact-shadow";
        actor.appendChild(sh);
        inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-rm-mackerel.webp?v=cfac2676", 21, 17, "");
        actor.appendChild(inner);
        track.appendChild(actor);
      } else {
        inner = actor.querySelector(".sci-cat-sprite-inner");
      }

      var target = canvas.querySelector(".tr-tree-node.is-focused") ||
        canvas.querySelector(".tr-tree-node[class*='current']") ||
        canvas.querySelector(".tr-tree-node");
      if (!target) return;
      var courseId = target.getAttribute("data-tree-node") || "step";
      var meta = ROADMAP_COURSE_META_[courseId] || { frac: 0.14, stage: 1, label: "STEP 물리" };
      var trW = track.getBoundingClientRect().width;
      if (trW < 40) return;

      var sz = window.innerWidth <= 639 ? 42 : (isTeacherRm ? 52 : 46);
      var padX = sz * 0.5 + 6;
      var tx = Math.max(padX, Math.min(trW - padX, trW * meta.frac));

      var fillEl = lane.querySelector(".sci-cat-rm-fill");
      var fillW = Math.max(0, tx - 10).toFixed(1) + "px";
      if (fillEl && fillEl.style.width !== fillW) fillEl.style.width = fillW;

      var dots = lane.querySelectorAll(".sci-cat-rm-dot");
      for (var di = 0; di < dots.length; di++) {
        var dotStage = parseInt(dots[di].getAttribute("data-rm-dot") || "0", 10);
        var shouldDot = dotStage <= meta.stage;
        if (dots[di].classList.contains("is-active") !== shouldDot) {
          dots[di].classList.toggle("is-active", shouldDot);
        }
      }
      var stEls = lane.querySelectorAll(".sci-cat-rm-st");
      for (var si = 0; si < stEls.length; si++) {
        var stStage = parseInt(stEls[si].getAttribute("data-rm-stage") || "0", 10);
        var shouldSt = stStage === meta.stage;
        if (stEls[si].classList.contains("is-active") !== shouldSt) {
          stEls[si].classList.toggle("is-active", shouldSt);
        }
      }
      var readout = lane.querySelector(".sci-cat-rm-readout");
      if (readout && readout.textContent !== meta.label) readout.textContent = meta.label;

      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      var rm = window.__SCI_CAT_DIAG__[diagKey];
      if (!rm) {
        rm = {
          mounted: true,
          outsideCanvas: true,
          course: courseId,
          stage: meta.stage,
          label: meta.label,
          frame: 17,
          lastX: tx,
          targetX: tx,
          lastY: 0,
          raf: 0,
          tmr: 0,
          actorEl: actor
        };
        window.__SCI_CAT_DIAG__[diagKey] = rm;
      }

      if (rm.raf && rm.course === courseId && Math.abs(tx - rm.targetX) < 3 && rm.actorEl === actor) {
        return;
      }

      var prevX = rm.lastX;
      var moved = Boolean(rm.course && rm.course !== courseId && Math.abs(tx - prevX) > 6);
      rm.mounted = true;
      rm.outsideCanvas = true;
      rm.course = courseId;
      rm.stage = meta.stage;
      rm.label = meta.label;
      rm.targetX = tx;
      rm.actorEl = actor;

      if (rm.raf) { cancelAnimationFrame(rm.raf); rm.raf = 0; }
      if (rm.tmr) { clearTimeout(rm.tmr); rm.tmr = 0; }

      if (!moved || !isLiveOk_()) {
        actor.style.transform = "translate3d(" + (tx - sz * 0.5).toFixed(1) + "px,0px,0)";
        if (inner) { inner.style.transform = "scaleX(1)"; setStripFrame_(inner, 17, 21); }
        rm.lastX = tx;
        rm.lastY = 0;
        rm.frame = 17;
        return;
      }

      var dx = tx - prevX;
      var dist = Math.abs(dx);
      var dir = dx < -2 ? -1 : 1;
      var dur = Math.max(380, Math.min(680, 260 + dist * 1.1));
      var t0 = performance.now();
      actor.style.transform = "translate3d(" + (prevX - sz * 0.5).toFixed(1) + "px,0px,0)";

      function tick(now) {
        var p = Math.min(1, Math.max(0, (now - t0) / dur));
        var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        var cx = prevX + dx * e;
        var cy = -Math.sin(p * Math.PI) * 8;
        var rf = Math.floor(p * 16.99) % 17;
        actor.style.transform = "translate3d(" + (cx - sz * 0.5).toFixed(1) + "px," + cy.toFixed(1) + "px,0)";
        if (inner) {
          inner.style.transform = "scaleX(" + dir + ")";
          setStripFrame_(inner, rf, 21);
        }
        rm.lastX = cx;
        rm.lastY = cy;
        rm.frame = rf;
        if (p < 1) {
          rm.raf = requestAnimationFrame(tick);
        } else {
          rm.raf = 0;
          rm.lastX = tx;
          rm.lastY = 0;
          actor.style.transform = "translate3d(" + (tx - sz * 0.5).toFixed(1) + "px,0px,0)";
          if (inner) {
            inner.style.transform = "scaleX(1)";
            setStripFrame_(inner, 19, 21);
            rm.frame = 19;
            rm.tmr = setTimeout(function () {
              rm.tmr = 0;
              if (rm.raf) return;
              setStripFrame_(inner, 18, 21);
              rm.frame = 18;
              rm.tmr = setTimeout(function () {
                rm.tmr = 0;
                if (rm.raf) return;
                setStripFrame_(inner, 17, 21);
                rm.frame = 17;
              }, 540);
            }, 340);
          }
        }
      }
      rm.raf = requestAnimationFrame(tick);
    }

    function mountScrollMochi_() {
      if (!document.body || document.getElementById("sciCatMochiTop")) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "sciCatMochiTop";
      btn.className = "sci-cat-live sci-cat-mochi-top no-print";
      btn.title = "맨 위로 이동";
      btn.setAttribute("aria-label", "페이지 맨 위로 이동");
      var sp = createSpriteEl_("sci-cat-mochi-sp", "/assets/art/sci-cat-scroll-strip.webp?v=dc1d79b4", 4, 0, "");
      btn.appendChild(sp);
      document.body.appendChild(btn);

      var tmr = 0;
      var syncScroll_ = function () {
        var sy = window.scrollY || document.documentElement.scrollTop || 0;
        var show = !isLoginStage_() && sy >= 320;
        btn.classList.toggle("is-show", show);
      };
      syncMochiFn_ = syncScroll_;
      window.addEventListener("scroll", syncScroll_, { passive: true });
      btn.addEventListener("pointerenter", function () {
        if (!isLiveOk_()) return;
        setStripFrame_(sp, 1, 4);
      });
      btn.addEventListener("pointerleave", function () {
        setStripFrame_(sp, 0, 4);
      });
      btn.addEventListener("click", function () {
        clearTimeout(tmr);
        setStripFrame_(sp, 2, 4);
        window.scrollTo({ top: 0, behavior: isLiveOk_() ? "smooth" : "auto" });
        tmr = setTimeout(function () {
          setStripFrame_(sp, 3, 4);
          tmr = setTimeout(function () { setStripFrame_(sp, 0, 4); }, 900);
        }, 380);
      });
      syncScroll_();
    }

    
    function mountParentThemeCat_() {
      var hero = document.getElementById("sciHomeHero");
      var btn = hero ? hero.querySelector(".sci-theme-quick-btn") : null;
      if (!btn || btn.dataset.sciCatTheme === "1") return;
      btn.dataset.sciCatTheme = "1";
      var sp = createSpriteEl_("sci-cat-live sci-cat-theme-ico", "/assets/art/sci-cat-theme-strip.webp?v=66d042a1", 4, isDark_() ? 2 : 0, "");
      btn.innerHTML = "";
      btn.appendChild(sp);
      var syncThemeSprite_ = function () {
        setStripFrame_(sp, isDark_() ? 2 : 0, 4);
      };
      btn.addEventListener("pointerenter", function () {
        if (!isLiveOk_()) return;
        setStripFrame_(sp, isDark_() ? 3 : 1, 4);
      });
      btn.addEventListener("pointerleave", function () {
        syncThemeSprite_();
      });
      btn.addEventListener("click", function () {
        var goingDark = !isDark_();
        setStripFrame_(sp, goingDark ? 1 : 3, 4);
        setTimeout(syncThemeSprite_, 240);
      });
      if (typeof MutationObserver !== "undefined") {
        try {
          new MutationObserver(syncThemeSprite_).observe(document.documentElement, { attributes: true, attributeFilter: ["data-sci-theme"] });
        } catch (_) {}
      }
    }

    function mountParentHomeLedgeCat_() {
      var hero = document.getElementById("sciHomeHero");
      var grid = document.getElementById("sciIosAppGrid") || document.querySelector("#hubHomeBox .ios-app-grid");
      if (!hero || !grid || hero.parentNode.querySelector(".sci-cat-home-lane")) return;
      var lane = document.createElement("div");
      lane.className = "sci-cat-live sci-cat-home-lane no-print";
      lane.setAttribute("aria-hidden", "true");
      var actor = document.createElement("span");
      actor.className = "sci-cat-live sci-cat-rail-actor is-parent-ledge";
      actor.style.width = "76px";
      actor.style.height = "76px";
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-run-strip.webp?v=1e53336b", 23, 22, "");
      actor.appendChild(inner);
      var sh = document.createElement("span");
      sh.className = "sci-cat-contact-shadow";
      actor.appendChild(sh);
      lane.appendChild(actor);
      hero.parentNode.insertBefore(lane, grid);

      var tiles = Array.prototype.slice.call(grid.querySelectorAll(".ios-app-item"));
      var ctrl = attachRailChoreo_(lane, actor, inner, tiles, 1, 76, "parent_ledge", [0.12, 0.37, 0.63, 0.88]);
      activeCtrl_ = ctrl;
      tiles.forEach(function (tile, idx) {
        tile.addEventListener("pointerenter", function (ev) {
          if (ev.pointerType === "touch" || !isLiveOk_()) return;
          ctrl.moveTo(idx);
        });
        tile.addEventListener("focus", function () {
          if (isLiveOk_()) ctrl.moveTo(idx);
        });
      });
      window.addEventListener("resize", function () { ctrl.snap(ctrl.getIdx()); }, { passive: true });
      requestAnimationFrame(function () { ctrl.snap(1); });
    }

    function mountParentRoadmapCat_() {
      ["hubTreeRailInner", "parentTreeRailInner"].forEach(function (railId) {
        var railInner = document.getElementById(railId);
        if (!railInner) return;
        var rafQueued = false;
        function scheduleSync_() {
          if (rafQueued) return;
          rafQueued = true;
          requestAnimationFrame(function () {
            rafQueued = false;
            syncCanvas_();
          });
        }
        function syncCanvas_() {
          var canvas = railInner.querySelector(".tr-tree-canvas");
          if (!canvas) return;
          var key = (railId === "hubTreeRailInner") ? "rm_hub" : "rm";
          syncRoadmapCompanionLane_(canvas, key, false);
          if (key === "rm_hub" && window.__SCI_CAT_DIAG__ && window.__SCI_CAT_DIAG__.rm_hub) {
            window.__SCI_CAT_DIAG__.rm = window.__SCI_CAT_DIAG__.rm_hub;
          }
        }
        if (railInner.dataset.sciCatRmObs !== "1") {
          railInner.dataset.sciCatRmObs = "1";
          if (typeof MutationObserver !== "undefined") {
            try {
              new MutationObserver(scheduleSync_)
                .observe(railInner, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
            } catch (_) {}
          }
          window.addEventListener("resize", scheduleSync_, { passive: true });
        }
        syncCanvas_();
      });
    }

    function mountParentAttCat_() {
      var calCard = document.getElementById("attCalendarCard");
      var vidWrap = document.getElementById("attVideoCards");
      if (!calCard || calCard.dataset.sciCatAtt === "1") return;
      calCard.dataset.sciCatAtt = "1";
      var lane = document.createElement("div");
      lane.className = "sci-cat-live sci-cat-att-lane no-print";
      lane.setAttribute("aria-hidden", "true");
      var actor = document.createElement("span");
      actor.className = "sci-cat-att-actor";
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-att-fold.webp?v=b047de35", 8, 0, "");
      actor.appendChild(inner);
      var shAtt = document.createElement("span");
      shAtt.className = "sci-cat-contact-shadow";
      actor.appendChild(shAtt);
      lane.appendChild(actor);
      calCard.parentNode.insertBefore(lane, calCard);

      var curX = 12;
      var raf = 0;
      var seqTmr = 0;
      var vidLoop = 0;
      var attState_ = { mounted: true, frame: 0, playing: false };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.att = attState_;

      function setAttFrame_(idx) {
        attState_.frame = idx;
        setStripFrame_(inner, idx, 8);
      }
      function moveToCell_(cell) {
        if (!cell) return;
        var lr = lane.getBoundingClientRect();
        var cr = cell.getBoundingClientRect();
        if (lr.width < 20 || cr.width < 10) return;
        var sz = 56;
        var endX = Math.max(4, Math.min(lr.width - sz - 4, cr.left - lr.left + cr.width * 0.5 - sz * 0.5));
        var dx = endX - curX;
        var dir = dx < -6 ? -1 : 1;
        cancelAnimationFrame(raf);
        clearTimeout(seqTmr);
        if (Math.abs(dx) < 6 || !isLiveOk_()) {
          curX = endX;
          actor.style.transform = "translate3d(" + curX.toFixed(1) + "px,0,0)";
          inner.style.transform = "scaleX(1)";
          setAttFrame_(1);
          seqTmr = setTimeout(function () {
            setAttFrame_(2);
            seqTmr = setTimeout(function () { setAttFrame_(attState_.playing ? 4 : 0); }, 480);
          }, 120);
          return;
        }
        var startX = curX;
        var t0 = performance.now();
        var dur = Math.max(340, Math.min(560, 240 + Math.abs(dx) * 0.55));
        setAttFrame_(3);
        function tick(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / dur));
          var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          curX = startX + dx * e;
          var lift = Math.sin(p * Math.PI) * 14;
          actor.style.transform = "translate3d(" + curX.toFixed(1) + "px," + (-lift).toFixed(1) + "px,0)";
          inner.style.transform = "scaleX(" + dir + ")";
          if (p < 1) {
            raf = requestAnimationFrame(tick);
          } else {
            raf = 0;
            actor.style.transform = "translate3d(" + endX.toFixed(1) + "px,0,0)";
            inner.style.transform = "scaleX(1)";
            setAttFrame_(1);
            seqTmr = setTimeout(function () {
              setAttFrame_(2);
              seqTmr = setTimeout(function () { setAttFrame_(attState_.playing ? 4 : 0); }, 480);
            }, 120);
          }
        }
        raf = requestAnimationFrame(tick);
      }
      function syncVideoPlaying_() {
        var playing = Boolean(vidWrap && vidWrap.querySelector(".vid-card.is-playing"));
        attState_.playing = playing;
        if (playing && !vidLoop) {
          var vf = 4;
          setAttFrame_(vf);
          vidLoop = setInterval(function () {
            if (document.hidden || !isLiveOk_()) return;
            vf = vf >= 7 ? 4 : vf + 1;
            setAttFrame_(vf);
          }, 240);
        } else if (!playing && vidLoop) {
          clearInterval(vidLoop);
          vidLoop = 0;
          setAttFrame_(0);
        }
      }
      calCard.addEventListener("click", function (ev) {
        var cell = ev.target && ev.target.closest ? ev.target.closest(".att-cal-cell.is-cur") : null;
        if (cell) moveToCell_(cell);
      });
      if (vidWrap && typeof MutationObserver !== "undefined") {
        try {
          new MutationObserver(syncVideoPlaying_).observe(vidWrap, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
        } catch (_) {}
        vidWrap.addEventListener("click", function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
          if (!b) return;
          if (/신청|연장/.test(b.textContent || "")) {
            clearTimeout(seqTmr);
            setAttFrame_(2);
            seqTmr = setTimeout(function () { setAttFrame_(attState_.playing ? 4 : 5); }, 480);
          }
        });
      }
      requestAnimationFrame(function () {
        var sel = calCard.querySelector(".att-cal-cell.is-selected, .att-cal-cell.has-rec, .att-cal-cell.is-today");
        if (sel) moveToCell_(sel);
        syncVideoPlaying_();
      });
    }

    function ensureRoleExtras_() {
      mountParentThemeCat_();
      mountParentRoadmapCat_();
      mountParentAttCat_();
    }

    function bootRole_() {
      var hero = document.getElementById("sciHomeHero");
      ensureRoleExtras_();
      if (!hero) return false;
      mountParentHomeLedgeCat_();
      return true;
    }

    var bootTries = 0;
    function tryBoot_() {
      bootRole_();
      mountScrollMochi_();
      bootTries++;
      if (bootTries < 6 && !activeCtrl_) setTimeout(tryBoot_, 450);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tryBoot_);
    else tryBoot_();
    var wasLogin_ = isLoginStage_();
    var extrasTimer_ = 0;
    function scheduleExtras_() {
      clearTimeout(extrasTimer_);
      extrasTimer_ = setTimeout(function () {
        if (!isLoginStage_()) ensureRoleExtras_();
      }, 80);
    }
    if (typeof MutationObserver !== "undefined") {
      try {
        new MutationObserver(function () {
          if (activeCtrl_ && activeCtrl_.isDetached && activeCtrl_.isDetached()) activeCtrl_ = null;
          if (!activeCtrl_) bootRole_();
          else scheduleExtras_();
          var nowLogin = isLoginStage_();
          if (wasLogin_ && !nowLogin && activeCtrl_) {
            requestAnimationFrame(function () {
              if (activeCtrl_ && (!activeCtrl_.isAnimating || !activeCtrl_.isAnimating())) activeCtrl_.snap(activeCtrl_.getIdx());
            });
            setTimeout(function () {
              if (activeCtrl_ && (!activeCtrl_.isAnimating || !activeCtrl_.isAnimating())) activeCtrl_.snap(activeCtrl_.getIdx());
            }, 220);
          }
          wasLogin_ = nowLogin;
          if (syncMochiFn_) syncMochiFn_();
        }).observe(document.body || document.documentElement, { attributes: true, attributeFilter: ["class"], childList: true });
      } catch (_) {}
    }

    window.__SCI_LIVING_CATS__ = {
      getLastStyle: function () { return lastStyle_; },
      getHistory: function () { return history_.slice(); },
      triggerStyle: function (styleName, idx) { if (activeCtrl_) activeCtrl_.moveTo(idx, styleName); },
      refresh: function () {
        ensureRoleExtras_();
        if (activeCtrl_ && activeCtrl_.syncActive) activeCtrl_.syncActive();
      },
      getState: function () {
        var diag = window.__SCI_CAT_DIAG__ || {};
        return {
          role: "parent",
          loginStage: isLoginStage_(),
          hasRailActor: Boolean(activeCtrl_),
          railX: activeCtrl_ ? activeCtrl_.getX() : 0,
          lastStyle: lastStyle_,
          history: history_.slice(),
          diag: diag
        };
      }
    };
  })();

})();
