// hostpicks.html's own code, moved out of the page. Loaded at the end of the
// page by siteScript() in load.js, after the shared files.

// Each game lists every host with a score box under each team and a
// lock star. The higher score is that host's pick.
const HOSTS = SITE.hosts;
let currentSchedule = [];
// host -> { picks: saved entry plus edits, scores, lock, dirty }
let hostState = {};
let restoring = false;  // true while filling in saved data, so it isn't counted as a new change

const weekNum = () => parseInt(document.getElementById("weekSelect").value, 10);
const hostSlug = host => host.replace(/[^a-z0-9]/gi, "_");

// Every score and lock is kept on this phone until it's saved, so going
// back or closing the tab doesn't lose it. Same keys as before.
const draftKey = host => `hostDraft:${host}:${weekNum()}`;
function saveDraft(host) {
  if (restoring) return;
  const st = hostState[host];
  st.dirty = true;
  const picks = {};
  currentSchedule.forEach(g => { if (st.picks[g.matchupKey]) picks[g.matchupKey] = st.picks[g.matchupKey]; });
  // Games emptied out, so a restored draft clears them too.
  const cleared = [...(st.cleared || [])];
  try {
    localStorage.setItem(draftKey(host), JSON.stringify({ picks, scores: st.scores, lock: st.lock, cleared, bracket: st.picks.bracket, tiebreak: st.picks.tiebreak }));
  } catch (_) {}
  setStatus("var(--accent-gold)", "Not saved yet.");
}
function clearDraft(host) {
  hostState[host].dirty = false;
  try { localStorage.removeItem(draftKey(host)); } catch (_) {}
}
function loadDraft(host) {
  try { return JSON.parse(localStorage.getItem(draftKey(host)) || "null"); } catch (_) { return null; }
}
window.addEventListener("beforeunload", e => {
  if (HOSTS.some(h => hostState[h] && hostState[h].dirty)) { e.preventDefault(); e.returnValue = ""; }
});

const logoOf = t => (t && ((t.logos && t.logos[0] && t.logos[0].href) || t.logo)) || "";

async function fetchEspnSchedule(week) {
  try {
    const { data } = await fetchEspnRaw(week);
    if (!data.events || data.events.length === 0) return [];

    const games = data.events.map(ev => {
      const comp = ev.competitions[0];
      const home = comp.competitors.find(c => c.homeAway === "home");
      const away = comp.competitors.find(c => c.homeAway === "away");
      const homeName = cleanTeamName(home.team.shortDisplayName || home.team.name);
      const awayName = cleanTeamName(away.team.shortDisplayName || away.team.name);

      // teamA is always the SEC team (home if both are). Matchup keys,
      // saved picks and predicted scores all use this order.
      const [teamA, teamB] = isSecTeam(homeName) ? [homeName, awayName] : [awayName, homeName];

      let kickoff = new Date(8640000000000000);
      if (comp.date) {
        const kd = new Date(comp.date);
        if (!isNaN(kd.getTime())) kickoff = kd;
      }

      return {
        matchupKey: (ev.id !== undefined && ev.id !== null) ? String(ev.id) : buildMatchupKey(teamA, teamB),
        teamA,
        teamB,
        kickoff,
        awayName,
        homeName,
        awayLogo: logoOf(away.team),
        homeLogo: logoOf(home.team)
      };
    });

    games.sort((a, b) => a.kickoff - b.kickoff);
    games.forEach((g, idx) => { g.id = idx + 1; });
    return games;
  } catch (e) {
    console.error("ESPN schedule error:", e);
    return [];
  }
}

async function loadSchedule() {
  const week = weekNum();
  document.getElementById("portalSubHeading").textContent = `${weekName(week)} Picks, Scores${isLockWeek(week) ? " & Lock" : ""}`;
  hostState = {};
  HOSTS.forEach(h => { hostState[h] = { picks: {}, scores: {}, lock: null, dirty: false }; });
  setStatus("", "");
  currentSchedule = await fetchEspnSchedule(week);
  renderCards();
  await fetchExistingHostData();
  await setupHostBrackets();
}

// ---- Each host's CFP bracket (Bowls & CFP Round 1 week) ----
// Their bracket is their pick for every Playoff game (sec.js). Admins can
// change it any time.
let bracketHost = HOSTS[0];
let hostBracketField = null;

async function setupHostBrackets() {
  const old = document.getElementById("hostBracket");
  if (old) old.remove();
  if (weekNum() !== RW + 1) return;
  hostBracketField = await loadBracketField(HOSTS.map(host => ({ picks: hostState[host].picks })));
  if (!hostBracketField) return;
  document.getElementById("gamesContainer").insertAdjacentHTML("beforebegin", `<div id="hostBracket" class="bc-section"></div>`);
  drawHostBracket();
}

function drawHostBracket() {
  const box = document.getElementById("hostBracket");
  if (!box) return;
  const st = hostState[bracketHost];
  const picks = bracketTidy({ ...(st.picks.bracket || {}) }, hostBracketField);
  const count = bracketCount(picks);
  box.innerHTML = `
    <h2 class="section-title">&#127942; CFP Brackets</h2>
    <p class="bc-note">Each host's bracket is their pick for every Playoff game, all the way through. Scores entered below for Playoff games still count for the closest-score badges, but the bracket decides the pick.</p>
    <div class="bc-host-tabs">${HOSTS.map(host => `<button type="button" class="btn-ctrl${host === bracketHost ? " active" : ""}" onclick="bracketHost = '${host}'; drawHostBracket()">${host} <small>${bracketCount(hostState[host].picks.bracket)}/11</small></button>`).join("")}</div>
    <p class="bc-note"><strong>${bracketHost}: ${count} of 11</strong> picked.</p>
    ${bracketHtml(picks, hostBracketField, { editable: true, pickFn: "pickHostBracket" })}
    <div class="bc-tiebreak">
      <label for="hbTiebreak">${bracketHost}'s tiebreaker: total points in the title game</label>
      <input type="number" class="form-field" id="hbTiebreak" min="0" max="250" inputmode="numeric" value="${st.picks.tiebreak ?? ""}" oninput="setHostTiebreak(this.value)">
    </div>`;
}

function pickHostBracket(slot, id) {
  const st = hostState[bracketHost];
  const picks = { ...(st.picks.bracket || {}) };
  picks[slot] = id;
  bracketTidy(picks, hostBracketField);
  delete picks.field;
  st.picks.bracket = { field: hostBracketField.map(t => ({ id: t.id, name: t.name })), ...picks };
  saveDraft(bracketHost);
  const y = window.scrollY;
  drawHostBracket();
  window.scrollTo(0, y);
}

function setHostTiebreak(value) {
  const n = parseInt(value, 10);
  hostState[bracketHost].picks.tiebreak = isNaN(n) ? null : n;
  saveDraft(bracketHost);
}

function renderCards() {
  const container = document.getElementById("gamesContainer");
  const lockWeek = isLockWeek(weekNum());
  if (currentSchedule.length === 0) {
    container.innerHTML = `<div style="text-align: center; color: var(--danger); padding: 1.5rem 0;">No scheduled games found for this week.</div>`;
    return;
  }

  container.innerHTML = currentSchedule.map(game => {
    // Shown in real "Away @ Home" order; ids and saved data stay A/B.
    const teamAIsHome = normalizeTeam(game.teamA) === normalizeTeam(game.homeName);
    const [left, right] = teamAIsHome ? ["B", "A"] : ["A", "B"];
    const teamOf = side => side === "A" ? game.teamA : game.teamB;
    const logoFor = side => {
      const name = teamOf(side);
      const logo = normalizeTeam(name) === normalizeTeam(game.homeName) ? game.homeLogo : game.awayLogo;
      return `<div class="hp-team">
        ${logo ? `<img class="hp-logo" src="${logo}" alt="">` : ""}
        <span class="hp-team-name">${shortenPickDisplay(name)}</span>
      </div>`;
    };
    const box = (host, side) => `<input type="number" inputmode="numeric" min="0" max="99" class="score-field hp-score"
        id="score_${hostSlug(host)}_${game.matchupKey}_${side}" placeholder="--"
        oninput="onScoreInput('${host}', '${game.matchupKey}')" />`;
    const rows = HOSTS.map(host => `
      <span class="hp-host">${host}</span>
      ${box(host, left)}
      ${box(host, right)}
      ${lockWeek ? `<button type="button" class="hp-lock" id="lock_${hostSlug(host)}_${game.matchupKey}"
          title="${host}'s lock" onclick="toggleLock('${host}', '${game.matchupKey}')">★</button>` : "<span></span>"}`).join("");

    return `
      <div class="hp-game" id="card_${game.matchupKey}">
        <div class="hp-grid">
          <span></span>
          ${logoFor(left)}
          ${logoFor(right)}
          <span class="hp-lock-head">${lockWeek ? "Lock" : ""}</span>
          ${rows}
        </div>
      </div>`;
  }).join("");
}

// The higher score is the pick; the winning box is highlighted.
function onScoreInput(host, matchupKey) {
  const st = hostState[host];
  const g = currentSchedule.find(x => x.matchupKey === matchupKey);
  const inpA = document.getElementById(`score_${hostSlug(host)}_${matchupKey}_A`);
  const inpB = document.getElementById(`score_${hostSlug(host)}_${matchupKey}_B`);
  st.scores[matchupKey] = { ...st.scores[matchupKey], teamA: inpA.value, teamB: inpB.value };
  const a = parseInt(inpA.value, 10), b = parseInt(inpB.value, 10);
  if (!isNaN(a) && !isNaN(b) && a !== b) st.picks[matchupKey] = a > b ? g.teamA : g.teamB;
  // Both boxes emptied: no pick for this game.
  st.cleared = st.cleared || new Set();
  if (inpA.value.trim() === "" && inpB.value.trim() === "") { clearPick(st, g); st.cleared.add(matchupKey); }
  else st.cleared.delete(matchupKey);
  markWinner(host, matchupKey);
  saveDraft(host);
}

// Takes back a host's pick and scores for one game, under every key older
// entries may have used for it (game number, or a team name match).
function clearPick(st, g) {
  const teams = [normalizeTeam(g.teamA), normalizeTeam(g.teamB)];
  Object.keys(st.picks).forEach(k => {
    if (NON_PICK_KEYS.includes(k)) return;
    if (k === g.matchupKey || k === String(g.id) || teams.includes(normalizeTeam(st.picks[k]))) delete st.picks[k];
  });
  [g.matchupKey, g.id, String(g.id)].forEach(k => { delete st.scores[k]; });
}

function markWinner(host, matchupKey) {
  const g = currentSchedule.find(x => x.matchupKey === matchupKey);
  const pick = hostState[host].picks[matchupKey];
  ["A", "B"].forEach(side => {
    const inp = document.getElementById(`score_${hostSlug(host)}_${matchupKey}_${side}`);
    if (inp) inp.classList.toggle("picked", !!pick && normalizeTeam(pick) === normalizeTeam(side === "A" ? g.teamA : g.teamB));
  });
}

// One lock per host per week; tapping another game moves it.
function toggleLock(host, matchupKey) {
  const st = hostState[host];
  st.lock = st.lock === matchupKey ? null : matchupKey;
  refreshLocks(host);
  saveDraft(host);
}

function refreshLocks(host) {
  currentSchedule.forEach(g => {
    const btn = document.getElementById(`lock_${hostSlug(host)}_${g.matchupKey}`);
    if (btn) btn.classList.toggle("active", hostState[host].lock === g.matchupKey);
  });
}

// Unsaved entries stay on this phone as drafts, so switching weeks is safe.
function onWeekChange() { loadSchedule(); }

function fillScores(host, matchupKey, sc) {
  if (!sc) return;
  const inpA = document.getElementById(`score_${hostSlug(host)}_${matchupKey}_A`);
  const inpB = document.getElementById(`score_${hostSlug(host)}_${matchupKey}_B`);
  if (inpA && sc.teamA !== undefined) inpA.value = sc.teamA;
  if (inpB && sc.teamB !== undefined) inpB.value = sc.teamB;
}

// Loads every host's saved entry for the week. Older entries may be keyed
// by game number or team names instead of ESPN's event id.
async function fetchExistingHostData() {
  const week = weekNum();
  restoring = true;
  let rows = [];
  try {
    const { data, error } = await supabaseClient
      .from(PICKS_TABLE)
      .select("*")
      .eq("season", noteSeason())
      .eq("week_number", week)
      .in("user_name", HOSTS);
    if (error) throw error;
    rows = data || [];
  } catch (e) {
    console.error("Error fetching host data:", e);
    setStatus("var(--danger)", "Couldn't load saved host picks.");
  }

  HOSTS.forEach(host => {
    const st = hostState[host];
    const row = rows.find(r => r.user_name === host && r.picks);
    if (row) {
      const raw = typeof row.picks === "object" ? row.picks : JSON.parse(row.picks);
      st.picks = { ...raw };
      st.scores = { ...(raw.scores || {}) };

      currentSchedule.forEach(g => {
        const aNorm = normalizeTeam(g.teamA);
        const bNorm = normalizeTeam(g.teamB);
        let team = raw[g.matchupKey] || raw[g.id] || raw[String(g.id)];
        if (!team) {
          const matchKey = Object.keys(raw).find(k => {
            if (NON_PICK_KEYS.includes(k)) return false;
            const vNorm = normalizeTeam(raw[k]);
            return vNorm === aNorm || vNorm === bNorm;
          });
          if (matchKey) team = raw[matchKey];
        }
        if (team) st.picks[g.matchupKey] = team;
        const sc = st.scores[g.matchupKey] || st.scores[g.id] || st.scores[String(g.id)];
        if (sc) { st.scores[g.matchupKey] = sc; fillScores(host, g.matchupKey, sc); }
      });

      if (raw.lock_matchup_key) st.lock = raw.lock_matchup_key;
      else if (raw.lock_game_id) {
        const found = currentSchedule.find(g => g.id === parseInt(raw.lock_game_id, 10));
        if (found) st.lock = found.matchupKey;
      }
    }
    restoreDraft(host);
    currentSchedule.forEach(g => markWinner(host, g.matchupKey));
    refreshLocks(host);
  });
  restoring = false;
  if (HOSTS.some(h => hostState[h].dirty)) {
    setStatus("var(--accent-gold)", "Restored entries that weren't saved yet. Tap Save to keep them.");
  }
}

// Puts back anything entered on this phone but not saved yet.
function restoreDraft(host) {
  const draft = loadDraft(host);
  if (!draft) return;
  const st = hostState[host];
  currentSchedule.forEach(g => {
    const team = draft.picks && draft.picks[g.matchupKey];
    if (team) st.picks[g.matchupKey] = team;
    const sc = draft.scores && draft.scores[g.matchupKey];
    if (sc) {
      st.scores[g.matchupKey] = { ...st.scores[g.matchupKey], ...sc };
      fillScores(host, g.matchupKey, st.scores[g.matchupKey]);
    }
    // Cleared on this phone but not saved yet.
    const cleared = draft.cleared && draft.cleared.includes(g.matchupKey);
    if (cleared) {
      clearPick(st, g);
      (st.cleared = st.cleared || new Set()).add(g.matchupKey);
      fillScores(host, g.matchupKey, { teamA: "", teamB: "" });
    }
  });
  st.lock = draft.lock || null;
  if (draft.bracket) { st.picks.bracket = draft.bracket; st.picks.tiebreak = draft.tiebreak ?? null; }
  st.dirty = true;
}

// Saves every host with changes. Saving again overwrites that host's
// entry for the week.
async function saveAllHosts() {
  const week = weekNum();
  const toSave = HOSTS.filter(h => hostState[h] && hostState[h].dirty);
  if (!toSave.length) {
    setStatus("var(--success)", "Everything's already saved.");
    return;
  }
  const btn = document.getElementById("saveHostBtn");
  btn.disabled = true;
  setStatus("var(--text-muted)", "Saving...");

  const done = [], failed = [];
  for (const host of toSave) {
    const st = hostState[host];
    const picks = { ...st.picks, scores: st.scores, lock_matchup_key: isLockWeek(week) ? st.lock : null };
    // The database checks that this account may save host picks.
    try {
      const { error } = await supabaseClient.rpc("save_host_picks", { p_name: host, p_week: week, p_picks: picks });
      if (error) throw error;
      clearDraft(host);
      done.push(`${host} ${currentSchedule.filter(g => st.picks[g.matchupKey]).length}/${currentSchedule.length}`);
    } catch (err) {
      failed.push(`${host}: ${err.message}`);
    }
  }
  btn.disabled = false;
  if (failed.length) setStatus("var(--danger)", `Error. ${failed.join(" · ")}${done.length ? ` (Saved ${done.join(", ")})` : ""}`);
  else setStatus("var(--success)", `Saved ${weekName(week)}: ${done.join(", ")}`);
}

// Keep the Save bar right under the site menu, whatever height the menu
// ends up (the account line fills in after sign-in is checked).
function pinSaveBar() {
  const nav = document.querySelector(".site-nav");
  if (!nav) return setTimeout(pinSaveBar, 200);
  const fit = () => { document.getElementById("hpSaveBar").style.top = `${nav.offsetHeight}px`; };
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(nav);
}
pinSaveBar();

// Hosts move to the next week on the Monday after its last game ends
// (a day before the public leaderboard).
document.getElementById("weekSelect").innerHTML =
  WEEK_NUMS.map(w => `<option value="${w}">${weekName(w)}</option>`).join("");

(async () => {
  // Only site admins and host pickers (host-pickers.sql) can save.
  const account = await requireAccount();
  if (!account) return;
  let { data: isAdmin, error: checkError } = await supabaseClient.rpc("can_save_host_picks");
  if (checkError) ({ data: isAdmin } = await supabaseClient.rpc("is_site_admin"));
  const signOutLink = `<a href="#" onclick="signOut('hostpicks.html'); return false;">Sign out</a>`;
  document.getElementById("hostAccount").innerHTML = isAdmin
    ? `Saving as <strong>${account.name}</strong> · ${signOutLink}`
    : `<strong>${account.name}</strong> can't save host picks. ${signOutLink}`;
  document.getElementById("saveHostBtn").disabled = !isAdmin;

  const week = await determineActiveWeek(lastKickoff => nextDayStart(new Date(lastKickoff.getTime() + 4 * 60 * 60 * 1000), 1));
  document.getElementById("weekSelect").value = String(week);
  loadSchedule();
})();
