#!/usr/bin/env node
/**
 * 임초롱Tr. 물리(cholonglim.github.io / 과학성적표) · C:\SCAN 자동감시 로컬 브릿지 데몬 v1.3.3
 *
 * - 의존성 0개 (순수 Node.js 18+ 내장 모듈만 사용 · 외부 패키지 불필요)
 * - 선생님 PC의 C:\SCAN 폴더(기본값, --dir 옵션으로 변경 가능) 및 하위 폴더(최대 3단계)의 기존·신규 스캔 파일 자동 감지
 * - 바이너리 완성도(%PDF- 1024B 탐색 / %%EOF 64KB 탐색 + 15초 안정화 폴백, JPEG/JFIF EOI, PNG IEND, WEBP) + 채점완료 SHA-256 중복 차단
 * - 로컬 포트 http://127.0.0.1:43822 에서 cholonglim.github.io/input/?tab=autograde 와 CORS 직결
 *   · /file-raw/:jobId 고속 바이너리 스트리밍(대용량 다페이지 PDF 30ms 전송) + /file/:jobId 하위호환
 *   · /alive 초경량 생존 핑 · claimToken 기반 원자적 소유권 검증(409 충돌 차단) · 사용자 중지(paused) 보류
 *   · 단말기 브라우저 새 창/새 탭 무단 팝업 기본 OFF(원천 차단 · 명시적 --auto-open 시에만 허용)
 *   · 기타 폴더 이동 파일 해시 영구 잠금 해제(재투입 시 즉시 재채점) + 확인필요/기타 폴더 목록 및 원클릭 복원 API
 *   · ~/.cms-sci-scan-watcher/watcher.log 영구 로그 기록 + /logs · /clear-hash · /requeue · /requeue-all-errors · /requeue-all-other
 * - 결과 분류:
 *     · 물리학 시험지 채점 완료(및 기존 기채점 보존) -> C:\SCAN\채점완료\<날짜_시험명_학생명>.pdf 자동 이름변경·이동
 *     · 물리학 시험지 비대상·채점불가·미지원 형식    -> C:\SCAN\기타\<원본명> 자동 이동
 *     · 3회 연속 일시/네트워크 오류                  -> C:\SCAN\확인필요\<원본명> 안전 격리
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

const VERSION = "1.3.3";
const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}
function hasFlag(flag) {
  return args.indexOf(flag) >= 0;
}

const DEFAULT_SCAN_DIR = process.platform === "win32"
  ? "C:\\SCAN"
  : path.join(os.homedir(), "SCAN");

const PORT = Number(getArg("--port", process.env.SCI_SCAN_WATCHER_PORT || "43822"));
const HOST = "127.0.0.1";
const WATCH_DIR = path.resolve(getArg("--dir", process.env.SCI_SCAN_DIR || DEFAULT_SCAN_DIR));
const PORTAL_URL = String(getArg("--url", process.env.SCI_AUTOGRADE_URL || "https://cholonglim.github.io/input/?tab=autograde&watch=1")).trim();
// v1.3.1: 선생님 단말기에서 Chrome 새 창/새 탭이 바이러스처럼 무단 팝업되는 현상을 원천 차단하기 위해 기본값 false!
const AUTO_OPEN_BROWSER = hasFlag("--auto-open") && !hasFlag("--no-auto-open");

const DIR_GRADED = path.join(WATCH_DIR, "채점완료");
const DIR_OTHER = path.join(WATCH_DIR, "기타");
const DIR_LEGACY_OTHER = path.join(WATCH_DIR, "기타(스캔)");
const DIR_ERROR = path.join(WATCH_DIR, "확인필요");
const EXCLUDED_SUBDIRS = new Set(["채점완료", "기타", "기타(스캔)", "확인필요"]);
const UNREADABLE_GRACE_MS = 90000;

const STATE_DIR = path.join(os.homedir(), ".cms-sci-scan-watcher");
const STATE_FILE = path.join(STATE_DIR, "state.json");
const PENDING_RECOVERY_FILE = path.join(STATE_DIR, "pending-recovery.json");
const LOG_FILE = path.join(STATE_DIR, "watcher.log");
const ALLOWED_EXTS = new Set([".pdf", ".jpg", ".jpeg", ".jfif", ".png", ".webp"]);
const POLL_MS = 3000;
const STABLE_MIN_MS = 4500;
const PDF_PADDED_FALLBACK_MS = 15000;
const LEASE_MS = 15 * 60 * 1000;
const MAX_SCAN_DEPTH = 3;

const recentLogs = [];

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function nowIsoKst() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

function appendLogFile(line) {
  try {
    ensureDir(STATE_DIR);
    if (fs.existsSync(LOG_FILE)) {
      const st = fs.statSync(LOG_FILE);
      if (st.size > 512 * 1024) {
        const tail = fs.readFileSync(LOG_FILE, "utf8").slice(-200 * 1024);
        fs.writeFileSync(LOG_FILE, tail, "utf8");
      }
    }
    fs.appendFileSync(LOG_FILE, line + "\n", "utf8");
  } catch (_) {}
}

function log(...parts) {
  const msg = parts.map((p) => (typeof p === "string" ? p : String(p))).join(" ");
  const line = `[${nowIsoKst()}] ${msg}`;
  recentLogs.unshift(line);
  if (recentLogs.length > 80) recentLogs.length = 80;
  try { console.log(line); } catch (_) {}
  appendLogFile(line);
}

function loadState() {
  ensureDir(STATE_DIR);
  let base = { version: 1, seenHashes: {}, pausedHashes: {}, pendingMoves: {}, history: [] };
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
      if (parsed && typeof parsed === "object") {
        parsed.seenHashes = parsed.seenHashes || {};
        parsed.pausedHashes = parsed.pausedHashes || {};
        parsed.pendingMoves = (parsed.pendingMoves && typeof parsed.pendingMoves === "object") ? parsed.pendingMoves : {};
        parsed.history = Array.isArray(parsed.history) ? parsed.history : [];
        base = parsed;
      }
    }
  } catch (e) {
    log("상태 파일 로드 경고:", e.message);
  }
  try {
    if (fs.existsSync(PENDING_RECOVERY_FILE)) {
      const recObj = JSON.parse(fs.readFileSync(PENDING_RECOVERY_FILE, "utf8"));
      if (recObj && typeof recObj === "object") {
        for (const [k, v] of Object.entries(recObj)) {
          if (v && typeof v === "object" && !base.pendingMoves[k]) {
            base.pendingMoves[k] = v;
          }
        }
      }
    }
  } catch (e) {
    log("복구 저널 로드 경고:", e.message);
  }
  return base;
}

let STATE = loadState();

function saveState() {
  ensureDir(STATE_DIR);
  if (STATE.history.length > 80) STATE.history = STATE.history.slice(0, 80);
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(STATE, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
}

function writePendingRecoveryFallback(rec) {
  if (!rec || !rec.jobId) return;
  try {
    ensureDir(STATE_DIR);
    let cur = {};
    if (fs.existsSync(PENDING_RECOVERY_FILE)) {
      try { cur = JSON.parse(fs.readFileSync(PENDING_RECOVERY_FILE, "utf8")) || {}; } catch (_) { cur = {}; }
    }
    cur[rec.jobId] = rec;
    fs.writeFileSync(PENDING_RECOVERY_FILE, JSON.stringify(cur, null, 2), "utf8");
  } catch (e) {
    log("복구 저널 보조 기록 실패:", e.message);
  }
}

function finalizePendingMoveRecord(rec) {
  if (!rec || !rec.status) return;
  const st = String(rec.status || "error");
  const isGradedFinal = (st === "graded" || st === "already_graded");
  // 오직 채점이 정상 완료(graded/already_graded)된 파일만 중복 스캔 차단 해시에 등록한다.
  // non_target(기타)·partial·error 파일은 해시 잠금하지 않아 사용자가 다시 C:\SCAN에 넣으면 즉시 재채점 가능!
  if (isGradedFinal && rec.sha256) {
    STATE.seenHashes[rec.sha256] = {
      fileName: rec.fileName || "",
      finalName: rec.finalName || rec.fileName || "",
      targetSubdir: rec.targetSubdir || "채점완료",
      status: st,
      summary: rec.summary || "",
      studentCount: Number(rec.studentCount || 0),
      processedAt: rec.ts || nowIsoKst()
    };
  }
  const dupHist = STATE.history.some((h) => h && h.jobId && rec.jobId && h.jobId === rec.jobId);
  if (!dupHist) {
    STATE.history.unshift({
      jobId: rec.jobId || "",
      ts: rec.ts || nowIsoKst(),
      status: st,
      fileName: rec.fileName || "",
      finalName: rec.finalName || rec.fileName || "",
      targetSubdir: rec.targetSubdir || "채점완료",
      sha256: rec.sha256 || "",
      summary: rec.summary || "재시작 복구 완료",
      studentCount: Number(rec.studentCount || 0),
      failedCount: Number(rec.failedCount || 0)
    });
  }
}

function recoverPendingMovesOnStartup() {
  const map = STATE.pendingMoves && typeof STATE.pendingMoves === "object" ? STATE.pendingMoves : {};
  const entries = Object.entries(map);
  if (!entries.length) return;
  let dirty = false;
  for (const [jid, rec] of entries) {
    if (!rec || typeof rec !== "object") {
      delete map[jid];
      dirty = true;
      continue;
    }
    const srcExists = Boolean(rec.src && fs.existsSync(rec.src));
    const destExists = Boolean(rec.dest && fs.existsSync(rec.dest));
    if (!srcExists && destExists) {
      finalizePendingMoveRecord(rec);
      delete map[jid];
      dirty = true;
      log(`미반영 이동 상태 자동 복구 완료: ${rec.fileName} ➔ ${rec.targetSubdir}/${rec.finalName}`);
    } else if (srcExists) {
      delete map[jid];
      dirty = true;
      log(`미완료 이동 예약 정리(원본 유지): ${rec.fileName}`);
    } else {
      delete map[jid];
      dirty = true;
      log(`이동 복구 예약 정리(원본·대상 없음): ${rec.fileName}`);
    }
  }
  if (dirty) {
    try {
      saveState();
      if (fs.existsSync(PENDING_RECOVERY_FILE)) {
        try { fs.unlinkSync(PENDING_RECOVERY_FILE); } catch (_) {}
      }
    } catch (e) {
      log("복구 상태 저장 경고:", e.message);
    }
  }
}

function isScanFileComplete(filePath, ext, stableElapsedMs = 0) {
  let fd = -1;
  try {
    const st = fs.statSync(filePath);
    if (!st || st.size < 32) return { ok: false, reason: "파일 크기 부족 (복사/스캔 시작)" };
    fd = fs.openSync(filePath, "r");
    // ISO 32000-1 PDF 표준상 %PDF- 헤더는 첫 1024바이트 내 위치 허용 (스캐너 BOM/PJL 패딩 보호)
    const headLen = Math.min(1024, st.size);
    const headBuf = Buffer.alloc(headLen);
    fs.readSync(fd, headBuf, 0, headLen, 0);

    const e = String(ext || "").toLowerCase();
    if (e === ".pdf") {
      if (headBuf.indexOf("%PDF-") < 0) return { ok: false, fatal: true, reason: "%PDF- 헤더 없음 (손상 또는 비PDF)" };
      // 스캐너별 트레일러 패딩 대응: 끝 64KB까지 %%EOF 탐색
      const tailLen = Math.min(65536, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      if (tailBuf.indexOf("%%EOF") >= 0) return { ok: true, reason: "" };
      // 일부 복합기 PDF는 64KB 초과 메타 패딩을 붙임 -> 크기·수정시각이 15초 이상 완전 고정이면 허용
      if (stableElapsedMs >= PDF_PADDED_FALLBACK_MS) {
        return { ok: true, reason: "", paddedFallback: true };
      }
      return { ok: false, reason: "%%EOF 트레일러 대기 (스캔/복사 중)" };
    }
    if (e === ".jpg" || e === ".jpeg" || e === ".jfif") {
      if (headBuf[0] !== 0xff || headBuf[1] !== 0xd8) return { ok: false, fatal: true, reason: "JPEG 헤더 불완전 (손상 파일)" };
      const tailLen = Math.min(256, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      let hasEoi = false;
      for (let i = 0; i < tailLen - 1; i++) {
        if (tailBuf[i] === 0xff && tailBuf[i + 1] === 0xd9) { hasEoi = true; break; }
      }
      if (!hasEoi && stableElapsedMs < PDF_PADDED_FALLBACK_MS) {
        return { ok: false, reason: "JPEG EOI 미완성" };
      }
      return { ok: true, reason: "" };
    }
    if (e === ".png") {
      if (headBuf[0] !== 0x89 || headBuf[1] !== 0x50 || headBuf[2] !== 0x4e || headBuf[3] !== 0x47) {
        return { ok: false, fatal: true, reason: "PNG 헤더 불완전 (손상 파일)" };
      }
      const tailLen = Math.min(256, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      if (tailBuf.indexOf("IEND") < 0 && stableElapsedMs < PDF_PADDED_FALLBACK_MS) {
        return { ok: false, reason: "PNG IEND 미완성" };
      }
      return { ok: true, reason: "" };
    }
    if (e === ".webp") {
      if (headBuf.toString("ascii", 0, 4) !== "RIFF" || headBuf.toString("ascii", 8, 12) !== "WEBP") {
        return { ok: false, fatal: true, reason: "WEBP 헤더 불완전 (손상 파일)" };
      }
      const declaredSize = headBuf.readUInt32LE(4) + 8;
      if (st.size < declaredSize) return { ok: false, reason: "WEBP 파일 크기 미완성" };
      return { ok: true, reason: "" };
    }
    return { ok: true, reason: "" };
  } catch (err) {
    return { ok: false, reason: err && err.message ? err.message : "읽기 대기" };
  } finally {
    if (fd >= 0) {
      try { fs.closeSync(fd); } catch (_) {}
    }
  }
}

function hashFileSha256Async(filePath) {
  return new Promise((resolve, reject) => {
    let stBefore;
    try {
      stBefore = fs.statSync(filePath);
    } catch (err) {
      reject(err);
      return;
    }
    const hash = crypto.createHash("sha256");
    const rs = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    rs.on("data", (chunk) => hash.update(chunk));
    rs.on("error", (err) => reject(err));
    rs.on("end", () => {
      try {
        const stAfter = fs.statSync(filePath);
        if (stAfter.size !== stBefore.size || stAfter.mtimeMs !== stBefore.mtimeMs) {
          const chErr = new Error("해싱 도중 파일 변경 감지");
          chErr.code = "EFILECHANGED";
          reject(chErr);
          return;
        }
        resolve({
          sha256: hash.digest("hex"),
          size: stAfter.size,
          mtimeMs: stAfter.mtimeMs
        });
      } catch (err) {
        reject(err);
      }
    });
  });
}

function mimeForExt(ext) {
  const e = String(ext || "").toLowerCase();
  if (e === ".pdf") return "application/pdf";
  if (e === ".png") return "image/png";
  if (e === ".webp") return "image/webp";
  return "image/jpeg";
}

function sanitizeFileBase(name) {
  return String(name || "")
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\r\n\t]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[_.\s-]+|[_.\s-]+$/g, "")
    .slice(0, 120);
}

function resolveUniqueDest(targetDir, baseName, ext) {
  ensureDir(targetDir);
  const safeBase = sanitizeFileBase(baseName) || ("물리스캔_" + Date.now());
  let candidate = path.join(targetDir, safeBase + ext);
  let seq = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(targetDir, `${safeBase}_${seq}${ext}`);
    seq++;
  }
  return candidate;
}

function moveFileSafe(src, dest) {
  ensureDir(path.dirname(dest));
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    if (err && err.code === "EXDEV") {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
    } else {
      throw err;
    }
  }
}

async function moveFileSafeWithRetry(src, dest) {
  const delaysMs = [300, 700, 1500, 2500];
  let lastErr = null;
  for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
    try {
      moveFileSafe(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = String((err && err.code) || "");
      const isLockErr = code === "EBUSY" || code === "EPERM" || code === "EACCES";
      if (!isLockErr || attempt >= delaysMs.length) {
        if (isLockErr && err && err.message && err.message.indexOf("Windows 탐색기 미리보기") === -1) {
          const wrapped = new Error("파일이 PDF 뷰어 또는 Windows 탐색기 미리보기에 열려 있어 이동 실패: " + err.message);
          wrapped.code = code;
          throw wrapped;
        }
        throw err;
      }
      await new Promise((r) => setTimeout(r, delaysMs[attempt]));
    }
  }
  throw lastErr;
}

function isIgnoredName(name) {
  if (!name) return true;
  if (name.startsWith(".") || name.startsWith("~$") || name.startsWith("._")) return true;
  const lw = name.toLowerCase();
  if (lw === "thumbs.db" || lw === "desktop.ini") return true;
  return lw.endsWith(".tmp") || lw.endsWith(".part") || lw.endsWith(".crdownload") || lw.endsWith(".download");
}

function collectWatchFiles(dir, depth, out) {
  if (depth > MAX_SCAN_DEPTH) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (_) {
    return;
  }
  for (const ent of entries) {
    if (isIgnoredName(ent.name)) continue;
    const absPath = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (depth === 0 && EXCLUDED_SUBDIRS.has(ent.name)) continue;
      collectWatchFiles(absPath, depth + 1, out);
      continue;
    }
    if (!ent.isFile()) continue;
    out.push({
      absPath,
      name: ent.name,
      relPath: path.relative(WATCH_DIR, absPath)
    });
  }
}

const stabilityMap = new Map();
const jobsMap = new Map();
const pathToJobId = new Map();
const hashingPaths = new Set();
const pendingHashQueue = [];
const MAX_CONCURRENT_HASHES = 2;
let activeHashCount = 0;
let waitingFilesSnapshot = [];
let lastActiveGraderPollAt = 0;
let lastAnyClientSeenAt = 0;
let lastAutoOpenAt = 0;

const AUTO_OPEN_GRACE_MS = 90000;
const AUTO_OPEN_COOLDOWN_MS = 180000;
const AUTO_OPEN_PER_JOB_RETRY_MS = 10 * 60 * 1000;
const AUTO_OPEN_MAX_PER_JOB = 2;
const CLAIM_HEARTBEAT_STALE_MS = 120 * 1000;
const PREP_STAGE_STUCK_MS = 6 * 60 * 1000;
const GLOBAL_STUCK_MS = 25 * 60 * 1000;

function resetJobClaim(job, opts = {}) {
  if (!job) return;
  const now = Date.now();
  const isPaused = Boolean(opts.paused);
  const delayMs = Number(opts.delayMs || 0);
  job.status = "pending";
  job.leaseUntil = 0;
  job.claimToken = "";
  job.ownerTabId = "";
  if (opts.paused !== undefined) {
    job.pausedByUser = isPaused;
    if (job.sha256) {
      STATE.pausedHashes = STATE.pausedHashes || {};
      if (isPaused) {
        STATE.pausedHashes[job.sha256] = { fileName: job.fileName, pausedAt: nowIsoKst() };
      } else {
        delete STATE.pausedHashes[job.sha256];
      }
      saveState();
    }
  }
  job.nextEligibleAt = isPaused ? 0 : (delayMs > 0 ? (now + delayMs) : 0);
}

function markGraderAlive(nowMs = Date.now()) {
  lastActiveGraderPollAt = nowMs;
  for (const j of jobsMap.values()) {
    if (j.status === "pending") {
      j.sawConnectedGrader = true;
    }
  }
}

function openAutoGradePageInBrowser(pendingList) {
  if (!AUTO_OPEN_BROWSER || !PORTAL_URL) return;
  if (getActiveJobSummary()) return;
  const now = Date.now();
  // 최근 90초 내 자동채점 탭(/input/)이 폴링·생존핑 중이면 이미 열려 있으므로 새 탭 절대 열지 않음 (크롬 60초 백그라운드 스로틀링 흡수)
  if (now - lastActiveGraderPollAt < AUTO_OPEN_GRACE_MS) return;
  // 최소 180초 전역 쿨다운
  if (now - lastAutoOpenAt < AUTO_OPEN_COOLDOWN_MS) return;

  const list = Array.isArray(pendingList) ? pendingList : getPendingJobs(false);
  const eligible = list.filter((p) => {
    const j = jobsMap.get(p.jobId);
    if (!j || j.pausedByUser) return false;
    const cnt = Number(j.autoOpenCount || 0);
    if (cnt >= AUTO_OPEN_MAX_PER_JOB) return false;
    // 최초 1회 자동 오픈 후에는 실제로 채점 탭이 연결되었다가 끊겼고(브라우저 종료 등) 10분 이상 지난 경우에만 1회 한정 복구 재오픈 허용
    if (cnt >= 1) {
      if (!j.sawConnectedGrader) return false;
      if ((now - (j.lastAutoOpenAt || 0)) < AUTO_OPEN_PER_JOB_RETRY_MS) return false;
    }
    return true;
  });
  if (!eligible.length) return;

  lastAutoOpenAt = now;
  for (const p of eligible) {
    const j = jobsMap.get(p.jobId);
    if (j) {
      j.autoOpenCount = (j.autoOpenCount || 0) + 1;
      j.lastAutoOpenAt = now;
      j.sawConnectedGrader = false;
    }
  }
  try {
    log(`자동채점 브라우저 탭 자동 실행 (대기 ${eligible.length}건): ${PORTAL_URL}`);
    if (process.platform === "win32") {
      // cmd /c start 는 URL 내 '&'(&watch=1)를 명령 구분자로 잘라먹으므로 rundll32 url.dll 사용!
      try {
        spawn("rundll32.exe", ["url.dll,FileProtocolHandler", PORTAL_URL], {
          detached: true,
          stdio: "ignore",
          windowsHide: true
        }).unref();
      } catch (_) {
        const safeUrl = PORTAL_URL.replace(/&/g, "^&");
        spawn("cmd", ["/c", "start", "", safeUrl], { detached: true, stdio: "ignore", windowsHide: true }).unref();
      }
    } else if (process.platform === "darwin") {
      spawn("open", [PORTAL_URL], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [PORTAL_URL], { detached: true, stdio: "ignore" }).unref();
    }
  } catch (e) {
    log("브라우저 자동 실행 경고:", e.message);
  }
}

function moveUnusableToOther(absPath, fItem, ext, reasonMsg) {
  if (hashingPaths.has(absPath)) return;
  hashingPaths.add(absPath);
  (async () => {
    try {
      if (!fs.existsSync(absPath)) return;
      const origBase = path.basename(fItem.name, ext) || fItem.name;
      let sha = "";
      try {
        const hRes = await hashFileSha256Async(absPath);
        sha = hRes.sha256;
      } catch (_) {}
      if (!fs.existsSync(absPath)) return;
      const dest = resolveUniqueDest(DIR_OTHER, origBase, ext);
      await moveFileSafeWithRetry(absPath, dest);
      stabilityMap.delete(absPath);
      const finalName = path.basename(dest);
      const summary = `${reasonMsg} ➔ 기타/${finalName}`;
      log(`채점 불가 자동 이동: ${fItem.relPath} (${summary})`);
      // 기타 폴더 이동 파일은 seenHashes에 영구 잠금하지 않아 사용자가 다시 넣거나 재스캔하면 정상 처리됨
      STATE.history.unshift({
        ts: nowIsoKst(),
        status: "non_target",
        fileName: fItem.name,
        finalName,
        targetSubdir: "기타",
        sha256: sha,
        summary
      });
      try { saveState(); } catch (stErr) { log("기타 이동 상태 저장 경고:", stErr.message); }
    } catch (e) {
      log(`기타 폴더 이동 오류(${fItem.relPath}):`, e.message);
    } finally {
      hashingPaths.delete(absPath);
    }
  })();
}

function cleanupEmptyLegacyOtherDir() {
  try {
    if (fs.existsSync(DIR_LEGACY_OTHER)) {
      const ents = fs.readdirSync(DIR_LEGACY_OTHER);
      if (ents.length === 0) fs.rmdirSync(DIR_LEGACY_OTHER);
    }
  } catch (_) {}
}

function scanWatchFolder() {
  try {
    ensureDir(WATCH_DIR);
    ensureDir(DIR_GRADED);
    ensureDir(DIR_OTHER);
    ensureDir(DIR_ERROR);

    const files = [];
    collectWatchFiles(WATCH_DIR, 0, files);
    const now = Date.now();
    const presentPaths = new Set();
    const waitingNow = [];

    for (const fItem of files) {
      const absPath = fItem.absPath;
      const ext = path.extname(fItem.name).toLowerCase();
      presentPaths.add(absPath);

      let st;
      try { st = fs.statSync(absPath); } catch (_) { continue; }
      if (!st || st.size <= 0) {
        const prev0 = stabilityMap.get(absPath);
        if (!prev0 || prev0.size !== 0 || prev0.mtimeMs !== st.mtimeMs) {
          stabilityMap.set(absPath, { size: 0, mtimeMs: st.mtimeMs, firstSeenAt: prev0 ? prev0.firstSeenAt : now, stableSince: now });
          waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: 0, reason: "빈 파일 (쓰기 대기)" });
        } else if (now - prev0.stableSince >= UNREADABLE_GRACE_MS) {
          moveUnusableToOther(absPath, fItem, ext, "빈 파일(0바이트)");
        } else {
          waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: 0, reason: "빈 파일 확인 중" });
        }
        continue;
      }

      if (!ALLOWED_EXTS.has(ext)) {
        const prevU = stabilityMap.get(absPath);
        if (!prevU || prevU.size !== st.size || prevU.mtimeMs !== st.mtimeMs) {
          stabilityMap.set(absPath, { size: st.size, mtimeMs: st.mtimeMs, firstSeenAt: prevU ? prevU.firstSeenAt : now, stableSince: now });
          waitingNow.push({
            fileName: fItem.name,
            relPath: fItem.relPath,
            size: st.size,
            reason: `미지원 형식(${ext || "없음"}) — 잠시 후 기타 폴더로 자동 이동`
          });
        } else if (now - prevU.stableSince >= STABLE_MIN_MS) {
          moveUnusableToOther(absPath, fItem, ext, `채점 미지원 파일 형식(${ext || "확장자 없음"})`);
        } else {
          waitingNow.push({
            fileName: fItem.name,
            relPath: fItem.relPath,
            size: st.size,
            reason: `미지원 형식(${ext || "없음"}) 기타 이동 대기`
          });
        }
        continue;
      }

      const existingId = pathToJobId.get(absPath);
      if (existingId && jobsMap.has(existingId)) {
        const job = jobsMap.get(existingId);
        if (job.status === "claimed") {
          const hbAnchor = job.updatedAt || job.claimedAt || now;
          const stageAnchor = job.stageChangedAt || job.claimedAt || now;
          const hbIdleMs = now - hbAnchor;
          const stageIdleMs = now - stageAnchor;
          // 생존 하트비트 무응답(120초 · 탭 닫힘/크래시/완전동결)과 실제 단계 정체(1단계 6분 / 전체 25분)를 분리 감시
          const hbDead = hbIdleMs > CLAIM_HEARTBEAT_STALE_MS;
          const prepStuck = Number(job.step || 1) <= 1 && stageIdleMs > PREP_STAGE_STUCK_MS;
          const globalStuck = stageIdleMs > GLOBAL_STUCK_MS;
          if ((job.leaseUntil && now > job.leaseUntil) || hbDead || prepStuck || globalStuck) {
            const reason = hbDead
              ? `탭 생존신고 무응답(${Math.round(hbIdleMs / 1000)}초)`
              : (prepStuck ? `준비 단계 정체(${Math.round(stageIdleMs / 1000)}초)` : "전체 처리 시간 초과");
            log(`작업 시간 만료로 재대기 전환(${reason}): ${job.fileName}`);
            resetJobClaim(job, { delayMs: 5000 });
          }
        }
        continue;
      }

      const prev = stabilityMap.get(absPath);
      if (!prev || prev.size !== st.size || prev.mtimeMs !== st.mtimeMs) {
        stabilityMap.set(absPath, {
          size: st.size,
          mtimeMs: st.mtimeMs,
          firstSeenAt: prev ? prev.firstSeenAt : now,
          stableSince: now
        });
        waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: st.size, reason: "스캔 파일 안정화 확인 중..." });
        continue;
      }

      const stableElapsedMs = now - prev.stableSince;
      if (stableElapsedMs < STABLE_MIN_MS) {
        waitingNow.push({
          fileName: fItem.name,
          relPath: fItem.relPath,
          size: st.size,
          reason: `스캔 완료 대기 (${Math.ceil((STABLE_MIN_MS - stableElapsedMs) / 1000)}초)`
        });
        continue;
      }

      const compChk = isScanFileComplete(absPath, ext, stableElapsedMs);
      if (!compChk.ok) {
        if (compChk.fatal && stableElapsedMs >= UNREADABLE_GRACE_MS) {
          moveUnusableToOther(absPath, fItem, ext, `채점 불가 파일(${compChk.reason})`);
        } else {
          waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: st.size, reason: compChk.reason });
        }
        continue;
      }
      if (compChk.paddedFallback) {
        log(`안정화 폴백 허용(패딩 PDF): ${fItem.relPath}`);
      }

      if (hashingPaths.has(absPath)) {
        waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: st.size, reason: "해시 계산 및 중복 확인 중" });
        continue;
      }

      enqueueAsyncHashRegistration(absPath, fItem, ext, st, now);
      waitingNow.push({ fileName: fItem.name, relPath: fItem.relPath, size: st.size, reason: "해시 계산 및 대기열 등록 중" });
    }

    waitingFilesSnapshot = waitingNow.slice(0, 20);

    for (const p of Array.from(stabilityMap.keys())) {
      if (!presentPaths.has(p) && !hashingPaths.has(p)) stabilityMap.delete(p);
    }
    for (const [p, jid] of Array.from(pathToJobId.entries())) {
      if (!presentPaths.has(p)) {
        pathToJobId.delete(p);
        jobsMap.delete(jid);
      }
    }

    // 대기 중인 파일이 있고 자동채점 페이지(/input/)가 90초 이상 미연결 상태면 파일당 1회만 안전 자동 오픈
    const pendingNow = getPendingJobs(false);
    if (pendingNow.length > 0 && !getActiveJobSummary()) {
      const oldestAge = now - Number(pendingNow[0].detectedAt || now);
      if (oldestAge >= 6000) {
        openAutoGradePageInBrowser(pendingNow);
      }
    }
  } catch (err) {
    log("폴더 스캔 오류:", err.message);
  }
}

function enqueueAsyncHashRegistration(absPath, fItem, ext, st, detectedAt) {
  if (hashingPaths.has(absPath) || pathToJobId.has(absPath)) return;
  hashingPaths.add(absPath);
  pendingHashQueue.push({ absPath, fItem, ext, st, detectedAt });
  drainHashQueue();
}

function drainHashQueue() {
  while (activeHashCount < MAX_CONCURRENT_HASHES && pendingHashQueue.length > 0) {
    const item = pendingHashQueue.shift();
    activeHashCount++;
    processAsyncHashedFile(item)
      .catch((err) => {
        log(`비동기 해싱 처리 예외(${item.fItem && item.fItem.relPath}):`, err && err.message ? err.message : String(err));
      })
      .finally(() => {
        hashingPaths.delete(item.absPath);
        activeHashCount--;
        drainHashQueue();
      });
  }
}

async function processAsyncHashedFile(item) {
  const { absPath, fItem, ext, detectedAt } = item;
  if (pathToJobId.has(absPath) || !fs.existsSync(absPath)) return;
  let hashed;
  try {
    hashed = await hashFileSha256Async(absPath);
  } catch (e) {
    log(`비동기 해시 대기(${e && e.code === "EFILECHANGED" ? "변경 감지" : "잠금"}): ${fItem.relPath} (${e.message})`);
    return;
  }
  if (pathToJobId.has(absPath) || !fs.existsSync(absPath)) return;
  const compChk = isScanFileComplete(absPath, ext, PDF_PADDED_FALLBACK_MS);
  if (!compChk.ok) return;

  const sha256 = hashed.sha256;
  if (STATE.seenHashes[sha256]) {
    const prevRec = STATE.seenHashes[sha256];
    const isPrevGraded = (prevRec && (prevRec.status === "graded" || prevRec.status === "already_graded"));
    if (!isPrevGraded) {
      // 구버전(v1.3.2 이하)이 기타(non_target)로 잠가 둔 해시는 자동 해제해 수동 재투입 시 정상 재채점 허용!
      delete STATE.seenHashes[sha256];
      try { saveState(); } catch (_) {}
      log(`기타 분류 해시 잠금 자동 해제(재채점 허용): ${fItem.relPath}`);
    } else {
      const targetDir = DIR_GRADED;
      const origBase = path.basename(fItem.name, ext);
      const dest = resolveUniqueDest(targetDir, origBase + "_중복", ext);
      try {
        moveFileSafe(absPath, dest);
        stabilityMap.delete(absPath);
        const msg = `중복 스캔 감지(기존: ${prevRec.finalName || prevRec.fileName}) ➔ ${path.basename(targetDir)}/${path.basename(dest)}`;
        log(`중복 스킵 · ${fItem.relPath}: ${msg}`);
        STATE.history.unshift({
          ts: nowIsoKst(),
          status: "duplicate_skipped",
          fileName: fItem.name,
          finalName: path.basename(dest),
          targetSubdir: path.basename(targetDir),
          sha256,
          summary: msg
        });
        try { saveState(); } catch (stErr) { log("중복 스킵 상태 저장 경고:", stErr.message); }
      } catch (mvErr) {
        log(`중복 파일 이동 오류(${fItem.relPath}):`, mvErr.message);
      }
      return;
    }
  }

  const jobId = "SCISCAN_" + Date.now().toString(36).toUpperCase() + "_" + sha256.slice(0, 6).toUpperCase();
  const job = {
    jobId,
    absPath,
    fileName: fItem.name,
    relPath: fItem.relPath,
    ext,
    mimeType: mimeForExt(ext),
    size: hashed.size,
    mtimeMs: hashed.mtimeMs,
    sha256,
    detectedAt: detectedAt || Date.now(),
    status: "pending",
    retryCount: 0,
    leaseUntil: 0,
    nextEligibleAt: 0,
    claimToken: "",
    ownerTabId: "",
    pausedByUser: Boolean(STATE.pausedHashes && STATE.pausedHashes[sha256]),
    autoOpenCount: 0,
    lastAutoOpenAt: 0,
    sawConnectedGrader: false,
    savedBatches: {},
    lastError: ""
  };
  jobsMap.set(jobId, job);
  pathToJobId.set(absPath, jobId);
  stabilityMap.delete(absPath);
  log(`새 스캔 파일 감지(대기열 등록): ${fItem.relPath} (${(hashed.size / 1024).toFixed(1)} KB, id=${jobId})`);
}

function getPendingJobs(includePaused = false) {
  const now = Date.now();
  const list = [];
  for (const j of jobsMap.values()) {
    if (j.status === "pending" && (includePaused || !j.pausedByUser) && (!j.nextEligibleAt || now >= j.nextEligibleAt)) {
      list.push({
        jobId: j.jobId,
        fileName: j.fileName,
        relPath: j.relPath || j.fileName,
        ext: j.ext,
        mimeType: j.mimeType,
        size: j.size,
        sha256: j.sha256,
        detectedAt: j.detectedAt,
        retryCount: j.retryCount,
        pausedByUser: Boolean(j.pausedByUser),
        lastError: j.lastError || ""
      });
    }
  }
  list.sort((a, b) => a.detectedAt - b.detectedAt);
  return list;
}

function getAllQueuedJobs() {
  const list = [];
  for (const j of jobsMap.values()) {
    list.push({
      jobId: j.jobId,
      fileName: j.fileName,
      relPath: j.relPath || j.fileName,
      size: j.size,
      status: j.status,
      pausedByUser: Boolean(j.pausedByUser),
      retryCount: j.retryCount || 0,
      nextEligibleAt: j.nextEligibleAt || 0,
      detectedAt: j.detectedAt || 0,
      lastError: j.lastError || ""
    });
  }
  list.sort((a, b) => a.detectedAt - b.detectedAt);
  return list;
}

function verifyClaimOwnership(job, body, opts = {}) {
  if (!job) return { ok: false, status: 404, error: "작업을 찾을 수 없습니다." };
  if (job.status !== "claimed") {
    return { ok: false, status: 409, error: "이미 해제되었거나 점유 상태가 아닌 작업입니다." };
  }
  const reqToken = String((body && body.claimToken) || "").trim();
  const requireToken = Boolean(opts && opts.requireToken);
  if (requireToken) {
    // 답안 원본 다운로드(/file-raw, /file)는 클라이언트 버전(ownerTabId 유무)과 무관하게 유효한 점유 토큰 필수!
    if (!job.claimToken || !reqToken || reqToken !== job.claimToken) {
      return { ok: false, status: 409, error: "답안 원본 접근에는 유효한 작업 점유 토큰이 필요합니다. 자동채점 웹 페이지를 새로고침(최신 버전)해 주세요." };
    }
    return { ok: true };
  }
  if (job.claimToken) {
    // v1.3.0 클라이언트(ownerTabId 존재)가 점유한 작업은 토큰 누락·불일치 모두 엄격 차단 (동일 탭 재점유 구요청 방어!)
    if (job.ownerTabId) {
      if (!reqToken || reqToken !== job.claimToken) {
        return { ok: false, status: 409, error: "작업 소유권 토큰이 만료되었거나 다른 탭으로 이전되었습니다." };
      }
      return { ok: true };
    }
    // 구버전(v1.2.0 웹) 클라이언트가 tabId 없이 점유한 경우에도 토큰을 보냈다면 일치 검증
    if (reqToken && reqToken !== job.claimToken) {
      return { ok: false, status: 409, error: "작업 소유권 토큰 불일치입니다." };
    }
  }
  return { ok: true };
}

function getActiveJobSummary() {
  for (const j of jobsMap.values()) {
    if (j.status === "claimed") {
      return {
        jobId: j.jobId,
        fileName: j.fileName,
        relPath: j.relPath || j.fileName,
        size: j.size,
        claimedAt: j.claimedAt || 0,
        updatedAt: j.updatedAt || j.claimedAt || 0,
        step: Number(j.step || 1),
        pct: Number(j.pct || 8),
        stageText: j.stageText || "물리 시험지 판별 및 채점 중..."
      };
    }
  }
  return null;
}

function listSubdirAllowedFiles(dirPath, subdirLabel) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const out = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      if (ent.name.startsWith(".") || ent.name.startsWith("~$")) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;
      const abs = path.join(dirPath, ent.name);
      let st;
      try { st = fs.statSync(abs); } catch (_) { continue; }
      if (!st || st.size <= 0) continue;
      out.push({
        fileName: ent.name,
        subdir: subdirLabel,
        size: st.size,
        mtimeMs: st.mtimeMs
      });
    }
    out.sort((a, b) => b.mtimeMs - a.mtimeMs);
    return out.slice(0, 20);
  } catch (_) {
    return [];
  }
}

function listErrorDirFiles() {
  return listSubdirAllowedFiles(DIR_ERROR, "확인필요");
}

function listOtherDirFiles() {
  return listSubdirAllowedFiles(DIR_OTHER, "기타");
}

function resolveAllowedCorsOrigin(req) {
  const origin = String((req && req.headers && req.headers.origin) || "").trim();
  if (!origin) return "";
  // 분당 물리(cholonglim.github.io) 전용 워처: 타 캠퍼스(평촌) 출처 절대 차단
  if (
    origin === "https://cholonglim.github.io" ||
    origin === "https://script.google.com" ||
    /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/i.test(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return origin;
  }
  return "";
}

function buildCorsHeaders(req, extraHeaders = {}) {
  const allowedOrigin = resolveAllowedCorsOrigin(req);
  const headers = Object.assign({
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Expose-Headers": "X-Job-Id, X-File-Name, X-Mime-Type, X-File-Size, X-Sha256",
    "Cache-Control": "no-store"
  }, extraHeaders);
  if (allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Access-Control-Allow-Private-Network"] = "true";
    headers["Vary"] = "Origin";
  }
  return headers;
}

function sendJson(res, statusCode, obj, req) {
  const body = JSON.stringify(obj);
  const headers = buildCorsHeaders(req || res._cmsReq, {
    "Content-Type": "application/json; charset=utf-8"
  });
  res.writeHead(statusCode, headers);
  res.end(body);
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    let exceeded = false;
    req.on("data", (chunk) => {
      if (exceeded) return;
      total += chunk.length;
      if (total > maxBytes) { exceeded = true; return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (exceeded) { resolve({ _tooLarge: true }); return; }
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  res._cmsReq = req;
  const rawOrigin = String((req && req.headers && req.headers.origin) || "").trim();
  const allowedOrigin = resolveAllowedCorsOrigin(req);

  if (req.method === "OPTIONS") {
    if (rawOrigin && !allowedOrigin) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: "허용되지 않은 출처(Origin)입니다." }));
      return;
    }
    const headers = buildCorsHeaders(req, { "Access-Control-Max-Age": "600" });
    res.writeHead(204, headers);
    res.end();
    return;
  }

  let urlObj;
  let pathname = "/";
  try {
    urlObj = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    pathname = urlObj.pathname;
  } catch (_) {
    urlObj = { searchParams: new URLSearchParams() };
  }
  // 브라우저 요청(Origin 헤더 존재)이 분당 물리 허용 출처 외(예: 평촌 캠퍼스·외부 사이트)에서 들어오면 서버 측에서 즉시 403 차단!
  if (rawOrigin && !allowedOrigin) {
    res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "허용되지 않은 출처(Origin)의 요청이 차단되었습니다." }));
    return;
  }
  const isPassive = urlObj.searchParams.get("passive") === "1";

  if (req.method === "GET" && (pathname === "/" || pathname === "/status")) {
    lastAnyClientSeenAt = Date.now();
    // /status 조회는 설정 모달·로그인 화면·타 페이지 상태바에서도 호출되므로 lastActiveGraderPollAt 을 갱신하지 않음!
    const pending = getPendingJobs(true);
    const allQueued = getAllQueuedJobs();
    const active = getActiveJobSummary();
    const errorFiles = listErrorDirFiles();
    const otherFiles = listOtherDirFiles();
    const pausedCount = pending.filter((j) => Boolean(j && j.pausedByUser)).length;
    sendJson(res, 200, {
      ok: true,
      service: "sci-scan-watcher",
      version: VERSION,
      capabilities: ["file-raw", "recursive-scan", "requeue", "clear-hash", "logs", "auto-sort-other", "already-graded", "alive", "claim-token", "paused-release", "error-files", "other-files"],
      host: os.hostname(),
      watchDir: WATCH_DIR,
      gradedDir: DIR_GRADED,
      otherDir: DIR_OTHER,
      errorDir: DIR_ERROR,
      logFile: LOG_FILE,
      port: PORT,
      pendingCount: pending.length,
      pausedCount,
      queuedCount: allQueued.length,
      activeJob: active,
      pendingJobs: pending.slice(0, 15),
      queuedJobs: allQueued.slice(0, 15),
      waitingFiles: waitingFilesSnapshot,
      errorFiles,
      errorCount: errorFiles.length,
      otherFiles,
      otherCount: otherFiles.length,
      graderConnected: (Date.now() - lastActiveGraderPollAt) < AUTO_OPEN_GRACE_MS,
      autoOpenBrowser: AUTO_OPEN_BROWSER,
      history: (STATE.history || []).slice(0, 30),
      serverTime: nowIsoKst()
    });
    return;
  }

  if (req.method === "GET" && pathname === "/alive") {
    lastAnyClientSeenAt = Date.now();
    if (!isPassive) markGraderAlive(lastAnyClientSeenAt);
    const active = getActiveJobSummary();
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      busy: Boolean(active),
      activeJob: active,
      pendingCount: getPendingJobs(false).length
    });
    return;
  }

  if (req.method === "GET" && pathname === "/logs") {
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      watchDir: WATCH_DIR,
      logFile: LOG_FILE,
      logs: recentLogs.slice(0, 60),
      waitingFiles: waitingFilesSnapshot,
      queuedJobs: getAllQueuedJobs()
    });
    return;
  }

  if (req.method === "GET" && pathname === "/pending") {
    lastAnyClientSeenAt = Date.now();
    if (!isPassive) markGraderAlive(lastAnyClientSeenAt);
    const isPeek = urlObj.searchParams.get("peek") === "1";
    const includePaused = urlObj.searchParams.get("includePaused") === "1";
    if (!isPeek) scanWatchFolder();
    const active = getActiveJobSummary();
    sendJson(res, 200, {
      ok: true,
      version: VERSION,
      busy: Boolean(active),
      activeJob: active,
      jobs: (active || isPeek) ? [] : getPendingJobs(includePaused),
      waitingFiles: waitingFilesSnapshot
    });
    return;
  }

  if (req.method === "POST" && pathname === "/clear-hash") {
    const body = await readJsonBody(req);
    let cleared = 0;
    if (body && body.all) {
      cleared = Object.keys(STATE.seenHashes || {}).length;
      STATE.seenHashes = {};
      STATE.pausedHashes = {};
      for (const j of jobsMap.values()) j.pausedByUser = false;
      saveState();
      log(`중복 차단 해시 및 보류 이력 전체 초기화 (${cleared}건)`);
    } else if (body && body.sha256) {
      const k = String(body.sha256).trim();
      if (STATE.seenHashes && STATE.seenHashes[k]) {
        delete STATE.seenHashes[k];
        cleared = 1;
        saveState();
        log(`중복 차단 해시 단건 해제: ${k.slice(0, 10)}...`);
      }
    }
    sendJson(res, 200, { ok: true, cleared });
    return;
  }

  if (req.method === "POST" && pathname === "/requeue") {
    const body = await readJsonBody(req);
    const subdir = String((body && body.subdir) || "").trim();
    const fileName = path.basename(String((body && body.fileName) || "").trim());
    if (!fileName || fileName === "." || fileName === "..") {
      sendJson(res, 400, { ok: false, error: "복원할 파일명이 올바르지 않습니다." });
      return;
    }
    const baseDir = subdir === "확인필요"
      ? DIR_ERROR
      : (subdir === "기타"
        ? DIR_OTHER
        : (subdir === "기타(스캔)"
          ? DIR_LEGACY_OTHER
          : (subdir === "채점완료" ? DIR_GRADED : "")));
    if (!baseDir) {
      sendJson(res, 400, { ok: false, error: "허용되지 않은 폴더입니다." });
      return;
    }
    const srcPath = path.join(baseDir, fileName);
    if (!fs.existsSync(srcPath)) {
      sendJson(res, 404, { ok: false, error: "파일을 찾을 수 없습니다: " + subdir + "/" + fileName });
      return;
    }
    try {
      const hRes = await hashFileSha256Async(srcPath);
      const h = hRes.sha256;
      let changedState = false;
      if (STATE.seenHashes && STATE.seenHashes[h]) {
        delete STATE.seenHashes[h];
        changedState = true;
      }
      if (STATE.pausedHashes && STATE.pausedHashes[h]) {
        delete STATE.pausedHashes[h];
        changedState = true;
      }
      if (changedState) saveState();
      const ext = path.extname(fileName);
      const cleanBase = path.basename(fileName, ext).replace(/_중복(_\d+)?$/i, "");
      const dest = resolveUniqueDest(WATCH_DIR, cleanBase || "requeue", ext);
      moveFileSafe(srcPath, dest);
      log(`재채점 복원: ${subdir}/${fileName} ➔ ${path.basename(dest)}`);
      scanWatchFolder();
      sendJson(res, 200, { ok: true, restoredName: path.basename(dest) });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: "복원 실패: " + e.message });
    }
    return;
  }

  if (req.method === "POST" && pathname === "/requeue-all-errors") {
    const errList = listErrorDirFiles();
    const restored = [];
    let changedState = false;
    for (const item of errList) {
      const srcPath = path.join(DIR_ERROR, item.fileName);
      if (!fs.existsSync(srcPath)) continue;
      try {
        const hRes = await hashFileSha256Async(srcPath);
        const h = hRes.sha256;
        if (STATE.seenHashes && STATE.seenHashes[h]) {
          delete STATE.seenHashes[h];
          changedState = true;
        }
        if (STATE.pausedHashes && STATE.pausedHashes[h]) {
          delete STATE.pausedHashes[h];
          changedState = true;
        }
        const ext = path.extname(item.fileName);
        const cleanBase = path.basename(item.fileName, ext).replace(/_중복(_\d+)?$/i, "");
        const dest = resolveUniqueDest(WATCH_DIR, cleanBase || "requeue", ext);
        moveFileSafe(srcPath, dest);
        restored.push(path.basename(dest));
        log(`확인필요 일괄 복원: 확인필요/${item.fileName} ➔ ${path.basename(dest)}`);
      } catch (e) {
        log(`확인필요 일괄 복원 경고(${item.fileName}):`, e.message);
      }
    }
    if (changedState) {
      try { saveState(); } catch (_) {}
    }
    scanWatchFolder();
    sendJson(res, 200, { ok: true, restoredCount: restored.length, restoredNames: restored });
    return;
  }

  if (req.method === "POST" && pathname === "/requeue-all-other") {
    const otherList = listOtherDirFiles();
    const restored = [];
    let changedState = false;
    for (const item of otherList) {
      const srcPath = path.join(DIR_OTHER, item.fileName);
      if (!fs.existsSync(srcPath)) continue;
      try {
        const hRes = await hashFileSha256Async(srcPath);
        const h = hRes.sha256;
        if (STATE.seenHashes && STATE.seenHashes[h]) {
          delete STATE.seenHashes[h];
          changedState = true;
        }
        if (STATE.pausedHashes && STATE.pausedHashes[h]) {
          delete STATE.pausedHashes[h];
          changedState = true;
        }
        const ext = path.extname(item.fileName);
        const cleanBase = path.basename(item.fileName, ext).replace(/_중복(_\d+)?$/i, "");
        const dest = resolveUniqueDest(WATCH_DIR, cleanBase || "requeue", ext);
        moveFileSafe(srcPath, dest);
        restored.push(path.basename(dest));
        log(`기타 일괄 복원: 기타/${item.fileName} ➔ ${path.basename(dest)}`);
      } catch (e) {
        log(`기타 일괄 복원 경고(${item.fileName}):`, e.message);
      }
    }
    if (changedState) {
      try { saveState(); } catch (_) {}
    }
    scanWatchFolder();
    sendJson(res, 200, { ok: true, restoredCount: restored.length, restoredNames: restored });
    return;
  }

  const claimM = pathname.match(/^\/claim\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && claimM) {
    const body = await readJsonBody(req);
    markGraderAlive();
    const job = jobsMap.get(claimM[1]);
    if (!job || !fs.existsSync(job.absPath)) {
      sendJson(res, 404, { ok: false, error: "존재하지 않는 작업입니다." });
      return;
    }
    const active = getActiveJobSummary();
    if (active && active.jobId !== job.jobId) {
      sendJson(res, 409, { ok: false, error: "다른 스캔 파일이 현재 채점 중입니다.", activeJob: active });
      return;
    }
    if (job.status !== "pending") {
      sendJson(res, 409, { ok: false, error: "이미 점유된 작업입니다." });
      return;
    }
    const isManualForce = Boolean(body && body.manualForce);
    if (job.pausedByUser && !isManualForce) {
      sendJson(res, 409, { ok: false, error: "사용자가 중지해 둔 파일입니다. [지금 채점] 버튼으로 재개해 주세요." });
      return;
    }
    job.status = "claimed";
    if (job.pausedByUser && job.sha256 && STATE.pausedHashes && STATE.pausedHashes[job.sha256]) {
      delete STATE.pausedHashes[job.sha256];
      saveState();
    }
    job.pausedByUser = false;
    job.autoOpenCount = 0;
    job.claimToken = crypto.randomBytes(12).toString("hex");
    job.ownerTabId = String((body && body.tabId) || "").trim().slice(0, 64);
    job.claimedAt = Date.now();
    job.updatedAt = job.claimedAt;
    job.stageChangedAt = job.claimedAt;
    job.leaseUntil = Date.now() + LEASE_MS;
    job.step = 1;
    job.pct = 8;
    job.stageText = "물리 시험지 스캔 판별 및 페이지 변환 중...";
    log(`작업 점유 시작: ${job.relPath || job.fileName} (${job.jobId}${job.ownerTabId ? (", tab=" + job.ownerTabId) : ""})`);
    sendJson(res, 200, {
      ok: true,
      jobId: job.jobId,
      claimToken: job.claimToken,
      fileName: job.fileName,
      size: job.size,
      mimeType: job.mimeType,
      sha256: job.sha256 || "",
      savedBatches: (job.savedBatches && typeof job.savedBatches === "object") ? job.savedBatches : {}
    });
    return;
  }

  const hbM = pathname.match(/^\/heartbeat\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && hbM) {
    const body = await readJsonBody(req);
    markGraderAlive();
    const job = jobsMap.get(hbM[1]);
    const chk = verifyClaimOwnership(job, body);
    if (!chk.ok) {
      sendJson(res, chk.status, { ok: false, error: chk.error });
      return;
    }
    const nowHb = Date.now();
    const prevStep = Number(job.step || 1);
    const prevPct = Number(job.pct || 0);
    const prevTxt = String(job.stageText || "");
    if (body && body.stageText) job.stageText = String(body.stageText).slice(0, 140);
    if (body && Number.isFinite(Number(body.step))) job.step = Math.max(1, Math.min(4, Number(body.step)));
    if (body && Number.isFinite(Number(body.pct))) job.pct = Math.max(1, Math.min(99, Math.round(Number(body.pct))));
    if (body && body.savedBatch && typeof body.savedBatch === "object") {
      const sb = body.savedBatch;
      const bKey = String(sb.batchKey !== undefined ? sb.batchKey : (sb.bIdx !== undefined ? sb.bIdx : "")).trim();
      if (bKey) {
        job.savedBatches = (job.savedBatches && typeof job.savedBatches === "object") ? job.savedBatches : {};
        job.savedBatches[bKey] = {
          batchKey: bKey,
          label: String(sb.label || "").slice(0, 40),
          examName: String(sb.examName || "").slice(0, 90),
          erp: String(sb.erp || "").slice(0, 32),
          name: String(sb.name || "").slice(0, 40),
          score100: (sb.score100 !== null && sb.score100 !== undefined && isFinite(Number(sb.score100))) ? Number(sb.score100) : null,
          savedAt: nowHb
        };
        job.stageChangedAt = nowHb;
      }
    }
    if (job.step !== prevStep || job.pct !== prevPct || job.stageText !== prevTxt) {
      job.stageChangedAt = nowHb;
    }
    job.leaseUntil = nowHb + LEASE_MS;
    job.updatedAt = nowHb;
    sendJson(res, 200, { ok: true });
    return;
  }

  const relM = pathname.match(/^\/release\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && relM) {
    const body = await readJsonBody(req);
    markGraderAlive();
    const job = jobsMap.get(relM[1]);
    const chk = verifyClaimOwnership(job, body);
    if (!chk.ok) {
      sendJson(res, chk.status, { ok: false, error: chk.error });
      return;
    }
    const isPaused = Boolean(body && body.paused);
    const delaySec = Math.min(300, Math.max(3, Number(body && body.delaySec) || 10));
    resetJobClaim(job, { paused: isPaused, delayMs: delaySec * 1000 });
    log(
      isPaused
        ? `작업 사용자 일시중지 보류([지금 채점] 클릭 전 자동 재실행 안 함): ${job.fileName}`
        : `작업 잠시 보류(${delaySec}초 후 재시도): ${job.fileName} (${(body && body.reason) || "대기"})`
    );
    sendJson(res, 200, { ok: true, paused: isPaused });
    return;
  }

  // 고속 원시 바이너리 스트리밍 전송 엔드포인트 (대용량 PDF 메인스레드 무차단 + 소유권 토큰 필수 검증)
  const rawFileM = pathname.match(/^\/file-raw\/([A-Za-z0-9_-]+)$/);
  if (req.method === "GET" && rawFileM) {
    markGraderAlive();
    const job = jobsMap.get(rawFileM[1]);
    if (!job || !fs.existsSync(job.absPath)) {
      sendJson(res, 404, { ok: false, error: "파일을 찾을 수 없습니다." });
      return;
    }
    const reqTok = String(urlObj.searchParams.get("claimToken") || "").trim();
    const ownChk = verifyClaimOwnership(job, { claimToken: reqTok }, { requireToken: true });
    if (!ownChk.ok) {
      sendJson(res, ownChk.status, { ok: false, error: ownChk.error });
      return;
    }
    try {
      const compChk = isScanFileComplete(job.absPath, job.ext, PDF_PADDED_FALLBACK_MS);
      if (!compChk.ok) {
        resetJobClaim(job, { delayMs: 5000 });
        log(`바이너리 전송 보류(${compChk.reason}): ${job.fileName}`);
        sendJson(res, 409, { ok: false, error: "파일 쓰기 진행 중: " + compChk.reason });
        return;
      }
      const stNow = fs.statSync(job.absPath);
      if (!job.sha256 || stNow.size !== job.size || stNow.mtimeMs !== job.mtimeMs) {
        const hRes = await hashFileSha256Async(job.absPath);
        const reChk = verifyClaimOwnership(jobsMap.get(rawFileM[1]), { claimToken: reqTok }, { requireToken: true });
        if (!reChk.ok) {
          sendJson(res, reChk.status, { ok: false, error: reChk.error });
          return;
        }
        job.size = hRes.size;
        job.mtimeMs = hRes.mtimeMs;
        job.sha256 = hRes.sha256;
      }
      const stStream = fs.statSync(job.absPath);
      job.updatedAt = Date.now();
      const headers = buildCorsHeaders(req, {
        "Content-Type": job.mimeType || "application/octet-stream",
        "Content-Length": String(stStream.size),
        "X-Job-Id": job.jobId,
        "X-File-Name": encodeURIComponent(job.fileName),
        "X-Mime-Type": job.mimeType || "application/pdf",
        "X-File-Size": String(stStream.size),
        "X-Sha256": job.sha256
      });
      res.writeHead(200, headers);
      const rs = fs.createReadStream(job.absPath);
      rs.on("error", (err) => {
        log(`바이너리 스트림 오류(${job.fileName}):`, err.message);
        try { if (!res.writableEnded) res.destroy(err); } catch (_) {}
      });
      rs.pipe(res);
    } catch (e) {
      if (e && e.code === "EFILECHANGED") {
        resetJobClaim(job, { delayMs: 5000 });
        sendJson(res, 409, { ok: false, error: "파일 변경 감지 — 잠시 후 다시 전송합니다." });
        return;
      }
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  const fileM = pathname.match(/^\/file\/([A-Za-z0-9_-]+)$/);
  if (req.method === "GET" && fileM) {
    markGraderAlive();
    const job = jobsMap.get(fileM[1]);
    if (!job || !fs.existsSync(job.absPath)) {
      sendJson(res, 404, { ok: false, error: "파일을 찾을 수 없습니다." });
      return;
    }
    const reqTok = String(urlObj.searchParams.get("claimToken") || "").trim();
    const ownChk = verifyClaimOwnership(job, { claimToken: reqTok }, { requireToken: true });
    if (!ownChk.ok) {
      sendJson(res, ownChk.status, { ok: false, error: ownChk.error });
      return;
    }
    try {
      const compChk = isScanFileComplete(job.absPath, job.ext, PDF_PADDED_FALLBACK_MS);
      if (!compChk.ok) {
        resetJobClaim(job, { delayMs: 5000 });
        log(`파일 전송 보류(${compChk.reason}): ${job.fileName}`);
        sendJson(res, 409, { ok: false, error: "파일 쓰기 진행 중: " + compChk.reason });
        return;
      }
      const stNow = fs.statSync(job.absPath);
      if (!job.sha256 || stNow.size !== job.size || stNow.mtimeMs !== job.mtimeMs) {
        const hRes = await hashFileSha256Async(job.absPath);
        const reChk = verifyClaimOwnership(jobsMap.get(fileM[1]), { claimToken: reqTok }, { requireToken: true });
        if (!reChk.ok) {
          sendJson(res, reChk.status, { ok: false, error: reChk.error });
          return;
        }
        job.size = hRes.size;
        job.mtimeMs = hRes.mtimeMs;
        job.sha256 = hRes.sha256;
      }
      const buf = await fs.promises.readFile(job.absPath);
      job.updatedAt = Date.now();
      sendJson(res, 200, {
        ok: true,
        jobId: job.jobId,
        fileName: job.fileName,
        mimeType: job.mimeType,
        size: buf.length,
        base64: buf.toString("base64")
      });
    } catch (e) {
      if (e && e.code === "EFILECHANGED") {
        resetJobClaim(job, { delayMs: 5000 });
        sendJson(res, 409, { ok: false, error: "파일 변경 감지 — 잠시 후 다시 전송합니다." });
        return;
      }
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  const compM = pathname.match(/^\/complete\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && compM) {
    const body = await readJsonBody(req);
    markGraderAlive();
    const job = jobsMap.get(compM[1]);
    const chk = verifyClaimOwnership(job, body);
    if (!chk.ok) {
      sendJson(res, chk.status, { ok: false, error: chk.error });
      return;
    }
    const st = String((body && body.status) || "error");
    const summary = String((body && body.summary) || "").slice(0, 300);

    if (st === "error") {
      job.retryCount = (job.retryCount || 0) + 1;
      job.lastError = summary || "알 수 없는 오류";
      if (job.retryCount < 3) {
        resetJobClaim(job, { delayMs: 25000 });
        log(`처리 실패 (${job.retryCount}/3 · 25초 후 재시도): ${job.fileName} — ${job.lastError}`);
        sendJson(res, 200, { ok: true, retried: true, retryCount: job.retryCount });
        return;
      }
      if (!fs.existsSync(job.absPath)) {
        jobsMap.delete(job.jobId);
        pathToJobId.delete(job.absPath);
        log(`3회 실패 정리 실패(원본 없음): ${job.fileName}`);
        sendJson(res, 409, { ok: false, missingSource: true, error: "원본 스캔 파일을 찾을 수 없어 확인필요 폴더로 이동하지 못했습니다." });
        return;
      }
      const origBase = path.basename(job.fileName, job.ext);
      const dest = resolveUniqueDest(DIR_ERROR, origBase, job.ext);
      const movedTo = path.basename(dest);
      const moveRec = {
        jobId: job.jobId,
        src: job.absPath,
        dest,
        fileName: job.fileName,
        finalName: movedTo,
        targetSubdir: "확인필요",
        status: "error",
        sha256: job.sha256 || "",
        summary: job.lastError,
        studentCount: 0,
        failedCount: 0,
        ts: nowIsoKst()
      };
      STATE.pendingMoves = STATE.pendingMoves || {};
      STATE.pendingMoves[job.jobId] = moveRec;
      try {
        saveState();
      } catch (preErr) {
        delete STATE.pendingMoves[job.jobId];
        log(`확인필요 사전 상태 저장 실패(${job.fileName}):`, preErr.message);
        sendJson(res, 500, { ok: false, moved: false, stateSaveFailed: true, error: "상태 저장 실패(원본 유지): " + preErr.message });
        return;
      }
      try {
        await moveFileSafeWithRetry(job.absPath, dest);
      } catch (mvErr) {
        delete STATE.pendingMoves[job.jobId];
        try { saveState(); } catch (_) {}
        log("확인필요 이동 오류:", mvErr.message);
        sendJson(res, 500, { ok: false, moved: false, error: "확인필요 이동 실패: " + mvErr.message });
        return;
      }
      finalizePendingMoveRecord(moveRec);
      delete STATE.pendingMoves[job.jobId];
      jobsMap.delete(job.jobId);
      pathToJobId.delete(job.absPath);
      try {
        saveState();
      } catch (postErr) {
        STATE.pendingMoves[job.jobId] = moveRec;
        writePendingRecoveryFallback(moveRec);
        log(`확인필요 이동 후 상태 저장 실패(${job.fileName}):`, postErr.message);
        sendJson(res, 500, { ok: false, moved: true, stateSaveFailed: true, movedTo, targetSubdir: "확인필요", error: "파일은 확인필요 폴더로 이동되었으나 상태 파일 저장에 실패했습니다: " + postErr.message });
        return;
      }
      log(`3회 실패 ➔ 확인필요/${movedTo}: ${job.lastError}`);
      sendJson(res, 200, { ok: true, movedTo, targetSubdir: "확인필요" });
      return;
    }

    const isPartial = st === "partial";
    const isGraded = (st === "graded" || st === "already_graded" || isPartial);
    const targetDir = isPartial ? DIR_ERROR : (isGraded ? DIR_GRADED : DIR_OTHER);
    const subdirName = isPartial ? "확인필요" : (isGraded ? "채점완료" : "기타");
    const origBase = path.basename(job.fileName, job.ext);
    const desiredBase = (isGraded && body && body.suggestedName)
      ? sanitizeFileBase(body.suggestedName)
      : origBase;
    const summaryText = summary || (isPartial ? "일부 학생 미완료 ➔ 확인필요 보관 ([다시 채점] 가능)" : (st === "already_graded" ? "기존 채점 시험지 확인 · 채점완료 폴더 이동" : (isGraded ? "물리학 자동채점·첨삭지 저장 완료" : "채점 불가·물리 시험지 비대상 ➔ 기타 이동")));

    if (!fs.existsSync(job.absPath)) {
      const priorRec = STATE.pendingMoves && STATE.pendingMoves[job.jobId];
      if (priorRec && priorRec.dest && fs.existsSync(priorRec.dest)) {
        finalizePendingMoveRecord(priorRec);
        delete STATE.pendingMoves[job.jobId];
        jobsMap.delete(job.jobId);
        pathToJobId.delete(job.absPath);
        try { saveState(); } catch (_) {}
        sendJson(res, 200, { ok: true, recovered: true, targetSubdir: priorRec.targetSubdir, finalName: priorRec.finalName });
        return;
      }
      jobsMap.delete(job.jobId);
      pathToJobId.delete(job.absPath);
      log(`완료 처리 중단(원본 스캔 파일 없음): ${job.fileName}`);
      sendJson(res, 409, { ok: false, missingSource: true, error: "원본 스캔 파일을 찾을 수 없어 폴더 이동을 완료하지 못했습니다." });
      return;
    }

    const dest = resolveUniqueDest(targetDir, desiredBase || origBase, job.ext);
    const finalName = path.basename(dest);
    const moveRec = {
      jobId: job.jobId,
      src: job.absPath,
      dest,
      fileName: job.fileName,
      finalName,
      targetSubdir: subdirName,
      status: st,
      sha256: job.sha256 || "",
      summary: summaryText,
      studentCount: Number((body && body.studentCount) || 0),
      failedCount: Number((body && body.failedCount) || 0),
      ts: nowIsoKst()
    };

    STATE.pendingMoves = STATE.pendingMoves || {};
    STATE.pendingMoves[job.jobId] = moveRec;
    try {
      saveState();
    } catch (preErr) {
      delete STATE.pendingMoves[job.jobId];
      log(`이동 전 복구 상태 저장 실패(${job.fileName}):`, preErr.message);
      sendJson(res, 500, { ok: false, moved: false, stateSaveFailed: true, error: "이동 전 상태 저장 실패(원본 유지): " + preErr.message });
      return;
    }

    try {
      await moveFileSafeWithRetry(job.absPath, dest);
    } catch (mvErr) {
      delete STATE.pendingMoves[job.jobId];
      try { saveState(); } catch (_) {}
      log(`파일 이동 오류(${job.fileName}):`, mvErr.message);
      sendJson(res, 500, { ok: false, moved: false, error: "파일 이동 실패: " + mvErr.message });
      return;
    }

    // 이동 직후 즉시 메모리 큐에서 제거하여 파일 정리 후 동일 파일 자동 재채점 원천 차단!
    // 부분 실패(partial)는 전체 완료 해시로 잠그지 않아 새로고침 후 [다시 채점] 또는 재스캔으로 미완료 학생 복구 가능!
    finalizePendingMoveRecord(moveRec);
    delete STATE.pendingMoves[job.jobId];
    jobsMap.delete(job.jobId);
    pathToJobId.delete(job.absPath);

    try {
      saveState();
    } catch (postErr) {
      STATE.pendingMoves[job.jobId] = moveRec;
      writePendingRecoveryFallback(moveRec);
      log(`파일 이동 후 상태 저장 실패(${job.fileName} ➔ ${subdirName}/${finalName}):`, postErr.message);
      sendJson(res, 500, {
        ok: false,
        moved: true,
        stateSaveFailed: true,
        targetSubdir: subdirName,
        finalName,
        error: "파일 이동은 완료되었으나 상태 파일 저장에 실패했습니다(재시작 시 자동 복구): " + postErr.message
      });
      return;
    }

    log(`${st === "already_graded" ? "기채점 시험지 정리" : (isGraded ? "물리 채점·이동 완료" : "채점 불가 기타 분류")}: ${job.fileName} ➔ ${subdirName}/${finalName} (${summaryText})`);
    sendJson(res, 200, { ok: true, targetSubdir: subdirName, finalName });
    return;
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    log(`포트 ${PORT}에서 이미 물리 스캔 감시 워처가 실행 중입니다.`);
    process.exit(0);
  }
  log("서버 오류:", err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  cleanupEmptyLegacyOtherDir();
  recoverPendingMovesOnStartup();
  log(`임초롱Tr. 물리 C:\\SCAN 스캔 폴더 자동감시 데몬 시작 (v${VERSION})`);
  log(`  · 감시 폴더  : ${WATCH_DIR} (기존 예전 파일 및 하위 폴더 최대 ${MAX_SCAN_DEPTH}단계 포함)`);
  log(`  · 분류 폴더  : 채점가능 ➔ ${DIR_GRADED} | 채점불가 ➔ ${DIR_OTHER}`);
  log(`  · 로컬 브릿지: http://${HOST}:${PORT}`);
  log(`  · 자동채점 웹: ${PORTAL_URL}`);
  log(`  · 상태/로그  : ${STATE_FILE} / ${LOG_FILE}`);
  scanWatchFolder();
  setInterval(scanWatchFolder, POLL_MS);
});
