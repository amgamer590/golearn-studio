"use strict";
/* GoLearn Studio — Hybrid Local + Cloud (GitHub Pages) Frontend + Interactive Go Terminal */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICONS = {
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  bulb: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6M10 11v6M14 11v6M9 6V4h6v2"/>',
  reset: '<polyline points="1 4 1 10 7 10"/><path d="M3.5 15a9 9 0 1 0 2.1-9.4L1 10"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  next: '<polyline points="15 18 9 12 15 6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  term: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
};
const icon = (n) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("out-anim"); setTimeout(() => el.remove(), 350); }, 2900);
}

const fmtDate = (iso) => new Date(iso).toLocaleDateString("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });
const dots = (n) => `<span class="dots" title="الصعوبة ${n}/3">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`;
const diffName = ["", "سهل", "متوسط", "متقدّم"];
const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/* ---------- Hybrid Runtime: Local Go Server OR Cloud (GitHub Pages) ---------- */
const STORE_KEY = "golearn.store.v1";
let runtimeReady = null;
let isCloud = false;
let staticBundle = null;

async function ensureMode() {
  if (runtimeReady) return runtimeReady;
  runtimeReady = (async () => {
    const isLocalHost = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(location.hostname);
    if (isLocalHost) {
      try {
        const r = await fetch("./api/health", { cache: "no-store" });
        if (r.ok && (r.headers.get("content-type") || "").includes("application/json")) {
          isCloud = false;
          updateFooterMode();
          return;
        }
      } catch { /* fall through to cloud mode */ }
    }
    const r = await fetch("./curriculum.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("تعذر تحميل بيانات المنهج (curriculum.json)");
    staticBundle = await r.json();
    isCloud = true;
    updateFooterMode();
  })();
  return runtimeReady;
}

function updateFooterMode() {
  const el = $("#runtime-mode");
  if (el) el.textContent = isCloud ? "وضع السحابة · يعمل على أي جهاز" : "يعمل محليًا بمحرك Go على جهازك";
  const docs = $("#api-docs-wrap");
  if (docs) docs.hidden = isCloud;
}

function loadStore() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    return {
      notes: Array.isArray(d.notes) ? d.notes : [],
      learned: d.learned && typeof d.learned === "object" ? d.learned : {},
      progress: d.progress && typeof d.progress === "object" ? d.progress : {},
      activity: d.activity && typeof d.activity === "object" ? d.activity : {},
    };
  } catch {
    return { notes: [], learned: {}, progress: {}, activity: {} };
  }
}
function saveStore(s) { localStorage.setItem(STORE_KEY, JSON.stringify(s)); }

function detectTopicsJS(text) {
  const low = String(text || "").toLowerCase();
  const hits = {};
  const wordsMap = staticBundle?.matchWords || {};
  if (low.includes(":=")) hits.basics = (hits.basics || 0) + 1;
  if (low.includes("%w")) hits.errors = (hits.errors || 0) + 1;
  if (low.includes("<-")) hits.concurrency = (hits.concurrency || 0) + 1;
  const tokens = low.split(/[^\p{L}\p{N}ـ]+/u).filter(Boolean);
  const seen = new Set();
  for (let tok of tokens) {
    tok = tok.replace(/ـ/g, "");
    const cands = [tok];
    let tr = tok;
    if (tr.startsWith("و") && [...tr].length >= 4) { tr = tr.slice(1); cands.push(tr); }
    if (tr.startsWith("ال") && [...tr].length >= 4) cands.push(tr.slice(2));
    for (const c of cands) {
      if (seen.has(c)) continue;
      for (const [tid, list] of Object.entries(wordsMap)) {
        if (list.includes(c)) { hits[tid] = (hits[tid] || 0) + 1; seen.add(c); }
      }
    }
  }
  return (staticBundle?.topics || []).map((t) => t.id).filter((id) => hits[id] > 0).sort((a, b) => hits[b] - hits[a]);
}

/* Go Playground public sandbox compiler (CORS-enabled: Access-Control-Allow-Origin: *) */
async function playCompile(bodyStr) {
  const t0 = performance.now();
  const form = new URLSearchParams({ version: "2", body: bodyStr });
  let res;
  try {
    res = await fetch("https://play.golang.org/compile", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" },
      body: form.toString(),
    });
  } catch {
    throw new Error("تعذر الاتصال بمترجم Go السحابي — تحقق من اتصال الإنترنت");
  }
  if (!res.ok) throw new Error("مترجم Go السحابي غير متاح حاليًا (" + res.status + ")");
  const data = await res.json();
  const millis = Math.round(performance.now() - t0);
  if (data.Errors) {
    return { ok: false, phase: "compile", output: String(data.Errors).trim(), timedOut: false, millis };
  }
  const out = (data.Events || []).map((e) => e.Message || "").join("").replace(/\r\n/g, "\n").trim();
  const timedOut = out.includes("process took too long") || out.includes("timeout running program");
  return { ok: (data.Status || 0) === 0 && !timedOut, phase: "run", output: out, timedOut, millis };
}

function toMainPkg(src) {
  const s = String(src);
  if (/^\s*package\s+[A-Za-z_]\w*/m.test(s)) {
    return s.replace(/^\s*package\s+[A-Za-z_]\w*/m, "package main");
  }
  return "package main\n\n" + s;
}
const neutralizeUserMain = (src) => toMainPkg(src).replace(/\bfunc\s+main\s*\(/g, "func _golearnUserMain(");

async function runCloudTests(code, testCode, filter = "") {
  const names = [...String(testCode).matchAll(/func\s+(Test[A-Za-z0-9_]+)\s*\(\s*\w+\s+\*testing\.T\s*\)/g)].map((m) => m[1]);
  const filterArg = filter.trim() ? `, "-test.run", ${JSON.stringify(filter.trim())}` : "";
  const runnerGo = `package main\nimport (\n\t"os"\n\t"regexp"\n\t"testing"\n)\nfunc main() {\n\tos.Args = append(os.Args, "-test.v"${filterArg})\n\ttesting.Main(regexp.MatchString, []testing.InternalTest{\n${names.map((n) => `\t\t{${JSON.stringify(n)}, ${n}},`).join("\n")}\n\t}, nil, nil)\n}\n`;
  const txtar = `-- main.go --\n${neutralizeUserMain(code)}\n-- tests.go --\n${toMainPkg(testCode)}\n-- runner_main.go --\n${runnerGo}`;
  const r = await playCompile(txtar);
  if (r.phase === "compile") return r;
  r.phase = "test";
  const tests = [];
  for (const line of r.output.split("\n")) {
    const m = line.match(/^--- (PASS|FAIL): (\S+)/);
    if (m) tests.push({ name: m[2], passed: m[1] === "PASS" });
  }
  r.tests = tests;
  r.ok = r.ok && tests.length > 0 && tests.every((t) => t.passed);
  return r;
}

async function runCloudFiles(files) {
  const names = Object.keys(files);
  const body = names.length === 1 && names[0] === "main.go"
    ? files["main.go"]
    : names.map((n) => `-- ${n} --\n${files[n]}`).join("\n");
  return playCompile(body);
}

async function cloudApi(method, path, body) {
  const [pathname, qs = ""] = path.split("?");
  const q = new URLSearchParams(qs);
  const s = loadStore();
  const topics = staticBundle.topics;
  const tasks = staticBundle.tasks;
  const viewTask = (t) => {
    const p = s.progress[t.id] || {};
    const { test, solution, ...pub } = t;
    return { ...pub, solved: !!p.solved, attempts: p.attempts || 0, topicLearned: !!s.learned[t.topic] };
  };

  if (method === "GET" && pathname === "/topics") {
    const noteCount = {};
    s.notes.forEach((n) => { noteCount[n.topic] = (noteCount[n.topic] || 0) + 1; });
    return topics.map((tp) => {
      const list = tasks.filter((x) => x.topic === tp.id);
      return { ...tp, learned: !!s.learned[tp.id], totalTasks: list.length, solvedTasks: list.filter((x) => s.progress[x.id]?.solved).length, notes: noteCount[tp.id] || 0 };
    });
  }
  let m = pathname.match(/^\/topics\/([\w-]+)\/learned$/);
  if (method === "PUT" && m) {
    if (body?.learned) s.learned[m[1]] = true; else delete s.learned[m[1]];
    saveStore(s);
    return { id: m[1], learned: !!body?.learned };
  }
  if (method === "GET" && pathname === "/notes") {
    const tp = q.get("topic") || "";
    return s.notes.filter((n) => !tp || n.topic === tp).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  if (method === "POST" && pathname === "/notes") {
    let title = String(body?.title || "").trim(), text = String(body?.body || "").trim(), topic = String(body?.topic || "");
    if (!title && !text) throw new Error("اكتب عنوانًا أو نصًا");
    if (!title) title = "ملاحظة";
    const detected = detectTopicsJS(title + " " + text);
    if (!topic && detected.length) topic = detected[0];
    const now = new Date().toISOString();
    const note = { id: Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4), topic, title, body: text, createdAt: now, updatedAt: now };
    s.notes.push(note);
    const unlocked = [];
    if (topic) { s.learned[topic] = true; unlocked.push(topic); }
    for (const d of detected) if (!unlocked.includes(d)) { s.learned[d] = true; unlocked.push(d); }
    saveStore(s);
    return { ...note, detected: unlocked };
  }
  m = pathname.match(/^\/notes\/([\w-]+)$/);
  if (method === "PUT" && m) {
    const idx = s.notes.findIndex((n) => n.id === m[1]);
    if (idx < 0) throw new Error("الملاحظة غير موجودة");
    s.notes[idx] = { ...s.notes[idx], topic: body.topic || "", title: (body.title || "").trim() || "ملاحظة", body: (body.body || "").trim(), updatedAt: new Date().toISOString() };
    saveStore(s);
    return s.notes[idx];
  }
  if (method === "DELETE" && m) {
    s.notes = s.notes.filter((n) => n.id !== m[1]);
    saveStore(s);
    return null;
  }
  if (method === "GET" && pathname === "/tasks") {
    const tp = q.get("topic"), df = q.get("difficulty"), st = q.get("status"), ol = q.get("learned") === "true";
    return tasks.filter((t) => {
      if (tp && t.topic !== tp) return false;
      if (df && String(t.difficulty) !== df) return false;
      if (ol && !s.learned[t.topic]) return false;
      const solved = !!s.progress[t.id]?.solved;
      if ((st === "solved" && !solved) || (st === "todo" && solved)) return false;
      return true;
    }).map(viewTask);
  }
  m = pathname.match(/^\/tasks\/([\w-]+)$/);
  if (method === "GET" && m) {
    const t = tasks.find((x) => x.id === m[1]);
    if (!t) throw new Error("التمرين غير موجود");
    const p = s.progress[t.id] || {};
    const saved = p.code ? p.code.replace(/^\s*package\s+solution\b/m, "package main") : "";
    return { task: viewTask(t), code: saved || t.starter, solutionViewed: !!p.solutionViewed };
  }
  m = pathname.match(/^\/tasks\/([\w-]+)\/code$/);
  if (method === "PUT" && m) {
    s.progress[m[1]] = { ...(s.progress[m[1]] || {}), code: body.code };
    saveStore(s);
    return null;
  }
  m = pathname.match(/^\/tasks\/([\w-]+)\/run$/);
  if (method === "POST" && m) {
    const t = tasks.find((x) => x.id === m[1]);
    if (!t) throw new Error("التمرين غير موجود");
    const filter = String(body?.filter || "").trim();
    const res = await runCloudTests(body.code, t.test, filter);
    const p = s.progress[t.id] || { attempts: 0, solved: false };
    p.code = body.code;
    let firstSolve = false;
    if (!filter) {
      p.attempts = (p.attempts || 0) + 1;
      if (res.ok && !p.solved) {
        p.solved = true;
        p.solvedAt = new Date().toISOString();
        const k = todayKey();
        s.activity[k] = (s.activity[k] || 0) + 1;
        firstSolve = true;
      }
    }
    s.progress[t.id] = p;
    saveStore(s);
    return { result: res, firstSolve };
  }
  m = pathname.match(/^\/tasks\/([\w-]+)\/solution$/);
  if (method === "GET" && m) {
    const t = tasks.find((x) => x.id === m[1]);
    if (!t) throw new Error("التمرين غير موجود");
    s.progress[t.id] = { ...(s.progress[t.id] || {}), solutionViewed: true };
    saveStore(s);
    return { solution: t.solution };
  }
  m = pathname.match(/^\/tasks\/([\w-]+)\/reset$/);
  if (method === "POST" && m) {
    const t = tasks.find((x) => x.id === m[1]);
    delete s.progress[m[1]];
    saveStore(s);
    return { code: t.starter };
  }
  if (method === "GET" && pathname === "/recommendations") {
    const learnedIds = Object.keys(s.learned).filter((k) => s.learned[k]);
    let picks = tasks.filter((t) => s.learned[t.topic] && !s.progress[t.id]?.solved);
    let reason = "تمارين من المواضيع التي تعلمتها";
    if (!learnedIds.length) {
      reason = "ابدأ من الأساسيات — علّم المواضيع التي درستها لتظهر لك تمارين مناسبة";
      picks = tasks.filter((t) => t.topic === topics[0].id && !s.progress[t.id]?.solved);
    } else if (!picks.length) {
      reason = "أنهيت كل تمارين ما تعلمته 🎉 — ابدأ موضوعًا جديدًا";
    }
    const sortedNotes = [...s.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const recent = sortedNotes[0]?.topic || "";
    picks.sort((a, b) => ((b.topic === recent) - (a.topic === recent)) || (a.difficulty - b.difficulty));
    return { reason, tasks: picks.slice(0, 6).map(viewTask) };
  }
  if (method === "GET" && pathname === "/stats") {
    let solved = 0, attempts = 0;
    for (const p of Object.values(s.progress)) { attempts += p.attempts || 0; if (p.solved) solved++; }
    let streak = 0, d = new Date();
    if (!s.activity[todayKey(d)]) d.setDate(d.getDate() - 1);
    while (s.activity[todayKey(d)] > 0) { streak++; d.setDate(d.getDate() - 1); }
    const activity = [];
    for (let i = 13; i >= 0; i--) {
      const day = new Date(); day.setDate(day.getDate() - i);
      const k = todayKey(day);
      activity.push({ date: k, solved: s.activity[k] || 0 });
    }
    return { totalTasks: tasks.length, solvedTasks: solved, attempts, topicsLearned: Object.keys(s.learned).length, totalTopics: topics.length, notes: s.notes.length, streak, activity };
  }
  if (method === "POST" && pathname === "/playground/run") return playCompile(body.code);
  if (method === "POST" && pathname === "/terminal/exec") return runCloudFiles(body.files);
  throw new Error("مسار غير معروف: " + pathname);
}

async function api(method, path, body) {
  await ensureMode();
  if (isCloud) return cloudApi(method, path, body);
  let res;
  try {
    res = await fetch("./api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("تعذر الاتصال بالخادم المحلي.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "حدث خطأ غير متوقع");
  return data;
}

/* ---------- Progress Export / Import across devices ---------- */
async function exportProgress() {
  await ensureMode();
  let payload;
  if (isCloud) {
    payload = loadStore();
  } else {
    const [topics, notes, tasks, stats] = await Promise.all([api("GET", "/topics"), api("GET", "/notes"), api("GET", "/tasks"), api("GET", "/stats")]);
    const learned = {}; topics.filter((t) => t.learned).forEach((t) => { learned[t.id] = true; });
    const progress = {};
    for (const t of tasks) {
      if (t.solved || t.attempts > 0) {
        const d = await api("GET", `/tasks/${t.id}`);
        progress[t.id] = { solved: t.solved, attempts: t.attempts, code: d.code, solutionViewed: d.solutionViewed };
      }
    }
    const activity = {}; (stats.activity || []).forEach((a) => { if (a.solved) activity[a.date] = a.solved; });
    payload = { notes, learned, progress, activity };
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `golearn-progress-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("تم تصدير ملف تقدمك ✓", "ok");
}

async function importProgressFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== "object") throw new Error("ملف غير صالح");
    await ensureMode();
    if (isCloud) {
      saveStore({ notes: data.notes || [], learned: data.learned || {}, progress: data.progress || {}, activity: data.activity || {} });
    } else {
      for (const id of Object.keys(data.learned || {})) if (data.learned[id]) await api("PUT", `/topics/${id}/learned`, { learned: true }).catch(() => {});
      for (const n of (data.notes || [])) await api("POST", "/notes", { topic: n.topic || "", title: n.title || "", body: n.body || "" }).catch(() => {});
      for (const [id, p] of Object.entries(data.progress || {})) if (p?.code) await api("PUT", `/tasks/${id}/code`, { code: p.code }).catch(() => {});
    }
    topicsCache = [];
    toast("تم استيراد التقدم بنجاح ✓", "ok");
    route();
  } catch (e) {
    toast("فشل استيراد الملف: " + e.message, "err");
  }
}

$("#export-data")?.addEventListener("click", exportProgress);
$("#import-data")?.addEventListener("click", () => $("#import-file")?.click());
$("#import-file")?.addEventListener("change", (e) => {
  if (e.target.files?.[0]) importProgressFile(e.target.files[0]);
  e.target.value = "";
});

let topicsCache = [];
async function getTopics(force = false) {
  if (force || !topicsCache.length) topicsCache = await api("GET", "/topics");
  return topicsCache;
}
const topicTitle = (id) => (topicsCache.find((t) => t.id === id) || {}).title || "";

/* ---------- tiny markdown ---------- */
function inline(s) {
  return esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
}
function md(src) {
  const lines = String(src).replace(/\r/g, "").split("\n");
  let out = "", i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith("```")) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out += `<pre>${highlight(buf.join("\n"))}</pre>`;
    } else if (/^\s*[-*] /.test(l)) {
      out += "<ul>";
      while (i < lines.length && /^\s*[-*] /.test(lines[i])) out += `<li>${inline(lines[i++].replace(/^\s*[-*] /, ""))}</li>`;
      out += "</ul>";
    } else if (l.startsWith(">")) {
      const buf = [];
      while (i < lines.length && lines[i].startsWith(">")) buf.push(lines[i++].replace(/^>\s?/, ""));
      out += `<blockquote>${inline(buf.join(" "))}</blockquote>`;
    } else if (l.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(rows[0]), body = rows.slice(2).map(cells);
      out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    } else if (l.trim() === "") {
      i++;
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() !== "" && !/^(```|\s*[-*] |>|\|)/.test(lines[i])) buf.push(lines[i++]);
      out += `<p>${inline(buf.join(" "))}</p>`;
    }
  }
  return out;
}

/* ---------- Go syntax highlighting ---------- */
const KW = new Set("break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var".split(" "));
const TY = new Set("string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 uintptr float32 float64 complex64 complex128 bool byte rune error any comparable".split(" "));
const CST = new Set(["true", "false", "nil", "iota"]);
const BI = new Set("append cap clear close copy delete len make max min new panic print println recover".split(" "));
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|`[^`]*`|'(?:\\.|[^'\\\n])*')|(\b0x[0-9a-fA-F_]+\b|\b\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?\b)|([A-Za-z_\u0080-\uFFFF][\w\u0080-\uFFFF]*)/g;

function highlight(code) {
  let out = "", last = 0, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(code))) {
    out += esc(code.slice(last, m.index));
    const t = m[0];
    let cls = "";
    if (m[1]) cls = "com";
    else if (m[2]) cls = "str";
    else if (m[3]) cls = "num";
    else if (KW.has(t)) cls = "kw";
    else if (TY.has(t)) cls = "ty";
    else if (CST.has(t)) cls = "cst";
    else if (BI.has(t) && code[TOKEN.lastIndex] === "(") cls = "bi";
    else if (code[TOKEN.lastIndex] === "(" || (code[TOKEN.lastIndex] === "[" && /func\s+$/.test(code.slice(Math.max(0, m.index - 6), m.index)))) cls = "fn";
    out += cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t);
    last = TOKEN.lastIndex;
  }
  return out + esc(code.slice(last));
}

/* ---------- code editor (textarea + highlight overlay) ---------- */
function createEditor(host, { value = "", readOnly = false, tall = false, onChange, onRun } = {}) {
  host.innerHTML = `<div class="ed ${tall ? "tall" : ""}"><div class="ed-gutter"><pre></pre></div><div class="ed-body"><pre class="ed-hl" aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" aria-label="محرر الكود" ${readOnly ? "readonly" : ""}></textarea></div></div>`;
  const ta = $("textarea", host), hl = $(".ed-hl", host), gut = $(".ed-gutter pre", host), gutBox = $(".ed-gutter", host);
  ta.value = value;

  const paint = () => {
    hl.innerHTML = highlight(ta.value) + "\n";
    const n = ta.value.split("\n").length;
    gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n");
  };
  const sync = () => { hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft; gutBox.scrollTop = ta.scrollTop; };
  const insert = (text) => {
    ta.focus();
    if (!document.execCommand || !document.execCommand("insertText", false, text)) {
      ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };

  ta.addEventListener("input", () => { paint(); onChange && onChange(ta.value); });
  ta.addEventListener("scroll", sync);
  ta.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); onRun && onRun(); return; }
    if (readOnly) return;
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        const s = ta.selectionStart, ls = ta.value.lastIndexOf("\n", s - 1) + 1;
        if (ta.value[ls] === "\t") { ta.setSelectionRange(ls, ls + 1); insert(""); }
      } else insert("\t");
    } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      const s = ta.selectionStart, before = ta.value.slice(0, s);
      const line = before.slice(before.lastIndexOf("\n") + 1);
      const indent = (line.match(/^[\t ]*/) || [""])[0];
      const open = /[{(\[]\s*$/.test(line);
      const after = ta.value[ta.selectionEnd];
      e.preventDefault();
      if (open && (after === "}" || after === ")" || after === "]")) {
        insert("\n" + indent + "\t\n" + indent);
        const p = ta.selectionStart - indent.length - 1;
        ta.setSelectionRange(p, p);
      } else insert("\n" + indent + (open ? "\t" : ""));
    }
  });
  paint();
  return {
    get value() { return ta.value; },
    set value(v) { ta.value = v; paint(); sync(); },
    focus: () => ta.focus(),
  };
}

/* ---------- Interactive Go Terminal (works inside Exercises & standalone) ---------- */
const TASK_SAMPLES = {
  "basics-celsius": "CelsiusToFahrenheit(37)",
  "basics-swap": 'Swap("Go", "Studio")',
  "basics-average": "Average(10, 20, 35)",
  "control-fizzbuzz": "FizzBuzz(15)",
  "control-grade": "Grade(92)",
  "control-prime": "IsPrime(97)",
  "functions-minmax": "MinMax(8, -3, 14, 2)",
  "functions-fib": "Fibonacci(10)",
  "functions-counter": "c := MakeCounter(10, 5); fmt.Println(c(), c(), c())",
  "slices-reverse": "Reverse([]int{1, 2, 3, 4})",
  "slices-filter": "FilterEven([]int{1, 2, 3, 4, 5, 6})",
  "slices-rotate": "Rotate([]int{1, 2, 3, 4, 5}, 2)",
  "maps-invert": 'Invert(map[string]int{"a": 1, "b": 2})',
  "maps-wordcount": 'WordCount("Go go GO is fun")',
  "maps-group": 'GroupByLength([]string{"go", "fun", "مرحبا", "ok"})',
  "strings-reversewords": 'ReverseWords("أنا أحب لغة Go")',
  "strings-palindrome": 'IsPalindrome("A man, a plan, a canal: Panama")',
  "strings-runes": 'CountRunes("مرحبا Go")',
  "structs-rectangle": "r := Rectangle{Width: 3, Height: 4}; fmt.Println(r.Area(), r.Perimeter())",
  "structs-account": "a := Account{Balance: 100}; a.Deposit(50); fmt.Println(a.Withdraw(30), a.Balance)",
  "structs-stack": "var s Stack; s.Push(10); s.Push(20); fmt.Println(s.Pop())",
  "interfaces-shapes": "TotalArea([]Shape{Circle{R: 1}, Square{Side: 2}})",
  "interfaces-stringer": 'Person{Name: "Ali", Age: 25}.String()',
  "interfaces-typeswitch": "Describe([]int{1, 2, 3})",
  "errors-divide": "Divide(10, 4)",
  "errors-wrap": "Sqrt(-4)",
  "errors-custom": "ValidateAge(-5)",
  "pointers-swap": "x, y := 1, 2; SwapInts(&x, &y); fmt.Println(x, y)",
  "pointers-newint": "p := NewInt(21); Double(p); fmt.Println(*p)",
  "pointers-linkedlist": "ToSlice(ReverseList(FromSlice([]int{1, 2, 3, 4})))",
  "concurrency-sum": "ParallelSum([]int{1, 2, 3, 4, 5, 6, 7, 8}, 3)",
  "concurrency-squares": 'for v := range Squares([]int{2, 3, 4}) { fmt.Print(v, " ") }; fmt.Println()',
  "concurrency-workerpool": "WorkerPool([]int{1, 2, 3, 4}, 2, func(n int) int { return n * 10 })",
  "generics-map": "Map([]int{1, 2, 3}, strconv.Itoa)",
  "generics-filter": "Filter([]int{1, 2, 3, 4, 5}, func(n int) bool { return n%2 == 1 })",
  "generics-maxof": "MaxOf(12, 45, 7, 99, 23)",
};

const REPL_PRELUDE = `package main

import (
\t"cmp"
\t"errors"
\t"fmt"
\t"io"
\t"math"
\t"os"
\t"reflect"
\t"sort"
\t"strconv"
\t"strings"
\t"sync"
\t"time"
\t"unicode"
\t"unicode/utf8"
)

var (
\t_ = cmp.Compare[int]
\t_ = errors.New
\t_ = fmt.Println
\t_ = io.Discard
\t_ = math.Pi
\t_ = os.Stdout
\t_ = reflect.DeepEqual
\t_ = sort.Ints
\t_ = strconv.Itoa
\t_ = strings.TrimSpace
\t_ = sync.WaitGroup{}
\t_ = time.Second
\t_ = unicode.IsLetter
\t_ = utf8.RuneCountInString
)

func _golearnUse(_ ...any) {}
`;

function extractDeclaredVars(stmt) {
  const vars = [];
  const short = stmt.match(/^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*:=/);
  if (short) short[1].split(",").forEach((v) => { const t = v.trim(); if (t && t !== "_") vars.push(t); });
  const varDecl = stmt.match(/^\s*var\s+([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)/);
  if (varDecl) varDecl[1].split(",").forEach((v) => { const t = v.trim(); if (t && t !== "_") vars.push(t); });
  return vars;
}

function buildReplProgram(sessionStmts, currentLine, asExpr) {
  const used = [];
  for (const st of sessionStmts) used.push(...extractDeclaredVars(st));
  if (!asExpr) used.push(...extractDeclaredVars(currentLine));
  const useLine = used.length ? `\t_golearnUse(${[...new Set(used)].join(", ")})\n` : "";
  const historyBlock = sessionStmts.length
    ? `\torigOut := os.Stdout\n\tif rN, wN, err := os.Pipe(); err == nil {\n\t\tgo io.Copy(io.Discard, rN)\n\t\tos.Stdout = wN\n\t\t${sessionStmts.join("\n\t\t")}\n\t\twN.Close()\n\t\tos.Stdout = origOut\n\t} else {\n\t\t${sessionStmts.join("\n\t\t")}\n\t}\n`
    : "";
  const action = asExpr ? `\tfmt.Println(${currentLine})\n` : `\t${currentLine}\n`;
  return `${REPL_PRELUDE}\nfunc main() {\n${historyBlock}${action}${useLine}}\n`;
}

function createTerminal(host, { task = null, getCode = null, onTestResult = null, tall = false } = {}) {
  const dirLabel = task ? `~/tasks/${task.id}` : "~/workspace";
  const sample = task ? (TASK_SAMPLES[task.id] || "go test -v") : 'fmt.Println("Hello from GoLearn Terminal! 🚀")';
  const chips = task
    ? [
        { label: "go test -v", cmd: "go test -v" },
        { label: sample.length > 34 ? sample.slice(0, 32) + "…" : sample, cmd: sample },
        { label: "go run .", cmd: "go run ." },
        { label: "hint", cmd: "hint" },
        { label: "cat main.go", cmd: "cat main.go" },
        { label: "clear", cmd: "clear" },
        { label: "help", cmd: "help" },
      ]
    : [
        { label: 'fmt.Println("مرحبا Go!")', cmd: 'fmt.Println("مرحبا Go!")' },
        { label: "math.Sqrt(144)", cmd: "math.Sqrt(144)" },
        { label: "tasks", cmd: "tasks" },
        { label: "go version", cmd: "go version" },
        { label: "clear", cmd: "clear" },
        { label: "help", cmd: "help" },
      ];

  host.innerHTML = `
  <div class="term-card ${tall ? "tall" : ""}">
    <div class="term-head">
      <div class="dots3" style="display:flex;gap:7px;direction:ltr"><i style="width:12px;height:12px;border-radius:50%;background:#ff5f57"></i><i style="width:12px;height:12px;border-radius:50%;background:#febc2e"></i><i style="width:12px;height:12px;border-radius:50%;background:#28c840"></i></div>
      <div class="title">${icon("term")} <span>golearn:${esc(dirLabel)}</span></div>
      <span class="pill">تيرمنال Go التفاعلي</span>
    </div>
    <div class="term-chips">${chips.map((c, i) => `<button type="button" class="term-chip" data-chip="${i}">${esc(c.label)}</button>`).join("")}</div>
    <div class="term-log" aria-live="polite"></div>
    <form class="term-input-row" autocomplete="off">
      <span class="term-ps1"><b>golearn</b>:${esc(dirLabel)}$</span>
      <input class="term-input" type="text" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"
        placeholder="${esc(task ? `go test -v   |   ${sample}   |   help` : 'fmt.Println("Hello Go!")   |   tasks   |   help')}">
      <button class="term-run-btn" type="submit">تشغيل ↵</button>
    </form>
  </div>`;

  const logEl = $(".term-log", host);
  const input = $(".term-input", host);
  const form = $(".term-input-row", host);
  const runBtn = $(".term-run-btn", host);
  const history = [];
  let histIdx = 0;
  let sessionStmts = [];
  let busy = false;

  const print = (text, kind = "", cmdEcho = null) => {
    const entry = document.createElement("div");
    entry.className = "term-entry";
    let html = "";
    if (cmdEcho !== null) {
      html += `<div class="term-cmd-line"><span class="term-ps1"><b>golearn</b>:${esc(dirLabel)}$</span><span>${esc(cmdEcho)}</span></div>`;
    }
    if (text) html += `<div class="term-out ${kind}">${esc(text)}</div>`;
    entry.innerHTML = html;
    logEl.appendChild(entry);
    logEl.scrollTop = logEl.scrollHeight;
  };

  print(
    task
      ? `مرحبًا في تيرمنال التمرين (${task.title}) — دوال ملف main.go متاحة مباشرة هنا!\nاضغط أحد الأزرار بالأعلى أو اكتب go test -v أو استدعِ دالتك مباشرة (اكتب help لكل الأوامر).`
      : "مرحبًا في تيرمنال Go التفاعلي! اكتب أي تعبير أو كود Go ليُنفَّذ فورًا، أو اكتب tasks لعرض التمارين.",
    "muted"
  );

  $(".term-card", host).addEventListener("click", (e) => {
    if (window.getSelection()?.toString()) return;
    if (!e.target.closest("button") && !e.target.closest("a")) input.focus({ preventScroll: true });
  });

  $$("[data-chip]", host).forEach((b) => b.addEventListener("click", () => {
    const cmd = chips[Number(b.dataset.chip)].cmd;
    input.value = cmd;
    execCommand(cmd);
  }));

  input.addEventListener("keydown", (e) => {
    if (e.ctrlKey && (e.key === "l" || e.key === "L")) { e.preventDefault(); logEl.innerHTML = ""; return; }
    if (e.key === "ArrowUp") {
      if (!history.length) return;
      e.preventDefault();
      histIdx = Math.max(0, histIdx - 1);
      input.value = history[histIdx] || "";
    } else if (e.key === "ArrowDown") {
      if (!history.length) return;
      e.preventDefault();
      histIdx = Math.min(history.length, histIdx + 1);
      input.value = history[histIdx] || "";
    }
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const cmd = input.value.trim();
    if (!cmd || busy) return;
    execCommand(cmd);
  });

  async function execCommand(raw) {
    const cmd = raw.trim();
    if (!cmd || busy) return;
    input.value = "";
    history.push(cmd);
    histIdx = history.length;

    if (cmd === "clear" || cmd === "cls") { logEl.innerHTML = ""; return; }

    if (cmd === "help" || cmd === "?") {
      print([
        "الأوامر المتاحة في تيرمنال GoLearn:",
        "• go test -v : تشغيل اختبارات التمرين الحالي",
        "• go test -run Name : تشغيل اختبار محدد بالاسم",
        "• go run . : تشغيل دالة func main() إن كتبتها في main.go",
        "• cat main.go : عرض الكود المكتوب في المحرر",
        "• hint : عرض تلميح التمرين الحالي",
        "• tasks : عرض قائمة التمارين وحالتها",
        "• cd task-id : الانتقال إلى تمرين آخر",
        "• reset-session : تصفير المتغيرات المحفوظة في الجلسة",
        "• clear : مسح الشاشة (أو Ctrl+L)",
      ].join("\n"), "muted", cmd);
      return;
    }
    if (cmd === "pwd") { print(dirLabel.replace("~", "/home/gopher"), "", cmd); return; }
    if (cmd === "ls" || cmd === "dir") {
      print(task ? "go.mod   main.go   main_test.go" : "go.mod   repl.go   tasks/", "", cmd);
      return;
    }
    if (cmd === "go version") {
      print(isCloud ? "go version go1.23 sandbox/play.golang.org" : "go version local toolchain (GoLearn Studio)", "ok", cmd);
      return;
    }
    if (cmd === "go env") {
      print(`GO111MODULE=on\nMODE=${isCloud ? "cloud (GitHub Pages)" : "local (127.0.0.1)"}\nTASK=${task ? task.id : "none"}`, "", cmd);
      return;
    }
    if (cmd === "reset-session") {
      sessionStmts = [];
      print("تم تصفير متغيرات الجلسة.", "muted", cmd);
      return;
    }
    if (cmd === "hint") {
      print(task ? (task.hint || "لا يوجد تلميح لهذا التمرين.") : "افتح تمرينًا أولًا من صفحة التمارين.", "muted", cmd);
      return;
    }
    if (cmd === "cat main.go" || cmd === "cat solution.go" || cmd === "code") {
      print(getCode ? getCode() : "// افتح تمرينًا لعرض main.go", "", cmd);
      return;
    }

    busy = true; runBtn.disabled = true; input.disabled = true;
    print("جارٍ التنفيذ…", "muted", cmd);
    const pendingOut = logEl.lastElementChild.querySelector(".term-out");
    const finish = (text, kind = "") => {
      pendingOut.className = "term-out " + kind;
      pendingOut.textContent = text;
      logEl.scrollTop = logEl.scrollHeight;
      busy = false; runBtn.disabled = false; input.disabled = false; input.focus({ preventScroll: true });
    };

    try {
      if (cmd === "tasks" || cmd.startsWith("tasks ")) {
        const tp = cmd.split(/\s+/)[1] || (task ? task.topic : "");
        const list = await api("GET", "/tasks" + (tp ? `?topic=${encodeURIComponent(tp)}` : ""));
        if (!list.length) return finish("لا توجد تمارين مطابقة.", "muted");
        const lines = list.map((t) => `${t.solved ? "✓" : "○"} ${t.id.padEnd(24)} (${t.difficulty}/3)  ${t.title}`);
        finish(lines.join("\n"), "");
        print("لفتح أي تمرين اكتب: cd متبوعًا بمعرّف التمرين.", "muted");
        return;
      }
      const cdMatch = cmd.match(/^(?:cd|open)\s+([\w-]+)$/);
      if (cdMatch) {
        const target = cdMatch[1];
        await api("GET", `/tasks/${target}`);
        finish(`Opening ${target}...`, "ok");
        location.hash = `#/practice/${target}`;
        return;
      }
      if (/^go\s+test\b/.test(cmd)) {
        if (!task) return finish("افتح تمرينًا أولًا لتشغيل الاختبارات عليه.", "muted");
        const rm = cmd.match(/-run(?:=|\s+)([^\s"']+|"[^"]+"|'[^']+')/);
        const filter = rm ? rm[1].replace(/^['"]|['"]$/g, "") : "";
        const code = getCode ? getCode() : task.starter;
        const { result: r, firstSolve } = await api("POST", `/tasks/${task.id}/run`, { code, filter });
        onTestResult && onTestResult(r, firstSolve, filter);
        const out = r.output || (r.ok ? "PASS" : "FAIL");
        return finish(`${out}\n(${r.millis}ms)`, r.ok ? "ok" : "err");
      }
      if (/^go\s+run\b/.test(cmd)) {
        if (getCode && /\bfunc\s+main\s*\(/.test(getCode())) {
          const r = await api("POST", "/playground/run", { code: toMainPkg(getCode()) });
          return finish(r.output || "(لا يوجد إخراج)", r.ok ? "ok" : "err");
        }
        return finish("لا توجد دالة func main() في main.go حاليًا — يمكنك كتابة func main() في المحرر لتشغيلها بـ go run . أو تجربة استدعاء دالتك مباشرة هنا.", "muted");
      }

      /* Live Go REPL evaluation (with current exercise's main.go in scope, even if user wrote func main()!) */
      const baseFiles = {};
      if (getCode) {
        baseFiles["main.go"] = neutralizeUserMain(getCode());
      }

      const looksLikeStmt = /(?:^|[;\n])\s*(?:var|const|type|for|if|switch|select|go|defer)\b|:=|(?:^|[^=!<>])=(?:[^=]|$)|\+\+|--|\bfmt\.Print|\bprintln\s*\(|\bprint\s*\(/.test(cmd);
      let res;
      let savedAsStmt = false;
      if (!looksLikeStmt) {
        res = await api("POST", "/terminal/exec", { files: { ...baseFiles, "repl.go": buildReplProgram(sessionStmts, cmd, true) } });
        if (!res.ok && res.phase === "compile") {
          const fallback = await api("POST", "/terminal/exec", { files: { ...baseFiles, "repl.go": buildReplProgram(sessionStmts, cmd, false) } });
          if (fallback.ok || fallback.phase === "run") { res = fallback; savedAsStmt = fallback.ok; }
        }
      } else {
        res = await api("POST", "/terminal/exec", { files: { ...baseFiles, "repl.go": buildReplProgram(sessionStmts, cmd, false) } });
        savedAsStmt = res.ok;
      }
      if (savedAsStmt && !/\bfmt\.Print|\bprintln\s*\(|\bprint\s*\(/.test(cmd)) {
        sessionStmts.push(cmd);
      }
      const txt = res.output || (res.ok ? "✓ تم التنفيذ" : "(فشل التنفيذ)");
      finish(txt, res.ok ? (res.output ? "" : "muted") : "err");
    } catch (err) {
      finish(err.message || "خطأ غير متوقع", "err");
    }
  }

  return { runCommand: execCommand, focus: () => input.focus({ preventScroll: true }) };
}

/* ---------- routing ---------- */
const routes = [
  [/^#?\/?$/, "home", pageHome],
  [/^#\/topics$/, "topics", pageTopics],
  [/^#\/practice$/, "practice", pagePractice],
  [/^#\/practice\/([\w-]+)$/, "practice", pageTask],
  [/^#\/terminal$/, "terminal", pageTerminal],
  [/^#\/notes$/, "notes", pageNotes],
  [/^#\/playground$/, "playground", pagePlayground],
];
let routeToken = 0;
const afterRender = [];

async function route() {
  const hash = (location.hash || "#/").split("?")[0];
  const token = ++routeToken;
  afterRender.length = 0;
  for (const [re, name, fn] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    $$("#nav-links a").forEach((a) => a.classList.toggle("active", a.dataset.route === name));
    app.innerHTML = `<div class="grid cols-3"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
    try {
      await getTopics();
      const html = await fn(...m.slice(1));
      if (token !== routeToken) return;
      if (typeof html === "string") app.innerHTML = html;
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      afterRender.splice(0).forEach((f) => f());
    } catch (e) {
      if (token !== routeToken) return;
      app.innerHTML = `<div class="card empty"><h3>تعذّر تحميل الصفحة</h3><p>${esc(e.message)}</p><button class="btn" onclick="route()">إعادة المحاولة</button></div>`;
    }
    return;
  }
  location.hash = "#/";
}
window.addEventListener("hashchange", route);
window.route = route;

/* ---------- shared pieces ---------- */
function taskCard(t) {
  return `<a class="card task-card" href="#/practice/${esc(t.id)}">
    <h3>${t.solved ? `<span class="tick">${icon("check")}</span>` : ""}<span>${esc(t.title)}</span></h3>
    <div class="meta"><span class="badge">${esc(topicTitle(t.topic))}</span>${dots(t.difficulty)}<span>${diffName[t.difficulty]}</span></div>
  </a>`;
}

function topicOptions(selected = "", withAll = false) {
  return (withAll ? `<option value="">كل المواضيع</option>` : `<option value="">✨ استنتاج تلقائي من كلامك</option>`) +
    topicsCache.map((t) => `<option value="${t.id}" ${t.id === selected ? "selected" : ""}>${esc(t.order + ". " + t.title)}</option>`).join("");
}

/* ---------- HOME ---------- */
async function pageHome() {
  const [stats, rec] = await Promise.all([api("GET", "/stats"), api("GET", "/recommendations")]);
  const pct = stats.totalTasks ? Math.round((stats.solvedTasks / stats.totalTasks) * 100) : 0;
  const max = Math.max(1, ...stats.activity.map((a) => a.solved));
  const dayName = (d) => new Date(d + "T12:00:00").toLocaleDateString("ar-EG-u-nu-latn", { weekday: "narrow" });

  afterRender.push(() => bindNoteForm($("#home-note"), { onSaved: () => route() }));
  return `
  <section class="hero">
    <span class="eyebrow">تعلّم لغة Go بالتطبيق العملي · يعمل على أي جهاز</span>
    <h1>اكتب. اختبر. أتقن Go&rlm;.</h1>
    <p>أخبر التطبيق بما تعلمته اليوم، وسيعطيك تمارين حقيقية مع تيرمنال تفاعلي لتجربة دوالك واختبارها فورًا.</p>
    <div class="actions">
      <a class="btn light" href="#/practice">ابدأ التمرين التالي ${icon("next")}</a>
      <a class="btn ghost" href="#/terminal">${icon("term")} افتح التيرمنال</a>
      <a class="btn ghost" href="#/playground">الملعب</a>
    </div>
  </section>

  <section class="section">
    <div class="grid cols-4">
      <div class="card stat"><div class="num">${stats.solvedTasks}<small> / ${stats.totalTasks}</small></div><div class="label">تمرين محلول</div><div class="bar"><i style="width:${pct}%"></i></div></div>
      <div class="card stat"><div class="num">${stats.streak}<small> يوم</small></div><div class="label">أيام متتالية من التدريب</div></div>
      <div class="card stat"><div class="num">${stats.topicsLearned}<small> / ${stats.totalTopics}</small></div><div class="label">موضوع تعلمته</div></div>
      <div class="card stat"><div class="num">${stats.notes}</div><div class="label">ملاحظة سجّلتها</div></div>
    </div>
  </section>

  <section class="section">
    <div class="section-head"><h2>ماذا تعلمت اليوم؟</h2><span class="sub">سجّل ما درسته وسأقترح عليك تمارين مناسبة</span></div>
    <div class="card pad-lg" id="home-note">${noteFormHTML({})}</div>
  </section>

  <section class="section">
    <div class="section-head"><h2>تمارين مقترحة لك</h2><span class="sub">${esc(rec.reason)}</span></div>
    ${rec.tasks.length ? `<div class="grid cols-3">${rec.tasks.map(taskCard).join("")}</div>` : `<div class="card empty"><h3>لا توجد اقتراحات الآن</h3><p>علّم موضوعًا جديدًا من صفحة <a href="#/topics">المنهج</a>.</p></div>`}
  </section>

  <section class="section">
    <div class="section-head"><h2>نشاطك آخر ١٤ يومًا</h2></div>
    <div class="card"><div class="chart">${stats.activity.map((a) => `<div class="col" title="${a.date}: ${a.solved}"><i class="${a.solved ? "on" : ""}" style="height:${a.solved ? 12 + (a.solved / max) * 88 : 6}%"></i><span>${dayName(a.date)}</span></div>`).join("")}</div></div>
  </section>`;
}

/* ---------- note form (shared) ---------- */
function noteFormHTML(n) {
  return `<form class="note-form" novalidate>
    <div class="form-row">
      <div class="field"><label>الموضوع</label><select class="input" name="topic">${topicOptions(n.topic || "")}</select></div>
      <div class="field"><label>العنوان (اختياري)</label><input class="input" name="title" maxlength="200" placeholder="مثال: فهمت الـ slices" value="${esc(n.title || "")}"></div>
    </div>
    <div class="field" style="margin-top:14px"><label>ماذا تعلمت؟</label><textarea class="input" name="body" maxlength="20000" placeholder="اكتب بكلماتك بالعربية أو الإنجليزية: مثلًا اتعلمت slices و append و goroutines…">${esc(n.body || "")}</textarea></div>
    <div class="form-actions"><button class="btn" type="submit">${n.id ? "حفظ التعديل" : "احفظ واقترح تمارين"}</button>${n.id ? `<button class="btn soft" type="button" data-cancel>إلغاء</button>` : ""}</div>
  </form>`;
}
function bindNoteForm(host, { id, onSaved, onCancel }) {
  const form = $("form", host);
  $("[data-cancel]", host)?.addEventListener("click", () => onCancel && onCancel());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("button[type=submit]", form);
    const data = Object.fromEntries(new FormData(form));
    if (!data.title.trim() && !data.body.trim()) return toast("اكتب عنوانًا أو نصًا أولًا", "err");
    btn.disabled = true;
    try {
      const res = await api(id ? "PUT" : "POST", id ? `/notes/${id}` : "/notes", data);
      const names = (res?.detected || []).map(topicTitle).filter(Boolean);
      topicsCache = [];
      toast(id ? "تم حفظ التعديل" : names.length ? `تم الحفظ — فُتحت تمارين: ${names.join("، ")} ✓` : "تم حفظ ملاحظتك ✓", "ok");
      onSaved && onSaved();
    } catch (err) { toast(err.message, "err"); btn.disabled = false; }
  });
}

/* ---------- TOPICS ---------- */
async function pageTopics() {
  const topics = await getTopics(true);
  afterRender.push(() => {
    $$(".topic input[type=checkbox]").forEach((cb) => cb.addEventListener("change", async () => {
      try {
        await api("PUT", `/topics/${cb.dataset.id}/learned`, { learned: cb.checked });
        cb.closest(".topic").classList.toggle("done", cb.checked);
        toast(cb.checked ? "تم تعليمه كمتعلَّم — ستظهر تمارينه في الاقتراحات" : "أُزيل من المتعلَّم");
        topicsCache = [];
      } catch (e) { cb.checked = !cb.checked; toast(e.message, "err"); }
    }));
  });
  return `
  <div class="page-head"><h1>المنهج</h1><p>اثنا عشر موضوعًا تغطي أساسيات Go حتى التزامن والـ Generics. علّم ما تعلمته لتُفتح لك تمارينه المقترحة.</p></div>
  <div class="grid cols-3">${topics.map((t) => {
    const pct = t.totalTasks ? Math.round((t.solvedTasks / t.totalTasks) * 100) : 0;
    return `<article class="card topic ${t.learned ? "done" : ""}">
      <div class="top"><div class="no">${t.order}</div><div><h3>${esc(t.title)}</h3><div class="en">${esc(t.english)}</div></div></div>
      <p>${esc(t.summary)}</p>
      <div><div class="bar" style="margin-top:0"><i style="width:${pct}%"></i></div><div class="count" style="margin-top:6px">${t.solvedTasks} / ${t.totalTasks} تمارين · ${t.notes} ملاحظات</div></div>
      <div class="foot">
        <label class="switch"><input type="checkbox" data-id="${t.id}" ${t.learned ? "checked" : ""}> تعلمته</label>
        <a class="btn sm soft" href="#/practice?topic=${t.id}" data-topic="${t.id}">تمارين</a>
      </div>
    </article>`;
  }).join("")}</div>`;
}

/* ---------- PRACTICE LIST ---------- */
const practiceFilters = { topic: "", difficulty: "", status: "", learned: false };
async function pagePractice() {
  const qs = new URLSearchParams(location.hash.split("?")[1] || "");
  if (qs.has("topic")) practiceFilters.topic = qs.get("topic");
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(practiceFilters)) if (v) params.set(k, v);
  const tasks = await api("GET", "/tasks?" + params);
  afterRender.push(() => {
    $$("[data-filter]").forEach((el) => el.addEventListener("change", () => {
      practiceFilters[el.dataset.filter] = el.type === "checkbox" ? el.checked : el.value;
      history.replaceState(null, "", "#/practice");
      route();
    }));
  });
  return `
  <div class="page-head"><h1>التمارين</h1><p>كل تمرين مزوّد بمحرر كود، اختبارات Go حقيقية، وتيرمنال تفاعلي لتجربة دوالك مباشرة.</p></div>
  <div class="filters">
    <select class="input" data-filter="topic">${topicOptions(practiceFilters.topic, true)}</select>
    <select class="input" data-filter="difficulty">${[["", "كل المستويات"], ["1", "سهل"], ["2", "متوسط"], ["3", "متقدّم"]].map(([v, l]) => `<option value="${v}" ${practiceFilters.difficulty === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <select class="input" data-filter="status">${[["", "الكل"], ["todo", "لم تُحل بعد"], ["solved", "المحلولة"]].map(([v, l]) => `<option value="${v}" ${practiceFilters.status === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <label class="chk"><input type="checkbox" data-filter="learned" ${practiceFilters.learned ? "checked" : ""}> مما تعلمته فقط</label>
  </div>
  ${tasks.length ? `<div class="grid cols-3">${tasks.map(taskCard).join("")}</div>` : `<div class="card empty"><h3>لا توجد تمارين بهذه الفلاتر</h3><p>جرّب تغيير الفلاتر أو علّم مواضيع من صفحة المنهج.</p></div>`}`;
}

/* ---------- TASK PAGE (Editor + Tests + Embedded Interactive Terminal) ---------- */
async function pageTask(id) {
  const data = await api("GET", `/tasks/${id}`);
  const t = data.task;
  let editor, saveTimer, running = false, solved = t.solved;

  const saveNow = () => api("PUT", `/tasks/${id}/code`, { code: editor.value }).catch(() => {});

  afterRender.push(() => {
    editor = createEditor($("#editor"), {
      value: data.code,
      onChange: () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 800); },
      onRun: run,
    });
    createTerminal($("#task-terminal"), {
      task: t,
      getCode: () => editor.value,
      onTestResult: (r, firstSolve, filter) => {
        showResult(r, firstSolve);
        if (r.ok && !filter && !solved) { solved = true; $("#solved-badge").hidden = false; }
      },
    });
    $("#run").addEventListener("click", run);
    $("#reset").addEventListener("click", async () => {
      if (!confirm("سيتم حذف كودك وإعادة الكود الابتدائي. متأكد؟")) return;
      try { const r = await api("POST", `/tasks/${id}/reset`, {}); editor.value = r.code; $("#result").innerHTML = ""; toast("تمت إعادة التمرين"); } catch (e) { toast(e.message, "err"); }
    });
    $("#show-solution").addEventListener("click", async () => {
      if (!$("#solution-box").hidden) { $("#solution-box").hidden = true; return; }
      if (!data.solutionViewed && !solved && !confirm("جرّب أكثر قبل أن تنظر للحل! هل تريد عرضه الآن؟")) return;
      try {
        const r = await api("GET", `/tasks/${id}/solution`);
        $("#solution-code").innerHTML = highlight(r.solution);
        $("#solution-box").hidden = false;
        $("#solution-box").scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch (e) { toast(e.message, "err"); }
    });
    $("#copy-solution").addEventListener("click", () => { navigator.clipboard?.writeText($("#solution-code").textContent); toast("تم النسخ"); });
  });

  async function run() {
    if (running) return;
    running = true;
    const btn = $("#run");
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> جارٍ التشغيل…`;
    clearTimeout(saveTimer);
    try {
      const { result: r, firstSolve } = await api("POST", `/tasks/${id}/run`, { code: editor.value });
      showResult(r, firstSolve);
      if (r.ok && !solved) { solved = true; $("#solved-badge").hidden = false; }
    } catch (e) { toast(e.message, "err"); }
    running = false; btn.disabled = false; btn.innerHTML = `${icon("play")} تشغيل الاختبارات`;
  }

  function showResult(r, firstSolve) {
    const box = $("#result");
    let html;
    if (r.phase === "compile" && !r.ok) {
      html = `<div class="result fail"><h3>${icon("x")} خطأ في الترجمة<span class="ms">${r.millis}ms</span></h3><pre class="out err">${esc(r.output)}</pre></div>`;
    } else {
      const passed = (r.tests || []).filter((x) => x.passed).length, total = (r.tests || []).length;
      const head = r.ok ? `أحسنت! نجحت كل الاختبارات (${passed}/${total})` : r.timedOut ? "انتهى الوقت — هل هناك حلقة لا تنتهي أو قناة لم تُغلق؟" : `نجح ${passed} من ${total}`;
      html = `<div class="result ${r.ok ? "pass" : "fail"}"><h3>${icon(r.ok ? "check" : "x")} ${head}<span class="ms">${r.millis}ms</span></h3>
        ${total ? `<ul class="tests">${r.tests.map((x) => `<li class="${x.passed ? "" : "bad"}"><span class="tick">${icon(x.passed ? "check" : "x")}</span>${esc(x.name)}</li>`).join("")}</ul>` : ""}
        ${!r.ok && r.output ? `<pre class="out err">${esc(r.output)}</pre>` : ""}
        ${r.ok ? `<div class="task-actions"><button class="btn" id="next-task">التمرين التالي ${icon("next")}</button></div>` : ""}</div>`;
    }
    box.innerHTML = html;
    if (r.ok) {
      if (firstSolve) toast("تمرين محلول! 🎉", "ok");
      $("#next-task")?.addEventListener("click", goNext);
    }
  }

  async function goNext() {
    const list = await api("GET", "/tasks");
    const idx = list.findIndex((x) => x.id === id);
    const next = [...list.slice(idx + 1), ...list.slice(0, idx)].find((x) => !x.solved && x.id !== id);
    if (next) location.hash = `#/practice/${next.id}`;
    else { toast("أنهيت كل التمارين! 🎉", "ok"); location.hash = "#/"; }
  }

  return `
  <div class="crumbs"><a href="#/practice">التمارين</a><span>›</span><span>${esc(topicTitle(t.topic))}</span></div>
  <div class="task-layout">
    <section class="card desc-card pad-lg">
      <div class="task-title"><h1>${esc(t.title)}</h1><span class="tick" id="solved-badge" ${t.solved ? "" : "hidden"} title="تم الحل">${icon("check")}</span></div>
      <div class="meta" style="display:flex;gap:10px;align-items:center;margin-bottom:18px"><span class="badge">${esc(topicTitle(t.topic))}</span>${dots(t.difficulty)}<span class="sub" style="color:var(--muted);font-size:.85rem">${diffName[t.difficulty]}</span></div>
      <div class="md">${md(t.description)}</div>
      ${t.hint ? `<details class="hint"><summary>${icon("bulb")} تلميح</summary><div class="md">${md(t.hint)}</div></details>` : ""}
      <div class="task-actions"><button class="btn soft sm" id="show-solution">${icon("eye")} الحل النموذجي</button></div>
      <div id="solution-box" hidden style="margin-top:14px"><div class="md"><pre id="solution-code"></pre></div><button class="btn soft sm" id="copy-solution">${icon("copy")} نسخ</button></div>
    </section>
    <section>
      <div class="editor-card">
        <div class="editor-bar"><div class="dots3"><i></i><i></i><i></i></div><span class="fname">main.go</span>
          <div class="tools"><button class="btn sm ghost" id="reset" title="إعادة الكود الابتدائي">${icon("reset")} إعادة</button><button class="btn sm light" id="run">${icon("play")} تشغيل الاختبارات</button></div></div>
        <div id="editor"></div>
      </div>
      <p class="hint-line">اختصار: <span class="kbd" style="color:var(--muted);border-color:var(--line);background:var(--royal-tint)">Ctrl</span> + <span class="kbd" style="color:var(--muted);border-color:var(--line);background:var(--royal-tint)">Enter</span> للتشغيل · وجرّب استدعاء دالتك مباشرة في التيرمنال بالأسفل</p>
      <div id="result"></div>
      <div id="task-terminal"></div>
    </section>
  </div>`;
}

/* ---------- STANDALONE TERMINAL PAGE ---------- */
async function pageTerminal() {
  const tasks = await api("GET", "/tasks");
  let selectedTask = null;
  let currentCode = "";

  afterRender.push(() => {
    const picker = $("#term-task-picker");
    const host = $("#standalone-terminal");
    const mount = async (taskId) => {
      if (taskId) {
        const d = await api("GET", `/tasks/${taskId}`);
        selectedTask = d.task;
        currentCode = d.code;
      } else {
        selectedTask = null;
        currentCode = "";
      }
      const term = createTerminal(host, {
        task: selectedTask,
        getCode: selectedTask ? () => currentCode : null,
        tall: true,
      });
      term.focus();
    };
    picker.addEventListener("change", () => mount(picker.value));
    $("#open-picked-task").addEventListener("click", () => {
      if (picker.value) location.hash = `#/practice/${picker.value}`;
    });
    mount("");
  });

  return `
  <div class="page-head"><h1>تيرمنال Go التفاعلي</h1><p>نفّذ تعبيرات وأوامر Go مباشرة، أو اختر أي تمرين لتحميل كودك وتجربة دواله وتشغيل <code>go test -v</code> عليه.</p></div>
  <div class="filters">
    <select class="input" id="term-task-picker" style="min-width:260px">
      <option value="">— جلسة Go حرّة (بدون تمرين محدد) —</option>
      ${tasks.map((t) => `<option value="${esc(t.id)}">${t.solved ? "✓ " : ""}${esc(topicTitle(t.topic) + " › " + t.title)} (${esc(t.id)})</option>`).join("")}
    </select>
    <button class="btn soft sm" id="open-picked-task" type="button">فتح محرر التمرين</button>
  </div>
  <div id="standalone-terminal"></div>`;
}

/* ---------- NOTES ---------- */
let notesFilter = "";
async function pageNotes() {
  const notes = await api("GET", "/notes" + (notesFilter ? `?topic=${notesFilter}` : ""));
  const byId = Object.fromEntries(notes.map((n) => [n.id, n]));
  afterRender.push(() => {
    $("[data-filter-topic]").addEventListener("change", (e) => { notesFilter = e.target.value; route(); });
    $("#new-note").addEventListener("click", () => openForm({}));
    $$("[data-edit]").forEach((b) => b.addEventListener("click", () => openForm(byId[b.dataset.edit])));
    $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("حذف هذه الملاحظة؟")) return;
      try { await api("DELETE", `/notes/${b.dataset.del}`); toast("تم الحذف"); topicsCache = []; route(); } catch (e) { toast(e.message, "err"); }
    }));
  });
  function openForm(n) {
    const host = $("#note-form-host");
    host.hidden = false;
    host.innerHTML = noteFormHTML(n);
    bindNoteForm(host, { id: n.id, onSaved: () => route(), onCancel: () => { host.hidden = true; host.innerHTML = ""; } });
    $("textarea", host).focus();
    host.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  return `
  <div class="page-head"><h1>ملاحظاتي</h1><p>دفتر تعلّمك الشخصي. كل ملاحظة تضيفها تعلّم مواضيعها تلقائيًا وتفتح لك تمارينها.</p></div>
  <div class="filters"><select class="input" data-filter-topic>${topicOptions(notesFilter, true)}</select><button class="btn" id="new-note">${icon("plus")} ملاحظة جديدة</button></div>
  <div class="card pad-lg" id="note-form-host" hidden style="margin-bottom:20px"></div>
  ${notes.length ? `<div class="grid cols-2">${notes.map((n) => `<article class="card note">
      <h3>${esc(n.title)}</h3>
      <div class="when">${n.topic ? `<span class="badge">${esc(topicTitle(n.topic))}</span> · ` : ""}${fmtDate(n.updatedAt)}</div>
      <div class="body">${inline(n.body)}</div>
      <div class="actions"><button class="btn sm soft" data-edit="${n.id}">${icon("edit")} تعديل</button><button class="btn sm danger-soft" data-del="${n.id}">${icon("trash")} حذف</button></div>
    </article>`).join("")}</div>` : `<div class="card empty"><h3>لا توجد ملاحظات بعد</h3><p>اكتب أول ملاحظة عما تعلمته اليوم.</p></div>`}`;
}

/* ---------- PLAYGROUND ---------- */
const DEFAULT_PLAY = `package main

import "fmt"

func main() {
\tlangs := []string{"Go", "Rust", "Zig"}
\tfor i, l := range langs {
\t\tfmt.Printf("%d. %s\\n", i+1, l)
\t}
}
`;
async function pagePlayground() {
  let editor;
  const run = async () => {
    const btn = $("#run");
    btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> جارٍ التشغيل…`;
    try {
      const r = await api("POST", "/playground/run", { code: editor.value });
      const label = r.ok ? "اكتمل التنفيذ" : r.phase === "compile" ? "خطأ في الترجمة" : "انتهى بخطأ";
      $("#out").innerHTML = `<div class="result ${r.ok ? "pass" : "fail"}"><h3>${icon(r.ok ? "check" : "x")} ${label}<span class="ms">${r.millis}ms</span></h3><pre class="out ${r.ok ? "" : "err"}">${esc(r.output || "(لا يوجد إخراج)")}</pre></div>`;
    } catch (e) { toast(e.message, "err"); }
    btn.disabled = false; btn.innerHTML = `${icon("play")} تشغيل`;
  };
  afterRender.push(() => {
    editor = createEditor($("#editor"), {
      value: localStorage.getItem("golearn.play") || DEFAULT_PLAY, tall: true,
      onChange: (v) => localStorage.setItem("golearn.play", v), onRun: run,
    });
    $("#run").addEventListener("click", run);
    $("#reset").addEventListener("click", () => { editor.value = DEFAULT_PLAY; localStorage.removeItem("golearn.play"); });
  });
  return `
  <div class="page-head"><h1>الملعب</h1><p>جرّب أي برنامج Go كامل بحرية، سواء محليًا أو عبر السحابة من أي جهاز.</p></div>
  <div class="editor-card">
    <div class="editor-bar"><div class="dots3"><i></i><i></i><i></i></div><span class="fname">main.go</span>
      <div class="tools"><button class="btn sm ghost" id="reset">${icon("reset")} إعادة</button><button class="btn sm light" id="run">${icon("play")} تشغيل</button></div></div>
    <div id="editor"></div>
  </div>
  <p class="hint-line">اختصار: Ctrl + Enter للتشغيل</p>
  <div id="out"></div>`;
}

/* ---------- start ---------- */
route();
