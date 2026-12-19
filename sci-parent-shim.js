/* 임초롱Tr. 물리 · 학부모·학생 전용 경량 엣지 심 (교사 영역 100% 물리 분리) */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var BUILD_TAG = "20261219131244";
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
        artCol.id = "sciAtelierStage";
        artCol.className = "sci-login-art is-parent-art no-print";
        artCol.setAttribute("data-spread", "0");
        artCol.setAttribute("aria-label", "CMS 주말과학 인터랙티브 물리 아틀리에");
        var isInitDark = document.documentElement.getAttribute("data-sci-theme") === "dark";
        artCol.innerHTML =
          '<img class="sci-at-base-img" id="sciAtelierBaseImg" src="' + (isInitDark ? "/assets/art/sci-phys-login-dark.webp" : "/assets/art/sci-phys-parent-poster.webp") + '" alt="" fetchpriority="high" decoding="async">' +
          '<canvas class="sci-at-canvas" id="sciAtelierCanvas" aria-hidden="true"></canvas>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierBook" title="책장을 눌러 다음 물리 노트로 넘겨 보세요" aria-label="물리 노트 책장 넘기기"></button>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierPrismBtn" title="유리 프리즘 · 볼록렌즈 굴절광 보기" aria-label="유리 프리즘과 볼록렌즈"></button>' +
          '<button type="button" class="sci-at-hit" id="sciAtelierGyroBtn" title="황동 자이로스코프 · 다음 물리 도면 펼침 보기" aria-label="황동 자이로스코프"></button>' +
          '<div class="sci-at-folio-bar" id="sciAtelierFolioBar">' +
            '<div class="sci-at-folio-pill" role="tablist" aria-label="물리 아틀리에 노트 페이지">' +
              '<button type="button" class="sci-at-dot active" data-at-spread="0" aria-selected="true" aria-label="1장 단진자·파동">1</button>' +
              '<button type="button" class="sci-at-dot" data-at-spread="1" aria-selected="false" aria-label="2장 빗면 도르래·자기장">2</button>' +
              '<button type="button" class="sci-at-dot" data-at-spread="2" aria-selected="false" aria-label="3장 프리즘 광학·타원 궤도">3</button>' +
            '</div>' +
            '<button type="button" class="sci-at-turn-btn" id="sciAtelierNextBtn">' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M9 10h6"/><path d="M13 7l3 3-3 3"/></svg>' +
              '<span>책장 넘기기</span>' +
            '</button>' +
          '</div>';
        var bodyCol = document.createElement("div");
        bodyCol.className = "sci-login-body";

        var brandRow = document.createElement("div");
        brandRow.className = "sci-login-brand-row no-print";
        brandRow.innerHTML =
          '<div class="sci-login-brand-left">' +
            '<span class="sci-cms-logo-box is-md" role="img" aria-label="CMS"></span>' +
            '<span class="sci-login-campus-pill">주말과학 · 물리학</span>' +
          '</div>';
        bodyCol.appendChild(brandRow);

        while (loginBox.firstChild) {
          bodyCol.appendChild(loginBox.firstChild);
        }

        var foot = document.createElement("div");
        foot.className = "sci-login-foot no-print";
        foot.innerHTML = '<span class="sci-edge-dot"></span><span>CMS 주말과학 · 학부모 · 학생 전용 포털</span>';
        bodyCol.appendChild(foot);

        splitGrid.appendChild(artCol);
        splitGrid.appendChild(bodyCol);
        loginBox.appendChild(splitGrid);
        bindParentPhysicsAtelier_();
      }

      var hubBox = document.getElementById("hubHomeBox");
      if (hubBox && !hubBox.querySelector(".sci-home-hero")) {
        hubBox.classList.add("has-sci-hub-art", "has-sci-folio-hero");
        var heroEl = document.createElement("div");
        heroEl.id = "sciHomeHero";
        heroEl.className = "sci-home-hero";
        heroEl.innerHTML =
          '<div class="sci-home-stage" id="sciHomeStage">' +
            '<div class="sci-home-scene-box" id="sciHomeSceneBox">' +
              '<img class="sci-home-plate" id="sciHomePlateImg" src="/assets/art/sci-home-folio-banner.webp" alt="" decoding="async">' +
              '<canvas class="sci-home-draft-canvas" id="sciHomeDraftCanvas" aria-hidden="true"></canvas>' +
              '<div class="sci-home-scene-fade" aria-hidden="true"></div>' +
              '<button type="button" class="sci-home-book-hit" id="sciHomeBookBtn" title="클릭하여 물리 학습 노트 책장 넘기기" aria-label="물리 학습 노트 책장 넘기기"></button>' +
            '</div>' +
            '<div class="sci-home-readability-veil" aria-hidden="true"></div>' +
          '</div>' +
          '<div class="sci-home-top-row no-print">' +
            '<div class="sci-cms-lockup-inline">' +
              '<span class="sci-cms-logo-box is-sm" role="img" aria-label="CMS"></span>' +
              '<span class="sci-login-campus-pill">주말과학 · 물리학</span>' +
            '</div>' +
          '</div>';
        var greetEl = hubBox.querySelector(".hub-stu-greeting");
        var metaEl = hubBox.querySelector(".hub-stu-meta");
        if (greetEl) heroEl.appendChild(greetEl);
        var metaRow = document.createElement("div");
        metaRow.className = "sci-hub-meta-row";
        if (metaEl) metaRow.appendChild(metaEl);
        var cap = document.createElement("div");
        cap.id = "sciHomeDraftCaption";
        cap.className = "sci-home-draft-caption";
        cap.setAttribute("aria-live", "polite");
        cap.innerHTML = '<span class="sci-home-draft-dot"></span><span id="sciHomeDraftCaptionTxt"></span>';
        metaRow.appendChild(cap);
        heroEl.appendChild(metaRow);
        hubBox.insertBefore(heroEl, hubBox.firstChild);

        bindSciHomeHero_();
        bindSciHomeTiles_();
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
  // (cms-pc.github.io와 디자인·모션 엔진 양방향 공유, CMS 주말과학 물리 실사 3펼침 전용)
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
      "/assets/art/sci-phys-parent-poster.webp",
      "/assets/art/sci-atelier-p2-open.webp",
      "/assets/art/sci-atelier-p3-open.webp"
    ];
    var spreadTex = [null, null, null];
    var curtainTex = null;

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
    var dots = Array.prototype.slice.call(stage.querySelectorAll("[data-at-spread]"));

    function isDark_() {
      return document.documentElement.getAttribute("data-sci-theme") === "dark";
    }
    function syncThemeMode_() {
      var dark = isDark_();
      if (baseImgEl) {
        var want = dark ? "/assets/art/sci-phys-login-dark.webp" : "/assets/art/sci-phys-parent-poster.webp";
        if (baseImgEl.getAttribute("src") !== want) baseImgEl.setAttribute("src", want);
      }
      if (folioBar) folioBar.style.display = dark ? "none" : "flex";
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

        // 에메랄드 볼록렌즈 중심 굴절광 (404, 526)
        var gEm = c.createRadialGradient(402 + sx * 0.8, 522 + sy, 6, 404 + sx * 0.8, 532 + sy, 98);
        gEm.addColorStop(0, "rgba(110, 231, 183, " + (0.32 * effP).toFixed(3) + ")");
        gEm.addColorStop(0.48, "rgba(236, 253, 245, " + (0.16 * effP).toFixed(3) + ")");
        gEm.addColorStop(1, "rgba(16, 185, 129, 0)");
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

      var gTeal = c.createRadialGradient(246 + px, 648 + py, 6, 215 + px, 725 + py, 145);
      gTeal.addColorStop(0, "rgba(104, 232, 212, " + (0.28 * effP).toFixed(3) + ")");
      gTeal.addColorStop(0.48, "rgba(56, 189, 248, " + (0.14 * effP).toFixed(3) + ")");
      gTeal.addColorStop(1, "rgba(20, 184, 166, 0)");
      c.fillStyle = gTeal;
      c.beginPath(); c.ellipse(215 + px, 725 + py, 136, 56, -0.58, 0, Math.PI * 2); c.fill();

      var gLens = c.createRadialGradient(382 - px * 0.6, 712 + py, 8, 376, 712, 106);
      gLens.addColorStop(0, "rgba(226, 248, 255, " + (0.22 * effP).toFixed(3) + ")");
      gLens.addColorStop(0.55, "rgba(94, 234, 212, " + (0.10 * effP).toFixed(3) + ")");
      gLens.addColorStop(1, "rgba(94, 234, 212, 0)");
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
        c.fillStyle = "rgba(220, 248, 242, " + al.toFixed(3) + ")";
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

      if (isDark_()) {
        if (!reduced) drawDarkPhysicsAmbience_(ctx, tSec);
      } else {
        var curtGust = reduced ? 0 : gustAt_(tSec);
        var bookGust = reduced ? 0 : gustAt_(tSec - 0.24);
        var flutter = 0.5 + 0.5 * Math.sin(tSec * 1.92 + Math.sin(tSec * 0.68) * 0.75);
        var breezeLift = reduced ? 0 : (0.006 + bookGust * (0.018 + 0.020 * flutter));

        if (!reduced && canvasReady) {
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
            var idleLift = reduced ? 0 : (breezeLift * smFade);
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
        if (!reduced && canvasReady) {
          drawLightPhysicsAmbience_(ctx, tSec, curtGust);
        }
      }

      var keep = loginVisible && (!reduced || Boolean(anim) || Math.abs(hoverCur - effHoverTarget) > 0.0005 || prismEnergy > 0.004 || gyroEnergy > 0.004);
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
      if (isDark_()) { prismTarget = 0.85; gyroTarget = 0.75; kick_(); return; }
      var nextSp = ((targetIdx % 3) + 3) % 3;
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      if (logicalCur === nextSp) return;
      syncDots_(nextSp);
      hoverTarget = 0;
      if (reduced || !canvasReady) {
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
          canvasReady = true;
          kick_();
        }
      };
      im.src = url;
    });

    if (bookBtn) {
      bookBtn.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { hoverTarget = 0.135; kick_(); } });
      bookBtn.addEventListener("pointerleave", function () { hoverTarget = 0; kick_(); });
      bookBtn.addEventListener("click", function () {
        var cur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
        turnToSpread_(cur + 1, 1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { hoverTarget = 0.11; kick_(); } });
      nextBtn.addEventListener("pointerleave", function () { hoverTarget = 0; kick_(); });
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
      prismBtn.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { prismTarget = 0.72; kick_(); } });
      prismBtn.addEventListener("click", function () { prismTarget = 1.0; kick_(); });
    }
    if (gyroBtn) {
      gyroBtn.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { gyroTarget = 0.75; kick_(); } });
      gyroBtn.addEventListener("click", function () {
        gyroTarget = 1.0;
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
      if (isStageVisible) kick_();
    });
    if (typeof IntersectionObserver !== "undefined") {
      try {
        var io = new IntersectionObserver(function (entries) {
          isStageVisible = Boolean(entries && entries[0] && entries[0].isIntersecting);
          if (isStageVisible) kick_();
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
    function composePage_(basePaper, drawFn) {
      var oc = document.createElement("canvas");
      oc.width = TEX_W; oc.height = TEX_H;
      var c = oc.getContext("2d");
      c.drawImage(basePaper, 0, 0);
      c.save();
      c.globalCompositeOperation = "multiply";
      c.lineCap = "round";
      c.lineJoin = "round";
      drawFn(c, TEX_W, TEX_H);
      c.restore();
      return oc;
    }
    function drawHeader_(c, w, isRight) {
      c.strokeStyle = "rgba(38, 50, 62, 0.24)";
      c.lineWidth = 3.0;
      c.beginPath(); c.moveTo(46, 72); c.lineTo(w - 46, 72); c.stroke();
      c.fillStyle = "rgba(20, 83, 77, 0.82)";
      c.beginPath(); c.arc(isRight ? (w - 54) : 54, 50, 5.5, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "rgba(38, 50, 62, 0.44)";
      c.lineWidth = 4.4;
      c.beginPath();
      if (isRight) { c.moveTo(w - 72, 50); c.lineTo(w - 168, 50); }
      else { c.moveTo(72, 50); c.lineTo(176, 50); }
      c.stroke();
    }
    function buildPhysicsSpreads_(baseL, baseR) {
      var ink = "rgba(34, 44, 54, 0.64)";
      var inkSoft = "rgba(42, 54, 66, 0.30)";
      var tl = "rgba(20, 83, 77, 0.84)";
      var tlSoft = "rgba(20, 83, 77, 0.17)";
      var tlMid = "rgba(20, 83, 77, 0.38)";

      // Spread 0: 기본 펼침 (프리즘 광학 굴절 + 조화 진동·단진자)
      var s0L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        c.strokeStyle = ink; c.lineWidth = 3.8;
        c.beginPath(); c.moveTo(210, 174); c.lineTo(106, 396); c.lineTo(314, 396); c.closePath(); c.stroke();
        c.strokeStyle = inkSoft; c.lineWidth = 2.8;
        c.beginPath(); c.moveTo(54, 314); c.lineTo(154, 294); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 3.6;
        c.beginPath();
        c.moveTo(154, 294); c.lineTo(256, 276); c.lineTo(364, 256);
        c.moveTo(154, 294); c.lineTo(264, 294); c.lineTo(364, 306);
        c.moveTo(154, 294); c.lineTo(272, 314); c.lineTo(364, 358);
        c.stroke();
        c.fillStyle = tl;
        c.beginPath(); c.arc(154, 294, 5.5, 0, Math.PI * 2); c.fill();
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

      // Spread 3: 강의노트 요약 (빗면 도르래 역학 도면 + 공식 정리 카드)
      var s3L = composePage_(baseL, function (c, w) {
        drawHeader_(c, w, false);
        // 빗면 + 도르래 + 물체 2개
        c.strokeStyle = ink; c.lineWidth = 3.8;
        c.beginPath(); c.moveTo(64, 444); c.lineTo(316, 444); c.lineTo(316, 214); c.closePath(); c.stroke();
        c.strokeStyle = tl; c.lineWidth = 3.8;
        c.beginPath(); c.arc(316, 196, 18, 0, Math.PI * 2); c.stroke();
        c.save();
        c.translate(194, 304);
        c.rotate(-0.74);
        c.fillStyle = tlSoft; c.fillRect(-30, -36, 60, 36);
        c.strokeStyle = tl; c.lineWidth = 3.4; c.strokeRect(-30, -36, 60, 36);
        c.restore();
        c.strokeStyle = ink; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(212, 286); c.lineTo(304, 184); c.moveTo(334, 196); c.lineTo(334, 322); c.stroke();
        c.fillStyle = tlMid; c.fillRect(316, 322, 36, 44);
        c.strokeStyle = ink; c.lineWidth = 3.0; c.strokeRect(316, 322, 36, 44);
      });
      var s3R = composePage_(baseR, function (c, w) {
        drawHeader_(c, w, true);
        // 핵심 공식 박스 + 자기장 쌍극자 선
        c.fillStyle = tlSoft; c.strokeStyle = tl; c.lineWidth = 3.2;
        c.fillRect(62, 122, 296, 94); c.strokeRect(62, 122, 296, 94);
        c.strokeStyle = ink; c.lineWidth = 4.2;
        c.beginPath(); c.moveTo(96, 158); c.lineTo(256, 158); c.stroke();
        c.strokeStyle = inkSoft; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(96, 186); c.lineTo(318, 186); c.stroke();
        // 쌍극자 자기력선
        var cx = 210, cy = 376;
        c.strokeStyle = tl; c.lineWidth = 3.4;
        c.strokeRect(cx - 46, cy - 16, 92, 32);
        [52, 86, 118].forEach(function (ry) {
          c.strokeStyle = ry === 52 ? tl : inkSoft; c.lineWidth = 2.8;
          c.beginPath(); c.ellipse(cx, cy, 46 + ry * 0.62, ry, 0, 0, Math.PI * 2); c.stroke();
        });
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
    function turnToSpread_(targetSp, forcedDir) {
      if (!spreads) return;
      var nSp = spreads.length;
      var nextSp = ((targetSp % nSp) + nSp) % nSp;
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      if (logicalCur === nextSp) return;
      hoverTarget = 0;
      if (reduced || !canvasReady) { curSpread = nextSp; anim = null; queuedTurn = null; kick_(); return; }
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

      var bookGust = reduced ? 0 : gustAt_(tSec);
      var ribGust = reduced ? 0 : gustAt_(tSec - 0.25);

      if (canvasReady) {
        if (!reduced) drawRibbonBreeze_(ctx, tSec, ribGust);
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
          var idleLift = reduced ? 0 : ((0.006 + bookGust * (0.018 + 0.020 * flutter)) * smFade);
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

      var keep = homeVisible && (!reduced || Boolean(anim) || Math.abs(hoverCur - effHover) > 0.0005);
      if (keep) rafId = requestAnimationFrame(drawFrame_);
      else lastTs = 0;
    }

    var plateIm = new Image();
    plateIm.crossOrigin = "anonymous";
    plateIm.decoding = "async";
    plateIm.onload = function () {
      try {
        var baseL = sciExtractQuadTex_(plateIm, [LT, ST, SB, LB], TEX_W, TEX_H, 10);
        var baseR = sciExtractQuadTex_(plateIm, [ST, RT, RB, SB], TEX_W, TEX_H, 10);
        spreads = buildPhysicsSpreads_(baseL, baseR);
        ribbonTex = sciExtractQuadTex_(plateIm, RIB_QUAD, 64, 112, 6);
        canvasReady = true;
        kick_();
      } catch (_) {}
    };
    plateIm.src = "/assets/art/sci-home-folio-banner.webp";

    document.addEventListener("visibilitychange", function () {
      isStageVisible = !document.hidden;
      if (isStageVisible && canvasReady) kick_();
    });
    if (typeof IntersectionObserver !== "undefined") {
      try {
        var io = new IntersectionObserver(function (entries) {
          isStageVisible = Boolean(entries && entries[0] && entries[0].isIntersecting);
          if (isStageVisible && canvasReady) kick_();
        }, { threshold: 0.05 });
        io.observe(hero);
      } catch (_) {}
    }
    window.addEventListener("resize", kick_, { passive: true });

    function cycleBookSpread_() {
      manualBrowse = true;
      if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = 0; }
      var logicalCur = queuedTurn ? queuedTurn.nextSp : (anim ? anim.toSp : curSpread);
      var nextSp = (logicalCur + 1) % 5;
      syncCaption_(nextSp);
      turnToSpread_(nextSp, 1);
    }
    if (bookBtn) {
      bookBtn.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { hoverTarget = 0.11; kick_(); } });
      bookBtn.addEventListener("pointerleave", function () { hoverTarget = 0; kick_(); });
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
