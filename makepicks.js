// makepicks.html's own code, moved out of the page. Loaded at the end of the
// page by siteScript() in load.js, after the shared files.

const targetWeek = parseInt(new URLSearchParams(window.location.search).get("week"), 10) || 1;
// Where saving picks returns to (submitBallot in common.js).
const LEADERBOARD_PAGE = "index.html";

let currentSchedule = [];
let userSelections = {};
let currentLockMatchupKey = null;
let lockFrozenKey = null;   // a saved Lock whose game has started
let knownNames = [];

// Team schedules highlight the week being picked.
scheduleOptions.currentWeek = () => targetWeek;

async function fetchEspnSchedule(week) {
  try {
    const { data } = await fetchEspnRaw(week);
    if (!data || !data.events || data.events.length === 0) return [];
    rememberEvents(data.events);

    const games = data.events.map(ev => {
      const comp = ev.competitions[0];
      const home = comp.competitors.find(c => c.homeAway === "home");
      const away = comp.competitors.find(c => c.homeAway === "away");
      const homeName = cleanTeamName(home.team.shortDisplayName || home.team.name);
      const awayName = cleanTeamName(away.team.shortDisplayName || away.team.name);

      // teamA is always the SEC team (home if both are). Matchup keys and
      // saved picks use this order; the screen shows real Away @ Home.
      const [a, b] = isSecTeam(homeName) ? [home, away] : [away, home];
      const nameOf = c => c === home ? homeName : awayName;
      const rankOf = c => { const r = c && c.curatedRank && parseInt(c.curatedRank.current, 10); return (r >= 1 && r <= 25) ? r : null; };
      const idOf = c => (c && c.team && c.team.id) ? String(c.team.id) : null;

      const odds = comp.odds && comp.odds[0]?.details ? comp.odds[0].details : "Line: TBD";
      const venue = venueText(comp);

      let time = "TBD";
      let kickoff = new Date(8640000000000000);
      if (comp.date) {
        const d = new Date(comp.date);
        if (!isNaN(d.getTime())) kickoff = d;
        time = d.toLocaleDateString([], { month: "numeric", day: "numeric" }) + " " +
               d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
      }

      // A game locks once it has started, not just when it's over.
      const type = comp.status && comp.status.type;
      // Also once it's 3 minutes past the scheduled kickoff, even if ESPN
      // hasn't marked it started yet; later picks wouldn't count.
      const isFinal = !!((type && type.completed) || (type && type.state === "in") || (type && type.state === "post")) ||
        pastPickCutoff(kickoff);

      const teamA = nameOf(a), teamB = nameOf(b);
      return {
        matchupKey: (ev.id !== undefined && ev.id !== null) ? String(ev.id) : buildMatchupKey(teamA, teamB),
        teamA,
        teamB,
        teamARecord: buildRecordText(a),
        teamBRecord: buildRecordText(b),
        teamALogo: teamLogoFrom(a.team),
        teamBLogo: teamLogoFrom(b.team),
        teamARank: rankOf(a),
        teamBRank: rankOf(b),
        teamAId: idOf(a),
        teamBId: idOf(b),
        homeName,
        awayName: nameOf(away),
        eventId: (ev.id !== undefined && ev.id !== null) ? String(ev.id) : null,
        kickoff,
        detail: [time, odds, tvNetwork(comp), venue, weatherNote(ev, comp)].filter(Boolean).join(" | "),
        playedDetail: `Kickoff: ${time} | ${venue}`,
        isFinal
      };
    });

    games.sort((x, y) => x.kickoff - y.kickoff);
    games.forEach((g, idx) => { g.id = idx + 1; });
    return games;
  } catch (e) {
    console.error("ESPN auto-fetch error:", e);
    return [];
  }
}

async function initForm() {
  document.getElementById("pageHeading").textContent = `${weekLabel(targetWeek).toUpperCase()} PICKS`;
  document.getElementById("pageSubHeading").textContent = `Make your selections for ${weekLabel(targetWeek)}`;

  // Picks go in under the signed-in account's name.
  const account = await requireAccount();
  if (!account) return;
  showAccountName(account);

  currentSchedule = await fetchEspnSchedule(targetWeek);
  // Postseason: the Playoff games come from the bracket (filled out here in
  // the Round 1 week), so only the bowls are left to pick.
  if (targetWeek > RW) await setupBracket(account);
  renderForm();
  // Already entered: show those picks so they can be changed.
  const saved = await loadMyEntry(targetWeek, currentSchedule, account.name);
  if (saved) {
    lockFrozenKey = saved.lockStarted ? saved.lockKey : null;
    applySavedPicks(saved, currentSchedule, chooseTeam, toggleUserLock);
  }
  setupLockNote(account);
  setupNextWeek();
  preloadDetails(currentSchedule.map(g => g.eventId));
  // The SEC Championship and bowls are a few games: details start open
  // (not under the bracket, which is long enough).
  if (targetWeek >= RW && bracket.mode !== "edit") setAllCardDetails(true);
  startLockCountdown();
}

function renderForm() {
  const container = document.getElementById("gamesList");
  const tbd = hasTbdGame(currentSchedule);
  // A bracket and nothing else to pick this week.
  if (bracket.mode === "view" && !currentSchedule.some(g => !g.isFinal && !pastPickCutoff(g.kickoff))) {
    container.innerHTML = `<div class="bc-nothing">You already filled out your bracket. Nothing to pick this week.
      <a class="btn-submit" href="${LEADERBOARD_PAGE}">Back to the Leaderboard</a></div>`;
    const submit = document.getElementById("submitBtn");
    if (submit) submit.style.display = "none";
    return;
  }
  if (bracket.mode === "edit" && currentSchedule.length === 0) {
    container.innerHTML = "";
    return;
  }
  if (bracket.mode === "weekly" && currentSchedule.length === 0) {
    container.innerHTML = `<div class="bc-nothing">Nothing to pick yet. Check back once the matchups are set.</div>`;
    const submit = document.getElementById("submitBtn");
    if (submit) submit.style.display = "none";
    return;
  }
  if (currentSchedule.length === 0 || tbd) {
    container.innerHTML = `<div style="text-align:center; color: var(--danger); padding: 1.5rem 0;">${tbd
      ? `The ${weekName(targetWeek)} matchups aren't set yet. Picks open once every team is known.`
      : `No scheduled games found for ${weekName(targetWeek)} yet.`}</div>`;
    const submit = document.getElementById("submitBtn");
    if (submit) submit.style.display = "none";
    return;
  }

  container.innerHTML = "";
  currentSchedule.forEach(g => {
    const card = document.createElement("div");
    card.id = `card_${g.matchupKey}`;
    // Real "Away @ Home" order on screen; ids and saved picks stay A/B.
    const aIsHome = normalizeTeam(g.teamA) === normalizeTeam(g.homeName);
    const awayHome = (htmlA, htmlB) => aIsHome ? [htmlB, htmlA] : [htmlA, htmlB];

    if (g.isFinal) {
      card.className = "game-card is-final-locked";
      const finalLogo = (name, logo, rank) => logo
        ? buildLogoHtml(logo, rank)
        : `<span class="final-team-fallback">${shortenPickDisplay(name)}</span>`;
      const [left, right] = awayHome(finalLogo(g.teamA, g.teamALogo, g.teamARank), finalLogo(g.teamB, g.teamBLogo, g.teamBRank));
      card.innerHTML = `
        <div class="game-header-row">
          <span class="game-title"><strong>Game ${g.id}</strong></span>
        </div>
        <div class="final-logo-row">
          ${left}
          <span class="pick-grid-at">@</span>
          ${right}
        </div>
        <div class="game-final-message">This game is in progress or finished so picking it is locked.</div>
        ${g.playedDetail ? `<span class="game-detail">${g.playedDetail}</span>` : ""}
        ${detailsLink(g)}
      `;
    } else {
      card.className = "game-card";
      const pickBtn = (side, team, logo, rank, record) =>
        `<button type="button" class="btn-pick" id="btn_${g.matchupKey}_${side}" data-team="${escapeHtml(team)}" onclick="chooseTeam('${g.matchupKey}', this.dataset.team)">${buildLogoHtml(logo, rank)}<span class="btn-pick-name">${shortenPickDisplay(team)}</span>${record ? `<span class="btn-pick-record">${record}</span>` : ""}</button>`;
      const [left, right] = awayHome(
        pickBtn("A", g.teamA, g.teamALogo, g.teamARank, g.teamARecord),
        pickBtn("B", g.teamB, g.teamBLogo, g.teamBRank, g.teamBRecord)
      );
      card.innerHTML = `
        <div class="game-header-row">
          <span class="game-title"><strong>Game ${g.id}</strong></span>
          ${isLockWeek(targetWeek) ? `
            <button type="button" class="btn-lock-toggle" id="lock_btn_${g.matchupKey}" onclick="toggleUserLock('${g.matchupKey}')">Lock Of\nThe Week</button>
          ` : ""}
        </div>
        <div class="pick-grid">
          ${left}
          <span class="pick-grid-at">@</span>
          ${right}
        </div>
        ${g.detail ? `<span class="game-detail">${g.detail}</span>` : ""}
        ${detailsLink(g)}
      `;
    }
    container.appendChild(card);
  });
}

// ---- Postseason: on to next week's bowls ----
// The bowls run over several weeks. When next week has games this player
// still picks (bowls, and Playoff games if they go week by week), a note
// above the button says so, the button reads "Save & Go to Week 16", and
// saving takes them there (afterSave, used by submitBallot in common.js).
let nextWeekStop = null;
function afterSave() { return nextWeekStop; }

async function setupNextWeek() {
  // Run again when they switch bracket / week by week: start over.
  document.querySelectorAll(".next-week-note, .next-week-go").forEach(el => el.remove());
  const submitBtn = document.getElementById("submitBtn");
  if (submitBtn && nextWeekStop && submitBtn.dataset.baseLabel) {
    submitBtn.dataset.label = submitBtn.dataset.baseLabel;
    submitBtn.textContent = submitBtn.dataset.label;
  }
  nextWeekStop = null;
  const next = targetWeek + 1;
  if (targetWeek < RW || !WEEK_LONG_NAMES[next]) return;
  const games = await fetchEspnSchedule(next);
  const bracketed = bracket.mode === "edit" || bracket.mode === "view";
  const cfp = new Set(cfpGames.map(g => String(g.eventId)));
  const toPick = games.filter(g => !g.isFinal && !isTbdTeam(g.teamA) && !isTbdTeam(g.teamB) && !(bracketed && cfp.has(String(g.eventId))));
  if (!toPick.length) return;
  const n = toPick.length;
  nextWeekStop = { url: `makepicks.html?week=${next}`, title: weekLabel(next) };
  const carry = bracketed ? " Your bracket picks carry over on their own." : "";
  const note = `<div class="next-week-note">&#128197; <strong>${escapeHtml(weekLabel(next))}</strong> has ${n} more game${n === 1 ? "" : "s"} to pick. After you save, you'll go straight there.${carry}</div>`;
  const submit = document.getElementById("submitBtn");
  if (submit && submit.style.display !== "none") {
    submit.insertAdjacentHTML("beforebegin", note);
    submit.dataset.baseLabel = submit.dataset.label || submit.textContent;
    submit.dataset.label = `Save & Go to Week ${next} \u2192`;
    submit.textContent = submit.dataset.label;
    // "...and tap Update Picks" under it: name the button it really has.
    const status = document.getElementById("statusAlert");
    if (status) status.textContent = status.textContent.replace("tap Update Picks", `tap Save & Go to Week ${next}`);
  } else {
    // Nothing to pick this week (bracket's in): just the way there.
    const nothing = document.querySelector(".bc-nothing");
    if (nothing) nothing.insertAdjacentHTML("beforeend", `<a class="btn-submit next-week-go" href="${nextWeekStop.url}">Pick Week ${next}'s games &rarr;</a>`);
  }
}

// "Details +" opens the game's details right inside its card, so picks
// stay tappable while reading. Filled in the first time it's opened.
function detailsLink(g) {
  if (!g.eventId) return "";
  return `<button type="button" class="details-link" data-event-id="${g.eventId}" onclick="toggleCardDetails(this)">Details +</button><div class="card-details" style="display: none;"></div>`;
}

function chooseTeam(matchupKey, team) {
  userSelections[matchupKey] = team;
  markPick(matchupKey, btnA => btnA.dataset.team === team);
}

function toggleUserLock(matchupKey) {
  if (lockFrozenKey) return;
  if (!isLockWeek(targetWeek)) return;
  currentLockMatchupKey = (currentLockMatchupKey === matchupKey) ? null : matchupKey;
  refreshLockButtons(currentSchedule, currentLockMatchupKey, "Lock Of\nThe Week");
}

// ---- The CFP bracket (Bowls & CFP Round 1 week, and the rounds after) ----
// mode "edit": filling it out, until the first Round 1 kickoff.
// mode "weekly": they chose not to (Round 1 week), so the Playoff games are
//   game cards like any week.
// mode "view": it's locked in; its picks cover this week's Playoff games.
// mode null: no bracket (they skipped it), so Playoff games are picked weekly.
const bracket = { mode: null, field: null, picks: {}, tiebreak: null, all: [], cfpIds: new Set(), waiting: 0 };

async function setupBracket(account) {
  const cfpIds = new Set(cfpGames.map(g => g.eventId));
  const { data } = await supabaseClient.from(PICKS_TABLE).select("*")
    .eq("season", noteSeason()).eq("week_number", RW + 1).ilike("user_name", account.name);
  const mine = bracketFromRows(data || []);
  const field = await loadBracketField(mine ? [{ picks: { bracket: mine.bracket } }] : []);
  if (!field) return;
  bracket.field = field;
  if (targetWeek === RW + 1 && bracketOpen()) {
    // Their saved choice: a bracket, or week by week (saved without one).
    bracket.mode = mine || !(data || []).length ? "edit" : "weekly";
    if (mine) { bracket.picks = bracketTidy({ ...mine.bracket }, field); bracket.tiebreak = mine.tiebreak; }
    bracket.all = currentSchedule.slice();
    bracket.cfpIds = cfpIds;
    scheduleForMode();
    document.getElementById("gamesList").insertAdjacentHTML("beforebegin", `<div id="bracketSection"></div>`);
    drawBracket();
    return;
  } else if (mine) {
    bracket.mode = "view";
    bracket.picks = { ...mine.bracket };
    bracket.tiebreak = mine.tiebreak;
  } else {
    return;
  }
  currentSchedule = currentSchedule.filter(g => !cfpIds.has(String(g.eventId)));
  currentSchedule.forEach((g, i) => { g.id = i + 1; });
  document.getElementById("gamesList").insertAdjacentHTML("beforebegin", `<div id="bracketSection"></div>`);
  drawBracket();
}

// The games to pick for the chosen mode: the bowls only (bracket), or the
// bowls and the Round 1 games (week by week; any not set yet wait).
function scheduleForMode() {
  const isCfp = g => bracket.cfpIds.has(String(g.eventId));
  const tbd = g => isTbdTeam(g.teamA) || isTbdTeam(g.teamB);
  currentSchedule = bracket.mode === "edit" ? bracket.all.filter(g => !isCfp(g)) : bracket.all.filter(g => !(isCfp(g) && tbd(g)));
  bracket.waiting = bracket.mode === "weekly" ? bracket.all.filter(g => isCfp(g) && tbd(g)).length : 0;
  currentSchedule.forEach((g, i) => { g.id = i + 1; });
}

// Switching between the bracket and week by week, on Round 1 week.
function switchBracketMode(mode) {
  if (bracket.mode === mode) return;
  bracket.mode = mode;
  scheduleForMode();
  // Picks and the Lock carry over for games still on the page.
  const keys = new Set(currentSchedule.map(g => g.matchupKey));
  Object.keys(userSelections).forEach(k => { if (!NON_PICK_KEYS.includes(k) && !keys.has(k)) delete userSelections[k]; });
  if (currentLockMatchupKey && !keys.has(currentLockMatchupKey)) currentLockMatchupKey = null;
  const submit = document.getElementById("submitBtn");
  if (submit) submit.style.display = "";
  drawBracket();
  renderForm();
  currentSchedule.forEach(g => { if (userSelections[g.matchupKey]) chooseTeam(g.matchupKey, userSelections[g.matchupKey]); });
  refreshLockButtons(currentSchedule, currentLockMatchupKey, "Lock Of\nThe Week");
  if (typeof updateLockNoteFor === "function") updateLockNoteFor();
  setStatus("", "");
  setupNextWeek();
}

function drawBracket() {
  const box = document.getElementById("bracketSection");
  if (!box) return;
  const bowls = currentSchedule.length;
  const bowlHead = bowls ? `<h2 class="section-title bc-bowls-head">${bracket.mode === "weekly" ? "This Week's Games" : "Bowl Games"}</h2><p class="bc-note">${bracket.mode === "weekly" ? "The bowl games with an SEC team and the Playoff's Round 1." : "Pick the winner of each bowl game with an SEC team."}${isLockWeek(targetWeek) ? " Lock of the Week is optional." : ""}</p>` : "";
  const choice = bracket.all.length ? `
    <div class="bc-choice">
      <button type="button" class="btn-ctrl${bracket.mode === "edit" ? " active" : ""}" onclick="switchBracketMode('edit')">&#127942; Fill out a bracket</button>
      <button type="button" class="btn-ctrl${bracket.mode === "weekly" ? " active" : ""}" onclick="switchBracketMode('weekly')">&#128197; Pick week by week</button>
    </div>` : "";
  if (bracket.mode === "weekly") {
    box.innerHTML = `
      <div class="bc-section">
        ${choice}
        <h2 class="section-title">&#128197; Picking the Playoff week by week</h2>
        <p class="bc-note">You'll pick each round's Playoff games as they're set, like any other week. They count toward your season, but you won't be in the Bracket Challenge. You can switch to a bracket until ${bracketLockAt().toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.</p>
        ${bracket.waiting ? `<p class="bc-note"><strong>${bracket.waiting} Round 1 game${bracket.waiting === 1 ? "" : "s"}</strong> will show up here once ESPN sets the matchup${bracket.waiting === 1 ? "" : "s"}. Check back to pick ${bracket.waiting === 1 ? "it" : "them"}.</p>` : ""}
      </div>${bowlHead}`;
    return;
  }
  if (bracket.mode === "view") {
    const weekGames = cfpGames.filter(g => g.week === targetWeek);
    const lines = weekGames.map(g => {
      const slot = bracketSlotOf(g, bracket.field);
      const t = bracketTeam(bracket.field, slot && bracket.picks[slot]);
      const opp = g.sides.map(s => s.name).join(" vs ");
      return `<div class="bc-week-pick"><span>${escapeHtml(opp || "Playoff game")}</span><strong>${t ? `<img src="${bracketLogo(t.id)}" alt="" data-fixed-size> ${escapeHtml(t.name)}` : "No pick"}</strong></div>`;
    }).join("");
    box.innerHTML = `
      <div class="bc-section">
        <h2 class="section-title">&#127942; Your CFP Bracket</h2>
        <p class="bc-note">Locked in. Your bracket's picks are your picks for this week's Playoff games. <a href="index.html#bracket">See the Bracket Challenge &rarr;</a></p>
        ${lines}
      </div>${bowlHead}`;
    return;
  }
  const count = bracketCount(bracket.picks);
  const champ = bracketTeam(bracket.field, bracket.picks.f);
  const lock = bracketLockAt();
  box.innerHTML = `
    <div class="bc-section">
      ${choice}
      <h2 class="section-title">&#127942; Fill Out Your CFP Bracket</h2>
      <p class="bc-note">Tap the logo of the team you think wins each game, and it moves on to the next round. Your bracket is your pick for every Playoff game, and it's scored for the Bracket Challenge too. It locks ${lock.toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}. <strong>${count} of 11</strong> picked.</p>
      ${bracketGridHtml(bracket.picks, bracket.field, { editable: true, pickFn: "pickBracket" })}
      <div class="bc-tiebreak">
        <label for="bcTiebreak">Tiebreaker: total points in the title game${champ ? ` (your champion: ${escapeHtml(champ.name)})` : ""}</label>
        <input type="number" class="form-field" id="bcTiebreak" min="0" max="250" inputmode="numeric" placeholder="e.g. 52" value="${bracket.tiebreak ?? ""}" oninput="bracket.tiebreak = this.value === '' ? null : parseInt(this.value, 10)">
      </div>
    </div>${bowlHead}`;
}

function pickBracket(slot, id) {
  bracket.picks[slot] = id;
  bracketTidy(bracket.picks, bracket.field);
  const y = window.scrollY;
  drawBracket();
  window.scrollTo(0, y);
}

// For submitBallot (common.js): the bracket has to be complete, and goes in
// with the picks.
const bracketBeingFilled = () => bracket.mode === "edit";
function beforeSubmitPicks() {
  // Week by week: saved without a bracket, which also drops any earlier one.
  if (bracket.mode === "weekly") { delete userSelections.bracket; delete userSelections.tiebreak; return true; }
  if (bracket.mode !== "edit") return true;
  if (!bracketOpen()) { setStatus("var(--danger)", "Brackets are locked. Refresh the page."); return false; }
  const left = 11 - bracketCount(bracket.picks);
  if (left > 0) {
    setStatus("var(--danger)", `Finish your bracket first: ${left} game${left === 1 ? "" : "s"} to go.`);
    document.getElementById("bracketSection").scrollIntoView({ behavior: "smooth", block: "start" });
    return false;
  }
  if (bracket.tiebreak === null || isNaN(bracket.tiebreak) || bracket.tiebreak < 0 || bracket.tiebreak > 250) {
    setStatus("var(--danger)", "Add your tiebreaker: total points in the title game.");
    document.getElementById("bcTiebreak").focus();
    return false;
  }
  userSelections.bracket = { field: bracket.field.map(t => ({ id: t.id, name: t.name })), ...bracket.picks };
  userSelections.tiebreak = bracket.tiebreak;
  return true;
}

initForm();
