// 방송 화면: 공개 데이터(matches, event_settings)만 읽습니다.
// bets(개인 베팅) 테이블은 DB 권한상 이 페이지에서 읽을 수 없습니다.

const stage = document.getElementById("stage");
const view = document.getElementById("view");
const conn = document.getElementById("conn");
let S = { settings: null, matches: [] };

// 16:9 화면 크기 맞추기
function fit() {
  const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
window.addEventListener("resize", fit);
fit();

async function load() {
  const [s, m] = await Promise.all([
    db.from("event_settings").select("*").eq("id", 1).single(),
    db.from("matches").select("*").order("sort"),
  ]);
  if (s.error || m.error) {
    conn.className = "conn bad";
    console.error(s.error || m.error);
    return;
  }
  S.settings = s.data;
  S.matches = m.data;
  render();
}
const reload = debounce(load, 150);

function render() {
  const st = S.settings;
  document.getElementById("guild").textContent = `${st.guild_name} 길드`;
  document.getElementById("event").textContent = st.event_name;

  if (st.live_view === "BRACKET") {
    view.innerHTML = bracketView();
  } else {
    const m = S.matches.find((x) => x.code === st.live_view) || S.matches[0];
    view.innerHTML = matchView(m);
  }
}

function teamCard(m, side) {
  const name = teamName(m, side);
  const cls = side === "A" ? "pink" : "sky";
  const count = side === "A" ? m.count_a : m.count_b;
  const odds = shownOdds(m, side);
  const won = m.status === "FINISHED" && m.winner === side;
  const lost = m.status === "FINISHED" && m.winner && m.winner !== side;

  if (!name) {
    return `<section class="team ${cls} waiting">
      ${imgTag(null, "team-img")}
      <div class="team-name">준결승 승자</div>
      <div class="wait-text">결과를 기다리는 중</div>
    </section>`;
  }

  return `<section class="team ${cls} ${won ? "won" : ""} ${lost ? "lost" : ""}">
    ${won ? `<div class="win-badge">WIN</div>` : ""}
    ${imgTag(name, "team-img")}
    <div class="team-name">${esc(name)}</div>
    <div class="odds-label">${isFinalOdds(m) ? "최종 확정 배당률" : "실시간 배당률"}</div>
    <div class="odds"><span class="x">×</span>${odds}</div>
    <div class="count"><b>${count}</b>명 참여</div>
  </section>`;
}

function ratioBar(m) {
  const total = m.count_a + m.count_b;
  if (total === 0) {
    return `<div class="ratio empty"><div class="bar"><span>아직 참여자가 없어요</span></div></div>`;
  }
  const a = Math.round((m.count_a / total) * 100);
  const b = 100 - a;
  return `<div class="ratio">
    <div class="ratio-labels"><span class="pct pink-t">${a}%</span><span class="ratio-title">참여 인원 비율</span><span class="pct sky-t">${b}%</span></div>
    <div class="bar"><div class="fill-a" style="width:${a}%"></div><div class="fill-b" style="width:${b}%"></div></div>
  </div>`;
}

function matchView(m) {
  const total = m.count_a + m.count_b;
  return `
  <div class="match-head">
    <span class="game-tag">${gameTag(m)}</span>
    <h1>${esc(m.title)}</h1>
    <span class="status s-${m.status}">${STATUS_LABEL[m.status]}</span>
  </div>
  <div class="teams">
    ${teamCard(m, "A")}
    <div class="vs">VS</div>
    ${teamCard(m, "B")}
  </div>
  ${ratioBar(m)}
  <div class="bottom">
    <div class="chip">전체 참여 <b>${total}</b>명</div>
    <div class="chip">베팅 한도 <b>${m.min_bet}~${m.max_bet}</b> 코인</div>
    ${miniBracket()}
  </div>`;
}

function slot(m, side) {
  const name = teamName(m, side);
  const won = m.status === "FINISHED" && m.winner === side;
  const lost = m.status === "FINISHED" && m.winner && m.winner !== side;
  return `<div class="slot ${side === "A" ? "pink" : "sky"} ${won ? "won" : ""} ${lost ? "lost" : ""}">
    ${name ? esc(name) : "?"}${won ? " 👑" : ""}</div>`;
}

function miniBracket() {
  return `<div class="mini">${S.matches.map((m) =>
    `<div class="mini-m"><span>${gameTag(m)} ${esc(m.title)}</span>
      <b>${esc(m.team_a || "?")}</b> vs <b>${esc(m.team_b || "?")}</b>
      ${m.status === "FINISHED" ? ` · 승 <b>${esc(teamName(m, m.winner))}</b>` : ""}</div>`).join("")}</div>`;
}

function bracketView() {
  const g1 = S.matches.find((m) => m.code === "G1");
  const g2 = S.matches.find((m) => m.code === "G2");
  const champ = g2 && g2.status === "FINISHED" ? teamName(g2, g2.winner) : null;
  const box = (m) => `<div class="bk-match">
      <div class="bk-title">${gameTag(m)} ${esc(m.title)} <span class="status s-${m.status}">${STATUS_LABEL[m.status]}</span></div>
      ${slot(m, "A")}${slot(m, "B")}
    </div>`;
  return `
  <div class="match-head"><h1>대진표</h1></div>
  <div class="bracket">
    ${box(g1)}
    <div class="bk-arrow">➜</div>
    ${box(g2)}
    <div class="bk-arrow">➜</div>
    <div class="bk-champ">
      ${champ ? imgTag(champ, "champ-img") : imgTag(null, "champ-img dim")}
      <div class="bk-title">우승</div>
      <div class="champ-name">${champ ? esc(champ) : "?"}</div>
    </div>
  </div>`;
}

// 실시간 구독 + 15초마다 보조 새로고침(연결이 끊겨도 자동 복구)
db.channel("live-public")
  .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, reload)
  .on("postgres_changes", { event: "*", schema: "public", table: "event_settings" }, reload)
  .subscribe((status) => {
    conn.className = "conn " + (status === "SUBSCRIBED" ? "ok" : "bad");
    if (status === "SUBSCRIBED") load();
  });

setInterval(load, 15000);
load();
