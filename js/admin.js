// 관리자 화면
// 모든 변경(베팅 등록, 상태 변경, 정산)은 DB 함수가 처리하고, DB가 규칙을 다시 검사합니다.

const $ = (s) => document.querySelector(s);
let S = {
  matches: [], bets: [], settings: null,
  current: "G1", team: null, amount: null,
  started: false, busy: false,
};

// ---------------- 확인 창 ----------------
function confirmBox(html, okText = "확인 (Enter)") {
  return new Promise((resolve) => {
    $("#modal-body").innerHTML = html;
    $("#modal-ok").textContent = okText;
    $("#modal").classList.remove("hidden");
    const done = (v) => {
      $("#modal").classList.add("hidden");
      document.removeEventListener("keydown", onKey);
      $("#modal-ok").onclick = $("#modal-cancel").onclick = null;
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === "Enter") { e.preventDefault(); done(true); }
      if (e.key === "Escape") { e.preventDefault(); done(false); }
    };
    $("#modal-ok").onclick = () => done(true);
    $("#modal-cancel").onclick = () => done(false);
    // 등록 버튼을 누른 Enter 키가 바로 확인으로 넘어가지 않도록 한 박자 늦게 연결
    setTimeout(() => document.addEventListener("keydown", onKey), 150);
  });
}

function errText(error) {
  return (error && (error.message || error.details)) || "알 수 없는 오류";
}

async function rpc(name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(errText(error));
  return data;
}

// ---------------- 로그인 ----------------
function showLogin(msg = "") {
  $("#app-view").classList.add("hidden");
  $("#login-view").classList.remove("hidden");
  $("#login-msg").textContent = msg;
}

async function showApp() {
  let ok = false;
  try { ok = await rpc("is_admin"); } catch (e) { console.error(e); }
  if (!ok) {
    await db.auth.signOut();
    showLogin("관리자로 등록되지 않은 계정입니다. schema.sql 맨 아래 관리자 이메일을 확인하세요.");
    return;
  }
  $("#login-view").classList.add("hidden");
  $("#app-view").classList.remove("hidden");
  if (!S.started) { S.started = true; startRealtime(); }
  await loadAll();
  $("#nick").focus();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#login-msg").textContent = "로그인 중…";
  const { error } = await db.auth.signInWithPassword({
    email: $("#login-email").value.trim(),
    password: $("#login-pw").value,
  });
  if (error) $("#login-msg").textContent = "로그인 실패: " + errText(error);
});

$("#logout").onclick = async () => { await db.auth.signOut(); location.reload(); };

// (콜백 안에서 바로 DB 호출을 하면 멈출 수 있어 setTimeout으로 분리)
db.auth.onAuthStateChange((event, session) => {
  setTimeout(() => {
    if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
      session ? showApp() : showLogin();
    } else if (event === "SIGNED_OUT") {
      showLogin();
    }
  }, 0);
});

// ---------------- 데이터 ----------------
async function loadAll() {
  const [m, b, s] = await Promise.all([
    db.from("matches").select("*").order("sort"),
    db.from("bets").select("*").order("created_at", { ascending: false }),
    db.from("event_settings").select("*").eq("id", 1).single(),
  ]);
  const err = m.error || b.error || s.error;
  if (err) { flash("데이터를 불러오지 못했습니다: " + errText(err), true); return; }
  S.matches = m.data; S.bets = b.data; S.settings = s.data;
  render();
}
const reload = debounce(loadAll, 150);

function startRealtime() {
  db.channel("admin-all")
    .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, reload)
    .on("postgres_changes", { event: "*", schema: "public", table: "bets" }, reload)
    .on("postgres_changes", { event: "*", schema: "public", table: "event_settings" }, reload)
    .subscribe((st) => { $("#rt").className = "rt " + (st === "SUBSCRIBED" ? "ok" : "bad"); });
  setInterval(loadAll, 20000); // 보조 새로고침
}

const cur = () => S.matches.find((m) => m.code === S.current);
const betsOf = (code) => S.bets.filter((b) => b.match_code === code);

// ---------------- 렌더링 ----------------
function render() {
  const m = cur();
  if (!m) return;
  $("#title").textContent = `${S.settings.guild_name} 길드 · ${S.settings.event_name} · 관리자`;

  document.querySelectorAll("[data-live]").forEach((btn) =>
    btn.classList.toggle("on", btn.dataset.live === S.settings.live_view));

  $("#tabs").innerHTML = S.matches.map((x) => `
    <button class="tab ${x.code === S.current ? "on" : ""}" data-tab="${x.code}">
      ${gameTag(x)} ${esc(x.title)} <span class="st s-${x.status}">${STATUS_LABEL[x.status]}</span>
    </button>`).join("");

  renderInfo(m);
  renderActions(m);
  renderBetForm(m);
  renderWinner(m);
  renderStats(m);
  renderBets(m);
  renderSettle();
  renderNickList();
}

function renderInfo(m) {
  $("#match-info").innerHTML = `
    <div class="info-teams">
      <span class="tchip pink">A · ${esc(m.team_a || "미정")}</span>
      <span>vs</span>
      <span class="tchip sky">B · ${esc(m.team_b || "미정 (준결승 승자)")}</span>
    </div>
    <div class="info-status">현재 상태: <b class="st s-${m.status}">${m.status} · ${STATUS_LABEL[m.status]}</b></div>`;
}

function renderActions(m) {
  const btns = [];
  if (m.status === "READY") {
    const ready = m.team_a && m.team_b;
    btns.push(`<button class="btn primary" data-status="OPEN" ${ready ? "" : "disabled"}>베팅 시작</button>`);
    if (!ready) btns.push(`<span class="hint">준결승 결과를 입력하면 결승 팀이 자동으로 채워집니다.</span>`);
  } else if (m.status === "OPEN") {
    btns.push(`<button class="btn warn" data-status="CLOSED">베팅 마감 (배당률 확정)</button>`);
  } else if (m.status === "CLOSED") {
    btns.push(`<button class="btn primary" data-status="PLAYING">경기 시작</button>`);
    btns.push(`<button class="btn ghost" data-status="OPEN">마감 취소 (베팅 재개)</button>`);
  } else if (m.status === "PLAYING") {
    btns.push(`<span class="hint">경기가 끝나면 아래에서 승리 팀을 선택하세요.</span>`);
  } else {
    btns.push(`<span class="hint">정산 완료 (${new Date(m.settled_at).toLocaleTimeString()})</span>`);
  }
  $("#status-actions").innerHTML = btns.join("");
}

function renderBetForm(m) {
  const open = m.status === "OPEN";
  $("#pick-A").textContent = m.team_a || "A";
  $("#pick-B").textContent = m.team_b || "B";
  $("#pick-A").classList.toggle("on", S.team === "A");
  $("#pick-B").classList.toggle("on", S.team === "B");

  if (!$("#amounts").children.length) {
    $("#amounts").innerHTML = Array.from({ length: 10 }, (_, i) =>
      `<button class="btn amt" data-amt="${i + 1}">${i + 1}</button>`).join("");
  }
  document.querySelectorAll("[data-amt]").forEach((b) =>
    b.classList.toggle("on", Number(b.dataset.amt) === S.amount));

  $("#bet-card").classList.toggle("disabled", !open);
  $("#bet-lock").classList.toggle("hidden", open);
  $("#bet-lock").textContent = open ? "" : `지금은 베팅을 받을 수 없습니다 (${STATUS_LABEL[m.status]}).`;
  document.querySelectorAll("#bet-card button, #nick").forEach((el) => (el.disabled = !open));
}

function renderWinner(m) {
  const a = esc(m.team_a), b = esc(m.team_b);
  if (m.status === "PLAYING") {
    $("#winner-area").innerHTML = `
      <p>확정 배당률: A ×${m.final_odds_a} / B ×${m.final_odds_b}</p>
      <div class="team-pick">
        <button class="btn team-btn pink" data-winner="A">${a} 승리</button>
        <button class="btn team-btn sky" data-winner="B">${b} 승리</button>
      </div>`;
  } else if (m.status === "FINISHED") {
    $("#winner-area").innerHTML = `<p class="big-txt">🏆 ${esc(teamName(m, m.winner))} 승리 · 정산 완료</p>`;
  } else {
    $("#winner-area").innerHTML = `<p class="hint">경기 진행 중(PLAYING) 상태에서 승리 팀을 선택할 수 있습니다.</p>`;
  }
}

function renderStats(m) {
  const bets = betsOf(m.code);
  const row = (side) => {
    const list = bets.filter((b) => b.team === side);
    const sum = list.reduce((s, b) => s + b.amount, 0);
    const odds = side === "A" ? m.odds_a : m.odds_b;
    const fin = side === "A" ? m.final_odds_a : m.final_odds_b;
    const payOdds = fin ?? odds;
    return `<tr class="${side === "A" ? "pink" : "sky"}">
      <td>${esc(teamName(m, side) || "-")}</td>
      <td>${list.length}명</td>
      <td>${sum}</td>
      <td class="num">×${odds}</td>
      <td class="num">${fin != null ? "×" + fin : "-"}</td>
      <td>${sum * payOdds}</td>
    </tr>`;
  };
  const total = bets.reduce((s, b) => s + b.amount, 0);
  $("#stats").innerHTML = `
    <table>
      <thead><tr><th>팀</th><th>인원</th><th>총 베팅량</th><th>실시간 배당</th><th>확정 배당</th><th>승리 시 지급 합계</th></tr></thead>
      <tbody>${row("A")}${row("B")}</tbody>
      <tfoot><tr><td>합계</td><td>${bets.length}명</td><td>${total}</td><td colspan="3"></td></tr></tfoot>
    </table>`;
}

function renderBets(m) {
  const q = $("#bet-search").value.trim();
  const all = betsOf(m.code);
  const list = q ? all.filter((b) => b.nickname.includes(q)) : all;
  $("#bet-count").textContent = `(${all.length}건)`;
  if (!list.length) { $("#bet-list").innerHTML = `<p class="hint">베팅 내역이 없습니다.</p>`; return; }
  $("#bet-list").innerHTML = `<table>
    <thead><tr><th>시간</th><th>닉네임</th><th>팀</th><th>베팅</th><th>증감</th><th></th></tr></thead>
    <tbody>${list.map((b) => `
      <tr>
        <td>${new Date(b.created_at).toLocaleTimeString()}</td>
        <td>${esc(b.nickname)}</td>
        <td><span class="tchip ${b.team === "A" ? "pink" : "sky"}">${esc(teamName(m, b.team))}</span></td>
        <td>${b.amount}</td>
        <td class="${b.delta > 0 ? "plus" : b.delta < 0 ? "minus" : ""}">${b.delta == null ? "-" : fmt(b.delta)}</td>
        <td>${m.status === "OPEN" ? `<button class="btn xs ghost" data-cancel="${b.id}">취소</button>` : ""}</td>
      </tr>`).join("")}</tbody></table>`;
}

function fmt(n) { return n > 0 ? "+" + n : String(n); }

// 정산표 데이터
function settleRows() {
  const map = new Map();
  for (const b of S.bets) {
    if (!map.has(b.nickname)) map.set(b.nickname, {});
    map.get(b.nickname)[b.match_code] = b;
  }
  return [...map.entries()]
    .sort((x, y) => x[0].localeCompare(y[0], "ko"))
    .map(([nick, byMatch]) => {
      let total = 0;
      const cols = S.matches.map((m) => {
        const b = byMatch[m.code];
        if (!b) return { m, b: null, delta: 0, text: "미참여" };
        if (b.delta == null) return { m, b, delta: null, text: `${teamName(m, b.team)} ${b.amount} (정산 전)` };
        total += b.delta;
        return { m, b, delta: b.delta, text: `${teamName(m, b.team)} ${b.amount} → ${fmt(b.delta)}` };
      });
      return { nick, cols, total };
    });
}

function renderSettle() {
  const rows = settleRows();
  if (!rows.length) { $("#settle").innerHTML = `<p class="hint">아직 베팅이 없습니다.</p>`; return; }
  const pending = S.matches.some((m) => m.status !== "FINISHED");
  const sum = rows.reduce((s, r) => s + r.total, 0);
  $("#settle").innerHTML = `
    ${pending ? `<p class="hint">정산되지 않은 경기는 최종 증감량에 포함되지 않습니다.</p>` : ""}
    <table>
      <thead><tr><th>닉네임</th>${S.matches.map((m) => `<th>${gameTag(m)} ${esc(m.title)}</th>`).join("")}<th>최종 증감량</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${esc(r.nick)}</td>
        ${r.cols.map((c) => `<td class="${c.delta > 0 ? "plus" : c.delta < 0 ? "minus" : ""}">${esc(c.text)}</td>`).join("")}
        <td class="num ${r.total > 0 ? "plus" : r.total < 0 ? "minus" : ""}">${fmt(r.total)}</td>
      </tr>`).join("")}</tbody>
      <tfoot><tr><td>${rows.length}명</td>${S.matches.map(() => "<td></td>").join("")}<td class="num">${fmt(sum)}</td></tr></tfoot>
    </table>`;
}

function renderNickList() {
  const names = [...new Set(S.bets.map((b) => b.nickname))].sort((a, b) => a.localeCompare(b, "ko"));
  $("#nick-list").innerHTML = names.map((n) => `<option value="${esc(n)}">`).join("");
}

// ---------------- 동작 ----------------
function flash(text, isErr = false) {
  const el = $("#bet-msg");
  el.textContent = text;
  el.className = "msg " + (isErr ? "err" : "ok");
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("button");
  if (!t || t.disabled) return;

  if (t.dataset.tab) { S.current = t.dataset.tab; S.team = null; S.amount = null; render(); return; }
  if (t.dataset.team) { S.team = t.dataset.team; render(); return; }
  if (t.dataset.amt) { S.amount = Number(t.dataset.amt); render(); return; }
  if (t.id === "bet-submit") { submitBet(); return; }
  if (t.dataset.status) { changeStatus(t.dataset.status); return; }
  if (t.dataset.winner) { finish(t.dataset.winner); return; }
  if (t.dataset.cancel) { cancelBet(Number(t.dataset.cancel)); return; }
  if (t.dataset.live) {
    try { await rpc("set_live_view", { p_view: t.dataset.live }); await loadAll(); }
    catch (err) { alert(err.message); }
    return;
  }
  if (t.id === "csv") { downloadCsv(); return; }
  if (t.id === "reset") { resetAll(); return; }
});

$("#nick").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); submitBet(); }
});
$("#bet-search").addEventListener("input", () => renderBets(cur()));

async function submitBet() {
  if (S.busy) return;
  const m = cur();
  const nick = $("#nick").value.trim();
  if (!nick) { flash("닉네임을 입력하세요.", true); $("#nick").focus(); return; }
  if (!S.team) { flash("팀을 선택하세요.", true); return; }
  if (!S.amount) { flash("베팅량(1~10)을 선택하세요.", true); return; }
  if (betsOf(m.code).some((b) => b.nickname === nick)) {
    flash(`'${nick}'은(는) 이미 이 경기에 베팅했습니다.`, true); return;
  }
  const known = S.bets.some((b) => b.nickname === nick);
  const otherMatchHasBets = S.bets.some((b) => b.match_code !== m.code);
  const ok = await confirmBox(`
    <h3>${gameTag(m)} ${esc(m.title)} 베팅 등록</h3>
    <table class="confirm-t">
      <tr><th>닉네임</th><td><b>${esc(nick)}</b></td></tr>
      <tr><th>팀</th><td><span class="tchip ${S.team === "A" ? "pink" : "sky"}">${esc(teamName(m, S.team))}</span></td></tr>
      <tr><th>베팅량</th><td><b>${S.amount}</b> 코인</td></tr>
    </table>
    ${!known && otherMatchHasBets ? `<p class="warn-txt">⚠ 이전 경기에 없던 새 닉네임입니다. 오타가 아닌지 확인하세요.</p>` : ""}
    <p class="hint">등록 후에는 변경할 수 없습니다.</p>`, "등록 (Enter)");
  if (!ok) return;

  S.busy = true;
  try {
    await rpc("place_bet", { p_code: m.code, p_nickname: nick, p_team: S.team, p_amount: S.amount });
    flash(`✔ ${nick} · ${teamName(m, S.team)} · ${S.amount}코인 등록 완료`);
    $("#nick").value = ""; S.team = null; S.amount = null;
    await loadAll();
  } catch (err) {
    flash("등록 실패: " + err.message, true);
  } finally {
    S.busy = false;
    $("#nick").focus();
  }
}

async function changeStatus(next) {
  const m = cur();
  const msgs = {
    OPEN: m.status === "CLOSED"
      ? "마감을 취소하고 베팅을 다시 받습니다. 확정 배당률이 지워지고, 다시 마감할 때 새로 확정됩니다."
      : "베팅을 시작합니다.",
    CLOSED: `베팅을 마감하고 배당률을 확정합니다.<br>현재 배당률: <b>${esc(m.team_a)} ×${m.odds_a}</b> / <b>${esc(m.team_b)} ×${m.odds_b}</b>`,
    PLAYING: "경기를 시작 상태로 바꿉니다.",
  };
  if (!(await confirmBox(`<h3>${gameTag(m)} ${esc(m.title)}</h3><p>${msgs[next]}</p>`))) return;
  try { await rpc("set_match_status", { p_code: m.code, p_status: next }); await loadAll(); }
  catch (err) { alert("상태 변경 실패: " + err.message); }
}

async function finish(side) {
  const m = cur();
  const name = teamName(m, side);
  const odds = side === "A" ? m.final_odds_a : m.final_odds_b;
  const ok = await confirmBox(`
    <h3>${gameTag(m)} ${esc(m.title)} 결과 확정</h3>
    <p>승리 팀: <b class="big-txt">${esc(name)}</b> (배당 ×${odds})</p>
    <p class="warn-txt">확정하면 즉시 정산되며 되돌릴 수 없습니다.</p>`, "승리 확정 · 정산 (Enter)");
  if (!ok) return;
  try { await rpc("finish_match", { p_code: m.code, p_winner: side }); await loadAll(); }
  catch (err) { alert("정산 실패: " + err.message); }
}

async function cancelBet(id) {
  const b = S.bets.find((x) => x.id === id);
  if (!b) return;
  const ok = await confirmBox(`<h3>베팅 취소 (예외 처리)</h3>
    <p><b>${esc(b.nickname)}</b> · ${b.amount}코인 베팅을 삭제합니다.</p>`, "삭제 (Enter)");
  if (!ok) return;
  try { await rpc("cancel_bet", { p_id: id }); await loadAll(); }
  catch (err) { alert("취소 실패: " + err.message); }
}

async function resetAll() {
  const typed = prompt("모든 베팅과 결과가 삭제됩니다.\n계속하려면 '초기화'라고 입력하세요.");
  if (typed === null) return;
  try { await rpc("reset_event", { p_confirm: typed.trim() }); S.current = "G1"; await loadAll(); alert("초기화 완료"); }
  catch (err) { alert("초기화 실패: " + err.message); }
}

function downloadCsv() {
  const rows = settleRows();
  const head = ["닉네임"];
  S.matches.forEach((m) => head.push(`${m.title} 선택`, `${m.title} 베팅`, `${m.title} 증감`));
  head.push("최종 증감량");
  const lines = [head];
  for (const r of rows) {
    const line = [r.nick];
    r.cols.forEach((c) => {
      if (!c.b) line.push("미참여", "", 0);
      else line.push(teamName(c.m, c.b.team), c.b.amount, c.delta == null ? "정산 전" : c.delta);
    });
    line.push(r.total);
    lines.push(line);
  }
  const csv = lines.map((l) => l.map((v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}_${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  a.href = URL.createObjectURL(blob);
  a.download = `장난감_이벤트_정산_${stamp}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
