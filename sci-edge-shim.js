/* 임초롱Tr. 물리 · CMS 주말과학 초고속 Cloudflare 서울 엣지 + IndexedDB SWR + 호버 프리페치 엔진 */
(function () {
  "use strict";
  var EDGE_API_URL = "https://cms-edge-api.cms-edge-api.workers.dev";
  var SCIENCE_GAS_URL = "https://script.google.com/macros/s/AKfycbxyDBQfgcOKqV-NHoKqIY1NzweWWwl6Z6BZTd7Q_Gl978iutti10gN7aQVCm-T5kTv-EA/exec";
  var BUILD_TAG = "20270102105154";
  var IDB_NAME = "CMS_SCI_EDGE_SWR_V1";
  var IDB_STORE = "kv";
  var IDB_TTL_MS = 5 * 60 * 1000;
  var BANK_CUSTOM_IDB_TTL_MS = 6 * 60 * 60 * 1000;
  var BANK_BUILTIN_IDB_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var BANK_BUILTIN_DATA_VER = "auto_2c97acfa1e0d";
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
      var segToMode = { teacher: "teacher", "teacher/preview": "preview", pivot: "pivot", att: "attendance", manage: "manage", input: "input", bank: "testbank", notes: "notes", counsel: "counsel" };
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
  var WRITE_RE = /^(save|add|delete|update|sync|change|clear|create|move|rename|reset|import|revoke|upload|request)/i;
  var ramCache = {};
  var inflightMap = {};
  var idbProm = null;

  function openDb() {
    if (idbProm) return idbProm;
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    idbProm = new Promise(function (resolve) {
      var settled = false;
      var finish = function (val) { if (settled) return; settled = true; resolve(val); };
      var tm = setTimeout(function () { idbProm = null; finish(null); }, 3000);
      try {
        var req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function () {
          try { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); } catch (_) {}
        };
        req.onblocked = function () { clearTimeout(tm); idbProm = null; finish(null); };
        req.onsuccess = function () { clearTimeout(tm); finish(req.result); };
        req.onerror = function () { clearTimeout(tm); idbProm = null; finish(null); };
      } catch (_) { clearTimeout(tm); idbProm = null; finish(null); }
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
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(IDB_STORE, "readwrite");
          var done = function () { resolve(); };
          tx.oncomplete = done;
          tx.onerror = done;
          tx.onabort = done;
          var st = tx.objectStore(IDB_STORE);
          if (typeof st.openKeyCursor === "function") {
            var req = st.openKeyCursor();
            req.onsuccess = function () {
              var cur = req.result;
              if (!cur) return;
              if (String(cur.key || "").indexOf(prefix) === 0) st.delete(cur.key);
              cur.continue();
            };
          } else {
            resolve();
          }
        } catch (_) { resolve(); }
      });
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
  var VIEWER_REDIRECTING_ = false;
  (function enforceViewerRouteGuard_() {
    try {
      if (!isCurrentUserViewer_()) return;
      var p = (window.location.pathname || "/").toLowerCase();
      var allowed = (p === "/" || p === "/index.html" || p.indexOf("/guide") === 0 || p.indexOf("/teacher/preview") === 0 || p.indexOf("/att") === 0);
      if (!allowed) {
        VIEWER_REDIRECTING_ = true;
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
    if ((method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceCustomBank" || method === "listScienceLectureNotes") && args && args[1]) {
      return false;
    }
    if (method === "listScienceCounselingLogs" && args && args[2]) {
      return false;
    }
    if ((method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceManageInit" || method === "getScienceManageStudentList" || method === "getScienceParentPreviewForTeacher" || method === "getScienceStudentRoadmapMap") && hasRecentSciWrite_()) {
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
    // forceRefresh 인자 위치 정규화: 1인자/2인자/3인자 호출이 항상 동일 키로 수렴
    if (method === "getScienceTeacherBundle" || method === "getScienceAttendanceBundle" || method === "getScienceCustomBank" || method === "listScienceLectureNotes") {
      clean = [clean[0] || "__AUTH__"];
    } else if (method === "listScienceCounselingLogs") {
      clean = [clean[0] || "__AUTH__", String(clean[1] || "")];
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

  // getScienceWtAnswerKeyMeta는 cms-edge-api D1 SSOT 직결 완료
  var DIRECT_GAS_METHODS = {};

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
    deleteScienceCounselingLog: 1,
    saveScienceFailedScan: 1,
    deleteScienceFailedScan: 1,
    saveScienceStudentRoadmap: 1
  };

  function fetchEdgeSci(method, args, swrKey) {
    if (swrKey && inflightMap[swrKey]) return inflightMap[swrKey];
    var tReq0 = performance.now ? performance.now() : Date.now();
    var effArgs = Array.isArray(args) ? args.slice() : [];
    var isDirectGas = Boolean(DIRECT_GAS_METHODS[method]);
    var isHeavyWrite = /^(saveScienceAnnotatedGrading|saveScienceFailedScan|uploadScienceHandoutChunk|saveScienceExamPaper|saveScienceLectureNote)$/.test(String(method || ""));
    var timeoutMs = isHeavyWrite ? 55000 : 35000;
    var bodyStr = JSON.stringify({
      action: isDirectGas ? "sci_teamchat_web" : "v2_sci_rpc",
      method: method,
      args: effArgs
    });
    var endpoint = isDirectGas ? SCIENCE_GAS_URL : EDGE_API_URL;

    var isNonIdempotentWrite = WRITE_RE.test(method) || /^(send|bulk|normalize|migrate|issue)/i.test(String(method || ""));
    var maxAttempts = isNonIdempotentWrite ? 1 : 2;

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
        if (!isNonIdempotentWrite && resp.status >= 502 && resp.status <= 504 && attempt < maxAttempts) {
          return new Promise(function (r) { setTimeout(r, attempt * 900); }).then(function () { return runAttempt(attempt + 1); });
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
        var isNetErr = (err && err.name !== "AbortError") && /load failed|failed to fetch|network|connection|reset/i.test(msg);
        if (!isNonIdempotentWrite && isNetErr && attempt < maxAttempts) {
          return new Promise(function (r) { setTimeout(r, attempt * 1000); }).then(function () { return runAttempt(attempt + 1); });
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
      } else if (method === "saveScienceStudentRoadmap" && result && result.success !== false) {
        markRecentSciWrite_();
        idbDeletePrefix("sci|getScienceTeacherBundle|");
        idbDeletePrefix("sci|getScienceParentPreviewForTeacher|");
        idbDeletePrefix("sci|getScienceStudentRoadmapMap|");
        idbDeletePrefix("sci|loginAndGetScienceReport|");
        try {
          sessionStorage.removeItem("sci_teacher_bundle_v2");
          sessionStorage.removeItem("sci_teacher_bundle_v3");
        } catch (_) {}
      } else if (WRITE_RE.test(method) && method.indexOf("SciTeamChat") < 0 && !D1_ONLY_WRITE_METHODS[method] && result && result.success !== false) {
        markRecentSciWrite_();
        if (/CustomBank/i.test(method)) {
          idbDeletePrefix("sci|getScienceCustomBank|");
        } else if (method === "updateScienceSettings" || method === "changeScienceViewerPassword" || method === "revokeScienceTeacherToken") {
          idbClearAll();
        } else {
          // 성적/출석/관리 쓰기 시 7일짜리 문제은행(getScienceBuiltinBanks/CustomBank) 캐시는 보존!
          idbDeletePrefix("sci|getScienceTeacherBundle|");
          idbDeletePrefix("sci|getScienceAttendanceBundle|");
          idbDeletePrefix("sci|getScienceManageInit|");
          idbDeletePrefix("sci|getScienceManageStudentList|");
          idbDeletePrefix("sci|getScienceParentPreviewForTeacher|");
          idbDeletePrefix("sci|getScienceStudentRoadmapMap|");
        }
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

    // forceRefresh인 경우에도 새 응답을 SWR 캐시에 덮어써서 다음 방문이 즉시 최신화되도록 처리 (인증 오류/잠금 캐싱 차단)
    var storeKey = SWR_METHODS[method] ? makeSwrKey(method, args) : "";
    fetchEdgeSci(method, args, "").then(function (res) {
      if (storeKey && res !== undefined && !(res && (res.success === false || res.authError || res.locked))) {
        ramCache[storeKey] = { ts: Date.now(), val: res };
        idbSet(storeKey, res);
      }
      succeed(res);
    }, fail);
  }

  // <head> 선제 예열: HTML 파싱과 완전 병렬로 초기 RPC 즉시 발사!
  (function speculativeBoot() {
    try {
      if (VIEWER_REDIRECTING_) return;
      var pw = readSavedTeacherPw();
      if (!pw) return;
      var p = (window.location.pathname || "/").toLowerCase();
      var jobs = [];
      if (p.indexOf("/teacher/preview") === 0) {
        var sp2 = new URLSearchParams(window.location.search || "");
        if (!hasRecentSciWrite_()) {
          jobs.push(["getScienceParentPreviewForTeacher", [pw, sp2.get("erp") || ""]]);
        }
      } else if (p.indexOf("/teacher") === 0 || p.indexOf("/pivot") === 0 || p.indexOf("/input") === 0) {
        var sp3 = new URLSearchParams(window.location.search || "");
        var needFresh = Boolean(sp3.get("exam") || sp3.get("erp") || hasRecentSciWrite_());
        if (!needFresh) {
          jobs.push(["getScienceTeacherBundle", [pw, false]]);
        }
      } else if (p.indexOf("/att") === 0) {
        jobs.push(["getScienceAttendanceBundle", [pw, false]]);
      } else if (p.indexOf("/manage") === 0) {
        jobs.push(["getScienceManageInit", [pw]]);
      } else if (p.indexOf("/bank") === 0) {
        var canGzBoot = (typeof DecompressionStream !== "undefined");
        jobs.push(["getScienceBuiltinBanks", [pw, canGzBoot, true, "cp90_svg2"]]);
        jobs.push(["getScienceCustomBank", [pw]]);
      } else if (p.indexOf("/notes") === 0) {
        jobs.push(["listScienceLectureNotes", [pw, false]]);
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
      var warmArgs = (rpcName === "getScienceTeacherBundle" || rpcName === "getScienceAttendanceBundle" || rpcName === "listScienceLectureNotes")
        ? [pw, false]
        : (rpcName === "listScienceCounselingLogs" ? [pw, "", false] : [pw]);
      var warmList = [[rpcName, warmArgs]];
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
    sheet.inert = true;
    sheet.setAttribute("aria-hidden", "true");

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
    var guidePushUrl = "https://cholonglim.github.io/?helper=1";

    var kpiHtml =
      '<div class="sci-pp-kpis">' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">알림 켠 학생</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.uniqueStudents + "명")) + '</div></div>' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">연결된 기기</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.enabledDevices + "대")) + '</div></div>' +
        '<div class="sci-pp-kpi"><div class="sci-pp-kpi-k">최근 발송 이력</div><div class="sci-pp-kpi-v">' + (ppState_.loading && !ppState_.data ? "..." : (sum.recentLogCount + "건")) + '</div></div>' +
      '</div>';

    var guideBarHtml =
      '<div class="sci-pp-guide-bar">' +
        '<div class="sci-pp-guide-txt">' +
          '<strong>학부모 포털 · 실시간 도우미 알림 안내</strong>' +
          '<span>학부모 포털에 접속하면 화면 도우미가 알림 켜는 법과 5종 알림 기준을 바로 안내합니다.</span>' +
        '</div>' +
        '<div class="sci-pp-guide-acts">' +
          '<a class="sci-pp-btn primary" href="https://cholonglim.github.io/?helper=1" target="_blank" rel="noopener noreferrer">학부모 포털 열기</a>' +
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
      var filterSubListInPlace_ = function () {
        var q = String(searchInp.value || "").trim().toLowerCase();
        ppState_.search = searchInp.value || "";
        var subItems = body.querySelectorAll(".sci-pp-sub-row, .sci-pp-sub-item, [data-pp-sub-text]");
        if (!subItems.length) return false;
        subItems.forEach(function (el) {
          var hay = String(el.getAttribute("data-pp-sub-text") || el.textContent || "").toLowerCase();
          el.style.display = (!q || hay.indexOf(q) !== -1) ? "" : "none";
        });
        return true;
      };
      searchInp.addEventListener("compositionend", function () {
        filterSubListInPlace_();
      });
      searchInp.addEventListener("input", function (ev) {
        if (ev && ev.isComposing) return;
        ppState_.search = searchInp.value || "";
        if (!filterSubListInPlace_()) {
          var tInp = document.getElementById("sciPpTitleInput");
          var bInp = document.getElementById("sciPpBodyInput");
          var uSel = document.getElementById("sciPpUrlSelect");
          if (tInp) ppState_.draftTitle = tInp.value || "";
          if (bInp) ppState_.draftBody = bInp.value || "";
          if (uSel) ppState_.draftUrl = uSel.value || "";
          renderTeacherParentPushCenter_();
          var nextInp = document.getElementById("sciPpSubSearch");
          if (nextInp) { nextInp.focus(); nextInp.selectionStart = nextInp.selectionEnd = nextInp.value.length; }
        }
      });
    }
    var draftTitleEl = document.getElementById("sciPpTitleInput");
    var draftBodyEl = document.getElementById("sciPpBodyInput");
    var draftUrlEl = document.getElementById("sciPpUrlSelect");
    if (draftTitleEl) {
      if (ppState_.draftTitle) draftTitleEl.value = ppState_.draftTitle;
      draftTitleEl.addEventListener("input", function () { ppState_.draftTitle = draftTitleEl.value || ""; });
    }
    if (draftBodyEl) {
      if (ppState_.draftBody) draftBodyEl.value = ppState_.draftBody;
      draftBodyEl.addEventListener("input", function () { ppState_.draftBody = draftBodyEl.value || ""; });
    }
    if (draftUrlEl) {
      if (ppState_.draftUrl) draftUrlEl.value = ppState_.draftUrl;
      draftUrlEl.addEventListener("change", function () { ppState_.draftUrl = draftUrlEl.value || ""; });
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
    navTeacher: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-report.webp?v=d178aa55" alt="" width="18" height="18" decoding="async" /></span>',
    navPivot: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-pivot.webp?v=40975c8a" alt="" width="18" height="18" decoding="async" /></span>',
    navAttendance: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-attendance.webp?v=2542142a" alt="" width="18" height="18" decoding="async" /></span>',
    navBoard: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-board.webp?v=88ecd793" alt="" width="18" height="18" decoding="async" /></span>',
    navManage: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-manage.webp?v=c3696bd4" alt="" width="18" height="18" decoding="async" /></span>',
    navInput: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-input.webp?v=cd11882e" alt="" width="18" height="18" decoding="async" /></span>',
    navTestbank: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-bank.webp?v=1c554ec5" alt="" width="18" height="18" decoding="async" /></span>',
    navNotes: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-notes.webp?v=b0f41d82" alt="" width="18" height="18" decoding="async" /></span>',
    navCounsel: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-counsel.webp?v=6f6b8838" alt="" width="18" height="18" decoding="async" /></span>',
    navParent: '<span class="sci-pill-3d-wrap" aria-hidden="true"><img class="sci-pill-3d" src="/assets/art/sci-ic-orbit.webp?v=49f235af" alt="" width="18" height="18" decoding="async" /></span>'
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
            (isAct ? NAV_CHECK_SVG : '<svg class="sci-gb-dd-arr" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>') +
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
        '<a class="sci-gb-brand" href="' + (isViewer ? "/teacher/preview/" : "/teacher/") + '" title="' + (isViewer ? "임초롱 T 물리 · 준관리자 열람 전용" : "임초롱 T 물리 교사용 포털") + '">' +
          '<span class="sci-teacher-wm is-sm" aria-label="임초롱 T 물리">' +
            '<svg class="sci-wm-mark" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" fill-opacity="0.22"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(28 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-28 12 12)"/></svg>' +
            '<span class="sci-wm-txt"><strong>임초롱</strong><span class="sci-wm-t">T</span><span class="sci-wm-subj">물리</span></span>' +
          '</span>' +
          '<span class="sci-cms-sub-sep" aria-hidden="true"></span>' +
          '<span class="sci-cms-sub-mark is-nav" role="img" aria-label="CMS 입시"></span>' +
          (isViewer ? '<span style="margin-left:6px;padding:2px 8px;border-radius: 4px;font-size:11px;font-weight:600;background:rgba(109, 86, 164,0.10);color:#6d56a4;border:1px solid rgba(109, 86, 164,0.24);">준관리자 · 열람 전용</span>' : '') +
        '</a>' +
        '<nav class="sci-gb-nav' + (isViewer ? ' is-viewer-nav' : ' is-grouped-nav') + '" aria-label="' + (isViewer ? "열람 메뉴" : "선생님 도구") + '">' +
          (isViewer ? '' : '<span class="sci-gb-glide" id="sciGbGlide" aria-hidden="true"></span>') +
          navHtml +
        '</nav>' +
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
      '</div>' +
      '<span class="sci-gb-scroll-prog" id="sciGbScrollProg" aria-hidden="true"></span>';

    document.body.insertBefore(bar, document.body.firstChild);

    /* 키보드 vs 포인터 모달리티 독립 추적 (마우스 호버/클릭 시 유령 포커스 링 원천 차단, 키보드 Tab은 100% 보존) */
    if (!window.__SCI_MODALITY_BOUND__) {
      window.__SCI_MODALITY_BOUND__ = true;
      document.addEventListener("keydown", function (ev) {
        if (ev.key === "Tab" || ev.key === "ArrowLeft" || ev.key === "ArrowRight" || ev.key === "ArrowUp" || ev.key === "ArrowDown") {
          document.documentElement.classList.add("sci-kbd-nav");
        }
      }, true);
      document.addEventListener("pointerdown", function () {
        document.documentElement.classList.remove("sci-kbd-nav");
      }, true);
    }

    /* GPU 전용 슬라이딩 글라이드 필 (transform: translate3d + scaleX — width 리플로우 0%) */
    var navEl = bar.querySelector(".sci-gb-nav.is-grouped-nav");
    var glideEl = document.getElementById("sciGbGlide");
    var moveGlideTo_ = function (btn) {
      if (!glideEl || !navEl || !btn) return;
      var navRect = navEl.getBoundingClientRect();
      var btnRect = btn.getBoundingClientRect();
      var x = Math.round(btnRect.left - navRect.left - (navEl.clientLeft || 0));
      var w = btnRect.width || btn.offsetWidth;
      if (!w) return;
      var sx = w / 108;
      glideEl.style.transform = "translate3d(" + x + "px, 0, 0) scaleX(" + sx.toFixed(4) + ")";
      glideEl.classList.add("is-show");
    };
    var hideGlide_ = function () {
      if (glideEl) glideEl.classList.remove("is-show");
    };
    if (navEl && glideEl) {
      navEl.addEventListener("mouseleave", function () {
        hideGlide_();
      });
    }

    /* 스크롤 연동 상단바 고도 + 2px 옥빛 진행선 (유휴 rAF 0%, 스크롤 시 1프레임 코얼레싱) */
    var scrollProgEl = document.getElementById("sciGbScrollProg");
    var scrollTicking_ = false;
    var updateScrollChrome_ = function () {
      scrollTicking_ = false;
      var sy = window.scrollY || document.documentElement.scrollTop || 0;
      bar.classList.toggle("is-scrolled", sy > 12);
      if (scrollProgEl) {
        var docH = Math.max(0, (document.documentElement.scrollHeight || 0) - window.innerHeight);
        if (docH > 120 && sy > 8) {
          var ratio = Math.max(0, Math.min(1, sy / docH));
          scrollProgEl.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
          scrollProgEl.style.opacity = "1";
        } else {
          scrollProgEl.style.transform = "scaleX(0)";
          scrollProgEl.style.opacity = "0";
        }
      }
    };
    window.addEventListener("scroll", function () {
      if (!scrollTicking_) {
        scrollTicking_ = true;
        window.requestAnimationFrame(updateScrollChrome_);
      }
    }, { passive: true });
    updateScrollChrome_();

    var closeAllGroups_ = function () {
      bar.querySelectorAll(".sci-gb-group.is-open").forEach(function (g) {
        g.classList.remove("is-open");
        var btn = g.querySelector(".sci-gb-trigger");
        if (btn) btn.setAttribute("aria-expanded", "false");
      });
      hideGlide_();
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
      if (btn) {
        btn.setAttribute("aria-expanded", "true");
        moveGlideTo_(btn);
      }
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
        moveGlideTo_(trig);
        if (!grpEl.classList.contains("is-open")) {
          lastHoverOpenTs_ = Date.now();
          openGroup_(grpEl);
        }
      });
      trig.addEventListener("focus", function () {
        if (document.documentElement.classList.contains("sci-kbd-nav")) {
          moveGlideTo_(trig);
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
        } else if (curPath.indexOf("/bank") === 0 && href === "/bank/" && typeof window.switchBankStudioTab === "function") {
          ev.preventDefault();
          window.switchBankStudioTab("author");
          try {
            if (window.CMSBackGuard && typeof window.CMSBackGuard.replaceUrl === "function") {
              window.CMSBackGuard.replaceUrl(href);
            } else {
              window.history.replaceState(window.history.state, "", href);
            }
          } catch (_) {}
          bar.querySelectorAll(".sci-gb-dd-item").forEach(function (item) {
            var match = item.getAttribute("data-gb-id") === "bank";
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

  function extractGlobalErrorFiles_(st) {
    if (!st || !st.ok) return [];
    if (Array.isArray(st.errorFiles) && st.errorFiles.length > 0) return st.errorFiles;
    var caps = Array.isArray(st.capabilities) ? st.capabilities : [];
    if (caps.indexOf("error-files") >= 0) return [];
    var hist = Array.isArray(st.history) ? st.history : [];
    var resolved = {};
    var seen = {};
    var out = [];
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (!h) continue;
      var k = String(h.status || "");
      var onm = String(h.fileName || "").trim();
      var fnm = String(h.finalName || onm).trim();
      if (k === "graded" || k === "already_graded") {
        if (onm) resolved[onm] = true;
        if (fnm) resolved[fnm] = true;
        continue;
      }
      if ((k === "error" || k === "partial") && String(h.targetSubdir || "") === "확인필요" && fnm && !resolved[onm] && !resolved[fnm] && !seen[fnm]) {
        seen[fnm] = true;
        out.push({ fileName: fnm, subdir: "확인필요" });
      }
    }
    return out;
  }

  function extractGlobalOtherFiles_(st) {
    if (!st || !st.ok) return [];
    if (Array.isArray(st.otherFiles) && st.otherFiles.length > 0) return st.otherFiles;
    var caps = Array.isArray(st.capabilities) ? st.capabilities : [];
    if (caps.indexOf("other-files") >= 0) return [];
    var hist = Array.isArray(st.history) ? st.history : [];
    var resolved = {};
    var seen = {};
    var out = [];
    for (var i = 0; i < hist.length; i++) {
      var h = hist[i];
      if (!h) continue;
      var k = String(h.status || "");
      var onm = String(h.fileName || "").trim();
      var fnm = String(h.finalName || onm).trim();
      if (k === "graded" || k === "already_graded") {
        if (onm) resolved[onm] = true;
        if (fnm) resolved[fnm] = true;
        continue;
      }
      var isOther = (k === "non_target") || (k === "duplicate_skipped" && String(h.targetSubdir || "") === "기타");
      if (isOther && String(h.targetSubdir || "기타") === "기타" && fnm && !resolved[onm] && !resolved[fnm] && !seen[fnm]) {
        seen[fnm] = true;
        out.push({ fileName: fnm, subdir: "기타", summary: String(h.summary || "") });
      }
    }
    return out;
  }

  function showGlobalScanBanner_(st) {
    try {
      var curPath = (window.location.pathname || "/").toLowerCase();
      if (curPath.indexOf("/input") === 0) return;
      var aj = (st && st.activeJob) || null;
      var cnt = Number((st && st.pendingCount) || 0);
      var firstJob = (st && Array.isArray(st.pendingJobs) && st.pendingJobs[0]) || null;
      var errFiles = extractGlobalErrorFiles_(st);
      var errCnt = errFiles.length;
      var otherFiles = extractGlobalOtherFiles_(st);
      var otherCnt = otherFiles.length;
      var escHtml = function (v) { return String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };

      var mode = "";
      var bannerKey = "";
      if (aj) {
        mode = "busy";
        bannerKey = "busy|" + String(aj.jobId || aj.fileName || "") + "|" + String(Number(aj.pct || 0)) + "|" + String(aj.stageText || "");
      } else if (cnt > 0) {
        mode = "pending";
        bannerKey = "pending|" + String(cnt) + "|" + String((firstJob && firstJob.jobId) || "");
      } else if (errCnt > 0) {
        mode = "error";
        bannerKey = "error|" + String(errCnt) + "|" + String((errFiles[0] && errFiles[0].fileName) || "");
      } else if (otherCnt > 0) {
        mode = "other";
        bannerKey = "other|" + String(otherCnt) + "|" + String((otherFiles[0] && otherFiles[0].fileName) || "");
      }

      var existing = document.getElementById("sciScanAlertBanner");
      if (!bannerKey || (mode !== "busy" && bannerKey === scanMonDismissedKey_)) {
        if (existing) existing.remove();
        return;
      }
      if (mode === "busy" && scanMonDismissedKey_ === ("busy|" + String(aj.jobId || aj.fileName || ""))) {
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

      if (mode === "busy") {
        var pct = Math.max(0, Math.min(100, Math.round(Number(aj.pct || 10))));
        var busyName = escHtml(aj.relPath || aj.fileName || "스캔 시험지");
        var busyStage = escHtml(aj.stageText || "원격 맥미니 AI 서버 물리 검산 중...");
        existing.innerHTML = '' +
          '<div class="sci-scan-alert-head">' +
            '<span class="sci-gb-scan-dot is-pending"></span>' +
            '<strong>AI 자동채점 진행 중 (' + pct + '%)</strong>' +
            '<button type="button" class="sci-scan-alert-close" aria-label="알림 닫기">&times;</button>' +
          '</div>' +
          '<div class="sci-scan-alert-body">' + busyName + ' · ' + busyStage + '</div>' +
          '<div style="height:5px;border-radius:999px;background:rgba(109, 86, 164,0.14);overflow:hidden;"><div style="height:100%;width:' + pct + '%;background:var(--sci-blue);transition:width 0.25s ease;"></div></div>' +
          '<div class="sci-scan-alert-actions">' +
            '<a class="sci-scan-alert-go" href="/input/?tab=autograde&watch=1">진행 화면 보기</a>' +
          '</div>';
      } else if (mode === "pending") {
        var fName = (firstJob && (firstJob.relPath || firstJob.fileName)) || "스캔 시험지";
        var safeName = escHtml(fName);
        var extraTxt = cnt > 1 ? (" 외 " + (cnt - 1) + "건") : "";
        existing.innerHTML = '' +
          '<div class="sci-scan-alert-head">' +
            '<span class="sci-gb-scan-dot is-pending"></span>' +
            '<strong>C:\SCAN 스캔 ' + cnt + '건 대기 중</strong>' +
            '<button type="button" class="sci-scan-alert-close" aria-label="알림 닫기">&times;</button>' +
          '</div>' +
          '<div class="sci-scan-alert-body">' + safeName + extraTxt + ' — 단말기 무단 팝업 차단으로 대기 중입니다. 아래 버튼을 누르면 원격 서버로 즉시 채점됩니다.</div>' +
          '<div class="sci-scan-alert-actions">' +
            '<a class="sci-scan-alert-go" href="/input/?tab=autograde&watch=1">자동채점 바로 시작</a>' +
            '<a class="sci-scan-alert-tab" href="/input/?tab=autograde&watch=1" target="_blank" rel="noopener">새 탭에서 채점</a>' +
          '</div>';
      } else if (mode === "error") {
        var eName = escHtml((errFiles[0] && errFiles[0].fileName) || "미완료 시험지");
        var eExtra = errCnt > 1 ? (" 외 " + (errCnt - 1) + "건") : "";
        existing.innerHTML = '' +
          '<div class="sci-scan-alert-head">' +
            '<span class="sci-gb-scan-dot" style="background:#d97706;"></span>' +
            '<strong>미채점 · 확인필요 폴더 ' + errCnt + '건</strong>' +
            '<button type="button" class="sci-scan-alert-close" aria-label="알림 닫기">&times;</button>' +
          '</div>' +
          '<div class="sci-scan-alert-body">' + eName + eExtra + ' 파일이 이전 오류로 확인필요 폴더에 보관되어 있습니다. 자동채점 화면에서 원클릭 다시 채점할 수 있습니다.</div>' +
          '<div class="sci-scan-alert-actions">' +
            '<a class="sci-scan-alert-go" href="/input/?tab=autograde&watch=1">확인 · 다시 채점</a>' +
          '</div>';
      } else {
        var oName = escHtml((otherFiles[0] && otherFiles[0].fileName) || "기타 분류 파일");
        var oExtra = otherCnt > 1 ? (" 외 " + (otherCnt - 1) + "건") : "";
        var oReason = escHtml((otherFiles[0] && otherFiles[0].summary) || "기타 폴더로 자동 분류됨");
        existing.innerHTML = '' +
          '<div class="sci-scan-alert-head">' +
            '<span class="sci-gb-scan-dot" style="background:#c2410c;"></span>' +
            '<strong>기타 폴더 분류 ' + otherCnt + '건</strong>' +
            '<button type="button" class="sci-scan-alert-close" aria-label="알림 닫기">&times;</button>' +
          '</div>' +
          '<div class="sci-scan-alert-body">' + oName + oExtra + ' — ' + oReason + '. 물리 시험지가 맞다면 자동채점 화면에서 [강제 다시 채점]을 누르세요.</div>' +
          '<div class="sci-scan-alert-actions">' +
            '<a class="sci-scan-alert-go" href="/input/?tab=autograde&watch=1">사유 확인 · 강제 채점</a>' +
          '</div>';
      }
      var clsBtn = existing.querySelector(".sci-scan-alert-close");
      if (clsBtn) {
        clsBtn.addEventListener("click", function () {
          scanMonDismissedKey_ = (mode === "busy" && aj) ? ("busy|" + String(aj.jobId || aj.fileName || "")) : bannerKey;
          existing.remove();
        });
      }
    } catch (_) {}
  }

  function startGlobalScanWatcherMonitor_() {
    if (scanMonStarted_ || isParentPortalPath_() || isTeacherPreviewPath_() || isCurrentUserViewer_()) return;
    scanMonStarted_ = true;
    var nextDelayMs = 5000;
    var timerId = null;

    function scheduleNext(ms) {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(pollOnce, ms);
    }

    function pollOnce() {
      if (document.hidden || !readSavedTeacherPw() || isCurrentUserViewer_()) {
        scheduleNext(12000);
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
        nextDelayMs = 5000;
        if (pill && txt) {
          pill.style.display = "inline-flex";
          pill.classList.remove("is-pending", "is-busy", "is-idle");
          var aj = st.activeJob || null;
          var pCnt = Number(st.pendingCount || 0);
          var eCnt = extractGlobalErrorFiles_(st).length;
          var oCnt = extractGlobalOtherFiles_(st).length;
          if (aj) {
            pill.classList.add("is-busy");
            txt.textContent = "채점 중 " + Number(aj.pct || 10) + "%";
            pill.title = "자동채점 진행 중: " + (aj.fileName || "") + " — " + (aj.stageText || "");
          } else if (pCnt > 0) {
            pill.classList.add("is-pending");
            txt.textContent = "스캔 대기 " + pCnt + "건";
            pill.title = (st.watchDir || "C:\SCAN") + "에 대기 파일 " + pCnt + "건 (클릭하여 자동채점 시작)";
          } else if (eCnt > 0) {
            pill.classList.add("is-busy");
            txt.textContent = "확인필요 " + eCnt + "건";
            pill.title = (st.watchDir || "C:\SCAN") + "\확인필요 폴더에 미채점 파일 " + eCnt + "건 (클릭하여 다시 채점)";
          } else if (oCnt > 0) {
            pill.classList.add("is-busy");
            txt.textContent = "기타 " + oCnt + "건";
            pill.title = (st.watchDir || "C:\SCAN") + "\기타 폴더 분류 " + oCnt + "건 (클릭하여 사유 확인 및 강제 다시 채점)";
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

    setTimeout(pollOnce, 1200);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && readSavedTeacherPw() && !isCurrentUserViewer_()) {
        scheduleNext(500);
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
        artCol.className = "sci-login-art is-teacher-art is-teacher-cat-video no-print";
        artCol.setAttribute("data-scene", "0");
        artCol.setAttribute("aria-label", "임초롱 T 물리 교사 로그인 물리 고양이 영상");
        var svgPauseT = '<svg class="ic-pause" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="9" y1="6" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="18"/></svg><svg class="ic-play" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="8 6 19 12 8 18 8 6"/></svg>';
        artCol.innerHTML =
          '<video class="sci-tcv-video is-active" id="sciTeacherCatVid0" src="/assets/art/sci-teacher-login-01-prism.mp4?v=9b4305c8" poster="/assets/art/sci-teacher-login-01-prism-poster.webp?v=a9e0798e" muted loop playsinline preload="auto" aria-hidden="true"></video>' +
          '<video class="sci-tcv-video" id="sciTeacherCatVid1" src="/assets/art/sci-teacher-login-02-pulley.mp4?v=551f6131" poster="/assets/art/sci-teacher-login-02-pulley-poster.webp?v=7a434262" muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
          '<video class="sci-tcv-video" id="sciTeacherCatVid2" src="/assets/art/sci-teacher-login-03-circuit.mp4?v=36957564" poster="/assets/art/sci-teacher-login-03-circuit-poster.webp?v=97d6e4e9" muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
          '<video class="sci-tcv-video" id="sciTeacherCatVid3" src="/assets/art/sci-teacher-login-04-slit.mp4?v=c867a269" poster="/assets/art/sci-teacher-login-04-slit-poster.webp?v=d3d9db0c" muted loop playsinline preload="metadata" aria-hidden="true"></video>' +
          '<div class="sci-at-sheet-tag" id="sciTeacherSheetTag" aria-live="polite">' +
            '<span class="sci-at-sheet-dot" aria-hidden="true"></span>' +
            '<span id="sciTeacherSheetTagTxt">01 광학 · 고양이 프리즘</span>' +
          '</div>' +
          '<div class="sci-at-folio-bar is-teacher-folio" id="sciTeacherFolioBar">' +
            '<div class="sci-at-folio-pill is-tcv-pill" role="group" aria-label="물리 고양이 장면 선택">' +
              '<button type="button" class="sci-at-dot is-tcv-btn active" data-scene="0" aria-pressed="true">1. 프리즘</button>' +
              '<button type="button" class="sci-at-dot is-tcv-btn" data-scene="1" aria-pressed="false">2. 도르래</button>' +
              '<button type="button" class="sci-at-dot is-tcv-btn" data-scene="2" aria-pressed="false">3. 회로·자기장</button>' +
              '<button type="button" class="sci-at-dot is-tcv-btn" data-scene="3" aria-pressed="false">4. 이중슬릿</button>' +
            '</div>' +
            '<div class="sci-at-folio-actions">' +
              '<button type="button" class="sci-at-pause-btn" id="sciTeacherMotionPauseBtn" data-sci-motion-pause="1" aria-pressed="false" aria-label="영상 일시정지" title="영상 일시정지">' + svgPauseT + '</button>' +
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
          '<span class="sci-login-campus-pill">교사 포털</span>';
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
        foot.innerHTML =
          '<span class="sci-login-foot-meta">비밀번호 초기화는 관리자에게 문의</span>' +
          '<span class="sci-cms-sub-mark" role="img" aria-label="CMS 입시"></span>';
        bodyCol.appendChild(foot);

        splitGrid.appendChild(artCol);
        splitGrid.appendChild(bodyCol);
        loginBox.appendChild(splitGrid);
        bindTeacherCatVideoStage_();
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

  function bindTeacherCatVideoStage_() {
    var stage = document.getElementById("sciTeacherAtStage");
    var tagTxt = document.getElementById("sciTeacherSheetTagTxt");
    var pauseBtn = document.getElementById("sciTeacherMotionPauseBtn");
    if (!stage || stage._sciTcvBound) return;
    stage._sciTcvBound = true;

    var LABELS = [
      "01 광학 · 고양이 프리즘",
      "02 역학 · 고양이 도르래",
      "03 전자기 · 회로 스위치 · 자기장",
      "04 파동·광학 · 영의 이중슬릿"
    ];
    var PAUSE_KEY = "SCI_ATELIER_MOTION_PAUSED_V1";
    var vids = [0, 1, 2, 3].map(function (i) { return document.getElementById("sciTeacherCatVid" + i); });
    var btns = Array.prototype.slice.call(stage.querySelectorAll(".is-tcv-btn[data-scene]"));
    var loginBox = document.getElementById("loginBox");
    var reduced = false;
    try { reduced = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (_) {}
    var motionPaused = false;
    try { motionPaused = (localStorage.getItem(PAUSE_KEY) === "1"); } catch (_) {}
    var cur = 0;
    var userPicked = false;
    var isStageVisible = true;

    function isLoginVisible_() {
      if (!loginBox) return false;
      try { return window.getComputedStyle(loginBox).display !== "none"; } catch (_) { return false; }
    }
    function isOff_() {
      return Boolean(reduced || motionPaused);
    }
    function syncPauseBtn_() {
      if (!pauseBtn) return;
      var off = isOff_();
      var lbl = off ? "영상 재생" : "영상 일시정지";
      pauseBtn.classList.toggle("is-paused", off);
      pauseBtn.setAttribute("aria-pressed", off ? "true" : "false");
      pauseBtn.setAttribute("aria-label", lbl);
      pauseBtn.setAttribute("title", lbl);
    }
    function pauseAll_() {
      for (var i = 0; i < vids.length; i++) {
        if (vids[i]) { try { vids[i].pause(); } catch (_) {} }
      }
    }
    function syncPlayback_() {
      var canPlay = !isOff_() && !document.hidden && isStageVisible && isLoginVisible_();
      for (var i = 0; i < vids.length; i++) {
        var v = vids[i];
        if (!v) continue;
        if (i === cur && canPlay) {
          if (v.preload !== "auto") v.preload = "auto";
          var pr = v.play();
          if (pr && pr.catch) pr.catch(function () {});
        } else {
          try { v.pause(); } catch (_) {}
        }
      }
    }
    function select_(idx, fromUser) {
      var next = Math.max(0, Math.min(3, Number(idx) || 0));
      if (fromUser) userPicked = true;
      cur = next;
      stage.setAttribute("data-scene", String(next));
      for (var i = 0; i < vids.length; i++) {
        if (vids[i]) {
          vids[i].classList.toggle("is-active", i === next);
          if (i === next && vids[i].preload !== "auto") vids[i].preload = "auto";
        }
      }
      for (var j = 0; j < btns.length; j++) {
        var on = Number(btns[j].getAttribute("data-scene")) === next;
        btns[j].classList.toggle("active", on);
        btns[j].setAttribute("aria-pressed", on ? "true" : "false");
      }
      if (tagTxt) tagTxt.textContent = LABELS[next] || LABELS[0];
      syncPlayback_();
    }
    function setPaused_(next) {
      motionPaused = Boolean(next);
      try {
        if (motionPaused) localStorage.setItem(PAUSE_KEY, "1");
        else localStorage.removeItem(PAUSE_KEY);
      } catch (_) {}
      syncPauseBtn_();
      syncPlayback_();
    }

    btns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        select_(parseInt(btn.getAttribute("data-scene"), 10) || 0, true);
      });
    });
    if (pauseBtn) {
      pauseBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (reduced) {
          pauseAll_();
          syncPauseBtn_();
          return;
        }
        setPaused_(!motionPaused);
      });
    }

    var nameInp = document.getElementById("tName") || document.getElementById("teacherNameInput") || document.getElementById("loginId") || document.querySelector("#loginBox input[type='text']");
    if (nameInp) nameInp.addEventListener("focus", function () { if (!userPicked && cur !== 0) select_(0, false); });
    var pwInp = document.getElementById("tPw") || document.getElementById("teacherPwInput") || document.getElementById("pwInput") || document.querySelector("#loginBox input[type='password']");
    if (pwInp) pwInp.addEventListener("focus", function () { if (!userPicked && cur !== 1) select_(1, false); });
    var loginBtn = document.querySelector("#loginBox .btn-login");
    if (loginBtn) loginBtn.addEventListener("click", function () { if (!userPicked && cur !== 2) select_(2, false); });

    document.addEventListener("visibilitychange", syncPlayback_);
    if (typeof IntersectionObserver !== "undefined") {
      try {
        var io = new IntersectionObserver(function (entries) {
          isStageVisible = Boolean(entries && entries[0] && entries[0].isIntersecting);
          syncPlayback_();
        }, { threshold: 0.05 });
        io.observe(stage);
      } catch (_) {}
    }
    try {
      if (loginBox && typeof MutationObserver !== "undefined") {
        var visMo = new MutationObserver(syncPlayback_);
        visMo.observe(loginBox, { attributes: true, attributeFilter: ["style", "class"] });
      }
    } catch (_) {}
    try {
      if (window.matchMedia) {
        var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
        var onMq = function (e) { reduced = Boolean(e && e.matches); syncPauseBtn_(); syncPlayback_(); };
        if (mq.addEventListener) mq.addEventListener("change", onMq);
        else if (mq.addListener) mq.addListener(onMq);
      }
    } catch (_) {}

    window.__SCI_TEACHER_LOGIN_VIDEOS__ = {
      select: function (i) { select_(i, true); },
      setPaused: setPaused_,
      state: function () {
        return {
          cur: cur,
          userPicked: userPicked,
          paused: isOff_(),
          reduced: reduced,
          loginVisible: isLoginVisible_(),
          videos: vids.map(function (v) {
            return v ? {
              readyState: v.readyState,
              paused: v.paused,
              w: v.videoWidth,
              h: v.videoHeight,
              duration: Number((v.duration || 0).toFixed(2)),
              src: v.currentSrc || v.getAttribute("src") || ""
            } : null;
          })
        };
      }
    };

    syncPauseBtn_();
    select_(0, false);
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
(function (root) {
  "use strict";
  if (!root || typeof root !== "object") return;
  if (root.CMSBackGuard && root.CMSBackGuard.__v === 1) return;

  var TOAST_ID = "cmsBackGuardToast";
  var STYLE_ID = "cmsBackGuardStyle";

  function clonePlain_(obj) {
    var out = {};
    if (obj && typeof obj === "object") {
      try {
        var keys = Object.keys(obj);
        for (var i = 0; i < keys.length; i++) out[keys[i]] = obj[keys[i]];
      } catch (_) {}
    }
    return out;
  }

  function hasUserActivation_() {
    try {
      var ua = root.navigator && root.navigator.userActivation;
      if (!ua) return true;
      return Boolean(ua.isActive || ua.hasBeenActive);
    } catch (_) {
      return true;
    }
  }

  function currentCleanUrl_() {
    try {
      return String(root.location.pathname || "/") + String(root.location.search || "") + String(root.location.hash || "");
    } catch (_) {
      return "";
    }
  }

  function ensureToastStyle_() {
    if (typeof document === "undefined" || !document.head) return;
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent =
      "#" + TOAST_ID + "{" +
        "position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom,0px));" +
        "transform:translate3d(-50%,14px,0);opacity:0;pointer-events:none;z-index:2147483000;" +
        "display:inline-flex;align-items:center;gap:8px;max-width:min(92vw,360px);" +
        "padding:10px 15px;border-radius:4px;background:#1E192D;color:#F8F7FC;" +
        "border:1px solid rgba(255,255,255,0.16);box-shadow:2px 2px 0 0 rgba(20,16,32,0.28);" +
        "font-family:'Pretendard Variable','Pretendard',-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;" +
        "font-size:13px;font-weight:600;line-height:1.38;letter-spacing:-0.015em;word-break:keep-all;white-space:nowrap;" +
        "transition:opacity 180ms cubic-bezier(0.22,1,0.36,1),transform 180ms cubic-bezier(0.22,1,0.36,1);" +
      "}" +
      "#" + TOAST_ID + ".is-show{opacity:1;transform:translate3d(-50%,0,0);}" +
      "#" + TOAST_ID + " svg{flex:0 0 16px;width:16px;height:16px;}" +
      "html[data-theme='dark'] #" + TOAST_ID + ",body.dark-mode #" + TOAST_ID + ",html.dark #" + TOAST_ID + "{" +
        "background:#F7F5FC;color:#1C1926;border-color:rgba(28,25,38,0.18);box-shadow:2px 2px 0 0 rgba(0,0,0,0.32);" +
      "}" +
      "@media (max-width:768px){#" + TOAST_ID + "{bottom:calc(82px + env(safe-area-inset-bottom,0px));font-size:12.5px;padding:9px 14px;}}" +
      "@media (prefers-reduced-motion:reduce){#" + TOAST_ID + "{transition:none;}}" +
      "@media print{#" + TOAST_ID + "{display:none!important;}}";
    document.head.appendChild(st);
  }

  function showToastEl_(msg) {
    if (typeof document === "undefined" || !document.body) return;
    ensureToastStyle_();
    var el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TOAST_ID;
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.setAttribute("aria-atomic", "true");
      document.body.appendChild(el);
    }
    el.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M15 18l-6-6 6-6"/>' +
      "</svg>" +
      "<span></span>";
    var sp = el.querySelector("span");
    if (sp) sp.textContent = String(msg || "한 번 더 누르면 페이지를 나갑니다");
    void el.offsetWidth;
    el.classList.add("is-show");
  }

  function hideToastEl_() {
    if (typeof document === "undefined") return;
    var el = document.getElementById(TOAST_ID);
    if (el) el.classList.remove("is-show");
  }

  function detectPrevSameOriginMpa_() {
    try {
      var curOrigin = root.location && root.location.origin;
      var curPath = String((root.location && root.location.pathname) || "/").replace(/\/+$/, "") || "/";
      if (!curOrigin || curOrigin === "null") return false;
      if (root.navigation && typeof root.navigation.entries === "function" && root.navigation.currentEntry) {
        var entries = root.navigation.entries();
        var curNavIdx = root.navigation.currentEntry.index;
        // Walk backwards past any of our own same-pathname guard entries
        for (var i = curNavIdx - 1; i >= 0; i--) {
          var ent = entries[i];
          if (!ent || !ent.url) continue;
          var u = new URL(ent.url);
          if (u.origin !== curOrigin) return false;
          var p = String(u.pathname || "/").replace(/\/+$/, "") || "/";
          if (p !== curPath) return true;
        }
        return false;
      }
      // Fallback for Safari/Firefox without Navigation API
      var ref = String(document.referrer || "").trim();
      if (!ref) return false;
      var refUrl = new URL(ref);
      if (refUrl.origin !== curOrigin) return false;
      var refPath = String(refUrl.pathname || "/").replace(/\/+$/, "") || "/";
      if (refPath === curPath) return false;
      // Avoid stale referrer after reload
      try {
        var navEntries = root.performance && root.performance.getEntriesByType ? root.performance.getEntriesByType("navigation") : [];
        if (navEntries && navEntries[0] && navEntries[0].type === "reload") return false;
      } catch (_) {}
      return Boolean(root.history && root.history.length > 1);
    } catch (_) {
      return false;
    }
  }

  var state = {
    inited: false,
    disabled: false,
    mode: "spa",
    docId: "",
    baseEntryId: "",
    guardEntryId: "",
    entrySeq: 0,
    curIdx: 0,
    curEntryId: "",
    armed: false,
    inPopstate: false,
    pendingTargetEntryId: "",
    pendingTargetTimer: null,
    pendingReplaceAfterPop: null,
    exitTimer: null,
    exitWindowMs: 2200,
    exitMessage: "한 번 더 누르면 페이지를 나갑니다",
    lastPushMs: 0,
    lastSig: "",
    lastAppData: null,
    mpaPassedBack: false,
    overlays: [],
    opts: null
  };

  function nextEntryId_() {
    state.entrySeq += 1;
    return state.docId + "_" + state.entrySeq;
  }

  function clearPendingTarget_() {
    state.pendingTargetEntryId = "";
    state.pendingReplaceAfterPop = null;
    if (state.pendingTargetTimer) {
      clearTimeout(state.pendingTargetTimer);
      state.pendingTargetTimer = null;
    }
  }

  function setPendingTarget_(entryId, replaceAfter) {
    clearPendingTarget_();
    state.pendingTargetEntryId = String(entryId || "");
    state.pendingReplaceAfterPop = replaceAfter || null;
    state.pendingTargetTimer = setTimeout(function () {
      state.pendingTargetEntryId = "";
      state.pendingReplaceAfterPop = null;
      state.pendingTargetTimer = null;
    }, 650);
  }

  function clearExitTimer_() {
    if (state.exitTimer) {
      clearTimeout(state.exitTimer);
      state.exitTimer = null;
    }
    hideToastEl_();
  }

  function buildPayload_(kind, idx, entryId, appData) {
    var base = clonePlain_(appData);
    base.__cmsBg = kind;
    base.__cmsBgDoc = state.docId;
    base.__cmsBgIdx = idx;
    base.__cmsBgEntryId = entryId;
    return base;
  }

  function captureAppData_(overrides) {
    if (state.opts && typeof state.opts.captureState === "function") {
      try {
        var d = state.opts.captureState(overrides);
        if (d && typeof d === "object") return d;
      } catch (_) {}
    }
    return clonePlain_(overrides);
  }

  function getSig_(appData) {
    if (state.opts && typeof state.opts.getSig === "function") {
      try { return String(state.opts.getSig(appData) || ""); } catch (_) {}
    }
    if (appData && appData.sig != null) return String(appData.sig);
    if (appData && appData.view != null) return String(appData.view);
    return "";
  }

  function armGuard_(fromGesture) {
    if (state.disabled || !state.inited || state.armed) return false;
    if (!root.history || typeof root.history.pushState !== "function") return false;
    if (fromGesture && !hasUserActivation_()) return false;
    try {
      var appData = captureAppData_();
      var gId = nextEntryId_();
      var payload = buildPayload_("guard", 1, gId, appData);
      root.history.pushState(payload, "", currentCleanUrl_());
      state.armed = true;
      state.guardEntryId = gId;
      state.curIdx = 1;
      state.curEntryId = gId;
      state.lastSig = getSig_(appData);
      return true;
    } catch (_) {
      return false;
    }
  }

  function onFirstActivation_(ev) {
    if (state.disabled || !state.inited) return;
    if (ev && ev.type === "keydown" && ev.key === "Escape") return;
    if (!hasUserActivation_()) return;
    if (!state.armed) {
      armGuard_(true);
    } else if (state.curIdx === 0 && !state.exitTimer) {
      // If pointer somehow sits at base outside an exit window, re-push fresh guard on gesture
      try {
        var appData = captureAppData_();
        var gId = nextEntryId_();
        root.history.pushState(buildPayload_("guard", 1, gId, appData), "", currentCleanUrl_());
        state.guardEntryId = gId;
        state.curIdx = 1;
        state.curEntryId = gId;
        state.lastSig = getSig_(appData);
      } catch (_) {}
    }
  }

  function closeTopOverlay_() {
    var list = state.overlays.slice().sort(function (a, b) {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.order - a.order;
    });
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      try {
        if (typeof item.isOpen === "function" && item.isOpen()) {
          if (typeof item.close === "function") {
            var res = item.close();
            if (res !== false) return true;
          }
        }
      } catch (_) {}
    }
    return false;
  }

  function triggerDoubleBackGuard_() {
    clearExitTimer_();
    showToastEl_(state.exitMessage);
    var expectedBaseId = state.baseEntryId;
    state.exitTimer = setTimeout(function () {
      state.exitTimer = null;
      hideToastEl_();
      if (state.disabled || state.curIdx !== 0 || state.curEntryId !== expectedBaseId) return;
      var hs = root.history && root.history.state;
      if (!hs || hs.__cmsBgEntryId !== expectedBaseId) return;
      // Return pointer to existing GUARD(1) entry without creating a new un-activated pushState
      if (state.guardEntryId) {
        setPendingTarget_(state.guardEntryId);
        try { root.history.forward(); } catch (_) { clearPendingTarget_(); }
      }
    }, state.exitWindowMs);
  }

  function handlePopstate_(ev) {
    if (state.disabled || !state.inited) return;
    var hs = ev && ev.state;
    var isOurs = Boolean(hs && hs.__cmsBgDoc === state.docId && typeof hs.__cmsBgIdx === "number");
    var nextIdx = isOurs ? hs.__cmsBgIdx : 0;
    var nextEntryId = isOurs ? String(hs.__cmsBgEntryId || "") : "";

    // 1) Exact-entry suppression for our own programmatic history.forward() / history.go(-n)
    if (state.pendingTargetEntryId && nextEntryId && nextEntryId === state.pendingTargetEntryId) {
      var deferredReplace = state.pendingReplaceAfterPop;
      clearPendingTarget_();
      state.curIdx = nextIdx;
      state.curEntryId = nextEntryId;
      if (nextIdx === 1) state.guardEntryId = nextEntryId;
      state.lastSig = getSig_(hs);
      if (deferredReplace) {
        replaceState_(deferredReplace === true ? null : deferredReplace);
      }
      return;
    }

    var prevIdx = state.curIdx;
    var prevEntryId = state.curEntryId;
    var isBack = nextIdx < prevIdx;

    clearPendingTarget_();
    clearExitTimer_();

    // 2) Priority 1: On Back navigation, close top-most open modal/drawer/overlay & stay on current screen
    if (isBack && closeTopOverlay_()) {
      if (prevEntryId) {
        setPendingTarget_(prevEntryId);
        try {
          root.history.forward();
          return;
        } catch (_) {
          clearPendingTarget_();
        }
      }
      // Fallback if forward unavailable
      try {
        var stayData = captureAppData_();
        var stayId = nextEntryId_();
        var stayIdx = Math.max(1, prevIdx);
        root.history.pushState(buildPayload_(stayIdx === 1 ? "guard" : "view", stayIdx, stayId, stayData), "", currentCleanUrl_());
        state.curIdx = stayIdx;
        state.curEntryId = stayId;
        if (stayIdx === 1) state.guardEntryId = stayId;
      } catch (_) {}
      return;
    }

    // 3) Reached BASE sentinel (idx === 0)
    if (nextIdx === 0 && (isOurs ? hs.__cmsBg === "base" : prevIdx >= 1)) {
      state.curIdx = 0;
      if (nextEntryId) state.baseEntryId = nextEntryId;
      state.curEntryId = state.baseEntryId;

      // MPA mode: if previous entry is another same-origin page inside this site, navigate seamlessly back to it
      if (state.mode === "mpa" && !state.mpaPassedBack && detectPrevSameOriginMpa_()) {
        state.mpaPassedBack = true;
        try { root.history.back(); } catch (_) {}
        return;
      }

      // If logged in & currently on a non-home screen (e.g. deep-link landing), return to Home first
      var canGoHome = Boolean(
        state.opts &&
        typeof state.opts.isAtHome === "function" &&
        typeof state.opts.goHome === "function" &&
        !state.opts.isAtHome()
      );
      if (canGoHome) {
        state.inPopstate = true;
        try { state.opts.goHome({ fromHistory: true }); } catch (_) {}
        state.inPopstate = false;
        // Move forward onto guard(1) and refresh its state to Home immediately on arrival
        var fwdTarget = state.guardEntryId || prevEntryId;
        if (fwdTarget) {
          setPendingTarget_(fwdTarget, true);
          try {
            root.history.forward();
            return;
          } catch (_) {
            clearPendingTarget_();
          }
        }
        return;
      }

      // Already on Home / Login / Site Entry -> Double-Back Exit Guard (2.2s)
      if (!state.guardEntryId && prevEntryId) state.guardEntryId = prevEntryId;
      triggerDoubleBackGuard_();
      return;
    }

    // 4) Normal internal SPA view / workspace / tab history transition (nextIdx >= 1)
    state.curIdx = nextIdx;
    state.curEntryId = nextEntryId;
    if (nextIdx === 1 && nextEntryId) state.guardEntryId = nextEntryId;
    state.lastSig = getSig_(hs);

    if (state.opts && typeof state.opts.applyState === "function") {
      state.inPopstate = true;
      try {
        state.opts.applyState(hs, { isBack: isBack, isOurs: isOurs, nextIdx: nextIdx, prevIdx: prevIdx });
      } finally {
        state.inPopstate = false;
      }
    }
  }

  function replaceState_(overrides, optUrl) {
    if (state.disabled || !state.inited) return;
    if (!root.history || typeof root.history.replaceState !== "function") return;
    try {
      var cur = root.history.state;
      var kind = (cur && cur.__cmsBgDoc === state.docId && cur.__cmsBg) ? cur.__cmsBg : (state.curIdx <= 0 ? "base" : (state.curIdx === 1 ? "guard" : "view"));
      var idx = (cur && cur.__cmsBgDoc === state.docId && typeof cur.__cmsBgIdx === "number") ? cur.__cmsBgIdx : state.curIdx;
      var eid = (cur && cur.__cmsBgDoc === state.docId && cur.__cmsBgEntryId) ? cur.__cmsBgEntryId : (state.curEntryId || state.baseEntryId);
      var appData = captureAppData_(overrides);
      var url = optUrl != null ? String(optUrl) : currentCleanUrl_();
      root.history.replaceState(buildPayload_(kind, idx, eid, appData), "", url);
      state.curIdx = idx;
      state.curEntryId = eid;
      state.lastSig = getSig_(appData);
      state.lastAppData = appData;
    } catch (_) {}
  }

  function pushView_(overrides, opt) {
    if (state.disabled || !state.inited || state.inPopstate) return;
    if (!root.history || typeof root.history.pushState !== "function") return;
    var mode = (opt && opt.mode) || "push";
    var url = (opt && opt.url != null) ? String(opt.url) : currentCleanUrl_();
    var appData = captureAppData_(overrides);
    var sig = getSig_(appData);

    if (mode === "replace") {
      replaceState_(overrides, url);
      return;
    }
    if (sig && sig === state.lastSig && state.curIdx >= 1) {
      replaceState_(overrides, url);
      return;
    }

    // Ensure GUARD(1) sits between BASE(0) and any SUBVIEW(>=2), only under user activation
    if (!state.armed || state.curIdx === 0) {
      if (!hasUserActivation_()) {
        replaceState_(overrides, url);
        return;
      }
      clearExitTimer_();
      var prevAppData = (opt && opt.prevState) ? clonePlain_(opt.prevState) : (state.lastAppData ? clonePlain_(state.lastAppData) : captureAppData_());
      try {
        var gId = nextEntryId_();
        root.history.pushState(buildPayload_("guard", 1, gId, prevAppData), "", currentCleanUrl_());
        state.armed = true;
        state.guardEntryId = gId;
        state.curIdx = 1;
        state.curEntryId = gId;
      } catch (_) {}
    }

    var now = Date.now();
    // Collapse chained calls within 120ms into a single back step (when already above guard)
    if (state.curIdx >= 2 && state.lastPushMs > 0 && (now - state.lastPushMs) < 120) {
      replaceState_(overrides, url);
      return;
    }

    try {
      clearExitTimer_();
      var nextIdx = Math.max(2, state.curIdx + 1);
      var eid = nextEntryId_();
      root.history.pushState(buildPayload_("view", nextIdx, eid, appData), "", url);
      state.curIdx = nextIdx;
      state.curEntryId = eid;
      state.lastSig = sig;
      state.lastAppData = appData;
      state.lastPushMs = now;
    } catch (_) {}
  }

  function unwindToHome_(homeOverrides) {
    if (state.disabled || !state.inited || state.inPopstate) return;
    clearExitTimer_();
    if (state.armed && state.curIdx > 1 && state.guardEntryId) {
      var delta = state.curIdx - 1;
      setPendingTarget_(state.guardEntryId, homeOverrides || true);
      state.curIdx = 1;
      state.curEntryId = state.guardEntryId;
      try {
        root.history.go(-delta);
        return;
      } catch (_) {
        clearPendingTarget_();
      }
    }
    replaceState_(homeOverrides);
  }

  function resetToRoot_(rootOverrides) {
    unwindToHome_(rootOverrides);
  }

  function init_(opts) {
    if (state.inited) {
      if (opts) {
        state.opts = Object.assign({}, state.opts || {}, opts);
        if (opts.mode) state.mode = opts.mode;
        if (opts.exitMessage) state.exitMessage = String(opts.exitMessage);
      }
      return;
    }
    state.opts = opts || {};
    state.mode = state.opts.mode === "mpa" ? "mpa" : "spa";
    if (state.opts.exitMessage) state.exitMessage = String(state.opts.exitMessage);
    if (state.opts.exitWindowMs > 500) state.exitWindowMs = Number(state.opts.exitWindowMs);

    if (state.opts.disabled === true) {
      state.disabled = true;
      state.inited = true;
      return;
    }

    state.inited = true;
    var existing = null;
    try { existing = root.history && root.history.state; } catch (_) {}

    // Preserve existing guard state across page reload / bfcache restore
    if (existing && typeof existing === "object" && existing.__cmsBgDoc && typeof existing.__cmsBgIdx === "number") {
      state.docId = String(existing.__cmsBgDoc);
      state.curIdx = existing.__cmsBgIdx;
      state.curEntryId = String(existing.__cmsBgEntryId || "");
      state.armed = state.curIdx >= 1;
      if (state.curIdx === 0) state.baseEntryId = state.curEntryId;
      if (state.curIdx === 1) state.guardEntryId = state.curEntryId;
      state.lastSig = getSig_(existing);
    } else {
      state.docId = "bg_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      state.baseEntryId = nextEntryId_();
      state.curIdx = 0;
      state.curEntryId = state.baseEntryId;
      state.armed = false;
      try {
        if (root.history && typeof root.history.replaceState === "function") {
          var initData = captureAppData_();
          root.history.replaceState(buildPayload_("base", 0, state.baseEntryId, initData), "", currentCleanUrl_());
          state.lastSig = getSig_(initData);
          state.lastAppData = initData;
        }
      } catch (_) {}
    }

    root.addEventListener("popstate", handlePopstate_);
    root.addEventListener("pageshow", function (ev) {
      if (state.disabled) return;
      state.mpaPassedBack = false;
      clearExitTimer_();
      if (state.opts && typeof state.opts.onPageShow === "function") {
        try { state.opts.onPageShow(ev); } catch (_) {}
      }
    });
    root.addEventListener("pagehide", function (ev) {
      clearExitTimer_();
      if (state.opts && typeof state.opts.onPageHide === "function") {
        try { state.opts.onPageHide(ev); } catch (_) {}
      }
    });

    // Only real user-activation events arm BASE(0) -> GUARD(1) (touchstart/pointerdown excluded per HTML spec)
    var actEvents = ["pointerup", "touchend", "click", "keydown"];
    for (var i = 0; i < actEvents.length; i++) {
      root.addEventListener(actEvents[i], onFirstActivation_, { capture: true, passive: true });
    }
  }

  var regSeq_ = 0;
  function registerOverlay_(entry) {
    if (!entry || typeof entry.isOpen !== "function" || typeof entry.close !== "function") return;
    var id = String(entry.id || ("ov_" + (++regSeq_)));
    for (var i = 0; i < state.overlays.length; i++) {
      if (state.overlays[i].id === id) {
        state.overlays[i] = { id: id, priority: Number(entry.priority || 50), order: state.overlays[i].order, isOpen: entry.isOpen, close: entry.close };
        return;
      }
    }
    state.overlays.push({
      id: id,
      priority: Number(entry.priority || 50),
      order: ++regSeq_,
      isOpen: entry.isOpen,
      close: entry.close
    });
  }

  root.CMSBackGuard = {
    __v: 1,
    init: init_,
    disable: function () {
      state.disabled = true;
      clearExitTimer_();
      clearPendingTarget_();
    },
    isDisabled: function () { return state.disabled; },
    isInPopstate: function () { return state.inPopstate; },
    getCurIdx: function () { return state.curIdx; },
    registerOverlay: registerOverlay_,
    closeTopOverlay: closeTopOverlay_,
    pushView: pushView_,
    replaceState: replaceState_,
    replaceUrl: function (url) { replaceState_(null, url); },
    unwindToHome: unwindToHome_,
    resetToRoot: resetToRoot_,
    showToast: showToastEl_,
    hideToast: hideToastEl_
  };
})(typeof window !== "undefined" ? window : globalThis);

(function () {
  "use strict";
  var isEmbed = /[?&](inportal|embed)=1/i.test(String(window.location.search || "")) || window.self !== window.top;
  if (isEmbed || !window.CMSBackGuard || typeof window.CMSBackGuard.init !== "function") return;
  window.CMSBackGuard.init({ mode: "mpa" });
  window.CMSBackGuard.registerOverlay({
    id: "sci_t_cmdk", priority: 95,
    isOpen: function () {
      var md = document.getElementById("sciCmdKModal");
      return Boolean(md && md.classList.contains("is-open"));
    },
    close: function () {
      if (window.__SCI_UI__ && typeof window.__SCI_UI__.closeCmdK === "function") window.__SCI_UI__.closeCmdK();
    }
  });
  window.CMSBackGuard.registerOverlay({
    id: "sci_t_push_center", priority: 92,
    isOpen: function () {
      var md = document.getElementById("sciParentPushModal");
      return Boolean(md && md.classList.contains("is-open"));
    },
    close: function () {
      if (window.__SCI_UI__ && typeof window.__SCI_UI__.closeParentPushCenter === "function") window.__SCI_UI__.closeParentPushCenter();
    }
  });
  window.CMSBackGuard.registerOverlay({
    id: "sci_t_settings", priority: 90,
    isOpen: function () {
      var sh = document.getElementById("sciSettingsSheet");
      return Boolean(sh && sh.classList.contains("is-open"));
    },
    close: function () {
      if (window.__SCI_UI__ && typeof window.__SCI_UI__.closeSettings === "function") window.__SCI_UI__.closeSettings();
    }
  });
  window.CMSBackGuard.registerOverlay({
    id: "sci_t_syllabus", priority: 85,
    isOpen: function () {
      var el = document.getElementById("trSyllabusModal");
      return Boolean(el && el.classList.contains("is-open"));
    },
    close: function () {
      if (typeof window.closeTrSyllabusModal_ === "function") window.closeTrSyllabusModal_();
    }
  });
  window.CMSBackGuard.registerOverlay({
    id: "sci_t_nav_dropdown", priority: 65,
    isOpen: function () { return Boolean(document.querySelector(".sci-gb-group.is-open")); },
    close: function () {
      document.querySelectorAll(".sci-gb-group.is-open").forEach(function (g) {
        g.classList.remove("is-open");
        var t = g.querySelector(".sci-gb-trigger");
        if (t) t.setAttribute("aria-expanded", "false");
      });
    }
  });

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
      btn.className = "sci-cat-live sci-cat-mochi-top no-print is-teacher-mochi";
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

    
    function mountTeacherNavCat_() {
      var bar = document.getElementById("sciGlobalBar");
      var nav = bar ? bar.querySelector(".sci-gb-nav.is-grouped-nav") : null;
      if (!bar || !nav || nav.querySelector(".sci-cat-rail-actor")) return;

      var actor = document.createElement("span");
      actor.className = "sci-cat-live sci-cat-rail-actor is-teacher-nav";
      actor.style.width = "74px";
      actor.style.height = "74px";
      actor.setAttribute("aria-label", "안경 박사냥 내비 동행");
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-run-strip.webp?v=1e53336b", 23, 22, "");
      actor.appendChild(inner);
      var sh = document.createElement("span");
      sh.className = "sci-cat-contact-shadow";
      actor.appendChild(sh);
      nav.appendChild(actor);

      var groups = Array.prototype.slice.call(nav.querySelectorAll(".sci-gb-group"));
      var triggers = Array.prototype.slice.call(nav.querySelectorAll(".sci-gb-trigger"));
      var curIdx = Math.max(0, triggers.findIndex(function (b) { return b.classList.contains("active"); }));
      var ctrl = attachRailChoreo_(nav, actor, inner, triggers, curIdx, 74, "teacher_nav", null);
      activeCtrl_ = ctrl;

      var isHoveringNav = false;
      var leaveTimer = 0;
      var lastActiveIdx = curIdx;

      groups.forEach(function (grp, idx) {
        grp.addEventListener("pointerenter", function (ev) {
          if (ev.pointerType === "touch" || !isLiveOk_()) return;
          isHoveringNav = true;
          clearTimeout(leaveTimer);
          if (ctrl.getIdx() !== idx) ctrl.moveTo(idx);
        });
      });
      triggers.forEach(function (btn, idx) {
        btn.addEventListener("focus", function () {
          if (document.documentElement.classList.contains("sci-kbd-nav") && isLiveOk_() && ctrl.getIdx() !== idx) {
            ctrl.moveTo(idx);
          }
        });
        btn.addEventListener("click", function () {
          if (ctrl.getIdx() !== idx) ctrl.moveTo(idx);
        });
      });
      nav.addEventListener("pointerenter", function (ev) {
        if (ev.pointerType === "touch") return;
        isHoveringNav = true;
        clearTimeout(leaveTimer);
      });
      nav.addEventListener("pointerleave", function (ev) {
        if (ev.pointerType === "touch") return;
        isHoveringNav = false;
        clearTimeout(leaveTimer);
        leaveTimer = setTimeout(function () {
          if (isHoveringNav || nav.querySelector(".sci-gb-group.is-open")) return;
          var nowIdx = triggers.findIndex(function (b) { return b.classList.contains("active") || b.getAttribute("aria-current") === "page"; });
          if (nowIdx >= 0 && ctrl.getIdx() !== nowIdx) ctrl.moveTo(nowIdx);
        }, 260);
      });
      window.addEventListener("resize", function () { ctrl.snap(ctrl.getIdx()); }, { passive: true });
      function syncActiveNavTab_(force) {
        var nowIdx = triggers.findIndex(function (b) { return b.classList.contains("active") || b.getAttribute("aria-current") === "page"; });
        if (nowIdx >= 0) lastActiveIdx = nowIdx;
        if (!force && (isHoveringNav || nav.querySelector(".sci-gb-group.is-open") || (ctrl.isAnimating && ctrl.isAnimating()))) return;
        if (nowIdx >= 0) ctrl.snap(nowIdx);
        else ctrl.snap(ctrl.getIdx());
      }
      ctrl.syncActive = syncActiveNavTab_;
      if (typeof MutationObserver !== "undefined") {
        try {
          var trigMo = new MutationObserver(function () {
            var nowIdx = triggers.findIndex(function (b) { return b.classList.contains("active") || b.getAttribute("aria-current") === "page"; });
            if (nowIdx >= 0 && nowIdx !== lastActiveIdx) {
              lastActiveIdx = nowIdx;
              if (!isHoveringNav && !nav.querySelector(".sci-gb-group.is-open")) {
                requestAnimationFrame(function () { syncActiveNavTab_(false); });
              }
            }
          });
          triggers.forEach(function (btn) {
            trigMo.observe(btn, { attributes: true, attributeFilter: ["class", "aria-current"] });
          });
        } catch (_) {}
      }
      requestAnimationFrame(function () { syncActiveNavTab_(false); });
      setTimeout(function () { syncActiveNavTab_(false); }, 220);
      setTimeout(function () { syncActiveNavTab_(false); }, 650);
    }

    function mountTeacherAlertCat_() {
      var btn = document.getElementById("sciGbParentPush");
      if (!btn || btn.dataset.sciCatAlert === "1") return;
      btn.dataset.sciCatAlert = "1";
      var svg = btn.querySelector("svg");
      var ico = createSpriteEl_("sci-cat-live sci-cat-alert-ico", "/assets/art/sci-cat-alert-strip.webp?v=0c41399f", 4, 0, "");
      if (svg && svg.parentNode === btn) {
        svg.style.display = "none";
        btn.insertBefore(ico, svg);
      } else {
        btn.insertBefore(ico, btn.firstChild);
      }
      var tmr = 0;
      btn.addEventListener("pointerenter", function () {
        if (!isLiveOk_()) return;
        setStripFrame_(ico, 1, 4);
        ico.style.transform = "translateY(-1px) rotate(6deg)";
        clearTimeout(tmr);
        tmr = setTimeout(function () { setStripFrame_(ico, 2, 4); ico.style.transform = "translateY(-1px) rotate(-4deg)"; }, 240);
      });
      btn.addEventListener("pointerleave", function () {
        clearTimeout(tmr);
        setStripFrame_(ico, 0, 4);
        ico.style.transform = "";
      });
      btn.addEventListener("click", function () {
        clearTimeout(tmr);
        setStripFrame_(ico, 3, 4);
        ico.style.transform = "scale(1.08,0.92)";
        tmr = setTimeout(function () { setStripFrame_(ico, 0, 4); ico.style.transform = ""; }, 650);
      });
    }

    function mountTeacherStudyCats_() {
      var NAV_DD_CATS = {
        teacher: { url: "/assets/art/sci-cat-score-persian.webp?v=0dba8377", total: 8, idle: 0, seq: [1, 2, 3, 5, 6], press: 6 },
        pivot:   { url: "/assets/art/sci-cat-score-latte.webp?v=c2c5cc80",   total: 8, idle: 0, seq: [1, 2, 3, 5, 6], press: 6 },
        input:   { url: "/assets/art/sci-cat-sag-tuxedo.webp?v=2691ab69",    total: 21, idle: 17, seq: [0, 3, 6, 9, 12, 15, 19], press: 19 },
        preview: { url: "/assets/art/sci-cat-rm-mackerel.webp?v=cfac2676",   total: 21, idle: 17, seq: [0, 3, 6, 9, 12, 15, 19], press: 19 },
        att:     { url: "/assets/art/sci-cat-att-fold.webp?v=b047de35",      total: 8, idle: 0, seq: [1, 2, 4, 5, 6], press: 6 },
        board:   { url: "/assets/art/sci-cat-alert-strip.webp?v=0c41399f",   total: 4, idle: 0, seq: [1, 2, 3], press: 3 },
        manage:  { url: "/assets/art/sci-cat-score-strawberry.webp?v=0790e36c", total: 8, idle: 0, seq: [1, 2, 3, 4, 5, 6], press: 6 },
        counsel: { url: "/assets/art/sci-cat-counsel-ragdoll.webp?v=8944ec7d",  total: 8, idle: 0, seq: [1, 2, 3, 6], press: 6 },
        bank:    { url: "/assets/art/sci-cat-bank-russian.webp?v=e5076e20",  total: 4, idle: 0, seq: [1, 2, 3], press: 3 },
        notes:   { url: "/assets/art/sci-cat-notes-calico.webp?v=65d94747",  total: 8, idle: 0, seq: [1, 2, 3, 6], press: 6 }
      };
      var items = Array.prototype.slice.call(document.querySelectorAll("a.sci-gb-dd-item[data-gb-id]"));
      if (!items.length) return;
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      var ddDiag = window.__SCI_CAT_DIAG__.nav_dd || { mounted: 0, uniqueUrls: 0, openPlays: 0, hoverPlays: 0, pressPlays: 0, items: {} };
      window.__SCI_CAT_DIAG__.nav_dd = ddDiag;
      var ctrlMap = {};

      items.forEach(function (a) {
        var id = a.getAttribute("data-gb-id") || "";
        var spec = NAV_DD_CATS[id];
        if (!spec || a.dataset.sciCatDd === "1") return;
        a.dataset.sciCatDd = "1";
        var icoHost = a.querySelector(".sci-gb-dd-ico");
        if (!icoHost) return;
        var origWrap = document.createElement("span");
        origWrap.className = "sci-dd-orig-ico";
        origWrap.setAttribute("aria-hidden", "true");
        while (icoHost.firstChild) {
          origWrap.appendChild(icoHost.firstChild);
        }
        var sparkEl = document.createElement("span");
        sparkEl.className = "sci-dd-interact-spark";
        sparkEl.setAttribute("aria-hidden", "true");
        var ddShadow = document.createElement("span");
        ddShadow.className = "sci-dd-contact-shadow";
        ddShadow.setAttribute("aria-hidden", "true");
        var sp = createSpriteEl_("sci-cat-live sci-cat-dd-sprite", spec.url, spec.total, spec.idle, "");
        icoHost.classList.add("has-dd-cat", "has-dd-duo");
        icoHost.appendChild(origWrap);
        icoHost.appendChild(sparkEl);
        icoHost.appendChild(ddShadow);
        icoHost.appendChild(sp);

        var st = { url: spec.url, frame: spec.idle, plays: 0, duo: true, hasOrigImg: Boolean(origWrap.querySelector("img, svg")) };
        ddDiag.items[id] = st;
        var timers = [];
        var isHovering = false;

        function clearTimers_() {
          timers.forEach(clearTimeout);
          timers = [];
        }
        function clearNudge_() {
          origWrap.classList.remove("is-cat-nudged");
          sparkEl.classList.remove("is-spark-on");
        }
        function triggerNudge_(durMs) {
          origWrap.classList.add("is-cat-nudged");
          sparkEl.classList.add("is-spark-on");
          timers.push(setTimeout(clearNudge_, durMs || 420));
        }
        function resetIdle_() {
          clearTimers_();
          clearNudge_();
          sp.style.transform = "";
          st.frame = spec.idle;
          setStripFrame_(sp, spec.idle, spec.total);
        }
        function playItem_(reason, staggerMs) {
          clearTimers_();
          var delay = staggerMs || 0;
          function startSeq_() {
            if (!isLiveOk_() && reason !== "press") return;
            st.plays++;
            if (reason === "open") ddDiag.openPlays++;
            else if (reason === "hover") ddDiag.hoverPlays++;
            else if (reason === "press") ddDiag.pressPlays++;
            var f0 = spec.seq[0];
            st.frame = f0;
            setStripFrame_(sp, f0, spec.total);
            sp.style.transform = "translate(-3px, -4px) scale(1.06, 0.94)";
            triggerNudge_(460);
            timers.push(setTimeout(function () { sp.style.transform = ""; }, 220));
            for (var k = 1; k < spec.seq.length; k++) {
              (function (frm, ms) {
                timers.push(setTimeout(function () {
                  st.frame = frm;
                  setStripFrame_(sp, frm, spec.total);
                }, ms));
              })(spec.seq[k], k * 140);
            }
            timers.push(setTimeout(function () {
              st.frame = spec.idle;
              setStripFrame_(sp, spec.idle, spec.total);
              clearNudge_();
            }, spec.seq.length * 140 + 180));
          }
          if (delay > 0) timers.push(setTimeout(startSeq_, delay));
          else startSeq_();
        }
        ctrlMap[id] = { el: a, spec: spec, play: playItem_, reset: resetIdle_ };

        a.addEventListener("pointerenter", function (ev) {
          if (ev.pointerType === "touch") return;
          isHovering = true;
          playItem_("hover", 0);
        });
        a.addEventListener("focusin", function () {
          playItem_("hover", 0);
        });
        a.addEventListener("pointerleave", function () {
          isHovering = false;
          var grp = a.closest ? a.closest(".sci-gb-group") : null;
          if (!grp || !grp.classList.contains("is-open")) resetIdle_();
        });
        a.addEventListener("pointerdown", function () {
          clearTimers_();
          ddDiag.pressPlays++;
          st.plays++;
          st.frame = spec.press;
          setStripFrame_(sp, spec.press, spec.total);
          sp.style.transform = "translate(-4px, -5px) scale(1.08, 0.92)";
          triggerNudge_(520);
        });
        a.addEventListener("click", function () {
          clearTimers_();
          ddDiag.pressPlays++;
          st.plays++;
          st.frame = spec.press;
          setStripFrame_(sp, spec.press, spec.total);
          sp.style.transform = "translate(-4px, -5px) scale(1.08, 0.92)";
          triggerNudge_(520);
        });
      });

      var keys = Object.keys(ddDiag.items);
      var urlSet = {};
      keys.forEach(function (k) { urlSet[ddDiag.items[k].url] = 1; });
      ddDiag.mounted = keys.length;
      ddDiag.uniqueUrls = Object.keys(urlSet).length;

      var groups = Array.prototype.slice.call(document.querySelectorAll("#sciGlobalBar .sci-gb-group"));
      groups.forEach(function (grp) {
        if (grp.dataset.sciDdObs === "1") return;
        grp.dataset.sciDdObs = "1";
        var wasOpen = grp.classList.contains("is-open");
        var pulseTmr = 0;
        function stopPulse_() {
          if (pulseTmr) { clearInterval(pulseTmr); pulseTmr = 0; }
        }
        function onOpenState_() {
          var isOpen = grp.classList.contains("is-open");
          var grpLinks = Array.prototype.slice.call(grp.querySelectorAll("a.sci-gb-dd-item[data-gb-id]"));
          if (isOpen && !wasOpen) {
            wasOpen = true;
            var leadCtrl = null;
            grpLinks.forEach(function (lnk, idx) {
              var cid = lnk.getAttribute("data-gb-id") || "";
              var c = ctrlMap[cid];
              if (!c) return;
              if (lnk.classList.contains("active")) leadCtrl = c;
              else if (!leadCtrl && idx === 0) leadCtrl = c;
              c.play("open", idx * 120);
            });
            stopPulse_();
            if (leadCtrl) {
              pulseTmr = setInterval(function () {
                if (document.hidden || !grp.classList.contains("is-open")) { stopPulse_(); return; }
                leadCtrl.play("open", 0);
              }, 1900);
            }
          } else if (!isOpen && wasOpen) {
            wasOpen = false;
            stopPulse_();
            grpLinks.forEach(function (lnk) {
              var cid = lnk.getAttribute("data-gb-id") || "";
              if (ctrlMap[cid]) ctrlMap[cid].reset();
            });
          }
        }
        if (typeof MutationObserver !== "undefined") {
          try {
            new MutationObserver(onOpenState_).observe(grp, { attributes: true, attributeFilter: ["class"] });
          } catch (_) {}
        }
        var trig = grp.querySelector(".sci-gb-trigger");
        if (trig) {
          trig.addEventListener("click", function () { setTimeout(onOpenState_, 20); });
        }
      });
    }

    function mountTeacherAutoGradeCat_() {
      var box = document.getElementById("sagLiveBox");
      var bar = box ? box.querySelector(".sag-live-bar") : null;
      if (!box || !bar || box.dataset.sciCatSag === "1") return;
      box.dataset.sciCatSag = "1";
      var lane = document.createElement("div");
      lane.className = "sci-cat-live sci-cat-sag-lane no-print";
      lane.setAttribute("aria-hidden", "true");
      var actor = document.createElement("span");
      actor.className = "sci-cat-sag-actor";
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-sag-tuxedo.webp?v=2691ab69", 21, 17, "");
      actor.appendChild(inner);
      var shSag = document.createElement("span");
      shSag.className = "sci-cat-contact-shadow";
      actor.appendChild(shSag);
      lane.appendChild(actor);
      bar.parentNode.insertBefore(lane, bar);

      var curX = 4;
      var targetX = 4;
      var raf = 0;
      var jogRaf = 0;
      var jogFrame = 0;
      var lastJogTs = 0;
      var celebratingUntil = 0;
      var working = false;
      var actTimer = 0;
      var lastDoneCnt = 0;
      var lastPct = 0;
      var sagState_ = { mounted: true, frame: 17, pct: 0, jogging: false };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.sag = sagState_;

      function setSagFrame_(idx) {
        sagState_.frame = idx;
        setStripFrame_(inner, idx, 21);
      }
      function setActorPos_(x, bobY) {
        var by = Number(bobY) || 0;
        actor.style.transform = "translate3d(" + x.toFixed(1) + "px," + by.toFixed(1) + "px,0)";
        if (shSag) {
          if (by < -0.1) {
            var sc = Math.max(0.78, 1 + by * 0.05);
            shSag.style.transform = "translateX(-50%) scaleX(" + sc.toFixed(3) + ")";
          } else {
            shSag.style.transform = "";
          }
        }
      }
      function calcX_(pct) {
        var w = lane.getBoundingClientRect().width || (box.getBoundingClientRect().width - 24) || 260;
        var sz = window.innerWidth <= 639 ? 58 : 76;
        return Math.max(2, Math.min(w - sz - 2, (Math.max(0, Math.min(100, pct)) / 100) * (w - sz)));
      }
      function stopJog_() {
        if (jogRaf) {
          cancelAnimationFrame(jogRaf);
          jogRaf = 0;
        }
        sagState_.jogging = false;
      }
      function startJog_() {
        if (!working || !isLiveOk_() || raf || jogRaf) return;
        jogFrame = (sagState_.frame >= 0 && sagState_.frame < 17) ? sagState_.frame : 0;
        lastJogTs = performance.now();
        sagState_.jogging = true;
        inner.style.transform = "scaleX(1)";
        function jogStep(now) {
          if (!working || !isLiveOk_() || raf) {
            stopJog_();
            return;
          }
          if (Date.now() < celebratingUntil) {
            jogRaf = requestAnimationFrame(jogStep);
            return;
          }
          if (now - lastJogTs >= 72) {
            lastJogTs = now;
            jogFrame = (jogFrame + 1) % 17;
            setSagFrame_(jogFrame);
            var bobY = -Math.abs(Math.sin((jogFrame / 17) * Math.PI * 2)) * 2.2;
            setActorPos_(curX, bobY);
          }
          jogRaf = requestAnimationFrame(jogStep);
        }
        jogRaf = requestAnimationFrame(jogStep);
      }
      function animRunTo_(pct, onArrive) {
        targetX = calcX_(pct);
        stopJog_();
        cancelAnimationFrame(raf);
        raf = 0;
        var startX = curX;
        var dx = targetX - startX;
        var dir = dx < -3 ? -1 : 1;
        if (Math.abs(dx) < 3 || !isLiveOk_()) {
          curX = targetX;
          setActorPos_(curX, 0);
          inner.style.transform = "scaleX(1)";
          if (typeof onArrive === "function") onArrive();
          else if (working && isLiveOk_()) startJog_();
          return;
        }
        var t0 = performance.now();
        var startFrame = (sagState_.frame >= 0 && sagState_.frame < 17) ? sagState_.frame : 0;
        var dur = Math.min(620, Math.max(280, Math.abs(dx) * 2.2));
        function step(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / dur));
          var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          curX = startX + dx * e;
          setActorPos_(curX, 0);
          inner.style.transform = "scaleX(" + dir + ")";
          setSagFrame_((startFrame + Math.floor((now - t0) / 55)) % 17);
          if (p < 1) {
            raf = requestAnimationFrame(step);
          } else {
            raf = 0;
            inner.style.transform = "scaleX(1)";
            setActorPos_(curX, 0);
            if (typeof onArrive === "function") onArrive();
            else if (working && isLiveOk_()) startJog_();
          }
        }
        raf = requestAnimationFrame(step);
      }
      function syncSag_() {
        var fill = document.getElementById("sagLiveFill");
        var meta = document.getElementById("sagLiveMeta");
        var title = document.getElementById("sagLiveTitle");
        var stream = document.getElementById("sagLiveStream");
        var doneEl = document.getElementById("sagDoneCount");
        var pctStr = (fill && fill.style.width) || (meta && meta.textContent) || "0";
        var pct = parseFloat(String(pctStr).replace(/[^0-9.]/g, "")) || 0;
        var tTxt = ((title && title.textContent) || "") + " " + ((stream && stream.textContent) || "");
        var doneCnt = doneEl ? (parseInt(doneEl.textContent, 10) || 0) : 0;
        sagState_.pct = pct;

        var isActive = box.classList.contains("active");
        var isTerminalErr = /최종\s*실패|중단했습니다|만료|오류:|초과되었습니다|실패\s*\(/.test(tTxt);
        var isRetryActive = !isTerminalErr && /재시도\s*(?:대기|중)|재채점\s*(?:시작|준비|중)|변환\s*중|전송\s*중|접수\s*완료|검산\s*중|판별\s*중|렌더링\s*중|저장\s*중/.test(tTxt);
        var hasErr = isTerminalErr || (!isRetryActive && /오류|실패|미매칭|에러/.test(tTxt));
        var isDone = pct >= 100 || /채점 완료|완료되었습니다/.test((title && title.textContent) || "");
        working = Boolean(isActive && !hasErr && !isDone);
        box.dataset.sagCatState = hasErr ? "err" : (isDone ? "done" : (working ? "running" : "idle"));

        if (doneCnt > lastDoneCnt) {
          lastDoneCnt = doneCnt;
          clearTimeout(actTimer);
          stopJog_();
          cancelAnimationFrame(raf);
          raf = 0;
          curX = calcX_(pct);
          setActorPos_(curX, 0);
          setSagFrame_(18);
          celebratingUntil = Date.now() + 560;
          actTimer = setTimeout(function () {
            if (isDone) {
              setSagFrame_(19);
            } else if (working && isLiveOk_()) {
              startJog_();
            } else {
              setSagFrame_(17);
            }
          }, 560);
          lastPct = pct;
          return;
        }
        lastDoneCnt = doneCnt;

        if (hasErr) {
          working = false;
          clearTimeout(actTimer);
          stopJog_();
          cancelAnimationFrame(raf);
          raf = 0;
          curX = calcX_(pct);
          setActorPos_(curX, 0);
          setSagFrame_(20);
        } else if (isDone) {
          working = false;
          clearTimeout(actTimer);
          stopJog_();
          animRunTo_(100, function () {
            if (box.dataset.sagCatState === "done") {
              setSagFrame_(19);
              setActorPos_(calcX_(100), 0);
            }
          });
        } else if (working) {
          if (Math.abs(pct - lastPct) >= 1) {
            clearTimeout(actTimer);
            animRunTo_(pct);
          } else {
            curX = calcX_(pct);
            if (!raf) {
              setActorPos_(curX, 0);
              startJog_();
            }
          }
        } else {
          clearTimeout(actTimer);
          stopJog_();
          cancelAnimationFrame(raf);
          raf = 0;
          curX = calcX_(0);
          setActorPos_(curX, 0);
          setSagFrame_(17);
        }
        lastPct = pct;
      }
      if (typeof MutationObserver !== "undefined") {
        try {
          var mo = new MutationObserver(syncSag_);
          ["sagLiveBox", "sagLiveFill", "sagLiveMeta", "sagLiveTitle", "sagLiveStream", "sagDoneCount"].forEach(function (id) {
            var n = document.getElementById(id);
            if (n) mo.observe(n, { attributes: true, attributeFilter: ["style", "class"], childList: true, characterData: true, subtree: true });
          });
        } catch (_) {}
      }
      document.addEventListener("visibilitychange", function () {
        if (document.hidden || !isLiveOk_()) {
          stopJog_();
        } else if (working) {
          syncSag_();
        }
      });
      window.addEventListener("resize", function () { curX = calcX_(sagState_.pct); setActorPos_(curX, 0); }, { passive: true });
      requestAnimationFrame(syncSag_);
    }

    function mountTeacherBankCat_() {
      var syncBtn = document.getElementById("btnBankAutoSyncToggle");
      var dash = document.getElementById("dashboard");
      var grid = document.getElementById("tbSlotGridWrap");
      if (!dash || !syncBtn || dash.dataset.sciCatBank === "1") return;
      dash.dataset.sciCatBank = "1";
      dash.classList.add("sci-bank-roam-host");
      var actor = document.createElement("div");
      actor.className = "sci-cat-live sci-cat-bank-roamer is-work-reactive no-print";
      actor.setAttribute("aria-hidden", "true");
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-bank-russian.webp?v=e5076e20", 4, 0, "");
      actor.appendChild(inner);
      var shB = document.createElement("span");
      shB.className = "sci-cat-contact-shadow";
      actor.appendChild(shB);
      var cueEl = document.createElement("span");
      cueEl.className = "sci-cat-work-cue";
      cueEl.setAttribute("aria-hidden", "true");
      actor.appendChild(cueEl);
      dash.appendChild(actor);

      var bTimer = 0;
      var cueTimer = 0;
      var workLoop = 0;
      var tabDelay = 0;
      var hopRaf = 0;
      var wasOverlayVis = false;
      var flipToggle = false;
      var searchTimer = 0;
      var curX = 0;
      var curY = 0;
      var curZone = "ribbon";
      var lastTriggerEl = null;
      var lastCnt = grid ? grid.querySelectorAll(".tb-slot-card, .tb-slot-filled, [data-slot-idx]").length : 0;
      var bankState_ = { mounted: true, frame: 0, count: lastCnt, mode: "idle", zone: "ribbon", lastEvent: "", events: 0, hops: 0, cue: "", x: 0, y: 0 };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.bank = bankState_;

      function catSz_() {
        return window.innerWidth <= 639 ? 46 : 58;
      }
      function clampX_(cx, minX, maxX) {
        if (maxX <= minX) return (minX + maxX) * 0.5;
        return Math.max(minX, Math.min(maxX, cx));
      }
      function isVisEl_(el) {
        if (!el || !el.getBoundingClientRect) return false;
        var r = el.getBoundingClientRect();
        return r.width > 8 && r.height > 8 && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
      }
      function getActivePanel_() {
        var ids = ["panelTestbank", "panelBankLibrary", "panelWtAuto", "panelExamPapers", "panelThemeDrill"];
        for (var i = 0; i < ids.length; i++) {
          var p = document.getElementById(ids[i]);
          if (p && p.offsetParent !== null && isVisEl_(p)) return p;
        }
        return null;
      }
      function resolveAnchor_(zone, triggerEl) {
        var dr = dash.getBoundingClientRect();
        var sz = catSz_();
        var pad = sz * 0.5 + 6;
        var dashW = Math.max(dr.width, sz + 16);
        var cx = dashW * 0.25;
        var fy = 260;
        var resolvedZone = zone || "ribbon";

        if (zone === "catalog") {
          var cat = document.querySelector(".tb-catalog");
          if (isVisEl_(cat)) {
            var catR = cat.getBoundingClientRect();
            var hd = cat.querySelector(".tb-cat-hd");
            var h3 = hd ? hd.querySelector("h3") : null;
            var cntEl = document.getElementById("tbBankCountLabel");
            if (isVisEl_(hd) && isVisEl_(h3) && isVisEl_(cntEl)) {
              var hdR = hd.getBoundingClientRect();
              var h3R = h3.getBoundingClientRect();
              var cntR = cntEl.getBoundingClientRect();
              if (cntR.left - h3R.right >= sz + 8) {
                cx = (h3R.right + cntR.left) * 0.5 - dr.left;
                fy = hdR.bottom - dr.top + 2;
                return { x: clampX_(cx, pad, dashW - pad), y: fy, zone: "catalog", dashW: dashW };
              }
            }
            cx = catR.right - dr.left - sz * 0.5 - 8;
            fy = catR.top - dr.top + 6;
            return { x: clampX_(cx, catR.left - dr.left + pad, catR.right - dr.left - pad), y: fy, zone: "catalog", dashW: dashW };
          }
          resolvedZone = "panel";
        }

        if (zone === "slots") {
          var tray = document.querySelector(".tb-slot-tray");
          var trayHd = tray ? tray.querySelector(".tb-slot-tray-hd") : null;
          if (isVisEl_(tray) && isVisEl_(trayHd)) {
            var trHdR = trayHd.getBoundingClientRect();
            var titleEl = trayHd.querySelector(".tb-slot-tray-title");
            var btnGrp = titleEl ? titleEl.nextElementSibling : null;
            if (isVisEl_(titleEl) && isVisEl_(btnGrp)) {
              var tR = titleEl.getBoundingClientRect();
              var bR = btnGrp.getBoundingClientRect();
              if (bR.left - tR.right >= sz + 8) {
                cx = (tR.right + bR.left) * 0.5 - dr.left;
                fy = trHdR.bottom - dr.top + 2;
                return { x: clampX_(cx, pad, dashW - pad), y: fy, zone: "slots", dashW: dashW };
              }
            }
          }
          var actBar = document.getElementById("tbActivePaperBar");
          var actInfo = document.getElementById("tbActivePaperInfo");
          var actRight = actBar ? actBar.querySelector(".ep-active-right") : null;
          if (isVisEl_(actBar) && isVisEl_(actInfo) && isVisEl_(actRight)) {
            var abR = actBar.getBoundingClientRect();
            var aiR = actInfo.getBoundingClientRect();
            var arR = actRight.getBoundingClientRect();
            if (arR.left - aiR.right >= sz + 8) {
              cx = (aiR.right + arR.left) * 0.5 - dr.left;
              fy = abR.bottom - dr.top + 2;
              return { x: clampX_(cx, pad, dashW - pad), y: fy, zone: "slots", dashW: dashW };
            }
          }
          if (isVisEl_(tray)) {
            var trayR = tray.getBoundingClientRect();
            cx = trayR.right - dr.left - sz * 0.5 - 10;
            fy = trayR.top - dr.top + 6;
            return { x: clampX_(cx, trayR.left - dr.left + pad, trayR.right - dr.left - pad), y: fy, zone: "slots", dashW: dashW };
          }
          resolvedZone = "panel";
        }

        var rib = document.querySelector("#panelTestbank .tb-ribbon");
        if (resolvedZone === "ribbon" && isVisEl_(rib)) {
          var rr = rib.getBoundingClientRect();
          var refEl = (triggerEl && isVisEl_(triggerEl)) ? triggerEl : document.getElementById("tbViewStudent");
          if (isVisEl_(refEl)) {
            var refR = refEl.getBoundingClientRect();
            cx = refR.left - dr.left + refR.width * 0.5;
          } else {
            cx = rr.left - dr.left + sz + 12;
          }
          fy = rr.top - dr.top + 6;
          return { x: clampX_(cx, rr.left - dr.left + pad, rr.right - dr.left - pad), y: fy, zone: "ribbon", dashW: dashW };
        }

        var panel = getActivePanel_();
        if (resolvedZone === "sync") {
          var syncTarget = isVisEl_(rib) ? rib : panel;
          if (syncTarget) {
            var sr = syncTarget.getBoundingClientRect();
            cx = sr.left - dr.left + sr.width * 0.5;
            fy = sr.top - dr.top + 6;
            return { x: clampX_(cx, sr.left - dr.left + pad, sr.right - dr.left - pad), y: fy, zone: "sync", dashW: dashW };
          }
        }

        if (panel) {
          var targetBox = (panel.id === "panelTestbank" && isVisEl_(rib)) ? rib : panel;
          var pr = targetBox.getBoundingClientRect();
          if (triggerEl && isVisEl_(triggerEl)) {
            var trgR = triggerEl.getBoundingClientRect();
            cx = trgR.left - dr.left + trgR.width * 0.5;
          } else {
            cx = pr.left - dr.left + pr.width * 0.25;
          }
          fy = pr.top - dr.top + 6;
          return { x: clampX_(cx, pr.left - dr.left + pad, pr.right - dr.left - pad), y: fy, zone: "panel", dashW: dashW };
        }

        var hdr = dash.querySelector(".header-box");
        if (isVisEl_(hdr)) {
          var hr = hdr.getBoundingClientRect();
          cx = hr.left - dr.left + hr.width * 0.5;
          fy = hr.bottom - dr.top + 6;
          return { x: clampX_(cx, pad, dashW - pad), y: fy, zone: resolvedZone, dashW: dashW };
        }
        return { x: clampX_(cx, pad, dashW - pad), y: fy, zone: resolvedZone, dashW: dashW };
      }
      function applyPos_(x, y, lift) {
        var sz = catSz_();
        var tx = x - sz * 0.5;
        var ty = y - sz - (lift || 0);
        actor.style.transform = "translate3d(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px,0)";
        bankState_.x = Math.round(x);
        bankState_.y = Math.round(y);
      }
      function updateCueSide_(x, dashW, zone) {
        cueEl.classList.remove("is-cue-right", "is-cue-left");
        if (zone === "catalog") cueEl.classList.add("is-cue-left");
      }
      function setBankFrame_(idx) {
        bankState_.frame = idx;
        setStripFrame_(inner, idx, 4);
      }
      function stopWorkLoop_() {
        if (workLoop) { clearInterval(workLoop); workLoop = 0; }
      }
      function showCue_(msg, ms) {
        if (!msg) return;
        clearTimeout(cueTimer);
        cueEl.textContent = msg;
        cueEl.classList.add("is-on");
        bankState_.cue = msg;
        cueTimer = setTimeout(function () {
          cueEl.classList.remove("is-on");
          bankState_.cue = "";
        }, ms || 1350);
      }
      function spawnSpark_() {
        try {
          var sp = document.createElement("span");
          sp.className = "sci-cat-spark";
          actor.appendChild(sp);
          setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 340);
        } catch (_) {}
      }
      function countSlots_() {
        if (!grid) return 0;
        var filled = grid.querySelectorAll(".tb-slot-card.filled, .tb-slot-card.has-item, [data-has-item='1']");
        if (filled.length) return filled.length;
        var all = Array.prototype.slice.call(grid.children || []);
        return all.filter(function (c) { return !/빈\s*슬롯|비어/.test(c.textContent || ""); }).length;
      }
      function settlePose_() {
        inner.style.transform = "";
        shB.style.transform = "";
        var cnt = countSlots_();
        bankState_.count = cnt;
        bankState_.mode = "idle";
        setBankFrame_(cnt > 0 ? 2 : 0);
      }
      function playLanding_(mode, cue) {
        clearTimeout(bTimer);
        if (mode === "working") {
          stopWorkLoop_();
          var wf = false;
          setBankFrame_(1);
          inner.style.transform = "translateY(-3px) scale(1.04, 0.96)";
          showCue_(cue || "동기화 중", 4500);
          workLoop = setInterval(function () {
            if (document.hidden || !isLiveOk_()) return;
            wf = !wf;
            setBankFrame_(wf ? 2 : 1);
            inner.style.transform = wf ? "translateY(-1px)" : "translateY(-4px)";
          }, 420);
          return;
        }
        stopWorkLoop_();
        if (mode === "tab") {
          setBankFrame_(1);
          inner.style.transform = "translateY(-6px) rotate(-3deg)";
          showCue_(cue, 1250);
          bTimer = setTimeout(function () {
            inner.style.transform = "translateY(-2px) scale(1.03, 0.97)";
            setBankFrame_(2);
            bTimer = setTimeout(settlePose_, 520);
          }, 360);
        } else if (mode === "mode") {
          setBankFrame_(2);
          inner.style.transform = "translateY(-5px) scale(1.06, 0.94)";
          showCue_(cue, 1250);
          bTimer = setTimeout(settlePose_, 900);
        } else if (mode === "filter") {
          flipToggle = !flipToggle;
          setBankFrame_(1);
          inner.style.transform = "translateY(-5px) scale(" + (flipToggle ? "-1.04" : "1.04") + ", 0.96)";
          showCue_(cue || "조건 변경", 1050);
          bTimer = setTimeout(function () {
            inner.style.transform = "";
            setBankFrame_(2);
            bTimer = setTimeout(settlePose_, 420);
          }, 320);
        } else if (mode === "search") {
          setBankFrame_(2);
          inner.style.transform = "translateY(-3px) scale(1.04, 0.96)";
          showCue_(cue || "문항 검색", 1150);
          bTimer = setTimeout(settlePose_, 850);
        } else if (mode === "slot_add") {
          var cntA = countSlots_();
          bankState_.count = cntA;
          setBankFrame_(1);
          inner.style.transform = "translateY(-6px) scale(1.07, 0.93)";
          showCue_(cue || (cntA + "문항 담김"), 1300);
          bTimer = setTimeout(function () {
            if (cntA >= 3) {
              setBankFrame_(3);
              inner.style.transform = "translateY(-6px) scale(1.08, 0.92)";
              spawnSpark_();
              showCue_(cntA + "문항 완성", 1300);
              bTimer = setTimeout(settlePose_, 900);
            } else {
              inner.style.transform = "";
              setBankFrame_(2);
              bankState_.mode = "idle";
            }
          }, 340);
        } else if (mode === "slot_clear") {
          bankState_.count = 0;
          inner.style.transform = "translateY(2px) scale(0.96, 1.04)";
          setBankFrame_(0);
          showCue_(cue || "슬롯 비움", 1050);
          bTimer = setTimeout(settlePose_, 450);
        } else if (mode === "cheer" || mode === "sync_done") {
          setBankFrame_(3);
          inner.style.transform = "translateY(-7px) scale(1.09, 0.91)";
          spawnSpark_();
          showCue_(cue || (mode === "sync_done" ? "동기화 완료" : "작업 완료"), mode === "sync_done" ? 1250 : 1400);
          bTimer = setTimeout(settlePose_, mode === "sync_done" ? 1250 : 1400);
        }
      }
      function hopTo_(zone, triggerEl, opts, instant) {
        var mode = (opts && opts.mode) || "filter";
        var cue = (opts && opts.cue) || "";
        var a = resolveAnchor_(zone, triggerEl);
        curZone = a.zone;
        lastTriggerEl = triggerEl || null;
        bankState_.zone = a.zone;
        updateCueSide_(a.x, a.dashW, a.zone);
        if (instant) {
          cancelAnimationFrame(hopRaf);
          hopRaf = 0;
          curX = a.x;
          curY = a.y;
          applyPos_(curX, curY, 0);
          shB.style.transform = "";
          if (opts) playLanding_(mode, cue);
          return;
        }
        bankState_.events++;
        bankState_.lastEvent = mode;
        bankState_.mode = mode;
        var sx = curX;
        var sy = curY;
        var dx = a.x - sx;
        var dy = a.y - sy;
        var dist = Math.hypot(dx, dy);
        cancelAnimationFrame(hopRaf);
        hopRaf = 0;
        if (dist <= 14 || !isLiveOk_()) {
          curX = a.x;
          curY = a.y;
          applyPos_(curX, curY, 0);
          shB.style.transform = "";
          playLanding_(mode, cue);
          return;
        }
        stopWorkLoop_();
        clearTimeout(bTimer);
        var dir = dx < -4 ? -1 : 1;
        var dur = Math.max(260, Math.min(520, 220 + dist * 0.42));
        var arc = Math.min(44, Math.max(14, dist * 0.13));
        var t0 = performance.now();
        setBankFrame_(1);
        inner.style.transform = "scaleX(" + dir + ")";
        showCue_(cue, 1400);
        function step(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / dur));
          var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          var cx = sx + dx * e;
          var cy = sy + dy * e;
          var lift = Math.sin(p * Math.PI) * arc;
          curX = cx;
          curY = cy;
          applyPos_(cx, cy, lift);
          shB.style.transform = "scale(" + (1 - Math.sin(p * Math.PI) * 0.35).toFixed(2) + ")";
          if (p < 1) {
            hopRaf = requestAnimationFrame(step);
          } else {
            hopRaf = 0;
            curX = a.x;
            curY = a.y;
            applyPos_(curX, curY, 0);
            shB.style.transform = "";
            inner.style.transform = "";
            bankState_.hops++;
            playLanding_(mode, cue);
          }
        }
        hopRaf = requestAnimationFrame(step);
      }
      function syncBank_() {
        var cnt = countSlots_();
        var prev = lastCnt;
        lastCnt = cnt;
        bankState_.count = cnt;
        if (cnt > prev) {
          hopTo_("slots", document.querySelector(".tb-slot-tray"), { mode: "slot_add", cue: cnt >= 3 ? (cnt + "문항 완성") : (cnt + "문항 담김") }, false);
        } else if (cnt === 0 && prev > 0) {
          hopTo_("slots", document.querySelector(".tb-slot-tray"), { mode: "slot_clear", cue: "슬롯 비움" }, false);
        } else if (bankState_.mode === "idle") {
          setBankFrame_(cnt > 0 ? 2 : 0);
        }
      }
      if (grid && typeof MutationObserver !== "undefined") {
        try {
          new MutationObserver(syncBank_).observe(grid, { childList: true, subtree: true });
        } catch (_) {}
      }
      var ov = document.getElementById("loadingOverlay");
      if (ov && typeof MutationObserver !== "undefined") {
        function syncOv_() {
          var vis = getComputedStyle(ov).display !== "none" && getComputedStyle(ov).visibility !== "hidden";
          if (vis && !wasOverlayVis) {
            wasOverlayVis = true;
            hopTo_("sync", null, { mode: "working", cue: "동기화 중" }, false);
          } else if (!vis && wasOverlayVis) {
            wasOverlayVis = false;
            hopTo_("sync", null, { mode: "sync_done", cue: "동기화 완료" }, false);
          }
        }
        try {
          new MutationObserver(syncOv_).observe(ov, { attributes: true, attributeFilter: ["style", "class"] });
          syncOv_();
        } catch (_) {}
      }
      document.addEventListener("click", function (ev) {
        var target = ev.target && ev.target.closest ? ev.target.closest("button, [role='tab']") : null;
        if (!target || target === actor || actor.contains(target)) return;
        var id = target.id || "";
        var txt = (target.textContent || "").replace(/\s+/g, " ").trim();
        if (target.classList.contains("vtab-btn")) {
          var tabMap = {
            tabAuthor: "탐구 시험지",
            tabWtAuto: "AI 변형 WT",
            tabWtUpload: "시험지 올리기",
            tabPapers: "시험지 창고",
            tabLibrary: "통합 문제은행",
            tabThemeDrill: "테마 연습"
          };
          clearTimeout(tabDelay);
          tabDelay = setTimeout(function () {
            hopTo_("panel", target, { mode: "tab", cue: tabMap[id] || txt.slice(0, 10) }, false);
          }, 50);
          return;
        }
        if (id === "tbViewStudent" || id === "tbViewTeacher" || id === "tbViewErp" || target.classList.contains("tb-seg-btn")) {
          hopTo_("ribbon", target, { mode: "mode", cue: id === "tbViewTeacher" ? "강사용 해설" : (id === "tbViewErp" ? "ERP 문항표" : (id === "tbViewStudent" ? "수업용 시험지" : txt.slice(0, 10))) }, false);
          return;
        }
        if (target.classList.contains("tb-diff-btn")) {
          hopTo_("catalog", target, { mode: "filter", cue: "난이도 선별" }, false);
          return;
        }
        if (target.closest && (target.closest("#tbSourceFilterWrap") || target.closest("#tbUnitTabsWrap") || target.closest("#tbTypeChipsWrap"))) {
          hopTo_("catalog", target, { mode: "filter", cue: "문항 탐색" }, false);
          return;
        }
        if (/랜덤\s*3/.test(txt)) { hopTo_("catalog", target, { mode: "cheer", cue: "랜덤 3 선별" }, false); return; }
        if (/100점\s*맞춤/.test(txt)) { hopTo_("slots", target, { mode: "cheer", cue: "100점 맞춤" }, false); return; }
        if (/슬롯\s*비우기/.test(txt)) { hopTo_("slots", target, { mode: "slot_clear", cue: "슬롯 비움" }, false); return; }
        if (/새\s*시험지\s*만들기/.test(txt)) { hopTo_("slots", target, { mode: "filter", cue: "새 시험지" }, false); return; }
        if (/D1\s*창고에\s*저장|창고에\s*저장/.test(txt)) { hopTo_("slots", target, { mode: "cheer", cue: "창고 저장" }, false); return; }
        if (/이\s*시험지\s*AI\s*변형|슬롯\s*→\s*AI\s*변형/.test(txt)) { hopTo_("slots", target, { mode: "cheer", cue: "AI 변형 준비" }, false); return; }
        if (/보관함에\s*저장/.test(txt)) { hopTo_("ribbon", target, { mode: "cheer", cue: "보관함 저장" }, false); return; }
        if (/ERP\s*시험\s*생성/.test(txt)) { hopTo_("ribbon", target, { mode: "cheer", cue: "ERP 시험 생성" }, false); return; }
        if (/학생별\s*QR\s*인쇄/.test(txt)) { hopTo_("ribbon", target, { mode: "cheer", cue: "QR 인쇄 준비" }, false); return; }
        if (/인쇄\s*\/\s*PDF/.test(txt)) { hopTo_("ribbon", target, { mode: "cheer", cue: "인쇄 준비" }, false); return; }
        if (/시험지\s*설정/.test(txt)) { hopTo_("ribbon", target, { mode: "mode", cue: "시험지 설정" }, false); return; }
        if (/AI\s*변형|일괄\s*AI\s*검수|필터\s*문항\s*→\s*WT\s*출제/.test(txt)) { hopTo_(target.closest && target.closest(".tb-catalog") ? "catalog" : "panel", target, { mode: "cheer", cue: "AI 작업 시작" }, false); return; }
        if (/교재\s*파일\s*등록/.test(txt)) { hopTo_("panel", target, { mode: "filter", cue: "교재 등록" }, false); return; }
        if (/지금\s*업데이트|자동\s*업데이트/.test(txt)) {
          hopTo_("sync", null, { mode: "working", cue: "동기화 중" }, false);
          setTimeout(function () { if (!wasOverlayVis) hopTo_("sync", null, { mode: "sync_done", cue: "동기화 확인" }, false); }, 1400);
          return;
        }
        if (target.closest && target.closest("#tbBankListWrap")) {
          hopTo_("catalog", target, { mode: "slot_add", cue: "문항 선택" }, false);
        }
      }, true);
      document.addEventListener("change", function (ev) {
        var el = ev.target;
        if (!el || !el.id) return;
        if (el.id === "tbLayoutModeSel") {
          hopTo_("ribbon", el, { mode: "filter", cue: "조건 변경" }, false);
        } else if (/^(tbCourseFilterSel|tbYearFilterSel|tbEbsRateFilterSel)$/.test(el.id)) {
          hopTo_("catalog", el, { mode: "filter", cue: "조건 변경" }, false);
        } else if (/^(libUnitFilter|libDiffFilter|libEbsRateFilter|libReviewFilter)$/.test(el.id)) {
          hopTo_("panel", el, { mode: "filter", cue: "조건 변경" }, false);
        }
      }, true);
      document.addEventListener("input", function (ev) {
        var el = ev.target;
        if (!el || (el.id !== "tbSearchInput" && el.id !== "libSearchInput")) return;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          hopTo_(el.id === "tbSearchInput" ? "catalog" : "panel", el, { mode: "search", cue: "문항 검색" }, false);
        }, 260);
      }, true);
      window.addEventListener("resize", function () {
        if (dash.offsetParent === null) return;
        var a = resolveAnchor_(curZone, lastTriggerEl);
        curX = a.x;
        curY = a.y;
        updateCueSide_(a.x, a.dashW, a.zone);
        applyPos_(curX, curY, 0);
      }, { passive: true });
      requestAnimationFrame(function () {
        hopTo_("ribbon", document.getElementById("tbViewStudent"), null, true);
        if (bankState_.mode === "idle") setBankFrame_(lastCnt > 0 ? 2 : 0);
      });
    }

    function mountTeacherTeamChatCat_() {
      var drawer = document.getElementById("sciTcDrawer");
      var tg = drawer ? drawer.querySelector(".sci-tc-title-group") : null;
      if (!drawer || !tg || tg.dataset.sciCatTc === "1") return;
      tg.dataset.sciCatTc = "1";
      var oldAv = tg.querySelector(".sci-tc-avatar");
      if (oldAv) oldAv.style.display = "none";
      var actor = document.createElement("div");
      actor.className = "sci-cat-live sci-cat-tc-actor is-work-reactive no-print";
      actor.setAttribute("aria-hidden", "true");
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-chat-mocha.webp?v=43b7bd45", 4, 0, "");
      actor.appendChild(inner);
      tg.insertBefore(actor, tg.firstChild);

      var workLoop = 0;
      var holdTimer = 0;
      var wasWorking = false;
      var wasOpen = drawer.classList.contains("open") || drawer.classList.contains("is-open") || getComputedStyle(drawer).display !== "none";
      var chatState_ = { mounted: true, frame: 0, working: false, events: 0 };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.chat = chatState_;

      function setChatFrame_(idx) {
        chatState_.frame = idx;
        setStripFrame_(inner, idx, 4);
      }
      function stopWork_() {
        if (workLoop) { clearInterval(workLoop); workLoop = 0; }
      }
      function greetOpen_() {
        if (wasWorking) return;
        chatState_.events++;
        clearTimeout(holdTimer);
        setChatFrame_(3);
        inner.style.transform = "translateY(-4px) scale(1.08, 0.92)";
        setTimeout(function () { inner.style.transform = ""; }, 200);
        holdTimer = setTimeout(function () { if (!wasWorking) setChatFrame_(0); }, 1050);
      }
      function syncChat_() {
        var dot = document.getElementById("sciTcHeadDot");
        var hdrBtn = document.getElementById("sciTcHeaderBtn");
        var openNow = drawer.classList.contains("open") || drawer.classList.contains("is-open");
        if (openNow && !wasOpen) greetOpen_();
        wasOpen = openNow;
        var working = Boolean((dot && dot.classList.contains("working")) || (hdrBtn && hdrBtn.classList.contains("is-working")));
        chatState_.working = working;
        if (working && !wasWorking) {
          chatState_.events++;
          clearTimeout(holdTimer);
          stopWork_();
          var toggle = false;
          setChatFrame_(1);
          workLoop = setInterval(function () {
            if (document.hidden) return;
            toggle = !toggle;
            setChatFrame_(toggle ? 2 : 1);
          }, 420);
        } else if (!working && wasWorking) {
          chatState_.events++;
          stopWork_();
          clearTimeout(holdTimer);
          setChatFrame_(3);
          holdTimer = setTimeout(function () { setChatFrame_(0); }, 1800);
        }
        wasWorking = working;
      }
      if (typeof MutationObserver !== "undefined") {
        try {
          var mo = new MutationObserver(syncChat_);
          var dot = document.getElementById("sciTcHeadDot");
          var hdrBtn = document.getElementById("sciTcHeaderBtn");
          mo.observe(drawer, { attributes: true, attributeFilter: ["class"] });
          if (dot) mo.observe(dot, { attributes: true, attributeFilter: ["class"] });
          if (hdrBtn) mo.observe(hdrBtn, { attributes: true, attributeFilter: ["class"] });
        } catch (_) {}
      }
      var sendBtn = document.getElementById("sciTcSendBtn");
      var inp = document.getElementById("sciTcInput");
      if (sendBtn) {
        sendBtn.addEventListener("click", function () {
          chatState_.events++;
          clearTimeout(holdTimer);
          setChatFrame_(1);
          inner.style.transform = "translateY(-3px) scale(1.06, 0.94)";
          setTimeout(function () { inner.style.transform = ""; }, 180);
          holdTimer = setTimeout(function () { if (!wasWorking) setChatFrame_(0); }, 900);
        });
      }
      if (inp) {
        inp.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" && !ev.shiftKey) {
            chatState_.events++;
            clearTimeout(holdTimer);
            setChatFrame_(1);
            holdTimer = setTimeout(function () { if (!wasWorking) setChatFrame_(0); }, 900);
          }
        });
      }
      syncChat_();
    }

    function createPageRoamer_(cfg) {
      var hostEl = cfg && cfg.hostEl;
      if (!hostEl || hostEl.dataset["sciRoam_" + cfg.key] === "1") return null;
      hostEl.dataset["sciRoam_" + cfg.key] = "1";
      hostEl.classList.add("sci-bank-roam-host");
      var actor = document.createElement("div");
      actor.className = "sci-cat-live sci-cat-roamer is-work-reactive no-print" + (cfg.extraCls ? (" " + cfg.extraCls) : "");
      actor.setAttribute("aria-hidden", "true");
      var inner = createSpriteEl_("sci-cat-sprite-inner", cfg.url, cfg.total, cfg.idleFrame || 0, "");
      actor.appendChild(inner);
      var shB = document.createElement("span");
      shB.className = "sci-cat-contact-shadow";
      actor.appendChild(shB);
      var cueEl = document.createElement("span");
      cueEl.className = "sci-cat-work-cue";
      cueEl.setAttribute("aria-hidden", "true");
      actor.appendChild(cueEl);
      hostEl.appendChild(actor);

      var bTimer = 0;
      var cueTimer = 0;
      var workLoop = 0;
      var hopRaf = 0;
      var wasOverlayVis = false;
      var flipToggle = false;
      var curX = 0;
      var curY = 0;
      var curSzOverride = 0;
      var curZone = cfg.initZone || "default";
      var lastTriggerEl = cfg.initTrigger || null;
      var st = { mounted: true, frame: cfg.idleFrame || 0, mode: "idle", zone: curZone, lastEvent: "", events: 0, hops: 0, cue: "", x: 0, y: 0 };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__[cfg.key] = st;

      function baseSz_() {
        return window.innerWidth <= 639 ? 46 : 58;
      }
      function catSz_() {
        return curSzOverride || baseSz_();
      }
      function setSize_(sz) {
        var next = sz ? Math.round(sz) : 0;
        if (next === curSzOverride) return;
        curSzOverride = next;
        if (next > 0) {
          actor.style.width = next + "px";
          actor.style.height = next + "px";
          actor.classList.add("is-roam-compact");
        } else {
          actor.style.width = "";
          actor.style.height = "";
          actor.classList.remove("is-roam-compact");
        }
      }
      function isVis_(el) {
        if (!el || !el.getBoundingClientRect) return false;
        var r = el.getBoundingClientRect();
        return r.width > 8 && r.height > 8 && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
      }
      function clampX_(cx, minX, maxX) {
        if (maxX <= minX) return (minX + maxX) * 0.5;
        return Math.max(minX, Math.min(maxX, cx));
      }
      function setFrame_(idx) {
        st.frame = idx;
        setStripFrame_(inner, idx, cfg.total);
      }
      function stopWorkLoop_() {
        if (workLoop) { clearInterval(workLoop); workLoop = 0; }
      }
      function showCue_(msg, ms) {
        if (!msg) return;
        clearTimeout(cueTimer);
        cueEl.textContent = msg;
        cueEl.classList.add("is-on");
        st.cue = msg;
        cueTimer = setTimeout(function () {
          cueEl.classList.remove("is-on");
          st.cue = "";
        }, ms || 1250);
      }
      function spawnSpark_() {
        try {
          var sp = document.createElement("span");
          sp.className = "sci-cat-spark";
          actor.appendChild(sp);
          setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 340);
        } catch (_) {}
      }
      function applyPos_(x, y, lift) {
        var sz = catSz_();
        var tx = x - sz * 0.5;
        var ty = y - sz - (lift || 0);
        actor.style.transform = "translate3d(" + tx.toFixed(1) + "px," + ty.toFixed(1) + "px,0)";
        st.x = Math.round(x);
        st.y = Math.round(y);
      }
      function setCueDir_(dir) {
        cueEl.classList.remove("is-cue-right", "is-cue-left", "is-cue-side-right");
        if (dir === "left") cueEl.classList.add("is-cue-left");
        else if (dir === "side-right") cueEl.classList.add("is-cue-side-right");
      }
      function settlePose_() {
        inner.style.transform = "";
        shB.style.transform = "";
        st.mode = "idle";
        setFrame_(cfg.idleFrame || 0);
      }
      function playLanding_(mode, cue) {
        clearTimeout(bTimer);
        var wfList = cfg.workFrames || [1, 2];
        var fJump = (cfg.jumpFrame != null) ? cfg.jumpFrame : wfList[0];
        var fCheer = (cfg.cheerFrame != null) ? cfg.cheerFrame : fJump;
        var fAlt = wfList.length > 1 ? wfList[1] : fJump;
        if (mode === "working") {
          stopWorkLoop_();
          var wi = 0;
          setFrame_(wfList[0]);
          inner.style.transform = "translateY(-3px) scale(1.04, 0.96)";
          showCue_(cue || "동기화 중", 4200);
          workLoop = setInterval(function () {
            if (document.hidden || !isLiveOk_()) return;
            wi = (wi + 1) % wfList.length;
            setFrame_(wfList[wi]);
            inner.style.transform = (wi % 2 === 0) ? "translateY(-3px)" : "translateY(-1px)";
          }, 380);
          return;
        }
        stopWorkLoop_();
        if (mode === "cheer" || mode === "sync_done") {
          setFrame_(fCheer);
          inner.style.transform = "translateY(-7px) scale(1.08, 0.92)";
          spawnSpark_();
          showCue_(cue || (mode === "sync_done" ? "완료" : "저장 완료"), 1300);
          bTimer = setTimeout(settlePose_, 1250);
        } else if (mode === "filter" || mode === "search") {
          flipToggle = !flipToggle;
          setFrame_(fJump);
          inner.style.transform = "translateY(-5px) scale(" + (flipToggle ? "-1.04" : "1.04") + ", 0.96)";
          showCue_(cue || "조건 변경", 1450);
          bTimer = setTimeout(function () {
            inner.style.transform = "";
            setFrame_(fAlt);
            bTimer = setTimeout(settlePose_, 420);
          }, 300);
        } else {
          setFrame_(fJump);
          inner.style.transform = "translateY(-6px) rotate(-3deg)";
          showCue_(cue || "이동 완료", 1650);
          bTimer = setTimeout(function () {
            inner.style.transform = "translateY(-2px) scale(1.03, 0.97)";
            setFrame_(fAlt);
            bTimer = setTimeout(settlePose_, 460);
          }, 320);
        }
      }
      function hopTo_(zone, triggerEl, opts, instant) {
        var hr = hostEl.getBoundingClientRect();
        var bsz = baseSz_();
        var pad = bsz * 0.5 + 6;
        var hostW = Math.max(hr.width, bsz + 16);
        var a = cfg.resolveAnchor(zone, triggerEl, { hostEl: hostEl, hr: hr, sz: bsz, pad: pad, hostW: hostW, isVis: isVis_, clampX: clampX_ });
        if (!a) return;
        curZone = a.zone || zone || curZone;
        lastTriggerEl = triggerEl || lastTriggerEl;
        st.zone = curZone;
        setSize_(a.size || 0);
        setCueDir_((opts && opts.cueDir) || a.cueDir || "top");
        if (instant) {
          cancelAnimationFrame(hopRaf);
          hopRaf = 0;
          curX = a.x;
          curY = a.y;
          applyPos_(curX, curY, 0);
          shB.style.transform = "";
          if (opts) playLanding_(opts.mode || "tab", opts.cue || "");
          return;
        }
        var mode = (opts && opts.mode) || "filter";
        var cue = (opts && opts.cue) || "";
        st.events++;
        st.lastEvent = mode;
        st.mode = mode;
        var sx = curX;
        var sy = curY;
        var dx = a.x - sx;
        var dy = a.y - sy;
        var dist = Math.hypot(dx, dy);
        cancelAnimationFrame(hopRaf);
        hopRaf = 0;
        if (dist <= 14 || !isLiveOk_()) {
          curX = a.x;
          curY = a.y;
          applyPos_(curX, curY, 0);
          shB.style.transform = "";
          playLanding_(mode, cue);
          return;
        }
        stopWorkLoop_();
        clearTimeout(bTimer);
        var dir = dx < -4 ? -1 : 1;
        var dur = Math.max(250, Math.min(480, 210 + dist * 0.42));
        var arc = Math.min(40, Math.max(12, dist * 0.13));
        var t0 = performance.now();
        setFrame_(cfg.jumpFrame != null ? cfg.jumpFrame : 1);
        inner.style.transform = "scaleX(" + dir + ")";
        showCue_(cue, 1300);
        function step(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / dur));
          var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          curX = sx + dx * e;
          curY = sy + dy * e;
          applyPos_(curX, curY, Math.sin(p * Math.PI) * arc);
          shB.style.transform = "scale(" + (1 - Math.sin(p * Math.PI) * 0.35).toFixed(2) + ")";
          if (p < 1) {
            hopRaf = requestAnimationFrame(step);
          } else {
            hopRaf = 0;
            var hr2 = hostEl.getBoundingClientRect();
            var bsz2 = baseSz_();
            var pad2 = bsz2 * 0.5 + 6;
            var a2 = cfg.resolveAnchor(curZone, lastTriggerEl, { hostEl: hostEl, hr: hr2, sz: bsz2, pad: pad2, hostW: Math.max(hr2.width, bsz2 + 16), isVis: isVis_, clampX: clampX_ });
            setSize_((a2 ? a2.size : a.size) || 0);
            curX = a2 ? a2.x : a.x;
            curY = a2 ? a2.y : a.y;
            applyPos_(curX, curY, 0);
            shB.style.transform = "";
            inner.style.transform = "";
            st.hops++;
            playLanding_(mode, cue);
          }
        }
        hopRaf = requestAnimationFrame(step);
      }

      function reanchorQuiet_() {
        if (hopRaf || hostEl.offsetParent === null) return;
        var hr = hostEl.getBoundingClientRect();
        var bsz = baseSz_();
        var a = cfg.resolveAnchor(curZone, lastTriggerEl, { hostEl: hostEl, hr: hr, sz: bsz, pad: bsz * 0.5 + 6, hostW: Math.max(hr.width, bsz + 16), isVis: isVis_, clampX: clampX_ });
        if (a && (Math.hypot(a.x - curX, a.y - curY) > 6 || (a.size || 0) !== curSzOverride)) {
          setSize_(a.size || 0);
          curX = a.x;
          curY = a.y;
          applyPos_(curX, curY, 0);
        }
      }

      var ov = document.getElementById("loadingOverlay") || document.getElementById("loadingHud");
      if (ov && typeof MutationObserver !== "undefined") {
        function syncOv_() {
          var vis = getComputedStyle(ov).display !== "none" && getComputedStyle(ov).visibility !== "hidden";
          if (vis && !wasOverlayVis) {
            wasOverlayVis = true;
            hopTo_(cfg.initZone || "default", lastTriggerEl, { mode: "working", cue: "동기화 중" }, false);
          } else if (!vis && wasOverlayVis) {
            wasOverlayVis = false;
            hopTo_(cfg.initZone || "default", lastTriggerEl, { mode: "sync_done", cue: "동기화 완료" }, false);
          }
        }
        try {
          new MutationObserver(syncOv_).observe(ov, { attributes: true, attributeFilter: ["style", "class"] });
        } catch (_) {}
      }
      if (typeof ResizeObserver !== "undefined") {
        try {
          new ResizeObserver(reanchorQuiet_).observe(hostEl);
        } catch (_) {}
      }
      window.addEventListener("resize", function () {
        if (hostEl.offsetParent === null) return;
        hopTo_(curZone, lastTriggerEl, null, true);
      }, { passive: true });
      requestAnimationFrame(function () {
        hopTo_(cfg.initZone || "default", cfg.initTrigger || null, null, true);
      });
      return { hop: hopTo_, state: st, actor: actor };
    }

    function mountTeacherReportCorner_() {
      if (!document.getElementById("btnPrevStu")) return;
      var host = document.getElementById("dashboard") || document.querySelector(".report-container");
      if (!host) return;
      var roamer = createPageRoamer_({
        hostEl: host,
        key: "tr_corner",
        url: "/assets/art/sci-cat-score-persian.webp?v=0dba8377",
        total: 8,
        idleFrame: 0,
        jumpFrame: 2,
        cheerFrame: 6,
        workFrames: [1, 2, 3, 5],
        initZone: "filter",
        initTrigger: document.getElementById("btnPrevStu"),
        resolveAnchor: function (zone, trg, u) {
          var fb = document.querySelector(".filter-box");
          var hdrR = document.querySelector(".dashboard-top-right");
          if (zone === "header" && hdrR && u.isVis(hdrR)) {
            var rr = hdrR.getBoundingClientRect();
            return { x: u.clampX(rr.left - u.hr.left - u.sz * 0.5 - 10, u.pad, u.hostW - u.pad), y: rr.bottom - u.hr.top + 2, zone: "header", cueDir: "left" };
          }
          if (zone === "stage" && trg && u.isVis(trg)) {
            var card = trg.closest ? (trg.closest(".comment-card, .counsel-panel, .gifted-panel, .teacher-comment-card, .overall-signal-banner") || trg) : trg;
            if (u.isVis(card) && !card.closest(".main-score-box, .tr-tree-rail")) {
              var cr = card.getBoundingClientRect();
              var tr = trg.getBoundingClientRect();
              return { x: u.clampX(tr.left - u.hr.left + tr.width * 0.5, cr.left - u.hr.left + u.pad, cr.right - u.hr.left - u.pad), y: cr.top - u.hr.top + 6, zone: "stage" };
            }
          }
          if (fb && u.isVis(fb)) {
            var fr = fb.getBoundingClientRect();
            var cx = (trg && u.isVis(trg)) ? (trg.getBoundingClientRect().left - u.hr.left + trg.getBoundingClientRect().width * 0.5) : (fr.left - u.hr.left + fr.width * 0.35);
            return { x: u.clampX(cx, fr.left - u.hr.left + u.pad, fr.right - u.hr.left - u.pad), y: fr.top - u.hr.top + 6, zone: "filter" };
          }
          return { x: u.clampX(u.hostW * 0.5, u.pad, u.hostW - u.pad), y: 120, zone: "filter" };
        }
      });
      if (!roamer) return;
      var sTmr = 0;
      document.addEventListener("click", function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest("button, a") : null;
        if (!el) return;
        var id = el.id || "";
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (id === "btnPrevStu") { roamer.hop("filter", el, { mode: "filter", cue: "이전 학생" }, false); return; }
        if (id === "btnNextStu") { roamer.hop("filter", el, { mode: "filter", cue: "다음 학생" }, false); return; }
        if (el.closest && el.closest(".filter-box")) { roamer.hop("filter", el, { mode: "filter", cue: txt.slice(0, 10) || "조건 선택" }, false); return; }
        if (el.closest && el.closest(".dashboard-top-right")) { roamer.hop("header", el, { mode: /인쇄/.test(txt) ? "cheer" : "tab", cue: /인쇄/.test(txt) ? "인쇄 준비" : txt.slice(0, 10) }, false); return; }
        if (el.closest && el.closest("#reportStage") && !el.closest(".main-score-box, .tr-tree-rail")) {
          var isSave = /저장|복사|초안|문자/.test(txt);
          roamer.hop("stage", el, { mode: isSave ? "cheer" : "mode", cue: txt.slice(0, 10) || "리포트 작업" }, false);
        }
      }, true);
      var fb = document.querySelector(".filter-box");
      if (fb) {
        fb.addEventListener("change", function (ev) {
          roamer.hop("filter", ev.target, { mode: "filter", cue: "필터 변경" }, false);
        }, true);
        fb.addEventListener("input", function (ev) {
          if (!ev.target || ev.target.tagName !== "INPUT") return;
          clearTimeout(sTmr);
          var t = ev.target;
          sTmr = setTimeout(function () { roamer.hop("filter", t, { mode: "search", cue: "학생 검색" }, false); }, 260);
        }, true);
      }
    }

    function mountTeacherRoadmapCat_() {
      var stage = document.getElementById("reportStage");
      if (!stage) return;
      var rafQueued = false;
      function scheduleSync_() {
        if (rafQueued) return;
        rafQueued = true;
        requestAnimationFrame(function () {
          rafQueued = false;
          syncTrCanvas_();
        });
      }
      function syncTrCanvas_() {
        var canvas = stage.querySelector("#trTreeCanvas") ||
          stage.querySelector(".tr-tree-rail:not(.batch-print) .tr-tree-canvas") ||
          stage.querySelector(".tr-tree-canvas");
        if (!canvas) return;
        syncRoadmapCompanionLane_(canvas, "tr_rm", true);
      }
      if (stage.dataset.sciCatTrRmObs !== "1") {
        stage.dataset.sciCatTrRmObs = "1";
        if (typeof MutationObserver !== "undefined") {
          try {
            new MutationObserver(scheduleSync_).observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
          } catch (_) {}
        }
        window.addEventListener("resize", scheduleSync_, { passive: true });
      }
      syncTrCanvas_();
    }

    function mountTeacherPivotCat_() {
      var tab0 = document.getElementById("tabSummary");
      if (!tab0 || !tab0.parentNode) return;
      var tabsBar = tab0.parentNode;
      if (tabsBar.dataset.sciCatPivot === "1") return;
      tabsBar.dataset.sciCatPivot = "1";
      var wrap = document.createElement("div");
      wrap.className = "sci-cat-pivot-wrap";
      tabsBar.parentNode.insertBefore(wrap, tabsBar);
      var lane = document.createElement("div");
      lane.className = "sci-cat-live sci-cat-pivot-lane no-print";
      wrap.appendChild(lane);
      wrap.appendChild(tabsBar);
      var actor = document.createElement("div");
      actor.className = "sci-cat-pivot-actor is-work-reactive";
      actor.setAttribute("aria-hidden", "true");
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-score-latte.webp?v=c2c5cc80", 8, 0, "");
      actor.appendChild(inner);
      var sh = document.createElement("span");
      sh.className = "sci-cat-contact-shadow";
      actor.appendChild(sh);
      lane.appendChild(actor);

      var tabs = ["tabSummary", "tabMatrix", "tabAnalysis", "tabStudent"].map(function (id) { return document.getElementById(id); }).filter(Boolean);
      var pState = { mounted: true, tabIdx: 0, frame: 0, events: 0, lastEvent: "" };
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.pivot = pState;
      var curX = 12, raf = 0, pTmr = [];
      function clearPTmr_() { pTmr.forEach(clearTimeout); pTmr = []; }
      function playPivotFrames_(list) {
        clearPTmr_();
        if (!list || !list.length) return;
        setStripFrame_(inner, list[0], 8);
        pState.frame = list[0];
        inner.style.transform = "translateY(-5px) scale(1.08, 0.92)";
        pTmr.push(setTimeout(function () { inner.style.transform = ""; }, 180));
        for (var i = 1; i < list.length; i++) {
          (function (idx, ms) {
            pTmr.push(setTimeout(function () { setStripFrame_(inner, idx, 8); pState.frame = idx; }, ms));
          })(list[i], i * 170);
        }
        pTmr.push(setTimeout(function () { setStripFrame_(inner, 0, 8); pState.frame = 0; }, list.length * 170 + 180));
      }
      function moveToTab_(idx, instant) {
        var el = tabs[idx];
        if (!el) return;
        pState.tabIdx = idx;
        var lr = lane.getBoundingClientRect();
        var tr = el.getBoundingClientRect();
        if (lr.width < 20 || tr.width < 10) return;
        var sz = window.innerWidth <= 639 ? 54 : 72;
        var endX = Math.max(4, Math.min(lr.width - sz - 4, tr.left - lr.left + tr.width * 0.5 - sz * 0.5));
        cancelAnimationFrame(raf);
        if (instant || Math.abs(endX - curX) < 6 || !isLiveOk_()) {
          curX = endX;
          actor.style.transform = "translate3d(" + curX.toFixed(1) + "px,0,0)";
          inner.style.transform = "scaleX(1)";
          if (!instant) { pState.events++; pState.lastEvent = "tab"; playPivotFrames_([2, 3, 5]); }
          return;
        }
        pState.events++; pState.lastEvent = "tab";
        var sx = curX, dx = endX - sx, dir = dx < 0 ? -1 : 1, t0 = performance.now(), dur = 420;
        function step(now) {
          var p = Math.min(1, Math.max(0, (now - t0) / dur));
          var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          curX = sx + dx * e;
          var lift = Math.sin(p * Math.PI) * 18;
          actor.style.transform = "translate3d(" + curX.toFixed(1) + "px," + (-lift).toFixed(1) + "px,0)";
          inner.style.transform = "scaleX(" + dir + ")";
          var f = Math.floor(p * 7) % 8;
          setStripFrame_(inner, f, 8);
          pState.frame = f;
          if (p < 1) raf = requestAnimationFrame(step);
          else { raf = 0; inner.style.transform = "scaleX(1)"; playPivotFrames_([2, 3, 5]); }
        }
        raf = requestAnimationFrame(step);
      }
      tabs.forEach(function (t, i) {
        t.addEventListener("pointerenter", function (ev) { if (ev.pointerType !== "touch") moveToTab_(i, false); });
        t.addEventListener("click", function () { moveToTab_(i, false); });
      });
      document.addEventListener("change", function (ev) {
        if (!ev.target || !ev.target.closest || !ev.target.closest(".filter-box, #dashboard")) return;
        pState.events++; pState.lastEvent = "filter";
        playPivotFrames_([1, 2, 3]);
      }, true);
      document.addEventListener("click", function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
        if (!b || tabs.indexOf(b) >= 0) return;
        var txt = (b.textContent || "").trim();
        if (/일괄출력|엑셀|개별파일|인쇄|새로고침/.test(txt)) {
          pState.events++; pState.lastEvent = "action";
          playPivotFrames_([6, 3, 5]);
        }
      }, true);
      window.addEventListener("resize", function () { moveToTab_(pState.tabIdx, true); }, { passive: true });
      requestAnimationFrame(function () {
        var ai = Math.max(0, tabs.findIndex(function (t) { return t.classList.contains("active"); }));
        moveToTab_(ai, true);
      });
    }

    function mountTeacherAttCorner_() {
      if (!document.querySelector(".att-hero-bar")) return;
      var host = document.getElementById("dashboard") || document.querySelector(".att-hero-bar").parentNode;
      if (!host) return;
      var roamer = createPageRoamer_({
        hostEl: host,
        key: "att_corner",
        url: "/assets/art/sci-cat-att-fold.webp?v=b047de35",
        total: 8,
        idleFrame: 0,
        jumpFrame: 2,
        cheerFrame: 6,
        workFrames: [1, 2, 4, 5],
        initZone: "tabs",
        initTrigger: document.getElementById("tabDaily"),
        resolveAnchor: function (zone, trg, u) {
          var tabsBox = document.querySelector(".att-hero-bar .view-tabs");
          var strip = document.getElementById("classQuickStrip");
          if (zone === "actions" && trg && u.isVis(trg)) {
            var card = trg.closest ? (trg.closest("#classQuickStrip, .card, .att-toolbar, .att-hw-bar") || strip || tabsBox) : (strip || tabsBox);
            if (card && u.isVis(card)) {
              var cr = card.getBoundingClientRect();
              var tr = trg.getBoundingClientRect();
              return { x: u.clampX(tr.left - u.hr.left + tr.width * 0.5, cr.left - u.hr.left + u.pad, cr.right - u.hr.left - u.pad), y: cr.top - u.hr.top + 6, zone: "actions" };
            }
          }
          if (tabsBox && u.isVis(tabsBox)) {
            var act = (trg && tabsBox.contains(trg) && u.isVis(trg)) ? trg : (tabsBox.querySelector(".vtab-btn.active") || tabsBox);
            var ar = act.getBoundingClientRect();
            var tbr = tabsBox.getBoundingClientRect();
            return { x: u.clampX(ar.left - u.hr.left + ar.width * 0.5, tbr.left - u.hr.left + u.pad, tbr.right - u.hr.left - u.pad), y: tbr.top - u.hr.top + 6, zone: "tabs", cueDir: "left" };
          }
          return { x: u.clampX(u.hostW * 0.65, u.pad, u.hostW - u.pad), y: 90, zone: "tabs", cueDir: "left" };
        }
      });
      if (!roamer) return;
      document.addEventListener("click", function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest("button, td, .att-cell") : null;
        if (!el) return;
        var id = el.id || "";
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (el.closest && el.closest(".att-hero-bar .view-tabs")) {
          var tabCue = id === "tabLive" ? "전광판 전환" : (id === "tabDaily" ? "출결 기록" : (id === "tabAbsents" ? "보강 대상 확인" : (id === "tabMatrix" ? "누적 추이 보기" : (txt.replace(/^[•·\s]+/, "").slice(0, 10) || "화면 전환"))));
          roamer.hop("tabs", el, { mode: "tab", cue: tabCue }, false);
          return;
        }
        if (el.closest && el.closest("#classQuickStrip")) {
          roamer.hop("actions", el, { mode: "filter", cue: txt.slice(0, 10) || "반 선택" }, false);
          return;
        }
        if (id === "btnWallLaunchHero" || /전원\s*출석|저장|워크북|새로고침|출석|지각|결석|보강/.test(txt)) {
          var isCheer = /저장|전원\s*출석|워크북/.test(txt);
          roamer.hop("actions", el, { mode: isCheer ? "cheer" : "filter", cue: isCheer ? (txt.slice(0, 10) || "완료") : (txt.slice(0, 8) || "출결 변경") }, false);
        }
      }, true);
    }

    function mountTeacherManageCorner_() {
      if (!document.getElementById("rosterToolbar")) return;
      var host = document.getElementById("dashboard");
      if (!host) return;
      var roamer = createPageRoamer_({
        hostEl: host,
        key: "manage_corner",
        url: "/assets/art/sci-cat-score-strawberry.webp?v=0790e36c",
        total: 8,
        idleFrame: 0,
        jumpFrame: 2,
        cheerFrame: 6,
        workFrames: [1, 2, 3, 4, 5],
        initZone: "toolbar",
        initTrigger: null,
        resolveAnchor: function (zone, trg, u) {
          var tb = document.getElementById("rosterToolbar");
          var srow = document.querySelector(".studio-btn-row");
          var card = document.querySelector(".table-card");
          if (zone === "studio" && srow && u.isVis(srow)) {
            var sr = srow.getBoundingClientRect();
            var btnEl = (trg && srow.contains(trg) && u.isVis(trg)) ? trg : srow.querySelector("button");
            var btnTop = (btnEl && u.isVis(btnEl)) ? btnEl.getBoundingClientRect().top : (sr.top + 12);
            var cx = (btnEl && u.isVis(btnEl)) ? (btnEl.getBoundingClientRect().left - u.hr.left + btnEl.getBoundingClientRect().width * 0.5) : (sr.right - u.hr.left - 36 - 12);
            return { x: u.clampX(cx, sr.left - u.hr.left + 24, sr.right - u.hr.left - 24), y: btnTop - u.hr.top + 2, zone: "studio", cueDir: "left", size: 36 };
          }
          var anchor = (tb && u.isVis(tb)) ? tb : (srow && u.isVis(srow) ? srow : card);
          if (anchor && u.isVis(anchor)) {
            var ar = anchor.getBoundingClientRect();
            var ax = (trg && u.isVis(trg)) ? (trg.getBoundingClientRect().left - u.hr.left + trg.getBoundingClientRect().width * 0.5) : (ar.right - u.hr.left - u.sz - 18);
            return { x: u.clampX(ax, ar.left - u.hr.left + u.pad, ar.right - u.hr.left - u.pad), y: ar.top - u.hr.top + 6, zone: "toolbar", cueDir: (anchor === srow ? "left" : "top") };
          }
          return { x: u.clampX(u.hostW * 0.78, u.pad, u.hostW - u.pad), y: 120, zone: "toolbar" };
        }
      });
      if (!roamer) return;
      var sTmr = 0;
      document.addEventListener("change", function (ev) {
        if (!ev.target || !ev.target.closest || !ev.target.closest("#rosterToolbar, .table-card")) return;
        roamer.hop("toolbar", ev.target, { mode: "filter", cue: "명부 필터" }, false);
      }, true);
      document.addEventListener("input", function (ev) {
        if (!ev.target || !ev.target.closest || !ev.target.closest("#rosterToolbar")) return;
        clearTimeout(sTmr);
        var t = ev.target;
        sTmr = setTimeout(function () { roamer.hop("toolbar", t, { mode: "search", cue: "학생 검색" }, false); }, 260);
      }, true);
      document.addEventListener("click", function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
        if (!b) return;
        var txt = (b.textContent || "").replace(/\s+/g, " ").trim();
        if (b.closest && b.closest(".studio-btn-row, #dashboard .header-box")) {
          var cleanTxt = txt.replace(/^[↻↺⟳+\-•·\s]+/, "").trim();
          var studioCue = /시험\s*시트|동기화/.test(cleanTxt) ? "명단 동기화" : (/과정|일정/.test(cleanTxt) ? "과정·일정 확인" : (/계열|마스터/.test(cleanTxt) ? "계열·반 설정" : (cleanTxt.slice(0, 10) || "관리 작업")));
          roamer.hop("studio", b, { mode: /저장|진급|추가|완료/.test(cleanTxt) ? "cheer" : "tab", cue: studioCue }, false);
        } else if (b.closest && b.closest("#rosterToolbar, .table-card")) {
          roamer.hop("toolbar", b, { mode: /저장|진급|추가/.test(txt) ? "cheer" : "filter", cue: txt.slice(0, 10) || "학생 관리" }, false);
        }
      }, true);
    }

    function mountTeacherNotesCorner_() {
      if (!document.getElementById("lnRailTabCreate")) return;
      var host = document.getElementById("dashboard");
      if (!host) return;
      var roamer = createPageRoamer_({
        hostEl: host,
        key: "notes_corner",
        url: "/assets/art/sci-cat-notes-calico.webp?v=65d94747",
        total: 8,
        idleFrame: 0,
        jumpFrame: 2,
        cheerFrame: 6,
        workFrames: [1, 2, 3, 6],
        initZone: "stage",
        initTrigger: document.getElementById("lnViewBtnStudent"),
        resolveAnchor: function (zone, trg, u) {
          var viewSeg = document.querySelector(".ln-view-seg");
          var railTab = document.getElementById("lnRailTabCreate");
          var railBar = railTab ? railTab.parentNode : null;
          var styleStrip = document.getElementById("lnStyleStrip");
          if (zone === "rail" && railBar && u.isVis(railBar)) {
            var rr = railBar.getBoundingClientRect();
            var rx = (trg && u.isVis(trg)) ? (trg.getBoundingClientRect().left - u.hr.left + trg.getBoundingClientRect().width * 0.5) : (rr.left - u.hr.left + rr.width * 0.35);
            return { x: u.clampX(rx, rr.left - u.hr.left + u.pad, rr.right - u.hr.left - u.pad), y: rr.top - u.hr.top + 6, zone: "rail" };
          }
          if (zone === "style" && styleStrip && u.isVis(styleStrip)) {
            var sr = styleStrip.getBoundingClientRect();
            return { x: u.clampX(sr.right - u.hr.left - u.sz * 0.5 - 10, sr.left - u.hr.left + u.pad, sr.right - u.hr.left - u.pad), y: sr.top - u.hr.top + 6, zone: "style", cueDir: "left" };
          }
          if (zone === "actions" && trg && u.isVis(trg)) {
            var ar = trg.getBoundingClientRect();
            var acts = trg.closest ? (trg.closest(".ln-stage-actions") || trg) : trg;
            var acr = acts.getBoundingClientRect();
            return { x: u.clampX(ar.left - u.hr.left + ar.width * 0.5, acr.left - u.hr.left + u.pad, acr.right - u.hr.left - u.pad), y: acr.top - u.hr.top + 6, zone: "actions" };
          }
          if (viewSeg && u.isVis(viewSeg)) {
            var vr = viewSeg.getBoundingClientRect();
            var act = (trg && viewSeg.contains(trg) && u.isVis(trg)) ? trg : (viewSeg.querySelector("button.active") || viewSeg);
            var br = act.getBoundingClientRect();
            return { x: u.clampX(br.left - u.hr.left + br.width * 0.5, vr.left - u.hr.left + u.pad, vr.right - u.hr.left - u.pad), y: vr.top - u.hr.top + 6, zone: "stage" };
          }
          return { x: u.clampX(u.hostW * 0.55, u.pad, u.hostW - u.pad), y: 120, zone: "stage" };
        }
      });
      if (!roamer) return;
      document.addEventListener("click", function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest("button, #lnDropzone") : null;
        if (!el) return;
        var id = el.id || "";
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (id === "lnRailTabCreate" || id === "lnRailTabVideo" || id === "lnRailTabList" || id === "lnDropzone" || id === "lnGenBtn" || id === "lnVidStudentBtn") {
          var isGen = (id === "lnGenBtn" || id === "lnVidStudentBtn");
          roamer.hop("rail", el, { mode: isGen ? "cheer" : "tab", cue: txt.slice(0, 10) || "교안 선택" }, false);
          return;
        }
        if (id === "lnViewBtnStudent" || id === "lnViewBtnTeacher" || id === "lnViewBtnSplit") {
          roamer.hop("stage", el, { mode: "mode", cue: txt.slice(0, 10) }, false);
          return;
        }
        if (el.hasAttribute("data-ln-font") || el.hasAttribute("data-ln-theme")) {
          roamer.hop("style", el, { mode: "filter", cue: txt.slice(0, 10), cueDir: "left" }, false);
          return;
        }
        if (id === "lnSaveBtn" || id === "lnEditToggleBtn" || /인쇄|저장|미리보기|예시/.test(txt)) {
          roamer.hop("actions", el, { mode: /저장|인쇄/.test(txt) ? "cheer" : "mode", cue: txt.slice(0, 10) }, false);
        }
      }, true);
    }

    function mountTeacherCounselCorner_() {
      if (!document.getElementById("cslViewStuBtn")) return;
      var host = document.getElementById("dashboard");
      if (!host) return;
      var roamer = createPageRoamer_({
        hostEl: host,
        key: "counsel_corner",
        url: "/assets/art/sci-cat-counsel-ragdoll.webp?v=8944ec7d",
        total: 8,
        idleFrame: 0,
        jumpFrame: 2,
        cheerFrame: 6,
        workFrames: [1, 2, 3, 6],
        initZone: "mode",
        initTrigger: document.getElementById("cslViewStuBtn"),
        resolveAnchor: function (zone, trg, u) {
          var bar = document.querySelector(".mode-switch-bar");
          var rail = document.querySelector(".rail-card");
          if (zone === "rail" && rail && u.isVis(rail)) {
            var rr = rail.getBoundingClientRect();
            return { x: u.clampX(rr.left - u.hr.left + rr.width * 0.5, rr.left - u.hr.left + u.pad, rr.right - u.hr.left - u.pad), y: rr.top - u.hr.top + 6, zone: "rail" };
          }
          if (zone === "main" && trg && u.isVis(trg)) {
            var card = trg.closest ? (trg.closest("#cslMainArea .card, #cslMainArea section, .header-actions") || trg) : trg;
            var cr = card.getBoundingClientRect();
            var tr = trg.getBoundingClientRect();
            return { x: u.clampX(tr.left - u.hr.left + tr.width * 0.5, cr.left - u.hr.left + u.pad, cr.right - u.hr.left - u.pad), y: cr.top - u.hr.top + 6, zone: "main" };
          }
          if (bar && u.isVis(bar)) {
            var br = bar.getBoundingClientRect();
            var act = (trg && bar.contains(trg) && u.isVis(trg)) ? trg : (bar.querySelector(".seg-btn.active") || bar);
            var ar = act.getBoundingClientRect();
            return { x: u.clampX(ar.left - u.hr.left + ar.width * 0.5, br.left - u.hr.left + u.pad, br.right - u.hr.left - u.pad), y: br.top - u.hr.top + 6, zone: "mode", cueDir: "side-right" };
          }
          return { x: u.clampX(u.hostW * 0.55, u.pad, u.hostW - u.pad), y: 120, zone: "mode" };
        }
      });
      if (!roamer) return;
      var sTmr = 0;
      document.addEventListener("click", function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest("button, #cslStuList .stu-item, #cslStuList > div") : null;
        if (!el) return;
        var id = el.id || "";
        var txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (id === "cslViewStuBtn" || id === "cslViewFeedBtn") {
          roamer.hop("mode", el, { mode: "tab", cue: id === "cslViewFeedBtn" ? "이력 피드 조회" : "학생별 상담" }, false);
          return;
        }
        if (el.closest && el.closest("#cslRailPills, #cslStuList")) {
          roamer.hop("rail", el, { mode: "filter", cue: txt.slice(0, 8) || "학생 선택" }, false);
          return;
        }
        if (el.closest && el.closest("#cslMainArea, .header-actions")) {
          var isCheer = /저장|복사|내보내기|인쇄/.test(txt);
          roamer.hop("main", el, { mode: isCheer ? "cheer" : "mode", cue: txt.slice(0, 10) || "상담 기록" }, false);
        }
      }, true);
      var sInp = document.getElementById("cslStuSearch");
      if (sInp) {
        sInp.addEventListener("input", function () {
          clearTimeout(sTmr);
          sTmr = setTimeout(function () { roamer.hop("rail", sInp, { mode: "search", cue: "학생 검색" }, false); }, 260);
        });
      }
      var clsSel = document.getElementById("cslClassFilter");
      if (clsSel) {
        clsSel.addEventListener("change", function () { roamer.hop("rail", clsSel, { mode: "filter", cue: "반 필터" }, false); });
      }
    }

    function mountTeacherLoadingHudCat_() {
      var card = document.querySelector("#loadingOverlay .cms-hud-card, #loadingHud .cms-hud-card");
      if (!card || card.dataset.sciCatHud === "1") return;
      card.dataset.sciCatHud = "1";
      card.classList.add("has-sci-hud-cat");
      var overlay = card.closest ? card.closest("#loadingOverlay, #loadingHud") : card.parentNode;
      var progBox = card.querySelector(".progress-container");
      var fillEl = card.querySelector("#progressFill, .progress-fill");
      var txtEl = card.querySelector("#progressText");

      if (!progBox) {
        progBox = document.createElement("div");
        progBox.className = "progress-container";
        fillEl = document.createElement("div");
        fillEl.className = "progress-fill";
        progBox.appendChild(fillEl);
        card.appendChild(progBox);
      }

      var lane = document.createElement("div");
      lane.className = "sci-cat-live sci-cat-hud-lane no-print";
      lane.setAttribute("aria-hidden", "true");

      var actor = document.createElement("span");
      actor.className = "sci-cat-hud-actor";
      var inner = createSpriteEl_("sci-cat-sprite-inner", "/assets/art/sci-cat-load-siamese.webp?v=ea578cc5", 13, 0, "");
      actor.appendChild(inner);
      var sh = document.createElement("span");
      sh.className = "sci-cat-contact-shadow";
      actor.appendChild(sh);
      lane.appendChild(actor);

      if (progBox.parentNode === card) {
        card.insertBefore(lane, progBox);
      } else {
        card.appendChild(lane);
      }
      card.classList.add("is-sci-hud-single-track");

      var curPct = 0;
      var targetPct = 0;
      var indeterminate = false;
      var stepFrame = 0;
      var lastStepTs = 0;
      var lastFrameTs = 0;
      var rafId = 0;
      var hudDiag = {
        mounted: true,
        visible: false,
        pct: 0,
        curPct: 0,
        x: 2,
        frame: 0,
        indeterminate: false,
        rafActive: false,
        trackCount: card.querySelectorAll(".progress-container").length,
        trailCount: card.querySelectorAll(".sci-cat-hud-trail, .sci-cat-hud-trail-fill").length
      };

      function isHudVisible_() {
        if (!overlay) return false;
        if (overlay.style && overlay.style.display === "none") return false;
        try {
          var cs = window.getComputedStyle(overlay);
          return cs.display !== "none" && cs.visibility !== "hidden" && parseFloat(cs.opacity || "1") > 0.01;
        } catch (_) {
          return overlay.style.display !== "none";
        }
      }
      function readProgress_() {
        var fw = fillEl && fillEl.style ? String(fillEl.style.width || "") : "";
        if (fw.indexOf("%") !== -1) {
          var p1 = parseFloat(fw.replace(/[^0-9.]/g, ""));
          if (!isNaN(p1)) return { pct: Math.max(0, Math.min(100, p1)), ind: false };
        }
        var tw = txtEl ? String(txtEl.textContent || "") : "";
        if (/[0-9]/.test(tw)) {
          var p2 = parseFloat(tw.replace(/[^0-9.]/g, ""));
          if (!isNaN(p2)) return { pct: Math.max(0, Math.min(100, p2)), ind: false };
        }
        return { pct: 0, ind: true };
      }
      function calcX_(pct) {
        var actorW = window.innerWidth <= 639 ? 38 : 44;
        var realLw = (progBox && progBox.getBoundingClientRect().width) || lane.getBoundingClientRect().width;
        var lw = realLw || Math.max(200, (card.getBoundingClientRect().width || 320) - 32);
        var minX = 2;
        var maxX = Math.max(4, lw - actorW - 2);
        var clamped = Math.max(0, Math.min(100, pct));
        var fillPx = (clamped / 100) * lw;
        var anchorOffset = actorW * 0.72;
        var x = Math.max(minX, Math.min(maxX, fillPx - anchorOffset));
        return { x: x, actorW: actorW, lw: lw, clamped: clamped };
      }
      function setActor_(x, bobY, frm, actorW, lw, pctVal) {
        var by = Number(bobY) || 0;
        actor.style.transform = "translate3d(" + x.toFixed(1) + "px," + by.toFixed(1) + "px,0)";
        setStripFrame_(inner, frm, 13);
        if (sh) {
          if (by < -0.2) {
            var sc = Math.max(0.76, 1 + by * 0.06);
            sh.style.transform = "translateX(-50%) scaleX(" + sc.toFixed(3) + ")";
          } else {
            sh.style.transform = "";
          }
        }
        var fillPct = Math.max(0, Math.min(100, Number(pctVal) || 0));
        card.style.setProperty("--sci-hud-track-w", fillPct.toFixed(2) + "%");
        hudDiag.x = Math.round(x * 10) / 10;
        hudDiag.fillPct = Math.round(fillPct * 10) / 10;
        hudDiag.frame = frm;
      }
      function stopRaf_() {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        hudDiag.rafActive = false;
      }
      function tick_(now) {
        if (!isHudVisible_()) {
          hudDiag.visible = false;
          stopRaf_();
          return;
        }
        hudDiag.visible = true;
        var pr = readProgress_();
        indeterminate = pr.ind;
        targetPct = pr.pct;
        hudDiag.pct = targetPct;
        hudDiag.indeterminate = indeterminate;

        if (isReduced_() || isPaused_() || document.hidden) {
          curPct = indeterminate ? 50 : targetPct;
          hudDiag.curPct = curPct;
          var posStatic = calcX_(curPct);
          setActor_(posStatic.x, 0, 12, posStatic.actorW, posStatic.lw, posStatic.clamped);
          stopRaf_();
          return;
        }

        var dt = lastFrameTs ? Math.min(0.12, Math.max(0.008, (now - lastFrameTs) / 1000)) : 0.016;
        lastFrameTs = now;

        if (indeterminate) {
          curPct = (curPct + dt * 36) % 98;
          if (!lastStepTs || now - lastStepTs >= 78) {
            lastStepTs = now;
            stepFrame = (stepFrame + 1) % 12;
          }
          var bobInd = -Math.abs(Math.sin((stepFrame / 6) * Math.PI)) * 2.4;
          var posInd = calcX_(curPct);
          hudDiag.curPct = Math.round(curPct * 10) / 10;
          setActor_(posInd.x, bobInd, stepFrame, posInd.actorW, posInd.lw, posInd.clamped);
          rafId = requestAnimationFrame(tick_);
          hudDiag.rafActive = true;
          return;
        }

        if (targetPct >= 99.5) {
          curPct = curPct + (100 - curPct) * Math.min(1, dt * 16);
          if (Math.abs(100 - curPct) < 0.8) {
            curPct = 100;
            var posDone = calcX_(100);
            hudDiag.curPct = 100;
            setActor_(posDone.x, 0, 12, posDone.actorW, posDone.lw, 100);
            stopRaf_();
            return;
          }
          var posFin = calcX_(curPct);
          hudDiag.curPct = Math.round(curPct * 10) / 10;
          setActor_(posFin.x, 0, stepFrame % 12, posFin.actorW, posFin.lw, posFin.clamped);
          rafId = requestAnimationFrame(tick_);
          hudDiag.rafActive = true;
          return;
        }

        if (targetPct < curPct - 18) curPct = targetPct;
        else curPct += (targetPct - curPct) * Math.min(1, dt * 8.5);
        if (!lastStepTs || now - lastStepTs >= 78) {
          lastStepTs = now;
          stepFrame = (stepFrame + 1) % 12;
        }
        var bobDet = -Math.abs(Math.sin((stepFrame / 6) * Math.PI)) * 2.4;
        var posDet = calcX_(curPct);
        hudDiag.curPct = Math.round(curPct * 10) / 10;
        setActor_(posDet.x, bobDet, stepFrame, posDet.actorW, posDet.lw, posDet.clamped);
        rafId = requestAnimationFrame(tick_);
        hudDiag.rafActive = true;
      }
      function syncHud_() {
        var vis = isHudVisible_();
        hudDiag.visible = vis;
        if (!vis) {
          stopRaf_();
          return;
        }
        var pr = readProgress_();
        indeterminate = pr.ind;
        targetPct = pr.pct;
        hudDiag.pct = targetPct;
        hudDiag.indeterminate = indeterminate;
        if (!indeterminate && targetPct < curPct - 18) curPct = targetPct;
        if (isReduced_() || isPaused_() || document.hidden) {
          curPct = indeterminate ? 50 : targetPct;
          hudDiag.curPct = curPct;
          var posS = calcX_(curPct);
          setActor_(posS.x, 0, 12, posS.actorW, posS.lw, posS.clamped);
          stopRaf_();
          return;
        }
        if (!rafId) {
          lastFrameTs = 0;
          rafId = requestAnimationFrame(tick_);
          hudDiag.rafActive = true;
        }
      }
      hudDiag.sync = syncHud_;
      window.__SCI_CAT_DIAG__ = window.__SCI_CAT_DIAG__ || {};
      window.__SCI_CAT_DIAG__.hud = hudDiag;

      if (window.MutationObserver) {
        if (overlay) {
          var moOv = new MutationObserver(syncHud_);
          moOv.observe(overlay, { attributes: true, attributeFilter: ["style", "class"] });
        }
        if (fillEl) {
          var moFill = new MutationObserver(syncHud_);
          moFill.observe(fillEl, { attributes: true, attributeFilter: ["style"] });
        }
        if (txtEl) {
          var moTxt = new MutationObserver(syncHud_);
          moTxt.observe(txtEl, { childList: true, characterData: true, subtree: true });
        }
      }
      document.addEventListener("visibilitychange", syncHud_);
      window.addEventListener("resize", function () {
        if (isHudVisible_()) {
          var posR = calcX_(curPct);
          setActor_(posR.x, 0, hudDiag.frame, posR.actorW, posR.lw, posR.clamped);
        }
      });
      syncHud_();
    }

    function ensureRoleExtras_() {
      mountTeacherAlertCat_();
      mountTeacherStudyCats_();
      mountTeacherAutoGradeCat_();
      mountTeacherBankCat_();
      mountTeacherTeamChatCat_();
      mountTeacherReportCorner_();
      mountTeacherRoadmapCat_();
      mountTeacherPivotCat_();
      mountTeacherAttCorner_();
      mountTeacherManageCorner_();
      mountTeacherNotesCorner_();
      mountTeacherCounselCorner_();
      mountTeacherLoadingHudCat_();
    }

    function bootRole_() {
      var bar = document.getElementById("sciGlobalBar");
      ensureRoleExtras_();
      if (!bar) return false;
      mountTeacherNavCat_();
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
          role: "teacher",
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
