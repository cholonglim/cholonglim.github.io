#!/usr/bin/env node
/**
 * 임초롱Tr. 물리(cholonglim.github.io / 과학성적표) · C:\SCAN 자동감시 로컬 브릿지 데몬 v1.0.0
 *
 * - 의존성 0개 (순수 Node.js 18+ 내장 모듈만 사용 · 외부 패키지 불필요)
 * - 다른 선생님 PC의 C:\SCAN 폴더(기본값, --dir 옵션으로 변경 가능)에 들어오는 PDF/이미지 스캔 파일 자동 감지
 * - 바이너리 완성도(%PDF-/%%EOF, JPEG EOI, PNG IEND, WEBP 크기) + 5초 안정화 + SHA-256 중복 차단
 * - 로컬 포트 http://127.0.0.1:43822 에서 cholonglim.github.io/input/?tab=autograde 와 CORS 직결
 *   (선생님 PC에 별도 크롬 확장·Gemini 로그인 불필요! 채점은 원장님 PC 브릿지 릴레이 -> 하이드로젠 미디움으로 자동 수행)
 * - 결과 분류:
 *     · 물리학 시험지 채점 완료 -> C:\SCAN\채점완료\<날짜_시험명_학생명>.pdf 자동 이름변경·이동
 *     · 물리학 시험지 비대상     -> C:\SCAN\기타(스캔)\<원본명> 자동 이동
 *     · 3회 연속 오류           -> C:\SCAN\확인필요\<원본명> 안전 격리
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn } from "node:child_process";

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
const AUTO_OPEN_BROWSER = !hasFlag("--no-auto-open");

const DIR_GRADED = path.join(WATCH_DIR, "채점완료");
const DIR_OTHER = path.join(WATCH_DIR, "기타(스캔)");
const DIR_ERROR = path.join(WATCH_DIR, "확인필요");

const STATE_DIR = path.join(os.homedir(), ".cms-sci-scan-watcher");
const STATE_FILE = path.join(STATE_DIR, "state.json");
const ALLOWED_EXTS = new Set([".pdf", ".jpg", ".jpeg", ".png", ".webp"]);
const POLL_MS = 3000;
const STABLE_MIN_MS = 5000;
const LEASE_MS = 15 * 60 * 1000;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function nowIsoKst() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

function log(...parts) {
  console.log(`[${nowIsoKst()}]`, ...parts);
}

function loadState() {
  ensureDir(STATE_DIR);
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
      if (parsed && typeof parsed === "object") {
        parsed.seenHashes = parsed.seenHashes || {};
        parsed.history = Array.isArray(parsed.history) ? parsed.history : [];
        return parsed;
      }
    }
  } catch (e) {
    log("상태 파일 로드 경고:", e.message);
  }
  return { version: 1, seenHashes: {}, history: [] };
}

let STATE = loadState();

function saveState() {
  ensureDir(STATE_DIR);
  if (STATE.history.length > 80) STATE.history = STATE.history.slice(0, 80);
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(STATE, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
}

function isScanFileComplete(filePath, ext) {
  let fd = -1;
  try {
    const st = fs.statSync(filePath);
    if (!st || st.size < 32) return { ok: false, reason: "파일 크기 부족" };
    fd = fs.openSync(filePath, "r");
    const headLen = Math.min(32, st.size);
    const headBuf = Buffer.alloc(headLen);
    fs.readSync(fd, headBuf, 0, headLen, 0);

    const e = String(ext || "").toLowerCase();
    if (e === ".pdf") {
      if (headBuf.indexOf("%PDF-") < 0) return { ok: false, reason: "%PDF- 헤더 없음" };
      const tailLen = Math.min(4096, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      if (tailBuf.indexOf("%%EOF") < 0) return { ok: false, reason: "%%EOF 트레일러 미완성 (스캔/복사 중)" };
      return { ok: true, reason: "" };
    }
    if (e === ".jpg" || e === ".jpeg") {
      if (headBuf[0] !== 0xff || headBuf[1] !== 0xd8) return { ok: false, reason: "JPEG 헤더 불완전" };
      const tailLen = Math.min(64, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      let hasEoi = false;
      for (let i = 0; i < tailLen - 1; i++) {
        if (tailBuf[i] === 0xff && tailBuf[i + 1] === 0xd9) { hasEoi = true; break; }
      }
      if (!hasEoi) return { ok: false, reason: "JPEG EOI 미완성" };
      return { ok: true, reason: "" };
    }
    if (e === ".png") {
      if (headBuf[0] !== 0x89 || headBuf[1] !== 0x50 || headBuf[2] !== 0x4e || headBuf[3] !== 0x47) {
        return { ok: false, reason: "PNG 헤더 불완전" };
      }
      const tailLen = Math.min(64, st.size);
      const tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
      if (tailBuf.indexOf("IEND") < 0) return { ok: false, reason: "PNG IEND 미완성" };
      return { ok: true, reason: "" };
    }
    if (e === ".webp") {
      if (headBuf.toString("ascii", 0, 4) !== "RIFF" || headBuf.toString("ascii", 8, 12) !== "WEBP") {
        return { ok: false, reason: "WEBP 헤더 불완전" };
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

function hashFileSha256(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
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

function isIgnoredName(name) {
  if (!name) return true;
  if (name.startsWith(".") || name.startsWith("~$") || name.startsWith("._")) return true;
  const lw = name.toLowerCase();
  return lw.endsWith(".tmp") || lw.endsWith(".part") || lw.endsWith(".crdownload") || lw.endsWith(".download");
}

const stabilityMap = new Map();
const jobsMap = new Map();
const pathToJobId = new Map();
let lastClientPollAt = 0;
let lastAutoOpenAt = 0;

function openAutoGradePageInBrowser() {
  if (!AUTO_OPEN_BROWSER || !PORTAL_URL) return;
  const now = Date.now();
  // 최근 12초 내 브라우저가 폴링 중이면 이미 열려 있으므로 새 탭 열지 않음
  if (now - lastClientPollAt < 12000) return;
  // 최소 90초 쿨다운
  if (now - lastAutoOpenAt < 90000) return;
  lastAutoOpenAt = now;
  try {
    log(`🌐 자동채점 브라우저 탭 자동 실행: ${PORTAL_URL}`);
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", PORTAL_URL], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [PORTAL_URL], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [PORTAL_URL], { detached: true, stdio: "ignore" }).unref();
    }
  } catch (e) {
    log("브라우저 자동 실행 경고:", e.message);
  }
}

function scanWatchFolder() {
  try {
    ensureDir(WATCH_DIR);
    ensureDir(DIR_GRADED);
    ensureDir(DIR_OTHER);

    const entries = fs.readdirSync(WATCH_DIR, { withFileTypes: true });
    const now = Date.now();
    const presentPaths = new Set();

    for (const ent of entries) {
      if (!ent.isFile()) continue;
      if (isIgnoredName(ent.name)) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ALLOWED_EXTS.has(ext)) continue;

      const absPath = path.join(WATCH_DIR, ent.name);
      presentPaths.add(absPath);

      let st;
      try { st = fs.statSync(absPath); } catch (_) { continue; }
      if (!st || st.size <= 0) continue;

      const existingId = pathToJobId.get(absPath);
      if (existingId && jobsMap.has(existingId)) {
        const job = jobsMap.get(existingId);
        if (job.status === "claimed") {
          const stageAnchor = job.stageChangedAt || job.claimedAt || now;
          const stageIdleMs = now - stageAnchor;
          const prepStuck = Number(job.step || 1) <= 1 && stageIdleMs > 120 * 1000;
          const globalStuck = stageIdleMs > 15 * 60 * 1000;
          if ((job.leaseUntil && now > job.leaseUntil) || prepStuck || globalStuck) {
            log(`⚠️ 작업 시간 만료로 재대기 전환: ${job.fileName}`);
            job.status = "pending";
            job.leaseUntil = 0;
            job.nextEligibleAt = now + 8000;
          }
        }
        continue;
      }

      const compChk = isScanFileComplete(absPath, ext);
      if (!compChk.ok) {
        stabilityMap.set(absPath, {
          size: st.size,
          mtimeMs: st.mtimeMs,
          firstSeenAt: (stabilityMap.get(absPath) && stabilityMap.get(absPath).firstSeenAt) || now,
          stableSince: now
        });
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
        continue;
      }
      if (now - prev.stableSince < STABLE_MIN_MS) continue;

      let sha256 = "";
      try {
        sha256 = hashFileSha256(absPath);
      } catch (e) {
        log(`읽기 대기(잠금 중): ${ent.name} (${e.message})`);
        continue;
      }

      if (STATE.seenHashes[sha256]) {
        const prevRec = STATE.seenHashes[sha256];
        const targetDir = prevRec.status === "graded" ? DIR_GRADED : DIR_OTHER;
        const origBase = path.basename(ent.name, ext);
        const dest = resolveUniqueDest(targetDir, origBase + "_중복", ext);
        try {
          moveFileSafe(absPath, dest);
          stabilityMap.delete(absPath);
          const msg = `중복 스캔 감지(기존: ${prevRec.finalName || prevRec.fileName}) ➔ ${path.basename(targetDir)}/${path.basename(dest)}`;
          log(`♻️ ${ent.name}: ${msg}`);
          STATE.history.unshift({
            ts: nowIsoKst(),
            status: "duplicate_skipped",
            fileName: ent.name,
            finalName: path.basename(dest),
            targetSubdir: path.basename(targetDir),
            summary: msg
          });
          saveState();
        } catch (mvErr) {
          log(`중복 파일 이동 오류(${ent.name}):`, mvErr.message);
        }
        continue;
      }

      const jobId = "SCISCAN_" + Date.now().toString(36).toUpperCase() + "_" + sha256.slice(0, 6).toUpperCase();
      const job = {
        jobId,
        absPath,
        fileName: ent.name,
        ext,
        mimeType: mimeForExt(ext),
        size: st.size,
        mtimeMs: st.mtimeMs,
        sha256,
        detectedAt: now,
        status: "pending",
        retryCount: 0,
        leaseUntil: 0,
        nextEligibleAt: 0,
        lastError: ""
      };
      jobsMap.set(jobId, job);
      pathToJobId.set(absPath, jobId);
      stabilityMap.delete(absPath);
      log(`📥 새 스캔 파일 감지(대기열 등록): ${ent.name} (${(st.size / 1024).toFixed(1)} KB, id=${jobId})`);
    }

    for (const p of Array.from(stabilityMap.keys())) {
      if (!presentPaths.has(p)) stabilityMap.delete(p);
    }
    for (const [p, jid] of Array.from(pathToJobId.entries())) {
      if (!presentPaths.has(p)) {
        pathToJobId.delete(p);
        jobsMap.delete(jid);
      }
    }

    // 대기 중인 파일이 있고 브라우저가 12초 이상 미연결 상태면 자동채점 화면 자동 오픈
    const pendingNow = getPendingJobs();
    if (pendingNow.length > 0 && !getActiveJobSummary()) {
      const oldestAge = now - Number(pendingNow[0].detectedAt || now);
      if (oldestAge >= 10000) {
        openAutoGradePageInBrowser();
      }
    }
  } catch (err) {
    log("폴더 스캔 오류:", err.message);
  }
}

function getPendingJobs() {
  const now = Date.now();
  const list = [];
  for (const j of jobsMap.values()) {
    if (j.status === "pending" && (!j.nextEligibleAt || now >= j.nextEligibleAt)) {
      list.push({
        jobId: j.jobId,
        fileName: j.fileName,
        ext: j.ext,
        mimeType: j.mimeType,
        size: j.size,
        sha256: j.sha256,
        detectedAt: j.detectedAt,
        retryCount: j.retryCount
      });
    }
  }
  list.sort((a, b) => a.detectedAt - b.detectedAt);
  return list;
}

function getActiveJobSummary() {
  for (const j of jobsMap.values()) {
    if (j.status === "claimed") {
      return {
        jobId: j.jobId,
        fileName: j.fileName,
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

function resolveAllowedCorsOrigin(req) {
  const origin = String((req && req.headers && req.headers.origin) || "").trim();
  if (!origin) return "";
  if (
    origin === "https://cholonglim.github.io" ||
    origin === "https://cms-pc.github.io" ||
    origin === "https://script.google.com" ||
    /^https:\/\/[a-z0-9-]+\.googleusercontent\.com$/i.test(origin) ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return origin;
  }
  return "";
}

function sendJson(res, statusCode, obj, req) {
  const body = JSON.stringify(obj);
  const allowedOrigin = resolveAllowedCorsOrigin(req || res._cmsReq);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store"
  };
  if (allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Access-Control-Allow-Private-Network"] = "true";
    headers["Vary"] = "Origin";
  }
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
  if (req.method === "OPTIONS") {
    const allowedOrigin = resolveAllowedCorsOrigin(req);
    const headers = {
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600"
    };
    if (allowedOrigin) {
      headers["Access-Control-Allow-Origin"] = allowedOrigin;
      headers["Access-Control-Allow-Private-Network"] = "true";
      headers["Vary"] = "Origin";
    }
    res.writeHead(204, headers);
    res.end();
    return;
  }

  let pathname = "/";
  try {
    pathname = new URL(req.url || "/", `http://${HOST}:${PORT}`).pathname;
  } catch (_) {}

  if (req.method === "GET" && (pathname === "/" || pathname === "/status")) {
    lastClientPollAt = Date.now();
    const pending = getPendingJobs();
    const active = getActiveJobSummary();
    sendJson(res, 200, {
      ok: true,
      service: "sci-scan-watcher",
      version: "1.0.0",
      host: os.hostname(),
      watchDir: WATCH_DIR,
      gradedDir: DIR_GRADED,
      otherDir: DIR_OTHER,
      errorDir: DIR_ERROR,
      port: PORT,
      pendingCount: pending.length,
      activeJob: active,
      pendingJobs: pending.slice(0, 10),
      history: (STATE.history || []).slice(0, 25),
      serverTime: nowIsoKst()
    });
    return;
  }

  if (req.method === "GET" && pathname === "/pending") {
    lastClientPollAt = Date.now();
    const active = getActiveJobSummary();
    sendJson(res, 200, {
      ok: true,
      busy: Boolean(active),
      activeJob: active,
      jobs: active ? [] : getPendingJobs()
    });
    return;
  }

  const claimM = pathname.match(/^\/claim\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && claimM) {
    lastClientPollAt = Date.now();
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
    job.status = "claimed";
    job.claimedAt = Date.now();
    job.updatedAt = job.claimedAt;
    job.stageChangedAt = job.claimedAt;
    job.leaseUntil = Date.now() + LEASE_MS;
    job.step = 1;
    job.pct = 8;
    job.stageText = "물리 시험지 스캔 판별 및 페이지 변환 중...";
    log(`🔒 작업 점유 시작: ${job.fileName} (${job.jobId})`);
    sendJson(res, 200, { ok: true, jobId: job.jobId, fileName: job.fileName });
    return;
  }

  const hbM = pathname.match(/^\/heartbeat\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && hbM) {
    lastClientPollAt = Date.now();
    const job = jobsMap.get(hbM[1]);
    if (!job) { sendJson(res, 404, { ok: false }); return; }
    const body = await readJsonBody(req);
    const nowHb = Date.now();
    const prevStep = Number(job.step || 1);
    const prevPct = Number(job.pct || 0);
    const prevTxt = String(job.stageText || "");
    if (body && body.stageText) job.stageText = String(body.stageText).slice(0, 140);
    if (body && Number.isFinite(Number(body.step))) job.step = Math.max(1, Math.min(4, Number(body.step)));
    if (body && Number.isFinite(Number(body.pct))) job.pct = Math.max(1, Math.min(99, Math.round(Number(body.pct))));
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
    lastClientPollAt = Date.now();
    const job = jobsMap.get(relM[1]);
    if (!job) { sendJson(res, 404, { ok: false }); return; }
    const body = await readJsonBody(req);
    const delaySec = Math.min(60, Math.max(5, Number(body && body.delaySec) || 12));
    job.status = "pending";
    job.leaseUntil = 0;
    job.nextEligibleAt = Date.now() + delaySec * 1000;
    log(`⏸️ 작업 잠시 보류(${delaySec}초 후 재시도): ${job.fileName} (${(body && body.reason) || "대기"})`);
    sendJson(res, 200, { ok: true });
    return;
  }

  const fileM = pathname.match(/^\/file\/([A-Za-z0-9_-]+)$/);
  if (req.method === "GET" && fileM) {
    lastClientPollAt = Date.now();
    const job = jobsMap.get(fileM[1]);
    if (!job || !fs.existsSync(job.absPath)) {
      sendJson(res, 404, { ok: false, error: "파일을 찾을 수 없습니다." });
      return;
    }
    try {
      const compChk = isScanFileComplete(job.absPath, job.ext);
      if (!compChk.ok) {
        job.status = "pending";
        job.leaseUntil = 0;
        job.nextEligibleAt = Date.now() + 5000;
        log(`⏳ 파일 전송 보류(${compChk.reason}): ${job.fileName}`);
        sendJson(res, 409, { ok: false, error: "파일 쓰기 진행 중: " + compChk.reason });
        return;
      }
      const buf = fs.readFileSync(job.absPath);
      job.size = buf.length;
      job.sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      sendJson(res, 200, {
        ok: true,
        jobId: job.jobId,
        fileName: job.fileName,
        mimeType: job.mimeType,
        size: buf.length,
        base64: buf.toString("base64")
      });
    } catch (e) {
      sendJson(res, 500, { ok: false, error: e.message });
    }
    return;
  }

  const compM = pathname.match(/^\/complete\/([A-Za-z0-9_-]+)$/);
  if (req.method === "POST" && compM) {
    lastClientPollAt = Date.now();
    const job = jobsMap.get(compM[1]);
    if (!job) { sendJson(res, 404, { ok: false, error: "작업을 찾을 수 없습니다." }); return; }
    const body = await readJsonBody(req);
    const st = String((body && body.status) || "error");
    const summary = String((body && body.summary) || "").slice(0, 300);

    if (st === "error") {
      job.retryCount = (job.retryCount || 0) + 1;
      job.lastError = summary || "알 수 없는 오류";
      if (job.retryCount < 3) {
        job.status = "pending";
        job.leaseUntil = 0;
        job.nextEligibleAt = Date.now() + 25000;
        log(`⚠️ 처리 실패 (${job.retryCount}/3 · 25초 후 재시도): ${job.fileName} — ${job.lastError}`);
        sendJson(res, 200, { ok: true, retried: true, retryCount: job.retryCount });
        return;
      }
      let movedTo = "";
      try {
        if (fs.existsSync(job.absPath)) {
          const origBase = path.basename(job.fileName, job.ext);
          const dest = resolveUniqueDest(DIR_ERROR, origBase, job.ext);
          moveFileSafe(job.absPath, dest);
          movedTo = path.basename(dest);
        }
      } catch (mvErr) {
        log("확인필요 이동 오류:", mvErr.message);
      }
      STATE.history.unshift({
        ts: nowIsoKst(),
        status: "error",
        fileName: job.fileName,
        finalName: movedTo || job.fileName,
        targetSubdir: "확인필요",
        summary: job.lastError
      });
      saveState();
      jobsMap.delete(job.jobId);
      pathToJobId.delete(job.absPath);
      log(`❌ 3회 실패 ➔ 확인필요/${movedTo}: ${job.lastError}`);
      sendJson(res, 200, { ok: true, movedTo, targetSubdir: "확인필요" });
      return;
    }

    const isGraded = st === "graded";
    const targetDir = isGraded ? DIR_GRADED : DIR_OTHER;
    const subdirName = isGraded ? "채점완료" : "기타(스캔)";
    const origBase = path.basename(job.fileName, job.ext);
    const desiredBase = (isGraded && body && body.suggestedName)
      ? sanitizeFileBase(body.suggestedName)
      : origBase;

    let finalName = job.fileName;
    try {
      if (fs.existsSync(job.absPath)) {
        const dest = resolveUniqueDest(targetDir, desiredBase || origBase, job.ext);
        moveFileSafe(job.absPath, dest);
        finalName = path.basename(dest);
      }
    } catch (mvErr) {
      log(`파일 이동 오류(${job.fileName}):`, mvErr.message);
      sendJson(res, 500, { ok: false, error: "파일 이동 실패: " + mvErr.message });
      return;
    }

    STATE.seenHashes[job.sha256] = {
      fileName: job.fileName,
      finalName,
      targetSubdir: subdirName,
      status: st,
      summary,
      studentCount: Number((body && body.studentCount) || 0),
      processedAt: nowIsoKst()
    };
    STATE.history.unshift({
      ts: nowIsoKst(),
      status: st,
      fileName: job.fileName,
      finalName,
      targetSubdir: subdirName,
      summary: summary || (isGraded ? "물리학 자동채점·첨삭지 저장 완료" : "물리학 시험지 비대상 스캔"),
      studentCount: Number((body && body.studentCount) || 0)
    });
    saveState();

    jobsMap.delete(job.jobId);
    pathToJobId.delete(job.absPath);

    log(`${isGraded ? "✅ 물리 채점·이동 완료" : "📁 비대상 분류"}: ${job.fileName} ➔ ${subdirName}/${finalName} (${summary})`);
    sendJson(res, 200, { ok: true, targetSubdir: subdirName, finalName });
    return;
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    log(`ℹ️ 포트 ${PORT}에서 이미 물리 스캔 감시 워처가 실행 중입니다.`);
    process.exit(0);
  }
  log("서버 오류:", err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  log("🚀 임초롱Tr. 물리 C:\\SCAN 스캔 폴더 자동감시 데몬 시작!");
  log(`   · 감시 폴더  : ${WATCH_DIR}`);
  log(`   · 로컬 브릿지: http://${HOST}:${PORT}`);
  log(`   · 자동채점 웹: ${PORTAL_URL}`);
  log(`   · 상태 저장소: ${STATE_FILE}`);
  scanWatchFolder();
  setInterval(scanWatchFolder, POLL_MS);
});
