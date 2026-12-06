// nflindex.html's own code, moved out of the page. Loaded at the end of the
// page by siteScript() in load.js, after the shared files.

async function fetchEspnSchedule(week) {
  try {
    const { data } = await fetchEspnRaw(week);
    if (!data || !data.events || data.events.length === 0) return [];

    const games = [];
    data.events.forEach(ev => {
      // One malformed game is skipped instead of breaking the whole week.
      try {
        const comp = ev.competitions[0];
        const home = comp.competitors.find(c => c.homeAway === "home");
        const away = comp.competitors.find(c => c.homeAway === "away");
        const homeName = home.team.shortDisplayName || home.team.name || "";
        const awayName = away.team.shortDisplayName || away.team.name || "";

        const isFinal = comp.status && comp.status.type && comp.status.type.completed;
        const isLive = (comp.status && comp.status.type && comp.status.type.state) === "in";

        let winner = null;
        if (isFinal) {
          const winnerComp = comp.competitors.find(c => c.winner === true);
          if (winnerComp) winner = winnerComp.team.shortDisplayName || winnerComp.team.name || "";
        }

        const rawOdds = comp.odds && comp.odds[0]?.details ? comp.odds[0].details : "";
        const venue = venueText(comp);
        const scoreLine = `${away.team.abbreviation || awayName} ${away.score} - ${home.team.abbreviation || homeName} ${home.score}`;

        let time = "TBD";
        if (isFinal) {
          time = `Final: ${scoreLine}`;
        } else if (isLive) {
          time = `${comp.status.type.detail || `Period ${comp.status.period}`}: ${scoreLine}`;
        } else if (comp.date) {
          time = new Date(comp.date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
        }

        let kickoff = new Date(8640000000000000);
        if (comp.date) {
          const d = new Date(comp.date);
          if (!isNaN(d.getTime())) kickoff = d;
        }

        games.push({
          matchupKey: (ev.id !== undefined && ev.id !== null) ? String(ev.id) : buildMatchupKey(awayName, homeName),
          teamA: awayName,
          teamB: homeName,
          logoA: nflTeamLogo(away.team),
          logoB: nflTeamLogo(home.team),
          // The two logos for the picks cards' grid (common.js pickGridHtml).
          matchupLabel: nflMatchupLabel(away.team, awayName, home.team, homeName),
          teamIdA: String(away.team.id || ""),
          teamIdB: String(home.team.id || ""),
          eventId: ev.id !== undefined && ev.id !== null ? String(ev.id) : "",
          kickoff,
          rawOdds,
          detail: isFinal ? "" : isLive ? venue : `${time} | ${rawOdds || "Line: TBD"} | ${venue}`,
          // In progress: the clock and quarter ("12:36 - 2nd").
          liveStatus: isLive ? (comp.status.type.shortDetail || comp.status.type.detail || `Q${comp.status.period}`) : "",
          winner,
          isLive,
          isFinal,
          scoreA: away.score,
          scoreB: home.score
        });
      } catch (gameErr) {
        console.error(`Skipping one malformed game in week ${week}:`, gameErr, ev);
      }
    });

    return storeWeek(week, games);
  } catch (e) {
    console.error("ESPN schedule error:", e);
    return [];
  }
}

// The favorite named in the betting line ("DAL -3.5"), or null.
function getFavoredTeam(game) {
  const rawOdds = game.rawOdds || "";
  if (!rawOdds || /even|pk/i.test(rawOdds)) return null;
  const match = rawOdds.match(/([A-Za-z\s.]+)\s+([+-]?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const favNorm = normalizeTeam(match[1].trim());
  const aNorm = normalizeTeam(game.teamA);
  const bNorm = normalizeTeam(game.teamB);
  if (favNorm === aNorm || aNorm.includes(favNorm) || favNorm.includes(aNorm)) return game.teamA;
  if (favNorm === bNorm || bNorm.includes(favNorm) || favNorm.includes(bNorm)) return game.teamB;
  return null;
}

function computeSeasonTotals() {
  const totals = {};
  let anyDecidedGames = false;

  allWeekRows.forEach(row => {
    const score = gradePicks(row.picks, row.week_number);
    if (score.correct > 0 || score.incorrect > 0) anyDecidedGames = true;
    if (!totals[row.user_name]) totals[row.user_name] = { user_name: row.user_name, correct: 0, incorrect: 0 };
    totals[row.user_name].correct += score.correct;
    totals[row.user_name].incorrect += score.incorrect;
  });

  renderPodium(Object.values(totals), anyDecidedGames, { namesOpen: false, noun: "players" });
}

async function switchWeek(weekNum) {
  activeWeek = weekNum;

  const dropdown = document.getElementById("mainWeekSelect");
  if (dropdown) dropdown.value = weekNum;

  document.getElementById("weekScheduleTitle").textContent = `Week ${weekNum} Schedule`;
  document.getElementById("weekPicksTitle").textContent = `Week ${weekNum} Picks`;

  updateSubmitButton(weekNum, "nflmakepicks.html");

  await renderActiveWeek();
}

const DAY_GROUP_COLORS = {
  0: "#4d93a3",
  1: "#b8748f",
  2: "#94a3b8",
  3: "#94a3b8",
  4: "#8c7cc4",
  5: "#5586b3",
  6: "#5c9973"
};
const DAY_NAMES = ["Sunday", "MNF", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const hasRealKickoff = g => g.kickoff && g.kickoff.getFullYear() < 9999;
const localDateKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

// Divider info when game idx is the first of its calendar day, else null.
function dayDivider(games, idx) {
  const g = games[idx];
  if (!hasRealKickoff(g)) return null;
  const prev = games[idx - 1];
  if (prev && hasRealKickoff(prev) && localDateKey(prev.kickoff) === localDateKey(g.kickoff)) return null;
  const dayNum = g.kickoff.getDay();
  return {
    color: DAY_GROUP_COLORS[dayNum],
    label: DAY_NAMES[dayNum],
    dateStr: g.kickoff.toLocaleDateString([], { month: "numeric", day: "numeric" })
  };
}

// Once the account loads (common.js), show their team.
function onAccountReady() { renderMyTeam(); renderNflYourSeason(); }

// ---- Your Season (renderYourSeason, in common.js) ----
function computePathsToFirst(games) {
  const season = {};
  allWeekRows.forEach(row => {
    const s = gradePicks(row.picks, row.week_number);
    if (!season[row.user_name]) season[row.user_name] = { name: row.user_name, correct: 0, incorrect: 0 };
    season[row.user_name].correct += s.correct;
    season[row.user_name].incorrect += s.incorrect;
  });
  const weekPicksFor = (name) => {
    const rows = allWeekRows.filter(r => r.week_number === activeWeek && r.user_name === name);
    return rows.length ? parseUserPicks(rows[rows.length - 1].picks) : null;
  };
  return pathsAmong(Object.values(season), weekPicksFor, games, () => YOU);
}

function computeSeasonBreakdowns() {
  const byName = {};
  allWeekRows.forEach(row => { (byName[row.user_name] || (byName[row.user_name] = [])).push(row); });
  return Object.fromEntries(Object.entries(byName).map(([name, rows]) => [name, breakdownOf(rows)]));
}

function renderNflYourSeason() {
  if (!allWeekRows.length) return;
  renderYourSeason(computePathsToFirst(weekSchedules[activeWeek] || []), computeSeasonBreakdowns());
}

// A team's logo that opens its schedule when tapped (nfl-details.js).
function nflMatchupLabel(away, awayName, home, homeName) {
  const cell = (t, name) => {
    const logo = teamLogoFrom(t);
    return `<span class="matchup-logo-wrap" data-team="${escapeHtml(normalizeTeam(name))}">${logo
      ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(name)}" title="${escapeHtml(name)}" class="matchup-team-logo" data-fixed-size>`
      : `<span class="pg-note">${escapeHtml(name)}</span>`}</span>`;
  };
  return `<span class="matchup-logo-row">${cell(away, awayName)}<span class="matchup-at-symbol">@</span>${cell(home, homeName)}</span>`;
}

function nflTeamLogo(team) {
  const img = nflLogoHtml(team);
  if (!img || !team || !team.id) return img;
  const name = escapeHtml(team.shortDisplayName || team.name || "");
  return `<span class="team-logo-btn" role="button" tabindex="0" title="${name} schedule" data-team-id="${escapeHtml(String(team.id))}" data-team-name="${name}" data-team-logo="${escapeHtml(teamLogoFrom(team))}">${img}</span>`;
}

// Team schedules highlight the week being shown; byes come from ESPN's
// week numbers.
scheduleOptions.currentWeek = () => activeWeek;

// "Details" opens the game details under the game.
function toggleInlineDetails(btn, eventId) {
  const row = btn.closest(".schedule-row");
  const open = row.querySelector(".inline-details-row");
  if (open) {
    open.remove();
    row.classList.remove("details-open");
    btn.innerHTML = "Details &#9662;";
    return;
  }
  const box = document.createElement("div");
  box.className = "inline-details-row";
  box.innerHTML = `<div class="inline-details"></div>
    <button type="button" class="details-link inline-details-close">Hide Details &#9652;</button>`;
  box.querySelector(".inline-details-close").onclick = () => {
    toggleInlineDetails(btn, eventId);
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  row.appendChild(box);
  row.classList.add("details-open");
  btn.innerHTML = "Hide &#9652;";
  renderGameDetails(box.querySelector(".inline-details"), eventId);
}

async function renderByes(games) {
  const box = document.getElementById("byeBox");
  if (!box) return;
  const week = activeWeek;
  const teams = await nflByeTeams(week, games);
  if (week !== activeWeek) return;
  if (!teams.length) { box.innerHTML = ""; box.style.display = "none"; return; }
  box.innerHTML = `
    <span class="bye-label">On A Bye:<small>Tap for schedule</small></span>
    <span class="bye-logos">${teams.map(t => `<span class="team-logo-btn" role="button" tabindex="0" title="${escapeHtml(t.name)}" data-team-id="${escapeHtml(t.id)}" data-team-name="${escapeHtml(t.name)}" data-team-logo="${escapeHtml(t.logo)}">${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="${escapeHtml(t.name)}" class="nfl-logo" onerror="this.style.display='none'">` : escapeHtml(t.name)}</span>`).join("")}</span>`;
  box.style.display = "flex";
}

function renderSchedule(games) {
  const container = document.getElementById("scheduleList");
  if (!container) return;

  if (games.length === 0) {
    container.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:1.5rem 0;">No scheduled games found for this week yet.</div>`;
    return;
  }

  const liveMap = liveGames[activeWeek] || {};

  container.innerHTML = games.map((g, idx) => {
    const isLive = liveMap[g.matchupKey] || liveMap[g.id];
    const winner = winnerOf(activeWeek, g);
    const divider = dayDivider(games, idx);

    return `
      ${divider ? `<div class="day-divider">${divider.label} ${divider.dateStr}</div>` : ''}
      <div class="schedule-row ${isLive ? 'live-row' : ''}" data-teams="${[g.teamA, g.teamB].map(normalizeTeam).join("|")}">
        <div>
          ${g.isLive && !g.isFinal ? liveScoreHtml(g) : g.isFinal ? `
            <div class="final-label">Final</div>
            <div class="final-matchup">
              <div class="final-side ${winner && normalizeTeam(winner) === normalizeTeam(g.teamA) ? "won" : ""}">
                <div class="schedule-matchup nfl-matchup">${g.logoA}${g.teamA}</div>
                <div class="final-score">${g.scoreA}</div>
              </div>
              <span class="nfl-vs">@</span>
              <div class="final-side ${winner && normalizeTeam(winner) === normalizeTeam(g.teamB) ? "won" : ""}">
                <div class="schedule-matchup nfl-matchup">${g.logoB}${g.teamB}</div>
                <div class="final-score">${g.scoreB}</div>
              </div>
            </div>`
          : `<div class="schedule-matchup nfl-matchup">${g.logoA}${g.teamA} <span class="nfl-vs">@</span> ${g.logoB}${g.teamB}</div>`}
          ${g.detail ? `<span class="schedule-detail">${g.detail}</span>` : ''}
          ${g.eventId ? `<button type="button" class="details-link" onclick="toggleInlineDetails(this, '${g.eventId}')">Details &#9662;</button>` : ""}
        </div>
        ${winner && !g.isFinal ? `<div class="schedule-winner">${winner}</div>` : ''}
      </div>
    `;
  }).join("");
  renderByes(games);
  preloadDetails();
}

// A game in progress: LIVE with the clock and quarter, then each team's
// score big under it, the leader's bright.
function liveScoreHtml(g) {
  const a = parseInt(g.scoreA, 10) || 0, b = parseInt(g.scoreB, 10) || 0;
  return `
    <div class="live-label"><span class="live-dot"></span>Live &middot; ${escapeHtml(g.liveStatus)}</div>
    <div class="final-matchup live-matchup">
      <div class="final-side ${a >= b ? "won" : ""}">
        <div class="schedule-matchup nfl-matchup">${g.logoA}${g.teamA}</div>
        <div class="final-score">${a}</div>
      </div>
      <span class="nfl-vs">@</span>
      <div class="final-side ${b >= a ? "won" : ""}">
        <div class="schedule-matchup nfl-matchup">${g.logoB}${g.teamB}</div>
        <div class="final-score">${b}</div>
      </div>
    </div>`;
}

// The stat cards above the weekly picks list.
function renderWeekStats(rows, games) {
  if (rows.length === 0 || games.length === 0) {
    setText("statChalkSweep", "--");
    setText("statChalkSweepDesc", "Favorites Only");
    setText("statTopUpsetPre", "Popular Upset");
    setText("statTopUpset", "--");
    setText("statTopUpsetDesc", "No Upsets Picked");
    setText("statLock", "--");
    setText("statLockDesc", "100% Consensus");
    setText("statPeoplesLock", "--");
    setText("statPeoplesLockDesc", "No Locks Placed");
    setText("statLockAccuracy", "--");
    setText("statLockAccuracyDesc", "No Locks Placed");
    return;
  }

  let chalkCount = 0;
  const upsetTracker = {};
  const lockCounts = {};
  let totalLocksPlaced = 0, locksWon = 0, locksLost = 0, locksPending = 0;

  rows.forEach(c => {
    const picks = parseUserPicks(c.picks);
    let pickedUnderdog = false;
    let answeredCount = 0;

    games.forEach(g => {
      const pick = getMatchedUserPick(picks, g);
      if (!pick) return;
      answeredCount++;

      const favTeam = getFavoredTeam(g);
      if (favTeam) {
        const dogTeam = (normalizeTeam(favTeam) === normalizeTeam(g.teamA)) ? g.teamB : g.teamA;
        if (normalizeTeam(pick) === normalizeTeam(dogTeam)) {
          pickedUnderdog = true;
          if (!upsetTracker[dogTeam]) upsetTracker[dogTeam] = { count: 0, opponent: favTeam };
          upsetTracker[dogTeam].count += 1;
        }
      }

      if (isLockMatch(picks, g)) {
        totalLocksPlaced++;
        lockCounts[pick] = (lockCounts[pick] || 0) + 1;
        const winner = winnerOf(activeWeek, g);
        if (!winner) locksPending++;
        else if (normalizeTeam(pick) === normalizeTeam(winner)) locksWon++;
        else locksLost++;
      }
    });

    // "Chalk only" means every game picked and every pick a favorite.
    if (!pickedUnderdog && answeredCount === games.length) chalkCount++;
  });

  setText("statChalkSweep", `${chalkCount} / ${rows.length}`);
  setText("statChalkSweepDesc", `${Math.round((chalkCount / rows.length) * 100) || 0}% Picked All Favorites`);

  let topUpsetTeam = "--", maxUpsetVotes = 0, topUpsetOpponent = "";
  Object.entries(upsetTracker).forEach(([team, data]) => {
    if (data.count > maxUpsetVotes) {
      maxUpsetVotes = data.count;
      topUpsetTeam = team;
      topUpsetOpponent = data.opponent;
    }
  });
  if (maxUpsetVotes > 0) {
    setText("statTopUpsetPre", `${maxUpsetVotes} Picked`);
    setText("statTopUpset", topUpsetTeam);
    setText("statTopUpsetDesc", `to upset ${topUpsetOpponent}`);
  } else {
    setText("statTopUpsetPre", "Popular Upset");
    setText("statTopUpset", "--");
    setText("statTopUpsetDesc", "No Upsets Picked");
  }

  // Most-picked team of the week.
  let topConsensusTeam = "--", maxConsensusVotes = 0;
  games.forEach(g => {
    [g.teamA, g.teamB].forEach(team => {
      const count = rows.filter(c => {
        const userPick = getMatchedUserPick(parseUserPicks(c.picks), g);
        return userPick && normalizeTeam(userPick) === normalizeTeam(team);
      }).length;
      if (count > maxConsensusVotes) {
        maxConsensusVotes = count;
        topConsensusTeam = team;
      }
    });
  });
  setText("statLock", topConsensusTeam);
  setText("statLockDesc", `${Math.min(Math.round((maxConsensusVotes / rows.length) * 100) || 0, 100)}% Consensus`);

  let topLockedTeam = "--", maxLocks = 0;
  Object.entries(lockCounts).forEach(([team, count]) => {
    if (count > maxLocks) {
      maxLocks = count;
      topLockedTeam = team;
    }
  });
  setText("statPeoplesLock", topLockedTeam);
  setText("statPeoplesLockDesc", totalLocksPlaced > 0 ? `${maxLocks} Locks (${Math.round((maxLocks / totalLocksPlaced) * 100)}%)` : "No Locks Placed");

  const decidedLocks = locksWon + locksLost;
  if (decidedLocks > 0) {
    setText("statLockAccuracy", `${Math.round((locksWon / decidedLocks) * 100)}%`);
    setText("statLockAccuracyDesc", `${locksWon}-${locksLost}, ${locksPending} pending`);
  } else {
    setText("statLockAccuracy", totalLocksPlaced > 0 ? `${totalLocksPlaced} Locked` : "--");
    setText("statLockAccuracyDesc", totalLocksPlaced > 0 ? "Awaiting Results" : "No Locks Placed");
  }
}

async function renderActiveWeek() {
  if (!weekSchedules[activeWeek] || weekSchedules[activeWeek].length === 0) {
    await fetchEspnSchedule(activeWeek);
  }

  const games = weekSchedules[activeWeek] || [];
  renderSchedule(games);
  renderMyTeam();

  const rows = allWeekRows.filter(r => r.week_number === activeWeek);
  setText("entryPill", `${rows.length} Entries`);
  renderWeekStats(rows, games);

  // Weekly list: correct picks, then Lock of the Week hits, then name.
  // Everyone on the same number of wins shares a rank, with no gaps.
  rows.forEach(c => c.score = gradePicks(c.picks, activeWeek));
  rows.sort((a, b) =>
    (b.score.correct - a.score.correct) ||
    (b.score.lockCorrect - a.score.lockCorrect) ||
    a.user_name.localeCompare(b.user_name));

  assignWeeklyRanks(rows);

  const listContainer = document.getElementById("cousinsList");
  listContainer.innerHTML = rows.length === 0
    ? `<div style="color: var(--text-muted); font-size: 0.85rem; text-align: center; padding: 1.5rem 0;">No picks submitted for Week ${activeWeek} yet.</div>`
    : "";

  rows.forEach(c => {
    const item = document.createElement("div");
    item.className = "cousin-item";
    item.dataset.name = c.user_name;
    const picks = parseUserPicks(c.picks);
    const hitLotw = c.score.lockCorrect > 0;

    item.innerHTML = `
      <div class="cousin-header" onclick="this.nextElementSibling.classList.toggle('open')">
        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.25rem;">
          ${c.rank === "-" ? "" : `<span class="rank-badge ${c.rankClass}">#${c.rank}</span>`}${podiumLogoHtml(c.user_name)}
          <span style="font-weight: 700; color: var(--text-main); font-size: 0.95rem;">${c.user_name}</span>
          ${hitLotw ? `<span class="lotw-hit-badge" style="font-size: 0.58rem; padding: 0.05rem 0.25rem;">LOTW <span class="lotw-check">✓</span></span>` : ''}
          ${lockTakeFlag(c.user_name)}
          <span style="font-size: 0.8rem; font-weight: 700; color: var(--accent-gold); margin-left: 0.4rem;">${c.score.correct}-${c.score.incorrect}</span>
        </div>
        <span style="color: var(--accent-gold); font-weight: bold;">+</span>
      </div>
      <div class="cousin-picks-body">
        ${cardBadgesHtml(c.user_name)}
        ${pickGridHtml(c.user_name, picks, games, true, new Set(), games.find(g => isLockMatch(picks, g)) || null)}
      </div>
    `;
    listContainer.appendChild(item);
  });
  renderLockTakes(games, rows);
  renderNflYourSeason();
  pinMyCard();

  computeSeasonTotals();
}

function toggleTierExpand(gridId) {
  const grid = document.getElementById(gridId);
  if (grid) grid.classList.toggle("open");
}

// The current week runs until the Tuesday after its last game.
startLeaderboard(lastKickoff => nextDayStart(lastKickoff, 2));
renderDivisionStandings();

// ---- Playoff Picture ----
// ESPN's standings, seeded with the NFL's tiebreakers: the 4 division leaders,
// then the 3 wild cards, both conferences side by side. Read fresh every time
// it opens.
const PLAYOFF_URLS = [
  `https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season=${SEASON.football}`,
  `https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings?season=${SEASON.football}`
];
const PLAYOFF_CLINCH = { z: "Bye", y: "Division", x: "Clinched", "*": "Top seed" };
// Team colors for the bars, by ESPN's abbreviation.
const NFL_COLORS = {
  ARI: "97233f", ATL: "a71930", BAL: "241773", BUF: "00338d", CAR: "0085ca", CHI: "0b162a",
  CIN: "fb4f14", CLE: "311d00", DAL: "003594", DEN: "fb4f14", DET: "0076b6", GB: "203731",
  HOU: "03202f", IND: "002c5f", JAX: "006778", KC: "e31837", LV: "000000", LAC: "0080c6",
  LAR: "003594", MIA: "008e97", MIN: "4f2683", NE: "002244", NO: "9f8958", NYG: "0b2265",
  NYJ: "125740", PHI: "004c54", PIT: "000000", SF: "aa0000", SEA: "002244", TB: "d50a0a",
  TEN: "0c2340", WSH: "5a1414"
};

async function playoffJson(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

function playoffSeeds(conf) {
  const stat = (e, name) => (e.stats || []).find(s => s.name === name || s.type === name) || {};
  const rows = ((conf.standings && conf.standings.entries) || []).map(e => {
    const w = Number(stat(e, "wins").value) || 0, l = Number(stat(e, "losses").value) || 0, t = Number(stat(e, "ties").value) || 0;
    const total = stat(e, "total").summary || stat(e, "overall").summary || stat(e, "overall").displayValue;
    return {
      team: e.team || {},
      seed: Number(stat(e, "playoffSeed").value) || 0,
      record: total || `${w}-${l}${t ? `-${t}` : ""}`,
      clinch: (stat(e, "clincher").displayValue || "").toLowerCase()
    };
  });
  const seeded = rows.filter(r => r.seed >= 1 && r.seed <= 7).sort((a, b) => a.seed - b.seed);
  return seeded.length === 7 ? seeded : null;
}

function playoffRow(r) {
  const t = r.team;
  const abbr = (t.abbreviation || "").toUpperCase();
  const logo = (t.logos && t.logos[0] && t.logos[0].href) || `https://a.espncdn.com/i/teamlogos/nfl/500/${encodeURIComponent(abbr.toLowerCase())}.png`;
  const color = NFL_COLORS[abbr] ? `#${NFL_COLORS[abbr]}` : "#334155";
  const name = t.shortDisplayName || t.name || t.displayName || abbr;
  const tag = PLAYOFF_CLINCH[r.clinch] ? `<span class="pp-clinch">${PLAYOFF_CLINCH[r.clinch]}</span>` : "";
  return `
    <div class="pp-row" style="--pp-color:${color}">
      <img class="pp-logo" src="${escapeHtml(logo)}" alt="" data-fixed-size>
      <span class="pp-seed">${r.seed}</span>
      <span class="pp-name${name.length >= 9 ? " pp-long" : ""}">${escapeHtml(name)}${tag}</span>
      <span class="pp-record">${escapeHtml(r.record)}</span>
    </div>`;
}

async function openPlayoffPicture() {
  let overlay = document.getElementById("playoffOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "playoffOverlay";
    overlay.className = "team-sched-overlay";
    overlay.addEventListener("click", e => { if (e.target === overlay) closePlayoffPicture(); });
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = `
    <div class="team-sched-modal pp-modal" role="dialog" aria-modal="true" aria-labelledby="ppTitle">
      <div class="team-sched-header">
        <div class="team-sched-title" id="ppTitle">Playoff Picture</div>
        <button type="button" class="team-sched-close" onclick="closePlayoffPicture()" aria-label="Close">&times;</button>
      </div>
      <div class="pp-body" id="ppBody"><div class="signin-note">Loading standings...</div></div>
    </div>`;
  overlay.style.display = "flex";

  const data = await playoffJson(PLAYOFF_URLS);
  const body = document.getElementById("ppBody");
  if (!body) return;
  const confs = {};
  ((data && data.children) || []).forEach(c => {
    const key = c.abbreviation || (/american/i.test(c.name || "") ? "AFC" : /national/i.test(c.name || "") ? "NFC" : "");
    const seeds = playoffSeeds(c);
    if (key && seeds) confs[key] = seeds;
  });
  if (!confs.AFC && !confs.NFC) {
    body.innerHTML = `<div class="signin-note">Couldn't load the playoff picture right now. Try again in a minute.</div>`;
    return;
  }
  body.innerHTML = `<div class="pp-grid">${["AFC", "NFC"].map(key => `
    <div class="pp-conf">
      <div class="pp-conf-name">${key}</div>
      ${confs[key] ? `
        ${confs[key].slice(0, 4).map(playoffRow).join("")}
        <div class="pp-divider"><span>Wild Card</span></div>
        ${confs[key].slice(4).map(playoffRow).join("")}`
      : `<div class="signin-note">Couldn't load the ${key} right now.</div>`}
    </div>`).join("")}</div>
    <div class="pp-note">Seeds from ESPN, with the NFL's tiebreakers. Updates as games finish.</div>`;
}

function closePlayoffPicture() {
  const overlay = document.getElementById("playoffOverlay");
  if (overlay) overlay.style.display = "none";
}

document.addEventListener("keydown", e => { if (e.key === "Escape") closePlayoffPicture(); });
