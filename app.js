"use strict";
const API = "https://api.github.com";
const WORKFLOW = "nippo.yml";
const DEFAULT_REPO = "eikyo-biz/cocona-report";
const $ = (s) => document.querySelector(s);
// 確認・お知らせはアプリ内の画面で出す（アプリ内ブラウザ等では confirm が出ずに自動でキャンセルになるため）
function ask(msg, yes = "OK", one = false) {
  return new Promise((resolve) => {
    const d = $("#askDlg"), done = (v) => { d.close(); resolve(v); };
    $("#askMsg").textContent = msg; $("#askYes").textContent = yes; $("#askNo").classList.toggle("hidden", one);
    $("#askYes").onclick = () => done(true); $("#askNo").onclick = () => done(false);
    d.oncancel = (e) => { e.preventDefault(); done(false); };
    d.showModal();
  });
}
const note = (msg) => ask(msg, "OK", true);

// ── 設定（同じサイトの他のアプリと混ざらないよう nippo_ を付けて保存） ──
const mem = {};
let storageOk = true;
const store = {
  get(k) { try { const v = localStorage.getItem(k); if (v !== null) return v; } catch {} return mem[k] || ""; },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch { storageOk = false; } },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch {} },
};
// ブラウザが容量整理で設定を消さないよう、保存データの保持を依頼する
navigator.storage?.persist?.().catch(() => {});
// 旧アプリの名前（token）で保存したトークンは、nippo_token が無いときに一度だけ引き継ぐ。
// 同じサイトの家電リサイクル伝票アプリも以前は token を使っていたので、その設定（処理用リポジトリが recycle-ocr）は引き継がない
if (!store.get("nippo_token") && store.get("token") && !/\/recycle-ocr$/.test(store.get("repo"))) store.set("nippo_token", store.get("token"));
function cfg() { return { repo: store.get("nippo_repo") || DEFAULT_REPO, token: store.get("nippo_token") }; }
function mailTo() { try { return JSON.parse(store.get("nippo_mailTo") || "[]"); } catch { return []; } }
function updateUI() {
  const c = cfg();
  $("#fetchBtn").disabled = busy || !c.token;
  $("#why").textContent = c.token ? "" : "※ 右上の歯車から「GitHub アクセストークン」を入力して保存してください";
  $("#viewBtn").disabled = busy || !report;
  $("#mailBtn").disabled = busy || !report;
  $("#clearBtn").disabled = busy || !report;
  $("#ledgerBtn").disabled = busy || !c.token;
  $("#ledgerView").disabled = busy || !ledger;
}
function renderMail() {
  $("#mailList").innerHTML = "";
  mailTo().forEach((addr, i) => {
    const li = document.createElement("li");
    li.innerHTML = "<span></span><button class=\"small\">削除</button>";
    li.querySelector("span").textContent = addr;
    li.querySelector("button").onclick = () => { const l = mailTo(); l.splice(i, 1); store.set("nippo_mailTo", JSON.stringify(l)); renderMail(); updateUI(); };
    $("#mailList").appendChild(li);
  });
}
// 定時送信：設定（送信する／しない・送信先）は処理用リポジトリの schedule.json に置く。
// 送信はタクシー日報の一連の処理（taxi\scripts\login.py）の最後に cocona_report.py が行う（時刻はアプリでは登録しない）
const SCHEDULE = "schedule.json";
let teiji = null, teijiDirty = false, teijiMails = ""; // teiji = {enabled}、teijiMails = 登録済みの送信先
function renderTeiji() {
  $("#teijiText").textContent = teiji?.enabled ? "毎朝タクシー日報に続けて前日の日報を送信" + (teijiDirty ? "（未保存）" : "") : "定時送信：未登録" + (teijiDirty ? "（未保存）" : "");
  $("#teijiBtn").textContent = teiji?.enabled ? "定時送信の登録を変更" : "定時送信を登録";
}
async function loadTeiji() {
  teiji = null; teijiDirty = false; renderTeiji();
  if (!cfg().token) return;
  try {
    const f = await gh(`/contents/${SCHEDULE}?ref=main`, { allow404: true });
    if (f) { const j = JSON.parse(new TextDecoder().decode(unb64(f.content))); teiji = { enabled: !!j.enabled }; teijiMails = JSON.stringify(j.mail_to || []); }
  } catch { $("#teijiText").textContent = "定時送信の登録内容を読めませんでした"; return; }
  renderTeiji();
}
async function saveTeiji() {
  const body = JSON.stringify({ enabled: !!teiji?.enabled, mail_to: mailTo() }, null, 2) + String.fromCharCode(10);
  const cur = await gh(`/contents/${SCHEDULE}?ref=main`, { allow404: true });
  await gh(`/contents/${SCHEDULE}`, { method: "PUT", body: { message: "定時送信の設定を変更", branch: "main", sha: cur?.sha,
    content: btoa(String.fromCharCode(...new TextEncoder().encode(body))) } });
  teijiDirty = false;
}
$("#teijiBtn").onclick = () => {
  $("#teijiOff").classList.toggle("hidden", !teiji?.enabled);
  $("#teijiDlg").showModal();
};
$("#teijiCancel").onclick = () => $("#teijiDlg").close();
$("#teijiOk").onclick = () => { teiji = { enabled: true }; teijiDirty = true; renderTeiji(); $("#teijiDlg").close(); };
$("#teijiOff").onclick = () => { teiji = { enabled: false }; teijiDirty = true; renderTeiji(); $("#teijiDlg").close(); };
$("#openSettings").onclick = () => { const c = cfg(); $("#repo").value = c.repo; $("#token").value = c.token; renderMail(); $("#settingsDlg").showModal(); loadTeiji(); };
$("#closeSettings").onclick = $("#cancelCfg").onclick = () => $("#settingsDlg").close();
$("#saveCfg").onclick = async () => {
  const repo = $("#repo").value.trim(), token = $("#token").value.trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return note("処理用リポジトリは「ユーザー名/リポジトリ名」の形で入力してください");
  if (!token) return note("GitHub アクセストークンを入力してください");
  store.set("nippo_repo", repo); store.set("nippo_token", token);
  if (!storageOk) note("このブラウザでは設定を保存できません。シークレットモードを使っていないか確認してください。");
  // 定時送信：時刻を変えたとき、または登録中に送信先を変えたときは、登録内容（時刻・送信先）を保存し直す
  const mails = JSON.stringify(mailTo());
  if (teijiDirty || (teiji?.enabled && mails !== teijiMails)) {
    if (teiji?.enabled && !mailTo().length) return note("定時送信には送信先のメールアドレスを登録してください");
    const b = $("#saveCfg"); b.disabled = true; b.textContent = "保存中…";
    try { await saveTeiji(); teijiMails = mails; }
    catch (e) { return note("定時送信の登録に失敗しました（" + e.message + "）"); }
    finally { b.disabled = false; b.textContent = "保存"; }
    note(teiji.enabled ? "定時送信を登録しました。毎朝タクシー日報に続けて前日の日報を送信します。" : "定時送信をやめました。");
  }
  $("#settingsDlg").close(); updateUI();
};
$("#mailAdd").onclick = () => {
  const a = $("#mailInput").value.trim();
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(a)) return note("メールアドレスの形式が正しくありません");
  const l = mailTo(); if (l.includes(a)) return note("このアドレスは登録済みです");
  l.push(a); store.set("nippo_mailTo", JSON.stringify(l)); $("#mailInput").value = ""; renderMail(); updateUI();
};

// ── サーバー通信 ──
// 応答に顧客データが入るので、Chrome のキャッシュに残さない（no-store）。状態確認で古い内容を読むこともない
async function gh(path, opt = {}) {
  const c = cfg(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90000);
  const headers = { Authorization: "Bearer " + c.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (opt.body) headers["Content-Type"] = "application/json";
  let r, text;
  try {
    r = await fetch(API + `/repos/${c.repo}` + path, { method: opt.method || "GET", headers, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: "no-store", signal: ctl.signal });
    text = await r.text();
  } catch (e) {
    throw new Error(e.name === "AbortError" ? "通信が応答しません（電波・Wi-Fiを確認）" : "通信できません（電波・Wi-Fi・設定を確認）");
  } finally { clearTimeout(timer); }
  if (r.ok) return r.status === 204 || !text ? null : JSON.parse(text);
  if (opt.allow404 && r.status === 404) return null;
  throw new Error(`サーバーエラー ${r.status}: ${text.slice(0, 160)}`);
}
function unb64(s) {
  const bin = atob(s.replace(/\s/g, "")), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const prog = {
  t0: 0, timer: null, stoppable: false,
  open(title, stoppable) {
    this.t0 = Date.now(); $("#progTitle").textContent = title; $("#bar").className = "bar"; $("#errMsg").classList.add("hidden");
    this.stoppable = stoppable; $("#closeProg").disabled = !stoppable; $("#closeProg").textContent = stoppable ? "キャンセル" : "処理中…"; this.set(3, "準備中…");
    this.timer = setInterval(() => $("#elapsed").textContent = `${Math.round((Date.now() - this.t0) / 1000)}秒`, 1000);
    $("#progDlg").showModal();
  },
  set(p, stage) { $("#barFill").style.width = Math.min(100, p) + "%"; if (stage) $("#stage").textContent = stage; },
  noStop() { this.stoppable = false; $("#closeProg").disabled = true; },
  abort() { clearInterval(this.timer); this.stoppable = false; $("#progDlg").close(); },
  finish(ok, msg, nextLabel, nextFn) {
    clearInterval(this.timer); this.stoppable = false;
    progNext = nextFn || null;
    if (ok) { this.set(100, msg); $("#bar").className = "bar ok"; }
    else { $("#bar").className = "bar err"; $("#stage").textContent = "エラーで中断しました"; $("#errMsg").textContent = msg; $("#errMsg").classList.remove("hidden"); }
    $("#closeProg").disabled = false; $("#closeProg").textContent = nextLabel || "閉じる";
  },
};
let progNext = null;
$("#closeProg").onclick = () => {
  if (prog.stoppable) { // 実行中ならキャンセルを受け付ける
    cancelJob = true; prog.noStop();
    $("#closeProg").textContent = "キャンセル中…"; $("#stage").textContent = "キャンセル中…";
    return;
  }
  $("#progDlg").close(); if (progNext) { const f = progNext; progNext = null; f(); }
};
$("#progDlg").addEventListener("cancel", (e) => { if (busy) e.preventDefault(); });

const CANCELLED = new Error("キャンセルしました");
let cancelJob = false;
// 実行中の処理を止める（COCONA は処理側の finally でログアウトする）。止まるまで時間がかかるので、
// 画面は先に閉じ、止まるのを裏で待ってから処理記録と送信データを消す
async function stopRun(branch) {
  const find = async () => (await gh(`/actions/workflows/${WORKFLOW}/runs?branch=${encodeURIComponent(branch)}&per_page=5`)).workflow_runs[0];
  let run = null;
  for (let i = 0; i < 10 && !run; i++) { run = await find(); if (!run) await sleep(2000); }
  if (run && run.status !== "completed") { try { await gh(`/actions/runs/${run.id}/cancel`, { method: "POST" }); } catch {} }
  (async () => {
    try {
      for (let i = 0; i < 60; i++) {
        run = await find();
        if (run?.status === "completed") { await gh(`/actions/runs/${run.id}`, { method: "DELETE", allow404: true }); break; }
        await sleep(3000);
      }
    } catch {}
    try { await gh(`/git/refs/heads/${branch}`, { method: "DELETE", allow404: true }); } catch {}
  })();
}
// 一時ブランチに依頼を置いて処理を起動し、結果を受け取って、送信データと処理記録を消す
async function runJob(request, stageText, limitSec = 300) {
  const n = new Date(), p2 = (x) => String(x).padStart(2, "0");
  const jobId = `${n.getFullYear()}${p2(n.getMonth() + 1)}${p2(n.getDate())}${p2(n.getHours())}${p2(n.getMinutes())}${p2(n.getSeconds())}-` + Math.random().toString(36).slice(2, 6).padEnd(4, "0");
  const branch = `job/${jobId}`;
  let runId = null, sent = false, wake = null;
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}
  try {
    prog.set(8, stageText);
    const main = await gh("/git/ref/heads/main");
    const base = await gh(`/git/commits/${main.object.sha}`);
    const tree = [{ path: "in/request.json", mode: "100644", type: "blob", content: JSON.stringify(request) }];
    const t = await gh("/git/trees", { method: "POST", body: { base_tree: base.tree.sha, tree } });
    const c = await gh("/git/commits", { method: "POST", body: { message: `job ${jobId}`, tree: t.sha, parents: [main.object.sha] } });
    await gh("/git/refs", { method: "POST", body: { ref: `refs/heads/${branch}`, sha: c.sha } });
    sent = true;
    if (cancelJob) throw CANCELLED;
    await gh(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: { ref: branch, inputs: { job_id: jobId } } });
    const r0 = Date.now(); let run = null;
    while (true) {
      await sleep(3000);
      if (cancelJob) throw CANCELLED;
      const sec = (Date.now() - r0) / 1000;
      if (sec > limitSec) throw new Error(`時間切れ（${Math.round(limitSec / 60)}分）`);
      prog.set(15 + 70 * (1 - Math.exp(-sec / (limitSec > 300 ? 60 : 20))), stageText);
      const rs = await gh(`/actions/workflows/${WORKFLOW}/runs?branch=${encodeURIComponent(branch)}&per_page=5`);
      run = rs.workflow_runs[0];
      if (!run) continue;
      runId = run.id;
      if (run.status === "completed") break;
    }
    if (cancelJob) throw CANCELLED;
    prog.noStop();
    if (run.conclusion !== "success") throw new Error(`処理に失敗しました（${run.conclusion}）。\nしばらくしてからもう一度お試しください。続く場合は管理者に連絡してください。`);
    prog.set(90, "結果を受信中…");
    const ref = await gh(`/git/ref/heads/${branch}`);
    const head = await gh(`/git/commits/${ref.object.sha}`);
    const files = (await gh(`/git/trees/${head.tree.sha}?recursive=1`)).tree.filter((x) => x.path.startsWith("out/"));
    const get = async (sha) => unb64((await gh(`/git/blobs/${sha}`)).content);
    const json = async (name) => JSON.parse(new TextDecoder().decode(await get(files.find((x) => x.path === name).sha)));
    const res = await json("out/result.json");
    const out = { res };
    if (files.some((x) => x.path === "out/data.json")) out.data = await json("out/data.json");
    prog.set(97, "送信データを削除中…");
    await gh(`/actions/runs/${runId}`, { method: "DELETE", allow404: true });
    await gh(`/git/refs/heads/${branch}`, { method: "DELETE", allow404: true });
    return out;
  } catch (e) {
    if (sent && e === CANCELLED) { try { await stopRun(branch); } catch {} throw e; }
    if (sent) { try { await gh(`/git/refs/heads/${branch}`, { method: "DELETE", allow404: true }); } catch {} }
    throw e;
  } finally {
    try { await wake?.release(); } catch {}
  }
}

// ── 取得・表示・メール送信 ──
const DRAFT = "nippo_draft";
let report = null, busy = false; // report = {data} 作成した日報はこのタブレットにだけ保存し、終了で消す
function saveDraft() { if (report) store.set(DRAFT, JSON.stringify(report)); else store.del(DRAFT); }
function reportLabel() {
  const d = report.data, y = d.date.replace(/-/g, "");
  return `作業日報_${y}（清掃 ${d.seisou.length}件・点検 ${d.tenken.length}件）`;
}
async function act(title, fn, stoppable = false) {
  busy = true; cancelJob = false; updateUI(); prog.open(title, stoppable);
  try {
    const r = await fn();
    if (typeof r === "string") prog.finish(true, r); else prog.finish(true, r.msg, r.next, r.after);
  } catch (e) { if (e === CANCELLED) prog.abort(); else prog.finish(false, e.message); }
  finally { busy = false; updateUI(); }
}
$("#fetchBtn").onclick = async () => {
  const d = $("#workDate").value;
  if (!d) return note("作業日を選んでください");
  act("日報作成", async () => {
    const r = await runJob({ mode: "fetch", date: d }, `${d.replace(/-/g, "/")} の日報作成中`);
    if (r.res.error) throw new Error(r.res.error);
    report = { data: r.data }; saveDraft();
    $("#status").textContent = reportLabel();
    return { msg: `作成しました：${reportLabel()}`, next: "日報を表示", after: openView };
  }, true);
};

// 日報の表示：Excel と同じ並びの紙面をアプリ内に表示する（表示だけで編集はしない。列の定義は build_nippo.py と合わせる）
const AREAS = ["下田営業所", "南伊豆支店", "河津支店", "東伊豆支店", "伊東", "松崎支店", "西伊豆支店", "地区外"]; // COCONA から取れないときの予備
const SUM_KEYS = ["main", "touyaku", "plate", "sonota", "uriage", "genkin"];
// [キー, 見出し, 幅px, 書式] n=数値 c=中央 t=折り返し b=太字
const VIEW_COLS = {
  seisou: [["area", "地区", 84, "c"], ["customer_no", "顧客番号", 64, "c"], ["name", "得意先", 124, "t"], ["address", "設置場所", 160, "t"],
    ["tantou", "担当", 54, "c"], ["persons", "人槽", 40, "n"], ["volume", "処理量(㎥)", 52, "n"], ["paren", "( )内記入値", 54, "n"],
    ["main", "清掃", 66, "n"], ["touyaku", "投薬", 54, "n"], ["plate", "プレート", 54, "n"], ["sonota", "その他", 54, "n"],
    ["uriage", "売上額", 68, "nb"], ["genkin", "現金入金", 62, "n"], ["bikou", "備考", 170, "t"]],
  tenken: [["area", "地区", 84, "c"], ["customer_no", "顧客番号", 64, "c"], ["name", "得意先", 136, "t"], ["address", "設置場所", 200, "t"],
    ["tantou", "点検者", 54, "c"], ["persons", "人槽", 40, "n"], ["main", "点検", 66, "n"], ["touyaku", "投薬", 54, "n"],
    ["plate", "プレート", 54, "n"], ["sonota", "その他", 54, "n"], ["uriage", "売上額", 68, "nb"], ["genkin", "現金入金", 62, "n"],
    ["bikou", "備考", 170, "t"]],
};
let edit = null; // 表示中の日報のデータ
const toNum = (v) => { const n = parseFloat(String(v ?? "").replace(/[,¥円\s]/g, "")); return isNaN(n) ? 0 : n; };
const fmt = (n) => n ? n.toLocaleString("ja-JP") : "";
const showVal = (key, v) => SUM_KEYS.includes(key) && v !== "" && !isNaN(Number(v)) ? fmt(Number(v)) : (v ?? "");
function wareki(ds) { const [y, m, d] = ds.split("-").map(Number); return `令和${y - 2018}年${m}月${d}日`; }
function peopleLabel(rows, label) {
  const groups = new Map();
  rows.forEach((r) => {
    const t = String(r.tantou ?? "").trim(); if (!t) return;
    const a = r.area || ""; if (!groups.has(a)) groups.set(a, []);
    if (!groups.get(a).includes(t)) groups.get(a).push(t);
  });
  if (groups.size <= 1) return `${label}：` + [...groups.values()].flat().join("・");
  return `${label}：` + [...groups].map(([a, l]) => `${l.join("・")}（${a}）`).join("／");
}
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
const areaList = () => edit.areas?.length ? edit.areas : AREAS;
function areaOrder(rows) {
  const a = [...new Set(rows.map((r) => r.area || "地区なし"))], order = areaList();
  return a.sort((p, q) => { const i = order.indexOf(p), j = order.indexOf(q); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j) || p.localeCompare(q, "ja"); });
}
function refreshSums(kind) {
  const rows = edit[kind], box = $(`#view_${kind}`);
  if (!rows.length) return;
  box.querySelectorAll("[data-sum]").forEach((c) => {
    const [area, key] = c.dataset.sum.split("|");
    c.textContent = fmt(rows.filter((r) => !area || (r.area || "地区なし") === area).reduce((t, r) => t + toNum(r[key]), 0));
  });
  box.querySelector(".people").textContent = peopleLabel(rows, kind === "seisou" ? "記入者" : "点検者");
}
function makeCell(row, [key, , , f]) {
  const td = el("td", f.includes("n") ? "n" : f.includes("c") ? "c" : "", String(showVal(key, row[key])));
  if (f.includes("b")) td.classList.add("b");
  return td;
}
function renderSection(kind, title) {
  const cols = VIEW_COLS[kind], rows = edit[kind], box = el("section", "paper"); box.id = `view_${kind}`;
  if (!rows.length) { // 0件のときは表を作らない
    box.append(el("p", "zero", `${edit.date.replace(/-/g, "/")} の${kind === "seisou" ? "清掃" : "点検"}は０件です`));
    return box;
  }
  box.appendChild(el("h3", "", title));
  const meta = el("div", "meta");
  meta.append(el("span", "", `作業日：${wareki(edit.date)}`), el("span", "people"));
  box.appendChild(meta);
  const t = el("table"), cg = el("colgroup");
  cols.forEach((c) => { const x = el("col"); x.style.width = c[2] + "px"; cg.appendChild(x); });
  t.appendChild(cg);
  const hr = t.insertRow(); cols.forEach((c) => hr.appendChild(el("th", "", c[1])));
  const firstSum = cols.findIndex((c) => SUM_KEYS.includes(c[0]));
  const sumRow = (cls, label, area) => {
    const tr = t.insertRow(); tr.className = cls;
    const c = tr.insertCell(); c.colSpan = firstSum; c.textContent = label;
    cols.slice(firstSum).forEach(([key]) => { const x = tr.insertCell(); if (SUM_KEYS.includes(key)) x.dataset.sum = `${area}|${key}`; });
  };
  areaOrder(rows).forEach((a) => {
    const list = rows.filter((r) => (r.area || "地区なし") === a);
    list.forEach((row) => { const tr = t.insertRow(); cols.forEach((c) => tr.appendChild(makeCell(row, c))); });
    sumRow("sub", `${a} 小計（${list.length}件）`, a);
  });
  sumRow("total", `合　計（${rows.length}件）`, "");
  box.appendChild(t);
  return box;
}
function renderView() {
  const b = $("#viewBody"), top = b.scrollTop, left = b.scrollLeft;
  b.replaceChildren(renderSection("seisou", "清 掃 作 業 日 報（売上）"), renderSection("tenken", "点 検 作 業 日 報（売上）"));
  refreshSums("seisou"); refreshSums("tenken");
  b.scrollTop = top; b.scrollLeft = left;
}
function openView() {
  edit = report.data;
  $("#viewTitle").textContent = `作業日報 ${wareki(edit.date)}`;
  renderView();
  $("#viewScreen").classList.remove("hidden");
  $("#viewBody").scrollTop = 0;
}
$("#viewBtn").onclick = openView;
$("#viewClose").onclick = () => $("#viewScreen").classList.add("hidden");
$("#mailBtn").onclick = () => {
  const to = mailTo();
  if (!to.length) return note("右上の歯車から送信先メールアドレスを登録してください");
  $("#mailToText").textContent = to.join("、");
  $("#mailDlg").showModal();
};
$("#closeMail").onclick = () => $("#mailDlg").close();
$("#sendNow").onclick = () => {
  const to = mailTo();
  $("#mailDlg").close();
  act("メール送信", async () => {
    const r = await runJob({ mode: "mail", data: report.data, mail_to: to }, "メールを送信中…");
    if (r.res.error) throw new Error(r.res.error);
    resetReport();
    return `メールを送信しました（${r.res.mail_sent}件）`;
  });
};
// データを消して初期状態に戻す
function resetReport() {
  report = null; saveDraft();
  $("#workDate").value = today;
  $("#status").textContent = "";
  updateUI();
}
$("#clearBtn").onclick = async () => { if (await ask("日報のデータを削除しますか？", "データ削除")) resetReport(); };

// ── 売掛台帳：期間中に作業完了した作業の一覧に、COCONA の請求額・入金額を付けて表示する（読み取りのみ・この画面の中だけで持つ） ──
let ledger = null;
const ledgerView = { kind: "seisou", filter: "all" };
// [キー, 見出し, 書式, 列幅]（列幅を決めておき、タブを切り替えても列の幅が変わらないようにする。得意先は残りの幅）
const LEDGER_COLS = [["date", "作業日", "c", "7.5em"], ["work_no", "作業No", "c", "7.5em"], ["kind", "種別", "c", "4.5em"], ["name", "得意先", "", ""],
  ["tantou", "担当", "c", "5.5em"], ["seikyu", "請求額", "n", "7em"], ["nyukin", "入金額", "n", "7em"], ["nyukin_date", "入金日", "c", "7.5em"],
  ["mishu", "未収額", "n", "7em"]];
const slash = (d) => (d || "").replace(/-/g, "/");
function ledgerLabel() {
  return `売掛台帳 ${slash(ledger.start)}～${slash(ledger.end)}（清掃 ${ledger.seisou.length}件・点検 ${ledger.tenken.length}件）`;
}
function renderLedger() {
  document.querySelectorAll("#ledgerKind button").forEach((b) => b.classList.toggle("on", b.dataset.v === ledgerView.kind));
  document.querySelectorAll("#ledgerFilter button").forEach((b) => b.classList.toggle("on", b.dataset.v === ledgerView.filter));
  const rows = ledgerRows();
  $("#ledgerCount").textContent = `${rows.length}件`;
  const body = $("#ledgerBody");
  if (!ledger.invoices_ok) body.replaceChildren(el("p", "warn", "COCONA の入金管理を開けなかったため、請求額・入金額は空欄です（アカウントの権限を確認してください）"));
  else body.replaceChildren();
  if (!rows.length) { body.appendChild(el("p", "ledger-empty", "該当する作業はありません")); return; }
  const t = el("table", "ledger"), cg = el("colgroup");
  LEDGER_COLS.forEach((c) => { const col = el("col"); if (c[3]) col.style.width = c[3]; cg.appendChild(col); });
  t.appendChild(cg);
  const hr = t.insertRow();
  LEDGER_COLS.forEach((c) => hr.appendChild(el("th", "", c[1])));
  rows.forEach((r) => {
    const tr = t.insertRow();
    LEDGER_COLS.forEach(([k, , f]) => {
      const v = r[k], td = tr.insertCell();
      td.className = f + (k === "mishu" && v > 0 ? " mishu" : "") + (k === "name" ? " name" : "");
      td.textContent = f === "n" ? (v === "" || v === undefined ? "" : Number(v).toLocaleString("ja-JP")) : k === "date" ? slash(v) : (v ?? "");
    });
  });
  const tot = t.insertRow(); tot.className = "total";
  const lab = tot.insertCell(); lab.colSpan = 5; lab.textContent = `合　計（${rows.length}件）`;
  ["seikyu", "nyukin", "", "mishu"].forEach((k) => { const c = tot.insertCell(); c.className = "n"; if (k) c.textContent = rows.reduce((s, r) => s + (Number(r[k]) || 0), 0).toLocaleString("ja-JP"); });
  body.appendChild(t);
}
function openLedger() {
  $("#ledgerTitle").textContent = `売掛台帳 ${slash(ledger.start)}～${slash(ledger.end)}`;
  renderLedger(); $("#ledgerScreen").classList.remove("hidden"); $("#ledgerBody").scrollTop = 0;
}
document.querySelectorAll("#ledgerKind button").forEach((b) => b.onclick = () => { ledgerView.kind = b.dataset.v; renderLedger(); $("#ledgerBody").scrollTop = 0; });
document.querySelectorAll("#ledgerFilter button").forEach((b) => b.onclick = () => { ledgerView.filter = b.dataset.v; renderLedger(); $("#ledgerBody").scrollTop = 0; });
$("#ledgerClose").onclick = () => $("#ledgerScreen").classList.add("hidden");
// 表示中の台帳（清掃／点検・すべて／未収のみ／入金のみ）を Excel にして、設定済みの送信先へ送る
function ledgerRows() {
  // 「すべて」は清掃・点検をまとめて作業日の新しい順に並べる
  const base = ledgerView.kind === "all"
    ? [...ledger.seisou, ...ledger.tenken].sort((a, b) => b.date.localeCompare(a.date) || b.work_no.localeCompare(a.work_no))
    : ledger[ledgerView.kind];
  return base.filter((r) => ledgerView.filter === "all" || (ledgerView.filter === "mishu" ? r.mishu > 0 : r.nyukin > 0));
}
$("#ledgerMail").onclick = async () => {
  const to = mailTo();
  if (!to.length) return note("右上の歯車から送信先メールアドレスを登録してください");
  const rows = ledgerRows();
  if (!rows.length) return note("表示中のデータがありません");
  const kind = { seisou: "清掃", tenken: "点検", all: "清掃・点検" }[ledgerView.kind];
  const flt = { all: "すべて", mishu: "未収のみ", nyukin: "入金のみ" }[ledgerView.filter];
  if (!(await ask(`表示中の売掛台帳（${kind}・${flt} ${rows.length}件）を Excel ファイルにして送信します。

送信先：${to.join("、")}`, "送信"))) return;
  act("メール送信", async () => {
    const r = await runJob({ mode: "ledger_mail", mail_to: to,
      ledger: { start: ledger.start, end: ledger.end, kind: ledgerView.kind, filter: ledgerView.filter, rows } }, "メールを送信中…");
    if (r.res.error) throw new Error(r.res.error);
    return `メールを送信しました（${r.res.mail_sent}件）`;
  });
};
$("#ledgerView").onclick = openLedger;
$("#ledgerBtn").onclick = () => {
  let a = $("#ledgerFrom").value, b = $("#ledgerTo").value;
  if (!a || !b) return note("期間を選んでください");
  if (a > b) [a, b] = [b, a];
  act("売掛台帳作成", async () => {
    const r = await runJob({ mode: "ledger", start: a, end: b }, `${slash(a)}～${slash(b)} の売掛台帳作成中`, 900);
    if (r.res.error) throw new Error(r.res.error);
    ledger = r.data; ledgerView.kind = "seisou"; ledgerView.filter = "all";
    $("#ledgerStatus").textContent = ledgerLabel();
    return { msg: `作成しました：${ledgerLabel()}`, next: "台帳を表示", after: openLedger };
  }, true);
};

// ── 終了：Chrome 内の日報データと送信データ・処理記録を全削除（他端末の処理中ジョブは残す）。トークン・送信先は残す ──
$("#quitApp").onclick = async () => {
  if (busy) return;
  report = null; saveDraft(); edit = null;
  $("#viewBody").replaceChildren(); $("#viewScreen").classList.add("hidden");
  ledger = null; $("#ledgerBody").replaceChildren(); $("#ledgerScreen").classList.add("hidden"); $("#ledgerStatus").textContent = "";
  const b = $("#quitApp"); b.disabled = true; b.textContent = "削除中…";
  let msg = "";
  try {
    if (cfg().token) {
      const runs = (await gh("/actions/runs?per_page=100")).workflow_runs;
      const active = new Set(runs.filter((r) => r.status !== "completed").map((r) => r.head_branch));
      const refs = (await gh("/git/matching-refs/heads/job/")) || [];
      let nb = 0, nr = 0;
      for (const r of refs) if (!active.has(r.ref.replace("refs/heads/", ""))) { await gh(`/git/${r.ref}`, { method: "DELETE", allow404: true }); nb++; }
      for (const r of runs) if (r.status === "completed" && !/teiji\.yml$/.test(r.path || "")) { /* 定時送信の記録（ログ）は残す */ await gh(`/actions/runs/${r.id}`, { method: "DELETE", allow404: true }); nr++; }
      msg = `送信データ ${nb} 件・処理の記録 ${nr} 件を削除しました。`;
    }
  } catch (e) { msg = "データの削除に失敗しました（" + e.message + "）。"; }
  b.disabled = false; b.textContent = "閉じる";
  $("#quitMsg").textContent = msg; $("#quitScreen").classList.remove("hidden");
  try { window.close(); } catch {}
};
$("#restart").onclick = () => location.reload();

const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
$("#workDate").value = today;
// 作業日の欄を押すとアプリ独自のカレンダーを開く（端末標準のカレンダーは「キャンセル」「OK」が小さく分かりにくいため）
const cal = { y: 0, m: 0, sel: "" };
const ymd = (y, m, d) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function renderCal() {
  $("#calTitle").textContent = `${cal.y}年${cal.m + 1}月`;
  const g = $("#calGrid"); g.replaceChildren();
  ["日", "月", "火", "水", "木", "金", "土"].forEach((w, i) => g.appendChild(el("div", "wd" + (i === 0 ? " sun" : i === 6 ? " sat" : ""), w)));
  const first = new Date(cal.y, cal.m, 1).getDay(), days = new Date(cal.y, cal.m + 1, 0).getDate();
  for (let i = 0; i < first; i++) g.appendChild(el("div"));
  for (let d = 1; d <= days; d++) {
    const v = ymd(cal.y, cal.m, d), wd = (first + d - 1) % 7;
    // 売掛台帳の期間：明日以降は選べない（グレー）・今日は赤枠。終了日を選ぶときは開始日と終了日を青の塗りつぶし、その間を青枠
    const lg = calTarget !== "#workDate", from = calTarget === "#ledgerTo" ? $("#ledgerFrom").value : "";
    const inRange = from && cal.sel && v > from && v < cal.sel, isEnd = v === cal.sel || (from && v === from);
    const b = el("button", (wd === 0 ? "sun" : wd === 6 ? "sat" : "") + (inRange ? " range" : "") + (v === today ? (lg ? " today-red" : " today") : "") + (isEnd ? " sel" : ""), String(d));
    if (lg && v > today) b.disabled = true;
    else b.onclick = () => { cal.sel = v; renderCal(); };
    g.appendChild(b);
  }
}
function moveCal(n) { const d = new Date(cal.y, cal.m + n, 1); cal.y = d.getFullYear(); cal.m = d.getMonth(); renderCal(); }
$("#calPrev").onclick = () => moveCal(-1);
$("#calNext").onclick = () => moveCal(1);
$("#calCancel").onclick = () => $("#dateDlg").close();
let calTarget = "#workDate";
// 売掛台帳：開始日を選ぶと終了日も同じ日にする（終了日は必要なら後の日に変える）。終了日は開始日より前にできない
$("#calOk").onclick = () => {
  if (!cal.sel) { $("#dateDlg").close(); return; }
  if (calTarget === "#ledgerTo" && $("#ledgerFrom").value && cal.sel < $("#ledgerFrom").value) return note("終了日は開始日以降の日を選んでください");
  $(calTarget).value = cal.sel;
  if (calTarget === "#ledgerFrom") $("#ledgerTo").value = cal.sel;
  $("#dateDlg").close();
};
$("#ledgerClear").onclick = () => { $("#ledgerFrom").value = ""; $("#ledgerTo").value = ""; };
[["#workDate", "作業日を選ぶ"], ["#ledgerFrom", "開始日を選ぶ"], ["#ledgerTo", "終了日を選ぶ"]].forEach(([q, head]) => {
  $(q).addEventListener("mousedown", (e) => e.preventDefault());
  $(q).onclick = (e) => {
    e.preventDefault(); calTarget = q; $("#calHead").textContent = head;
    cal.sel = $(q).value || today;
    const [y, m] = cal.sel.split("-").map(Number); cal.y = y; cal.m = m - 1;
    renderCal(); $("#dateDlg").showModal();
  };
});
try { report = JSON.parse(store.get(DRAFT) || "null"); } catch {}
if (report) { $("#workDate").value = report.data.date; $("#status").textContent = reportLabel(); }
updateUI();
// 広いとき：左右のボタン（日報を表示・データクリア）の幅を真ん中のボタン（直ちにメール送信）の幅にそろえる
function matchBtnWidth() {
  const box = document.querySelector(".report-btns");
  if (getComputedStyle(box).gridTemplateColumns.split(" ").length === 3 && getComputedStyle($("#viewBtn")).justifySelf === "start")
    box.style.setProperty("--bw", $("#mailBtn").getBoundingClientRect().width + "px");
}
matchBtnWidth();
addEventListener("resize", matchBtnWidth);
document.fonts?.ready.then(matchBtnWidth);
