// Shared by every page. Load order: supabase-js, config.js, common.js, then
// sec.js (SEC pages) or nfl.js (NFL pages), then the page's own script.

const supabaseClient = window.supabase.createClient(SITE.supabase.url, SITE.supabase.key);

// ---- Seasons ----
// Which season it is, worked out from today's date, so each new season
// starts on its own. Every year on the site comes from here.
//   Football (SEC and NFL) runs July through June and is named for the
//   year it starts: the 2026 season includes January 2027's bowls,
//   Playoff and Super Bowl.
//   Hoops is named for the year it ends, as ESPN does: 2026-27 is 2027.
//   Its first week starts the first Monday in November.
// The database stamps the same season on every pick it saves (seasons.sql),
// and each page reads only this season's picks.
// A leaderboard can show a past season instead: ?season=2026 in its address
// (hoops: ?season=2027 for 2026-27). The year in front of "Season Standings"
// picks one. A past season is view-only.
const FIRST_SEASON = { cfb: 2025, nfl: 2026, hoops: 2027 };   // the earliest each sport has
// SEC Football seasons whose ESPN regular season wasn't 14 weeks (the last
// being the SEC Championship). 2025 had 15. Add a season here if ESPN's
// calendar changes again.
const CFB_REGULAR_WEEKS = { 2025: 15 };
const cfbRegularWeeks = season => CFB_REGULAR_WEEKS[season] || 14;
// SEC Football seasons from before the site, when one listener a week (a
// "guest") made the Cousins' picks. Their page calls the players Guests and
// heads the column with that week's guest.
const GUEST_SEASONS = [2025];
const SEASON = (() => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(new Date());
  const year = +parts.find(p => p.type === "year").value;
  const month = +parts.find(p => p.type === "month").value;
  const current = month >= 7 ? year : year - 1;   // football
  const hoopsPage = /^hoops/i.test(location.pathname.split("/").pop() || "");
  // A past season asked for in the address, as this page's sport names it.
  const asked = parseInt(new URLSearchParams(location.search).get("season"), 10);
  const askedFootball = hoopsPage ? asked - 1 : asked;
  const football = askedFootball >= FIRST_SEASON.cfb && askedFootball < current ? askedFootball : current;
  const hoops = football + 1;
  const hoopsFirstMonday = new Date(football, 10, 1);
  hoopsFirstMonday.setDate(1 + (8 - hoopsFirstMonday.getDay()) % 7);
  return {
    football, hoops, hoopsLabel: hoopsLabel(hoops), hoopsFirstMonday,
    past: football !== current,
    current: { football: current, hoops: current + 1 }
  };
})();
function hoopsLabel(hoops) { return `${hoops - 1}-${String(hoops).slice(2)}`; }
// The season a page shows (the current one unless the address asks for a
// past one), and today's season, by sport.
const seasonFor = sport => sport === "hoops" ? SEASON.hoops : SEASON.football;
const currentSeasonFor = sport => sport === "hoops" ? SEASON.current.hoops : SEASON.current.football;
if (SEASON.past) document.documentElement.classList.add("past-season");

// ---- Error log ----
// Anything that breaks on a player's device is reported to site_errors
// (error-log.sql) and shows up at the top of the admin page. Errors from
// browser extensions and other sites' scripts are skipped, and one page
// load reports at most 5.
let errorsReported = 0;
function reportError(message, source, stack) {
  try {
    if (errorsReported >= 5 || !message) return;
    if (/^Script error\.?$|ResizeObserver loop/i.test(message)) return;
    if (source && !source.startsWith(location.origin)) return;
    errorsReported++;
    supabaseClient.rpc("log_site_error", {
      p_page: location.pathname.split("/").pop() + location.search,
      p_message: String(message),
      p_source: source || null,
      p_stack: stack ? String(stack) : null,
      p_user_agent: navigator.userAgent,
      p_user_name: (typeof signedInAccount !== "undefined" && signedInAccount && signedInAccount.name) || null
    }).then(() => {}, () => {});
  } catch (_) {}
}
window.addEventListener("error", e => {
  if (!e.message) return;   // a failed image or script download, not a code error
  reportError(e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : "", e.error && e.error.stack);
});
window.addEventListener("unhandledrejection", e => {
  const r = e.reason;
  if (!r) return;
  const message = r.message || String(r);
  // Network blips (ESPN or Supabase not answering) aren't bugs.
  if (/Failed to fetch|NetworkError|Load failed|AbortError|aborted/i.test(message + (r.name || ""))) return;
  // Skipped when every file in the stack is another site's (an extension).
  const stack = r.stack || "";
  const files = stack.match(/https?:\/\/[^\s)]+/g) || [];
  if (files.length && !files.some(f => f.startsWith(location.origin))) return;
  reportError(message, files[0] || "", stack);
});

// ---- Show settings from config.js ----

// Color overrides apply right away so the page never shows the defaults.
Object.entries(SITE.colors || {}).forEach(([name, value]) => document.documentElement.style.setProperty(name, value));

if (SITE.analytics) {
  const counter = document.createElement("script");
  counter.async = true;
  counter.src = "//gc.zgo.at/count.js";
  counter.dataset.goatcounter = SITE.analytics;
  document.head.appendChild(counter);
}

// ---- Site menu: SEC Football, NFL and SEC Hoops ----
// A bar pinned to the top of every page, with the current section lit up.
// Each section's picks pages count as that section.
// SEC Football is the main site, so it sits in the middle and a bit bigger.
const SITE_SECTIONS = [
  { label: "NFL", href: "nflindex.html", match: p => /^nfl/i.test(p) },
  { label: "SEC Football", href: "index.html", main: true, match: p => !/^(nfl|hoops)/i.test(p) },
  { label: "SEC Hoops", href: "hoopsindex.html", match: p => /^hoops/i.test(p) }
];

function addSiteMenu() {
  const container = document.querySelector(".container");
  if (!container || document.querySelector(".site-nav")) return;
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const nav = document.createElement("nav");
  nav.className = "site-nav";
  nav.setAttribute("aria-label", "Sections");
  nav.innerHTML = SITE_SECTIONS.map(s =>
    `<a href="${s.href}" class="${s.main ? "main" : ""} ${s.match(page) ? "active" : ""}"${s.match(page) ? ' aria-current="page"' : ""}>${s.label}</a>`).join("");
  container.prepend(nav);
  // Under the buttons: the Discord link on the left, the account on the right.
  const sub = document.createElement("div");
  sub.className = "nav-sub";
  if (SITE.discord) sub.innerHTML = `<a href="${SITE.discord}" class="nav-discord" target="_blank" rel="noopener noreferrer"><img src="discord.png" alt="" class="nav-discord-icon">Join Our Discord</a>`;
  nav.appendChild(sub);
  addAccountBar(sub);
}

// Inside the pinned menu, under its buttons (right side): who's signed in (with their
// team logo for this section and any weekly titles), or a Sign in link. The
// sign-in page has its own, so it's left off there.
let signedInAccount;  // undefined until checked, then the account or null

function addAccountBar(row) {
  if (/^signin/i.test(location.pathname.split("/").pop() || "")) return;
  const bar = document.createElement("div");
  bar.className = "account-bar";
  bar.id = "accountBar";
  row.appendChild(bar);
  currentAccount().then(account => {
    signedInAccount = account;
    renderAccountBar();
    showAdminLinks(account);
    askForFavorite(account);
    askToSignIn(account);
    showPlayerMessages(account);
    // Picks drawn before the account was known: draw them again, so the
    // player's own season moves to Your Season.
    if (lastCousinList) renderCousinList(...lastCousinList);
    if (typeof onAccountReady === "function") onAccountReady(account);
  });
}

// ---- Messages from the admins ----
// Sent from the admin page to one player or to everyone (player-
// messages.sql). Waiting ones show together in a pop-up on the next page
// the player opens signed in. "Got it" marks them seen for good.
async function showPlayerMessages(account) {
  if (!account || !account.name || document.getElementById("playerMsgOverlay")) return;
  const { data, error } = await supabaseClient.rpc("my_messages");
  if (error || !data || !data.length) return;
  const from = [...new Set(data.map(m => m.sender_name))].join(" & ");
  const overlay = document.createElement("div");
  overlay.id = "playerMsgOverlay";
  overlay.className = "team-sched-overlay";
  overlay.style.display = "flex";
  overlay.innerHTML = `
    <div class="team-sched-modal player-msg-modal" role="dialog" aria-modal="true" aria-labelledby="playerMsgTitle">
      <div class="team-sched-header">
        <div class="team-sched-title" id="playerMsgTitle">&#128236; ${data.length > 1 ? "Messages" : "Message"} from ${escapeHtml(from)}</div>
      </div>
      <div class="player-msg-body">
        ${data.map(m => `
          <div class="player-msg">
            <div class="player-msg-meta">${escapeHtml(m.sender_name)}${m.everyone ? " · to everyone" : ""} · ${new Date(m.created_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
            <div class="player-msg-text">${escapeHtml(m.body)}</div>
          </div>`).join("")}
        <button type="button" class="btn-submit player-msg-ok" id="playerMsgOk">Got it</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  document.getElementById("playerMsgOk").onclick = async e => {
    e.target.disabled = true;
    e.target.textContent = "Saving...";
    const { error: markErr } = await supabaseClient.rpc("mark_messages_seen", { p_ids: data.map(m => m.id) });
    if (markErr) { e.target.disabled = false; e.target.textContent = "Didn't save. Tap to try again"; return; }
    overlay.remove();
  };
}

// ---- Sign-in pop-up ----
// Signed-out visitors get a sign-in window on the first page they open.
// Closing it keeps it closed until the browser is closed. Picking a name
// and any Google, Discord or GitHub sign-in finish on signin.html.
const SIGNIN_PROMPT_SKIP = /^(privacy|delete-account|unsubscribe|signin)/i;
const SIGNIN_PROMPT_KEY = "signinPromptClosed";

function askToSignIn(account) {
  const page = location.pathname.split("/").pop() || "index.html";
  if (account || SIGNIN_PROMPT_SKIP.test(page) || document.getElementById("signinPromptOverlay")) return;
  try { if (sessionStorage.getItem(SIGNIN_PROMPT_KEY)) return; } catch (e) {}
  const overlay = document.createElement("div");
  overlay.id = "signinPromptOverlay";
  overlay.className = "team-sched-overlay";
  overlay.style.display = "flex";
  overlay.innerHTML = `
    <div class="team-sched-modal signin-prompt-modal" role="dialog" aria-modal="true" aria-labelledby="signinPromptTitle">
      <div class="team-sched-header">
        <div class="team-sched-title" id="signinPromptTitle">Sign in to play</div>
        <button type="button" class="team-sched-close" onclick="closeSignInPrompt()" aria-label="Close">&times;</button>
      </div>
      <div class="signin-prompt-body signin-card">
        <p class="fav-prompt-text">Make your picks, keep your season record, and show up on the leaderboard. Sign in once and this device remembers you.</p>
        <button type="button" class="btn-provider" onclick="promptProvider('google')">Continue with Google</button>
        <button type="button" class="btn-provider" onclick="promptProvider('discord')">Continue with Discord</button>
        <button type="button" class="btn-provider" onclick="promptProvider('github')">Continue with GitHub</button>
        <div class="signin-divider"><span>or use email</span></div>
        <input type="email" class="form-field" id="spEmail" placeholder="Email" autocomplete="email" />
        <input type="password" class="form-field" id="spPassword" placeholder="Password" autocomplete="current-password" />
        <div class="signin-buttons">
          <button type="button" class="btn-submit" onclick="promptEmailSignIn()">Sign In</button>
          <button type="button" class="btn-provider" onclick="promptCreateAccount()">Create Account</button>
        </div>
        <button type="button" class="details-link signin-forgot" onclick="promptForgot()">Forgot password?</button>
        <div id="spStatus" class="status-alert"></div>
        <button type="button" class="btn-ctrl signin-prompt-later" onclick="closeSignInPrompt()">Just looking for now</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
}

function closeSignInPrompt() {
  try { sessionStorage.setItem(SIGNIN_PROMPT_KEY, "1"); } catch (e) {}
  const overlay = document.getElementById("signinPromptOverlay");
  if (overlay) overlay.remove();
}

// Where sign-in emails and providers come back to: the sign-in page, which
// then sends them on to this page.
const signInReturn = () => new URL(signInUrl(), location.href).href;

function promptStatus(color, text) {
  const el = document.getElementById("spStatus");
  if (el) { el.style.color = color; el.textContent = text; }
}

function promptCreds() {
  const email = document.getElementById("spEmail").value.trim();
  const password = document.getElementById("spPassword").value;
  if (!email || !password) { promptStatus("var(--danger)", "Enter your email and a password."); return null; }
  return { email, password };
}

async function promptProvider(provider) {
  promptStatus("var(--text-muted)", "Opening sign-in...");
  const { error } = await supabaseClient.auth.signInWithOAuth({ provider, options: { redirectTo: signInReturn() } });
  if (error) promptStatus("var(--danger)", error.message);
}

async function promptEmailSignIn() {
  const creds = promptCreds();
  if (!creds) return;
  promptStatus("var(--text-muted)", "Signing in...");
  const { error } = await supabaseClient.auth.signInWithPassword(creds);
  if (error) {
    return promptStatus("var(--danger)", /confirm/i.test(error.message) ? "Confirm your email first. The link is in your inbox."
      : /invalid/i.test(error.message) ? "That email and password don't match." : error.message);
  }
  // Signed in: with a name, this page again; without one, the sign-in page to pick it.
  const account = await currentAccount();
  if (account && account.name) location.reload();
  else location.href = signInUrl();
}

async function promptCreateAccount() {
  const creds = promptCreds();
  if (!creds) return;
  if (creds.password.length < 8) return promptStatus("var(--danger)", "Passwords need at least 8 characters.");
  promptStatus("var(--text-muted)", "Creating your account...");
  const { data, error } = await supabaseClient.auth.signUp({ ...creds, options: { emailRedirectTo: signInReturn() } });
  if (error) return promptStatus("var(--danger)", error.message);
  if (data.session) { location.href = signInUrl(); return; }
  promptStatus("var(--success)", `Almost done. Open the link we sent to ${creds.email} to finish signing up.`);
}

async function promptForgot() {
  const email = document.getElementById("spEmail").value.trim();
  if (!email) return promptStatus("var(--danger)", "Type your email above first.");
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: signInReturn() });
  if (error) return promptStatus("var(--danger)", error.message);
  promptStatus("var(--success)", `If ${email} has an account, a reset link is on its way.`);
}

// Site admins get Host Picks and Admin in place of the Discord link.
async function showAdminLinks(account) {
  if (!account) return;
  const discord = document.querySelector(".site-nav .nav-discord");
  if (!discord) return;
  const { data, error } = await supabaseClient.rpc("is_site_admin");
  if (error || data !== true) return;
  const links = document.createElement("span");
  links.className = "nav-admin-links";
  links.innerHTML = `<a href="hostpicks.html" class="nav-discord">Host Picks</a><a href="admin.html" class="nav-discord">Admin</a>`;
  discord.replaceWith(links);
}

// The details' Win Probability chart: the home team's chance as a line.
// While a game is on, the line covers only the part of the game played so
// far (periods of periodSec seconds; overtime fills the chart).
// ---- Box score: every player's stat line, one team at a time ----
// From the same ESPN game summary Details already loads. Football shows
// passing, rushing, receiving, defense, interceptions and kicking; hoops
// one table of everyone who played, starters first, with team totals.
// The team picked stays picked through live updates.
const boxScoreTeam = {};   // event id -> 0 (away) or 1 (home)
const BOX_FOOTBALL = [
  ["passing", "Passing"], ["rushing", "Rushing"], ["receiving", "Receiving"],
  ["defensive", "Defense"], ["interceptions", "Interceptions"], ["kicking", "Kicking"], ["punting", "Punting"]
];
const BOX_HOOPS_COLS = ["MIN", "PTS", "FG", "3PT", "FT", "REB", "AST", "STL", "BLK", "TO", "PF"];

function boxScoreSection(s, away, home, sport) {
  const players = (s && s.boxscore && s.boxscore.players) || [];
  const eventId = String((s && s.header && s.header.id) || "");
  const sides = [away, home].map(c => players.find(p => p.team && c.team && String(p.team.id) === String(c.team.id)));
  if (!sides[0] && !sides[1]) return "";
  const pick = boxScoreTeam[eventId] === 1 && sides[1] ? 1 : sides[0] ? 0 : 1;
  const name = a => escapeHtml((a && (a.shortName || a.displayName)) || "");
  const table = (labels, rows, totals) => `<div class="box-scroll"><table class="details-table box-table">
      <tr><th></th>${labels.map(l => `<th>${escapeHtml(l)}</th>`).join("")}</tr>
      ${rows.join("")}
      ${totals ? `<tr class="box-total"><td>Team</td>${totals.map(v => `<td>${escapeHtml(v)}</td>`).join("")}</tr>` : ""}
    </table></div>`;

  const panel = side => {
    if (!side) return `<div class="details-note">No stats yet.</div>`;
    const groups = side.statistics || [];
    if (sport === "hoops") {
      const g = groups[0];
      if (!g || !(g.athletes || []).length) return `<div class="details-note">No stats yet.</div>`;
      const labels = g.labels || g.names || [];
      const cols = BOX_HOOPS_COLS.map(l => labels.indexOf(l)).filter(i => i >= 0);
      const played = g.athletes.filter(a => !a.didNotPlay && (a.stats || []).length);
      const rows = played.map((a, i) => `<tr class="${a.starter && !(played[i + 1] || {}).starter && played[i + 1] ? "box-last-starter" : ""}">
          <td>${name(a.athlete)}</td>${cols.map(c => `<td>${escapeHtml(a.stats[c] ?? "")}</td>`).join("")}</tr>`);
      const totals = (g.totals || []).length ? cols.map(c => g.totals[c] ?? "") : null;
      return played.length ? table(cols.map(c => labels[c]), rows, totals) : `<div class="details-note">No stats yet.</div>`;
    }
    const parts = BOX_FOOTBALL.map(([key, title]) => {
      const g = groups.find(x => x.name === key);
      if (!g || !(g.athletes || []).length) return "";
      const labels = g.labels || [];
      const athletes = key === "defensive" ? g.athletes.slice(0, 8) : g.athletes;
      const rows = athletes.map(a => `<tr><td>${name(a.athlete)}</td>${labels.map((_, i) => `<td>${escapeHtml((a.stats || [])[i] ?? "")}</td>`).join("")}</tr>`);
      return `<div class="box-group">${title}</div>${table(labels, rows, null)}`;
    }).join("");
    return parts || `<div class="details-note">No stats yet.</div>`;
  };

  const abbr = c => escapeHtml((c.team && (c.team.abbreviation || c.team.shortDisplayName)) || "");
  return detailsSection("Box Score", `
    <div class="box-tabs" role="tablist">
      ${[away, home].map((c, i) => `<button type="button" class="box-tab${i === pick ? " active" : ""}" ${sides[i] ? "" : "disabled"}
        onclick="pickBoxScoreTeam(this, '${eventId}', ${i})">${abbr(c)}</button>`).join("")}
    </div>
    ${sides.map((side, i) => `<div class="box-panel"${i === pick ? "" : " hidden"}>${panel(side)}</div>`).join("")}`);
}

function pickBoxScoreTeam(btn, eventId, i) {
  boxScoreTeam[eventId] = i;
  const box = btn.closest(".details-section");
  box.querySelectorAll(".box-tab").forEach((b, j) => b.classList.toggle("active", j === i));
  box.querySelectorAll(".box-panel").forEach((p, j) => { p.hidden = j !== i; });
}

function winProbSection(s, home, away, state, periods, periodSec) {
  const wp = (s.winprobability || []).map(p => p.homeWinPercentage).filter(v => typeof v === "number");
  if (wp.length < 2) return "";
  const W = 300, H = 80, PAD = 3;
  let span = 1;
  const st = (((s.header || {}).competitions || [])[0] || {}).status || {};
  if (state === "in" && st.period) {
    const left = typeof st.clock === "number" ? st.clock : periodSec;
    span = st.period > periods ? 1 : Math.min(1, Math.max(0.03, ((st.period - 1) * periodSec + (periodSec - left)) / (periods * periodSec)));
  }
  const y = v => (PAD + (1 - v) * (H - 2 * PAD)).toFixed(1);
  const pts = wp.map((v, i) => `${(i / (wp.length - 1) * W * span).toFixed(1)},${y(v)}`).join(" ");
  const last = wp[wp.length - 1];
  const homeAbbr = (home.team && home.team.abbreviation) || "Home";
  const awayAbbr = (away.team && away.team.abbreviation) || "Away";
  // Never "100%" while it's still being played.
  const pct = p => { const r = Math.round(p * 100); return state !== "post" && r >= 100 ? ">99%" : `${r}%`; };
  const leader = last >= 0.5 ? `${homeAbbr} ${pct(last)}` : `${awayAbbr} ${pct(1 - last)}`;
  return detailsSection("Win Probability", `
      <div class="wp-wrap">
        <svg class="wp-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Win probability">
          <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" class="wp-mid"/>
          <polyline points="${pts}" class="wp-line"/>
        </svg>
        <span class="wp-team top">${homeAbbr}</span>
        <span class="wp-team bottom">${awayAbbr}</span>
      </div>
      <div class="details-note">${state === "post" ? "At the end" : "Right now"}: ${leader}</div>`);
}

// ---- Your Team ----
// For a signed-in player with a favorite in this page's sport: record,
// last game, next game (or the live score), and their team's games on the
// page get a gold edge. Pages call renderMyTeam() after drawing their games.
const MY_TEAM_FEEDS = {
  cfb: id => `https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${id}/schedule?season=${SEASON.football}`,
  nfl: id => `https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${id}/schedule?season=${SEASON.football}`,
  hoops: id => `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams/${id}/schedule?season=${SEASON.hoops}&seasontype=2`
};
const myTeamCache = {};

// A team's schedule with its bowl or playoff games: ESPN's plain schedule
// leaves out the postseason, so football asks for that part too.
async function fetchTeamSchedule(url, withPostseason = true) {
  const get = async u => { const res = await fetch(u); if (!res.ok) throw new Error("bad response"); return res.json(); };
  const [data, post] = await Promise.all([get(url), withPostseason ? get(`${url}&seasontype=3`).catch(() => null) : null]);
  if (post && post.events) {
    const ids = new Set((data.events || []).map(e => e.id));
    data.events = [...(data.events || []), ...post.events.filter(e => !ids.has(e.id))];
  }
  return data;
}

// Their team's games get a stripe on the left in the team's two colors,
// set here as --fav-1 and --fav-2 (gold until the colors load). A second
// color that's missing, near white or near black repeats the first.
async function setFavColors(sport, id, t) {
  let main = t.color, alt = t.alternateColor;
  if (!main || !alt) {
    try {
      const list = await loadTeamColors(sport === "nfl" ? "nfl" : "ncaa");
      const c = list && list[id];
      if (c) { main = main || c[0]; alt = alt || c[1]; }
    } catch (e) {}
  }
  if (!/^[0-9a-f]{6}$/i.test(main || "")) return;
  const light = hex => {
    const n = parseInt(hex, 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  };
  const usable = /^[0-9a-f]{6}$/i.test(alt || "") && alt.toLowerCase() !== main.toLowerCase() &&
    light(alt) < 0.9 && light(alt) > 0.08;
  const root = document.documentElement.style;
  root.setProperty("--fav-1", `#${main}`);
  root.setProperty("--fav-2", `#${usable ? alt : main}`);
}

async function renderMyTeam() {
  const section = document.getElementById("myTeamSection");
  const box = document.getElementById("myTeamBox");
  const sport = pageSport();
  const team = signedInAccount && signedInAccount.favorites && signedInAccount.favorites[sport];
  document.querySelectorAll(".fav-game").forEach(el => el.classList.remove("fav-game"));
  if (!team || !team.id) {
    if (section) section.style.display = "none";
    return;
  }
  const mine = normalizeTeam(team.name);
  document.querySelectorAll("[data-teams]").forEach(el => {
    if (el.dataset.teams.split("|").includes(mine)) el.classList.add("fav-game");
  });
  if (!section || !box) return;
  section.style.display = "";

  const key = `${sport}:${team.id}`;
  if (!myTeamCache[key]) {
    try {
      myTeamCache[key] = await fetchTeamSchedule(MY_TEAM_FEEDS[sport](team.id), sport !== "hoops");
    } catch (e) {
      box.innerHTML = `<div class="team-sched-note">Couldn't load ${escapeHtml(team.name)}'s games right now.</div>`;
      return;
    }
  }
  const data = myTeamCache[key];
  setFavColors(sport, team.id, data.team || {});
  const score = v => v === null || v === undefined ? "" : typeof v === "object" ? String(v.displayValue ?? v.value ?? "") : String(v);
  const logoOf = t => (t.logos && t.logos[0] && t.logos[0].href) || t.logo || "";

  // Each game from this team's side.
  const games = (data.events || []).map(ev => {
    const comp = (ev.competitions || [])[0] || {};
    const sides = comp.competitors || [];
    const me = sides.find(c => String((c.team && c.team.id) || c.id) === String(team.id));
    const opp = sides.find(c => c !== me);
    if (!me || !opp) return null;
    const oppTeam = opp.team || {};
    const status = (comp.status && comp.status.type) || {};
    const rank = c => { const r = c.curatedRank && c.curatedRank.current; return r && r <= 25 ? `#${r} ` : ""; };
    const media = ((comp.broadcasts || [])[0] || {}).media;
    return {
      date: new Date(ev.date),
      timeSet: comp.timeValid !== false,
      prefix: comp.neutralSite ? "vs" : me.homeAway === "away" ? "@" : "vs",
      opp: `${rank(opp)}${oppTeam.shortDisplayName || oppTeam.displayName || "TBD"}`,
      oppLogo: logoOf(oppTeam),
      myRank: rank(me),
      done: status.completed === true,
      live: status.state === "in",
      detail: status.shortDetail || status.detail || "",
      won: me.winner === true,
      lost: opp.winner === true,
      myScore: score(me.score),
      oppScore: score(opp.score),
      tv: media ? media.shortName || "" : "",
      id: String(ev.id)
    };
  }).filter(Boolean).sort((a, b) => a.date - b.date);

  const last = [...games].reverse().find(g => g.done);
  const live = games.find(g => g.live);
  // The schedule feed leaves out the score and clock while a game is on:
  // those come from the game's own summary, fresh on every redraw.
  if (live) {
    try {
      const res = await fetch(MY_TEAM_FEEDS[sport](team.id).replace(/teams\/[^?]*\?.*$/, `summary?event=${live.id}`));
      const comp = (((await res.json()).header || {}).competitions || [])[0] || {};
      const sides = comp.competitors || [];
      const me = sides.find(c => String((c.team && c.team.id) || c.id) === String(team.id));
      const opp = sides.find(c => c !== me);
      if (me && opp) { live.myScore = score(me.score); live.oppScore = score(opp.score); }
      const st = comp.status && comp.status.type;
      if (st && (st.shortDetail || st.detail)) live.detail = st.shortDetail || st.detail;
    } catch (_) {}
  }
  const liveText = g => [g.myScore !== "" && g.oppScore !== "" ? `${g.myScore}-${g.oppScore}` : "", escapeHtml(g.detail)].filter(Boolean).join(" · ");
  const next = games.find(g => !g.done && !g.live);
  const oppHtml = g => `${g.oppLogo ? `<img src="${escapeHtml(g.oppLogo)}" alt="" onerror="this.style.display='none'">` : ""}<span>${g.prefix} ${escapeHtml(g.opp)}</span>`;

  // The line, if the game is in a week the page has loaded.
  const lineFor = g => {
    const hit = Object.values(weekSchedules).flat().find(x => x && String(x.eventId || x.matchupKey) === g.id);
    return hit && hit.rawOdds ? hit.rawOdds : "";
  };

  const rows = [];
  if (live) {
    rows.push(`<div class="my-team-row live"><span class="my-team-tag">Live</span>
      <span class="my-team-opp">${oppHtml(live)}</span>
      <span class="my-team-result">${liveText(live)}</span></div>`);
  }
  if (last) {
    const result = last.won ? "W" : last.lost ? "L" : "T";
    rows.push(`<div class="my-team-row"><span class="my-team-tag">Last</span>
      <span class="my-team-opp">${oppHtml(last)}</span>
      <span class="my-team-result ${last.won ? "win" : last.lost ? "loss" : ""}">${result} ${last.myScore}-${last.oppScore}</span></div>`);
  }
  if (next) {
    const day = next.date.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" });
    const time = next.timeSet && !(next.date.getHours() === 0 && next.date.getMinutes() === 0)
      ? next.date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "Time TBD";
    const extra = [time, next.tv, lineFor(next)].filter(Boolean).join(" · ");
    rows.push(`<div class="my-team-row"><span class="my-team-tag">Next</span>
      <span class="my-team-opp">${oppHtml(next)}</span>
      <span class="my-team-result">${day}</span></div>
      <div class="my-team-extra">${escapeHtml(extra)}</div>`);
  } else if (!live) {
    rows.push(`<div class="my-team-extra">No more games on the schedule.</div>`);
  }

  const t = data.team || {};
  const meta = [t.recordSummary, t.standingSummary].filter(Boolean).join(" · ");
  const rankNow = (live || next || last || {}).myRank || "";
  const scheduleButton = typeof openTeamSchedule === "function"
    ? `<button type="button" class="btn-ctrl my-team-btn" onclick="openTeamSchedule('${team.id}', '${escapeHtml(team.name).replace(/'/g, "&#39;")}', '${escapeHtml(team.logo || "")}')">Full Schedule</button>` : "";
  // SEC football and SEC hoops: the Team Schedule graphic under the games
  // and the Full Schedule button (only for the 16 SEC teams).
  const graphic = (sport === "cfb" || sport === "hoops") && typeof drawTeamScheduleGraphic === "function";
  box.innerHTML = `
    <div class="my-team-head">
      ${team.logo ? `<img class="my-team-logo" src="${escapeHtml(team.logo)}" alt="">` : ""}
      <div>
        <div class="my-team-name">${escapeHtml(rankNow)}${escapeHtml(team.name)}</div>
        <div class="my-team-meta">${escapeHtml(meta)}</div>
      </div>
    </div>
    ${rows.join("")}
    ${scheduleButton}
    ${graphic ? `<canvas class="my-team-graphic" width="1920" height="1080"></canvas>` : ""}`;
  if (graphic) {
    const canvas = box.querySelector(".my-team-graphic");
    const drawn = await drawTeamScheduleGraphic(canvas, team.id, data, sport).catch(() => false);
    if (!drawn) canvas.remove();
  }
  // Season stat ranks and player leaders, where the page has them.
  if (typeof fillMyTeamStats === "function") fillMyTeamStats(box, data.team || {});
}

// ---- Favorite team prompt ----
// On a leaderboard page, a signed-in player with no favorite for that
// page's sport gets a pop-up to pick one. "Not now" waits a week.
const FAV_PROMPT_SPORTS = {
  cfb: { label: "college football", secFirst: true, urls: [
    "https://site.api.espn.com/apis/v2/sports/football/college-football/standings?group=80",
    "https://site.web.api.espn.com/apis/v2/sports/football/college-football/standings?group=80"] },
  nfl: { label: "NFL", secFirst: false, urls: [
    "https://site.api.espn.com/apis/v2/sports/football/nfl/standings",
    "https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings"] },
  hoops: { label: "college basketball", secFirst: true, urls: [
    "https://site.api.espn.com/apis/v2/sports/basketball/mens-college-basketball/standings",
    "https://site.web.api.espn.com/apis/v2/sports/basketball/mens-college-basketball/standings"] }
};
const FAV_PROMPT_WAIT_MS = 7 * 24 * 60 * 60 * 1000;
let favPromptGroups = [];

function askForFavorite(account) {
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  // Leaderboards and picks pages (most people go straight to picks).
  if (!/^(index|nflindex|hoopsindex|makepicks|nflmakepicks|hoopsmakepicks)\.html$/.test(page)) return;
  const sport = pageSport();
  if (!account || !account.name || (account.favorites && account.favorites[sport])) return;
  try {
    const snoozed = Number(localStorage.getItem(`favPromptSnooze_${sport}`) || 0);
    if (Date.now() - snoozed < FAV_PROMPT_WAIT_MS) return;
  } catch (e) {}
  openFavoritePrompt(sport);
}

async function openFavoritePrompt(sport) {
  const info = FAV_PROMPT_SPORTS[sport];
  const overlay = document.createElement("div");
  overlay.id = "favPromptOverlay";
  overlay.className = "team-sched-overlay";
  overlay.style.display = "flex";
  overlay.innerHTML = `
    <div class="team-sched-modal fav-prompt-modal" role="dialog" aria-modal="true" aria-labelledby="favPromptTitle">
      <div class="team-sched-header">
        <div class="team-sched-title" id="favPromptTitle">Who is your favorite ${info.label} team?</div>
        <button type="button" class="team-sched-close" onclick="snoozeFavoritePrompt('${sport}')" aria-label="Close">&times;</button>
      </div>
      <div class="fav-prompt-body">
        <p class="fav-prompt-text">Your team's logo shows next to your name, and you'll count toward your fan base in the Fanbase Showdown.</p>
        <div id="favPromptTeams"><div class="signin-note">Loading teams...</div></div>
        <div class="fav-prompt-status" id="favPromptStatus"></div>
        <div class="fav-prompt-actions">
          <button type="button" class="btn-ctrl" onclick="snoozeFavoritePrompt('${sport}')">Not now</button>
          <a class="details-link" href="account.html">All my teams &rarr;</a>
        </div>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  let data = null;
  for (const url of info.urls) {
    try {
      const res = await fetch(url);
      if (res.ok) { data = await res.json(); break; }
    } catch (e) {}
  }
  const box = document.getElementById("favPromptTeams");
  if (!data) {
    box.innerHTML = `<div class="signin-note">Couldn't load the teams right now. You can pick one any time on your <a href="account.html">account page</a>.</div>`;
    return;
  }
  const under = (node, out = []) => {
    ((node.standings && node.standings.entries) || []).forEach(e => e.team && out.push(e.team));
    (node.children || []).forEach(c => under(c, out));
    return out;
  };
  const plain = n => (n || "").replace(/[^\p{L}\p{N} .'&()-]/gu, "").trim().slice(0, 40);
  const toTeam = t => ({
    id: String(t.id),
    name: plain(t.shortDisplayName || t.location || t.displayName),
    logo: (t.logos && t.logos[0] && t.logos[0].href) || (sport === "nfl" ? "" : `https://a.espncdn.com/i/teamlogos/ncaa/500/${t.id}.png`)
  });
  const tops = data.children && data.children.length ? data.children : [data];
  favPromptGroups = tops.map(c => ({
    name: c.name || c.abbreviation || "Teams",
    isSec: info.secFirst && (c.abbreviation === "SEC" || /southeastern/i.test(c.name || "")),
    teams: under(c).map(toTeam).filter(t => t.id && /^https:\/\/a\.espncdn\.com\//.test(t.logo)).sort((a, b) => a.name.localeCompare(b.name))
  })).filter(g => g.teams.length).sort((a, b) => (b.isSec - a.isSec) || a.name.localeCompare(b.name));

  const button = t => `<button type="button" class="fav-team" onclick="saveFavoriteFromPrompt('${sport}', '${t.id}')"><img src="${escapeHtml(t.logo)}" alt="" loading="lazy" /><span>${escapeHtml(t.name)}</span></button>`;
  const group = g => `<div class="fav-conf">${escapeHtml(g.name)}</div><div class="fav-grid">${g.teams.map(button).join("")}</div>`;
  const sec = favPromptGroups.filter(g => g.isSec);
  const rest = favPromptGroups.filter(g => !g.isSec);
  box.innerHTML = sec.length
    ? `${sec.map(group).join("")}
       <button type="button" class="details-link fav-more" onclick="this.nextElementSibling.classList.toggle('open'); this.innerHTML = this.nextElementSibling.classList.contains('open') ? 'Other conferences &#9652;' : 'Other conferences &#9662;';">Other conferences &#9662;</button>
       <div class="fav-others">${rest.map(group).join("")}</div>`
    : favPromptGroups.map(group).join("");
}

function closeFavoritePrompt() {
  const overlay = document.getElementById("favPromptOverlay");
  if (overlay) overlay.remove();
}

function snoozeFavoritePrompt(sport) {
  try { localStorage.setItem(`favPromptSnooze_${sport}`, String(Date.now())); } catch (e) {}
  closeFavoritePrompt();
}

async function saveFavoriteFromPrompt(sport, id) {
  const team = favPromptGroups.flatMap(g => g.teams).find(t => t.id === id);
  if (!team) return;
  const status = document.getElementById("favPromptStatus");
  status.style.color = "var(--text-muted)";
  status.textContent = "Saving...";
  const { data, error } = await supabaseClient.rpc("set_favorite", { p_sport: sport, p_team: team });
  if (error) {
    status.style.color = "var(--danger)";
    status.textContent = error.message;
    return;
  }
  signedInAccount = { ...signedInAccount, favorites: data || {} };
  renderAccountBar();
  if (typeof onAccountReady === "function") onAccountReady(signedInAccount);
  const me = (signedInAccount.name || "").toLowerCase();
  playerFavorites[me] = { ...(playerFavorites[me] || {}), [sport]: team };
  status.style.color = "var(--success)";
  status.textContent = `${team.name} saved!`;
  setTimeout(closeFavoritePrompt, 900);
}

function renderAccountBar() {
  const bar = document.getElementById("accountBar");
  if (!bar || signedInAccount === undefined) return;
  const account = signedInAccount;
  if (account && account.name) {
    const logo = favoriteLogoHtml(account.favorites);
    bar.innerHTML = `<a href="account.html" class="account-name" title="Your account">${logo}<strong>${escapeHtml(account.name)}</strong></a>${championChipsHtml(account.name)} · <button type="button" class="account-link" onclick="signOut(thisPage())">Sign out</button>`;
  } else if (account) {
    bar.innerHTML = `<button type="button" class="account-link" onclick="location.href = signInUrl()">Choose your name</button>`;
  } else {
    bar.innerHTML = `<button type="button" class="account-link" onclick="location.href = signInUrl()">Sign in</button>`;
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => { addSiteMenu(); setupPopCards(); });
else { addSiteMenu(); setupPopCards(); }

// ---- Your Season and Your Team pop-ups ----
// On the leaderboards these two open from links under the menu bar instead
// of sitting on the page. Each card moves into its own pop-up, where it's
// still filled and hidden the same way; a link shows once its card has
// something in it.
const POP_CARDS = [["yourSeasonCard", "&#128202; Your Season"], ["myTeamSection", "&#127944; Your Team"]];

function setupPopCards() {
  const nav = document.querySelector(".site-nav");
  const cards = POP_CARDS.filter(([id]) => document.getElementById(id));
  if (!nav || !cards.length || document.getElementById("navPopLinks")) return;
  const row = document.createElement("div");
  row.className = "nav-pop-links";
  row.id = "navPopLinks";
  nav.appendChild(row);
  cards.forEach(([id, label]) => {
    const card = document.getElementById(id);
    const overlay = document.createElement("div");
    overlay.className = "team-sched-overlay pop-card-overlay";
    overlay.id = `${id}Pop`;
    overlay.addEventListener("click", e => { if (e.target === overlay) closePopCard(id); });
    const modal = document.createElement("div");
    modal.className = "pop-card-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `<button type="button" class="team-sched-close pop-card-close" aria-label="Close" onclick="closePopCard('${id}')">&times;</button>`;
    card.replaceWith(overlay);
    modal.appendChild(card);
    overlay.appendChild(modal);
    const link = document.createElement("button");
    link.type = "button";
    link.className = "nav-pop-link";
    link.id = `${id}Link`;
    link.innerHTML = label;
    link.onclick = () => openPopCard(id);
    row.appendChild(link);
    // The page shows or hides the card as before; the link follows it.
    const sync = () => {
      link.hidden = card.style.display === "none";
      row.hidden = [...row.children].every(b => b.hidden);
    };
    new MutationObserver(sync).observe(card, { attributes: true, attributeFilter: ["style"] });
    sync();
  });
}

function openPopCard(id) {
  const overlay = document.getElementById(`${id}Pop`);
  if (!overlay) return;
  overlay.style.display = "flex";
  document.body.classList.add("pop-open");
}

function closePopCard(id) {
  const overlay = document.getElementById(`${id}Pop`);
  if (overlay) overlay.style.display = "none";
  if (![...document.querySelectorAll(".pop-card-overlay")].some(o => o.style.display === "flex")) document.body.classList.remove("pop-open");
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") POP_CARDS.forEach(([id]) => closePopCard(id));
});

// ---- Accounts ----
// Signing in keeps you signed in on this device. Each account claims one
// name (on signin.html), and picks are saved under it.

// The page to come back to after signing in.
const thisPage = () => (location.pathname.split("/").pop() || "index.html") + location.search;
const signInUrl = next => `signin.html?next=${encodeURIComponent(next || thisPage())}`;

// { user, name, favorites } when signed in (name is null until one is
// claimed), or null.
async function currentAccount() {
  try {
    const { data } = await supabaseClient.auth.getSession();
    const user = data && data.session && data.session.user;
    if (!user) return null;
    const { data: profile } = await supabaseClient.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
    if (!profile) {
      // Hosts and admins get their name set up for them (host-admin.sql);
      // everyone else gets null and chooses one on the sign-in page.
      const { data: adminName } = await supabaseClient.rpc("claim_admin_name");
      if (adminName) return { user, name: adminName, favorites: {} };
    }
    // Signing in to a deactivated account turns it back on (account-
    // deactivate.sql). The sign-in page says so.
    if (profile && profile.deactivated_at) {
      const { data: back } = await supabaseClient.rpc("reactivate_my_account");
      if (back) { profile.deactivated_at = null; try { sessionStorage.setItem("reactivated", back); } catch (_) {} }
    }
    // Remembered on this device, so the next visit can open on that sport
    // before the account has loaded (index.js).
    try {
      if (profile && profile.default_sport) localStorage.setItem("defaultSport", profile.default_sport);
      else localStorage.removeItem("defaultSport");
    } catch (_) {}
    return { user, name: profile ? profile.display_name : null, favorites: (profile && profile.favorites) || {}, defaultSport: (profile && profile.default_sport) || null };
  } catch (err) {
    console.error("Account check failed:", err);
    return null;
  }
}

// For pages that need an account with a name: sends everyone else to sign in.
async function requireAccount() {
  const account = await currentAccount();
  if (!account || !account.name) {
    location.replace(signInUrl());
    return null;
  }
  try { localStorage.setItem("secPickEmUserName", account.name); } catch (e) {}
  return account;
}

async function signOut(next) {
  await supabaseClient.auth.signOut();
  location.href = next || "index.html";
}

// Who to message about account trouble.
const accountHelpHtml = () => SITE.discord
  ? `Can't sign in, or someone has your name? <a href="${SITE.discord}" target="_blank" rel="noopener">DM ${SITE.accountHelp || "us"} on Discord</a>.`
  : "";

// ---- Contact: email, X, Discord and a message form ----
// Any element with data-contact-box gets one; its value is the heading.
function contactBoxHtml(heading) {
  const who = SITE.accountHelp || "us";
  return `<div class="contact-heading">${escapeHtml(heading || `Questions, issues, comments? Contact ${who}:`)}</div>
    <button type="button" class="btn-provider contact-open" onclick="openContactForm()">Send ${escapeHtml(who)} a message</button>`;
}

// Every way to reach accountHelp, as links in a sentence each.
function contactWaysHtml() {
  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;
  const ways = [
    SITE.contactX && `DM me on X/Twitter: ${link(`https://x.com/${SITE.contactX}`, `@${SITE.contactX}`)}`,
    SITE.discord && `DM me on Discord: ${link(SITE.discord, SITE.contactDiscord || SITE.accountHelp || "our server")}`,
    SITE.contactEmail && `Email me: <a href="mailto:${SITE.contactEmail}">${escapeHtml(SITE.contactEmail)}</a>`,
    SITE.contactForm && "Or fill out the form below. Make sure your email is right so I can reply to you."
  ].filter(Boolean);
  return `<div class="contact-ways"><p>You can reach me any of these ways:</p><ul>${ways.map(w => `<li>${w}</li>`).join("")}</ul></div>`;
}

// The message form, in a pop-up made the first time it's opened.
function openContactForm() {
  let overlay = document.getElementById("contactOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "contactOverlay";
    overlay.className = "team-sched-overlay";
    overlay.onclick = e => { if (e.target === overlay) closeContactForm(); };
    overlay.innerHTML = `
      <div class="team-sched-modal contact-modal" role="dialog" aria-modal="true" aria-labelledby="contactTitle">
        <div class="team-sched-header">
          <div class="team-sched-title" id="contactTitle">Message ${escapeHtml(SITE.accountHelp || "us")}</div>
          <button type="button" class="team-sched-close" onclick="closeContactForm()" aria-label="Close">&times;</button>
        </div>
        <div class="contact-body">
        ${contactWaysHtml()}
        ${SITE.contactForm ? `<form class="contact-form" onsubmit="sendContactMessage(this); return false;">
          <label class="contact-label" for="contactReply">Your email<small>So I can reply to you</small></label>
          <input class="form-field" id="contactReply" name="reply" type="email" maxlength="120" autocomplete="email" required />
          <label class="contact-label" for="contactName">Your picks name<small>What name do you go by on this site?</small></label>
          <input class="form-field" id="contactName" name="name" maxlength="60" autocomplete="off" />
          <label class="contact-label" for="contactMessage">What's goin' on, cuz?</label>
          <textarea class="form-field" id="contactMessage" name="message" maxlength="2000" rows="7" required></textarea>
          <input class="contact-trap" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
          <button type="submit" class="btn-submit">Send Message</button>
          <div class="contact-status"></div>
        </form>` : ""}
        </div>
      </div>`;
    document.body.appendChild(overlay);
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeContactForm(); });
  }
  const nameField = document.getElementById("contactName");
  if (nameField && !nameField.value && signedInAccount && signedInAccount.name) nameField.value = signedInAccount.name;
  const status = overlay.querySelector(".contact-status");
  if (status) status.innerHTML = "";
  overlay.style.display = "flex";
}

function closeContactForm() {
  const overlay = document.getElementById("contactOverlay");
  if (overlay) overlay.style.display = "none";
}

async function sendContactMessage(form) {
  const status = form.querySelector(".contact-status");
  const button = form.querySelector("button[type=submit]");
  const field = n => form.elements[n].value.trim();
  if (!field("message")) return;
  const say = (color, html) => { status.style.color = color; status.innerHTML = html; };
  button.disabled = true;
  say("var(--text-muted)", "Sending...");
  try {
    // Gives up after 20 seconds instead of saying "Sending..." forever.
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("No answer after 20 seconds")), 20000));
    const { error } = await Promise.race([timeout, supabaseClient.functions.invoke("contact", {
      body: { name: field("name"), reply: field("reply"), message: field("message"), website: field("website"),
              account: (signedInAccount && signedInAccount.name) || "", page: thisPage() }
    })]);
    if (error) throw error;
    form.elements.message.value = "";
    say("var(--success)", "Sent. Thanks! You'll hear back by email.");
  } catch (err) {
    console.error("Contact form failed:", err);
    say("var(--danger)", `Couldn't send that.${SITE.contactEmail ? ` Email <a href="mailto:${SITE.contactEmail}">${escapeHtml(SITE.contactEmail)}</a> instead.` : ""}`);
  }
  button.disabled = false;
}

// On a picks page: the name box shows the account's name and can't be changed.
function showAccountName(account) {
  const input = document.getElementById("userNameInput");
  if (input) {
    input.value = account.name;
    input.readOnly = true;
  }
  const reminder = document.querySelector(".name-reminder");
  if (reminder) {
    reminder.innerHTML = `Picking as <strong>${account.name}</strong> · <a href="#" onclick="signOut('${thisPage()}'); return false;">Sign out</a><br>${accountHelpHtml()}`;
  }
}

// ---- Player badges: favorite team logo and weekly titles ----

const escapeHtml = text => String(text ?? "").replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

// Which sport's favorite to show: the section this page belongs to.
const pageSport = () => {
  const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  return /^nfl/.test(page) ? "nfl" : /^hoops/.test(page) ? "hoops" : "cfb";
};

// Filled on leaderboard pages: favorites by name, and the weeks each name won.
let playerFavorites = {};   // lower-case name -> { cfb, nfl, hoops }
let weeklyChampions = {};   // lower-case name -> [week numbers]
let championsByWeek = {};   // week -> [names]
let championRecords = {};   // week -> "9-1", the winning record

// No favorite picked for this section: the SEC logo (the NFL shield on NFL
// pages). If the image ever fails to load, it just disappears.
const DEFAULT_FAV_LOGO = {
  cfb: { name: "SEC", logo: "https://a.espncdn.com/i/teamlogos/ncaa_conf/500/8.png" },
  hoops: { name: "SEC", logo: "https://a.espncdn.com/i/teamlogos/ncaa_conf/500/8.png" },
  nfl: { name: "NFL", logo: "https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png" }
};

function favoriteLogoHtml(favorites) {
  const picked = favorites && favorites[pageSport()];
  if (!picked || !picked.logo) {
    const d = DEFAULT_FAV_LOGO[pageSport()];
    return `<img class="fav-logo fav-default" src="${d.logo}" alt="" title="No favorite team yet" onerror="this.remove()" />`;
  }
  const team = picked;
  return `<img class="fav-logo" src="${escapeHtml(team.logo)}" alt="${escapeHtml(team.name)}" title="${escapeHtml(team.name)}" />`;
}

// One crown and a count of weeks won; the weeks show on tap-and-hold
// and in the card's Season So Far box.
function championChipsHtml(name) {
  const weeks = weeklyChampions[(name || "").toLowerCase()] || [];
  if (!weeks.length) return "";
  return `<span class="champ-chip" title="${weeks.map(weekName).join(", ")} champion">&#128081;&times;${weeks.length}</span>`;
}

// Every week won, spelled out, for the Season So Far box on a card.
function championWeeksHtml(name) {
  const weeks = weeklyChampions[(name || "").toLowerCase()] || [];
  return weeks.length ? `
    <div class="season-box">
      <span class="path-line-label">Champion Weeks</span>
      <div>&#128081; ${weeks.map(weekShort).join(", ")}</div>
    </div>` : "";
}

// The standings show just the logo; titles stay on the cards.
const podiumLogoHtml = name => favoriteLogoHtml(playerFavorites[(name || "").toLowerCase()]);

// Top of an opened card: weeks won and how far back, kept off the
// collapsed row so the list stays clean.
function cardBadgesHtml(name, extra = "") {
  const season = seasonRecords[(name || "").toLowerCase()];
  const seasonChip = season && season.c + season.i > 0 ? `<span class="path-chip season-chip">Season ${season.c}-${season.i}</span>` : "";
  const inner = seasonChip + championChipsHtml(name) + extra;
  return inner ? `<div class="card-badges">${inner}</div>` : "";
}

async function loadPlayerFavorites() {
  try {
    const { data } = await supabaseClient.from("profiles").select("display_name, favorites");
    playerFavorites = {};
    (data || []).forEach(p => { playerFavorites[(p.display_name || "").toLowerCase()] = p.favorites || {}; });
  } catch (err) {
    console.error("Favorites load failed:", err);
  }
}

// A finished week's champions: every listener tied for the most correct
// picks that week, the same as #1 in that week's list. Weeks with fewer than
// four games (the SEC Championship, the later Playoff rounds) don't crown one.
const MIN_CHAMPION_GAMES = 4;
function computeWeeklyChampions() {
  weeklyChampions = {};
  championsByWeek = {};
  championRecords = {};
  const weeks = new Set(allWeekRows.map(r => r.week_number));
  weeks.forEach(w => {
    if (w >= CURRENT_OPEN_WEEK || (weekSchedules[w] || []).length < MIN_CHAMPION_GAMES) return;
    const rows = allWeekRows.filter(r => !r.is_host && r.week_number === w)
      .map(r => ({ name: r.user_name, ...gradePicks(r.picks, w) }));
    const best = Math.max(0, ...rows.map(r => r.correct));
    if (best === 0) return;
    const winners = rows.filter(r => r.correct === best);
    championsByWeek[w] = winners.map(r => r.name).sort((a, b) => a.localeCompare(b));
    championRecords[w] = `${best}-${Math.min(...winners.map(r => r.incorrect))}`;
    championsByWeek[w].forEach(n => (weeklyChampions[n.toLowerCase()] ||= []).push(w));
  });
  Object.values(weeklyChampions).forEach(list => list.sort((a, b) => a - b));
}

// Under the weekly picks heading: that week's champions once it's over,
// or last week's while this one is still being played.
function renderChampionLine(weekNum) {
  const pill = document.getElementById("entryPill");
  const bar = pill && pill.closest(".section-title-bar");
  if (!bar) return;
  let line = document.getElementById("weekChampionLine");
  if (!line) {
    line = document.createElement("div");
    line.id = "weekChampionLine";
    line.className = "champion-line";
    // Under the week's stat cards when the page has them; otherwise under
    // the section title.
    const cards = document.getElementById("weekFanStats");
    if (cards) cards.after(line); else bar.after(line);
  }
  const week = championsByWeek[weekNum] ? weekNum : (weekNum === CURRENT_OPEN_WEEK && championsByWeek[weekNum - 1] ? weekNum - 1 : null);
  if (!week) {
    line.style.display = "none";
    return;
  }
  const names = championsByWeek[week];
  line.innerHTML = `<div class="pulse-label">&#128081; ${weekName(week)} ${names.length > 1 ? "Champions" : "Champion"}</div>
    <div class="pulse-stat">${championRecords[week] || ""}</div>
    <div class="champion-line-names">${names.map(n => `<span>${podiumLogoHtml(n)}${escapeHtml(n)}</span>`).join("")}</div>`;
  line.style.display = "";
}

// The visitor's time zone, short: "EDT", "CST". Times on the site are
// already in the visitor's own zone; this labels them so they know.
function tzAbbr(date) {
  try {
    const part = new Intl.DateTimeFormat([], { timeZoneName: "short" }).formatToParts(date).find(p => p.type === "timeZoneName");
    return part ? part.value : "";
  } catch (e) { return ""; }
}

// "Week 7", or the SEC pages' names for later weeks ("SEC Championship").
const weekName = w => (typeof WEEK_NAMES !== "undefined" && WEEK_NAMES[w]) || `Week ${w}`;
const weekShort = w => (typeof WEEK_SHORT !== "undefined" && WEEK_SHORT[w]) || `W${w}`;

const hostKey = name => name.toLowerCase();
const possessive = word => word.endsWith("s") ? `${word}'` : `${word}'s`;

// "Mike, Shane, or Steven"
function hostListText() {
  const h = SITE.hosts;
  return h.length < 3 ? h.join(" or ") : `${h.slice(0, -1).join(", ")}, or ${h[h.length - 1]}`;
}

// Fills {name}-style placeholders with the show's settings.
function siteText(template) {
  const values = {
    name: SITE.name,
    headline: SITE.headline.replace(/\{season\}/g, SEASON.football),
    season: SEASON.football,
    hoopsSeason: SEASON.hoopsLabel,
    logo: SITE.logo,
    website: SITE.website.url,
    websiteLabel: SITE.website.label,
    discord: SITE.discord,
    contact: SITE.contact,
    accountHelp: SITE.accountHelp || "us",
    one: SITE.players.one,
    many: SITE.players.many,
    oneLower: SITE.players.one.toLowerCase(),
    manyLower: SITE.players.many.toLowerCase(),
    lastHost: SITE.hosts[SITE.hosts.length - 1],
    hostList: hostListText()
  };
  return template.replace(/\{(\w+)\}/g, (m, key) => values[key] !== undefined ? values[key] : m);
}

// Page markup marks its show-specific bits:
//   data-site-text="..."   text, e.g. "{many}"
//   data-site-html="..."   HTML, e.g. "{contact}"
//   data-site-attr="href:{website}; alt:{name}"
function applySiteSettings(root = document) {
  root.querySelectorAll("[data-site-text]").forEach(el => { el.textContent = siteText(el.dataset.siteText); });
  root.querySelectorAll("[data-site-html]").forEach(el => { el.innerHTML = siteText(el.dataset.siteHtml); });
  root.querySelectorAll("[data-contact-box]").forEach(el => { el.innerHTML = contactBoxHtml(siteText(el.dataset.contactBox)); });
  root.querySelectorAll("[data-site-attr]").forEach(el => {
    el.dataset.siteAttr.split(";").forEach(pair => {
      const i = pair.indexOf(":");
      if (i > 0) el.setAttribute(pair.slice(0, i).trim(), siteText(pair.slice(i + 1).trim()));
    });
  });
}
document.addEventListener("DOMContentLoaded", () => applySiteSettings());

// The year in front of "Season Standings": tap it to pick another season,
// which reloads the page showing that one (?season= in the address; see
// SEASON). Lists every season from the site's first through this one.
function setupSeasonPick() {
  const select = document.getElementById("seasonPick");
  if (!select || typeof PICKS_TABLE === "undefined") return;
  const sport = noteSport();
  const label = n => sport === "hoops" ? hoopsLabel(n) : String(n);
  const first = FIRST_SEASON[sport];
  const now = currentSeasonFor(sport), showing = seasonFor(sport);
  const seasons = [];
  for (let n = now; n >= first; n--) seasons.push(n);
  select.innerHTML = seasons.map(n => `<option value="${n}"${n === showing ? " selected" : ""}>${label(n)}</option>`).join("");
  document.getElementById("seasonPickYear").textContent = label(showing);
  select.onchange = () => {
    const n = parseInt(select.value, 10);
    const page = location.pathname.split("/").pop() || "index.html";
    location.href = n === now ? page : `${page}?season=${n}`;
  };
  const note = document.getElementById("pastSeasonNote");
  if (note && SEASON.past) {
    const page = location.pathname.split("/").pop() || "index.html";
    note.innerHTML = `Past season, view only. <a href="${page}">Back to ${label(now)}</a>`;
    note.style.display = "block";
  }
}
document.addEventListener("DOMContentLoaded", setupSeasonPick);

// Keys in a saved picks object that aren't picks.
const NON_PICK_KEYS = ["lock_game_id", "lock_matchup_key", "scores", "bracket", "tiebreak"];

const crudeName = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function setText(id, text) {
  document.getElementById(id).textContent = text;
}

// "City, ST" for a game's venue, or "".
function venueText(comp) {
  return (comp.venue && comp.venue.address)
    ? `${comp.venue.address.city || ""}${comp.venue.address.state ? ", " + comp.venue.address.state : ""}`
    : "";
}

function setStatus(color, text) {
  const statusAlert = document.getElementById("statusAlert");
  statusAlert.style.color = color;
  statusAlert.textContent = text;
}

// ---- Season data (leaderboard pages) ----

let activeWeek = 1;
let CURRENT_OPEN_WEEK = 2;
let allWeekRows = [];
const gameWinners = {};   // week -> { matchupKey or game id: winning team }
const weekSchedules = {}; // week -> games
const liveGames = {};     // week -> { matchupKey or game id: true }
const espnRawCache = {};  // week -> { data, currentTime }, fetched once per load

// A week's scoreboard plus ESPN's server time, which decides the current week.
async function fetchEspnRaw(week) {
  if (espnRawCache[week]) return espnRawCache[week];
  try {
    const res = await fetch(scoreboardUrl(week));
    const serverDateHeader = res.headers.get("date");
    const currentTime = serverDateHeader ? new Date(serverDateHeader) : new Date();
    const data = await res.json();
    return (espnRawCache[week] = { data, currentTime });
  } catch (err) {
    console.error(`ESPN fetch failed for week ${week}:`, err);
    return { data: null, currentTime: new Date() };
  }
}

// Midnight starting the first day after `date` that falls on `weekday`
// (0 = Sunday); with no weekday, simply the next day.
function nextDayStart(date, weekday) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  do {
    d.setDate(d.getDate() + 1);
  } while (weekday !== undefined && d.getDay() !== weekday);
  return d;
}

// The week in progress: from its first kickoff until transitionFor(last
// kickoff), after which the next week takes over.
// advanceWhenFinal: also move on as soon as every game of the week is final.
async function determineActiveWeek(transitionFor, advanceWhenFinal) {
  let activeW = 1;
  await Promise.all(WEEK_NUMS.map(fetchEspnRaw));

  for (const w of WEEK_NUMS) {
    try {
      const { data, currentTime } = await fetchEspnRaw(w);
      if (!data || !data.events || data.events.length === 0) continue;

      const gameDates = data.events
        .map(ev => new Date(ev.competitions[0]?.date || ev.date))
        .filter(d => !isNaN(d.getTime()))
        .sort((a, b) => a - b);
      if (gameDates.length === 0) continue;

      const allFinal = advanceWhenFinal && data.events.every(ev => {
        const status = (ev.competitions && ev.competitions[0] && ev.competitions[0].status) || ev.status || {};
        return !!(status.type && status.type.completed === true);
      });
      if (currentTime >= gameDates[0]) {
        const done = allFinal || currentTime >= transitionFor(gameDates[gameDates.length - 1]);
        activeW = done ? Math.min(w + 1, TOTAL_WEEKS) : w;
      }
    } catch (e) {
      console.error(`Error calculating active week for week ${w}:`, e);
    }
  }

  return activeW;
}

// Records each game's winner and live status, numbers the games 1..n in
// kickoff order, and stores the week.
function storeWeek(week, games) {
  if (!gameWinners[week]) gameWinners[week] = {};
  if (!liveGames[week]) liveGames[week] = {};
  games.sort((a, b) => a.kickoff - b.kickoff);
  games.forEach((g, idx) => {
    g.id = idx + 1;
    if (g.winner) {
      gameWinners[week][g.id] = g.winner;
      gameWinners[week][g.matchupKey] = g.winner;
    }
    if (g.isLive) {
      liveGames[week][g.matchupKey] = true;
      liveGames[week][g.id] = true;
    }
  });
  return (weekSchedules[week] = games);
}

const winnerOf = (week, game) => (gameWinners[week] || {})[game.matchupKey] || (gameWinners[week] || {})[game.id];

function parseUserPicks(rawPicks) {
  if (!rawPicks) return {};
  if (typeof rawPicks === "object") return rawPicks;
  try { return JSON.parse(rawPicks); } catch (e) { return {}; }
}

// Finds a person's pick for a game. Picks are keyed by ESPN event id;
// older entries may use a team-name key or game number instead.
function getMatchedUserPick(picks, game) {
  if (!picks || !game) return null;
  if (picks[game.matchupKey]) return picks[game.matchupKey];

  const legacyKey = buildMatchupKey(game.teamA, game.teamB);
  if (picks[legacyKey]) return picks[legacyKey];

  const aNorm = normalizeTeam(game.teamA);
  const bNorm = normalizeTeam(game.teamB);
  const isThisGame = val => {
    const n = normalizeTeam(val);
    return n === aNorm || n === bNorm;
  };

  const direct = picks[game.id] || picks[String(game.id)];
  if (direct && typeof direct === "string" && isThisGame(direct)) return direct;

  // Last resort for old entries: any pick naming one of this game's teams.
  // Skip picks keyed by an ESPN event id: those belong to that exact game.
  // Otherwise a team that plays twice in a week (common in hoops) has its
  // second-game pick read as a pick for the first game, which then gets
  // thrown out as late or graded twice.
  const isEventId = k => /^\d{6,}$/.test(k);
  const matchKey = Object.keys(picks).find(k =>
    !NON_PICK_KEYS.includes(k) && !isEventId(k) && picks[k] && typeof picks[k] === "string" && isThisGame(picks[k]));
  return matchKey ? picks[matchKey] : null;
}

// Lock keys may be an ESPN event id, an older team-name key, or a game number.
function isLockMatch(picks, game) {
  if (!picks || !game) return false;
  const lockKey = picks.lock_matchup_key || null;
  const lockId = picks.lock_game_id ? parseInt(picks.lock_game_id, 10) : null;
  if (lockKey && (lockKey === game.matchupKey || lockKey === buildMatchupKey(game.teamA, game.teamB))) return true;
  return !!(lockId && lockId === game.id);
}

// A game with no pick (it had started before they submitted) counts as
// pending, not a loss.
function gradePicks(rawPicks, week) {
  const picks = parseUserPicks(rawPicks);
  let correct = 0, incorrect = 0, pending = 0;
  let lockCorrect = 0, lockIncorrect = 0;

  (weekSchedules[week] || []).forEach(game => {
    const winner = winnerOf(week, game);
    const userPick = getMatchedUserPick(picks, game);
    if (!winner || !userPick) {
      pending++;
      return;
    }
    const isLockGame = isLockWeek(week) && isLockMatch(picks, game);
    const uNorm = normalizeTeam(userPick);
    if (uNorm && uNorm === normalizeTeam(winner)) {
      correct++;
      if (isLockGame) lockCorrect++;
    } else {
      incorrect++;
      if (isLockGame) lockIncorrect++;
    }
  });

  return { correct, incorrect, pending, lockCorrect, lockIncorrect };
}

function getPickClass(userPick, game, week) {
  const winner = winnerOf(week, game);
  if (!winner || !userPick || userPick === "-") return "pick-pending";
  return normalizeTeam(userPick) === normalizeTeam(winner) ? "pick-correct" : "pick-incorrect";
}

// A listener's pick on a game that kicked off more than 3 minutes before
// they submitted doesn't count. The page won't offer those games, but this
// catches entries sent around it. The database stamps each entry's time.
const LATE_PICK_GRACE_MS = 3 * 60 * 1000;
// Entries sent before the change (Nov 14, 2026, 10 AM Eastern) keep the old
// 15 minutes, so past weeks' standings don't move.
const OLD_GRACE_UNTIL = Date.parse("2026-11-14T15:00:00Z");
const graceFor = at => at < OLD_GRACE_UNTIL ? 15 * 60 * 1000 : LATE_PICK_GRACE_MS;
// True once a game is past that cutoff (scheduled kickoff plus 3 minutes).
const pastPickCutoff = kickoff => kickoff instanceof Date && kickoff.getFullYear() < 9999 &&
  Date.now() - kickoff.getTime() > LATE_PICK_GRACE_MS;

function dropLatePicks(row) {
  if (row.is_host || !row.created_at) return;
  // A season from before the site (sec.js, GUEST_SEASON) has no real
  // submission times: its picks were made on the show, before the games.
  if (typeof GUEST_SEASON !== "undefined" && GUEST_SEASON) return;
  if (typeof dropLateBracket === "function") dropLateBracket(row);
  const at = new Date(row.created_at).getTime();
  if (isNaN(at)) return;
  const picks = { ...parseUserPicks(row.picks) };
  let changed = false;
  (weekSchedules[row.week_number] || []).forEach(game => {
    const kick = game.kickoff instanceof Date ? game.kickoff.getTime() : NaN;
    if (isNaN(kick) || game.kickoff.getFullYear() >= 9999 || at - kick <= graceFor(at)) return;
    if (isLockMatch(picks, game)) { delete picks.lock_matchup_key; delete picks.lock_game_id; changed = true; }
    let pick;
    while ((pick = getMatchedUserPick(picks, game))) {
      const key = Object.keys(picks).find(k => !NON_PICK_KEYS.includes(k) && picks[k] === pick);
      if (!key) break;
      delete picks[key];
      changed = true;
    }
  });
  if (changed) row.picks = picks;
}

// ---- Changing picks ----
// Every submission is kept. For each game, the pick that counts is the
// latest one sent before kickoff (plus the 3-minute grace period), so a change can't
// reach a game that has started. Only entries from a signed-in account can
// change picks; older duplicate entries without one are ignored, as before.
const entryTime = r => new Date(r.created_at).getTime();
const kickedOffBefore = (at, game) => {
  const kick = game && game.kickoff instanceof Date ? game.kickoff.getTime() : NaN;
  return !isNaN(kick) && game.kickoff.getFullYear() < 9999 && at - kick > graceFor(at);
};

// rows: one person's entries for one week. Returns one row with the picks
// that count, dated by the first entry.
function mergeEntryRows(rows, games) {
  const sorted = [...rows].sort((a, b) => entryTime(a) - entryTime(b));
  const first = sorted[0];
  const entries = [first, ...sorted.slice(1).filter(r => r.user_id)];
  if (entries.length === 1 || !games || !games.length) return first;
  const parsed = entries.map(r => ({ at: entryTime(r), picks: parseUserPicks(r.picks) }));

  const picks = {};
  games.forEach(game => {
    for (let i = parsed.length - 1; i >= 0; i--) {
      if (kickedOffBefore(parsed[i].at, game)) continue;
      const pick = getMatchedUserPick(parsed[i].picks, game);
      if (pick) { picks[game.matchupKey] = pick; break; }
    }
  });

  // The Lock can move only while both the old and the new Lock games are
  // still to come.
  let lock = null;
  parsed.forEach(e => {
    const game = games.find(g => isLockMatch(e.picks, g));
    if (!game || kickedOffBefore(e.at, game)) return;
    if (lock && kickedOffBefore(e.at, lock)) return;
    lock = game;
  });
  if (lock) picks.lock_matchup_key = lock.matchupKey;
  // SEC football's Playoff bracket (sec.js): the one saved before it locked.
  if (typeof carryBracket === "function") carryBracket(sorted, picks);

  return { ...sorted[sorted.length - 1], id: first.id, created_at: first.created_at, picks, changed: true };
}

// The signed-in player's picks that count for a week, for the picks page.
// { picks, lockKey, lockStarted } or null if they haven't entered.
async function loadMyEntry(week, games, name) {
  if (!name) return null;
  const { data, error } = await supabaseClient.from(PICKS_TABLE)
    .select("*").eq("season", noteSeason()).eq("week_number", week).ilike("user_name", name).order("created_at", { ascending: true });
  if (error || !data || !data.length) return null;
  const row = mergeEntryRows(data, games);
  dropLatePicks(row);
  const picks = parseUserPicks(row.picks);
  const lockGame = games.find(g => isLockMatch(picks, g));
  return { picks, lockKey: lockGame ? lockGame.matchupKey : null, lockStarted: !!(lockGame && lockGame.isFinal) };
}

// Marks a saved entry's picks on the picks page. choose(matchupKey, team)
// and toggleLock(matchupKey) are the page's own handlers.
function applySavedPicks(saved, games, choose, toggleLock) {
  games.filter(g => !g.isFinal).forEach(g => {
    const pick = getMatchedUserPick(saved.picks, g);
    const n = normalizeTeam(pick || "");
    const team = n && n === normalizeTeam(g.teamA) ? g.teamA : n && n === normalizeTeam(g.teamB) ? g.teamB : null;
    if (team) choose(g.matchupKey, team);
  });
  // Open games with no saved pick were added after they last picked
  // (tournament games, for one). Tag them so they're easy to find.
  const added = games.filter(g => !g.isFinal && !getMatchedUserPick(saved.picks, g));
  added.forEach(g => {
    const head = document.querySelector(`#card_${g.matchupKey} .game-header-row`);
    if (head && !head.querySelector(".new-game-tag")) {
      head.querySelector(".game-title").insertAdjacentHTML("beforeend", ` <span class="new-game-tag">New</span>`);
      document.getElementById(`card_${g.matchupKey}`).classList.add("is-new-game");
    }
  });
  if (saved.lockKey && !saved.lockStarted) toggleLock(saved.lockKey);
  if (saved.lockStarted) document.querySelectorAll(".btn-lock-toggle").forEach(b => { b.style.display = "none"; });
  const btn = document.getElementById("submitBtn");
  if (btn) { btn.dataset.label = "Update Picks"; btn.textContent = "Update Picks"; }
  const lockNote = saved.lockStarted ? " Your Lock of the Week has kicked off, so it stays." : "";
  if (added.length) {
    const n = added.length;
    setStatus("var(--accent-gold)", `${n} new game${n === 1 ? " was" : "s were"} added since your last picks, marked New. Pick ${n === 1 ? "it" : "them"} and tap Update Picks.${lockNote}`);
    const first = document.getElementById(`card_${added[0].matchupKey}`);
    if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
  } else {
    setStatus("var(--text-muted)", `These are your saved picks. Change any game that hasn't kicked off and tap Update Picks.${lockNote}`);
  }
}

// All rows, a page at a time (the database sends at most 1,000 per request).
async function fetchAllPickRows() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseClient.from(PICKS_TABLE).select("*").eq("season", noteSeason())
      .order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

// Every row, one per person per week: their picks that count.
async function loadAllSeasonData() {
  try {
    const rows = await fetchAllPickRows();

    const groups = new Map();
    rows.forEach(r => {
      const key = `${r.user_name?.toLowerCase().trim()}_w${r.week_number}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    });
    allWeekRows = [...groups.values()].map(g => g[0]);

    const uniqueWeeks = Array.from(
      new Set(allWeekRows.map(r => r.week_number).concat([1, activeWeek]))
    ).filter(w => w >= 1 && w <= TOTAL_WEEKS);
    await Promise.all([...uniqueWeeks.map(fetchEspnSchedule), loadPlayerFavorites(), loadLockNotes()]);
    allWeekRows = [...groups.values()].map(g => g.length > 1 ? mergeEntryRows(g, weekSchedules[g[0].week_number] || []) : g[0]);
    allWeekRows.forEach(dropLatePicks);
    // SEC football: each Playoff bracket's picks count as weekly picks.
    if (typeof applyBracketPicks === "function") await applyBracketPicks();
    computeWeeklyChampions();
    renderAccountBar();

    computeSeasonTotals();
    // A past season opens on its last week that has picks.
    if (SEASON.past && allWeekRows.length) activeWeek = Math.max(...allWeekRows.map(r => r.week_number));
    await switchWeek(activeWeek);
  } catch (err) {
    console.error("Season load error:", err);
  }
}

// Scores load once per visit; refresh the page for new ones.
async function startLeaderboard(transitionFor, advanceWhenFinal) {
  activeWeek = await determineActiveWeek(transitionFor, advanceWhenFinal);
  CURRENT_OPEN_WEEK = activeWeek;
  await Promise.all(WEEK_NUMS.map(fetchEspnSchedule));
  await loadAllSeasonData();
}

function changeWeekOffset(delta) {
  switchWeek(Math.min(Math.max(activeWeek + delta, 1), TOTAL_WEEKS));
}

// Show the "Submit Week N Picks" button only for the current week. Picks
// stay open all week; games that have started lock on their own.
// Picks are open for the current week. In the postseason, a later round also
// opens as soon as its matchups are set, since bowls can still be going on.
function picksOpen(weekNum) {
  if (weekNum === CURRENT_OPEN_WEEK) return true;
  if (typeof REGULAR_WEEKS === "undefined" || weekNum <= REGULAR_WEEKS || weekNum < CURRENT_OPEN_WEEK) return false;
  const now = new Date();
  return (weekSchedules[weekNum] || []).some(g => g.kickoff > now && !/\btbd\b/i.test(`${g.teamA} ${g.teamB}`));
}

const weekTitle = w => typeof weekLabel === "function" ? weekLabel(w) : weekName(w);

function updateSubmitButton(weekNum, page) {
  renderChampionLine(weekNum);
  const ctaBtn = document.getElementById("ctaBtn");
  if (picksOpen(weekNum)) {
    ctaBtn.style.display = "flex";
    ctaBtn.innerHTML = `<span>Submit ${weekTitle(weekNum)} Picks &rarr;</span>`;
    ctaBtn.href = `${page}?week=${weekNum}`;
    // Signed out: sign in first, then on to the picks. Already entered:
    // the button is for changing them.
    supabaseClient.auth.getSession().then(async ({ data }) => {
      if (data && data.session) {
        const account = await currentAccount();
        const me = account && account.name && account.name.toLowerCase();
        if (me && allWeekRows.some(r => !r.is_host && r.week_number === weekNum && (r.user_name || "").toLowerCase() === me)) {
          ctaBtn.innerHTML = `<span>Change ${weekTitle(weekNum)} Picks &rarr;</span>`;
        }
        return;
      }
      ctaBtn.innerHTML = `<span>Sign In &amp; Submit ${weekTitle(weekNum)} Picks &rarr;</span>`;
      ctaBtn.href = signInUrl(`${page}?week=${weekNum}`);
    }).catch(() => {});
  } else {
    ctaBtn.style.display = "none";
  }
}

// Moves the signed-in player's card to the top of the week's list, open,
// with a little space below it. Their rank badge still shows where they stand.
function pinMyCard() {
  let name = "";
  try { name = localStorage.getItem("secPickEmUserName") || ""; } catch (e) {}
  const list = document.getElementById("cousinsList");
  if (!name || !list) return;
  const squash = s => (s || "").trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, "");
  const card = [...list.querySelectorAll(".cousin-item")].find(el => squash(el.dataset.name) === squash(name));
  if (!card || list.children.length < 2) return;
  card.classList.add("pinned-me");
  list.prepend(card);
  // Their own card starts open; everyone else's stays closed.
  const body = card.querySelector(".cousin-picks-body");
  if (body) body.classList.add("open");
}

// Season podium: most correct picks, then fewest losses. An identical record
// is a shared spot, shown as a tie. totals: [{ user_name, correct, incorrect }].
// Each player's season record, kept from the podium's totals for the
// opened cards. lower-case name -> { c, i }
let seasonRecords = {};

function renderPodium(totals, anyDecidedGames, { namesOpen, noun }) {
  seasonRecords = {};
  totals.forEach(t => { seasonRecords[(t.user_name || "").toLowerCase()] = { c: t.correct, i: t.incorrect }; });
  const top5Container = document.getElementById("top5CousinsList");
  const decisionLog = document.getElementById("tiebreakerDecisionLog");

  if (!anyDecidedGames || totals.length === 0) {
    top5Container.innerHTML = `<div class="top3-pending">${anyDecidedGames ? "No Picks Submitted Yet" : "Pending Week 1 Results"}</div>`;
    if (decisionLog) decisionLog.style.display = "none";
    return;
  }

  // A season from before the site (sec.js, GUEST_SEASON): one guest picked
  // each week, so this is just who they were, in order. Their combined
  // record is the Guests card above.
  if (typeof GUEST_SEASON !== "undefined" && GUEST_SEASON) {
    const label = top5Container.previousElementSibling;
    if (label) label.textContent = `${SEASON.football} Guest Pickers`;
    const names = [];
    allWeekRows.filter(r => !r.is_host).sort((a, b) => a.week_number - b.week_number)
      .forEach(r => { if (!names.includes(r.user_name)) names.push(r.user_name); });
    top5Container.innerHTML = `<div class="top3-item podium-row guest-pickers"><div class="podium-names">${names
      .map(n => `<span class="podium-name">${podiumLogoHtml(n)}<strong>${escapeHtml(n)}</strong></span>`).join("")}</div></div>`;
    if (decisionLog) decisionLog.style.display = "none";
    return;
  }

  const recordGroups = {};
  totals.forEach(c => {
    const key = `${c.correct}-${c.incorrect}`;
    if (!recordGroups[key]) recordGroups[key] = { correct: c.correct, incorrect: c.incorrect, members: [] };
    recordGroups[key].members.push(c);
  });

  const podiumTiers = Object.values(recordGroups)
    .sort((a, b) => (b.correct - a.correct) || (a.incorrect - b.incorrect))
    .slice(0, 3);

  const podiumRankClasses = ["rank-gold", "rank-silver", "rank-bronze"];

  // One row per place: the badge, everyone at that record, then the record.
  top5Container.innerHTML = podiumTiers.map((tier, idx) => {
    const names = [...tier.members].sort((a, b) => a.user_name.localeCompare(b.user_name))
      .map(m => `<span class="podium-name">${podiumLogoHtml(m.user_name)}<strong>${m.user_name}</strong></span>`).join("");
    return `
      <div class="top3-item podium-row">
        <span class="rank-badge ${podiumRankClasses[idx]}" style="width: 22px; height: 22px; font-size: 0.7rem; margin-right: 0.4rem;">${idx + 1}</span>
        <div class="podium-names">${names}</div>
        <span class="podium-record">${tier.correct}-${tier.incorrect}</span>
      </div>
    `;
  }).join("");
  renderCrownLeaders(top5Container);

  if (decisionLog) {
    const placeLabels = ["1st Place", "2nd Place", "3rd Place"];
    const decisions = podiumTiers.map((tier, idx) => {
      const recordStr = `${tier.correct}-${tier.incorrect}`;
      const text = tier.members.length === 1
        ? `${tier.members[0].user_name} at ${recordStr} — nobody else shares that record.`
        : `${tier.members.length} ${noun} share the ${recordStr} record.`;
      return `<div class="tiebreaker-decision-item"><strong>${placeLabels[idx]}:</strong> ${text}</div>`;
    });

    decisionLog.innerHTML = `
      <div style="font-weight: 800; color: var(--text-main); margin-bottom: 0.2rem;">Current Podium:</div>
      ${decisions.join("")}
    `;
    decisionLog.style.display = "block";
  }
}

// Weekly Champ Leaders, under the season podium: just whoever has won the
// most weeks so far. Drawn a little smaller than the podium, since crowns
// count for less than the season record.
function renderCrownLeaders(after) {
  let box = document.getElementById("crownLeaders");
  if (!box) {
    box = document.createElement("div");
    box.id = "crownLeaders";
    box.style.marginTop = "0.8rem";
    after.after(box);
  }
  // Names as they were entered, not lower-cased.
  const shown = {};
  Object.values(championsByWeek).forEach(list => list.forEach(n => { shown[n.toLowerCase()] ||= n; }));
  const winners = Object.entries(weeklyChampions).map(([key, weeks]) => ({ name: shown[key] || key, weeks }));
  if (!winners.length) {
    box.style.display = "none";
    return;
  }
  const most = Math.max(...winners.map(w => w.weeks.length));
  const leaders = winners.filter(w => w.weeks.length === most).sort((a, b) => a.name.localeCompare(b.name));
  // Smaller logos to match the smaller text.
  const logo = name => podiumLogoHtml(name).replace('class="fav-logo', 'style="width: 1.05rem; height: 1.05rem; vertical-align: -0.2rem;" class="fav-logo');
  const names = leaders
    .map(w => `<span class="podium-name" title="${w.weeks.map(weekName).join(", ")} champion">${logo(w.name)}<strong>${escapeHtml(w.name)}</strong></span>`).join("");
  box.innerHTML = `
    <span style="font-size: 0.68rem; font-weight: 800; color: var(--text-main); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 0.35rem;">&#128081; Weekly Champ Leaders</span>
    <div class="top3-item podium-row" style="font-size: 0.78rem; padding: 0.45rem 0.7rem;">
      <div class="podium-names">${names}</div>
      <span class="podium-record">&#128081;&times;${most}</span>
    </div>`;
  box.style.display = "";
}

// Weekly ranks on already-sorted rows: everyone on the same number of wins
// shares a rank, with no gaps. "-" until a game is decided.
function assignWeeklyRanks(rows) {
  const uniqueWeeklyWins = Array.from(new Set(rows.map(c => c.score.correct))).sort((a, b) => b - a);
  const gamesHaveStarted = rows.some(c => c.score.correct > 0 || c.score.incorrect > 0);
  const rankClasses = ["", "rank-gold", "rank-silver", "rank-bronze"];
  rows.forEach(c => {
    c.rank = gamesHaveStarted ? uniqueWeeklyWins.indexOf(c.score.correct) + 1 : "-";
    c.rankClass = gamesHaveStarted ? (rankClasses[c.rank] || "") : "";
  });
}

function toggleTieBreakers() {
  const infoBox = document.getElementById("tiebreakersInfo");
  const arrow = document.getElementById("tiebreakerArrow");
  if (!infoBox) return;
  const isOpen = infoBox.classList.toggle("open");
  if (arrow) arrow.innerHTML = isOpen ? "&#9652;" : "&#9662;";
}

function toggleAllCards(expand) {
  document.querySelectorAll(".cousin-picks-body").forEach(b => b.classList.toggle("open", expand));
}

// ---- Pick submission pages ----

// Every distinct name used before, so returning players can pick their exact spelling.
async function loadKnownNames(query) {
  try {
    const { data, error } = await query;
    if (error || !data) return [];

    const seen = new Set();
    const names = [];
    data.forEach(row => {
      const trimmed = (row.user_name || "").trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        names.push(trimmed);
      }
    });
    return names.sort((a, b) => a.localeCompare(b));
  } catch (err) {
    console.error("Could not load known names:", err);
    return [];
  }
}

// Name suggestions under the name box. matches(name, query) decides which show.
function setupNameAutocomplete(getNames, matches) {
  const input = document.getElementById("userNameInput");
  const box = document.getElementById("nameSuggestions");
  if (!input || !box) return;

  const closeBox = () => { box.classList.remove("open"); box.innerHTML = ""; };

  input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();
    const found = query ? getNames().filter(n => matches(n.toLowerCase(), query)).slice(0, 6) : [];
    if (found.length === 0) return closeBox();
    box.innerHTML = found.map(n => `<div class="name-suggestion-item">${n}</div>`).join("");
    box.classList.add("open");
  });

  box.addEventListener("click", (e) => {
    const item = e.target.closest(".name-suggestion-item");
    if (!item) return;
    input.value = item.textContent;
    closeBox();
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".name-input-wrapper")) box.classList.remove("open");
  });
}

// Highlights the picked side of a game; isSideA(buttonA) says whether it's A.
function markPick(matchupKey, isSideA) {
  const btnA = document.getElementById(`btn_${matchupKey}_A`);
  const btnB = document.getElementById(`btn_${matchupKey}_B`);
  if (btnA && btnB) {
    const isA = isSideA(btnA);
    btnA.classList.toggle("selected", isA);
    btnB.classList.toggle("selected", !isA);
  }
  updateLockNoteFor();
}

// Shows which game (if any) is the Lock of the Week.
function refreshLockButtons(games, lockKey, offLabel) {
  games.forEach(g => {
    const card = document.getElementById(`card_${g.matchupKey}`);
    const lockBtn = document.getElementById(`lock_btn_${g.matchupKey}`);
    if (!card || !lockBtn) return;
    const on = lockKey === g.matchupKey;
    card.classList.toggle("is-locked", on);
    lockBtn.classList.toggle("active", on);
    lockBtn.textContent = on ? "★ Lock Selected" : offLabel;
  });
  updateLockNoteFor();
}

function resetSubmitButton() {
  const submitBtn = document.getElementById("submitBtn");
  submitBtn.disabled = false;
  submitBtn.textContent = submitBtn.dataset.label || "Submit Ballot";
}

// ---- Logo tiles ----
// Every ESPN team logo on the page becomes a rounded square in the team's
// color with the white version of its logo, like the CFP rankings graphic.
// Team colors come from ESPN's team lists, saved on the device for a week.
const LOGO_RE = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/(ncaa|nfl)\/500(?:-dark)?\/(?:scoreboard\/)?([a-z0-9]+)\.png/i;
const TEAM_LIST_URLS = {
  ncaa: [
    "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?groups=80&limit=300",
    "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?limit=400"
  ],
  nfl: ["https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams"]
};
const TEAM_COLOR_DAYS = 7;
// Square team-color tiles behind logos. Off: logos show with the glow.
const LOGO_TILES_ON = false;
// Every ESPN team logo is drawn this much bigger than its spot's size.
const LOGO_TILE_SCALE = 1.25;
const tileColors = { ncaa: null, nfl: null };
const tileColorLoads = {};

// league -> { idOrAbbr: [color, alternateColor] }
function loadTeamColors(league) {
  if (tileColors[league]) return Promise.resolve(tileColors[league]);
  if (tileColorLoads[league]) return tileColorLoads[league];
  tileColorLoads[league] = (async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(`teamColors_${league}`) || "null");
      if (saved && Date.now() - saved.at < TEAM_COLOR_DAYS * 864e5) return (tileColors[league] = saved.colors);
    } catch (e) {}
    const colors = {};
    for (const url of TEAM_LIST_URLS[league]) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = await res.json();
        const teams = (((data.sports || [])[0] || {}).leagues || [])[0];
        ((teams && teams.teams) || []).forEach(({ team }) => {
          if (!team || !team.color) return;
          const entry = [team.color, team.alternateColor || ""];
          if (team.id && !colors[team.id]) colors[team.id] = entry;
          if (team.abbreviation) colors[team.abbreviation.toLowerCase()] = colors[team.abbreviation.toLowerCase()] || entry;
        });
      } catch (e) {}
    }
    if (Object.keys(colors).length) {
      try { localStorage.setItem(`teamColors_${league}`, JSON.stringify({ at: Date.now(), colors })); } catch (e) {}
    }
    return (tileColors[league] = colors);
  })();
  return tileColorLoads[league];
}

// Team colors also come from any ESPN data the page loads (scoreboards,
// schedules), in case the team lists don't. league -> { id: [color, alt] }
const harvestedColors = { ncaa: {}, nfl: {} };
function harvestColors(obj, league, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 9) return 0;
  let added = 0;
  if (obj.id && /^[0-9a-f]{6}$/i.test(obj.color || "")) {
    const entry = [obj.color, obj.alternateColor || ""];
    if (!harvestedColors[league][obj.id]) { harvestedColors[league][obj.id] = entry; added++; }
    if (obj.abbreviation) harvestedColors[league][obj.abbreviation.toLowerCase()] = harvestedColors[league][obj.abbreviation.toLowerCase()] || entry;
  }
  for (const v of Array.isArray(obj) ? obj : Object.values(obj)) {
    if (v && typeof v === "object") added += harvestColors(v, league, depth + 1);
  }
  return added;
}
const pageFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await pageFetch(...args);
  try {
    const url = String((args[0] && args[0].url) || args[0] || "");
    if (/espn\.com\/apis\//.test(url) && res.ok) {
      res.clone().json().then(data => {
        if (harvestColors(data, /\/nfl\//.test(url) ? "nfl" : "ncaa")) {
          // Try again on logos that had no color yet.
          document.querySelectorAll('img[data-tile="none"]').forEach(img => { delete img.dataset.tile; tileLogo(img); });
        }
      }).catch(() => {});
    }
  } catch (e) {}
  return res;
};

// Dark-ish, saturated enough to sit behind a white logo.
const usableColor = hex => /^[0-9a-f]{6}$/i.test(hex || "") && hex.toLowerCase() !== "ffffff" && hex.toLowerCase() !== "000000" ? hex : "";

// Tiles off: just make the logo bigger and leave the glow.
function growLogo(img) {
  if (img.dataset.grown || !LOGO_RE.test(img.getAttribute("src") || "")) return;
  const grow = () => {
    const w = parseFloat(getComputedStyle(img).width) || img.getBoundingClientRect().width || 0;
    if (!w || img.dataset.grown) return;
    const size = `${Math.round(w * LOGO_TILE_SCALE)}px`;
    img.style.width = img.style.height = size;
    if (getComputedStyle(img.parentElement).display.includes("flex")) img.style.flexBasis = size;
    img.dataset.grown = "1";
  };
  grow();
  if (!img.dataset.grown) img.addEventListener("load", grow, { once: true });
}

async function tileLogo(img) {
  // Logos sized to fit a fixed space (the Playoff Picture) stay as they are.
  if (img.hasAttribute("data-fixed-size")) return;
  if (!LOGO_TILES_ON) return growLogo(img);
  if (img.dataset.tile) return;
  const match = (img.getAttribute("src") || "").match(LOGO_RE);
  if (!match) return;
  img.dataset.tile = "pending";
  const [, league, key] = match;
  const colors = await loadTeamColors(league.toLowerCase());
  const entry = colors[key.toLowerCase()] || harvestedColors[league.toLowerCase()][key.toLowerCase()];
  const color = entry && (usableColor(entry[0]) || usableColor(entry[1]) || entry[0]);
  if (!color) {
    img.dataset.tile = "none";
    return;
  }
  const original = img.getAttribute("src");
  // Tiles are 15% bigger than the logo was, with the logo inset 12%.
  const sizeIt = () => {
    let w = parseFloat(getComputedStyle(img).width) || img.getBoundingClientRect().width || 0;
    if (!w) return;
    if (!img.dataset.grown) {
      w = Math.round(w * LOGO_TILE_SCALE);
      img.style.width = img.style.height = `${w}px`;
      img.dataset.grown = "1";
    }
    img.style.padding = `${Math.max(1, Math.round(w * 0.12))}px`;
  };
  img.dataset.tile = "done";
  img.classList.add("logo-tile");
  img.style.backgroundColor = `#${color}`;
  img.onerror = () => {
    // No white version: the normal logo on a light tile instead.
    img.onerror = null;
    img.style.backgroundColor = "#f1f5f9";
    img.src = original;
  };
  img.src = `https://a.espncdn.com/i/teamlogos/${league.toLowerCase()}/500-dark/${key}.png`;
  sizeIt();
  if (!img.style.padding) img.addEventListener("load", sizeIt, { once: true });
}

function tileLogosIn(root) {
  if (!root || !root.querySelectorAll) return;
  if (root.tagName === "IMG") tileLogo(root);
  root.querySelectorAll("img").forEach(tileLogo);
}

// Add ?tiles=debug to a page's address to see what the tiles found.
function showTileDebug() {
  const imgs = [...document.querySelectorAll("img")];
  const espn = imgs.filter(i => /espncdn/.test(i.getAttribute("src") || "") || i.dataset.tile);
  const count = v => espn.filter(i => i.dataset.tile === v).length;
  const box = document.createElement("pre");
  box.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#000;color:#0f0;font-size:11px;padding:8px;white-space:pre-wrap;max-height:45vh;overflow:auto;border:1px solid #0f0";
  box.textContent = [
    `logos: ${espn.length}  tiled: ${count("done")}  no color: ${count("none")}  waiting: ${count("pending")}  untouched: ${espn.filter(i => !i.dataset.tile).length}`,
    `team list colors: ncaa ${Object.keys(tileColors.ncaa || {}).length}, nfl ${Object.keys(tileColors.nfl || {}).length}`,
    `page data colors: ncaa ${Object.keys(harvestedColors.ncaa).length}, nfl ${Object.keys(harvestedColors.nfl).length}`,
    "sample logo addresses:",
    ...espn.slice(0, 4).map(i => i.getAttribute("src"))
  ].join("\n");
  document.body.appendChild(box);
}

// Not on the graphics page: its canvases draw their own logos.
if (!/graphics\.html$/i.test(location.pathname)) {
  document.addEventListener("DOMContentLoaded", () => {
    tileLogosIn(document.body);
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(tileLogosIn)))
      .observe(document.body, { childList: true, subtree: true });
    if (LOGO_TILES_ON && /[?&]tiles=debug/.test(location.search)) setTimeout(showTileDebug, 8000);
  });
}

// ---- Shared by the football and hoops leaderboards (index, hoopsindex) ----
// One copy of each, used by both pages. The NFL page has its own versions
// of a few, which take its place there.

// One element per name so the CSS columns can balance them.
function buildPerTeamNamesHtml(names) {
  if (names.length === 0) return '<span style="color: var(--text-muted);">Nobody</span>';
  return names.map(n => `<div class="per-team-name-item">${n}</div>`).join('');
}

// ---- Per Team view: the same picks grouped by game and team ----
function buildPerTeamSideHtml(logoHtml, teamName, pickerCount, score, isFinal, isWinner) {
  let scoreHtml = "";
  if (score !== null && score !== undefined) {
    scoreHtml = isFinal
      ? `<span class="per-team-score ${isWinner ? 'per-team-result-win' : 'per-team-result-loss'}">${score} ${isWinner ? '&#10003;' : '&#10007;'}</span>`
      : `<span class="per-team-score">${score}</span>`;
  }

  return `
    <span class="per-team-header-side">
      <span class="per-team-header-namerow">
        ${logoHtml}
        <span class="per-team-header-name">${teamName}</span>
      </span>
      ${scoreHtml}
      <span class="per-team-header-count">Picked ${pickerCount} time${pickerCount === 1 ? '' : 's'}</span>
    </span>
  `;
}

// "SATURDAY 9/19" when game idx is the first of its calendar day, else null.
function dayDividerLabel(games, idx) {
  const g = games[idx];
  if (!hasRealKickoff(g)) return null;
  const prev = games[idx - 1];
  if (prev && hasRealKickoff(prev) && localDateKey(prev.kickoff) === localDateKey(g.kickoff)) return null;
  return `${DAY_NAMES[g.kickoff.getDay()]} ${g.kickoff.toLocaleDateString([], { month: "numeric", day: "numeric" })}`;
}

// Ignores case, spaces and a leading "@", like the name check on makepicks.html.
function filterCousinCards() {
  const squash = s => s.trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, "");
  const query = squash(document.getElementById("cousinSearchInput").value);
  document.querySelectorAll("#cousinsList .cousin-item").forEach(card => {
    const name = (card.dataset.name || "").toLowerCase().replace(/^@/, "").replace(/\s+/g, "");
    card.style.display = (!query || name.includes(query)) ? "" : "none";
  });
}

// The favorite named in the betting line ("ALA -7.5") and its spread, or null.
function lineFavorite(game) {
  const rawOdds = game.rawOdds || "";
  if (!rawOdds || rawOdds.toLowerCase().includes("even") || rawOdds.toLowerCase().includes("pk")) return null;
  const match = rawOdds.match(/([A-Za-z&\s]+)\s+([+-]?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const favNorm = normalizeTeam(match[1].trim());
  const spread = parseFloat(match[2]);
  for (const team of [game.teamA, game.teamB]) {
    const norm = normalizeTeam(team);
    if (norm === favNorm || favNorm.includes(norm) || norm.includes(favNorm)) return { team, spread };
  }
  return null;
}

function renderPerTeamView(games, cousinRows) {
  const container = document.getElementById("perTeamList");
  if (!container) return;

  if (games.length === 0) {
    container.innerHTML = `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1.5rem 0;">No games scheduled for ${weekName(activeWeek)} yet.</div>`;
    return;
  }

  container.innerHTML = games.map(g => {
    const awayPickers = [];
    const homePickers = [];
    const awayNorm = normalizeTeam(g.awayName);
    const homeNorm = normalizeTeam(g.homeName);

    cousinRows.forEach(c => {
      const pick = getMatchedUserPick(parseUserPicks(c.picks), g);
      if (!pick) return;
      const pickNorm = normalizeTeam(pick);
      if (pickNorm === awayNorm) awayPickers.push(c.user_name);
      else if (pickNorm === homeNorm) homePickers.push(c.user_name);
    });

    awayPickers.sort((a, b) => a.localeCompare(b));
    homePickers.sort((a, b) => a.localeCompare(b));

    const hasScores = g.isFinal && g.awayScore !== null && g.homeScore !== null;
    const awaySideHtml = buildPerTeamSideHtml(teamLogoHtml(g.awayName, g.awayLogo, g.awayIsSec), shortenPickDisplay(g.awayName), awayPickers.length, g.awayScore, g.isFinal, hasScores && g.awayScore > g.homeScore);
    const homeSideHtml = buildPerTeamSideHtml(teamLogoHtml(g.homeName, g.homeLogo, g.homeIsSec), shortenPickDisplay(g.homeName), homePickers.length, g.homeScore, g.isFinal, hasScores && g.homeScore > g.awayScore);

    return `
      <div class="per-team-game">
        <div class="per-team-header" onclick="this.nextElementSibling.classList.toggle('open')">
          <div class="per-team-header-matchup">
            ${awaySideHtml}
            <span class="per-team-header-at">AT</span>
            ${homeSideHtml}
          </div>
          <span class="per-team-header-expand-icon">+</span>
        </div>
        <div class="per-team-body">
          <div class="per-team-columns">
            <div class="per-team-col">
              <div class="per-team-names">${buildPerTeamNamesHtml(awayPickers)}</div>
            </div>
            <div class="per-team-col">
              <div class="per-team-names">${buildPerTeamNamesHtml(homePickers)}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

// A team logo, with the name as a fallback if the image fails to load.
// attrs (data-team-*) make it open that team's schedule when tapped.
function teamLogoHtml(name, logo, isSec, attrs = "") {
  const fallbackClass = `matchup-team-fallback ${isSec ? "matchup-sec-team" : "matchup-other-team"}`;
  return logo
    ? `<img src="${logo}" alt="${name}" title="${name}" class="matchup-team-logo" ${attrs} onerror="this.style.display='none'; this.nextElementSibling.style.display='inline';"><span class="${fallbackClass}" ${attrs} style="display:none;">${name}</span>`
    : `<span class="${fallbackClass}" ${attrs}>${name}</span>`;
}

function toggleAllPerTeamCards(expand) {
  document.querySelectorAll(".per-team-body").forEach(b => b.classList.toggle("open", expand));
}

function togglePicksView() {
  picksViewMode = picksViewMode === "cousin" ? "team" : "cousin";
  const team = picksViewMode === "team";
  document.getElementById("cousinsList").style.display = team ? "none" : "block";
  document.getElementById("perTeamList").style.display = team ? "block" : "none";
  document.getElementById("cousinViewControls").style.display = team ? "none" : "flex";
  document.getElementById("teamViewControls").style.display = team ? "flex" : "none";
  const searchWrapper = document.getElementById("cousinSearchWrapper");
  if (searchWrapper) searchWrapper.style.display = team ? "none" : "block";
}

function seasonBoxHtml(b, name) {
  if (!b || b.weeks.length === 0) return "";
  const facts = [];
  if (b.lockC + b.lockI > 0) facts.push(`Locks: ${b.lockC}-${b.lockI}`);
  // The NFL page has no shortenPickDisplay; its team names are short already.
  const short = t => typeof shortenPickDisplay === "function" ? shortenPickDisplay(t) : t;
  if (b.best) facts.push(`Best pick: ${short(b.best.name)} ${b.best.w}-${b.best.l}`);
  if (b.worst) facts.push(`Toughest: ${short(b.worst.name)} ${b.worst.w}-${b.worst.l}`);
  return `
    <div class="season-box">
      <span class="path-line-label">Weekly Breakdown</span>
      <div class="season-weeks">${b.weeks.map(w => `<span class="season-week">${weekShort(w.week)} ${w.c}-${w.i}</span>`).join("")}</div>
      ${facts.length ? `<div>${facts.join(" · ")}</div>` : ""}
    </div>${championWeeksHtml(name)}`;
}

function toggleHostGrid() {
  const wrapper = document.getElementById("hostGridWrapper");
  const arrow = document.getElementById("hostGridArrow");
  if (!wrapper) return;
  const isCollapsed = wrapper.classList.toggle("collapsed");
  const byeBoxEl = document.getElementById("byeBox");
  if (byeBoxEl) byeBoxEl.classList.toggle("collapsed", isCollapsed);
  if (arrow) arrow.innerHTML = isCollapsed ? "&#9656;" : "&#9662;";
}

let lastCousinList = null;
function renderCousinList(games, cousinRows, isLockActiveThisWeek) {
  lastCousinList = [games, cousinRows, isLockActiveThisWeek];
  const takesOn = isLockActiveThisWeek || isSoloTakeWeek(activeWeek);
  // Correct picks, then Lock of the Week hits, then name.
  // Everyone on the same number of wins shares a rank, with no gaps.
  cousinRows.forEach(c => c.score = gradePicks(c.picks, activeWeek));
  cousinRows.sort((a, b) => {
    if (b.score.correct !== a.score.correct) return b.score.correct - a.score.correct;
    if (isLockActiveThisWeek && (b.score.lockCorrect !== a.score.lockCorrect)) return b.score.lockCorrect - a.score.lockCorrect;
    return a.user_name.localeCompare(b.user_name);
  });

  assignWeeklyRanks(cousinRows);

  const listContainer = document.getElementById("cousinsList");
  listContainer.innerHTML = cousinRows.length === 0
    ? `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1.5rem 0;">No picks submitted for ${weekName(activeWeek)} yet.</div>`
    : "";

  const paths = computePathsToFirst(games);
  const seasons = computeSeasonBreakdowns();
  // A week of a few games (the SEC Championship, the Playoff): each player's
  // picks show as logos on their collapsed row.
  const fewGames = games.length > 0 && games.length <= 4 && games.every(g => g.teamLogos);
  // Games with logos (SEC football and hoops): each player's picks as a grid
  // of matchups, a check or an X on the team they picked.
  const logoGrid = games.length > 0 && games.every(g => /data-team=/.test(g.matchupLabel || ""));

  cousinRows.forEach(c => {
    const item = document.createElement("div");
    item.className = "cousin-item";
    item.dataset.name = c.user_name;
    const picks = parseUserPicks(c.picks);
    const hitLotw = isLockActiveThisWeek && (c.score.lockCorrect > 0);
    const takeGame = takesOn ? takeGameOf(picks, games, activeWeek) : null;
    const path = paths[c.user_name];
    const swingKeys = (path && path.swingKeys) || new Set();

    item.innerHTML = `
      <div class="cousin-header" onclick="this.nextElementSibling.classList.toggle('open')">
        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.25rem;">
          ${c.rank === "-" ? "" : `<span class="rank-badge ${c.rankClass}">#${c.rank}</span>`}${podiumLogoHtml(c.user_name)}
          <span style="font-weight: 700; color: var(--text-main); font-size: 0.95rem;">${c.user_name}</span>
          ${hitLotw ? `<span class="lotw-hit-badge" style="font-size: 0.58rem; padding: 0.05rem 0.25rem;">LOTW <span class="lotw-check">✓</span></span>` : ''}
          ${takesOn ? lockTakeFlag(c.user_name) : ''}
          <span style="font-size: 0.8rem; font-weight: 700; color: var(--accent-gold); margin-left: 0.4rem;">${c.score.correct}-${c.score.incorrect}</span>
          ${fewGames ? headerPickLogos(picks, games) : ""}
        </div>
        <span style="color: var(--accent-gold); font-weight: bold;">+</span>
      </div>
      <div class="cousin-picks-body">
        ${cardBadgesHtml(c.user_name, path ? `<span class="path-chip ${path.isLeader ? 'leader' : ''}">${path.chip}</span>` : '')}
        ${typeof bracketCardLine === "function" ? bracketCardLine(c.user_name) : ""}
        ${isMe(c.user_name) ? '' : seasonDetailsHtml(yourSeasonHtml(path, seasons[c.user_name], c.user_name))}
        ${logoGrid ? pickGridHtml(c.user_name, picks, games, isLockActiveThisWeek, swingKeys, takeGame) : games.map(g => {
          const uPick = getMatchedUserPick(picks, g) || "No Pick";
          const isCousinLock = isLockActiveThisWeek && isLockMatch(picks, g);
          return `
            <div class="pick-line ${isCousinLock ? 'host-lock-cell' : ''}">
              <span class="pick-line-matchup">${markPickedLogo(g.matchupLabel, uPick)}</span>
              <span class="${getPickClass(uPick, g, activeWeek)}">
                ${swingKeys.has(g.matchupKey) ? '<span class="swing-badge">SWING</span>' : ''}
                ${isCousinLock ? '<span class="lock-badge">LOCK</span>' : ''}
                ${shortenPickDisplay(uPick)}
              </span>
            </div>
            ${g === takeGame ? lockTakeHtml(c.user_name, g, uPick) : ''}
          `;
        }).join("")}
        ${takesOn && !takeGame && isOpenTake(activeWeek) ? lockTakeHtml(c.user_name, null, null) : ""}
      </div>
    `;
    listContainer.appendChild(item);
  });
  renderLockTakes(games, takesOn ? cousinRows : []);
  renderYourSeason(paths, seasons);
  pinMyCard();
}

// A player's picks as matchups, two across (more on wider screens): a
// check or an X on the team they picked once it's final, a small gold dot
// before that. Their Lock and swing games are tagged; a pick of a team not in the
// game (a Playoff bracket team already out) is noted under it.
function pickGridHtml(name, picks, games, lockOn, swingKeys, takeGame) {
  const tiles = games.map(g => {
    const pick = getMatchedUserPick(picks, g);
    const cls = pick ? getPickClass(pick, g, activeWeek) : "";
    const state = cls === "pick-correct" ? "ok" : cls === "pick-incorrect" ? "no" : "pend";
    const key = pick ? `data-team="${escapeHtml(normalizeTeam(pick))}"` : "";
    let label = g.matchupLabel;
    const inGame = key && label.includes(key);
    if (inGame) label = label.replace(key, `${key} data-pick="${state}"`);
    const lock = lockOn && isLockMatch(picks, g);
    const tags = [lock ? `<span class="pg-tag lock">LOCK</span>` : "", swingKeys.has(g.matchupKey) ? `<span class="pg-tag">SWING</span>` : ""].join("");
    const note = !pick ? `<span class="pg-note">No pick</span>`
      : !inGame ? `<span class="pg-note ${state}">Picked ${escapeHtml(shortenPickDisplay(pick))}${state === "no" ? " &#10007;" : ""}</span>` : "";
    // SEC football's postseason: which bowl, or which Playoff round (sec.js).
    const kind = typeof gameKind === "function" ? gameKind(g, activeWeek) : null;
    const kindHtml = kind ? `<span class="pg-kind ${kind.cfp ? "cfp" : "bowl"}">${kind.cfp ? "&#127942; " : ""}${escapeHtml(kind.text)}</span>` : "";
    return `<div class="pg-game${lock ? " lock" : ""}${kind && kind.cfp ? " cfp" : ""}">${tags ? `<span class="pg-tags">${tags}</span>` : ""}${label}${note}${kindHtml}</div>`;
  }).join("");
  const take = takeGame ? lockTakeHtml(name, takeGame, getMatchedUserPick(picks, takeGame) || "No Pick") : "";
  return `<div class="pg-grid">${tiles}</div>${take}`;
}

// The picked team's logo gets a gold glow; the other stays as it is.
function markPickedLogo(label, pick) {
  if (!pick || pick === "No Pick" || !/data-team=/.test(label || "")) return label;
  const key = escapeHtml(normalizeTeam(pick));
  const marked = label.replace(`data-team="${key}"`, `data-team="${key}" data-picked`);
  return marked === label ? label : marked.replace('class="matchup-logo-row"', 'class="matchup-logo-row has-pick"');
}

// Logos of a player's picks, for their collapsed row on a few-games week.
function headerPickLogos(picks, games) {
  const logos = games.map(g => {
    const pick = getMatchedUserPick(picks, g);
    if (!pick) return "";
    const logo = g.teamLogos[normalizeTeam(pick)];
    const cls = getPickClass(pick, g, activeWeek);
    return logo
      ? `<img class="cousin-pick-logo ${cls}" src="${logo}" alt="${escapeHtml(pick)}" title="Picked ${escapeHtml(pick)}" onerror="this.style.display='none'">`
      : `<span class="cousin-pick-text ${cls}">${escapeHtml(shortenPickDisplay(pick))}</span>`;
  }).filter(Boolean);
  return logos.length ? `<span class="cousin-pick-logos">${logos.join("")}</span>` : "";
}

// ---- Your Season ----
// The signed-in player's Path to First, Weekly Breakdown and Champion
// Weeks, in their own card in the season half of the page. Everyone else's
// stay on their picks cards.
const isMe = name => !!(signedInAccount && signedInAccount.name &&
  String(name || "").toLowerCase().trim() === signedInAccount.name.toLowerCase().trim());

// Another player's Path to First, weekly breakdown and champion weeks,
// folded away on their card until tapped.
function seasonDetailsHtml(html) {
  if (!html.trim()) return "";
  return `<details class="season-details" onclick="event.stopPropagation()"><summary>Season details</summary>${html}</details>`;
}

function yourSeasonHtml(path, season, name) {
  return `${path ? `<div class="path-line ${path.isLeader ? 'leader' : ''}"><span class="path-line-label">Path to First</span>${path.line}</div>` : ''}
        ${seasonBoxHtml(season, name)}`;
}

function renderYourSeason(paths, seasons) {
  const card = document.getElementById("yourSeasonCard");
  if (!card) return;
  const me = signedInAccount && signedInAccount.name;
  const key = me && Object.keys(seasons).find(isMe);
  const pathKey = me && Object.keys(paths).find(isMe);
  const html = me ? yourSeasonHtml(pathKey ? paths[pathKey] : null, key ? seasons[key] : null, key || me).trim() : "";
  document.getElementById("yourSeasonBody").innerHTML = html;
  // "(team logo) Your Season 83-22"
  if (me) {
    const logo = favoriteLogoHtml(playerFavorites[me.toLowerCase().trim()] || signedInAccount.favorites);
    const rec = seasonRecords[me.toLowerCase().trim()];
    document.getElementById("yourSeasonTitle").innerHTML =
      `${logo}<span>Your Season</span>${rec && rec.c + rec.i > 0 ? `<span class="your-season-record">${rec.c}-${rec.i}</span>` : ""}`;
  }
  card.style.display = html ? "" : "none";
  if (me) saveMyStats(seasonRecords[me.toLowerCase().trim()], key ? seasons[key] : null, weeklyChampions[me.toLowerCase().trim()] || []);
}

// The Account page's trophy case reads these (player_stats,
// account-extras.sql). Saved only when something changed.
function saveMyStats(rec, b, crowns) {
  if (!signedInAccount || !signedInAccount.user || !rec || rec.c + rec.i === 0) return;
  const row = {
    sport: noteSport(), season: noteSeason(), user_id: signedInAccount.user.id, wins: rec.c, losses: rec.i,
    crown_weeks: crowns.slice().sort((x, y) => x - y),
    lock_w: b ? b.lockC : 0, lock_l: b ? b.lockI : 0,
    best_pick: b && b.best ? (typeof shortenPickDisplay === "function" ? shortenPickDisplay(b.best.name) : b.best.name) : null,
    best_w: b && b.best ? b.best.w : null, best_l: b && b.best ? b.best.l : null
  };
  const memo = `stats:${row.sport}:${row.user_id}`, text = JSON.stringify(row);
  try { if (sessionStorage.getItem(memo) === text) return; } catch (_) {}
  supabaseClient.from("player_stats").upsert(row, { onConflict: "sport,season,user_id" }).then(({ error }) => {
    if (error) return console.error("Couldn't save your stats:", error);
    try { sessionStorage.setItem(memo, text); } catch (_) {}
  });
}

// ---- Shared by the football and hoops picks pages (makepicks, hoopsmakepicks) ----
// Each page sets LEADERBOARD_PAGE, where it goes after picks are saved. The
// NFL picks page has its own submitBallot, which takes this one's place.

// Logo with the AP rank on its corner.
function buildLogoHtml(url, rank) {
  if (!url) return "";
  return `<span class="btn-pick-logo-wrap"><img src="${url}" alt="" class="btn-pick-logo" onerror="this.style.display='none';">${rank ? `<span class="matchup-rank">#${rank}</span>` : ""}</span>`;
}

// "4-1 (3-1)": overall, then conference. Display only.
function buildRecordText(competitor) {
  const records = (competitor && competitor.records) || [];
  const overall = records.find(r => r.type === "total" || (r.name || "").toLowerCase() === "overall");
  const conf = records.find(r => r.type === "vsconf" || /conf/i.test(r.name || "") || /conf/i.test(r.abbreviation || ""));
  if (!overall || !overall.summary) return "";
  return conf && conf.summary ? `${overall.summary} (${conf.summary})` : overall.summary;
}

// "Is this you?" prompt. Resolves with the name to submit under.
function confirmNameMatch(typedName, matchedName) {
  return new Promise(resolve => {
    const modal = document.getElementById("nameMatchModal");
    const yesBtn = document.getElementById("nameMatchModalYes");
    const noBtn = document.getElementById("nameMatchModalNo");

    document.getElementById("nameMatchModalText").innerHTML = `You typed <strong>"${typedName}"</strong>, but that looks like it might be the same person as <strong>"${matchedName}"</strong>, who's already submitted picks before. Is that you?`;
    modal.style.display = "flex";

    function cleanup(result) {
      modal.style.display = "none";
      yesBtn.removeEventListener("click", onYes);
      noBtn.removeEventListener("click", onNo);
      resolve(result);
    }
    function onYes() { cleanup(matchedName); }
    function onNo() { cleanup(typedName); }

    yesBtn.addEventListener("click", onYes);
    noBtn.addEventListener("click", onNo);
  });
}

function findPossibleNameMatch(typedName) {
  const normalizedTyped = normalizeNameForMatch(typedName);
  return knownNames.find(n => n !== typedName && normalizeNameForMatch(n) === normalizedTyped) || null;
}

function matchupTitle(g) {
  return `${shortenPickDisplay(g.awayName)} @ ${shortenPickDisplay(g.homeName)}`;
}

// Ignores case, spaces and a leading "@" (same rule as the admin duplicate check).
function normalizeNameForMatch(name) {
  return (name || "").trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, "");
}

// Every team playing this week, SEC first. Tapping a pick-button logo
// picks the team, so schedules are reached from here instead.
function openSchedulePicker() {
  showInfoModal("Team Schedules");
  const body = document.getElementById("infoBody");
  const seen = new Set();
  const teams = [];
  currentSchedule.forEach(g => {
    [[g.teamA, g.teamALogo, g.teamAId], [g.teamB, g.teamBLogo, g.teamBId]].forEach(([name, logo, id]) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      teams.push({ name, logo, id, sec: isSecTeam(name) });
    });
  });
  if (teams.length === 0) {
    body.innerHTML = `<div class="team-sched-note">No games loaded for this week yet.</div>`;
    return;
  }
  const tile = t => `
    <button type="button" class="sched-pick-team ${t.sec ? "sec" : ""}"
      onclick="closeInfoModal(); openTeamSchedule('${t.id}', this.dataset.name, this.dataset.logo)"
      data-name="${t.name.replace(/"/g, "&quot;")}" data-logo="${t.logo || ""}">
      ${t.logo ? `<img src="${t.logo}" alt="" onerror="this.style.display='none'">` : ""}
      <span>${shortenPickDisplay(t.name)}</span>
    </button>`;
  const byName = (a, b) => a.name.localeCompare(b.name);
  const sec = teams.filter(t => t.sec).sort(byName);
  const other = teams.filter(t => !t.sec).sort(byName);
  body.innerHTML = `
    <div class="sched-section-label">SEC</div>
    <div class="sched-pick-grid">${sec.map(tile).join("")}</div>
    ${other.length ? `<div class="sched-section-label">Opponents</div>
    <div class="sched-pick-grid">${other.map(tile).join("")}</div>` : ""}`;
}

// Expand All / Collapse All above the games.
function setAllCardDetails(open) {
  document.querySelectorAll("#gamesList .details-link").forEach(btn => setCardDetails(btn, open));
}

function setCardDetails(btn, open) {
  const panel = btn.nextElementSibling;
  panel.style.display = open ? "" : "none";
  btn.textContent = open ? "Details −" : "Details +";
  if (open && !panel.dataset.loaded) {
    panel.dataset.loaded = "1";
    renderGameDetails(panel, btn.dataset.eventId);
  }
}

function toggleCardDetails(btn) {
  setCardDetails(btn, btn.nextElementSibling.style.display === "none");
}

async function submitBallot() {
  const submitBtn = document.getElementById("submitBtn");
  const username = document.getElementById("userNameInput").value.trim();
  const fail = text => {
    setStatus("var(--danger)", text);
    resetSubmitButton();
  };

  if (SEASON.past) return setStatus("var(--danger)", "That season is over.");
  if (!username) return setStatus("var(--danger)", "Please enter your handle or name.");
  if (typeof hasTbdGame === "function" && hasTbdGame(currentSchedule)) return setStatus("var(--danger)", "Some matchups aren't set yet.");

  // The page's own checks first (SEC football's Playoff bracket); false stops.
  if (typeof beforeSubmitPicks === "function" && !beforeSubmitPicks()) return;
  const fillingBracket = typeof bracketBeingFilled === "function" && bracketBeingFilled();

  // Games already started can't be picked, so they aren't required.
  const pickableGames = currentSchedule.filter(g => !g.isFinal && !pastPickCutoff(g.kickoff));
  if (pickableGames.length === 0 && !fillingBracket) {
    return setStatus("var(--danger)", "Every game this week has already started or been played — there's nothing left to submit picks for.");
  }

  const pickedGameCount = Object.keys(userSelections).filter(k => !NON_PICK_KEYS.includes(k)).length;
  if (pickedGameCount < pickableGames.length) {
    return setStatus("var(--danger)", `Please make selections for all ${pickableGames.length} remaining games.`);
  }

  const mustLock = typeof lockRequired === "function" ? lockRequired(targetWeek) : isLockWeek(targetWeek);
  if (mustLock && !currentLockMatchupKey && !lockFrozenKey) {
    return setStatus("var(--danger)", "Please select your Lock of the Week pick before submitting.");
  }

  // Catch "SECFan" vs "@secfan" before it splits one person in two.
  let finalUsername = username;
  const possibleMatch = findPossibleNameMatch(username);
  if (possibleMatch) finalUsername = await confirmNameMatch(username, possibleMatch);

  if (isLockWeek(targetWeek) && (lockFrozenKey || currentLockMatchupKey)) userSelections.lock_matchup_key = lockFrozenKey || currentLockMatchupKey;
  else delete userSelections.lock_matchup_key;

  submitBtn.disabled = true;
  submitBtn.textContent = "Submitting picks...";
  setStatus("var(--text-muted)", "Submitting your picks...");

  try {
    const { error } = await supabaseClient
      .from(PICKS_TABLE)
      .insert({
        user_name: finalUsername,
        week_number: targetWeek,
        is_host: false,
        season: noteSeason(),
        picks: userSelections,
        created_at: new Date().toISOString()
      });

    if (error) {
      if (error.code === "23505" || error.message?.includes("unique")) {
        return fail(`Changing picks isn't turned on yet. Message ${SITE.accountHelp || "us"} about it.`);
      }
      throw error;
    }

    try {
      localStorage.setItem("secPickEmUserName", finalUsername);
    } catch (storageErr) {}

    await saveLockNote(true);
    // A page can send them on somewhere else (the SEC page: next week's bowls).
    const onward = typeof afterSave === "function" ? afterSave() : null;
    setStatus("var(--success)", onward ? `${weekTitle(targetWeek)} picks saved! Taking you to ${onward.title}...`
      : `${weekTitle(targetWeek)} picks saved! Returning to Leaderboard...`);
    setTimeout(() => { window.location.href = onward ? onward.url : LEADERBOARD_PAGE; }, 1800);
  } catch (err) {
    fail(`Error: ${err.message}`);
  }
}

// Bar at the top counting down to the next game that will lock. Updates
// every 30 seconds; once that game kicks off it asks for a refresh, since
// the page only knows which games are open as of when it loaded.
function startLockCountdown() {
  const bar = document.getElementById("lockCountdown");
  const next = currentSchedule
    .filter(g => !g.isFinal && g.kickoff.getFullYear() < 9999)
    .sort((a, b) => a.kickoff - b.kickoff)[0];
  if (!bar || !next) return;

  const update = () => {
    const ms = next.kickoff - Date.now();
    if (ms <= 0) {
      bar.innerHTML = `<strong>${matchupTitle(next)}</strong> has ${typeof HOOPS_SEASON !== "undefined" ? "tipped" : "kicked"} off. Refresh the page before submitting.`;
      bar.classList.add("urgent");
      clearInterval(timer);
      return;
    }
    const mins = Math.floor(ms / 60000);
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    const left = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${Math.max(m, 1)}m`;
    bar.innerHTML = `Next game locks in <strong>${left}</strong> · ${matchupTitle(next)}`;
    bar.classList.toggle("urgent", ms < 60 * 60 * 1000);
  };
  bar.style.display = "block";
  const timer = setInterval(update, 30000);
  update();
}

// ---- Live scores ----
// On the SEC, NFL and Hoops leaderboards, while any game this week is on,
// the week is fetched from ESPN again every 45 seconds and redrawn: scores,
// ✓/✗ marks, records, standings. Nothing is saved; it's only what's on
// screen. What's open stays open (players' cards, Details, the Bracket
// tab), and the page doesn't jump. Paused while the tab isn't showing
// or a Your Season / Your Team pop-up is open.
const LIVE_EVERY_MS = 45000;
let liveBusy = false;

function liveGamesNow() {
  if (typeof weekSchedules === "undefined") return [];
  const now = Date.now();
  // Kicked off (or about to) within the last 8 hours, not final yet.
  return (weekSchedules[activeWeek] || []).filter(g => g.eventId && !g.isFinal && g.kickoff &&
    g.kickoff.getFullYear() < 9999 && g.kickoff.getTime() <= now + 60000 && g.kickoff.getTime() > now - 8 * 3600000);
}

async function liveTick() {
  if (liveBusy || document.hidden || typeof renderActiveWeek !== "function" || !document.getElementById("cousinsList")) return;
  if ([...document.querySelectorAll(".pop-card-overlay")].some(o => o.style.display === "flex")) return;
  const live = liveGamesNow();
  if (!live.length) return;
  liveBusy = true;
  const week = activeWeek;
  try {
    // What's open now, to open again after the redraw.
    const scrollY = window.scrollY;
    const eventOf = btn => ((btn.getAttribute("onclick") || "").match(/'(\w+)'/) || [])[1];
    const openDetails = [...document.querySelectorAll(".details-open .details-link:not(.inline-details-close)")].map(eventOf).filter(Boolean);
    const openCards = new Set([...document.querySelectorAll(".cousin-item")].filter(el => {
      const body = el.querySelector(".cousin-picks-body");
      return body && body.classList.contains("open");
    }).map(el => el.dataset.name));
    const openSeason = new Set([...document.querySelectorAll(".cousin-item details.season-details[open]")].map(d => d.closest(".cousin-item").dataset.name));
    const openIds = [...document.querySelectorAll("[id].open")].map(el => el.id);
    const openTeams = [...document.querySelectorAll(".per-team-body")].map(b => b.classList.contains("open"));
    const modal = document.getElementById("infoOverlay");
    const modalEvent = modal && modal.style.display === "flex" && typeof detailsModalEvent !== "undefined" ? detailsModalEvent : null;

    // Forget this week's ESPN answers (and the live games' Details) so
    // they're fetched again.
    const keep = { raw: espnRawCache[week],
      post: typeof postseasonLoad !== "undefined" ? postseasonLoad : undefined };
    delete espnRawCache[week];
    if (keep.post !== undefined && typeof REGULAR_WEEKS !== "undefined" && week > REGULAR_WEEKS) postseasonLoad = null;
    // If ESPN doesn't answer, leave the page as it was.
    const fresh = await fetchEspnRaw(week);
    if (!fresh || !fresh.data || !(fresh.data.events || []).length) {
      espnRawCache[week] = keep.raw;
      if (keep.post !== undefined) postseasonLoad = keep.post;
      return;
    }
    if (activeWeek !== week) return;
    delete weekSchedules[week];
    gameWinners[week] = {};   // storeWeek fills these again
    liveGames[week] = {};
    if (typeof gameSummaryCache !== "undefined") live.forEach(g => { delete gameSummaryCache[g.eventId]; });

    await renderActiveWeek();
    if (activeWeek !== week) return;   // they switched weeks meanwhile

    document.querySelectorAll(".cousin-item").forEach(el => {
      const body = el.querySelector(".cousin-picks-body");
      if (body) body.classList.toggle("open", openCards.has(el.dataset.name));
      const season = el.querySelector("details.season-details");
      if (season && openSeason.has(el.dataset.name)) season.open = true;
    });
    openIds.forEach(id => { const el = document.getElementById(id); if (el) el.classList.add("open"); });
    document.querySelectorAll(".per-team-body").forEach((b, i) => { if (openTeams[i]) b.classList.add("open"); });
    openDetails.forEach(id => {
      const btn = [...document.querySelectorAll(".details-link:not(.inline-details-close)")].find(b => eventOf(b) === id);
      if (btn && !btn.closest(".details-open")) btn.click();
    });
    if (modalEvent && live.some(g => String(g.eventId) === String(modalEvent)) && typeof renderGameDetails === "function") {
      const body = document.getElementById("infoBody");
      const inner = body.closest(".team-sched-modal") || body;
      const top = inner.scrollTop;
      await renderGameDetails(body, modalEvent);
      inner.scrollTop = top;
    }
    window.scrollTo(0, scrollY);
  } catch (err) {
    console.error("Live score update failed:", err);
  } finally {
    liveBusy = false;
  }
}
setInterval(liveTick, LIVE_EVERY_MS);
document.addEventListener("visibilitychange", () => { if (!document.hidden) liveTick(); });

// ---- Lock Takes ----
// A player's short note on their Lock of the Week, one per sport per week
// (the lock_notes table, lock-notes.sql). Written on the picks page; shown
// on the leaderboard under their lock pick, with a 💬 by their name, and
// all together in the collapsed Lock Takes card. The writer can change it
// until their lock kicks off and delete it anytime.
const LOCK_NOTE_MAX = 140;
// A week with one game and no lock (the SEC Championship, sec.js): every
// player can write a take on their pick.
const isSoloTakeWeek = week => typeof isTakeWeek === "function" && isTakeWeek(week);
const hasTakes = week => typeof isLockWeek !== "function" || isLockWeek(week) || isSoloTakeWeek(week);
// A week where a take can be about anything, with or without a lock (SEC
// football's postseason, sec.js).
const isOpenTake = week => typeof isOpenTakeWeek === "function" && isOpenTakeWeek(week);
// The game a take is about: the player's lock, or the solo week's game.
function takeGameOf(picks, games, week) {
  if (isSoloTakeWeek(week)) {
    const both = g => typeof isSecTeam === "function" && isSecTeam(g.teamA) && isSecTeam(g.teamB);
    return games.find(both) || games[0] || null;
  }
  return games.find(g => isLockMatch(picks, g)) || null;
}
const noteSport = () => ({ picks: "cfb", nfl_picks: "nfl", hoops_picks: "hoops" })[PICKS_TABLE];
const noteSeason = () => seasonFor(noteSport());
let lockNotes = {};        // week -> lowercased name -> { note, user_id }
let takeReactions = {};    // week -> author's user id -> { reactor's user id: emoji }
let myNoteUserId = null;

async function loadLockNotes() {
  try {
    const [{ data: session }, { data, error }, { data: reacts, error: reactError }] = await Promise.all([
      supabaseClient.auth.getSession(),
      supabaseClient.from("lock_notes_view").select("week_number, user_id, display_name, note").eq("sport", noteSport()).eq("season", noteSeason()),
      supabaseClient.from("lock_note_reactions").select("week_number, author_id, user_id, emoji").eq("sport", noteSport()).eq("season", noteSeason())
    ]);
    if (reactError) console.error("Couldn't load reactions:", reactError);
    takeReactions = {};
    (reacts || []).forEach(r => reactionsFor(r.week_number, r.author_id)[r.user_id] = r.emoji);
    myNoteUserId = (session && session.session && session.session.user.id) || null;
    if (error) throw error;
    lockNotes = {};
    (data || []).forEach(n => {
      if (!n.display_name) return;
      (lockNotes[n.week_number] = lockNotes[n.week_number] || {})[n.display_name.toLowerCase().trim()] = n;
    });
  } catch (err) {
    console.error("Couldn't load lock notes:", err);
  }
}

const lockNoteOf = name => (lockNotes[activeWeek] || {})[String(name || "").toLowerCase().trim()] || null;

function lockTakeFlag(name) {
  return lockNoteOf(name) ? `<span class="lock-take-flag" title="Has a Lock Take">&#128172;</span>` : "";
}

// The note under a lock pick. The writer also gets Delete, and Edit until
// the lock kicks off; both work right here on the leaderboard.
// "Florida to beat FSU": the lock pick and the team it's over.
function lockMatchText(pick, game) {
  const short = t => typeof shortenPickDisplay === "function" ? shortenPickDisplay(t) : t;
  if (!pick || pick === "No Pick" || !game) return short(pick || "");
  const opp = normalizeTeam(pick) === normalizeTeam(game.teamA) ? game.teamB : game.teamA;
  return `${short(pick)} to beat ${short(opp)}`;
}

// Saved with a take, for the Account page's list of them.
function lockFields(pick, game) {
  const kickoff = game && game.kickoff && game.kickoff.getFullYear() < 9999 ? game.kickoff.toISOString() : null;
  return pick && game ? { lock_pick: lockMatchText(pick, game), lock_kickoff: kickoff } : {};
}

function lockTakeHtml(name, game, pick) {
  const n = lockNoteOf(name);
  if (!n) return "";
  const mine = myNoteUserId && n.user_id === myNoteUserId && !SEASON.past;
  // A take with no game (an open-take week, sec.js) stays editable.
  const started = game ? game.isFinal || pastPickCutoff(game.kickoff) : !isOpenTake(activeWeek);
  return `<div class="lock-take" data-name="${escapeHtml(name)}" data-key="${game ? game.matchupKey : ""}" data-pick="${escapeHtml(pick || "")}">
    <div class="lock-takes-who"><strong>${escapeHtml(name)}</strong> ${game ? `${isSoloTakeWeek(activeWeek) ? "" : `<span class="lock-badge">LOCKED</span> `}${escapeHtml(lockMatchText(pick, game))}` : ""}</div>
    &#128172; ${escapeHtml(n.note)}${mine ? `
    <span class="lock-take-own">${started ? "" : `<button type="button" onclick="event.stopPropagation(); editMyLockNote(this)">Edit</button>`}
    <button type="button" onclick="event.stopPropagation(); deleteMyLockNote(this)">Delete</button></span>` : ""}
    ${reactionsHtml(n.user_id)}</div>`;
}

// Puts the note in a box to change in place.
function editMyLockNote(btn) {
  const box = btn.closest(".lock-take");
  const n = lockNoteOf(box.dataset.name);
  if (!n) return;
  box.classList.add("editing");
  box.innerHTML = `
    <textarea maxlength="${LOCK_NOTE_MAX}" rows="3" onclick="event.stopPropagation()"
      oninput="this.parentElement.querySelector('.lock-note-count').textContent = this.value.length + '/${LOCK_NOTE_MAX}'">${escapeHtml(n.note)}</textarea>
    <div class="lock-note-row">
      <span class="lock-note-count">${n.note.length}/${LOCK_NOTE_MAX}</span>
      <button type="button" class="lock-note-btn" onclick="event.stopPropagation(); redrawLockTake(this.closest('.lock-take'))">Cancel</button>
      <button type="button" class="lock-note-btn save" onclick="event.stopPropagation(); saveMyLockNote(this)">Save</button>
    </div>
    <div class="lock-note-status"></div>`;
  const input = box.querySelector("textarea");
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// Draws one note again, and the Lock Takes card with it.
function redrawLockTake(box) {
  const game = (lastLockTakes.games || []).find(g => g.matchupKey === box.dataset.key);
  const html = lockTakeHtml(box.dataset.name, game, box.dataset.pick);
  if (html) box.outerHTML = html; else box.remove();
  if (lastLockTakes.games) renderLockTakes(lastLockTakes.games, lastLockTakes.rows);
}

async function saveMyLockNote(btn) {
  const box = btn.closest(".lock-take");
  const note = box.querySelector("textarea").value.trim();
  const status = box.querySelector(".lock-note-status");
  if (!note) return deleteMyLockNote(btn, true);
  btn.disabled = true;
  status.style.color = "var(--text-muted)";
  status.textContent = "Saving...";
  const game = (lastLockTakes.games || []).find(g => g.matchupKey === box.dataset.key);
  const { error } = await supabaseClient.from("lock_notes").upsert(
    { sport: noteSport(), season: noteSeason(), week_number: activeWeek, user_id: myNoteUserId, note, ...lockFields(box.dataset.pick, game) },
    { onConflict: "sport,season,week_number,user_id" });
  if (error) {
    btn.disabled = false;
    status.style.color = "var(--danger)";
    status.textContent = `Couldn't save: ${error.message}`;
    return;
  }
  lockNoteOf(box.dataset.name).note = note;
  redrawLockTake(box);
}

// Tap once to arm, again to delete. now: skip the second tap (an emptied
// box being saved).
async function deleteMyLockNote(btn, now) {
  if (!now && btn.dataset.armed !== "1") {
    btn.dataset.armed = "1";
    btn.textContent = "Tap again to delete";
    return;
  }
  btn.disabled = true;
  const box = btn.closest(".lock-take");
  const { error } = await supabaseClient.from("lock_notes").delete()
    .eq("sport", noteSport()).eq("season", noteSeason()).eq("week_number", activeWeek).eq("user_id", myNoteUserId);
  if (error) {
    btn.disabled = false;
    btn.dataset.armed = "";
    btn.textContent = "Couldn't delete. Try again";
    return;
  }
  const key = String(box.dataset.name || "").toLowerCase().trim();
  if (lockNotes[activeWeek]) delete lockNotes[activeWeek][key];
  const flag = box.closest(".cousin-item")?.querySelector(".lock-take-flag");
  if (flag) flag.remove();
  redrawLockTake(box);
}

// The collapsed Lock Takes card, right after the picks list. rows: that
// week's entries; only ones with a note and a lock are listed.
let lastLockTakes = {};
function renderLockTakes(games, rows) {
  lastLockTakes = { games, rows };
  const list = document.getElementById("cousinsList");
  const host = list && list.closest(".card");
  if (!host) return;
  let card = document.getElementById("lockTakesCard");
  const takes = rows.map(c => {
    const n = lockNoteOf(c.user_name);
    if (!n) return null;
    const picks = parseUserPicks(c.picks);
    const game = takeGameOf(picks, games, activeWeek);
    if (!game) return isOpenTake(activeWeek) ? { name: c.user_name, pick: null, game: null, cls: "", note: n.note, authorId: n.user_id } : null;
    const pick = getMatchedUserPick(picks, game) || "No Pick";
    return { name: c.user_name, pick, game, cls: getPickClass(pick, game, activeWeek), note: n.note, authorId: n.user_id };
  }).filter(Boolean);
  if (!takes.length) { if (card) card.remove(); return; }
  if (!card) {
    card = document.createElement("div");
    card.className = "card";
    card.id = "lockTakesCard";
    host.after(card);
  }
  // Starts open; after that it stays the way the player left it.
  const body = card.querySelector(".lock-takes-body");
  const open = !body || body.classList.contains("open") ? " open" : "";
  card.innerHTML = `
    <div class="lock-takes-head" onclick="this.nextElementSibling.classList.toggle('open')">
      <h2 class="section-title">&#128172; ${isSoloTakeWeek(activeWeek) || isOpenTake(activeWeek) ? "Takes" : "Lock Takes"} <span class="lock-takes-count">${takes.length}</span></h2>
      <span style="color: var(--accent-gold); font-weight: bold;">+</span>
    </div>
    <div class="lock-takes-body${open}">
      ${takes.map(t => `
        <div class="lock-takes-item">
          <div class="lock-takes-who"><strong>${escapeHtml(t.name)}</strong> ${t.game ? `${isSoloTakeWeek(activeWeek) ? "" : `<span class="lock-badge">LOCKED</span> `}<span class="${t.cls}">${escapeHtml(lockMatchText(t.pick, t.game))}</span>` : ""}</div>
          <div class="lock-takes-note">${escapeHtml(t.note)}</div>
          ${reactionsHtml(t.authorId)}
        </div>`).join("")}
    </div>`;
}

// ---- Lock Take box on the picks page ----
// Sits above the submit button in lock weeks. Saves on its own button, and
// again with the picks if it changed.
let myLockNote = { userId: null, saved: "" };

async function setupLockNote(account) {
  if (SEASON.past) return;
  if (!hasTakes(targetWeek)) return;
  const solo = isSoloTakeWeek(targetWeek);
  const open = isOpenTake(targetWeek);
  const submit = document.getElementById("submitBtn");
  if (!submit || !account || !account.user) return;
  myLockNote.userId = account.user.id;
  const { data } = await supabaseClient.from("lock_notes").select("note")
    .eq("sport", noteSport()).eq("season", noteSeason()).eq("week_number", targetWeek).eq("user_id", account.user.id).maybeSingle();
  myLockNote.saved = (data && data.note) || "";
  submit.insertAdjacentHTML("beforebegin", `
    <div class="lock-note" id="lockNoteBox">
      <label class="lock-note-label" for="lockNoteInput">&#128172; ${solo || open ? "Your Take" : "Lock Take"} <span>(optional)</span></label>
      <div class="lock-note-for" id="lockNoteFor"></div>
      <textarea id="lockNoteInput" maxlength="${LOCK_NOTE_MAX}" rows="2" placeholder="${open ? "Give us a hot take about the bowls or the CFP, cuz." : `${solo ? "Why this pick?" : "Why this lock?"} A sentence or two.`}"></textarea>
      <div class="lock-note-row">
        <span class="lock-note-count" id="lockNoteCount"></span>
        <button type="button" class="lock-note-btn" id="lockNoteDelete" onclick="deleteLockNoteHere(this)">Delete</button>
        <button type="button" class="lock-note-btn save" id="lockNoteSave" onclick="saveLockNote()">Save Take</button>
      </div>
      <div class="lock-note-status" id="lockNoteStatus"></div>
    </div>`);
  const input = document.getElementById("lockNoteInput");
  input.value = myLockNote.saved;
  input.addEventListener("input", lockNoteChanged);
  lockNoteChanged();
  updateLockNoteFor();
}

function lockNoteChanged() {
  const input = document.getElementById("lockNoteInput");
  if (!input) return;
  document.getElementById("lockNoteCount").textContent = `${input.value.length}/${LOCK_NOTE_MAX}`;
  document.getElementById("lockNoteDelete").style.display = myLockNote.saved ? "" : "none";
}

// The game the take is about (the lock, or the solo week's game), and
// whether it has kicked off so the take can't change.
function takeTarget() {
  if (isSoloTakeWeek(targetWeek)) {
    const game = takeGameOf({}, (typeof currentSchedule !== "undefined" && currentSchedule) || [], targetWeek);
    if (!game) return { key: null, frozen: null };
    return { key: game.matchupKey, frozen: game.isFinal || pastPickCutoff(game.kickoff) ? game.matchupKey : null };
  }
  const frozen = typeof lockFrozenKey !== "undefined" && lockFrozenKey;
  return { key: frozen || (typeof currentLockMatchupKey !== "undefined" ? currentLockMatchupKey : null), frozen };
}

// The current lock pick, and whether the note can still change.
function updateLockNoteFor() {
  const line = document.getElementById("lockNoteFor");
  if (!line) return;
  const { key, frozen } = takeTarget();
  const team = key && typeof userSelections !== "undefined" ? userSelections[key] : null;
  const lockGame = key && typeof currentSchedule !== "undefined" ? (currentSchedule || []).find(g => g.matchupKey === key) : null;
  const lockText = team ? lockMatchText(team, lockGame) : null;
  const what = isSoloTakeWeek(targetWeek) ? "pick" : "lock";
  line.textContent = what === "pick" && !team ? (frozen ? "The game has kicked off, so takes are closed." : "Pick a side, then say why.")
    : !key && isOpenTake(targetWeek) ? "About anything this week: the bowls, the Playoff, your bracket."
    : !key ? "Pick your Lock of the Week, then say why."
    : frozen ? `Your ${what}: ${lockText || "picked"}. It has kicked off, so the take can't change now. You can still delete it.`
    : `Your ${what}: ${lockText || "pick a side for it"}`;
  const input = document.getElementById("lockNoteInput");
  input.readOnly = !!frozen;
  document.getElementById("lockNoteSave").style.display = frozen ? "none" : "";
}

function lockNoteStatus(color, text) {
  const el = document.getElementById("lockNoteStatus");
  el.style.color = color;
  el.textContent = text;
}

// Saves the box; an empty box deletes the note. Returns false on an error.
async function saveLockNote(quiet) {
  const input = document.getElementById("lockNoteInput");
  if (!input || input.readOnly) return true;
  const note = input.value.trim();
  // Quiet (after picks are saved): resave an unchanged take too, so it
  // follows a lock that moved to another game.
  if (note === myLockNote.saved && !(quiet && note)) { if (!quiet) lockNoteStatus("var(--text-muted)", note ? "Already saved." : "Nothing to save."); return true; }
  if (!note) return deleteLockNote(quiet);
  const solo = isSoloTakeWeek(targetWeek);
  const key = solo ? takeTarget().key : (typeof currentLockMatchupKey !== "undefined" ? currentLockMatchupKey : null);
  if ((!key && !isOpenTake(targetWeek)) || (solo && !userSelections[key])) {
    lockNoteStatus("var(--danger)", solo ? "Pick a side first." : "Pick your Lock of the Week first.");
    return false;
  }
  if (!quiet) lockNoteStatus("var(--text-muted)", "Saving...");
  const lockGame = (typeof currentSchedule !== "undefined" ? currentSchedule || [] : []).find(g => g.matchupKey === key);
  const { error } = await supabaseClient.from("lock_notes").upsert(
    { sport: noteSport(), season: noteSeason(), week_number: targetWeek, user_id: myLockNote.userId, note, ...lockFields(userSelections[key], lockGame) },
    { onConflict: "sport,season,week_number,user_id" });
  if (error) { lockNoteStatus("var(--danger)", `Couldn't save your take: ${error.message}`); return false; }
  myLockNote.saved = note;
  lockNoteChanged();
  lockNoteStatus("var(--success)", "Take saved.");
  return true;
}

async function deleteLockNote(quiet) {
  const { error } = await supabaseClient.from("lock_notes").delete()
    .eq("sport", noteSport()).eq("season", noteSeason()).eq("week_number", targetWeek).eq("user_id", myLockNote.userId);
  if (error) { lockNoteStatus("var(--danger)", `Couldn't delete your take: ${error.message}`); return false; }
  myLockNote.saved = "";
  document.getElementById("lockNoteInput").value = "";
  lockNoteChanged();
  if (!quiet) lockNoteStatus("var(--success)", "Take deleted.");
  return true;
}

// Tap once to arm, again to delete.
function deleteLockNoteHere(btn) {
  if (btn.dataset.armed !== "1") {
    btn.dataset.armed = "1";
    btn.textContent = "Tap again";
    setTimeout(() => { btn.dataset.armed = ""; btn.textContent = "Delete"; }, 4000);
    return;
  }
  btn.dataset.armed = "";
  btn.textContent = "Delete";
  deleteLockNote(false);
}

// ---- Reactions on Lock Takes ----
// One per player per take (lock-reactions.sql); tapping another swaps it,
// tapping yours again removes it. The same row shows under the take on the
// player's card and in the Lock Takes card, and both redraw together.
const TAKE_REACTIONS = [["fire", "&#128293;", "Fire take"], ["ice", "&#10052;&#65039;", "Ice cold"], ["eyes", "&#128064;", "Can't believe you said that"],
  ["laugh", "&#129315;", "Funny"], ["up", "&#128077;", "Agree"], ["down", "&#128078;", "Disagree"]];

function reactionsFor(week, authorId) {
  const w = takeReactions[week] = takeReactions[week] || {};
  return w[authorId] = w[authorId] || {};
}

function reactionsHtml(authorId) {
  if (!authorId) return "";
  const all = reactionsFor(activeWeek, authorId);
  const mine = myNoteUserId ? all[myNoteUserId] : null;
  const buttons = TAKE_REACTIONS.map(([key, emoji, label]) => {
    const count = Object.values(all).filter(e => e === key).length;
    return `<button type="button" class="take-react${mine === key ? " mine" : ""}" title="${label}" aria-label="${label}"
      ${myNoteUserId && !SEASON.past ? `onclick="event.stopPropagation(); reactToTake('${authorId}', '${key}')"` : "disabled"}>${emoji}${count ? `<span>${count}</span>` : ""}</button>`;
  }).join("");
  return `<div class="take-reacts" data-author="${authorId}">${buttons}</div>`;
}

function redrawReactions(authorId) {
  document.querySelectorAll(`.take-reacts[data-author="${authorId}"]`).forEach(el => { el.outerHTML = reactionsHtml(authorId); });
}

async function reactToTake(authorId, key) {
  const all = reactionsFor(activeWeek, authorId);
  const before = all[myNoteUserId];
  const after = before === key ? null : key;
  if (after) all[myNoteUserId] = after; else delete all[myNoteUserId];
  redrawReactions(authorId);
  const match = q => q.eq("sport", noteSport()).eq("season", noteSeason()).eq("week_number", activeWeek).eq("author_id", authorId).eq("user_id", myNoteUserId);
  const { error } = after
    ? await supabaseClient.from("lock_note_reactions").upsert(
        { sport: noteSport(), season: noteSeason(), week_number: activeWeek, author_id: authorId, user_id: myNoteUserId, emoji: after },
        { onConflict: "sport,season,week_number,author_id,user_id" })
    : await match(supabaseClient.from("lock_note_reactions").delete());
  if (error) {
    console.error("Couldn't save reaction:", error);
    if (before) all[myNoteUserId] = before; else delete all[myNoteUserId];
    redrawReactions(authorId);
  }
}

// ---- Path to First and Weekly Breakdown, shared by the SEC Football and
// NFL leaderboards (hoops has its own copy in hoopsindex.js) ----
const YOU = { subj: "you", take: "take", tie: "tie", pull: "pull", poss: "Your" };

// everyone: [{ name, correct, incorrect }] for the season. picksFor(name)
// gives that entrant's picks for the week being shown, or null.
function pathsAmong(everyone, picksFor, games, voice) {
  const result = {};
  if (!everyone.some(p => p.correct > 0 || p.incorrect > 0)) return result;

  const better = (a, b) => a.correct !== b.correct ? a.correct > b.correct : a.incorrect < b.incorrect;
  let top = everyone[0];
  everyone.forEach(p => { if (better(p, top)) top = p; });
  const leaders = everyone.filter(p => p.correct === top.correct && p.incorrect === top.incorrect);
  const leaderNames = new Set(leaders.map(l => l.name));

  // Best record outside the leader group, for "up by".
  let second = null;
  everyone.filter(p => !leaderNames.has(p.name)).forEach(p => { if (!second || better(p, second)) second = p; });

  const openGames = games.filter(g => !winnerOf(activeWeek, g));

  // Outcomes of winning every swing game, worst to best.
  const OUTCOME_RANK = { short: 0, evenWins: 1, tie: 2, pass: 3 };

  everyone.forEach(p => {
    if (leaderNames.has(p.name)) {
      if (leaders.length > 1) {
        result[p.name] = { isLeader: true, chip: "Tied 1st", line: `Tied for first with ${leaders.length - 1} other${leaders.length === 2 ? "" : "s"}.` };
      } else if (!second) {
        result[p.name] = { isLeader: true, chip: "1st", line: "In first." };
      } else {
        const lead = p.correct - second.correct;
        result[p.name] = { isLeader: true, chip: "1st", line: lead > 0 ? `In first, up by ${lead}.` : "In first on fewer losses." };
      }
      return;
    }

    // Measured against whichever leader is hardest to pass.
    const myPicks = picksFor(p.name);
    const v = voice(p.name);
    let worst = null;

    leaders.forEach(L => {
      const theirPicks = picksFor(L.name);
      const swingGames = [];
      let theyTakeLoss = 0;

      if (myPicks) {
        openGames.forEach(g => {
          const mine = getMatchedUserPick(myPicks, g);
          if (!mine) return;
          const theirs = theirPicks ? getMatchedUserPick(theirPicks, g) : null;
          if (theirs && normalizeTeam(theirs) === normalizeTeam(mine)) return;
          swingGames.push(g);
          if (theirs) theyTakeLoss++;
        });
      }

      const winsBack = L.correct - p.correct;
      const s = swingGames.length;
      const lossDiff = p.incorrect - (L.incorrect + theyTakeLoss);
      let outcome;
      if (s > winsBack) outcome = "pass";
      else if (s < winsBack) outcome = "short";
      else if (lossDiff < 0) outcome = "pass";
      else if (lossDiff === 0) outcome = "tie";
      else outcome = "evenWins";

      if (!worst || OUTCOME_RANK[outcome] < OUTCOME_RANK[worst.outcome] ||
          (outcome === worst.outcome && s < worst.swingGames.length)) {
        worst = { leader: L, swingGames, winsBack, outcome, leaderPicked: !!theirPicks };
      }
    });

    const { leader, swingGames, winsBack, outcome, leaderPicked } = worst;
    const who = leaders.length === 1 ? leader.name
      : leaders.length === 2 ? `${leaders[0].name} and ${leaders[1].name}`
      : "first";
    const s = swingGames.length;
    const gamesWord = n => `${n} swing game${n === 1 ? "" : "s"}`;
    const winAll = s === 1 ? "it" : s === 2 ? "both" : `all ${s}`;
    const head = winsBack > 0 ? `${winsBack} back of ${who}` : `Even on wins with ${who}`;

    let line;
    if (!myPicks || openGames.length === 0) {
      line = winsBack > 0 ? `${head}.` : `${head}, behind on losses.`;
    } else if (!leaderPicked && leaders.length === 1) {
      line = `${head}. ${leader.name} hasn't picked this week yet.`;
    } else if (s === 0) {
      line = `${head}. No swing games left this week. ${v.poss} open picks all match.`;
    } else if (outcome === "pass") {
      line = `${head} · ${gamesWord(s)} left. Win ${winAll} and ${v.subj} ${v.take} first.`;
    } else if (outcome === "tie") {
      line = `${head} · ${gamesWord(s)} left. Win ${winAll} and ${v.subj} ${v.tie} for first.`;
    } else if (outcome === "evenWins") {
      line = `${head} · ${gamesWord(s)} left. Win ${winAll} and ${v.subj} ${v.pull} even on wins, but ${leaders.length === 1 ? leader.name : "first"} still has fewer losses.`;
    } else {
      line = `${head} · only ${gamesWord(s)} left this week. Best case: ${winsBack - s} back.`;
    }

    result[p.name] = {
      isLeader: false,
      chip: winsBack > 0 ? `${winsBack} back` : "Even on wins",
      line,
      swingKeys: new Set(swingGames.map(g => g.matchupKey))
    };
  });

  return result;
}

// Weekly records, Lock record, and best and toughest team to pick (3+
// decided picks) across one entrant's rows.
function breakdownOf(rows) {
  const b = { weeks: [], lockC: 0, lockI: 0, teams: {} };
  rows.forEach(row => {
    const score = gradePicks(row.picks, row.week_number);
    if (score.correct + score.incorrect > 0) b.weeks.push({ week: row.week_number, c: score.correct, i: score.incorrect });
    b.lockC += score.lockCorrect;
    b.lockI += score.lockIncorrect;

    const picks = parseUserPicks(row.picks);
    (weekSchedules[row.week_number] || []).forEach(g => {
      const winner = winnerOf(row.week_number, g);
      const pick = getMatchedUserPick(picks, g);
      if (!winner || !pick) return;
      const key = normalizeTeam(pick);
      const t = b.teams[key] || (b.teams[key] = { name: pick, w: 0, l: 0 });
      if (key === normalizeTeam(winner)) t.w++;
      else t.l++;
    });
  });

  b.weeks.sort((x, y) => x.week - y.week);
  const pct = t => t.w / (t.w + t.l);
  const eligible = Object.values(b.teams).filter(t => t.w + t.l >= 3);
  b.best = eligible.slice().sort((x, y) => (pct(y) - pct(x)) || (y.w - x.w))[0] || null;
  const worst = eligible.slice().sort((x, y) => (pct(x) - pct(y)) || (y.l - x.l))[0] || null;
  b.worst = worst && worst !== b.best && worst.l > 0 ? worst : null;
  return b;
}
