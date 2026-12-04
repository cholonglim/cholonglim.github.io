/* 임초롱Tr. 물리 · CMS 주말과학 초고속 Cloudflare 서울 엣지 + IndexedDB SWR + 호버 프리페치 엔진 */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var SCIENCE_GAS_URL = "https://script.google.com/macros/s/AKfycbxyDBQfgcOKqV-NHoKqIY1NzweWWwl6Z6BZTd7Q_Gl978iutti10gN7aQVCm-T5kTv-EA/exec";
  var BUILD_TAG = "20261204141050";
  var IDB_NAME = "CMS_SCI_EDGE_SWR_V1";
  var IDB_STORE = "kv";
  var IDB_TTL_MS = 20 * 60 * 1000;
  var RAM_TTL_MS = 25000;
  var AUTH_LS_KEY = "sci_teacher_auth_v1";
  var AUTH_TTL_MS = 12 * 60 * 60 * 1000;

  window.__CMS_SCI_EDGE__ = true;
  window.__CMS_SCI_BUILD__ = BUILD_TAG;

  var ROUTE_MAP = {
    "": "/", "parent": "/", "학부모": "/",
    "teacher": "/teacher/", "선생님": "/teacher/", "조회": "/teacher/",
    "pivot": "/pivot/", "피벗": "/pivot/",
    "att": "/att/", "attendance": "/att/", "출석부": "/att/",
    "manage": "/manage/", "반관리": "/manage/",
    "input": "/input/", "성적입력": "/input/",
    "bank": "/bank/", "testbank": "/bank/", "문제은행": "/bank/", "테스트": "/bank/"
  };

  // ?direct=1 (원본 GAS 긴급 폴백) 또는 루트 ?mode=... 자동 정규 경로 이동
  try {
    var sp = new URLSearchParams(window.location.search || "");
    if (sp.get("direct") === "1") {
      sp.delete("direct");
      var curSeg = decodeURIComponent(window.location.pathname || "").replace(/^\/+|\/+$/g, "").toLowerCase();
      var segToMode = { teacher: "teacher", pivot: "pivot", att: "attendance", manage: "manage", input: "input", bank: "testbank" };
      if (segToMode[curSeg] && !sp.get("mode")) sp.set("mode", segToMode[curSeg]);
      var qStr = sp.toString();
      window.location.replace(SCIENCE_GAS_URL + (qStr ? ("?" + qStr) : ""));
      return;
    }
    var mParam = (sp.get("mode") || "").trim().toLowerCase();
    if (mParam && ROUTE_MAP[mParam]) {
      var targetPath = ROUTE_MAP[mParam];
      sp.delete("mode");
      var rest = sp.toString();
      var normCur = (window.location.pathname || "/").replace(/index\.html$/i, "");
      if (normCur !== targetPath) {
        window.location.replace(targetPath + (rest ? ("?" + rest) : "") + (window.location.hash || ""));
        return;
      }
    }
  } catch (_) {}

  var SWR_METHODS = {
    getScienceTeacherBundle: 1,
    getScienceAttendanceBundle: 1,
    getScienceManageInit: 1,
    getScienceManageStudentList: 1,
    getScienceCustomBank: 1,
    getScienceParentPreviewForTeacher: 1,
    loginAndGetScienceReport: 1
  };
  var WRITE_RE = /^(save|add|delete|update|sync|change|clear|create|move|rename|reset|import)/i;
  var ramCache = {};
  var inflightMap = {};
  var idbProm = null;

  function openDb() {
    if (idbProm) return idbProm;
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    idbProm = new Promise(function (resolve) {
      try {
        var req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function () {
          try { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); } catch (_) {}
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (_) { resolve(null); }
    });
    return idbProm;
  }

  function idbGet(key) {
    return openDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, "readonly");
          var r = tx.objectStore(IDB_STORE).get(key);
          r.onsuccess = function () { resolve(r.result || null); };
          r.onerror = function () { resolve(null); };
        } catch (_) { resolve(null); }
      });
    });
  }

  function idbSet(key, val) {
    return openDb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put({ ts: Date.now(), val: val }, key);
      } catch (_) {}
    });
  }

  function idbClearAll() {
    ramCache = {};
    return openDb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).clear();
      } catch (_) {}
    });
  }

  function readSavedTeacherPw() {
    try {
      var spw = sessionStorage.getItem("sci_teacher_pw");
      if (spw) return spw;
    } catch (_) {}
    try {
      var raw = localStorage.getItem(AUTH_LS_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (obj && obj.pw && (!obj.ts || (Date.now() - obj.ts) < AUTH_TTL_MS)) {
          return String(obj.pw);
        }
      }
    } catch (_) {}
    return "";
  }

  function canSwr(method, args) {
    if (!SWR_METHODS[method]) return false;
    if ((method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle") && args && args[1]) {
      return false;
    }
    return true;
  }

  function makeSwrKey(method, args) {
    var clean = Array.isArray(args) ? args.slice() : [];
    if (method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle") {
      if (clean.length > 1) clean[1] = false;
    }
    return "sci|" + method + "|" + JSON.stringify(clean);
  }

  function fetchEdgeSci(method, args, swrKey) {
    if (swrKey && inflightMap[swrKey]) return inflightMap[swrKey];
    var tReq0 = performance.now ? performance.now() : Date.now();
    var p = fetch(EDGE_API_URL, {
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
      var edgeMs = resp.headers.get("X-CMS-Edge-Ms") || "";
      var edgeCache = resp.headers.get("X-CMS-Edge-Cache") || "";
      var totalMs = Math.max(1, Math.round((performance.now ? performance.now() : Date.now()) - tReq0));
      try { updateEdgeBadge_(edgeCache, edgeMs ? Number(edgeMs) : totalMs); } catch (_) {}
      return resp.text().then(function (txt) {
        var json = null;
        try { json = JSON.parse(txt); } catch (_) { throw new Error("엣지 서버 응답 해석 실패 (HTTP " + resp.status + ")"); }
        if (!json || !json.success) {
          throw new Error((json && json.message) || "과학성적표 서버 호출 실패 (" + method + ")");
        }
        return json.result;
      });
    }).then(function (result) {
      if (swrKey) delete inflightMap[swrKey];
      if (swrKey && result !== undefined && !(result && result.success === false)) {
        ramCache[swrKey] = { ts: Date.now(), val: result };
        idbSet(swrKey, result);
      } else if (WRITE_RE.test(method) && result && result.success !== false) {
        idbClearAll();
      }
      return result;
    }, function (err) {
      if (swrKey) delete inflightMap[swrKey];
      throw err;
    });
    if (swrKey) inflightMap[swrKey] = p;
    return p;
  }

  function invokeSci(method, args, onOk, onErr, userObj) {
    var succeed = function (val) {
      if (typeof onOk === "function") {
        try { onOk(val, userObj); } catch (e) { console.error("[SCI-EDGE] onSuccess error in " + method, e); }
      }
    };
    var fail = function (err) {
      var errObj = err instanceof Error ? err : new Error(String(err || "요청 실패"));
      if (typeof onErr === "function") {
        try { onErr(errObj, userObj); } catch (e) { console.error("[SCI-EDGE] onFailure error in " + method, e); }
      } else {
        console.error("[SCI-EDGE] Unhandled error in " + method + ":", errObj);
      }
    };

    var isSwr = canSwr(method, args);
    var swrKey = isSwr ? makeSwrKey(method, args) : "";

    if (isSwr) {
      var rHit = ramCache[swrKey];
      if (rHit && Date.now() - rHit.ts < RAM_TTL_MS) {
        succeed(rHit.val);
        return;
      }
      idbGet(swrKey).then(function (rec) {
        if (rec && rec.val !== undefined && Date.now() - (rec.ts || 0) < IDB_TTL_MS) {
          ramCache[swrKey] = { ts: Date.now(), val: rec.val };
          try { updateEdgeBadge_("LOCAL-SWR", 4); } catch (_) {}
          succeed(rec.val);
          if (Date.now() - (rec.ts || 0) > 15000) {
            fetchEdgeSci(method, args, swrKey).catch(function () {});
          }
          return;
        }
        fetchEdgeSci(method, args, swrKey).then(succeed, fail);
      }, function () {
        fetchEdgeSci(method, args, swrKey).then(succeed, fail);
      });
      return;
    }

    // forceRefresh인 경우에도 새 응답을 SWR 캐시에 덮어써서 다음 방문이 즉시 최신화되도록 처리
    var storeKey = SWR_METHODS[method] ? makeSwrKey(method, args) : "";
    fetchEdgeSci(method, args, "").then(function (res) {
      if (storeKey && res !== undefined && !(res && res.success === false)) {
        ramCache[storeKey] = { ts: Date.now(), val: res };
        idbSet(storeKey, res);
      }
      succeed(res);
    }, fail);
  }

  // <head> 선제 예열: HTML 파싱과 완전 병렬로 초기 RPC 즉시 발사!
  (function speculativeBoot() {
    try {
      var pw = readSavedTeacherPw();
      if (!pw) return;
      var p = (window.location.pathname || "/").toLowerCase();
      var jobs = [];
      if (p.indexOf("/teacher") === 0 || p.indexOf("/pivot") === 0 || p.indexOf("/input") === 0) {
        jobs.push(["getScienceTeacherBundle", [pw, false]]);
      } else if (p.indexOf("/att") === 0) {
        jobs.push(["getScienceAttendanceBundle", [pw]]);
      } else if (p.indexOf("/manage") === 0) {
        jobs.push(["getScienceManageInit", [pw]]);
      } else if (p.indexOf("/bank") === 0) {
        jobs.push(["getScienceCustomBank", [pw]]);
        jobs.push(["getScienceTeacherBundle", [pw, false]]);
      } else {
        var sp2 = new URLSearchParams(window.location.search || "");
        if (sp2.get("preview") === "1") {
          jobs.push(["getScienceParentPreviewForTeacher", [pw, sp2.get("erp") || ""]]);
        }
      }
      jobs.forEach(function (j) {
        var k = makeSwrKey(j[0], j[1]);
        idbGet(k).then(function (rec) {
          if (!rec || !rec.val || (Date.now() - (rec.ts || 0)) > 15000) {
            fetchEdgeSci(j[0], j[1], k).catch(function () {});
          }
        }, function () {
          fetchEdgeSci(j[0], j[1], k).catch(function () {});
        });
      });
    } catch (_) {}
  })();

  // 내부 탭 이동(CMS_SCI_SHELL_NAV) 수신 시 즉시 깔끔한 경로로 전환
  window.addEventListener("message", function (ev) {
    var d = ev && ev.data;
    if (!d || d.source !== "CMS_SCI_SHELL_NAV") return;
    var sp = String(d.shellPath || "").trim();
    if (!sp) {
      var q = String(d.query || "");
      var m = q.match(/mode=([a-z]+)/i);
      sp = (m && ROUTE_MAP[m[1].toLowerCase()]) || ("/" + (q.indexOf("?") === 0 ? q : ""));
    }
    if (sp && sp.charAt(0) === "/") {
      window.location.assign(sp);
    }
  });

  // 상단 탭 호버/터치 시 다음 페이지 HTML + Edge RPC 백그라운드 선제 프리페치
  var prefetchedUrls = {};
  function warmNavTarget(pathUrl, rpcName) {
    if (pathUrl && !prefetchedUrls[pathUrl]) {
      prefetchedUrls[pathUrl] = true;
      try {
        var l = document.createElement("link");
        l.rel = "prefetch";
        l.href = pathUrl;
        document.head.appendChild(l);
      } catch (_) {}
    }
    if (rpcName) {
      var pw = readSavedTeacherPw();
      if (!pw) return;
      var args = rpcName === "getScienceTeacherBundle" ? [pw, false] : [pw];
      var k = makeSwrKey(rpcName, args);
      if (ramCache[k] && Date.now() - ramCache[k].ts < RAM_TTL_MS) return;
      idbGet(k).then(function (rec) {
        if (!rec || !rec.val || (Date.now() - (rec.ts || 0)) > 20000) {
          fetchEdgeSci(rpcName, args, k).catch(function () {});
        }
      }, function () {});
    }
  }

  // Apple / Linear / NVIDIA 스타일 미니멀 브랜드 엠블럼 + 실시간 Edge 상태 배지 자동 주입 (기존 ID·기능 0% 무영향)
  var lastEdgeState_ = { label: "Edge", title: "Cloudflare 서울 엣지 연결 준비 완료" };
  function updateEdgeBadge_(cacheTag, ms) {
    var shortTag = /LOCAL|MEM|HIT/i.test(String(cacheTag || "")) ? (ms + "ms") : (ms ? (ms + "ms") : "Edge");
    lastEdgeState_ = {
      label: "Edge · " + shortTag,
      title: "Cloudflare 서울 엣지 (" + (cacheTag || "LIVE") + " · " + shortTag + ")"
    };
    var el = document.getElementById("sciEdgeTelemetryPill");
    if (el) {
      el.title = lastEdgeState_.title;
      var txt = el.querySelector(".sci-edge-txt");
      if (txt) txt.textContent = lastEdgeState_.label;
    }
  }

  function enhanceEnterpriseChrome_() {
    try {
      // 1) 로그인 카드 상단 미니멀 브랜드 엠블럼 & 하단 신뢰 푸터
      var loginBox = document.getElementById("loginBox");
      if (loginBox && !loginBox.querySelector(".sci-login-emblem")) {
        var emb = document.createElement("div");
        emb.className = "sci-login-emblem";
        emb.setAttribute("aria-hidden", "true");
        emb.innerHTML =
          '<img src="/icon.svg" alt="" width="46" height="46" />';
        loginBox.insertBefore(emb, loginBox.firstChild);

        var foot = document.createElement("div");
        foot.className = "sci-login-foot";
        foot.innerHTML = '<span class="sci-edge-dot"></span><span>Cloudflare Edge Accelerated · Secure Session</span>';
        loginBox.appendChild(foot);
      }

      // 2) 상단 헤더 타이틀 앞 22px 브랜드 아이콘 마크
      var titleEl = document.querySelector(".page-h1, .dashboard-main-title");
      if (titleEl && !titleEl.querySelector(".sci-title-mark")) {
        var mark = document.createElement("img");
        mark.className = "sci-title-mark";
        mark.src = "/icon.svg";
        mark.alt = "";
        mark.width = 22;
        mark.height = 22;
        titleEl.insertBefore(mark, titleEl.firstChild);
      }

      // 3) 우측 상단 초슬림 실시간 Edge 텔레메트리 배지
      if (!document.getElementById("sciEdgeTelemetryPill")) {
        var topRight = document.querySelector(".dashboard-top-right, .header-top-row > div:last-child");
        if (topRight && !topRight.classList.contains("header-brand-wrap")) {
          var pill = document.createElement("span");
          pill.id = "sciEdgeTelemetryPill";
          pill.className = "sci-edge-pill no-print";
          pill.title = lastEdgeState_.title;
          pill.innerHTML = '<span class="sci-edge-dot"></span><span class="sci-edge-txt">' + lastEdgeState_.label + '</span>';
          topRight.insertBefore(pill, topRight.firstChild);
        }
      }
    } catch (_) {}
  }

  document.addEventListener("DOMContentLoaded", function () {
    enhanceEnterpriseChrome_();
    var navMap = [
      ["navTeacher", "/teacher/", "getScienceTeacherBundle"],
      ["navPivot", "/pivot/", "getScienceTeacherBundle"],
      ["navAttendance", "/att/", "getScienceAttendanceBundle"],
      ["navManage", "/manage/", "getScienceManageInit"],
      ["navInput", "/input/", "getScienceTeacherBundle"],
      ["navTestbank", "/bank/", "getScienceCustomBank"],
      ["navParent", "/?preview=1", ""]
    ];
    navMap.forEach(function (it) {
      var el = document.getElementById(it[0]);
      if (!el) return;
      var trigger = function () { warmNavTarget(it[1], it[2]); };
      el.addEventListener("mouseenter", trigger, { passive: true });
      el.addEventListener("touchstart", trigger, { passive: true, once: true });
    });
  }, { once: true });

  // 로컬 Service Worker 등록 (HTML은 항상 Network-First로 최신 보장 · 기출 JSON/WebP/CDN은 초고속 로컬 캐시)
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      try {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          regs.forEach(function (r) {
            var su = (r.active && r.active.scriptURL) || (r.installing && r.installing.scriptURL) || "";
            if (su.indexOf("/sw.js?") !== -1) {
              r.unregister().catch(function () {});
            }
          });
        }).catch(function () {});
      } catch (_) {}
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(function (reg) { try { reg.update(); } catch (_) {} })
        .catch(function () {});
    }, { once: true });
  }

  function createRunner(onOk, onErr, userObj) {
    return new Proxy({}, {
      get: function (_t, prop) {
        if (prop === "withSuccessHandler") return function (fn) { return createRunner(fn, onErr, userObj); };
        if (prop === "withFailureHandler") return function (fn) { return createRunner(onOk, fn, userObj); };
        if (prop === "withUserObject") return function (obj) { return createRunner(onOk, onErr, obj); };
        if (typeof prop === "symbol" || prop === "then") return undefined;
        return function () {
          invokeSci(String(prop), Array.prototype.slice.call(arguments), onOk, onErr, userObj);
        };
      }
    });
  }

  function getUrlLocation(cb) {
    if (typeof cb !== "function") return;
    var params = {}, paramsArr = {};
    try {
      new URLSearchParams(window.location.search || "").forEach(function (v, k) {
        if (!(k in params)) params[k] = v;
        if (!paramsArr[k]) paramsArr[k] = [];
        paramsArr[k].push(v);
      });
    } catch (_) {}
    cb({ hash: String(window.location.hash || "").replace(/^#/, ""), parameter: params, parameters: paramsArr });
  }

  window.google = window.google || {};
  window.google.script = {
    run: createRunner(null, null, undefined),
    url: { getLocation: getUrlLocation },
    host: { close: function () {}, setHeight: function () {}, setWidth: function () {} }
  };
})();
