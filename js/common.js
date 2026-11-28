// 공용 도우미
const CFG = window.APP_CONFIG;
const db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);

const STATUS_LABEL = {
  READY: "경기 준비",
  OPEN: "베팅 진행 중",
  CLOSED: "베팅 마감",
  PLAYING: "경기 진행 중",
  FINISHED: "경기 종료",
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function teamImg(name) {
  return (name && CFG.TEAM_IMAGES && CFG.TEAM_IMAGES[name]) || CFG.DEFAULT_IMAGE;
}

// 이미지 파일이 없으면 오리 기본 이미지로 대체
function imgTag(name, cls) {
  return `<img class="${cls}" src="${esc(teamImg(name))}" alt="${esc(name || "")}"
    onerror="this.onerror=null;this.src='${esc(CFG.DEFAULT_IMAGE)}'">`;
}

function gameTag(m) {
  return "GAME " + String(m.sort).padStart(2, "0");
}

function teamName(m, side) {
  return side === "A" ? m.team_a : m.team_b;
}

// 상태에 맞는 배당률 (마감 이후에는 확정 배당률)
function shownOdds(m, side) {
  const fin = side === "A" ? m.final_odds_a : m.final_odds_b;
  const live = side === "A" ? m.odds_a : m.odds_b;
  return ["CLOSED", "PLAYING", "FINISHED"].includes(m.status) && fin != null ? fin : live;
}

function isFinalOdds(m) {
  return ["CLOSED", "PLAYING", "FINISHED"].includes(m.status);
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
