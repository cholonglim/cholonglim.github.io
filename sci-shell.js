// 임초롱Tr. 물리 · CMS 주말과학 무배너 전체화면 앱 셸 (cholonglim.github.io 전용)
// - XFrameOptionsMode.ALLOWALL 임베드 방식으로 Google Apps Script 상단 파란 배너 100% 미노출
// - 내부 탭 이동(CMS_SCI_SHELL_NAV) 수신 시 iframe 내부에서만 전환 + 주소창 URL 동기화 (배너 재노출 0%)
(function () {
  var SCIENCE = "https://script.google.com/macros/s/AKfycbxyDBQfgcOKqV-NHoKqIY1NzweWWwl6Z6BZTd7Q_Gl978iutti10gN7aQVCm-T5kTv-EA/exec";

  var ROUTES = {
    "":         { title: "임초롱Tr. 물리 · 학부모 · 학생 포털",   query: "",                path: "/" },
    "parent":   { title: "임초롱Tr. 물리 · 학부모 · 학생 포털",   query: "",                path: "/" },
    "학부모":   { title: "임초롱Tr. 물리 · 학부모 · 학생 포털",   query: "",                path: "/" },
    "teacher":  { title: "임초롱Tr. 물리 · 학생별 성적조회",      query: "?mode=teacher",   path: "/teacher/" },
    "선생님":   { title: "임초롱Tr. 물리 · 학생별 성적조회",      query: "?mode=teacher",   path: "/teacher/" },
    "조회":     { title: "임초롱Tr. 물리 · 학생별 성적조회",      query: "?mode=teacher",   path: "/teacher/" },
    "pivot":    { title: "임초롱Tr. 물리 · 피벗 · 문항분석",      query: "?mode=pivot",     path: "/pivot/" },
    "피벗":     { title: "임초롱Tr. 물리 · 피벗 · 문항분석",      query: "?mode=pivot",     path: "/pivot/" },
    "att":      { title: "임초롱Tr. 물리 · 출석부 · 보강영상",    query: "?mode=attendance",path: "/att/" },
    "attendance":{ title:"임초롱Tr. 물리 · 출석부 · 보강영상",    query: "?mode=attendance",path: "/att/" },
    "출석부":   { title: "임초롱Tr. 물리 · 출석부 · 보강영상",    query: "?mode=attendance",path: "/att/" },
    "manage":   { title: "임초롱Tr. 물리 · 반 · 학생 관리",       query: "?mode=manage",    path: "/manage/" },
    "반관리":   { title: "임초롱Tr. 물리 · 반 · 학생 관리",       query: "?mode=manage",    path: "/manage/" },
    "input":    { title: "임초롱Tr. 물리 · 성적 입력 · 설정",     query: "?mode=input",     path: "/input/" },
    "성적입력": { title: "임초롱Tr. 물리 · 성적 입력 · 설정",     query: "?mode=input",     path: "/input/" },
    "bank":     { title: "임초롱Tr. 물리 · 테스트 · 문제은행",    query: "?mode=testbank",  path: "/bank/" },
    "testbank": { title: "임초롱Tr. 물리 · 테스트 · 문제은행",    query: "?mode=testbank",  path: "/bank/" },
    "문제은행": { title: "임초롱Tr. 물리 · 테스트 · 문제은행",    query: "?mode=testbank",  path: "/bank/" },
    "테스트":   { title: "임초롱Tr. 물리 · 테스트 · 문제은행",    query: "?mode=testbank",  path: "/bank/" }
  };

  function buildTargetUrl(baseQuery, extraParams) {
    var p = new URLSearchParams(baseQuery ? baseQuery.replace(/^\?/, "") : "");
    if (extraParams) {
      extraParams.forEach(function (v, k) {
        if (k !== "direct" && k !== "inShell") p.set(k, v);
      });
    }
    p.set("inShell", "1");
    return SCIENCE + "?" + p.toString();
  }

  function resolveRoute(explicitKey) {
    var params = new URLSearchParams(window.location.search || "");
    var direct = params.get("direct") === "1";
    if (direct) params.delete("direct");

    var key = typeof explicitKey === "string" ? explicitKey.trim().toLowerCase() : "";
    if (!key) {
      var modeParam = (params.get("mode") || "").trim().toLowerCase();
      if (modeParam && ROUTES[modeParam]) {
        key = modeParam;
        params.delete("mode");
      }
    }
    if (!key) {
      var segs = decodeURIComponent(window.location.pathname || "").replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
      var last = (segs[segs.length - 1] || "").toLowerCase();
      if (last === "index.html") last = (segs[segs.length - 2] || "").toLowerCase();
      key = ROUTES[last] ? last : "";
    }

    var entry = ROUTES[key] || ROUTES[""];
    var url = buildTargetUrl(entry.query, params);
    if (direct) {
      url = url.replace(/[?&]inShell=1\b/, "");
    }
    return { title: entry.title, url: url, direct: direct };
  }

  function mountScienceShell(explicitKey) {
    var resolved = resolveRoute(explicitKey);
    if (resolved.title) document.title = resolved.title;
    if (resolved.direct) {
      window.location.replace(resolved.url);
      return;
    }

    var css = document.createElement("style");
    css.textContent = [
      "html, body { margin:0; padding:0; width:100%; height:100%; height:100dvh; overflow:hidden; -webkit-overflow-scrolling:touch; touch-action:pan-x pan-y; background:#f4f5f7; font-family:-apple-system,BlinkMacSystemFont,'Pretendard',sans-serif; }",
      "#sciShellFrame { position:fixed; inset:0; width:100%; height:100%; border:0; display:block; background:#f4f5f7; -webkit-overflow-scrolling:touch; }",
      "#sciShellSplash { position:fixed; inset:0; z-index:20; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; background:#f4f5f7; color:#334155; transition:opacity .22s ease; }",
      "#sciShellSplash.hide { opacity:0; pointer-events:none; }",
      ".sci-sp-ring { width:34px; height:34px; border-radius:50%; border:3px solid #e2e8f0; border-top-color:#2563eb; animation:sciSp .75s linear infinite; }",
      "@keyframes sciSp { to { transform:rotate(360deg); } }",
      ".sci-sp-t { font-size:14px; font-weight:800; color:#0f172a; letter-spacing:-0.01em; }",
      ".sci-sp-s { font-size:11.8px; color:#64748b; }"
    ].join("\n");
    (document.head || document.documentElement).appendChild(css);

    var render = function () {
      document.body.innerHTML = "";

      var splash = document.createElement("div");
      splash.id = "sciShellSplash";
      splash.innerHTML =
        '<div class="sci-sp-ring"></div>' +
        '<div class="sci-sp-t">' + resolved.title + '</div>' +
        '<div class="sci-sp-s">CMS 주말과학(물리) 시스템 불러오는 중...</div>';

      var iframe = document.createElement("iframe");
      iframe.id = "sciShellFrame";
      iframe.title = resolved.title;
      iframe.src = resolved.url;
      iframe.setAttribute("allow", "camera; microphone; clipboard-read; clipboard-write; fullscreen; display-capture; autoplay");
      iframe.setAttribute("allowfullscreen", "true");
      iframe.setAttribute("referrerpolicy", "no-referrer-when-downgrade");

      var hideSplash = function () {
        if (splash.classList.contains("hide")) return;
        splash.classList.add("hide");
        setTimeout(function () { try { splash.remove(); } catch (_) {} }, 260);
      };
      iframe.addEventListener("load", hideSplash);
      setTimeout(hideSplash, 4500);

      document.body.appendChild(iframe);
      document.body.appendChild(splash);

      // 내부 탭 전환 시 iframe 내부 유지 + 주소창 경로 동기화 (상단 파란 배너 0%)
      window.addEventListener("message", function (ev) {
        var d = ev && ev.data;
        if (!d || d.source !== "CMS_SCI_SHELL_NAV") return;
        var q = String(d.query || "");
        var nextUrl = SCIENCE + (q ? (q + (q.indexOf("?") === -1 ? "?inShell=1" : "&inShell=1")) : "?inShell=1");
        iframe.src = nextUrl;

        var sp = String(d.shellPath || "/");
        try {
          var routeKey = sp.replace(/^\/+|\/+$/g, "").toLowerCase();
          if (ROUTES[routeKey] && ROUTES[routeKey].title) {
            document.title = ROUTES[routeKey].title;
          }
          var basePrefix = "";
          var curPath = decodeURIComponent(window.location.pathname || "/");
          var firstSeg = curPath.replace(/^\/+/, "").split("/")[0] || "";
          if (firstSeg && !ROUTES[firstSeg.toLowerCase()] && firstSeg.toLowerCase() !== "index.html") {
            basePrefix = "/" + firstSeg;
          }
          var targetPath = (basePrefix && sp.indexOf(basePrefix) !== 0) ? (basePrefix + sp) : sp;
          window.history.pushState({ sciUrl: nextUrl }, "", targetPath);
        } catch (_) {}
      });

      window.addEventListener("popstate", function () {
        var next = resolveRoute("");
        if (next && next.title) document.title = next.title;
        if (next && next.url) iframe.src = next.url;
      });
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", render, { once: true });
    } else {
      render();
    }
  }

  window.SCI_MOUNT_SHELL = mountScienceShell;
})();
