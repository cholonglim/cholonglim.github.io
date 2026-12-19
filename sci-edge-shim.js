/* 임초롱Tr. 물리 · CMS 주말과학 초고속 Cloudflare 서울 엣지 + IndexedDB SWR + 호버 프리페치 엔진 */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var SCIENCE_GAS_URL = "https://script.google.com/macros/s/AKfycbxyDBQfgcOKqV-NHoKqIY1NzweWWwl6Z6BZTd7Q_Gl978iutti10gN7aQVCm-T5kTv-EA/exec";
  var BUILD_TAG = "20261219131244";
  var IDB_NAME = "CMS_SCI_EDGE_SWR_V1";
  var IDB_STORE = "kv";
  var IDB_TTL_MS = 5 * 60 * 1000;
  var BANK_CUSTOM_IDB_TTL_MS = 6 * 60 * 60 * 1000;
  var BANK_BUILTIN_IDB_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var BANK_BUILTIN_DATA_VER = "auto_1badd072a0d7";
  var RAM_TTL_MS = 25000;
  var AUTH_LS_KEY = "sci_teacher_auth_v1";
  var AUTH_TTL_MS = 6 * 60 * 60 * 1000;

  window.__CMS_SCI_EDGE__ = true;
  window.__CMS_SCI_BUILD__ = BUILD_TAG;

  var ROUTE_MAP = {
    "": "/", "parent": "/", "학부모": "/",
    "teacher": "/teacher/", "선생님": "/teacher/", "조회": "/teacher/",
    "preview": "/teacher/preview/", "미리보기": "/teacher/preview/",
    "pivot": "/pivot/", "피벗": "/pivot/",
    "att": "/att/", "attendance": "/att/", "출석부": "/att/",
    "manage": "/manage/", "반관리": "/manage/",
    "input": "/input/", "성적입력": "/input/",
    "bank": "/bank/", "testbank": "/bank/", "문제은행": "/bank/", "테스트": "/bank/",
    "notes": "/notes/", "lecturenotes": "/notes/", "강의노트": "/notes/", "교안": "/notes/",
    "counsel": "/counsel/", "counseling": "/counsel/", "상담": "/counsel/", "상담관리": "/counsel/"
  };

  // ?direct=1 (원본 GAS 긴급 폴백) 또는 루트 ?mode=... 자동 정규 경로 이동
  try {
    var sp = new URLSearchParams(window.location.search || "");
    if (sp.get("direct") === "1") {
      sp.delete("direct");
      var curSeg = decodeURIComponent(window.location.pathname || "").replace(/^\/+|\/+$/g, "").toLowerCase();
      var segToMode = { teacher: "teacher", pivot: "pivot", att: "attendance", manage: "manage", input: "input", bank: "testbank", notes: "notes", counsel: "counsel" };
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

  // 보안 정책: 학생 로그인(loginAndGetScienceReport)은 절대 IndexedDB에 캐싱하지 않고 항상 서버 실시간 검증!
  var SWR_METHODS = {
    getScienceTeacherBundle: 1,
    getScienceAttendanceBundle: 1,
    getScienceManageInit: 1,
    getScienceManageStudentList: 1,
    getScienceCustomBank: 1,
    getScienceBuiltinBanks: 1,
    getScienceParentPreviewForTeacher: 1,
    listScienceLectureNotes: 1,
    listScienceCounselingLogs: 1
  };
  var WRITE_RE = /^(save|add|delete|update|sync|change|clear|create|move|rename|reset|import|revoke|upload)/i;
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

  function idbDeletePrefix(prefix) {
    Object.keys(ramCache).forEach(function (k) {
      if (k.indexOf(prefix) === 0) delete ramCache[k];
    });
    return openDb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(IDB_STORE, "readwrite");
        var st = tx.objectStore(IDB_STORE);
        if (typeof st.openKeyCursor === "function") {
          var req = st.openKeyCursor();
          req.onsuccess = function () {
            var cur = req.result;
            if (!cur) return;
            if (String(cur.key || "").indexOf(prefix) === 0) st.delete(cur.key);
            cur.continue();
          };
        }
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

  function isViewerTokenStr_(val) {
    return typeof val === "string" && val.indexOf("SVOK_") === 0 && val.length >= 20;
  }

  function isValidTeacherTokenStr_(val) {
    return typeof val === "string" && (val.indexOf("STOK_") === 0 || val.indexOf("SVOK_") === 0) && val.length >= 20;
  }

  function purgeLegacyPlaintextAuth_() {
    try {
      var spw = sessionStorage.getItem("sci_teacher_pw");
      if (spw && !isValidTeacherTokenStr_(spw)) {
        sessionStorage.removeItem("sci_teacher_pw");
      }
    } catch (_) {}
    try {
      var raw = localStorage.getItem(AUTH_LS_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (!obj || !isValidTeacherTokenStr_(obj.pw) || (obj.ts && (Date.now() - obj.ts) >= AUTH_TTL_MS)) {
          localStorage.removeItem(AUTH_LS_KEY);
        }
      }
    } catch (_) {
      try { localStorage.removeItem(AUTH_LS_KEY); } catch (_2) {}
    }
  }
  purgeLegacyPlaintextAuth_();

  function readSavedTeacherPw() {
    try {
      var spw = sessionStorage.getItem("sci_teacher_pw");
      if (isValidTeacherTokenStr_(spw)) return spw;
    } catch (_) {}
    try {
      var raw = localStorage.getItem(AUTH_LS_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (obj && isValidTeacherTokenStr_(obj.pw) && (!obj.ts || (Date.now() - obj.ts) < AUTH_TTL_MS)) {
          return String(obj.pw);
        }
      }
    } catch (_) {}
    return "";
  }

  function isCurrentUserViewer_() {
    return isViewerTokenStr_(readSavedTeacherPw());
  }

  // 준관리자(열람 전용 · SVOK_) 라우트 격리: 허용 경로(/teacher/preview/, /att/) 외 관리자 페이지 즉시 리다이렉트
  (function enforceViewerRouteGuard_() {
    try {
      if (!isCurrentUserViewer_()) return;
      var p = (window.location.pathname || "/").toLowerCase();
      var allowed = (p === "/" || p === "/index.html" || p.indexOf("/guide") === 0 || p.indexOf("/teacher/preview") === 0 || p.indexOf("/att") === 0);
      if (!allowed) {
        window.location.replace("/teacher/preview/");
      }
    } catch (_) {}
  })();

  var LAST_WRITE_LS_KEY = "sci_last_write_ts_v1";
  // 엣지 워커가 쓰기 시 sci:v2:gen을 동기 갱신하므로 3분간 GAS 직결 우회 불필요! (4초간 로컬 IDB만 스킵)
  function hasRecentSciWrite_() {
    try {
      var ts = Number(localStorage.getItem(LAST_WRITE_LS_KEY) || 0);
      return ts > 0 && (Date.now() - ts) < 4000;
    } catch (_) { return false; }
  }
  function markRecentSciWrite_() {
    try { localStorage.setItem(LAST_WRITE_LS_KEY, String(Date.now())); } catch (_) {}
  }

  function canSwr(method, args) {
    if (!SWR_METHODS[method]) return false;
    if ((method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceCustomBank") && args && args[1]) {
      return false;
    }
    if ((method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceManageInit" || method === "getScienceManageStudentList") && hasRecentSciWrite_()) {
      return false;
    }
    return true;
  }

  function makeSwrKey(method, args) {
    var clean = Array.isArray(args) ? args.slice() : [];
    // 보안: IndexedDB 키에 비밀번호나 세션 토큰(STOK_)을 절대 평문 저장하지 않음
    if (clean.length > 0 && typeof clean[0] === "string") {
      clean[0] = "__AUTH__";
    }
    if (method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceCustomBank") {
      if (clean.length > 1) clean[1] = false;
    }
    if (method === "getScienceBuiltinBanks") {
      return "sci|getScienceBuiltinBanks|" + BANK_BUILTIN_DATA_VER + "|" + JSON.stringify(clean);
    }
    if (method === "getScienceCustomBank") {
      return "sci|getScienceCustomBank|v2|" + JSON.stringify(clean);
    }
    return "sci|" + method + "|" + BUILD_TAG + "|" + JSON.stringify(clean);
  }

  function getIdbTtlForMethod(method) {
    if (method === "getScienceBuiltinBanks") return BANK_BUILTIN_IDB_TTL_MS;
    if (method === "getScienceCustomBank") return BANK_CUSTOM_IDB_TTL_MS;
    return IDB_TTL_MS;
  }

  // getScienceWtAnswerKeyMeta는 cms-edge-api 워커 허용목록 반영 전까지 GAS 직결(sci_teamchat_web, STOK_ 필수)
  var DIRECT_GAS_METHODS = {
    getScienceWtAnswerKeyMeta: 1
  };

  // Cloudflare D1 / 격리 시트 전용 쓰기: 구글 시트 성적·출석·문제은행 캐시를 불필요하게 무효화하지 않음
  var D1_ONLY_WRITE_METHODS = {
    saveScienceExamPaper: 1,
    updateScienceExamPaperMeta: 1,
    bulkUpdateScienceExamPapers: 1,
    deleteScienceExamPaper: 1,
    normalizeAllScienceExamPapers: 1,
    migrateScienceExamPapersFromSheets: 1,
    saveScienceWtAnswerKey: 1,
    saveScienceLectureNote: 1,
    deleteScienceLectureNote: 1,
    sendSciTeamChatMessage: 1,
    updateSciTeamChatTask: 1,
    deleteSciTeamChatMessage: 1,
    saveScienceCounselingLog: 1,
    deleteScienceCounselingLog: 1
  };

  function fetchEdgeSci(method, args, swrKey) {
    if (swrKey && inflightMap[swrKey]) return inflightMap[swrKey];
    var tReq0 = performance.now ? performance.now() : Date.now();
    var effArgs = Array.isArray(args) ? args.slice() : [];
    var isDirectGas = Boolean(DIRECT_GAS_METHODS[method]);
    var isHeavyWrite = /^(saveScienceAnnotatedGrading|uploadScienceHandoutChunk|saveScienceExamPaper|saveScienceLectureNote)$/.test(String(method || ""));
    var timeoutMs = isHeavyWrite ? 55000 : 35000;
    var bodyStr = JSON.stringify({
      action: isDirectGas ? "sci_teamchat_web" : "v2_sci_rpc",
      method: method,
      args: effArgs
    });
    var endpoint = isDirectGas ? SCIENCE_GAS_URL : EDGE_API_URL;

    function runAttempt(attempt) {
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timerId = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, timeoutMs) : null;
      var fetchOpts = {
        method: "POST",
        mode: "cors",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: bodyStr
      };
      if (ctrl) fetchOpts.signal = ctrl.signal;
      return fetch(endpoint, fetchOpts).then(function (resp) {
        if (timerId) clearTimeout(timerId);
        if (resp.status >= 502 && resp.status <= 504 && attempt < 3) {
          return new Promise(function (r) { setTimeout(r, attempt * 1000); }).then(function () { return runAttempt(attempt + 1); });
        }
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
      }, function (err) {
        if (timerId) clearTimeout(timerId);
        var msg = String((err && err.message) || err || "");
        var isNetErr = (err && err.name === "AbortError") || /load failed|failed to fetch|network|connection|reset/i.test(msg);
        if (isNetErr && attempt < 3) {
          return new Promise(function (r) { setTimeout(r, attempt * 1100); }).then(function () { return runAttempt(attempt + 1); });
        }
        throw err;
      });
    }

    var p = runAttempt(1).then(function (result) {
      if (swrKey) delete inflightMap[swrKey];
      if (result && (result.authError || result.locked)) {
        idbClearAll();
      } else if (swrKey && result !== undefined && !(result && result.success === false)) {
        ramCache[swrKey] = { ts: Date.now(), val: result };
        idbSet(swrKey, result);
      } else if ((method === "saveScienceCounselingLog" || method === "deleteScienceCounselingLog") && result && result.success !== false) {
        idbDeletePrefix("sci|listScienceCounselingLogs|");
      } else if ((method === "saveScienceLectureNote" || method === "deleteScienceLectureNote") && result && result.success !== false) {
        idbDeletePrefix("sci|listScienceLectureNotes|");
      } else if (WRITE_RE.test(method) && method.indexOf("SciTeamChat") < 0 && !D1_ONLY_WRITE_METHODS[method] && result && result.success !== false) {
        markRecentSciWrite_();
        idbClearAll();
        try {
          sessionStorage.removeItem("sci_teacher_bundle_v2");
          sessionStorage.removeItem("sci_teacher_bundle_v3");
        } catch (_) {}
      }
      return result;
    }, function (err) {
      if (swrKey) delete inflightMap[swrKey];
      if (err && err.name === "AbortError") {
        throw new Error("서버 응답 시간이 초과되었습니다(" + Math.round(timeoutMs / 1000) + "초). 잠시 후 다시 시도해 주세요.");
      }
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
      var methodTtl = getIdbTtlForMethod(method);
      var bgRevalMs = (method === "getScienceBuiltinBanks") ? (60 * 60 * 1000) : 15000;
      idbGet(swrKey).then(function (rec) {
        if (rec && rec.val !== undefined && Date.now() - (rec.ts || 0) < methodTtl) {
          ramCache[swrKey] = { ts: Date.now(), val: rec.val };
          try { updateEdgeBadge_("LOCAL-SWR", 4); } catch (_) {}
          succeed(rec.val);
          if (Date.now() - (rec.ts || 0) > bgRevalMs) {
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
      if (p.indexOf("/teacher/preview") === 0) {
        var sp2 = new URLSearchParams(window.location.search || "");
        jobs.push(["getScienceParentPreviewForTeacher", [pw, sp2.get("erp") || ""]]);
      } else if (p.indexOf("/teacher") === 0 || p.indexOf("/pivot") === 0 || p.indexOf("/input") === 0) {
        var sp3 = new URLSearchParams(window.location.search || "");
        var needFresh = Boolean(sp3.get("exam") || sp3.get("erp") || hasRecentSciWrite_());
        if (!needFresh) {
          jobs.push(["getScienceTeacherBundle", [pw, false]]);
        }
      } else if (p.indexOf("/att") === 0) {
        jobs.push(["getScienceAttendanceBundle", [pw]]);
      } else if (p.indexOf("/manage") === 0) {
        jobs.push(["getScienceManageInit", [pw]]);
      } else if (p.indexOf("/bank") === 0) {
        var canGzBoot = (typeof DecompressionStream !== "undefined");
        jobs.push(["getScienceBuiltinBanks", [pw, canGzBoot, true, "cp90_svg2"]]);
        jobs.push(["getScienceCustomBank", [pw]]);
      } else if (p.indexOf("/notes") === 0) {
        jobs.push(["listScienceLectureNotes", [pw]]);
      } else if (p.indexOf("/counsel") === 0) {
        jobs.push(["listScienceCounselingLogs", [pw, "", false]]);
        jobs.push(["getScienceTeacherBundle", [pw, false]]);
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

  // 내부 탭 이동(CMS_SCI_SHELL_NAV) 수신 시 동일 출처 + 허용 내부 경로만 전환 (오픈 리다이렉트 원천 차단)
  var SAFE_NAV_RE = /^\/(?:(?:teacher(?:\/preview)?|pivot|att|manage|input|bank|notes|counsel)\/?)?(?:\?[a-zA-Z0-9_=&%-]*)?(?:#[a-zA-Z0-9_-]*)?$/;
  window.addEventListener("message", function (ev) {
    if (ev.origin !== window.location.origin) return;
    var d = ev && ev.data;
    if (!d || d.source !== "CMS_SCI_SHELL_NAV") return;
    var sp = String(d.shellPath || "").trim();
    if (!sp) {
      var q = String(d.query || "");
      var m = q.match(/mode=([a-z]+)/i);
      sp = (m && ROUTE_MAP[m[1].toLowerCase()]) || "/";
    }
    if (sp && sp.indexOf("//") === -1 && sp.indexOf("\\") === -1 && SAFE_NAV_RE.test(sp)) {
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
      var warmList = [[rpcName, rpcName === "getScienceTeacherBundle" ? [pw, false] : [pw]]];
      if (rpcName === "getScienceCustomBank") {
        warmList.push(["getScienceBuiltinBanks", [pw, typeof DecompressionStream !== "undefined", true, "cp90_svg2"]]);
      }
      warmList.forEach(function (pair) {
        var rName = pair[0], rArgs = pair[1];
        var k = makeSwrKey(rName, rArgs);
        if (ramCache[k] && Date.now() - ramCache[k].ts < RAM_TTL_MS) return;
        var revalMs = (rName === "getScienceBuiltinBanks") ? (60 * 60 * 1000) : 20000;
        idbGet(k).then(function (rec) {
          if (!rec || !rec.val || (Date.now() - (rec.ts || 0)) > revalMs) {
            fetchEdgeSci(rName, rArgs, k).catch(function () {});
          }
        }, function () {});
      });
    }
  }

  // Apple / Linear / NVIDIA 스타일 미니멀 브랜드 엠블럼 + 실시간 Edge 상태 배지 + 통합 설정 시트 + ⌘K 커맨드 팔레트
  var THEME_LS_KEY = "sci_ui_theme_v1";
  var CONTRAST_LS_KEY = "sci_ui_contrast_v1";
  var FS_LS_KEY = "sci_parent_fs_v1";
  var DEFAULT_VIEW_LS_KEY = "sci_parent_default_view_v1";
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
      var onMqChange = function () {
        if (getSavedThemePref_() === "auto") applyThemeNow_("auto");
      };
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

  function isParentPortalPath_() {
    var p = (window.location.pathname || "/").toLowerCase();
    return p === "/" || p === "/index.html";
  }

  function isTeacherPreviewPath_() {
    var p = (window.location.pathname || "/").toLowerCase();
    return p.indexOf("/teacher/preview") === 0;
  }

  function getNavItems_() {
    if (isCurrentUserViewer_()) {
      return [
        { id: "preview", title: "학부모처럼 성적 보기", sub: "전 학생 성적표 · 개별 출결 열람 전용", href: "/teacher/preview/", key: "1" },
        { id: "board", title: "전체 출결 현황", sub: "실시간 출석 전광판 · 반별/기간별 출결 (읽기 전용)", href: "/att/?tab=board", key: "2" }
      ];
    }
    return [
      { id: "teacher", title: "학생별 성적조회", sub: "개별 리포트 · 총평 · 일괄 인쇄", href: "/teacher/", key: "1" },
      { id: "att", title: "출석부 · 보강영상", sub: "출결 체크 · 보강 링크 등록", href: "/att/", key: "2" },
      { id: "board", title: "실시간 출석 전광판", sub: "반별 출석률 · 결석 현황 · TV 전광판 모드", href: "/att/?tab=board", key: "B" },
      { id: "pivot", title: "피벗 · 문항분석", sub: "반/시험 통계 · 엑셀 내보내기", href: "/pivot/", key: "3" },
      { id: "manage", title: "반 · 학생 관리", sub: "반 배정 · 분기 진급 · 마스터", href: "/manage/", key: "4" },
      { id: "input", title: "성적 입력 · 설정", sub: "점수 입력 · 과목 · 센터 설정", href: "/input/", key: "5" },
      { id: "bank", title: "통합 물리 문제은행 · WT", sub: "기출 · 시중교재 · 22개정 문제은행 통합 · QR 인쇄 · 자동채점", href: "/bank/", key: "6" },
      { id: "notes", title: "강의노트 · 교안", sub: "교사용 판서 교안 · 학생용 고양체 요약노트", href: "/notes/", key: "7" },
      { id: "counsel", title: "학생 상담 관리 · 초안", sub: "성적·약점 기반 상담 초안 · 누적 상담 이력 · 후속 일정", href: "/counsel/", key: "8" },
      { id: "preview", title: "학부모 화면 미리보기", sub: "선생님 권한 학생별 화면 점검", href: "/teacher/preview/", key: "P" }
    ];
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
    var edgeTxtEl = document.getElementById("sciSetEdgeStatus");
    if (edgeTxtEl) edgeTxtEl.textContent = lastEdgeState_.title || "Cloudflare 서울 엣지 연결됨";

    var isLoggedParent = isParentPortalPath_() && document.body && document.body.classList.contains("is-logged-in");
    var rowPw = document.getElementById("sciSetRowPw");
    var rowLogout = document.getElementById("sciSetRowLogout");
    if (rowPw) rowPw.style.display = isParentPortalPath_() ? "flex" : "none";
    if (rowLogout) rowLogout.style.display = isLoggedParent ? "flex" : "none";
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
    sheet.setAttribute("aria-label", "화면 및 포털 설정");

    var isParent = isParentPortalPath_();
    var svgClose = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    var svgChev = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';

    var html = '' +
      '<div class="sci-set-head">' +
        '<div class="sci-set-handle" aria-hidden="true"></div>' +
        '<div class="sci-set-title-row">' +
          '<div><div class="sci-set-eyebrow">Preferences</div><h2 class="sci-set-title">화면 · 포털 설정</h2></div>' +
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
          (isParent ? (
            '<div class="sci-set-row is-col">' +
              '<div class="sci-set-row-top"><div><div class="sci-set-lbl">글자 크기</div><div class="sci-set-desc">성적표와 출결 기록의 글씨 배율을 조절합니다</div></div></div>' +
              '<div class="sci-set-seg" role="group" aria-label="글자 크기">' +
                '<button type="button" data-set-fs="sm">작게</button>' +
                '<button type="button" data-set-fs="md">기본</button>' +
                '<button type="button" data-set-fs="lg">크게</button>' +
                '<button type="button" data-set-fs="xl">아주 크게</button>' +
              '</div>' +
            '</div>'
          ) : '') +
          '<label class="sci-set-row" for="sciSwitchContrast">' +
            '<div><div class="sci-set-lbl">고대비 · 시인성 강화</div><div class="sci-set-desc">경계선과 텍스트 대비를 또렷하게 높입니다</div></div>' +
            '<span class="sci-switch-wrap"><input id="sciSwitchContrast" type="checkbox"><span class="sci-switch-ui"></span></span>' +
          '</label>' +
        '</div>';

    if (isParent) {
      html += '' +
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
        '</div>';
    }

    html += '' +
      '<div class="sci-set-sec-label">문서 · 데이터</div>' +
      '<div class="sci-set-group">' +
        '<button type="button" class="sci-set-row is-btn" data-sci-act="print">' +
          '<div><div class="sci-set-lbl">현재 화면 인쇄 / PDF 저장</div><div class="sci-set-desc">A4 용지 비율에 맞춰 깔끔하게 출력합니다</div></div>' +
          '<span class="sci-set-chev">' + svgChev + '</span>' +
        '</button>' +
        '<button type="button" class="sci-set-row is-btn" data-sci-act="reload">' +
          '<div><div class="sci-set-lbl">최신 데이터 다시 불러오기</div><div class="sci-set-desc" id="sciSetEdgeStatus">Cloudflare 서울 엣지 연결 준비 완료</div></div>' +
          '<span class="sci-set-chev">' + svgChev + '</span>' +
        '</button>' +
      '</div>';

    if (isParent) {
      html += '' +
        '<div class="sci-set-sec-label">계정</div>' +
        '<div class="sci-set-group">' +
          '<button type="button" id="sciSetRowPw" class="sci-set-row is-btn" data-sci-act="pw">' +
            '<div><div class="sci-set-lbl">비밀번호 변경</div><div class="sci-set-desc">로그인 화면에서 새 비밀번호로 변경합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
          '<button type="button" id="sciSetRowLogout" class="sci-set-row is-btn is-danger" style="display:none;" data-sci-act="logout">' +
            '<div><div class="sci-set-lbl">로그아웃</div><div class="sci-set-desc">현재 학생 세션을 안전하게 종료합니다</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
        '</div>';
    } else {
      html += '' +
        '<div class="sci-set-sec-label">교사용 빠른 이동 (⌘K)</div>' +
        '<div class="sci-set-group">' +
          '<button type="button" class="sci-set-row is-btn" data-sci-act="cmdk">' +
            '<div><div class="sci-set-lbl">빠른 메뉴 검색 열기</div><div class="sci-set-desc">단축키 Ctrl+K / ⌘K 로 언제든 이동</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</button>' +
          '<a class="sci-set-row is-btn" href="/teacher/preview/">' +
            '<div><div class="sci-set-lbl">학부모 화면 미리보기</div><div class="sci-set-desc">학생별 성적표·출석부 모바일 시뮬레이터</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</a>' +
          '<a class="sci-set-row is-btn" href="?direct=1">' +
            '<div><div class="sci-set-lbl">Apps Script 직접 연결</div><div class="sci-set-desc">엣지 장애 시 원본 서버로 즉시 우회</div></div>' +
            '<span class="sci-set-chev">' + svgChev + '</span>' +
          '</a>' +
        '</div>';
    }

    html += '</div>';
    sheet.innerHTML = html;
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
      else if (act === "reload") SCI_UI.clearCacheAndReload();
      else if (act === "pw") SCI_UI.openPwHelper();
      else if (act === "logout") { SCI_UI.closeSettings(); if (typeof doStudentLogout === "function") doStudentLogout(); }
      else if (act === "cmdk") { SCI_UI.closeSettings(); SCI_UI.openCmdK(); }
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

  var cmdkFocusIdx_ = 0;
  function renderCmdKList_(q) {
    var list = document.getElementById("sciCmdKList");
    if (!list) return;
    var query = String(q || "").trim().toLowerCase();
    var items = getNavItems_().filter(function (it) {
      if (!query) return true;
      return (it.title + " " + it.sub + " " + it.href).toLowerCase().indexOf(query) !== -1;
    });
    if (cmdkFocusIdx_ >= items.length) cmdkFocusIdx_ = 0;
    if (!items.length) {
      list.innerHTML = '<div class="sci-cmdk-empty">일치하는 메뉴가 없습니다.</div>';
      return;
    }
    list.innerHTML = items.map(function (it, idx) {
      return '<a class="sci-cmdk-item' + (idx === cmdkFocusIdx_ ? ' is-active' : '') + '" href="' + it.href + '" data-cmdk-idx="' + idx + '">' +
        '<div><div class="sci-cmdk-t">' + it.title + '</div><div class="sci-cmdk-s">' + it.sub + '</div></div>' +
        '<kbd class="sci-cmdk-kbd">' + it.key + '</kbd>' +
      '</a>';
    }).join("");
  }

  function ensureCmdK_() {
    if (document.getElementById("sciCmdKModal") || !document.body) return;
    var bd = document.createElement("div");
    bd.id = "sciCmdKBackdrop";
    bd.className = "sci-cmdk-backdrop no-print";
    bd.addEventListener("click", function () { SCI_UI.closeCmdK(); });

    var modal = document.createElement("div");
    modal.id = "sciCmdKModal";
    modal.className = "sci-cmdk-modal no-print";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "빠른 메뉴 이동");
    modal.innerHTML = '' +
      '<div class="sci-cmdk-head">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
        '<input id="sciCmdKInput" class="sci-cmdk-input" type="text" placeholder="이동할 화면 검색 (성적조회, 출석부, 피벗, 문제은행...)" autocomplete="off">' +
        '<kbd class="sci-cmdk-esc">ESC</kbd>' +
      '</div>' +
      '<div id="sciCmdKList" class="sci-cmdk-list"></div>';
    document.body.appendChild(bd);
    document.body.appendChild(modal);

    var inp = document.getElementById("sciCmdKInput");
    inp.addEventListener("input", function () {
      cmdkFocusIdx_ = 0;
      renderCmdKList_(inp.value);
    });
    inp.addEventListener("keydown", function (ev) {
      var items = document.querySelectorAll("#sciCmdKList .sci-cmdk-item");
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (items.length) { cmdkFocusIdx_ = (cmdkFocusIdx_ + 1) % items.length; renderCmdKList_(inp.value); }
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (items.length) { cmdkFocusIdx_ = (cmdkFocusIdx_ - 1 + items.length) % items.length; renderCmdKList_(inp.value); }
      } else if (ev.key === "Enter") {
        var cur = items[cmdkFocusIdx_];
        if (cur && cur.getAttribute("href")) {
          ev.preventDefault();
          window.location.assign(cur.getAttribute("href"));
        }
      }
    });
    renderCmdKList_("");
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
    setTheme: function (val) {
      var v = (val === "dark" || val === "light" || val === "auto") ? val : "light";
      try { localStorage.setItem(THEME_LS_KEY, v); } catch (_) {}
      applyThemeNow_(v);
      syncSettingsUi_();
    },
    setContrast: function (on) {
      try { localStorage.setItem(CONTRAST_LS_KEY, on ? "1" : "0"); } catch (_) {}
      applyContrastNow_(!!on);
      syncSettingsUi_();
    },
    setFontSize: function (val) {
      var v = (val === "sm" || val === "md" || val === "lg" || val === "xl") ? val : "md";
      if (typeof window.setFontScale === "function") {
        window.setFontScale(v);
      } else {
        try { localStorage.setItem(FS_LS_KEY, v); } catch (_) {}
        if (document.body) {
          document.body.classList.remove("fs-sm", "fs-md", "fs-lg", "fs-xl");
          document.body.classList.add("fs-" + v);
        }
      }
      syncSettingsUi_();
    },
    setDefaultView: function (val) {
      var v = (val === "report" || val === "attendance") ? val : "home";
      try { localStorage.setItem(DEFAULT_VIEW_LS_KEY, v); } catch (_) {}
      syncSettingsUi_();
      showToast_("다음 로그인부터 기본 화면이 적용됩니다.");
    },
    clearCacheAndReload: function () {
      showToast_("최신 데이터를 다시 불러옵니다...");
      idbClearAll().then(function () {
        setTimeout(function () { window.location.reload(); }, 180);
      });
    },
    wipeSessionCaches: function () {
      try { idbClearAll(); } catch (_) {}
    },
    triggerPwaInstall: function () {
      if (deferredInstallPrompt_ && typeof deferredInstallPrompt_.prompt === "function") {
        deferredInstallPrompt_.prompt();
        deferredInstallPrompt_ = null;
        return;
      }
      var isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      showToast_(isIos
        ? "Safari 하단 [공유] 아이콘 → [홈 화면에 추가]를 눌러 설치하세요."
        : "브라우저 주소창 우측 설치 아이콘 또는 메뉴 → [홈 화면에 추가]를 이용하세요.");
    },
    openPwHelper: function () {
      SCI_UI.closeSettings();
      if (document.body && document.body.classList.contains("is-logged-in")) {
        showToast_("비밀번호 변경은 로그아웃 후 로그인 화면 하단에서 가능합니다.");
        return;
      }
      var pwBox = document.getElementById("pwChangeBox");
      if (pwBox && pwBox.style.display !== "block" && typeof window.togglePwBox === "function") {
        window.togglePwBox();
      }
      if (pwBox && pwBox.scrollIntoView) {
        pwBox.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    },
    openCmdK: function () {
      if (isParentPortalPath_()) return;
      ensureCmdK_();
      cmdkFocusIdx_ = 0;
      var bd = document.getElementById("sciCmdKBackdrop");
      var md = document.getElementById("sciCmdKModal");
      var inp = document.getElementById("sciCmdKInput");
      if (bd) bd.classList.add("is-open");
      if (md) md.classList.add("is-open");
      if (inp) { inp.value = ""; renderCmdKList_(""); setTimeout(function () { inp.focus(); }, 30); }
    },
    closeCmdK: function () {
      var bd = document.getElementById("sciCmdKBackdrop");
      var md = document.getElementById("sciCmdKModal");
      if (bd) bd.classList.remove("is-open");
      if (md) md.classList.remove("is-open");
    },
    openParentPushCenter: function (optTab) {
      if (isParentPortalPath_() || isTeacherPreviewPath_()) return;
      openTeacherParentPushCenter_(optTab || "catalog");
    },
    closeParentPushCenter: function () {
      closeTeacherParentPushCenter_();
    },
    showToast: showToast_,
    syncSettingsUi: syncSettingsUi_
  };
  window.__SCI_UI__ = SCI_UI;

  document.addEventListener("keydown", function (ev) {
    if ((ev.metaKey || ev.ctrlKey) && String(ev.key || "").toLowerCase() === "k") {
      if (isParentPortalPath_()) return;
      ev.preventDefault();
      var md = document.getElementById("sciCmdKModal");
      if (md && md.classList.contains("is-open")) SCI_UI.closeCmdK();
      else SCI_UI.openCmdK();
    } else if (ev.key === "Escape") {
      SCI_UI.closeCmdK();
      SCI_UI.closeSettings();
      SCI_UI.closeParentPushCenter();
    }
  });

  // ===== 교사 전용 학부모 PWA 푸시 알림 현황 · 기준표 · 직접 발송 센터 =====
  var ppState_ = {
    tab: "catalog",
    loading: false,
    sending: false,
    data: null,
    err: "",
    sendMsg: "",
    sendTone: "",
    mode: "all",
    selClass: "",
    selErps: {},
    search: ""
  };

  var PP_DEFAULT_CATALOG_ = [
    { type: "score", badge: "자동 발송", title: "새 과학 성적표 등록 알림", trigger: "선생님이 성적 입력 또는 AI 자동채점을 저장할 때", target: "해당 시험 성적이 입력된 학생·학부모 기기", openLabel: "과학 성적표", privacyNote: "잠금화면 보호를 위해 점수는 표시하지 않고 등록 안내만 전송합니다." },
    { type: "video", badge: "자동 발송", title: "결석 보강 영상 · 교안 등록 알림", trigger: "출석부에서 결석·조퇴·영상보강 처리 후 수업 영상·교안을 저장할 때", target: "해당 수업일 결석·조퇴·영상보강 대상 학생 기기만 (출석생 제외)", openLabel: "출석부 · 결석 영상", privacyNote: "수업일로부터 14일(2주) 시청 기한 안내가 함께 전달됩니다." },
    { type: "note", badge: "자동 발송", title: "학생용 수업 요약 강의노트 공개 알림", trigger: "선생님이 학생용 손필기 요약 강의노트를 공개 저장할 때", target: "전체 공개 노트는 해당 반 학생, 결석생 전용 노트는 해당 결석 학생만", openLabel: "강의노트 요약", privacyNote: "학생용 요약노트 링크만 전송되며 교사용 교안은 포함되지 않습니다." },
    { type: "comment", badge: "자동 발송", title: "선생님 개별 총평 등록 알림", trigger: "선생님이 학생별 성적표에 개별 학습 총평을 작성·저장할 때", target: "해당 학생·학부모 기기", openLabel: "과학 성적표", privacyNote: "총평 본문 대신 등록 완료 안내만 발송되어 로그인 후 안전하게 확인합니다." },
    { type: "notice", badge: "선생님 직접 발송", title: "학원 공지 · 직접 안내 알림", trigger: "선생님이 이 [학부모 알림] 센터에서 전체·반·개별 학생 대상으로 직접 발송할 때", target: "선생님이 선택한 구독 기기 (전체 / 특정 반 / 개별 학생)", openLabel: "학부모 포털", privacyNote: "학부모가 항목별 설정에서 언제든 ON/OFF할 수 있습니다." }
  ];

  function ppEsc_(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ppReadTeacherName_() {
    try {
      var raw = localStorage.getItem(AUTH_LS_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && o.name) return String(o.name).trim();
      }
    } catch (_) {}
    return "담당 선생님";
  }

  function ppTypeLabel_(t) {
    if (t === "score") return "성적표";
    if (t === "video") return "보강영상";
    if (t === "note") return "강의노트";
    if (t === "comment") return "개별총평";
    return "직접공지";
  }

  function ensureTeacherParentPushModal_() {
    if (document.getElementById("sciParentPushModal")) return;
    var bd = document.createElement("div");
    bd.id = "sciParentPushBackdrop";
    bd.className = "sci-pp-backdrop no-print";
    bd.addEventListener("click", closeTeacherParentPushCenter_);

    var md = document.createElement("aside");
    md.id = "sciParentPushModal";
    md.className = "sci-pp-modal no-print";
    md.setAttribute("role", "dialog");
    md.setAttribute("aria-modal", "true");
    md.setAttribute("aria-label", "학부모 실시간 푸시 알림 센터");
    md.innerHTML =
      '<div class="sci-pp-head">' +
        '<div>' +
          '<h2 class="sci-pp-title">학부모 실시간 푸시 알림 센터</h2>' +
          '<p class="sci-pp-sub">카톡·문자 비용 0원 PWA 웹푸시 · 자동 4종 + 선생님 직접 발송 1종</p>' +
        '</div>' +
        '<div class="sci-pp-head-acts">' +
          '<button type="button" class="sci-pp-btn" id="sciPpRefreshBtn">새로고침</button>' +
          '<button type="button" class="sci-pp-btn" id="sciPpCloseBtn">닫기</button>' +
        '</div>' +
      '</div>' +
      '<div class="sci-pp-body" id="sciPpBody"></div>';

    document.body.appendChild(bd);
    document.body.appendChild(md);

    var rBtn = document.getElementById("sciPpRefreshBtn");
    if (rBtn) rBtn.addEventListener("click", function () { fetchTeacherParentPushAdmin_(); });
    var cBtn = document.getElementById("sciPpCloseBtn");
    if (cBtn) cBtn.addEventListener("click", closeTeacherParentPushCenter_);
  }

  function openTeacherParentPushCenter_(tab) {
    ensureTeacherParentPushModal_();
    if (tab) ppState_.tab = tab;
    ppState_.sendMsg = "";
    var bd = document.getElementById("sciParentPushBackdrop");
    var md = document.getElementById("sciParentPushModal");
    if (bd) bd.classList.add("is-open");
    if (md) md.classList.add("is-open");
    renderTeacherParentPushCenter_();
    fetchTeacherParentPushAdmin_();
  }

  function closeTeacherParentPushCenter_() {
    var bd = document.getElementById("sciParentPushBackdrop");
    var md = document.getElementById("sciParentPushModal");
    if (bd) bd.classList.remove("is-open");
    if (md) md.classList.remove("is-open");
  }

  function fetchTeacherParentPushAdmin_() {
    var pw = readSavedTeacherPw();
    if (!pw) {
      ppState_.loading = false;
      ppState_.err = "선생님 로그인 후 학부모 알림 현황을 조회할 수 있습니다.";
      renderTeacherParentPushCenter_();
      return;
    }
    ppState_.loading = true;
    ppState_.err = "";
    renderTeacherParentPushCenter_();
    invokeSci(
      "getScienceParentPushAdmin",
      [pw],
      function (res) {
        ppState_.loading = false;
        if (res && res.success) {
          ppState_.data = res;
          ppState_.err = "";
        } else {
          ppState_.err = (res && res.msg) || "알림 현황을 불러오지 못했습니다.";
        }
        renderTeacherParentPushCenter_();
      },
      function (err) {
        ppState_.loading = false;
        ppState_.err = "서버 연결 오류: " + (err && err.message ? err.message : err);
        renderTeacherParentPushCenter_();
      }
    );
  }

  function sendTeacherParentPushManual_() {
    var pw = readSavedTeacherPw();
    if (!pw) {
      ppState_.sendMsg = "선생님 로그인 세션이 필요합니다.";
      ppState_.sendTone = "err";
      renderTeacherParentPushCenter_();
      return;
    }
    var titleEl = document.getElementById("sciPpTitleInput");
    var bodyEl = document.getElementById("sciPpBodyInput");
    var urlEl = document.getElementById("sciPpUrlSelect");
    var clsEl = document.getElementById("sciPpClassSelect");
    var title = titleEl ? titleEl.value.trim() : "";
    var body = bodyEl ? bodyEl.value.trim() : "";
    var openUrl = urlEl ? urlEl.value : "/";
    var className = clsEl ? clsEl.value : ppState_.selClass;
    var erps = Object.keys(ppState_.selErps).filter(function (k) { return ppState_.selErps[k]; });

    if (!title || !body) {
      ppState_.sendMsg = "알림 제목과 내용을 모두 입력해 주세요.";
      ppState_.sendTone = "err";
      renderTeacherParentPushCenter_();
      return;
    }
    if (ppState_.mode === "class" && !className) {
      ppState_.sendMsg = "발송할 반을 선택해 주세요.";
      ppState_.sendTone = "err";
      renderTeacherParentPushCenter_();
      return;
    }
    if (ppState_.mode === "erps" && !erps.length) {
      ppState_.sendMsg = "알림을 보낼 학생을 1명 이상 선택해 주세요.";
      ppState_.sendTone = "err";
      renderTeacherParentPushCenter_();
      return;
    }

    ppState_.sending = true;
    ppState_.sendMsg = "";
    renderTeacherParentPushCenter_();

    invokeSci(
      "sendScienceParentPushManual",
      [pw, { mode: ppState_.mode, className: className, erps: erps, title: title, body: body, openUrl: openUrl }, ppReadTeacherName_()],
      function (res) {
        ppState_.sending = false;
        if (res && res.success) {
          ppState_.sendMsg = res.msg || "학부모 기기로 알림을 발송했습니다.";
          ppState_.sendTone = "ok";
          showToast_(ppState_.sendMsg);
          fetchTeacherParentPushAdmin_();
        } else {
          ppState_.sendMsg = (res && res.msg) || "알림 발송에 실패했습니다.";
          ppState_.sendTone = "err";
          renderTeacherParentPushCenter_();
        }
      },
      function (err) {
        ppState_.sending = false;
        ppState_.sendMsg = "발송 오류: " + (err && err.message ? err.message : err);
        ppState_.sendTone = "err";
        renderTeacherParentPushCenter_();
      }
    );
  }

  function renderTeacherParentPushCenter_() {
    var body = document.getElementById("sciPpBody");
    if (!body) return;
    var d = ppState_.data || {};
    var sum = d.summary || { uniqueStudents: 0, enabledDevices: 0, recentLogCount: 0 };
    var catalog = Array.isArray(d.catalog) && d.catalog.length ? d.catalog : PP_DEFAULT_CATALOG_;
    var students = Array.isArray(d.students) ? d.students : [];
    var classes = Array.isArray(d.classes) ? d.classes : [];
    var logs = Array.isArray(d.recentLogs) ? d.recentLogs : [];
    var guidePushUrl = "https://cholonglim.github.io/guide/#sec-push";

    var kpiHtml =
      '<div class="sci-pp-kpis">' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">알림 켠 학생</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.uniqueStudents + "명")) + '</div></div>' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">연결된 기기</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.enabledDevices + "대")) + '</div></div>' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">최근 발송 이력</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.recentLogCount + "건")) + '</div></div>' +
      '</div>';

    var guideBarHtml =
      '<div class="sci-pp-guide-bar">' +
        '<div class="sci-pp-guide-txt">' +
          '<strong>학부모 이용 설명서 · 알림 안내 (#sec-push)</strong>' +
          '<span>받을 수 있는 알림 5종과 아이폰·갤럭시 알림 켜는 법이 정리되어 있습니다.</span>' +
        '</div>' +
        '<div class="sci-pp-guide-acts">' +
          '<a class="sci-pp-btn primary" href="/guide/#sec-push" target="_blank" rel="noopener noreferrer">설명서 열기</a>' +
          '<button type="button" class="sci-pp-btn" id="sciPpCopyGuideBtn">링크 복사</button>' +
        '</div>' +
      '</div>';

    var tabs = [
      { id: "catalog", label: "알림 기준표 (5종)" },
      { id: "subs", label: "구독 학생 (" + sum.uniqueStudents + ")" },
      { id: "send", label: "직접 발송" },
      { id: "logs", label: "발송 기록 (" + logs.length + ")" }
    ];
    var tabsHtml = '<div class="sci-pp-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button type="button" role="tab" class="sci-pp-tab' + (ppState_.tab === t.id ? " is-active" : "") + '" data-pp-tab="' + t.id + '">' + t.label + '</button>';
    }).join("") + '</div>';

    var errHtml = ppState_.err ? '<div class="sci-pp-alert is-err">' + ppEsc_(ppState_.err) + '</div>' : "";
    var panelHtml = "";

    if (ppState_.tab === "catalog") {
      panelHtml = '<div class="sci-pp-list">' + catalog.map(function (c, idx) {
        var isManual = c.type === "notice";
        return (
          '<div class="sci-pp-card">' +
            '<div class="sci-pp-card-head">' +
              '<span class="sci-pp-card-title">' + (idx + 1) + '. ' + ppEsc_(c.title) + '</span>' +
              '<span class="sci-pp-pill' + (isManual ? " is-manual" : "") + '">' + ppEsc_(c.badge || "자동 발송") + '</span>' +
            '</div>' +
            '<div class="sci-pp-kv"><strong>발송 시점</strong><span>' + ppEsc_(c.trigger) + '</span></div>' +
            '<div class="sci-pp-kv"><strong>받는 대상</strong><span>' + ppEsc_(c.target) + '</span></div>' +
            '<div class="sci-pp-kv"><strong>이동 화면</strong><span>' + ppEsc_(c.openLabel || "학부모 포털") + '</span></div>' +
            '<div class="sci-pp-note">' + ppEsc_(c.privacyNote || "") + '</div>' +
          '</div>'
        );
      }).join("") + '</div>';
    } else if (ppState_.tab === "subs") {
      var q = String(ppState_.search || "").trim().toLowerCase();
      var filtered = students.filter(function (s) {
        if (!q) return true;
        var hay = (s.studentName + " " + s.erp + " " + (s.classes || []).join(" ")).toLowerCase();
        return hay.indexOf(q) !== -1;
      });
      var searchHtml = '<input type="search" id="sciPpSubSearch" class="sci-pp-input" placeholder="학생 이름 · 반 · ERP 검색..." value="' + ppEsc_(ppState_.search) + '" style="margin-bottom:10px;" />';
      if (!filtered.length) {
        panelHtml = searchHtml +
          '<div class="sci-pp-empty">' +
            '<strong>' + (students.length ? "검색 조건에 맞는 구독 학생이 없습니다." : "아직 알림을 켠 학부모 기기가 없습니다.") + '</strong>' +
            '<p>학부모님이 포털(https://cholonglim.github.io)에 로그인해 홈 화면의 [알림 켜기]를 누르면 이곳에 실시간으로 표시됩니다. 위의 [링크 복사]로 알림 안내 설명서를 공유해 보세요.</p>' +
          '</div>';
      } else {
        panelHtml = searchHtml + '<div class="sci-pp-list">' + filtered.map(function (s) {
          var clsTxt = (s.classes && s.classes.length) ? s.classes.join(", ") : "반 미지정";
          var p = s.prefs || {};
          var prefTags = [
            p.score ? "성적표" : "",
            p.video ? "보강영상" : "",
            p.note ? "강의노트" : "",
            p.comment ? "총평" : "",
            p.notice ? "공지" : ""
          ].filter(Boolean).map(function (lb) { return '<span class="sci-pp-mini-tag">' + lb + '</span>'; }).join("");
          return (
            '<div class="sci-pp-card">' +
              '<div class="sci-pp-card-head">' +
                '<span class="sci-pp-card-title">' + ppEsc_(s.studentName) + ' <small style="font-weight:500;opacity:0.7;">(' + ppEsc_(s.erp) + ')</small></span>' +
                '<span class="sci-pp-pill">' + (s.enabledCount || 0) + '대 연결</span>' +
              '</div>' +
              '<div class="sci-pp-kv"><strong>소속 반</strong><span>' + ppEsc_(clsTxt) + '</span></div>' +
              '<div class="sci-pp-kv"><strong>기기</strong><span>' + ppEsc_((s.deviceLabels || []).join(", ") || "브라우저") + '</span></div>' +
              '<div class="sci-pp-kv"><strong>수신 항목</strong><span class="sci-pp-mini-row">' + (prefTags || "전체 해제") + '</span></div>' +
              (s.lastPushedAt ? '<div class="sci-pp-note">최근 발송: ' + ppEsc_(s.lastPushedAt) + '</div>' : "") +
            '</div>'
          );
        }).join("") + '</div>';
      }
    } else if (ppState_.tab === "send") {
      var modeBtns = [
        { id: "all", label: "전체 구독자 (" + sum.uniqueStudents + "명)" },
        { id: "class", label: "특정 반" },
        { id: "erps", label: "개별 학생 선택" }
      ].map(function (m) {
        return '<button type="button" class="sci-pp-mode-btn' + (ppState_.mode === m.id ? " is-active" : "") + '" data-pp-mode="' + m.id + '">' + m.label + '</button>';
      }).join("");

      var targetExtra = "";
      if (ppState_.mode === "class") {
        var opts = classes.length
          ? classes.map(function (c) { return '<option value="' + ppEsc_(c) + '"' + (ppState_.selClass === c ? " selected" : "") + '>' + ppEsc_(c) + '</option>'; }).join("")
          : '<option value="">구독 중인 반이 아직 없습니다</option>';
        targetExtra = '<label class="sci-pp-label">대상 반 선택<select id="sciPpClassSelect" class="sci-pp-input">' + opts + '</select></label>';
      } else if (ppState_.mode === "erps") {
        if (!students.length) {
          targetExtra = '<div class="sci-pp-alert">구독 중인 학생이 아직 없습니다.</div>';
        } else {
          targetExtra = '<div class="sci-pp-stu-picker">' + students.map(function (s) {
            var chk = ppState_.selErps[s.erp] ? " checked" : "";
            return '<label class="sci-pp-stu-chk"><input type="checkbox" data-pp-erp="' + ppEsc_(s.erp) + '"' + chk + ' /><span>' + ppEsc_(s.studentName) + ' (' + ppEsc_((s.classes || []).join("/") || s.erp) + ')</span></label>';
          }).join("") + '</div>';
        }
      }

      var sendMsgHtml = ppState_.sendMsg
        ? '<div class="sci-pp-alert ' + (ppState_.sendTone === "ok" ? "is-ok" : "is-err") + '">' + ppEsc_(ppState_.sendMsg) + '</div>'
        : "";

      panelHtml =
        '<div class="sci-pp-form">' +
          '<div class="sci-pp-label">발송 대상</div>' +
          '<div class="sci-pp-mode-row">' + modeBtns + '</div>' +
          targetExtra +
          '<label class="sci-pp-label">알림 제목 (최대 90자)<input type="text" id="sciPpTitleInput" class="sci-pp-input" maxlength="90" placeholder="예: 이번 주 토요일 보강 수업 시간 안내" /></label>' +
          '<label class="sci-pp-label">알림 내용 (최대 220자 · 민감 점수 기재 지양)<textarea id="sciPpBodyInput" class="sci-pp-input" rows="3" maxlength="220" placeholder="예: 12월 14일(토) 물리학 수업 안내가 포털에 등록되었습니다. 확인 부탁드립니다."></textarea></label>' +
          '<label class="sci-pp-label">알림을 눌렀을 때 열리는 화면' +
            '<select id="sciPpUrlSelect" class="sci-pp-input">' +
              '<option value="/">학부모 포털 홈</option>' +
              '<option value="/?view=report">과학 성적표</option>' +
              '<option value="/?view=attendance">출석부 · 결석 보강 영상</option>' +
              '<option value="/?view=notes">수업 요약 강의노트</option>' +
              '<option value="/?view=roadmap">물리학 로드맵</option>' +
            '</select>' +
          '</label>' +
          sendMsgHtml +
          '<button type="button" class="sci-pp-btn primary is-full" id="sciPpSendNowBtn"' + (ppState_.sending ? " disabled" : "") + '>' + (ppState_.sending ? "발송 중..." : "지금 학부모 기기로 푸시 알림 발송") + '</button>' +
        '</div>';
    } else {
      if (!logs.length) {
        panelHtml = '<div class="sci-pp-empty"><strong>최근 발송 기록이 아직 없습니다.</strong><p>성적 저장·결석 보강영상 저장·강의노트 공개·총평 저장 또는 직접 발송 시 이곳에 자동 기록됩니다.</p></div>';
      } else {
        panelHtml = '<div class="sci-pp-list">' + logs.map(function (l) {
          return (
            '<div class="sci-pp-card">' +
              '<div class="sci-pp-card-head">' +
                '<span class="sci-pp-card-title">' + ppEsc_(l.title) + '</span>' +
                '<span class="sci-pp-pill' + (l.pushType === "notice" ? " is-manual" : "") + '">' + ppTypeLabel_(l.pushType) + '</span>' +
              '</div>' +
              '<div class="sci-pp-note" style="margin-top:0;margin-bottom:6px;border:none;padding:0;">' + ppEsc_(l.body) + '</div>' +
              '<div class="sci-pp-log-meta">' +
                '<span>대상: ' + ppEsc_(l.targetSummary) + '</span>' +
                '<span>성공: 학생 ' + (l.sentStudents || 0) + '명 · 기기 ' + (l.sentDevices || 0) + '대' + (l.failedDevices ? (" (만료정리 " + l.failedDevices + ")") : "") + '</span>' +
                '<span>' + ppEsc_(l.actor) + ' · ' + ppEsc_(l.createdAt) + '</span>' +
              '</div>' +
            '</div>'
          );
        }).join("") + '</div>';
      }
    }

    body.innerHTML = kpiHtml + guideBarHtml + tabsHtml + errHtml + panelHtml;

    var copyBtn = document.getElementById("sciPpCopyGuideBtn");
    if (copyBtn) {
      copyBtn.addEventListener("click", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(guidePushUrl).then(function () {
            showToast_("학부모 알림 안내 설명서 링크가 복사되었습니다.");
          }).catch(function () { showToast_(guidePushUrl); });
        } else {
          showToast_(guidePushUrl);
        }
      });
    }
    body.querySelectorAll("[data-pp-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        ppState_.tab = btn.getAttribute("data-pp-tab") || "catalog";
        renderTeacherParentPushCenter_();
      });
    });
    var searchInp = document.getElementById("sciPpSubSearch");
    if (searchInp) {
      searchInp.addEventListener("input", function () {
        ppState_.search = searchInp.value || "";
        renderTeacherParentPushCenter_();
        var nextInp = document.getElementById("sciPpSubSearch");
        if (nextInp) { nextInp.focus(); nextInp.selectionStart = nextInp.selectionEnd = nextInp.value.length; }
      });
    }
    body.querySelectorAll("[data-pp-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        ppState_.mode = btn.getAttribute("data-pp-mode") || "all";
        if (ppState_.mode === "class" && !ppState_.selClass && classes.length) ppState_.selClass = classes[0];
        renderTeacherParentPushCenter_();
      });
    });
    var clsSel = document.getElementById("sciPpClassSelect");
    if (clsSel) {
      clsSel.addEventListener("change", function () { ppState_.selClass = clsSel.value || ""; });
    }
    body.querySelectorAll("[data-pp-erp]").forEach(function (chk) {
      chk.addEventListener("change", function () {
        var e = chk.getAttribute("data-pp-erp") || "";
        if (e) ppState_.selErps[e] = chk.checked;
      });
    });
    var sendBtn = document.getElementById("sciPpSendNowBtn");
    if (sendBtn) sendBtn.addEventListener("click", sendTeacherParentPushManual_);
  }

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
    var stEl = document.getElementById("sciSetEdgeStatus");
    if (stEl) stEl.textContent = lastEdgeState_.title;
  }

  var PILL_ICONS = {
    navTeacher: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-report.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navPivot: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-pivot.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navAttendance: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-attendance.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navBoard: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-board.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navManage: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-manage.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navInput: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-input.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navTestbank: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-bank.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navNotes: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-notes.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navCounsel: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-counsel.webp" alt="" width="18" height="18" decoding="async" /></span>',
    navParent: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-orbit.webp" alt="" width="18" height="18" decoding="async" /></span>'
  };

  var NAV_CHEVRON_SVG = '<svg class="sci-gb-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
  var NAV_CHECK_SVG = '<svg class="sci-gb-dd-chk" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  var TEACHER_NAV_GROUPS = [
    {
      id: "grades",
      label: "성적 · 분석",
      shortLabel: "성적",
      items: [
        { id: "teacher", label: "학생별 조회", desc: "성적표 · 로드맵 · 총평 · 상담 초안", href: "/teacher/", rpc: "getScienceTeacherBundle", icon: PILL_ICONS.navTeacher },
        { id: "pivot", label: "피벗 · 문항분석", desc: "반/시험 통계 · 오답 워크북 · 엑셀", href: "/pivot/", rpc: "getScienceTeacherBundle", icon: PILL_ICONS.navPivot },
        { id: "input", label: "성적 입력 · 자동채점", desc: "점수 입력 · 스캔 AI 자동채점", href: "/input/", rpc: "getScienceTeacherBundle", icon: PILL_ICONS.navInput }
      ]
    },
    {
      id: "attendance",
      label: "출결 · 전광판",
      shortLabel: "출결",
      items: [
        { id: "att", label: "출석부 · 보강영상", desc: "일별 출결 · 결석 보강 · 약점 워크북", href: "/att/", rpc: "getScienceAttendanceBundle", icon: PILL_ICONS.navAttendance },
        { id: "board", label: "실시간 전광판", desc: "학원 모니터용 실시간 출결 현황", href: "/att/?tab=board", rpc: "getScienceAttendanceBundle", icon: PILL_ICONS.navBoard }
      ]
    },
    {
      id: "students",
      label: "학생 · 상담",
      shortLabel: "학생",
      items: [
        { id: "manage", label: "반 · 학생 관리", desc: "반 편성 · 분기 진급 · 학생 명단", href: "/manage/", rpc: "getScienceManageInit", icon: PILL_ICONS.navManage },
        { id: "counsel", label: "학생 상담 관리", desc: "맞춤 상담 초안 · 누적 이력 · 후속 일정", href: "/counsel/", rpc: "listScienceCounselingLogs", icon: PILL_ICONS.navCounsel }
      ]
    },
    {
      id: "content",
      label: "문제 · 강의",
      shortLabel: "문제",
      items: [
        { id: "bank", label: "문제은행 · WT 출제", desc: "기출 · 시중교재 · 22개정 통합 문제은행 · QR 자동채점", href: "/bank/", rpc: "getScienceCustomBank", icon: PILL_ICONS.navTestbank },
        { id: "notes", label: "강의노트 · 판서", desc: "교사용 판서 교안 · 결석생 요약노트", href: "/notes/", rpc: "listScienceLectureNotes", icon: PILL_ICONS.navNotes }
      ]
    }
  ];

  function detectActiveTeacherSeg_() {
    var p = (window.location.pathname || "/").toLowerCase();
    if (p.indexOf("/teacher") === 0) return "teacher";
    if (p.indexOf("/pivot") === 0) return "pivot";
    if (p.indexOf("/att") === 0) {
      try {
        var sp = new URLSearchParams(window.location.search || "");
        if (String(sp.get("tab") || "").toLowerCase() === "board" || sp.get("wall") === "1") return "board";
      } catch (_) {}
      return "att";
    }
    if (p.indexOf("/manage") === 0) return "manage";
    if (p.indexOf("/input") === 0) return "input";
    if (p.indexOf("/bank") === 0) return "bank";
    if (p.indexOf("/notes") === 0) return "notes";
    if (p.indexOf("/counsel") === 0) return "counsel";
    return "";
  }

  function syncTeacherGlobalBar_() {
    var bar = document.getElementById("sciGlobalBar");
    if (!bar || !document.body) return;
    var curViewerFlag = isCurrentUserViewer_() ? "1" : "0";
    if (bar.dataset && bar.dataset.viewerMode !== curViewerFlag) {
      try { bar.parentNode.removeChild(bar); } catch (_) {}
      mountTeacherGlobalBar_();
      return;
    }
    var loginBox = document.getElementById("loginBox");
    var bootCard = document.getElementById("bootCard");
    var loginVisible = false;
    var bootVisible = false;
    try {
      if (loginBox) loginVisible = window.getComputedStyle(loginBox).display !== "none";
      if (bootCard) bootVisible = window.getComputedStyle(bootCard).display !== "none";
    } catch (_) {}
    var showBar = !loginVisible && !bootVisible;
    bar.classList.toggle("is-visible", showBar);
    document.body.classList.toggle("has-sci-global-bar", showBar);
    document.body.classList.toggle("sci-is-login-stage", loginVisible);

    var rightSlot = document.getElementById("sciGlobalRight");
    var tcBtn = document.getElementById("sciTcHeaderBtn");
    if (tcBtn && curViewerFlag === "1") {
      tcBtn.style.display = "none";
    } else if (rightSlot && tcBtn && tcBtn.parentNode !== rightSlot) {
      rightSlot.insertBefore(tcBtn, rightSlot.firstChild);
    }
  }

  function mountTeacherGlobalBar_() {
    if (isParentPortalPath_() || isTeacherPreviewPath_() || !document.body || document.getElementById("sciGlobalBar")) return;
    var isViewer = isCurrentUserViewer_();
    var activeId = detectActiveTeacherSeg_();
    var bar = document.createElement("header");
    bar.id = "sciGlobalBar";
    bar.className = "sci-global-bar no-print" + (isViewer ? " is-viewer-bar" : "");
    bar.dataset.viewerMode = isViewer ? "1" : "0";
    bar.setAttribute("aria-label", isViewer ? "준관리자 열람 전용 내비게이션" : "교사용 전역 내비게이션");

    var navHtml = "";
    if (isViewer) {
      var viewerList = [
        { id: "preview", label: "학부모처럼 성적 보기", href: "/teacher/preview/", rpc: "getScienceParentPreviewForTeacher", icon: PILL_ICONS.navParent },
        { id: "board", label: "전체 출결 현황", href: "/att/?tab=board", rpc: "getScienceAttendanceBundle", icon: PILL_ICONS.navBoard }
      ];
      navHtml = viewerList.map(function (it) {
        var isAct = it.id === "board" && (activeId === "board" || activeId === "att");
        var cls = "sci-gb-link" + (isAct ? " active" : "");
        return '<a class="' + cls + '" href="' + it.href + '" data-gb-rpc="' + it.rpc + '">' + it.icon + '<span>' + it.label + '</span></a>';
      }).join("");
    } else {
      navHtml = TEACHER_NAV_GROUPS.map(function (grp) {
        var grpActive = grp.items.some(function (it) { return it.id === activeId; });
        var itemsHtml = grp.items.map(function (it) {
          var isAct = it.id === activeId;
          return '<a class="sci-gb-dd-item' + (isAct ? ' active' : '') + '" role="menuitem" href="' + it.href + '" data-gb-id="' + it.id + '" data-gb-rpc="' + it.rpc + '">' +
            '<span class="sci-gb-dd-ico" aria-hidden="true">' + it.icon + '</span>' +
            '<span class="sci-gb-dd-txt">' +
              '<span class="sci-gb-dd-title">' + it.label + '</span>' +
              '<span class="sci-gb-dd-desc">' + it.desc + '</span>' +
            '</span>' +
            NAV_CHECK_SVG +
          '</a>';
        }).join("");
        return '<div class="sci-gb-group" data-gb-group="' + grp.id + '">' +
          '<button type="button" class="sci-gb-trigger' + (grpActive ? ' active' : '') + '" aria-haspopup="true" aria-expanded="false">' +
            '<span class="sci-gb-lbl-full">' + grp.label + '</span>' +
            '<span class="sci-gb-lbl-short">' + grp.shortLabel + '</span>' +
            NAV_CHEVRON_SVG +
          '</button>' +
          '<div class="sci-gb-dropdown" role="menu" aria-label="' + grp.label + ' 메뉴">' +
            '<div class="sci-gb-dd-head">' + grp.label + '</div>' +
            itemsHtml +
          '</div>' +
        '</div>';
      }).join("");
    }

    bar.innerHTML = '' +
      '<div class="sci-gb-inner">' +
        '<a class="sci-gb-brand" href="' + (isViewer ? "/teacher/preview/" : "/teacher/") + '" title="' + (isViewer ? "CMS 주말과학 준관리자 열람 전용" : "CMS 주말과학 · 임초롱Tr. 물리 교사용 포털") + '">' +
          '<span class="sci-cms-logo-box is-sm" role="img" aria-label="CMS"></span>' +
          '<span class="sci-cms-sep" aria-hidden="true"></span>' +
          '<span class="sci-gb-brand-txt">주말과학</span>' +
          (isViewer ? '<span style="margin-left:6px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(20,83,77,0.10);color:#14534d;border:1px solid rgba(20,83,77,0.24);">준관리자 · 열람 전용</span>' : '') +
        '</a>' +
        '<nav class="sci-gb-nav' + (isViewer ? ' is-viewer-nav' : ' is-grouped-nav') + '" aria-label="' + (isViewer ? "열람 메뉴" : "선생님 도구") + '">' + navHtml + '</nav>' +
        '<div class="sci-global-right" id="sciGlobalRight">' +
          (isViewer ? '' : (
            '<a id="sciGbScanPill" class="sci-gb-tool-btn sci-gb-scan-pill" href="/input/?tab=autograde&watch=1" style="display:none;" title="C:\SCAN 폴더 실시간 자동채점 상태 확인">' +
              '<span class="sci-gb-scan-dot" aria-hidden="true"></span>' +
              '<span id="sciGbScanPillTxt">스캔 감시</span>' +
            '</a>' +
            '<button type="button" id="sciGbParentPush" class="sci-gb-tool-btn" title="학부모 알림 센터 · 5종 기준표 · 직접 발송" aria-label="학부모 알림 센터">' +
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
              '<span>알림</span>' +
            '</button>'
          )) +
          '<button type="button" id="sciGbCmdK" class="sci-gb-tool-btn" title="빠른 화면 이동 (Ctrl+K / ⌘K)" aria-label="빠른 화면 이동">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
            '<span>⌘K</span>' +
          '</button>' +
          '<button type="button" id="sciGbSettings" class="sci-gb-tool-btn is-icon" title="화면 · 포털 설정" aria-label="화면 및 포털 설정">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>' +
          '</button>' +
        '</div>' +
      '</div>';

    document.body.insertBefore(bar, document.body.firstChild);

    var closeAllGroups_ = function () {
      bar.querySelectorAll(".sci-gb-group.is-open").forEach(function (g) {
        g.classList.remove("is-open");
        var btn = g.querySelector(".sci-gb-trigger");
        if (btn) btn.setAttribute("aria-expanded", "false");
      });
    };

    var openGroup_ = function (grpEl) {
      bar.querySelectorAll(".sci-gb-group.is-open").forEach(function (g) {
        if (g !== grpEl) {
          g.classList.remove("is-open");
          var b = g.querySelector(".sci-gb-trigger");
          if (b) b.setAttribute("aria-expanded", "false");
        }
      });
      grpEl.classList.add("is-open");
      var btn = grpEl.querySelector(".sci-gb-trigger");
      if (btn) btn.setAttribute("aria-expanded", "true");
    };

    var hoverCloseTimer_ = null;
    var lastHoverOpenTs_ = 0;
    var isDesktopHover_ = function () {
      try { return window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches; } catch (_) { return false; }
    };

    bar.querySelectorAll(".sci-gb-group").forEach(function (grpEl) {
      var trig = grpEl.querySelector(".sci-gb-trigger");
      if (!trig) return;
      grpEl.addEventListener("mouseenter", function () {
        if (!isDesktopHover_()) return;
        if (hoverCloseTimer_) { clearTimeout(hoverCloseTimer_); hoverCloseTimer_ = null; }
        if (!grpEl.classList.contains("is-open")) {
          lastHoverOpenTs_ = Date.now();
          openGroup_(grpEl);
        }
      });
      grpEl.addEventListener("mouseleave", function () {
        if (!isDesktopHover_()) return;
        if (hoverCloseTimer_) clearTimeout(hoverCloseTimer_);
        hoverCloseTimer_ = setTimeout(function () {
          hoverCloseTimer_ = null;
          grpEl.classList.remove("is-open");
          trig.setAttribute("aria-expanded", "false");
        }, 140);
      });
      trig.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var wasOpen = grpEl.classList.contains("is-open");
        if (wasOpen && (Date.now() - lastHoverOpenTs_) < 380) return;
        if (wasOpen) {
          closeAllGroups_();
        } else {
          openGroup_(grpEl);
        }
      });
    });

    document.addEventListener("click", function (ev) {
      if (!bar.contains(ev.target)) closeAllGroups_();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape") closeAllGroups_();
    });

    bar.querySelectorAll(".sci-gb-link, .sci-gb-dd-item").forEach(function (a) {
      var href = a.getAttribute("href") || "";
      var rpc = a.getAttribute("data-gb-rpc") || "";
      var warm = function () { warmNavTarget(href, rpc); };
      a.addEventListener("mouseenter", warm, { passive: true });
      a.addEventListener("touchstart", warm, { passive: true, once: true });
      a.addEventListener("click", function (ev) {
        closeAllGroups_();
        var curPath = (window.location.pathname || "").toLowerCase();
        if (curPath.indexOf("/att") === 0 && (href === "/att/" || href === "/att/?tab=board") && typeof window.switchSubTab === "function") {
          ev.preventDefault();
          var targetTab = href.indexOf("tab=board") !== -1 ? "board" : "daily";
          window.switchSubTab(targetTab);
          var activeSeg = targetTab === "board" ? "board" : "att";
          bar.querySelectorAll(".sci-gb-dd-item").forEach(function (item) {
            var match = item.getAttribute("data-gb-id") === activeSeg;
            item.classList.toggle("active", match);
          });
        } else if (curPath.indexOf("/bank") === 0 && (href === "/bank/" || href === "/bank/?tab=extbank") && typeof window.switchBankStudioTab === "function") {
          ev.preventDefault();
          var bankTab = href.indexOf("tab=extbank") !== -1 ? "extbank" : "author";
          window.switchBankStudioTab(bankTab);
          try { window.history.replaceState(null, "", href); } catch (_) {}
          var activeBankSeg = bankTab === "extbank" ? "extbank" : "bank";
          bar.querySelectorAll(".sci-gb-dd-item").forEach(function (item) {
            var match = item.getAttribute("data-gb-id") === activeBankSeg;
            item.classList.toggle("active", match);
          });
        }
      });
    });
    var ppBtn = document.getElementById("sciGbParentPush");
    if (ppBtn) ppBtn.addEventListener("click", function () { SCI_UI.openParentPushCenter("catalog"); });
    var cmdBtn = document.getElementById("sciGbCmdK");
    if (cmdBtn) cmdBtn.addEventListener("click", function () { SCI_UI.openCmdK(); });
    var setBtn = document.getElementById("sciGbSettings");
    if (setBtn) setBtn.addEventListener("click", function () { SCI_UI.openSettings(); });

    syncTeacherGlobalBar_();
    try {
      var mo = new MutationObserver(function () { syncTeacherGlobalBar_(); });
      var loginBox = document.getElementById("loginBox");
      if (loginBox) mo.observe(loginBox, { attributes: true, attributeFilter: ["style", "class"] });
      var bootCard = document.getElementById("bootCard");
      if (bootCard) mo.observe(bootCard, { attributes: true, attributeFilter: ["style", "class"] });
    } catch (_) {}
    setTimeout(syncTeacherGlobalBar_, 250);
    setTimeout(syncTeacherGlobalBar_, 1000);
    setTimeout(syncTeacherGlobalBar_, 2500);
    if (!isViewer) startGlobalScanWatcherMonitor_();
  }

  // ===== 교사 전 페이지 전역 C:SCAN 실시간 상태 감지 · 새 스캔 도착 즉시 알림 =====
  var scanMonStarted_ = false;
  var scanMonLastBannerKey_ = "";
  var scanMonDismissedKey_ = "";

  function showGlobalScanBanner_(st) {
    try {
      var curPath = (window.location.pathname || "/").toLowerCase();
      if (curPath.indexOf("/input") === 0) return;
      var cnt = Number((st && st.pendingCount) || 0);
      var firstJob = (st && Array.isArray(st.pendingJobs) && st.pendingJobs[0]) || null;
      var bannerKey = cnt > 0 ? (String(cnt) + "|" + String((firstJob && firstJob.jobId) || "")) : "";
      var existing = document.getElementById("sciScanAlertBanner");
      if (!bannerKey || bannerKey === scanMonDismissedKey_) {
        if (existing) existing.remove();
        return;
      }
      if (bannerKey === scanMonLastBannerKey_ && existing) return;
      scanMonLastBannerKey_ = bannerKey;
      if (!existing) {
        existing = document.createElement("div");
        existing.id = "sciScanAlertBanner";
        existing.className = "sci-scan-alert no-print";
        existing.setAttribute("role", "status");
        document.body.appendChild(existing);
      }
      var fName = (firstJob && (firstJob.relPath || firstJob.fileName)) || "스캔 시험지";
      var safeName = String(fName).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      var extraTxt = cnt > 1 ? (" 외 " + (cnt - 1) + "건") : "";
      existing.innerHTML = '' +
        '<div class="sci-scan-alert-head">' +
          '<span class="sci-gb-scan-dot is-pending"></span>' +
          '<strong>C:\SCAN 새 스캔 ' + cnt + '건 도착</strong>' +
          '<button type="button" class="sci-scan-alert-close" aria-label="알림 닫기">&times;</button>' +
        '</div>' +
        '<div class="sci-scan-alert-body">' + safeName + extraTxt + ' 파일이 자동채점을 기다리고 있습니다.</div>' +
        '<div class="sci-scan-alert-actions">' +
          '<a class="sci-scan-alert-go" href="/input/?tab=autograde&watch=1">자동채점 바로 시작</a>' +
          '<a class="sci-scan-alert-tab" href="/input/?tab=autograde&watch=1" target="_blank" rel="noopener">새 탭에서 채점</a>' +
        '</div>';
      var clsBtn = existing.querySelector(".sci-scan-alert-close");
      if (clsBtn) {
        clsBtn.addEventListener("click", function () {
          scanMonDismissedKey_ = bannerKey;
          existing.remove();
        });
      }
    } catch (_) {}
  }

  function startGlobalScanWatcherMonitor_() {
    if (scanMonStarted_ || isParentPortalPath_() || isTeacherPreviewPath_() || isCurrentUserViewer_()) return;
    scanMonStarted_ = true;
    var nextDelayMs = 12000;
    var timerId = null;

    function scheduleNext(ms) {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(pollOnce, ms);
    }

    function pollOnce() {
      if (document.hidden || !readSavedTeacherPw() || isCurrentUserViewer_()) {
        scheduleNext(15000);
        return;
      }
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var tm = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (_) {} }, 2500) : null;
      fetch("http://127.0.0.1:43822/status?passive=1", {
        method: "GET",
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        if (tm) clearTimeout(tm);
        return r.ok ? r.json() : null;
      }).then(function (st) {
        var pill = document.getElementById("sciGbScanPill");
        var txt = document.getElementById("sciGbScanPillTxt");
        if (!st || !st.ok) {
          if (pill) pill.style.display = "none";
          showGlobalScanBanner_(null);
          nextDelayMs = 45000;
          scheduleNext(nextDelayMs);
          return;
        }
        nextDelayMs = 12000;
        if (pill && txt) {
          pill.style.display = "inline-flex";
          pill.classList.remove("is-pending", "is-busy", "is-idle");
          var aj = st.activeJob || null;
          var pCnt = Number(st.pendingCount || 0);
          if (aj) {
            pill.classList.add("is-busy");
            txt.textContent = "채점 중 " + Number(aj.pct || 10) + "%";
            pill.title = "자동채점 진행 중: " + (aj.fileName || "") + " — " + (aj.stageText || "");
          } else if (pCnt > 0) {
            pill.classList.add("is-pending");
            txt.textContent = "스캔 대기 " + pCnt + "건";
            pill.title = (st.watchDir || "C:\SCAN") + "에 대기 파일 " + pCnt + "건 (클릭하여 자동채점 시작)";
          } else {
            pill.classList.add("is-idle");
            txt.textContent = "스캔 ON";
            pill.title = (st.watchDir || "C:\SCAN") + " 실시간 감시 연결됨 (v" + (st.version || "1.0") + ")";
          }
        }
        showGlobalScanBanner_(st);
        scheduleNext(nextDelayMs);
      }).catch(function () {
        if (tm) clearTimeout(tm);
        var pill = document.getElementById("sciGbScanPill");
        if (pill) pill.style.display = "none";
        showGlobalScanBanner_(null);
        nextDelayMs = 45000;
        scheduleNext(nextDelayMs);
      });
    }

    setTimeout(pollOnce, 1800);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && readSavedTeacherPw() && !isCurrentUserViewer_()) {
        scheduleNext(600);
      }
    });
  }

  function enhanceEnterpriseChrome_() {
    try {
      // 0) 페이지별 전용 나노바나나 모듈 아트워크 활성화 태그 주입
      try {
        var seg = detectActiveTeacherSeg_();
        if (seg) document.documentElement.dataset.sciPage = seg;
        else if (isTeacherPreviewPath_()) document.documentElement.dataset.sciPage = "preview";
      } catch (_) {}

      // 1) cms-pc 동일 740px 균형형 살아있는 물리 아틀리에 스플릿 로그인 (0.92fr : 1.08fr + 60fps 광학 캔버스)
      var loginBox = document.getElementById("loginBox");
      if (loginBox && !loginBox.querySelector(".sci-login-split-grid")) {
        loginBox.classList.add("has-sci-art", "has-sci-split", "is-teacher-split");
        var splitGrid = document.createElement("div");
        splitGrid.className = "sci-login-split-grid";
        var artCol = document.createElement("div");
        artCol.id = "sciTeacherAtStage";
        artCol.className = "sci-login-art is-teacher-art no-print";
        artCol.setAttribute("aria-label", "CMS 주말과학 인터랙티브 물리 광학 아틀리에");
        var isInitDark = document.documentElement.getAttribute("data-sci-theme") === "dark";
        artCol.innerHTML =
          '<img class="sci-at-base-img" id="sciTeacherAtBaseImg" src="' + (isInitDark ? "/assets/art/sci-phys-login-dark.webp" : "/assets/art/sci-phys-teacher-poster.webp") + '" alt="" fetchpriority="high" decoding="async">' +
          '<canvas class="sci-at-canvas" id="sciTeacherAtCanvas" aria-hidden="true"></canvas>' +
          '<button type="button" class="sci-at-hit" id="sciTeacherSheetHit" title="물리 도면 넘기기 (역학 · 전자기 · 파동·광학)" aria-label="물리 도면 넘기기"></button>' +
          '<button type="button" class="sci-at-hit" id="sciTeacherPrismHit" title="유리 프리즘 · 에메랄드 광학 굴절 보기" aria-label="프리즘 광학 굴절"></button>' +
          '<button type="button" class="sci-at-hit" id="sciTeacherToolsHit" title="버니어 캘리퍼스 · 구리 코일 광택 보기" aria-label="물리 측정 도구"></button>' +
          '<div class="sci-at-sheet-tag" id="sciTeacherSheetTag" aria-live="polite">' +
            '<span class="sci-at-sheet-dot" aria-hidden="true"></span>' +
            '<span id="sciTeacherSheetTagTxt">01 역학 · 힘과 운동</span>' +
          '</div>' +
          '<div class="sci-at-folio-bar is-teacher-folio" id="sciTeacherFolioBar">' +
            '<div class="sci-at-folio-pill" role="tablist" aria-label="물리 제도 도면 선택">' +
              '<button type="button" class="sci-at-dot active" data-sheet="0" role="tab" aria-selected="true" title="01 역학 · 힘과 운동">1</button>' +
              '<button type="button" class="sci-at-dot" data-sheet="1" role="tab" aria-selected="false" title="02 전자기 · 자기장·휘트스톤">2</button>' +
              '<button type="button" class="sci-at-dot" data-sheet="2" role="tab" aria-selected="false" title="03 파동·광학 · 간섭·볼록렌즈">3</button>' +
            '</div>' +
            '<button type="button" class="sci-at-turn-btn" id="sciTeacherTurnBtn" title="다음 물리 도면으로 넘기기">' +
              '<span>도면 넘기기</span>' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>' +
            '</button>' +
          '</div>';
        var bodyCol = document.createElement("div");
        bodyCol.className = "sci-login-body";

        var brandRow = document.createElement("div");
        brandRow.className = "sci-login-brand-row no-print";
        brandRow.innerHTML =
          '<div class="sci-login-brand-left">' +
            '<span class="sci-cms-logo-box is-md" role="img" aria-label="CMS"></span>' +
            '<span class="sci-login-campus-pill">주말과학 · 교사용</span>' +
          '</div>' +
          '<span class="sci-login-brand-svg" aria-hidden="true">' +
            '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
              '<circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity="0.18"/>' +
              '<ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(28 12 12)"/>' +
              '<ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-28 12 12)"/>' +
              '<ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(90 12 12)"/>' +
            '</svg>' +
          '</span>';
        bodyCol.appendChild(brandRow);

        while (loginBox.firstChild) {
          bodyCol.appendChild(loginBox.firstChild);
        }

        var physStrip = document.createElement("div");
        physStrip.className = "sci-login-phys-strip no-print";
        physStrip.innerHTML =
          '<span class="sci-login-phys-chip">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" fill="currentColor" fill-opacity="0.10"/><path d="M7 15v-4"/><path d="M12 15V9"/><path d="M17 15v-6"/></svg>' +
            '<span>성적조회</span>' +
          '</span>' +
          '<span class="sci-login-phys-chip">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" fill="currentColor" fill-opacity="0.10"/></svg>' +
            '<span>AI 자동채점</span>' +
          '</span>' +
          '<span class="sci-login-phys-chip">' +
            '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" fill="currentColor" fill-opacity="0.10"/></svg>' +
            '<span>문제은행</span>' +
          '</span>';
        bodyCol.appendChild(physStrip);

        var foot = document.createElement("div");
        foot.className = "sci-login-foot no-print";
        foot.innerHTML = '<span>CMS 주말과학 · 물리학 교사 포털</span>';
        bodyCol.appendChild(foot);

        splitGrid.appendChild(artCol);
        splitGrid.appendChild(bodyCol);
        loginBox.appendChild(splitGrid);
        bindTeacherPhysicsAtelier_();
      }
      if (loginBox && document.body) {
        try {
          document.body.classList.toggle("sci-is-login-stage", window.getComputedStyle(loginBox).display !== "none");
        } catch (_) {}
      }

      // 2) 교사 6개 페이지 전역 2단 Apple 내비게이션 바 마운트 (1줄 과밀·잘림 원천 차단)
      mountTeacherGlobalBar_();

      // 3) 교사 로그인 화면에도 설정 버튼 1개 노출 (다크모드/인쇄/이동 즉시 접근)
      if (!isParentPortalPath_() && loginBox && !document.getElementById("sciTeacherLoginSetBtn")) {
        var lSet = document.createElement("button");
        lSet.id = "sciTeacherLoginSetBtn";
        lSet.type = "button";
        lSet.className = "sci-login-set-btn no-print";
        lSet.innerHTML = '화면 테마 · 빠른 이동 설정 ›';
        lSet.addEventListener("click", function () { SCI_UI.openSettings(); });
        var targetHost = loginBox.querySelector(".sci-login-body") || loginBox;
        targetHost.appendChild(lSet);
      }

      ensureSettingsSheet_();
    } catch (_) {}
  }

  function bindTeacherPhysicsAtelier_() {
    var stage = document.getElementById("sciTeacherAtStage");
    var canvas = document.getElementById("sciTeacherAtCanvas");
    var baseImg = document.getElementById("sciTeacherAtBaseImg");
    var sheetHit = document.getElementById("sciTeacherSheetHit");
    var prismHit = document.getElementById("sciTeacherPrismHit");
    var toolsHit = document.getElementById("sciTeacherToolsHit");
    var folioBar = document.getElementById("sciTeacherFolioBar");
    var tagTxt = document.getElementById("sciTeacherSheetTagTxt");
    var turnBtn = document.getElementById("sciTeacherTurnBtn");
    if (!stage || !canvas || stage._sciAtBound) return;
    stage._sciAtBound = true;
    var ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    var reduced = false;
    try { reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) {}
    var SRC_W = 760, SRC_H = 1013;
    var SHEET_W = 640, SHEET_H = 760;

    // sci-phys-teacher-poster.webp (760x1013) 실사 제도 용지 4꼭짓점 & 전경 유리 프리즘·에메랄드 블록 마스킹 다각형
    var SHEET = [
      { x: 30,  y: 485 },
      { x: 378, y: 338 },
      { x: 728, y: 660 },
      { x: 325, y: 880 }
    ];
    var PRISM_POLY = [
      { x: 259, y: 328 }, { x: 347, y: 324 }, { x: 352, y: 492 },
      { x: 311, y: 540 }, { x: 268, y: 490 }
    ];
    var BLOCK_POLY = [
      { x: 380, y: 392 }, { x: 414, y: 359 }, { x: 486, y: 384 },
      { x: 482, y: 532 }, { x: 446, y: 569 }, { x: 382, y: 540 }
    ];
    var SHEET_LABELS = [
      "01 역학 · 힘과 운동",
      "02 전자기 · 자기장·휘트스톤",
      "03 파동·광학 · 간섭·볼록렌즈"
    ];

    var motes = [
      { bx: 185, by: 205, r: 1.4, vx: 12, vy: 7, ph: 0.3, spd: 0.34, a: 0.30 },
      { bx: 330, by: 170, r: 1.2, vx: 10, vy: 6, ph: 1.4, spd: 0.28, a: 0.26 },
      { bx: 485, by: 235, r: 1.5, vx: 13, vy: 7, ph: 2.3, spd: 0.31, a: 0.28 },
      { bx: 270, by: 395, r: 1.2, vx: 11, vy: 6, ph: 3.6, spd: 0.27, a: 0.26 },
      { bx: 445, by: 455, r: 1.3, vx: 10, vy: 5, ph: 4.7, spd: 0.30, a: 0.25 },
      { bx: 580, by: 410, r: 1.1, vx: 12, vy: 6, ph: 5.4, spd: 0.34, a: 0.24 },
      { bx: 225, by: 620, r: 1.25, vx: 11, vy: 6, ph: 1.0, spd: 0.29, a: 0.24 },
      { bx: 395, by: 675, r: 1.15, vx: 9, vy: 5, ph: 2.8, spd: 0.32, a: 0.22 },
      { bx: 545, by: 590, r: 1.1, vx: 10, vy: 5, ph: 4.1, spd: 0.26, a: 0.24 }
    ];

    var sheetIdx = 0, prevSheetIdx = 0, sheetAnim = 1, sheetAnimStart = 0;
    var prismEnergy = 0, prismTarget = 0;
    var glintEnergy = 0, glintTarget = 0;
    var rafId = 0, lastTs = 0, startEpoch = null;
    var isStageVisible = true;
    var lightPhoto = new Image();
    var lightPhotoReady = false;
    var sheetTexCache = {};

    lightPhoto.onload = function () { lightPhotoReady = true; kick_(); };
    lightPhoto.src = "/assets/art/sci-phys-teacher-poster.webp";

    function isDark_() {
      return document.documentElement.getAttribute("data-sci-theme") === "dark";
    }
    function syncBaseImg_() {
      var dark = isDark_();
      if (baseImg) {
        var want = dark ? "/assets/art/sci-phys-login-dark.webp" : "/assets/art/sci-phys-teacher-poster.webp";
        if (baseImg.getAttribute("src") !== want) baseImg.setAttribute("src", want);
      }
      if (folioBar) folioBar.style.display = "";
      if (tagTxt) tagTxt.textContent = SHEET_LABELS[sheetIdx];
    }
    function syncDots_() {
      var dots = stage.querySelectorAll(".sci-at-dot[data-sheet]");
      for (var i = 0; i < dots.length; i++) {
        var on = Number(dots[i].getAttribute("data-sheet")) === sheetIdx;
        dots[i].classList.toggle("active", on);
        dots[i].setAttribute("aria-selected", on ? "true" : "false");
      }
      if (tagTxt) tagTxt.textContent = SHEET_LABELS[sheetIdx];
    }
    function setSheet_(nextIdx, instant) {
      var idx = ((nextIdx % 3) + 3) % 3;
      if (idx === sheetIdx && !instant) return;
      prevSheetIdx = sheetIdx;
      sheetIdx = idx;
      if (instant || reduced) {
        sheetAnim = 1;
        sheetAnimStart = 0;
      } else {
        sheetAnim = 0;
        sheetAnimStart = performance.now();
      }
      prismTarget = Math.max(prismTarget, 0.58);
      syncDots_();
      kick_();
    }

    function bilerp_(p00, p10, p11, p01, u, v) {
      var u1 = 1 - u, v1 = 1 - v;
      return {
        x: p00.x * u1 * v1 + p10.x * u * v1 + p11.x * u * v + p01.x * u1 * v,
        y: p00.y * u1 * v1 + p10.y * u * v1 + p11.y * u * v + p01.y * u1 * v
      };
    }

    function getSheetCanvas_(kind) {
      if (sheetTexCache[kind]) return sheetTexCache[kind];
      var oc = document.createElement("canvas");
      oc.width = SHEET_W;
      oc.height = SHEET_H;
      var c = oc.getContext("2d");
      if (!c) return null;

      var bg = c.createLinearGradient(0, 0, SHEET_W, SHEET_H);
      bg.addColorStop(0, "#f5f4f0");
      bg.addColorStop(0.42, "#ecebe7");
      bg.addColorStop(0.75, "#e0e0dc");
      bg.addColorStop(1, "#d8d8d3");
      c.fillStyle = bg;
      c.fillRect(0, 0, SHEET_W, SHEET_H);

      c.strokeStyle = "rgba(42, 54, 62, 0.14)";
      c.lineWidth = 2;
      c.strokeRect(24, 24, SHEET_W - 48, SHEET_H - 48);

      c.lineCap = "round";
      c.lineJoin = "round";
      var ink = "rgba(48, 56, 64, 0.66)";
      var inkSoft = "rgba(56, 66, 74, 0.30)";
      var teal = "rgba(18, 92, 82, 0.78)";
      var tealSoft = "rgba(18, 92, 82, 0.13)";

      if (kind === 0) {
        // 01 역학 · 빗면 도르래 + 힘 벡터 분해 + T - m₁g sinθ = m₁a (다크모드 01 도면과 완전 일치)
        // 미세 제도 모눈
        c.strokeStyle = "rgba(20, 83, 77, 0.10)";
        c.lineWidth = 1.2;
        for (var gx0 = 48; gx0 <= SHEET_W - 48; gx0 += 48) {
          c.beginPath(); c.moveTo(gx0, 48); c.lineTo(gx0, SHEET_H - 48); c.stroke();
        }
        for (var gy0 = 48; gy0 <= SHEET_H - 48; gy0 += 48) {
          c.beginPath(); c.moveTo(48, gy0); c.lineTo(SHEET_W - 48, gy0); c.stroke();
        }
        // 제목 & 역학 방정식
        c.fillStyle = ink;
        c.font = "700 22px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 01 · MECHANICS", 52, 86);
        c.fillStyle = teal;
        c.font = "600 19px ui-monospace, Menlo, monospace";
        c.fillText("T - m₁g sinθ = m₁a", 52, 122);
        c.fillStyle = "rgba(146, 108, 42, 0.88)";
        c.fillText("a = (m₂ - m₁ sinθ)g / (m₁+m₂)", 52, 152);
        // 빗면 삼각형 (좌하 -> 우하 -> 우상)
        c.strokeStyle = teal;
        c.lineWidth = 3.2;
        c.fillStyle = tealSoft;
        c.beginPath();
        c.moveTo(76, 560); c.lineTo(446, 560); c.lineTo(446, 336); c.closePath();
        c.fill(); c.stroke();
        // 각도 θ 호
        c.strokeStyle = ink;
        c.lineWidth = 2.0;
        c.beginPath(); c.arc(76, 560, 56, -0.54, 0); c.stroke();
        c.fillStyle = ink;
        c.font = "600 20px ui-monospace, Menlo, monospace";
        c.fillText("θ", 142, 548);
        // 꼭대기 도르래
        c.strokeStyle = "rgba(146, 108, 42, 0.92)";
        c.lineWidth = 3.0;
        c.beginPath(); c.arc(454, 322, 22, 0, Math.PI * 2); c.stroke();
        // 빗면 위 질량 m₁ 블록 + 자유물체도 벡터
        c.save();
        c.translate(274, 440);
        c.rotate(-0.54);
        c.fillStyle = "rgba(255, 255, 255, 0.72)";
        c.strokeStyle = ink;
        c.lineWidth = 2.8;
        c.fillRect(-38, -28, 76, 48);
        c.strokeRect(-38, -28, 76, 48);
        c.fillStyle = ink;
        c.font = "700 20px ui-monospace, Menlo, monospace";
        c.fillText("m₁", -12, 4);
        c.restore();
        // 중력 벡터 화살표
        c.strokeStyle = teal;
        c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(274, 444); c.lineTo(274, 536); c.stroke();
        c.beginPath(); c.moveTo(265, 524); c.lineTo(274, 536); c.lineTo(283, 524); c.stroke();
        // 연결 실 & 매달린 추 m₂
        c.strokeStyle = ink;
        c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(308, 418); c.lineTo(442, 304); c.stroke();
        c.beginPath(); c.moveTo(476, 322); c.lineTo(476, 476); c.stroke();
        c.fillStyle = "rgba(255, 255, 255, 0.72)";
        c.fillRect(450, 476, 52, 54);
        c.strokeRect(450, 476, 52, 54);
        c.fillStyle = ink;
        c.fillText("m₂", 464, 510);
        // 하단 치수 눈금
        c.strokeStyle = inkSoft;
        c.lineWidth = 1.8;
        c.beginPath(); c.moveTo(76, 616); c.lineTo(548, 616); c.stroke();
        for (var tx0 = 76; tx0 <= 548; tx0 += 40) {
          c.beginPath(); c.moveTo(tx0, 608); c.lineTo(tx0, 624); c.stroke();
        }
      } else if (kind === 1) {
        // 02 전자기 · 쌍극자 자기력선 + 키르히호프 휘트스톤 브리지 + 솔레노이드
        var mx = 175, my = 245;
        c.strokeStyle = teal; c.lineWidth = 3.2;
        c.fillStyle = tealSoft;
        c.fillRect(mx - 58, my - 18, 116, 36);
        c.strokeRect(mx - 58, my - 18, 116, 36);
        c.beginPath(); c.moveTo(mx, my - 18); c.lineTo(mx, my + 18); c.stroke();
        [48, 86, 126].forEach(function (ry, idx) {
          c.strokeStyle = idx === 0 ? teal : inkSoft;
          c.lineWidth = idx === 0 ? 2.6 : 2.1;
          c.beginPath();
          c.ellipse(mx, my, 58 + ry * 0.66, ry, 0, 0, Math.PI * 2);
          c.stroke();
        });
        var wx = 350, wy = 525, wd = 128;
        c.strokeStyle = ink; c.lineWidth = 3.2;
        c.beginPath();
        c.moveTo(wx - wd - 64, wy); c.lineTo(wx - wd, wy);
        c.moveTo(wx + wd, wy); c.lineTo(wx + wd + 64, wy);
        c.moveTo(wx - wd, wy); c.lineTo(wx, wy - wd); c.lineTo(wx + wd, wy); c.lineTo(wx, wy + wd); c.closePath();
        c.stroke();
        c.strokeStyle = teal; c.lineWidth = 3.0;
        c.beginPath(); c.moveTo(wx, wy - wd); c.lineTo(wx, wy + wd); c.stroke();
        c.fillStyle = "#efeeea";
        c.beginPath(); c.arc(wx, wy, 24, 0, Math.PI * 2); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(wx - 10, wy + 8); c.lineTo(wx + 12, wy - 10); c.stroke();
        [[wx - wd, wy], [wx + wd, wy], [wx, wy - wd], [wx, wy + wd]].forEach(function (pt) {
          c.fillStyle = teal;
          c.beginPath(); c.arc(pt[0], pt[1], 6, 0, Math.PI * 2); c.fill();
        });
        c.strokeStyle = inkSoft; c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(wx - wd - 64, wy); c.lineTo(wx - wd - 64, wy + 158);
        c.lineTo(wx + wd + 64, wy + 158); c.lineTo(wx + wd + 64, wy);
        c.stroke();
        c.strokeStyle = ink; c.lineWidth = 2.8;
        c.beginPath();
        for (var k = 0; k < 6; k++) {
          c.arc(110 + k * 24, 480, 14, Math.PI, 0, false);
        }
        c.stroke();
      } else if (kind === 2) {
        // 03 파동·광학 · 이중슬릿 파면 간섭 + 볼록렌즈 결상 광선도 + 정상파
        c.strokeStyle = ink; c.lineWidth = 3.4;
        c.beginPath();
        c.moveTo(118, 128); c.lineTo(118, 212);
        c.moveTo(118, 238); c.lineTo(118, 286);
        c.moveTo(118, 312); c.lineTo(118, 388);
        c.stroke();
        [225, 299].forEach(function (sy) {
          for (var r = 34; r <= 170; r += 34) {
            c.strokeStyle = r === 102 ? teal : inkSoft;
            c.lineWidth = r === 102 ? 2.6 : 1.9;
            c.beginPath(); c.arc(118, sy, r, -Math.PI * 0.42, Math.PI * 0.42); c.stroke();
          }
        });
        var lx = 335, ly = 518;
        c.strokeStyle = inkSoft; c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(85, ly); c.lineTo(575, ly); c.stroke();
        c.fillStyle = tealSoft; c.strokeStyle = teal; c.lineWidth = 3.4;
        c.beginPath();
        c.moveTo(lx, ly - 98);
        c.quadraticCurveTo(lx + 34, ly, lx, ly + 98);
        c.quadraticCurveTo(lx - 34, ly, lx, ly - 98);
        c.fill(); c.stroke();
        c.fillStyle = teal;
        [lx - 110, lx + 110].forEach(function (fx) {
          c.beginPath(); c.arc(fx, ly, 5.5, 0, Math.PI * 2); c.fill();
        });
        var ox = 152, oy = ly - 68, ix = 528, iy = ly + 66;
        c.strokeStyle = ink; c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(ox, ly); c.lineTo(ox, oy); c.stroke();
        c.strokeStyle = teal; c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(ox, oy); c.lineTo(lx, oy); c.lineTo(ix, iy);
        c.moveTo(ox, oy); c.lineTo(ix, iy);
        c.stroke();
        c.strokeStyle = ink; c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(ix, ly); c.lineTo(ix, iy); c.stroke();
        c.strokeStyle = teal; c.lineWidth = 3.0;
        c.beginPath();
        for (var i = 0; i <= 70; i++) {
          var t = i / 70;
          var x = 110 + t * 420;
          var y = 668 - Math.sin(t * Math.PI * 3) * 32;
          if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
        }
        c.stroke();
        c.strokeStyle = inkSoft; c.lineWidth = 2.2;
        c.beginPath();
        for (var i2 = 0; i2 <= 70; i2++) {
          var t2 = i2 / 70;
          var x2 = 110 + t2 * 420;
          var y2 = 668 + Math.sin(t2 * Math.PI * 3) * 32;
          if (i2 === 0) c.moveTo(x2, y2); else c.lineTo(x2, y2);
        }
        c.stroke();
      }
      sheetTexCache[kind] = oc;
      return oc;
    }

    function drawTexTri_(c, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
      var denom = (sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1));
      if (Math.abs(denom) < 1e-4) return;
      var cx = (dx0 + dx1 + dx2) / 3, cy = (dy0 + dy1 + dy2) / 3;
      var exp = function (x, y) {
        var vx = x - cx, vy = y - cy, len = Math.hypot(vx, vy) || 1;
        return [x + (vx / len) * 0.7, y + (vy / len) * 0.7];
      };
      var e0 = exp(dx0, dy0), e1 = exp(dx1, dy1), e2 = exp(dx2, dy2);
      var m11 = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / denom;
      var m12 = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / denom;
      var m21 = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / denom;
      var m22 = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / denom;
      var m31 = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / denom;
      var m32 = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / denom;
      c.save();
      c.beginPath(); c.moveTo(e0[0], e0[1]); c.lineTo(e1[0], e1[1]); c.lineTo(e2[0], e2[1]); c.closePath();
      c.clip();
      c.transform(m11, m12, m21, m22, m31, m32);
      c.drawImage(img, 0, 0);
      c.restore();
    }

    function drawSheetToQuad_(c, tex, alpha, slideFrac) {
      if (!tex || alpha <= 0.01) return;
      var s = 1 - slideFrac;
      var dx = -s * 54, dy = -s * 36;
      var q0 = { x: SHEET[0].x + dx, y: SHEET[0].y + dy };
      var q1 = { x: SHEET[1].x + dx, y: SHEET[1].y + dy };
      var q2 = { x: SHEET[2].x + dx, y: SHEET[2].y + dy - s * 16 };
      var q3 = { x: SHEET[3].x + dx, y: SHEET[3].y + dy - s * 10 };

      c.save();
      c.globalAlpha = alpha;
      c.beginPath();
      c.moveTo(SHEET[0].x, SHEET[0].y); c.lineTo(SHEET[1].x, SHEET[1].y);
      c.lineTo(SHEET[2].x, SHEET[2].y); c.lineTo(SHEET[3].x, SHEET[3].y);
      c.closePath();
      c.clip();

      var G = 5;
      for (var j = 0; j < G; j++) {
        var v0 = j / G, v1 = (j + 1) / G;
        for (var i = 0; i < G; i++) {
          var u0 = i / G, u1 = (i + 1) / G;
          var p00 = bilerp_(q0, q1, q2, q3, u0, v0);
          var p10 = bilerp_(q0, q1, q2, q3, u1, v0);
          var p11 = bilerp_(q0, q1, q2, q3, u1, v1);
          var p01 = bilerp_(q0, q1, q2, q3, u0, v1);
          drawTexTri_(c, tex, u0 * SHEET_W, v0 * SHEET_H, u1 * SHEET_W, v0 * SHEET_H, u1 * SHEET_W, v1 * SHEET_H, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
          drawTexTri_(c, tex, u0 * SHEET_W, v0 * SHEET_H, u1 * SHEET_W, v1 * SHEET_H, u0 * SHEET_W, v1 * SHEET_H, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
        }
      }

      // 유리 프리즘·에메랄드 블록이 도면 위로 드리우는 물리적 그림자 재합성
      c.fillStyle = "rgba(44, 52, 48, 0.14)";
      c.beginPath();
      c.moveTo(311, 536); c.lineTo(352, 490); c.lineTo(445, 578); c.lineTo(395, 624); c.closePath();
      c.fill();
      c.fillStyle = "rgba(14, 72, 48, 0.17)";
      c.beginPath();
      c.moveTo(446, 566); c.lineTo(482, 528); c.lineTo(632, 650); c.lineTo(568, 704); c.closePath();
      c.fill();
      c.restore();

      // 전경 실사 마스킹: 실제 촬영된 투명 프리즘과 에메랄드 광학 블록을 도면 위로 다시 합성
      var fgImg = lightPhotoReady ? lightPhoto : ((!isDark_() && baseImg && baseImg.complete && baseImg.naturalWidth > 0) ? baseImg : null);
      if (fgImg) {
        [PRISM_POLY, BLOCK_POLY].forEach(function (poly) {
          c.save();
          c.beginPath();
          for (var p = 0; p < poly.length; p++) {
            if (p === 0) c.moveTo(poly[p].x, poly[p].y);
            else c.lineTo(poly[p].x, poly[p].y);
          }
          c.closePath();
          c.clip();
          c.drawImage(fgImg, 0, 0, SRC_W, SRC_H);
          c.restore();
        });
      }
    }

    function getCoverMetrics_() {
      var cw = stage.clientWidth || 340;
      var ch = stage.clientHeight || 454;
      var posX = 0.5, posY = (cw < 520 && ch < 280) ? 0.54 : 0.50;
      if (baseImg && window.getComputedStyle) {
        try {
          var op = window.getComputedStyle(baseImg).objectPosition || "";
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
      if (w <= 0 || h <= 0) {
        el.style.display = "none";
        return;
      }
      el.style.display = "";
      el.style.left = Math.round(m.ox + x0 * m.scale) + "px";
      el.style.top = Math.round(m.oy + y0 * m.scale) + "px";
      el.style.width = Math.max(28, Math.round(w * m.scale)) + "px";
      el.style.height = Math.max(28, Math.round(h * m.scale)) + "px";
    }
    function syncHits_(m) {
      if (isDark_()) {
        placeHit_(sheetHit, m, 0, 0, 0, 0);
        placeHit_(prismHit, m, 175, 455, 290, 315);
        placeHit_(toolsHit, m, 435, 535, 165, 165);
      } else {
        placeHit_(sheetHit, m, 65, 530, 520, 320);
        placeHit_(prismHit, m, 245, 315, 255, 265);
        placeHit_(toolsHit, m, 435, 220, 270, 205);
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
    function drawDarkBlueprintPlate_(c, kind, alpha) {
      if (alpha <= 0.01) return;
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, alpha));
      // 상단 암실 제도 영역(x 74..686, y 148..454) 정밀 건축 도면 오버레이
      c.strokeStyle = "rgba(94, 234, 212, 0.22)";
      c.lineWidth = 1.1;
      for (var gx = 100; gx <= 660; gx += 40) {
        c.beginPath(); c.moveTo(gx, 162); c.lineTo(gx, 444); c.stroke();
      }
      for (var gy = 170; gy <= 440; gy += 40) {
        c.beginPath(); c.moveTo(92, gy); c.lineTo(668, gy); c.stroke();
      }
      // 제도판 4코너 L-브래킷
      c.strokeStyle = "rgba(216, 160, 100, 0.56)";
      c.lineWidth = 1.6;
      var corners = [[92, 162, 1, 1], [668, 162, -1, 1], [92, 444, 1, -1], [668, 444, -1, -1]];
      for (var ci = 0; ci < corners.length; ci++) {
        var cx = corners[ci][0], cy = corners[ci][1], dx = corners[ci][2], dy = corners[ci][3];
        c.beginPath(); c.moveTo(cx + dx * 18, cy); c.lineTo(cx, cy); c.lineTo(cx, cy + dy * 18); c.stroke();
      }
      c.lineCap = "round";
      c.lineJoin = "round";

      if (kind === 0) {
        // 01 역학 · 빗면 도르래 & 힘 벡터 분해
        c.strokeStyle = "rgba(94, 234, 212, 0.72)";
        c.lineWidth = 2.0;
        c.beginPath(); c.moveTo(148, 404); c.lineTo(448, 404); c.lineTo(448, 224); c.closePath(); c.stroke();
        // 도르래 & 블록
        c.strokeStyle = "rgba(216, 160, 100, 0.85)";
        c.beginPath(); c.arc(452, 216, 16, 0, Math.PI * 2); c.stroke();
        c.save();
        c.translate(310, 306);
        c.rotate(-0.54);
        c.strokeStyle = "rgba(243, 239, 230, 0.82)";
        c.strokeRect(-26, -20, 52, 34);
        c.restore();
        // 실 & 매달린 추
        c.strokeStyle = "rgba(243, 239, 230, 0.65)";
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(334, 290); c.lineTo(444, 203); c.stroke();
        c.beginPath(); c.moveTo(468, 216); c.lineTo(468, 326); c.stroke();
        c.strokeRect(450, 326, 36, 38);
        // 힘 벡터 화살표
        c.strokeStyle = "rgba(94, 234, 212, 0.88)";
        c.lineWidth = 1.9;
        c.beginPath(); c.moveTo(310, 306); c.lineTo(310, 378); c.stroke();
        c.beginPath(); c.moveTo(304, 370); c.lineTo(310, 378); c.lineTo(316, 370); c.stroke();
        // 라벨 (좌측 정렬 · 물리 부호/첨자 일치: m₂ 하강 양방향 기준 T - m₁g sinθ = m₁a)
        c.fillStyle = "rgba(243, 239, 230, 0.84)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 01 · MECHANICS", 122, 198);
        c.fillStyle = "rgba(94, 234, 212, 0.90)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("T - m₁g sinθ = m₁a", 122, 226);
        c.fillStyle = "rgba(216, 160, 100, 0.90)";
        c.fillText("a = (m₂ - m₁ sinθ)g / (m₁+m₂)", 122, 250);
      } else if (kind === 1) {
        // 02 전자기 · 휘트스톤 브리지 & 동심 자기장
        c.strokeStyle = "rgba(94, 234, 212, 0.78)";
        c.lineWidth = 2.0;
        var wx = 278, wy = 324, wr = 86;
        c.beginPath();
        c.moveTo(wx, wy - wr); c.lineTo(wx + wr, wy); c.lineTo(wx, wy + wr); c.lineTo(wx - wr, wy); c.closePath();
        c.stroke();
        c.strokeStyle = "rgba(216, 160, 100, 0.86)";
        c.beginPath(); c.moveTo(wx - wr, wy); c.lineTo(wx + wr, wy); c.stroke();
        c.fillStyle = "#161d1b";
        c.beginPath(); c.arc(wx, wy, 16, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = "rgba(216, 160, 100, 0.94)";
        c.font = "700 15px ui-monospace, Menlo, monospace";
        c.fillText("G", wx - 5, wy + 5);
        // 오른쪽 동심 자기장 링
        c.strokeStyle = "rgba(94, 234, 212, 0.52)";
        c.lineWidth = 1.5;
        for (var r = 22; r <= 72; r += 24) {
          c.beginPath(); c.arc(518, 324, r, 0, Math.PI * 2); c.stroke();
        }
        c.fillStyle = "rgba(94, 234, 212, 0.92)";
        c.beginPath(); c.arc(518, 324, 5, 0, Math.PI * 2); c.fill();
        c.fillStyle = "rgba(243, 239, 230, 0.84)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 02 · ELECTROMAGNETISM", 122, 198);
        c.fillStyle = "rgba(94, 234, 212, 0.90)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("R₁R₄ = R₂R₃   |   B = μ₀I / 2πr", 122, 226);
      } else {
        // 03 파동·광학 · 볼록렌즈 결상 & 이중슬릿 간섭 파면
        c.strokeStyle = "rgba(243, 239, 230, 0.44)";
        c.lineWidth = 1.4;
        c.setLineDash([7, 6]);
        c.beginPath(); c.moveTo(122, 330); c.lineTo(618, 330); c.stroke();
        c.setLineDash([]);
        // 볼록렌즈
        c.strokeStyle = "rgba(94, 234, 212, 0.86)";
        c.lineWidth = 2.2;
        c.beginPath();
        c.moveTo(382, 248); c.quadraticCurveTo(410, 330, 382, 412);
        c.quadraticCurveTo(354, 330, 382, 248);
        c.stroke();
        // 주요 광선 2줄
        c.strokeStyle = "rgba(216, 160, 100, 0.86)";
        c.lineWidth = 1.8;
        c.beginPath(); c.moveTo(186, 276); c.lineTo(382, 276); c.lineTo(576, 382); c.stroke();
        c.beginPath(); c.moveTo(186, 276); c.lineTo(576, 382); c.stroke();
        // 좌측 파면 호
        c.strokeStyle = "rgba(94, 234, 212, 0.48)";
        c.lineWidth = 1.3;
        for (var wr2 = 20; wr2 <= 60; wr2 += 20) {
          c.beginPath(); c.arc(144, 310, wr2, -0.75, 0.75); c.stroke();
          c.beginPath(); c.arc(144, 350, wr2, -0.75, 0.75); c.stroke();
        }
        c.fillStyle = "rgba(243, 239, 230, 0.84)";
        c.font = "600 17px ui-monospace, Menlo, monospace";
        c.fillText("SHEET 03 · WAVES & OPTICS", 122, 198);
        c.fillStyle = "rgba(94, 234, 212, 0.90)";
        c.font = "600 15px ui-monospace, Menlo, monospace";
        c.fillText("1/f = 1/a + 1/b   |   d sinθ = mλ", 122, 226);
      }
      c.restore();
    }
    function drawDarkOptics_(c, tSec, effP, effG) {
      c.save();
      c.globalCompositeOperation = "screen";
      var drift = Math.sin(tSec * 0.64) * 16;
      c.save();
      c.translate(185 + drift, 595);
      c.rotate(0.56);
      c.scale(1.65, 0.56);
      var beam = c.createRadialGradient(0, 0, 14, 0, 0, 220);
      beam.addColorStop(0, "rgba(210, 245, 240, " + (0.085 + effP * 0.065).toFixed(3) + ")");
      beam.addColorStop(0.52, "rgba(120, 220, 206, " + (0.042 + effP * 0.036).toFixed(3) + ")");
      beam.addColorStop(1, "rgba(120, 220, 206, 0)");
      c.fillStyle = beam;
      c.beginPath(); c.arc(0, 0, 220, 0, Math.PI * 2); c.fill();
      c.restore();

      var px = Math.sin(tSec * 0.78) * 6.0;
      var py = Math.cos(tSec * 0.62) * 3.2;
      var gTeal = c.createRadialGradient(246 + px, 648 + py, 6, 215 + px, 725 + py, 145);
      gTeal.addColorStop(0, "rgba(104, 232, 212, " + (0.28 * effP).toFixed(3) + ")");
      gTeal.addColorStop(0.48, "rgba(56, 189, 248, " + (0.14 * effP).toFixed(3) + ")");
      gTeal.addColorStop(1, "rgba(20, 184, 166, 0)");
      c.fillStyle = gTeal;
      c.beginPath(); c.ellipse(215 + px, 725 + py, 136, 56, -0.58, 0, Math.PI * 2); c.fill();

      var gLens = c.createRadialGradient(382 - px * 0.6, 712 + py, 8, 376, 712, 108);
      gLens.addColorStop(0, "rgba(226, 248, 255, " + (0.22 * effP).toFixed(3) + ")");
      gLens.addColorStop(0.55, "rgba(94, 234, 212, " + (0.10 * effP).toFixed(3) + ")");
      gLens.addColorStop(1, "rgba(94, 234, 212, 0)");
      c.fillStyle = gLens;
      c.beginPath(); c.ellipse(376, 712, 104, 52, 0.04, 0, Math.PI * 2); c.fill();

      var gx = 508 + Math.cos(tSec * 0.85) * 18;
      var gy = 602 + Math.sin(tSec * 0.85) * 14;
      var gGyro = c.createRadialGradient(gx, gy, 2, gx, gy, 72);
      gGyro.addColorStop(0, "rgba(253, 230, 168, " + (0.22 * effG).toFixed(3) + ")");
      gGyro.addColorStop(0.5, "rgba(217, 178, 92, " + (0.10 * effG).toFixed(3) + ")");
      gGyro.addColorStop(1, "rgba(217, 178, 92, 0)");
      c.fillStyle = gGyro;
      c.beginPath(); c.arc(gx, gy, 72, 0, Math.PI * 2); c.fill();

      for (var i = 0; i < motes.length; i++) {
        var mt = motes[i];
        var mx = (mt.bx * 0.82 + 40) + Math.sin(tSec * mt.spd + mt.ph) * mt.vx;
        var my = (mt.by * 0.72 + 340) + Math.cos(tSec * mt.spd * 0.84 + mt.ph) * mt.vy;
        var al = mt.a * (0.48 + 0.52 * Math.sin(tSec * 0.92 + mt.ph * 1.9));
        c.fillStyle = "rgba(220, 248, 242, " + al.toFixed(3) + ")";
        c.beginPath(); c.arc(mx, my, mt.r, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
    function drawLightOptics_(c, tSec, effP, effG) {
      c.save();
      c.globalCompositeOperation = "screen";
      // 대각선 창가 햇살 밴드 호흡
      var driftX = Math.sin(tSec * 0.62) * 16;
      var driftY = Math.cos(tSec * 0.48) * 8;
      c.save();
      c.translate(300 + driftX, 240 + driftY);
      c.rotate(0.54);
      c.scale(1.65, 0.72);
      var sun1 = c.createRadialGradient(0, 0, 14, 0, 0, 220);
      sun1.addColorStop(0, "rgba(255, 251, 234, " + (0.08 + effP * 0.045).toFixed(3) + ")");
      sun1.addColorStop(0.55, "rgba(255, 251, 238, " + (0.035 + effP * 0.022).toFixed(3) + ")");
      sun1.addColorStop(1, "rgba(255, 248, 228, 0)");
      c.fillStyle = sun1;
      c.beginPath(); c.arc(0, 0, 220, 0, Math.PI * 2); c.fill();
      c.restore();

      // 투명 삼각 프리즘 6밴드 스펙트럼 분산광
      var sx = Math.sin(tSec * 0.85) * 4.5;
      var sy = Math.cos(tSec * 0.72) * 2.5;
      var bands = [
        { off: -0.14, col: "rgba(248, 113, 113, " },
        { off: -0.07, col: "rgba(251, 191, 36, " },
        { off:  0.00, col: "rgba(253, 224, 71, " },
        { off:  0.07, col: "rgba(52, 211, 153, " },
        { off:  0.14, col: "rgba(56, 189, 248, " },
        { off:  0.21, col: "rgba(167, 139, 250, " }
      ];
      for (var bi = 0; bi < bands.length; bi++) {
        var b = bands[bi];
        c.save();
        c.translate(318 + sx, 518 + sy);
        c.rotate(0.72 + b.off);
        var bLen = 170 + effP * 55;
        var bWid = 17 + effP * 9;
        var bGrad = c.createLinearGradient(0, 0, bLen, 0);
        var aPeak = (0.11 + effP * 0.20).toFixed(3);
        bGrad.addColorStop(0, b.col + "0)");
        bGrad.addColorStop(0.24, b.col + aPeak + ")");
        bGrad.addColorStop(0.72, b.col + (Number(aPeak) * 0.50).toFixed(3) + ")");
        bGrad.addColorStop(1, b.col + "0)");
        c.fillStyle = bGrad;
        c.beginPath();
        c.moveTo(0, -bWid * 0.22);
        c.lineTo(bLen, -bWid);
        c.lineTo(bLen, bWid);
        c.lineTo(0, bWid * 0.22);
        c.closePath();
        c.fill();
        c.restore();
      }

      // 에메랄드 직육면체 광학 블록 코스틱
      c.save();
      c.translate(454 + sx, 556 + sy);
      c.rotate(0.68);
      var eLen = 188 + effP * 52;
      var eWid = 62 + effP * 22;
      var gEm = c.createLinearGradient(0, 0, eLen, 0);
      gEm.addColorStop(0, "rgba(167, 243, 208, " + (0.24 + effP * 0.26).toFixed(3) + ")");
      gEm.addColorStop(0.45, "rgba(52, 211, 153, " + (0.17 + effP * 0.18).toFixed(3) + ")");
      gEm.addColorStop(1, "rgba(16, 185, 129, 0)");
      c.fillStyle = gEm;
      c.beginPath();
      c.moveTo(0, -24); c.lineTo(eLen, -eWid); c.lineTo(eLen, eWid * 0.85); c.lineTo(0, 28);
      c.closePath();
      c.fill();
      c.restore();

      // 황동 버니어 캘리퍼스 & 구리 전자기 코일 미세 광택
      var cx = 536 + Math.sin(tSec * 0.92) * 24;
      var cy = 318 + Math.cos(tSec * 0.78) * 16;
      var gBrass = c.createRadialGradient(cx, cy, 4, cx, cy, 88);
      gBrass.addColorStop(0, "rgba(255, 244, 206, " + (0.24 * effG).toFixed(3) + ")");
      gBrass.addColorStop(0.55, "rgba(245, 208, 132, " + (0.10 * effG).toFixed(3) + ")");
      gBrass.addColorStop(1, "rgba(245, 208, 132, 0)");
      c.fillStyle = gBrass;
      c.beginPath(); c.arc(cx, cy, 88, 0, Math.PI * 2); c.fill();

      for (var i = 0; i < motes.length; i++) {
        var mt = motes[i];
        var mx = mt.bx + Math.sin(tSec * mt.spd + mt.ph) * mt.vx;
        var my = mt.by + Math.cos(tSec * mt.spd * 0.82 + mt.ph * 1.2) * mt.vy;
        var al = mt.a * (0.52 + 0.48 * Math.sin(tSec * 0.95 + mt.ph * 2.0));
        c.fillStyle = "rgba(255, 250, 232, " + al.toFixed(3) + ")";
        c.beginPath(); c.arc(mx, my, mt.r, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    function drawFrame_(now) {
      rafId = 0;
      if (startEpoch === null) startEpoch = now;
      var dt = lastTs ? Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;
      var tSec = Math.max(0, (now - startEpoch) / 1000);
      var visible = !!(stage.offsetParent !== null && isStageVisible);
      if (!visible) { lastTs = 0; return; }

      var sz = resizeCanvas_();
      var dpr = sz.dpr, m = sz.m;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (sheetAnim < 1 && sheetAnimStart > 0) {
        var raw = Math.min(1, (now - sheetAnimStart) / 680);
        sheetAnim = 1 - Math.pow(1 - raw, 3);
      } else {
        sheetAnim = 1;
      }

      prismEnergy += (prismTarget - prismEnergy) * Math.min(1, dt * 5.0);
      if (prismTarget > 0 && prismEnergy > 0.92) prismTarget = 0;
      if (prismEnergy < 0.003 && prismTarget === 0) prismEnergy = 0;

      glintEnergy += (glintTarget - glintEnergy) * Math.min(1, dt * 5.0);
      if (glintTarget > 0 && glintEnergy > 0.92) glintTarget = 0;
      if (glintEnergy < 0.003 && glintTarget === 0) glintEnergy = 0;

      ctx.setTransform(dpr * m.scale, 0, 0, dpr * m.scale, dpr * m.ox, dpr * m.oy);

      if (isDark_()) {
        // 1) 다크모드 건축 물리 제도 도면 (1·2·3 도면 전환 즉시 반응)
        if (sheetAnim < 1) {
          drawDarkBlueprintPlate_(ctx, prevSheetIdx, (1 - sheetAnim) * 0.94);
          drawDarkBlueprintPlate_(ctx, sheetIdx, sheetAnim * 0.94);
        } else {
          drawDarkBlueprintPlate_(ctx, sheetIdx, 0.94);
        }
        // 2) 프리즘·렌즈·자이로 암실 광학 굴절
        if (!reduced) {
          var ambDP = 0.28 + 0.14 * Math.sin(tSec * 0.90);
          var ambDG = 0.24 + 0.14 * Math.sin(tSec * 0.72 + 1.4);
          drawDarkOptics_(ctx, tSec, Math.min(1, ambDP + prismEnergy * 0.82), Math.min(1, ambDG + glintEnergy * 0.82));
        }
      } else {
        // 1) 물리 제도 도면 레이어 (1장 역학 / 2장 전자기 / 3장 파동·광학 + 유리 프리즘·블록 전경 마스킹)
        if (sheetAnim < 1) {
          drawSheetToQuad_(ctx, getSheetCanvas_(prevSheetIdx), 1 - sheetAnim, 1);
          drawSheetToQuad_(ctx, getSheetCanvas_(sheetIdx), sheetAnim, sheetAnim);
        } else {
          drawSheetToQuad_(ctx, getSheetCanvas_(sheetIdx), 1, 1);
        }
        // 2) 프리즘 6밴드 광학 굴절 · 캘리퍼스 광택 · 부유 먼지
        if (!reduced) {
          var ambP = 0.26 + 0.14 * Math.sin(tSec * 0.90);
          var ambG = 0.24 + 0.14 * Math.sin(tSec * 0.72 + 1.4);
          drawLightOptics_(ctx, tSec, Math.min(1, ambP + prismEnergy * 0.84), Math.min(1, ambG + glintEnergy * 0.84));
        }
      }

      if (!reduced) {
        rafId = requestAnimationFrame(drawFrame_);
      } else {
        lastTs = 0;
      }
    }
    function kick_() {
      syncBaseImg_();
      if (!rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(drawFrame_);
      }
    }

    if (sheetHit) {
      sheetHit.addEventListener("click", function () { setSheet_(sheetIdx + 1, false); });
    }
    if (turnBtn) {
      turnBtn.addEventListener("click", function () { setSheet_(sheetIdx + 1, false); });
    }
    var dotBtns = stage.querySelectorAll(".sci-at-dot[data-sheet]");
    for (var di = 0; di < dotBtns.length; di++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          setSheet_(Number(btn.getAttribute("data-sheet")) || 0, false);
        });
      })(dotBtns[di]);
    }
    if (prismHit) {
      prismHit.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { prismTarget = 0.76; kick_(); } });
      prismHit.addEventListener("click", function () { prismTarget = 1.0; kick_(); });
    }
    if (toolsHit) {
      toolsHit.addEventListener("pointerenter", function (ev) { if (!reduced && ev.pointerType !== "touch") { glintTarget = 0.78; kick_(); } });
      toolsHit.addEventListener("click", function () { glintTarget = 1.0; prismTarget = 0.62; kick_(); });
    }
    var nameInp = document.getElementById("tName") || document.getElementById("teacherNameInput") || document.getElementById("loginId") || document.querySelector("#loginBox input[type='text']");
    if (nameInp) {
      nameInp.addEventListener("focus", function () {
        glintTarget = 0.86;
        if (sheetIdx !== 0) setSheet_(0, false);
        else kick_();
      });
    }
    var pwInp = document.getElementById("tPw") || document.getElementById("teacherPwInput") || document.getElementById("pwInput") || document.querySelector("#loginBox input[type='password']");
    if (pwInp) {
      pwInp.addEventListener("focus", function () {
        prismTarget = 0.90;
        if (sheetIdx === 0) setSheet_(2, false);
        else kick_();
      });
    }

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
      var themeMo = new MutationObserver(function () { syncBaseImg_(); kick_(); });
      themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-sci-theme"] });
      var lb = document.getElementById("loginBox");
      if (lb) {
        var visMo = new MutationObserver(function () { if (stage.offsetParent !== null) kick_(); });
        visMo.observe(lb, { attributes: true, attributeFilter: ["style", "class"] });
      }
    } catch (_) {}
    window.addEventListener("resize", kick_, { passive: true });
    syncBaseImg_();
    syncDots_();
    kick_();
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
      ["navNotes", "/notes/", "listScienceLectureNotes"],
      ["navCounsel", "/counsel/", "listScienceCounselingLogs"],
      ["navParent", "/teacher/preview/", ""]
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
      var hadController = Boolean(navigator.serviceWorker.controller);
      var reloadedForSw = false;
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        if (!hadController || reloadedForSw) return;
        try {
          if (document.body && document.body.classList.contains("arw-printing")) return;
          var ae = document.activeElement;
          var tag = ae && ae.tagName ? ae.tagName.toUpperCase() : "";
          if (tag === "INPUT" || tag === "TEXTAREA" || (ae && ae.isContentEditable)) return;
          var lastKey = "sci_sw_reload_ts";
          var lastTs = Number(sessionStorage.getItem(lastKey) || "0");
          if (Date.now() - lastTs < 15000) return;
          sessionStorage.setItem(lastKey, String(Date.now()));
          reloadedForSw = true;
          window.location.reload();
        } catch (_) {}
      });
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(function (reg) { if (reg && typeof reg.update === "function") return reg.update().catch(function () {}); })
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
