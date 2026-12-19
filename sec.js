// SEC pages (index, makepicks, hostpicks): team names, ESPN feeds, and the
// Top 25 / SEC Standings / team schedule popups. Loads after common.js.

// Weeks 1-14 are ESPN's regular season (14 is the SEC Championship; 2025
// had 15 weeks, see CFB_REGULAR_WEEKS in common.js). After that, each round
// of bowls and the College Football Playoff is its own week.
const REGULAR_WEEKS = cfbRegularWeeks(SEASON.football);
const RW = REGULAR_WEEKS;
const TOTAL_WEEKS = RW + 4;
const WEEK_NUMS = Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1);
const WEEK_NAMES = { [RW]: "SEC Championship", [RW + 1]: "Bowls & CFP Round 1", [RW + 2]: "CFP Quarterfinals", [RW + 3]: "CFP Semifinals", [RW + 4]: "CFP National Championship" };
// The postseason weeks by number and what's in them, as the week picker
// shows them: "Week 16: CFP Quarterfinals & Bowls". Used where people choose
// a week (buttons, page titles), so it's clear the bowls run over several.
const WEEK_LONG_NAMES = { [RW]: "SEC Championship", [RW + 1]: "CFP Round 1 & Bowls", [RW + 2]: "CFP Quarterfinals & Bowls", [RW + 3]: "CFP Semifinals", [RW + 4]: "CFP National Championship" };
const weekLabel = w => WEEK_LONG_NAMES[w] ? `Week ${w}: ${WEEK_LONG_NAMES[w]}` : weekName(w);
const WEEK_SHORT = { [RW]: "SECCG", [RW + 1]: "Bowls", [RW + 2]: "CFP QF", [RW + 3]: "CFP SF", [RW + 4]: "CFP Final" };
const PICKS_TABLE = "picks";

// A season from before the site: the players are that year's weekly guests.
const GUEST_SEASON = GUEST_SEASONS.includes(SEASON.football);
if (GUEST_SEASON) SITE.players = { one: "Guest", many: "Guests" };

const scoreboardUrl = week => `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=8&seasontype=2&dates=${SEASON.football}&week=${week}&limit=100`;

// Lock of the Week runs Week 2 up to the SEC Championship, then again in the
// postseason: not Week 1 or the SEC Championship.
const isLockWeek = week => (week >= 2 && week < RW) || week > RW;
// The Lock is required in the regular season, optional in the postseason
// (bowl games only; the Playoff games come from the bracket).
const lockRequired = week => week >= 2 && week < RW;
// Postseason weeks: everyone can write a take about anything, lock or not.
const isOpenTakeWeek = week => week > RW;

// The SEC Championship is one game and no lock, so every player can add a
// take on their pick instead (common.js, isSoloTakeWeek).
const isTakeWeek = week => week === RW;

// ---- Postseason: bowls with an SEC team, and every Playoff game ----
const SEC_ESPN_IDS = new Set(["333", "8", "2", "57", "61", "96", "99", "145", "344", "142", "201", "2579", "2633", "251", "245", "238"]);
// Playoff rounds, read from ESPN's note on each game, and their week.
const CFP_ROUNDS = [[/first round/i, RW + 1], [/quarterfinal/i, RW + 2], [/semifinal/i, RW + 3], [/national championship/i, RW + 4]];
// When each later round starts, about when it usually does, used until ESPN
// lists its games. A bowl goes in the week of whichever round has started by its date.
const CFP_ROUND_STARTS = { [RW + 2]: `${SEASON.football}-12-30T00:00:00-05:00`, [RW + 3]: `${SEASON.hoops}-01-14T00:00:00-05:00`, [RW + 4]: `${SEASON.hoops}-01-25T00:00:00-05:00` };
const ESPN_CFB_SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard";
const POSTSEASON_URL = `${ESPN_CFB_SCOREBOARD}?seasontype=3&dates=${SEASON.football}1201-${SEASON.hoops}0131&limit=300`;

let postseasonLoad = null;
let cfpGames = [];   // the Playoff games, filled by loadPostseason (the bracket uses them)
let postseasonSource = "";   // which ESPN request worked (the import page shows it)
function loadPostseason() {
  return (postseasonLoad ||= (async () => {
    let currentTime = new Date();
    const get = async url => {
      try {
        const res = await fetch(url);
        const header = res.headers.get("date");
        if (header) currentTime = new Date(header);
        const json = await res.json();
        return (json && json.events) || [];
      } catch (err) {
        console.error("ESPN postseason fetch failed:", url, err);
        return [];
      }
    };
    // ESPN's date-range request sometimes comes back empty. Then its
    // postseason "week", then one day at a time, Dec 1 through Jan 31.
    let events = [];
    for (const [name, url] of [["range", `${POSTSEASON_URL}&groups=80`], ["range, all", POSTSEASON_URL],
      ["week", `${ESPN_CFB_SCOREBOARD}?seasontype=3&dates=${SEASON.football}&week=1&groups=80&limit=300`]]) {
      // Only games from December on, in case ESPN hands back regular-season games.
      events = (await get(url)).filter(ev => Date.parse(ev.date) >= Date.UTC(SEASON.football, 11, 1));
      if (events.length) { postseasonSource = name; break; }
    }
    // Only once the postseason has started, and only through today.
    const end = Math.min(Date.UTC(SEASON.hoops, 0, 31), Date.now());
    if (!events.length && end >= Date.UTC(SEASON.football, 11, 1)) {
      const days = [];
      for (let d = new Date(Date.UTC(SEASON.football, 11, 1)); d.getTime() <= end; d = new Date(d.getTime() + 864e5)) {
        days.push(d.toISOString().slice(0, 10).replace(/-/g, ""));
      }
      const byDay = await Promise.all(days.map(day => get(`${ESPN_CFB_SCOREBOARD}?seasontype=3&dates=${day}&groups=80&limit=100`)));
      const seen = new Set();
      events = byDay.flat().filter(ev => !seen.has(ev.id) && seen.add(ev.id));
      if (events.length) postseasonSource = "day by day";
    }
    const noteOf = ev => [...((((ev.competitions || [])[0]) || {}).notes || []), ...(ev.notes || [])].map(n => n.headline || n.text || "").join(" ");
    const cfpWeek = ev => {
      const note = noteOf(ev);
      if (!/playoff|cfp/i.test(note)) return null;
      const hit = CFP_ROUNDS.find(([re]) => re.test(note));
      return hit ? hit[1] : null;
    };
    const dateOf = ev => new Date((((ev.competitions || [])[0]) || {}).date || ev.date);

    const starts = {};
    Object.entries(CFP_ROUND_STARTS).forEach(([w, d]) => { starts[w] = new Date(d); });
    const listed = {};
    events.forEach(ev => {
      const w = cfpWeek(ev);
      if (w > RW + 1 && (!listed[w] || dateOf(ev) < listed[w])) listed[w] = dateOf(ev);
    });
    Object.assign(starts, listed);

    const byWeek = { [RW + 1]: [], [RW + 2]: [], [RW + 3]: [], [RW + 4]: [] };
    events.forEach(ev => {
      let w = cfpWeek(ev);
      if (!w) {
        const teams = ((((ev.competitions || [])[0]) || {}).competitors || []).map(c => String(c.team && c.team.id));
        if (!teams.some(id => SEC_ESPN_IDS.has(id))) return;
        w = RW + 1;
        [RW + 2, RW + 3, RW + 4].forEach(r => { if (dateOf(ev) >= starts[r]) w = r; });
      }
      byWeek[w].push(ev);
    });
    // The Playoff games on their own, for the bracket (cfpGames below).
    cfpGames = events.filter(ev => cfpWeek(ev)).map(ev => {
      const comp = (ev.competitions || [])[0] || {};
      const sides = (comp.competitors || []).map(c => ({
        id: String((c.team && c.team.id) || c.id || ""),
        name: cleanTeamName((c.team && (c.team.shortDisplayName || c.team.name)) || ""),
        won: c.winner === true,
        score: parseInt(c.score && typeof c.score === "object" ? c.score.value : c.score, 10)
      }));
      return {
        eventId: String(ev.id), week: cfpWeek(ev), kickoff: dateOf(ev), sides,
        done: !!(comp.status && comp.status.type && comp.status.type.completed),
        started: !!(comp.status && comp.status.type && comp.status.type.state && comp.status.type.state !== "pre")
      };
    });
    return { byWeek, currentTime };
  })());
}

// The Playoff has started once its first game has kicked off. Until then the
// Playoffs tab shows the committee's rankings and Bracket the projection.
async function playoffStarted() {
  if (SEASON.past) return true;
  const { byWeek } = await loadPostseason();
  const noteOf = ev => [...((((ev.competitions || [])[0]) || {}).notes || []), ...(ev.notes || [])].map(n => n.headline || n.text || "").join(" ");
  const kicks = Object.values(byWeek).flat().filter(ev => /playoff|cfp/i.test(noteOf(ev)))
    .map(ev => Date.parse((((ev.competitions || [])[0]) || {}).date || ev.date)).filter(t => !isNaN(t));
  return kicks.length > 0 && Math.min(...kicks) <= Date.now();
}

// ---- The CFP bracket ----
// Everyone fills out the whole Playoff bracket on the Bowls & CFP Round 1
// picks page, saved in that week's entry as picks.bracket (the 12 teams by
// seed, then a team id for each game) and picks.tiebreak (the title game's
// total points). It locks at the first Round 1 kickoff. Each later round's
// Playoff games then count as that week's picks (applyBracketPicks), and
// the leaderboard's Bracket Challenge tab (bracket.js) scores the whole bracket.
//
// The 12-team bracket: Round 1 is 5-12, 8-9, 6-11 and 7-10; the top four
// wait in the quarterfinals; the semis pair the 4/5/12 and 1/8/9 sides, and
// the 3/6/11 and 2/7/10 sides.
const BRACKET_SLOTS = {
  r1a: { seeds: [5, 12] }, r1b: { seeds: [8, 9] }, r1c: { seeds: [6, 11] }, r1d: { seeds: [7, 10] },
  qfa: { seed: 4, from: ["r1a"] }, qfb: { seed: 1, from: ["r1b"] }, qfc: { seed: 3, from: ["r1c"] }, qfd: { seed: 2, from: ["r1d"] },
  sfa: { from: ["qfa", "qfb"] }, sfb: { from: ["qfc", "qfd"] },
  f: { from: ["sfa", "sfb"] }
};
const BRACKET_ROUNDS = [
  { name: "First Round", points: 1, slots: ["r1a", "r1b", "r1c", "r1d"] },
  { name: "Quarterfinals", points: 2, slots: ["qfa", "qfb", "qfc", "qfd"] },
  { name: "Semifinals", points: 4, slots: ["sfa", "sfb"] },
  { name: "National Championship", points: 8, slots: ["f"] }
];
const BRACKET_ORDER = BRACKET_ROUNDS.flatMap(r => r.slots);
const BRACKET_POINTS = Object.fromEntries(BRACKET_ROUNDS.flatMap(r => r.slots.map(slot => [slot, r.points])));
// Every seed that can reach each game.
const BRACKET_SEEDS = (() => {
  const out = {};
  BRACKET_ORDER.forEach(slot => {
    const s = BRACKET_SLOTS[slot];
    out[slot] = new Set([...(s.seeds || []), ...(s.seed ? [s.seed] : []), ...(s.from || []).flatMap(f => [...out[f]])]);
  });
  return out;
})();
const bracketLogo = id => id ? `https://a.espncdn.com/i/teamlogos/ncaa/500/${id}.png` : "";

// The 12 teams by seed, [{ id, name, seed }]: the committee's seedings
// from ESPN, or (once ESPN moves on) the field saved with any bracket.
let bracketField = null;
async function loadBracketField(rows) {
  if (bracketField) return bracketField;
  try {
    const { seeds } = await loadCfpPolls();
    if (seeds && seeds.ranks.length >= 12) {
      bracketField = seeds.ranks.slice().sort((a, b) => a.current - b.current).slice(0, 12).map((r, i) => {
        const t = r.team || {};
        return { id: String(t.id || ""), name: t.location || t.shortDisplayName || t.name || "", seed: i + 1 };
      });
      return bracketField;
    }
  } catch (e) { console.error("seedings", e); }
  const saved = (rows || []).map(r => (parseUserPicks(r.picks).bracket || {}).field).find(f => Array.isArray(f) && f.length === 12);
  if (saved) bracketField = saved.map((t, i) => ({ id: String(t.id), name: t.name, seed: i + 1 }));
  return bracketField;
}

const bracketTeam = (field, id) => (field || []).find(t => t.id === id) || null;

// The two teams in a game, from the given winners (a bracket, or the real
// results); null where it isn't known yet.
function bracketTeamsIn(slot, winners, field) {
  const s = BRACKET_SLOTS[slot];
  const seedId = n => ((field || [])[n - 1] || {}).id || null;
  if (s.seeds) return s.seeds.map(seedId);
  if (s.seed) return [seedId(s.seed), winners[s.from[0]] || null];
  return s.from.map(f => winners[f] || null);
}

// Taking a team out of a game takes it out of every later game too.
function bracketTidy(picks, field) {
  BRACKET_ORDER.forEach(slot => {
    if (picks[slot] && !bracketTeamsIn(slot, picks, field).includes(picks[slot])) delete picks[slot];
  });
  return picks;
}
const bracketCount = picks => BRACKET_ORDER.filter(slot => picks && picks[slot]).length;

// Brackets lock when the first Round 1 game kicks off (after the usual grace).
function bracketLockAt() {
  const first = cfpGames.filter(g => g.week === RW + 1 && !isNaN(g.kickoff)).map(g => g.kickoff.getTime());
  return first.length ? new Date(Math.min(...first)) : null;
}
function bracketInTime(at) {
  const lock = bracketLockAt();
  const t = new Date(at).getTime();
  if (!lock || isNaN(t)) return true;
  return t - lock.getTime() <= (typeof graceFor === "function" ? graceFor(t) : 0);
}
const bracketOpen = () => { const lock = bracketLockAt(); return !!lock && Date.now() < lock.getTime(); };

// The bracket is optional: the last entry saved before the lock decides.
// If it has no bracket, they chose to pick the Playoff week by week.
function bracketFromRows(rows) {
  const inTime = [...rows].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
    .filter(r => r.is_host || bracketInTime(r.created_at));
  const last = inTime[inTime.length - 1];
  const p = last ? parseUserPicks(last.picks) : {};
  return p.bracket ? { bracket: p.bracket, tiebreak: p.tiebreak ?? null } : null;
}

// Hooks for common.js: an entry's bracket survives merging and late picks.
function carryBracket(rows, picks) {
  if (!rows.length || rows[0].week_number !== RW + 1) return;
  const b = bracketFromRows(rows);
  delete picks.bracket; delete picks.tiebreak;
  if (b) { picks.bracket = b.bracket; picks.tiebreak = b.tiebreak; }
}
function dropLateBracket(row) {
  if (row.is_host || row.week_number !== RW + 1) return;
  const p = parseUserPicks(row.picks);
  if (p.bracket && !bracketInTime(row.created_at)) {
    const { bracket, tiebreak, ...rest } = p;
    row.picks = rest;
  }
}

// Which bracket game an ESPN Playoff game is.
function bracketSlotOf(game, field) {
  const round = BRACKET_ROUNDS[game.week - RW - 1];
  if (!round) return null;
  const seeds = game.sides.map(s => (bracketTeam(field, s.id) || {}).seed).filter(Boolean);
  if (!seeds.length) return null;
  return round.slots.find(slot => seeds.every(n => BRACKET_SEEDS[slot].has(n))) || null;
}

// The real winners so far, slot -> team id, and the title game's total.
function bracketResults(field) {
  const results = {};
  let finalTotal = null;
  cfpGames.forEach(g => {
    const slot = bracketSlotOf(g, field);
    const winner = g.done && g.sides.find(s => s.won);
    if (slot && winner) results[slot] = winner.id;
    if (slot === "f" && g.done) finalTotal = g.sides.reduce((sum, s) => sum + (isNaN(s.score) ? 0 : s.score), 0);
  });
  return { results, finalTotal };
}

function bracketLosers(results, field) {
  return new Set(BRACKET_ORDER.filter(slot => results[slot])
    .flatMap(slot => bracketTeamsIn(slot, results, field).filter(id => id && id !== results[slot])));
}

// { points, max, right } for a bracket against the results so far.
function bracketScore(picks, results, field) {
  const out = bracketLosers(results, field);
  let points = 0, max = 0, right = 0;
  BRACKET_ORDER.forEach(slot => {
    const pick = picks && picks[slot];
    if (!pick) return;
    if (results[slot]) {
      if (results[slot] === pick) { points += BRACKET_POINTS[slot]; max += BRACKET_POINTS[slot]; right++; }
    } else if (!out.has(pick)) max += BRACKET_POINTS[slot];
  });
  return { points, max, right };
}

// The bracket drawn as a bracket, like the Bracket tab: Round 1, then the
// quarterfinals (with the top four seeds), semis and the final. editable:
// tap a logo to pick it (pickFn(slot, id)). results: each pick right or wrong.
function bracketGridHtml(picks, field, { editable = false, pickFn = "", results = null } = {}) {
  const out = results ? bracketLosers(results, field) : new Set();
  const team = (slot, id) => {
    const t = bracketTeam(field, id);
    if (!t) return `<div class="bk-team empty"><span class="bk-seed"></span><span class="bk-logo-gap"></span></div>`;
    const picked = picks[slot] === id;
    const state = picked && results ? (results[slot] ? (results[slot] === id ? "right" : "wrong") : out.has(id) ? "out" : "") : "";
    const won = results && results[slot] === id ? " won" : "";
    const cls = `bk-team${picked ? " picked" : ""}${state ? ` ${state}` : ""}${won}${isSecTeam(t.name) ? " sec" : ""}`;
    const inner = `<span class="bk-seed">${t.seed}</span><img src="${bracketLogo(t.id)}" alt="${escapeHtml(t.name)}" onerror="this.style.visibility='hidden'">`;
    return editable
      ? `<button type="button" class="${cls}" title="${escapeHtml(t.name)}" onclick="${pickFn}('${slot}', '${t.id}')">${inner}</button>`
      : `<div class="${cls}" title="${escapeHtml(t.name)}">${inner}</div>`;
  };
  // Top then bottom, as the Bracket tab draws them.
  const game = slot => {
    const [a, b] = bracketTeamsIn(slot, picks, field);
    const s = BRACKET_SLOTS[slot];
    const [top, bottom] = s.seeds ? [b, a] : s.seed ? [b, a] : [a, b];
    return `<div class="bk-game">${team(slot, top)}${team(slot, bottom)}</div>`;
  };
  const cells = [];
  [["r1a", "qfa"], ["r1b", "qfb"], ["r1c", "qfc"], ["r1d", "qfd"]].forEach(([r1, qf], i) => {
    const row = `grid-row: ${i * 2 + 1} / span 2;`;
    cells.push(`<div class="bk-cell bk-r1" style="${row}">${game(r1)}</div>`);
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 2; ${row}"><span class="bk-stub"></span></div>`);
    cells.push(`<div class="bk-cell bk-qf" style="${row}">${game(qf)}</div>`);
  });
  ["sfa", "sfb"].forEach((sf, i) => {
    const row = `grid-row: ${i * 4 + 1} / span 4;`;
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 4; ${row}"><span class="bk-join"></span></div>`);
    cells.push(`<div class="bk-cell bk-sf" style="${row}">${game(sf)}</div>`);
  });
  cells.push(`<div class="bk-cell bk-link" style="grid-column: 6; grid-row: 1 / span 8;"><span class="bk-join"></span></div>`);
  cells.push(`<div class="bk-cell bk-final" style="grid-row: 1 / span 8;"><div class="bk-trophy">&#127942;</div>${game("f")}</div>`);
  const champ = bracketTeam(field, picks.f);
  return `
    <div class="bk-scroll bk-logos bk-picks${editable ? " editable" : ""}">
      <div class="bk-heads"><span>Round 1</span><span></span><span>Quarters</span><span></span><span>Semis</span><span></span><span>Final</span></div>
      <div class="bk-grid">${cells.join("")}</div>
    </div>
    <div class="bk-champ-line">${champ ? `Champion: <img src="${bracketLogo(champ.id)}" alt="" data-fixed-size> <strong>${escapeHtml(champ.name)}</strong>` : editable ? "Tap a logo to move that team on. Your champion shows here." : ""}</div>`;
}

// A postseason game's kind, for the cards and the Info Hub: a Playoff game
// by its round, or a bowl by its name. { cfp, text } or null.
const CFP_ROUND_NAMES = { [RW + 1]: "CFP Round 1", [RW + 2]: "CFP Quarterfinal", [RW + 3]: "CFP Semifinal", [RW + 4]: "CFP Title Game" };
function gameKind(g, week) {
  if (!(week > RW)) return null;
  const note = g.noteText || "";
  const cfp = cfpGames.some(c => c.eventId === String(g.eventId)) || /playoff|cfp/i.test(note);
  if (cfp) return { cfp: true, text: CFP_ROUND_NAMES[week] || "CFP" };
  const bowl = (note.split(/\s+[-–—]\s+|[,:]/).find(p => /\bbowl\b/i.test(p)) || note).trim();
  return { cfp: false, text: shortBowlName(bowl) || "Bowl" };
}

// Bowl names without the sponsor: "Union Home Mortgage Gasparilla Bowl" is
// the Gasparilla Bowl, "TaxSlayer Gator Bowl" the Gator Bowl. Bowls named
// only for a sponsor (ReliaQuest, Pop-Tarts, Duke's Mayo) keep the name.
// A bowl not on the list keeps its name, less "presented by ..." and such.
const BOWL_CORES = [
  "Gasparilla", "Music City", "Gator", "Citrus", "Orange", "Sugar", "Rose", "Cotton", "Peach", "Fiesta",
  "Texas", "Liberty", "Las Vegas", "Independence", "Birmingham", "Armed Forces", "Alamo", "Pinstripe",
  "New Mexico", "Frisco", "Fenway", "Sun", "First Responder", "Arizona", "Bahamas", "Hawai'i", "Hawaii",
  "Holiday", "LA", "Myrtle Beach", "Boca Raton", "Camellia", "Cure", "Military", "New Orleans",
  "Idaho Potato", "Salute to Veterans", "Celebration", "Detroit", "Quick Lane"
];
function shortBowlName(name) {
  const text = String(name || "").replace(/[’‘]/g, "'")
    .replace(/\s+(presented|hosted|powered)\s+by\b.*$/i, "")
    .replace(/\s+(game|classic)\s*$/i, "").trim();
  if (!/\bbowl\b/i.test(text)) return text;
  const before = text.replace(/\s+bowl\b.*$/i, "").trim();
  // The longest listed name that ends the words before "Bowl".
  const core = BOWL_CORES.filter(c => new RegExp(`(^|\\s)${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i").test(before))
    .sort((a, b) => b.length - a.length)[0];
  return core ? `${before.slice(before.length - core.length)} Bowl` : text;
}

// The logo for a Playoff team by name, for a bracket pick shown on a game
// its team isn't in (it lost earlier).
function bracketLogoByName(name) {
  const t = (bracketField || []).find(x => normalizeTeam(x.name) === normalizeTeam(name || ""));
  return t ? bracketLogo(t.id) : "";
}

// Every player's bracket, by lower-case name (and hosts by their name),
// filled by applyBracketPicks for the cards and the Bracket Challenge.
let bracketsByName = {};

// Puts each bracket's Playoff picks into its owner's entries, week by week,
// as their picks for those games. A pick whose team is already out still
// counts, as a miss.
async function applyBracketPicks() {
  bracketsByName = {};
  if (!cfpGames.length) return;
  const holders = allWeekRows.filter(r => r.week_number === RW + 1 && parseUserPicks(r.picks).bracket);
  if (!holders.length) return;
  const field = await loadBracketField(holders);
  if (!field) return;
  holders.forEach(h => {
    const { bracket, tiebreak } = parseUserPicks(h.picks);
    bracketsByName[`${h.is_host ? "host:" : ""}${(h.user_name || "").toLowerCase()}`] = { bracket, tiebreak: tiebreak ?? null };
    cfpGames.forEach(g => {
      const slot = bracketSlotOf(g, field);
      const pickId = slot && bracket[slot];
      if (!pickId) return;
      const side = g.sides.find(s => s.id === pickId);
      const name = side ? side.name : (bracketTeam(field, pickId) || {}).name;
      if (!name) return;
      let row = allWeekRows.find(r => r.week_number === g.week && !!r.is_host === !!h.is_host
        && (r.user_name || "").toLowerCase() === (h.user_name || "").toLowerCase());
      if (!row) {
        row = { user_name: h.user_name, week_number: g.week, is_host: h.is_host, user_id: h.user_id, season: h.season, created_at: h.created_at, picks: {} };
        allWeekRows.push(row);
      }
      row.picks = { ...parseUserPicks(row.picks), [g.eventId]: name };
    });
  });
}

// One line on a player's card in a Playoff week: their champion and points.
function bracketCardLine(name, isHost) {
  if (!(activeWeek > RW) || !bracketField) return "";
  const b = bracketsByName[`${isHost ? "host:" : ""}${(name || "").toLowerCase()}`];
  if (!b) return "";
  const { results } = bracketResults(bracketField);
  const s = bracketScore(b.bracket, results, bracketField);
  const champ = bracketTeam(bracketField, b.bracket.f);
  return `<a class="bc-card-line" href="#picksTabs" onclick="event.stopPropagation(); event.preventDefault(); openBracketChallenge(this.dataset.name)" data-name="${escapeHtml(name)}">
    &#127942; CFP Bracket${champ ? ` · Champion <img src="${bracketLogo(champ.id)}" alt="" data-fixed-size> ${escapeHtml(champ.name)}` : ""} · ${s.points} pt${s.points === 1 ? "" : "s"} &rarr;</a>`;
}

// Replaces common.js's version: regular weeks come straight from ESPN, and
// postseason weeks are cut from ESPN's postseason list.
async function fetchEspnRaw(week) {
  if (espnRawCache[week]) return espnRawCache[week];
  if (week > REGULAR_WEEKS) {
    const { byWeek, currentTime } = await loadPostseason();
    return (espnRawCache[week] = { data: { events: byWeek[week] || [] }, currentTime });
  }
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

// Every spelling ESPN might use for each SEC team. Matching is exact, so
// "Texas State" or "Florida State" never count as SEC. Pages can add more
// spellings with addSecAliases().
const secNameCanonical = {};
const secNormalizedNames = new Set();

function addSecAliases(aliases) {
  Object.entries(aliases).forEach(([canonicalKey, variants]) => {
    variants.forEach(variant => {
      secNameCanonical[crudeName(variant)] = canonicalKey;
      secNormalizedNames.add(normalizeTeam(variant));
    });
  });
}

function cleanTeamName(name) {
  if (!name) return "";
  const lower = name.toLowerCase().trim();
  if (lower.includes("pine bluff") || lower === "uapb" || lower.includes("peanut")) {
    return "Arkansas Peanut Butter (Pine Bluff)";
  }
  return name;
}

function normalizeTeam(str) {
  if (!str) return "";
  const cleaned = crudeName(cleanTeamName(str));
  if (cleaned.includes("peanut") || cleaned.includes("pinebluff") || cleaned.includes("uapb")) return "uapb";
  if (cleaned === "razorbacks" || cleaned === "ark") return "arkansas";
  return secNameCanonical[cleaned] || cleaned;
}

addSecAliases({
  alabama: ["Alabama"],
  arkansas: ["Arkansas"],
  auburn: ["Auburn"],
  florida: ["Florida"],
  georgia: ["Georgia"],
  kentucky: ["Kentucky"],
  lsu: ["LSU"],
  olemiss: ["Ole Miss"],
  mississippistate: ["Mississippi State", "Mississippi St", "Miss State", "Miss St"],
  missouri: ["Missouri", "Mizzou"],
  oklahoma: ["Oklahoma"],
  southcarolina: ["South Carolina"],
  tennessee: ["Tennessee"],
  texas: ["Texas"],
  texasam: ["Texas A&M", "Texas AM"],
  vanderbilt: ["Vanderbilt", "Vandy"]
});
addSecAliases({
  alabama: ["Bama"],
  georgia: ["UGA"],
  texasam: ["A&M"],
  kentucky: ["UK"],
  oklahoma: ["OU"],
  tennessee: ["Tenn"]
});

// A bowl or playoff slot ESPN hasn't filled yet: no picks until it is.
function isTbdTeam(teamName) {
  return !teamName || /^tbd$/i.test(String(teamName).trim());
}
const hasTbdGame = games => games.some(g => isTbdTeam(g.teamA) || isTbdTeam(g.teamB));

function isSecTeam(teamName) {
  return !!teamName && secNormalizedNames.has(normalizeTeam(teamName));
}

function buildMatchupKey(teamA, teamB) {
  return `${normalizeTeam(teamA)}_vs_${normalizeTeam(teamB)}`;
}

// Display only; picks and grading always use the full name.
function shortenPickDisplay(pick) {
  const canonical = normalizeTeam(pick);
  if (canonical === "southcarolina") return "S Carolina";
  if (canonical === "mississippistate") return "Miss State";
  if (canonical === "texasam") return "TAMU";
  return pick;
}

function teamLogoFrom(t) {
  if (!t) return "";
  return t.logo || (t.logos && t.logos[0] && t.logos[0].href) || "";
}

// ---- Top 25, SEC Standings and team schedule popups ----
// Read straight from ESPN; on bad or missing data the popup says so.

const infoCache = {};
const teamScheduleCache = {};

// Page settings for the team schedule popup:
//   currentWeek()  week to highlight
//   weekWindows()  each week's date range (see index.html), or []
//   estimateByes   date a bye a week after the previous game when there's no window
const scheduleOptions = { currentWeek: () => null, weekWindows: () => [], estimateByes: true };

function closeInfoModal() {
  const overlay = document.getElementById("infoOverlay");
  if (overlay) overlay.style.display = "none";
}

function closeTeamSchedule() {
  const overlay = document.getElementById("teamSchedOverlay");
  if (overlay) overlay.style.display = "none";
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeInfoModal();
    closeTeamSchedule();
  }
});

// Any logo or name with a data-team-id opens that team's schedule.
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-team-id]");
  if (!el || !el.dataset.teamId) return;
  openTeamSchedule(el.dataset.teamId, el.dataset.teamName, el.dataset.teamLogo);
});

function showInfoModal(title) {
  document.getElementById("infoTitle").textContent = title;
  document.querySelector("#infoOverlay .team-sched-modal").style.maxWidth = "";
  document.getElementById("infoBody").innerHTML = `<div class="team-sched-note">Loading...</div>`;
  document.getElementById("infoOverlay").style.display = "flex";
}

async function fetchFirstOk(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {}
  }
  throw new Error("no data");
}

function infoTeamHtml(name, logo) {
  return `<span class="info-team">${logo ? `<img src="${logo}" alt="" onerror="this.style.display='none'">` : ""}<span>${name}</span></span>`;
}

// ESPN's polls. A past season asks for that year's final polls, trying the
// ways ESPN takes a season, and keeps only an answer that's for that year;
// otherwise the polls show as unavailable rather than this year's.
const RANKINGS_URL = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings";
async function loadRankingsFeed() {
  if (infoCache.rankings) return infoCache.rankings;
  if (!SEASON.past) return (infoCache.rankings = await fetchFirstOk([RANKINGS_URL]));
  const y = SEASON.football;
  const isYear = data => (data.rankings || []).some(p =>
    (p.season && Number(p.season.year) === y) || new RegExp(`\\b${y}\\b`).test(`${p.headline || ""} ${p.name || ""}`));
  for (const q of [`seasons=${y}&seasontype=3`, `dates=${y}&seasontype=3`, `season=${y}&seasontype=3`, `seasons=${y}`, `dates=${y}`, `season=${y}`]) {
    try {
      const res = await fetch(`${RANKINGS_URL}?${q}`);
      if (!res.ok) continue;
      const data = await res.json();
      if (isYear(data)) return (infoCache.rankings = data);
    } catch (_) {}
  }
  throw new Error(`No rankings for ${y}`);
}

// AP and Coaches come from the rankings feed; ESPN's FPI has its own
// endpoint. A source that fails shows "Unavailable" in its column.
function openRankings() {
  showInfoModal("Top 25");
  document.querySelector("#infoOverlay .team-sched-modal").style.maxWidth = "560px";
  renderRankings(document.getElementById("infoBody"));
}

async function renderRankings(body) {
  const cached = (key, urls) => async () => infoCache[key] || (infoCache[key] = await fetchFirstOk(urls));
  const [pollRes, fpiRes] = await Promise.allSettled([
    loadRankingsFeed(),
    cached("fpi", [
      `https://site.web.api.espn.com/apis/fitt/v3/sports/football/college-football/powerindex?season=${SEASON.football}&limit=200`,
      `https://site.web.api.espn.com/apis/fitt/v3/sports/football/college-football/powerindex?season=${SEASON.football}`
    ])()
  ]);

  const teamName = t => t.location || t.nickname || t.shortDisplayName || t.name || t.displayName || "";
  const fromPoll = (match) => {
    if (pollRes.status !== "fulfilled") return null;
    const polls = (pollRes.value.rankings || []).filter(r => r.ranks && r.ranks.length);
    const poll = polls.find(p => match(p, `${p.name || ""} ${p.shortName || ""}`));
    if (!poll) return null;
    return poll.ranks
      .slice()
      .sort((a, b) => a.current - b.current)
      .slice(0, 25)
      .map(r => ({ name: teamName(r.team || {}), logo: teamLogoFrom(r.team) }));
  };

  // Skip the FCS / Division II / III coaches polls.
  const lowerDivision = /fcs|division|div\.|\bd-?i{2,3}\b|naia/i;
  const apList = fromPoll((p, l) => p.type === "ap" || /\bAP\b/.test(l));
  const coachesList = fromPoll((p, l) => /coaches/i.test(l) && !lowerDivision.test(l));

  let fpiList = null;
  if (fpiRes.status === "fulfilled") {
    // In each team's "fpi" category, values[1] is the FPI rank.
    const ranked = (fpiRes.value.teams || []).map(entry => {
      const cat = (entry.categories || []).find(c => c.name === "fpi");
      const rank = cat && cat.values ? parseInt(cat.values[1], 10) : NaN;
      return { rank, name: teamName(entry.team || {}), logo: teamLogoFrom(entry.team) };
    }).filter(x => !isNaN(x.rank) && x.rank >= 1);
    ranked.sort((a, b) => a.rank - b.rank);
    if (ranked.length) fpiList = ranked.slice(0, 25);
  } else {
    console.error("FPI error:", fpiRes.reason);
  }

  if (!apList && !coachesList && !fpiList) {
    body.innerHTML = `<div class="team-sched-note">Couldn't load the rankings right now.</div>`;
    return;
  }

  const cell = (list, i) => {
    if (!list) return i === 0 ? `<td class="top25-cell top25-missing">Unavailable</td>` : `<td class="top25-cell"></td>`;
    const t = list[i];
    if (!t) return `<td class="top25-cell"></td>`;
    return `<td class="top25-cell">
      <span class="top25-team ${isSecTeam(t.name) ? "sec" : ""}">
        ${t.logo ? `<img src="${t.logo}" alt="" onerror="this.style.display='none'">` : ""}
        <span>${shortenPickDisplay(t.name)}</span>
      </span>
    </td>`;
  };

  let rowsHtml = "";
  for (let i = 0; i < 25; i++) {
    rowsHtml += `<tr>
      <td class="top25-rank">${i + 1}</td>
      ${cell(apList, i)}${cell(coachesList, i)}${cell(fpiList, i)}
    </tr>`;
  }

  body.innerHTML = `
    <table class="top25-table">
      <thead>
        <tr><th class="top25-rank"></th><th>AP</th><th>Coaches Poll</th><th>ESPN</th></tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>`;
}

// ---- Playoff bracket, projected from the committee's rankings ----
// This season's rule: the Power Four champions (ACC, Big Ten, Big 12, SEC)
// and the highest-ranked Group of Six champion get automatic bids, and the
// next highest-ranked teams fill the 12-team field. Today's conference
// leaders stand in for the champions. Seeded 1-12 in ranking order. Seeds
// 1-4 get byes; the first round is 12 at 5, 9 at 8, 11 at 6 and 10 at 7.

const BRACKET_PODS = [[4, 5, 12], [1, 8, 9], [3, 6, 11], [2, 7, 10]];

// The committee's polls in ESPN's feed: its rankings (the Top 25) and,
// from Selection Day, its seedings (the 12 teams in the field, by seed).
async function loadCfpPolls() {
  const data = await loadRankingsFeed();
  const text = p => `${p.name || ""} ${p.shortName || ""} ${p.headline || ""} ${p.type || ""}`;
  const cfp = (data.rankings || []).filter(p => p.ranks && p.ranks.length && /cfp|playoff/i.test(text(p)));
  const isSeeds = p => /seed/i.test(text(p));
  return {
    rankings: cfp.filter(p => !isSeeds(p)).sort((a, b) => b.ranks.length - a.ranks.length)[0] || null,
    seeds: cfp.find(p => isSeeds(p) && p.ranks.length >= 12) || null
  };
}

// The Top 25 when ESPN has it, else the seedings.
async function loadCfpPoll() {
  const { rankings, seeds } = await loadCfpPolls();
  return rankings || seeds;
}

// Each FBS conference's current leader by conference record, from ESPN:
// [{ id, power }], power true for the Power Four.
const POWER_FOUR = /atlantic coast|^acc$|big ten|big 12|southeastern|^sec$/i;

async function loadConferenceLeaders() {
  if (!infoCache.fbsStandings) {
    infoCache.fbsStandings = await fetchFirstOk([
      `https://site.api.espn.com/apis/v2/sports/football/college-football/standings?group=80&season=${SEASON.football}`,
      `https://site.web.api.espn.com/apis/v2/sports/football/college-football/standings?group=80&season=${SEASON.football}`
    ]);
  }
  const conferences = infoCache.fbsStandings.children || [];
  const leaders = [];
  conferences.forEach(conf => {
    if (/independent/i.test(`${conf.name || ""} ${conf.abbreviation || ""}`)) return;
    const entries = [];
    collectStandingsEntries(conf, entries);
    const rows = entries.map(e => {
      const conf = statDisplay(e.stats, s =>
        /^(vs\.?\s?conf(erence)?|conference)$/i.test(s.name || "") ||
        (/conf/i.test(s.name || s.type || "") && !/behind|pct|percent|point|win|rank/i.test(s.name || s.type || "")));
      const overall = statDisplay(e.stats, s => /^overall$/i.test(s.name || s.type || ""));
      return { id: String((e.team || {}).id || ""), c: parseWL(conf), o: parseWL(overall) };
    }).filter(r => r.id);
    const pct = r => r.c.w + r.c.l ? r.c.w / (r.c.w + r.c.l) : 0;
    rows.sort((x, y) => (pct(y) - pct(x)) || (y.c.w - x.c.w) || (y.o.w - x.o.w));
    if (rows.length) leaders.push({ id: rows[0].id, power: POWER_FOUR.test(conf.name || "") || POWER_FOUR.test(conf.abbreviation || "") });
  });
  return leaders;
}

// { seeds: [12 teams, seed order], out: [next two], usedLeaders }
async function projectBracket() {
  const { rankings, seeds } = await loadCfpPolls();
  const poll = rankings || seeds;
  if (!poll) return null;
  const teamsOf = p => p.ranks.slice().sort((a, b) => a.current - b.current).map(r => {
    const t = r.team || {};
    const name = t.location || t.nickname || t.shortDisplayName || t.name || t.displayName || "";
    return { id: String(t.id || ""), name, logo: teamLogoFrom(t), rank: r.current, record: r.recordSummary || "" };
  });
  const ranked = teamsOf(poll);

  // Selection Day on: the committee's own seeds, in order. Each team shows
  // its seed; the rest of the Top 25 shows under the bracket.
  if (seeds) {
    // Each team keeps its place in the Top 25 (the seed shows on its own).
    const field = teamsOf(seeds).slice(0, 12).map(t => (rankings && ranked.find(r => r.id === t.id)) || { ...t, rank: null });
    const inField = new Set(field.map(t => t.id));
    const rest = rankings ? ranked.filter(t => !inField.has(t.id)) : [];
    return { seeds: field, out: rest.slice(0, 2), autos: [], ranked: [...field, ...rest], usedLeaders: true, official: true, title: seeds.headline || seeds.name || "" };
  }

  let leaders = [];
  try { leaders = await loadConferenceLeaders(); } catch (e) { console.error("Standings error:", e); }
  const leaderOf = t => leaders.find(l => l.id === t.id);
  // Every Power Four leader, plus the best-ranked Group of Six leader.
  // A leader outside the committee's top 25 can't be placed, so only
  // ranked leaders count.
  const powerLeaders = ranked.filter(t => (leaderOf(t) || {}).power);
  const groupSixLeader = ranked.find(t => leaderOf(t) && !leaderOf(t).power);
  const autos = [...powerLeaders, ...(groupSixLeader ? [groupSixLeader] : [])];
  const field = [...autos];
  for (const t of ranked) {
    if (field.length >= 12) break;
    if (!field.includes(t)) field.push(t);
  }
  field.sort((a, b) => a.rank - b.rank);
  // A low-ranked champion can push a higher-ranked team out; trim to 12 by
  // dropping the lowest non-automatic team.
  while (field.length > 12) {
    const drop = [...field].reverse().find(t => !autos.includes(t));
    field.splice(field.indexOf(drop), 1);
  }
  const out = ranked.filter(t => !field.includes(t)).slice(0, 2);
  return { seeds: field, out, autos, ranked, usedLeaders: leaders.length > 0, title: poll.headline || poll.name || "" };
}

// FBS team colors, for the committee rankings' tiles (once per visit).
const SEC_COLORS = {
  333: "9e1b32", 8: "9d2235", 2: "0c2340", 57: "0021a5", 61: "ba0c2f", 96: "0033a0", 99: "461d7c", 145: "13294b",
  344: "660000", 142: "f1b82d", 201: "841617", 2579: "73000a", 2633: "ff8200", 251: "bf5700", 245: "500000", 238: "866d4b"
};
async function loadFbsColors() {
  if (infoCache.fbsColors) return infoCache.fbsColors;
  const colors = {};
  try {
    const data = await fetchFirstOk([
      "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams?groups=80&limit=300",
      "https://site.web.api.espn.com/apis/site/v2/sports/football/college-football/teams?groups=80&limit=300"
    ]);
    const leagues = (data.sports && data.sports[0] && data.sports[0].leagues) || [];
    leagues.forEach(l => (l.teams || []).forEach(({ team }) => { if (team && team.color) colors[String(team.id)] = team.color; }));
  } catch (e) {}
  // ESPN's list sometimes leaves SEC teams out; their colors are known.
  Object.entries(SEC_COLORS).forEach(([id, hex]) => { if (!/^[0-9a-f]{6}$/i.test(colors[id] || "")) colors[id] = hex; });
  return (infoCache.fbsColors = colors);
}

// When the committee's rankings came out and when the next ones do: Tuesday
// nights from November, then the final ones at noon ET on Selection Day (the
// Sunday after the conference title games). Times shown in the reader's own time zone.
// Selection Day: the Sunday after the first Saturday in December (the
// conference title games), noon Eastern.
function selectionDay() {
  const dec1 = new Date(Date.UTC(SEASON.football, 11, 1)).getUTCDay();
  return new Date(Date.UTC(SEASON.football, 11, 1 + ((6 - dec1 + 7) % 7) + 1, 17));
}
function cfpUpdateLine(poll) {
  const now = new Date(Date.now());
  const selection = selectionDay();
  const day = d => d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  const posted = new Date((poll && (poll.date || poll.lastUpdated)) || NaN);
  let lastText = "";
  if (!isNaN(posted)) lastText = day(posted);
  if (now >= selection && (isNaN(posted) || posted < selection - 864e5)) {
    // Selection Day has come, but ESPN's list may still be Tuesday's.
    return `Updated ${lastText || "Tuesday"}. The final rankings come out on Selection Day, ${day(selection)}, at ${selection.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.`;
  }
  if (now >= selection) return `Final rankings, released ${lastText}. The Playoff field is set.`;
  // Next Tuesday night, unless Selection Day comes first.
  const tue = new Date(now);
  tue.setDate(tue.getDate() + (((2 - tue.getDay()) + 7) % 7 || 7));
  const next = tue > selection
    ? `Selection Day, ${day(selection)}, at ${selection.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" })} (final rankings)`
    : `${tue.toLocaleDateString([], { weekday: "long" })} night, ${tue.toLocaleDateString([], { month: "short", day: "numeric" })}`;
  return `${lastText ? `Updated ${lastText}. ` : ""}Next update: ${next}.`;
}

// The update line for the Playoffs and Bracket tabs. Once ESPN has the
// seedings, the rankings are final whatever date they carry.
async function cfpLine() {
  try {
    const { rankings, seeds } = await loadCfpPolls();
    if (seeds) {
      const posted = new Date(seeds.date || seeds.lastUpdated || selectionDay());
      return `Final rankings, released ${posted.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}. The Playoff field is set.`;
    }
    return cfpUpdateLine(rankings);
  } catch (_) { return cfpUpdateLine(null); }
}

// The Playoffs tab: the committee's Top 25 as team-colored tiles, like the
// TV graphic, until the Playoff starts; then the real bracket.
async function renderCfpRankings(body) {
  body.innerHTML = `<div class="team-sched-note">Loading...</div>`;
  if (await playoffStarted().catch(() => false)) {
    // This season: the seeded bracket with each game's score. A past season
    // (no seedings in ESPN's feed by then): the games as ESPN lists them.
    if (!SEASON.past) {
      const bracket = await projectBracket().catch(() => null);
      if (bracket && bracket.official && bracket.seeds.length >= 12) return renderSeededBracket(body, bracket, "score");
    }
    return renderActualBracket(body);
  }
  let poll, colors;
  try {
    [poll, colors] = await Promise.all([loadCfpPoll(), loadFbsColors()]);
  } catch (e) {
    body.innerHTML = `<div class="team-sched-note">Couldn't load the rankings right now.</div>`;
    return;
  }
  if (!poll) {
    body.innerHTML = `<div class="team-sched-note">The committee's rankings aren't out yet. They're released Tuesday nights starting in early November.</div>`;
    return;
  }
  const tiles = poll.ranks.slice().sort((a, b) => a.current - b.current).slice(0, 25).map(r => {
    const t = r.team || {};
    const id = String(t.id || "");
    const name = t.location || t.nickname || t.shortDisplayName || t.name || t.displayName || "";
    const hex = /^[0-9a-f]{6}$/i.test(t.color || colors[id] || "") ? (t.color || colors[id]) : "334155";
    // ESPN's logos for dark backgrounds read best on a team-colored tile.
    const dark = id ? `https://a.espncdn.com/i/teamlogos/ncaa/500-dark/${id}.png` : "";
    const plain = teamLogoFrom(t);
    return `
      <div class="cfp-tile${isSecTeam(name) ? " sec" : ""}" style="--tile:#${hex}" title="#${r.current} ${escapeHtml(name)}${r.recordSummary ? ` · ${escapeHtml(r.recordSummary)}` : ""}">
        <span class="cfp-rank">${r.current}</span>
        ${dark || plain ? `<img src="${escapeHtml(dark || plain)}" alt="${escapeHtml(name)}" data-fixed-size onerror="if(this.dataset.f){this.style.visibility='hidden'}else{this.dataset.f=1;this.src='${escapeHtml(plain)}'}">` : `<span class="cfp-name">${escapeHtml(name)}</span>`}
      </div>`;
  }).join("");
  body.innerHTML = `
    <div class="rankings-caption">${escapeHtml(poll.headline || poll.name || "College Football Playoff Rankings")}</div>
    <div class="cfp-selection">${escapeHtml(await cfpLine())}</div>
    <div class="cfp-grid">${tiles}</div>`;
}

// The 12-team bracket's grid, from the seeds, with each Playoff game ESPN
// has played: winners move on, losers dim. label "seed" shows each team's
// seed; "score" shows its score once its game has kicked off.
function bracketCells(bracket, label) {
  const seedTeam = n => bracket.seeds[n - 1];
  const seedOf = t => bracket.seeds.findIndex(x => x.id === t.id) + 1;
  const play = (a, b) => {
    const g = a && b ? cfpGames.find(x => x.sides.some(s => s.id === a.id) && x.sides.some(s => s.id === b.id)) : null;
    const won = g && g.done ? g.sides.find(s => s.won) : null;
    const winner = won ? (won.id === a.id ? a : b) : null;
    const score = t => {
      const s = g && g.started && t ? g.sides.find(x => x.id === t.id) : null;
      return s && !isNaN(s.score) ? s.score : "";
    };
    return { a, b, winner, score };
  };
  const slot = (team, seed, game) => team
    ? `<div class="bk-team ${isSecTeam(team.name) ? "sec" : ""} ${game && game.winner && game.winner !== team ? "bk-lost" : ""}" title="${escapeHtml(team.name)}${team.rank ? ` · #${team.rank} in the rankings` : ""}${team.record ? ` · ${team.record}` : ""}">
        <span class="bk-seed">${label === "score" && game ? escapeHtml(String(game.score(team))) : (seed || "")}</span>
        ${team.logo ? `<img src="${team.logo}" alt="" onerror="this.style.visibility='hidden'">` : `<span class="bk-logo-gap"></span>`}
        <span class="bk-name">${shortenPickDisplay(team.name)}</span>
      </div>`
    : `<div class="bk-team empty"><span class="bk-seed"></span><span class="bk-name"></span></div>`;
  const game = g => `<div class="bk-game">${slot(g.a, g.a && seedOf(g.a), g)}${slot(g.b, g.b && seedOf(g.b), g)}</div>`;

  // Grid rows: each quarter of the bracket takes 2 rows; semis span 4, the final 8.
  const cells = [];
  const qfs = BRACKET_PODS.map(([bye, hi, lo], i) => {
    const r1 = play(seedTeam(lo), seedTeam(hi));
    const qf = play(r1.winner, seedTeam(bye));
    const row = `grid-row: ${i * 2 + 1} / span 2;`;
    cells.push(`<div class="bk-cell bk-r1" style="${row}">${game(r1)}</div>`);
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 2; ${row}"><span class="bk-stub"></span></div>`);
    cells.push(`<div class="bk-cell bk-qf" style="${row}">${game(qf)}</div>`);
    return qf;
  });
  const sfs = [0, 1].map(i => {
    const sf = play(qfs[i * 2].winner, qfs[i * 2 + 1].winner);
    const row = `grid-row: ${i * 4 + 1} / span 4;`;
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 4; ${row}"><span class="bk-join"></span></div>`);
    cells.push(`<div class="bk-cell bk-sf" style="${row}">${game(sf)}</div>`);
    return sf;
  });
  cells.push(`<div class="bk-cell bk-link" style="grid-column: 6; grid-row: 1 / span 8;"><span class="bk-join"></span></div>`);
  cells.push(`<div class="bk-cell bk-final" style="grid-row: 1 / span 8;"><div class="bk-trophy">&#127942;</div>${game(play(sfs[0].winner, sfs[1].winner))}</div>`);
  return { cells, slot };
}

// The Playoffs tab once the Playoff starts: the seeded bracket with scores.
async function renderSeededBracket(body, bracket, label) {
  await loadPostseason().catch(() => null);
  const { cells } = bracketCells(bracket, label);
  body.innerHTML = `
    <div class="rankings-caption">The ${SEASON.football} College Football Playoff, with each game's score</div>
    ${typeof openBracketChallenge === "function" ? `<button type="button" class="btn-ctrl bk-challenge" onclick="openBracketChallenge()">&#127942; CFP Bracket Challenge standings &rarr;</button>` : ""}
    <div class="bk-scroll bk-logos">
      <div class="bk-heads"><span>Round 1</span><span></span><span>Quarters</span><span></span><span>Semis</span><span></span><span>Final</span></div>
      <div class="bk-grid">${cells.join("")}</div>
    </div>`;
}

// The projected bracket from the committee's rankings (the Bracket tab,
// until the Playoff starts; then the Playoffs tab shows the real one).
async function renderProjectedBracket(body) {
  body.innerHTML = `<div class="team-sched-note">Loading...</div>`;
  let bracket;
  try {
    bracket = await projectBracket();
  } catch (e) {
    body.innerHTML = `<div class="team-sched-note">Couldn't load the rankings right now.</div>`;
    return;
  }
  if (!bracket || bracket.seeds.length < 12) {
    body.innerHTML = `<div class="team-sched-note">The committee's rankings aren't out yet. They're released Tuesday nights starting in early November.</div>`;
    return;
  }

  await loadPostseason().catch(() => null);
  const { cells, slot } = bracketCells(bracket, "seed");

  // Everyone else in the committee's top 25, under the bracket: the same
  // rank-and-logo boxes as the bracket, left to right.
  const rest = bracket.ranked.filter(t => !bracket.seeds.includes(t))
    .map(t => `<div class="bk-game">${slot(t, t.rank)}</div>`).join("");

  body.innerHTML = `
    <div class="rankings-caption">${bracket.official ? "The official Playoff bracket, as seeded on Selection Day." : "If the playoffs were today, this is probably what the bracket would be."}</div>
    ${bracket.official && typeof openBracketChallenge === "function" ? `<button type="button" class="btn-ctrl bk-challenge" onclick="openBracketChallenge()">&#127942; CFP Bracket Challenge &rarr;</button>` : ""}
    <div class="cfp-selection">${escapeHtml(await cfpLine())}</div>
    <div class="bk-scroll bk-logos">
      <div class="bk-heads"><span>Round 1</span><span></span><span>Quarters</span><span></span><span>Semis</span><span></span><span>Final</span></div>
      <div class="bk-grid">${cells.join("")}</div>
    </div>
    ${rest ? `<div class="hub-sub-title bk-rest-title">Rest of the Top 25</div>
    <div class="bk-logos rank-tiles">${rest}</div>` : ""}`;
}

// A past season's Playoff as it was played, from ESPN's Playoff games:
// each team's score where the seed goes, the loser dimmed.
async function renderActualBracket(body) {
  const { byWeek } = await loadPostseason();
  const noteOf = ev => [...((((ev.competitions || [])[0]) || {}).notes || []), ...(ev.notes || [])].map(n => n.headline || n.text || "").join(" ");
  const round = w => (byWeek[w] || []).filter(ev => /playoff|cfp/i.test(noteOf(ev))).map(ev => {
    const teams = ((((ev.competitions || [])[0]) || {}).competitors || []).map(c => {
      const t = c.team || {};
      return { id: String(t.id || ""), name: t.location || t.shortDisplayName || t.name || "", logo: teamLogoFrom(t), score: c.score, won: !!c.winner };
    });
    const decided = teams.some(t => t.won);
    teams.forEach(t => { t.lost = decided && !t.won; });
    return { teams, winner: teams.find(t => t.won) || null };
  });
  const r1 = round(RW + 1), qf = round(RW + 2), sf = round(RW + 3), fin = round(RW + 4);
  if (!r1.length && !qf.length) {
    body.innerHTML = `<div class="team-sched-note">ESPN doesn't have this season's Playoff games.</div>`;
    return;
  }
  const has = (g, team) => !!(g && team && g.teams.some(t => t.id === team.id));
  // The quarterfinals in bracket order: as the semifinals paired them.
  const order = [];
  sf.forEach(s => s.teams.forEach(t => { const q = qf.find(g => has(g, t)); if (q && !order.includes(q)) order.push(q); }));
  qf.forEach(q => { if (!order.includes(q)) order.push(q); });

  const slot = t => t
    ? `<div class="bk-team ${isSecTeam(t.name) ? "sec" : ""} ${t.lost ? "bk-lost" : ""}" title="${escapeHtml(t.name)}">
        <span class="bk-seed">${escapeHtml(t.score ?? "")}</span>
        ${t.logo ? `<img src="${t.logo}" alt="" onerror="this.style.visibility='hidden'">` : `<span class="bk-logo-gap"></span>`}
        <span class="bk-name">${shortenPickDisplay(t.name)}</span>
      </div>`
    : `<div class="bk-team empty"><span class="bk-seed"></span><span class="bk-name"></span></div>`;
  const game = (top, bottom) => `<div class="bk-game">${slot(top)}${slot(bottom)}</div>`;
  const inGame = (g, team) => g && team ? g.teams.find(t => t.id === team.id) : null;

  const cells = [];
  [0, 1, 2, 3].forEach(i => {
    const q = order[i];
    const feeder = q ? r1.find(g => g.winner && has(q, g.winner)) : null;
    const fromR1 = feeder ? inGame(q, feeder.winner) : null;
    const bye = q ? q.teams.find(t => t !== fromR1) : null;
    const row = `grid-row: ${i * 2 + 1} / span 2;`;
    cells.push(`<div class="bk-cell bk-r1" style="${row}">${feeder ? game(feeder.teams[0], feeder.teams[1]) : game(null, null)}</div>`);
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 2; ${row}"><span class="bk-stub"></span></div>`);
    cells.push(`<div class="bk-cell bk-qf" style="${row}">${q ? game(fromR1 || q.teams[0], fromR1 ? bye : q.teams[1]) : game(null, null)}</div>`);
  });
  const semis = [0, 1].map(i => {
    const a = order[i * 2] && order[i * 2].winner, b = order[i * 2 + 1] && order[i * 2 + 1].winner;
    return sf.find(s => has(s, a) || has(s, b)) || null;
  });
  semis.forEach((s, i) => {
    const row = `grid-row: ${i * 4 + 1} / span 4;`;
    const a = order[i * 2] && order[i * 2].winner;
    const top = s ? (inGame(s, a) || s.teams[0]) : null;
    cells.push(`<div class="bk-cell bk-link" style="grid-column: 4; ${row}"><span class="bk-join"></span></div>`);
    cells.push(`<div class="bk-cell bk-sf" style="${row}">${s ? game(top, s.teams.find(t => t !== top)) : game(null, null)}</div>`);
  });
  const f = fin[0];
  const fTop = f ? (inGame(f, semis[0] && semis[0].winner) || f.teams[0]) : null;
  cells.push(`<div class="bk-cell bk-link" style="grid-column: 6; grid-row: 1 / span 8;"><span class="bk-join"></span></div>`);
  cells.push(`<div class="bk-cell bk-final" style="grid-row: 1 / span 8;"><div class="bk-trophy">&#127942;</div>${f ? game(fTop, f.teams.find(t => t !== fTop)) : game(null, null)}</div>`);

  body.innerHTML = `
    <div class="rankings-caption">The ${SEASON.football} College Football Playoff, with each game's score</div>
    ${typeof openBracketChallenge === "function" ? `<button type="button" class="btn-ctrl bk-challenge" onclick="openBracketChallenge()">&#127942; CFP Bracket Challenge standings &rarr;</button>` : ""}
    <div class="bk-scroll bk-logos">
      <div class="bk-heads"><span>Round 1</span><span></span><span>Quarters</span><span></span><span>Semis</span><span></span><span>Final</span></div>
      <div class="bk-grid">${cells.join("")}</div>
    </div>`;
}

// Rankings tabs in the Week Info Hub. Tapping the open tab closes it.
let openRankTab = null;
function showRankTab(tab) {
  const panel = document.getElementById("rankingsPanel");
  if (!panel) return;
  openRankTab = openRankTab === tab ? null : tab;
  document.querySelectorAll(".rank-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === openRankTab));
  if (!openRankTab) {
    panel.style.display = "none";
    return;
  }
  panel.style.display = "";
  // Each tap renders into its own box, so a slow tab that finishes late
  // can't cover the one picked after it.
  const box = document.createElement("div");
  box.innerHTML = `<div class="team-sched-note">Loading...</div>`;
  panel.replaceChildren(box);
  if (openRankTab === "cfp") renderCfpRankings(box);
  else if (openRankTab === "bracket") renderProjectedBracket(box);
  else if (openRankTab === "top25") renderRankings(box);
  else renderStandings(box);
}

// Finds every team entry however ESPN nests conferences or divisions.
function collectStandingsEntries(node, out) {
  if (!node || typeof node !== "object") return;
  if (node.standings && Array.isArray(node.standings.entries)) {
    node.standings.entries.forEach(e => out.push(e));
  }
  Object.values(node).forEach(v => {
    if (Array.isArray(v)) v.forEach(x => collectStandingsEntries(x, out));
    else if (v && typeof v === "object") collectStandingsEntries(v, out);
  });
}

function statDisplay(stats, matcher) {
  const st = (stats || []).find(matcher);
  if (!st) return "";
  return st.displayValue || st.summary || (st.value !== undefined ? String(st.value) : "");
}

function parseWL(str) {
  const m = /^(\d+)-(\d+)/.exec(str || "");
  return m ? { w: parseInt(m[1], 10), l: parseInt(m[2], 10) } : { w: 0, l: 0 };
}

function openStandings() {
  showInfoModal("SEC Standings");
  renderStandings(document.getElementById("infoBody"));
}

// SEC teams in standings order: conference win %, then conference wins,
// then overall wins. place is the team's spot in that list, shared with any
// team on the same conference record (tied is true for those).
async function loadSecStandings() {
  if (!infoCache.standings) {
    infoCache.standings = await fetchFirstOk([
      `https://site.api.espn.com/apis/v2/sports/football/college-football/standings?group=8&season=${SEASON.football}`,
      `https://site.web.api.espn.com/apis/v2/sports/football/college-football/standings?group=8&season=${SEASON.football}`
    ]);
  }
  const entries = [];
  collectStandingsEntries(infoCache.standings, entries);
  if (entries.length === 0) throw new Error("empty");

  const rows = entries.map(e => {
    const t = e.team || {};
    const overall = statDisplay(e.stats, s => /^overall$/i.test(s.name || s.type || ""));
    const conf = statDisplay(e.stats, s =>
      /^(vs\.?\s?conf(erence)?|conference)$/i.test(s.name || "") ||
      (/conf/i.test(s.name || s.type || "") && !/behind|pct|percent|point|win|rank/i.test(s.name || s.type || "")));
    return {
      id: t.id !== undefined ? String(t.id) : "",
      name: t.shortDisplayName || t.displayName || t.name || "",
      logo: teamLogoFrom(t),
      overall,
      conf,
      c: parseWL(conf),
      o: parseWL(overall)
    };
  });

  // Conference win %, then conference wins, then overall wins.
  const pct = r => r.c.w + r.c.l ? r.c.w / (r.c.w + r.c.l) : 0;
  rows.sort((a, b) => (pct(b) - pct(a)) || (b.c.w - a.c.w) || (b.o.w - a.o.w));
  // Teams with the same conference record share a place, and the next
  // place skips past them, the usual sports way: 1, T-2, T-2, T-2, 5.
  // (The SEC's tiebreakers would split them; this list doesn't try.)
  const sameRecord = (a, b) => a && b && a.c.w === b.c.w && a.c.l === b.c.l;
  rows.forEach((r, i) => {
    r.place = i > 0 && sameRecord(r, rows[i - 1]) ? rows[i - 1].place : i + 1;
  });
  rows.forEach((r, i) => { r.tied = sameRecord(r, rows[i - 1]) || sameRecord(r, rows[i + 1]); });
  return rows;
}

async function renderStandings(body) {
  try {
    const rows = await loadSecStandings();

    body.innerHTML = `
      <div class="info-row standings-row head"><span></span><span>Team</span><span class="info-meta">Conf</span><span class="info-meta">Overall</span></div>
      ${rows.map(r => `
        <div class="info-row standings-row">
          <span class="info-rank">${r.tied ? "T-" : ""}${r.place}</span>
          ${infoTeamHtml(r.name, r.logo)}
          <span class="info-meta" style="color: var(--text-main);">${r.conf || "-"}</span>
          <span class="info-meta">${r.overall || "-"}</span>
        </div>`).join("")}
    `;
  } catch (err) {
    console.error("Standings error:", err);
    body.innerHTML = `<div class="team-sched-note">Couldn't load the standings right now.</div>`;
  }
}

function schedScore(s) {
  if (s === null || s === undefined) return "";
  if (typeof s === "object") return String(s.displayValue !== undefined ? s.displayValue : (s.value !== undefined ? s.value : ""));
  return String(s);
}

// A team's full season from ESPN, scrolled to the current week. Byes are any
// missing week between its first and last game.
function openTeamSchedule(teamId, teamName, teamLogo) {
  const body = document.getElementById("teamSchedBody");
  const title = document.getElementById("teamSchedTitle");
  const logo = document.getElementById("teamSchedLogo");

  title.textContent = teamName || "Team Schedule";
  if (teamLogo) {
    logo.src = teamLogo;
    logo.style.display = "block";
    logo.onerror = () => { logo.style.display = "none"; };
  } else {
    logo.style.display = "none";
  }
  document.getElementById("teamSchedOverlay").style.display = "flex";
  renderTeamSchedule(body, teamId, (record, standing) => {
    title.innerHTML = `${teamName}<small>${record}${standing ? " | " + standing : ""}</small>`;
  }, true);
}

// Fills body with a team's schedule. onRecord(record, standing) gets the
// team's record line; autoScroll centers the current week in body.
// opts.compact draws the short side-by-side version used in game details,
// with opts.eventId's row highlighted instead of the current week.
async function renderTeamSchedule(body, teamId, onRecord, autoScroll, opts = {}) {
  body.innerHTML = `<div class="team-sched-note">Loading schedule...</div>`;
  try {
    if (!teamScheduleCache[teamId]) {
      teamScheduleCache[teamId] = await fetchTeamSchedule(`https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/${teamId}/schedule?season=${SEASON.football}`);
    }
    const data = teamScheduleCache[teamId];
    const events = (data.events || []).slice().sort((a, b) => new Date(a.date) - new Date(b.date));

    if (data.team && data.team.recordSummary && onRecord) {
      onRecord(data.team.recordSummary, data.team.standingSummary || "");
    }

    if (events.length === 0) {
      body.innerHTML = `<div class="team-sched-note">No schedule available.</div>`;
      return;
    }

    // Games without an ESPN week number are placed by date.
    const windows = scheduleOptions.weekWindows();
    const DAY = 24 * 60 * 60 * 1000;
    const weekOfDate = (d) => {
      const hit = windows.find(w => d >= new Date(w.min.getTime() - 2 * DAY) && d <= new Date(w.max.getTime() + 2 * DAY));
      return hit ? hit.week : null;
    };

    const items = events.map(ev => {
      const comp = (ev.competitions || [])[0] || {};
      const competitors = comp.competitors || [];
      const me = competitors.find(c => String((c.team && c.team.id) || c.id) === String(teamId));
      const opp = competitors.find(c => c !== me);
      const oppTeam = (opp && opp.team) || {};
      const oppName = oppTeam.shortDisplayName || oppTeam.displayName || oppTeam.name || "TBD";
      const oppLogo = teamLogoFrom(oppTeam);
      const prefix = comp.neutralSite ? "vs" : (me && me.homeAway === "away" ? "@" : "vs");

      const d = new Date(ev.date);
      const validDate = !isNaN(d.getTime());
      const dateText = validDate ? d.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" }) : "TBD";
      const week = (ev.week && ev.week.number) ? ev.week.number : (validDate ? weekOfDate(d) : null);

      const statusType = (comp.status && comp.status.type) || {};
      let resultHtml;
      if (statusType.completed === true && me && opp) {
        const won = me.winner === true;
        const lost = opp.winner === true;
        resultHtml = `<span class="team-sched-result ${won ? "win" : (lost ? "loss" : "")}">${won ? "W" : (lost ? "L" : "T")} ${schedScore(me.score)}-${schedScore(opp.score)}</span>`;
      } else if (statusType.state === "in") {
        resultHtml = `<span class="team-sched-result" style="color: var(--accent-gold);">Live</span>`;
      } else {
        resultHtml = `<span class="team-sched-result">${validDate ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}</span>`;
      }

      const oppShort = oppTeam.abbreviation || shortenPickDisplay(oppName);
      let miniResult;
      if (statusType.completed === true && me && opp) {
        const won = me.winner === true, lost = opp.winner === true;
        miniResult = `<b class="${won ? "win" : (lost ? "loss" : "")}">${won ? "W" : (lost ? "L" : "T")} ${schedScore(me.score)}-${schedScore(opp.score)}</b>`;
      } else if (statusType.state === "in") {
        miniResult = `<b style="color: var(--accent-gold);">Live</b>`;
      } else {
        // "12PM" or "3:30PM", to leave room for the opponent. ESPN marks
        // unset kickoffs with timeValid false (they'd read 12AM).
        const timeSet = validDate && comp.timeValid !== false && !(d.getHours() === 0 && d.getMinutes() === 0);
        miniResult = timeSet ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(":00", "").replace(/\s/g, "") : "TBD";
      }

      return {
        week,
        eventId: String(ev.id),
        sortTime: validDate ? d.getTime() : Infinity,
        mini: `<span class="d">${validDate ? `${d.getMonth() + 1}/${d.getDate()}` : ""}</span><span class="o">${prefix} ${oppShort}</span><span class="r">${miniResult}</span>`,
        html: `
          <span class="team-sched-date">${dateText}</span>
          <span class="team-sched-opp">
            ${oppLogo ? `<img src="${oppLogo}" alt="" onerror="this.style.display='none'">` : ""}
            <span>${prefix} ${oppName}</span>
          </span>
          ${resultHtml}`
      };
    });

    const playedWeeks = items.map(it => it.week).filter(w => w !== null && w >= 1 && w <= TOTAL_WEEKS);
    if (playedWeeks.length > 0) {
      const have = new Set(playedWeeks);
      for (let w = Math.min(...playedWeeks); w <= Math.max(...playedWeeks); w++) {
        if (have.has(w)) continue;
        const win = windows.find(x => x.week === w);
        let byeDate = win ? win.modal : null;
        if (!byeDate && scheduleOptions.estimateByes) {
          const prev = items.filter(it => it.week !== null && it.week < w && isFinite(it.sortTime))
            .sort((a, b) => b.sortTime - a.sortTime)[0];
          if (prev) byeDate = new Date(prev.sortTime + (w - prev.week) * 7 * DAY);
        }
        if (!byeDate) continue;
        items.push({
          week: w,
          bye: true,
          sortTime: byeDate.getTime(),
          mini: `<span class="d">${byeDate.getMonth() + 1}/${byeDate.getDate()}</span><span class="o">Bye</span><span class="r"></span>`,
          html: `
            <span class="team-sched-date">${byeDate.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" })}</span>
            <span class="team-sched-opp"><span style="font-style: italic;">Bye Week</span></span>
            <span class="team-sched-result"></span>`
        });
      }
    }

    items.sort((a, b) => a.sortTime - b.sortTime);

    if (opts.compact) {
      body.innerHTML = items.map(it => `<div class="mini-sched-row${it.bye ? " bye" : ""}${opts.eventId && it.eventId === String(opts.eventId) ? " now" : ""}">${it.mini}</div>`).join("");
      return;
    }

    const currentWeek = scheduleOptions.currentWeek();
    body.innerHTML = items.map(it => `
      <div class="team-sched-row ${it.week !== null && it.week === currentWeek ? "current-week" : ""}">${it.html}</div>
    `).join("");

    const currentRow = autoScroll && body.querySelector(".current-week");
    if (currentRow) {
      body.scrollTop = Math.max(0, currentRow.offsetTop - body.clientHeight / 2 + currentRow.offsetHeight / 2);
    }
  } catch (err) {
    console.error("Team schedule error:", err);
    body.innerHTML = `<div class="team-sched-note">Couldn't load this schedule right now.</div>`;
  }
}

// ---- Game extras: TV network, weather, and the game details popup ----

// "CBS" or "ESPN/ESPN2" from a scoreboard competition, or "".
function tvNetwork(comp) {
  const names = [];
  (comp.broadcasts || []).forEach(b => (b.names || []).forEach(n => names.push(n)));
  if (names.length === 0) {
    (comp.geoBroadcasts || []).forEach(b => {
      const n = b.media && (b.media.shortName || b.media.name);
      if (n) names.push(n);
    });
  }
  return [...new Set(names)].slice(0, 2).join("/");
}

// The first network only, shortened to fit the grid: "SECN", "ESPN2".
function shortNetwork(comp) {
  const first = (tvNetwork(comp) || "").split("/")[0].trim();
  return first.replace(/^SEC Network\+$/i, "SECN+").replace(/^SEC Network$/i, "SECN");
}

// An emoji for a forecast's wording. Clear skies get a moon for night games.
function weatherIcon(desc, date) {
  const d = (desc || "").toLowerCase();
  if (/thunder|storm|lightning/.test(d)) return "⛈️";
  if (/snow|flurr|sleet|ice|wintry/.test(d)) return "🌨️";
  if (/rain|shower|drizzle/.test(d)) return "🌧️";
  if (/fog|haze|mist|smoke/.test(d)) return "🌫️";
  if (/wind|breez|gust/.test(d)) return "💨";
  const night = date instanceof Date && !isNaN(date.getTime()) && (date.getHours() >= 18 || date.getHours() < 6);
  if (/mostly sunny|mostly clear/.test(d)) return night ? "🌙" : "🌤️";
  if (/partly|intermittent|few clouds|scattered/.test(d)) return "⛅";
  if (/cloud|overcast|dreary/.test(d)) return "☁️";
  if (/moon/.test(d)) return "🌙";
  if (/^hot/.test(d)) return "🥵";
  if (/^cold/.test(d)) return "🥶";
  if (/sun|clear|fair/.test(d)) return night ? "🌙" : "☀️";
  return "";
}

// ESPN's forecasts come from AccuWeather, whose condition codes these are.
const WEATHER_CODES = {
  1: "Sunny", 2: "Mostly sunny", 3: "Partly sunny", 4: "Intermittent clouds", 5: "Hazy sunshine",
  6: "Mostly cloudy", 7: "Cloudy", 8: "Overcast", 11: "Fog", 12: "Showers",
  13: "Mostly cloudy with showers", 14: "Partly sunny with showers", 15: "Thunderstorms",
  16: "Mostly cloudy with thunderstorms", 17: "Partly sunny with thunderstorms", 18: "Rain",
  19: "Flurries", 20: "Mostly cloudy with flurries", 21: "Partly sunny with flurries", 22: "Snow",
  23: "Mostly cloudy with snow", 24: "Ice", 25: "Sleet", 26: "Freezing rain", 29: "Rain and snow",
  30: "Hot", 31: "Cold", 32: "Windy", 33: "Clear", 34: "Mostly clear", 35: "Partly cloudy",
  36: "Intermittent clouds", 37: "Hazy moonlight", 38: "Mostly cloudy", 39: "Partly cloudy with showers",
  40: "Mostly cloudy with showers", 41: "Partly cloudy with thunderstorms", 42: "Mostly cloudy with thunderstorms",
  43: "Mostly cloudy with flurries", 44: "Mostly cloudy with snow"
};

function conditionText(code) {
  return WEATHER_CODES[parseInt(code, 10)] || "";
}

// A simple dome for indoor stadiums.
const DOME_ICON = `<svg class="dome-icon" viewBox="0 0 24 16" aria-hidden="true"><path d="M2 14 A10 10 0 0 1 22 14 Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 4 V14 M7 6.5 Q9 10 9 14 M17 6.5 Q15 10 15 14" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1 14.5 H23" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

// A short forecast note for outdoor games, only when it's worth knowing:
// rain, storms, snow, wind, or temperatures at either extreme.
function weatherNote(ev, comp) {
  const w = ev.weather || comp.weather;
  if (!w || (comp.venue && comp.venue.indoor === true)) return "";
  const desc = (w.displayValue || w.conditionDescription || "").toLowerCase();
  const temp = parseInt(w.temperature !== undefined ? w.temperature : w.highTemperature, 10);
  let icon = "";
  if (/thunder|storm/.test(desc)) icon = "⛈";
  else if (/snow|flurr|sleet|ice/.test(desc)) icon = "❄";
  else if (/rain|shower|drizzle/.test(desc)) icon = "🌧";
  else if (/wind/.test(desc)) icon = "💨";
  else if (!isNaN(temp) && temp <= 40) icon = "🥶";
  else if (!isNaN(temp) && temp >= 90) icon = "🥵";
  if (!icon) return "";
  return isNaN(temp) ? icon : `${icon} ${temp}°`;
}

const gameSummaryCache = {};

// Scoreboard events by id, so the details popup can show the line, TV and
// weather. Pages that fetch the scoreboard themselves call rememberEvents.
const scoreboardEvents = {};

function rememberEvents(events) {
  (events || []).forEach(ev => { if (ev && ev.id !== undefined) scoreboardEvents[String(ev.id)] = ev; });
}

function findScoreboardEvent(eventId) {
  if (scoreboardEvents[eventId]) return scoreboardEvents[eventId];
  for (const entry of Object.values(espnRawCache)) {
    const ev = ((entry && entry.data && entry.data.events) || []).find(e => String(e.id) === String(eventId));
    if (ev) return ev;
  }
  return null;
}

function detailsTeamCell(team) {
  const logo = teamLogoFrom(team);
  return `<span class="info-team">${logo ? `<img src="${logo}" alt="" onerror="this.style.display='none'">` : ""}<span>${shortenPickDisplay(team.shortDisplayName || team.displayName || team.abbreviation || "")}</span></span>`;
}

// Everything about one game: where, when and the line up top, then tabs for
// the game itself, both teams' schedules, the Top 25 and the SEC standings.
// openGameDetails shows it in the popup; renderGameDetails fills any element.
function openGameDetails(eventId, title) {
  showInfoModal(title || "Game Details");
  document.querySelector("#infoOverlay .team-sched-modal").style.maxWidth = "560px";
  renderGameDetails(document.getElementById("infoBody"), eventId);
}

async function renderGameDetails(body, eventId) {
  body.innerHTML = `<div class="team-sched-note">Loading...</div>`;

  let s = null;
  try {
    if (!gameSummaryCache[eventId]) {
      const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=${eventId}`);
      if (!res.ok) throw new Error("bad response");
      gameSummaryCache[eventId] = await res.json();
    }
    s = gameSummaryCache[eventId];
  } catch (err) {
    console.error("Game details error:", err);
  }

  const ev = findScoreboardEvent(eventId) || {};
  const sbComp = (ev.competitions && ev.competitions[0]) || {};
  const comp = (s && s.header && s.header.competitions && s.header.competitions[0]) || sbComp;
  const competitors = comp.competitors || [];
  const away = competitors.find(c => c.homeAway === "away") || competitors[0] || {};
  const home = competitors.find(c => c.homeAway === "home") || competitors[1] || {};
  const state = (comp.status && comp.status.type && comp.status.type.state) || "pre";

  // Everything shows at once: the game (or preview), then both schedules
  // side by side, each headed by its AP rank and SEC place.
  const sections = [];
  if (s && state !== "pre") sections.push(...gameSections(s, away, home, state, comp));
  if (s && state === "pre") sections.push(...pregameSections(s, away, home));

  const teams = [away, home].filter(c => c.team && c.team.id);
  const scheduleCol = c => {
    const t = c.team;
    // The summary lists the rank as "rank"; the scoreboard as curatedRank.
    const sbTeam = (sbComp.competitors || []).find(x => x.team && String(x.team.id) === String(t.id)) || {};
    const rank = Number((c.curatedRank && c.curatedRank.current) || c.rank || (sbTeam.curatedRank && sbTeam.curatedRank.current));
    const logo = teamLogoFrom(t);
    return `<div class="sched-col" data-team="${t.id}">
        <div class="sched-col-head">
          ${logo ? `<img src="${logo}" alt="" onerror="this.style.display='none'">` : ""}
          <div class="sched-col-lines">
            <span class="sched-rec"></span>
            <span>${rank >= 1 && rank <= 25 ? `#${rank} Nationally` : "Unranked Nationally"}</span>
            <span class="sched-place"></span>
          </div>
        </div>
        <div class="sched-mini-list"><div class="team-sched-note">Loading...</div></div>
      </div>`;
  };
  if (teams.length) sections.push(`<div class="sched-box"><div class="details-heading">Schedules</div><div class="sched-pair">${teams.map(scheduleCol).join("")}</div></div>`);

  body.innerHTML = `
    ${gameInfoHtml(s, ev, sbComp, comp)}
    <div class="series-box">
      <div class="series-heading">Series History</div>
      <div class="series-lines"><div class="series-line">Loading...</div></div>
    </div>
    <div class="pod-links" style="display: none;"></div>
    <div class="stat-ranks" style="display: none;"></div>
    ${s ? "" : `<div class="team-sched-note">Couldn't load this game's details right now.</div>`}
    ${sections.join("")}`;

  teams.forEach(c => {
    const t = c.team;
    const col = body.querySelector(`.sched-col[data-team="${t.id}"]`);
    if (!col) return;
    renderTeamSchedule(col.querySelector(".sched-mini-list"), t.id, async (record, standing) => {
      // SEC teams: overall (conference) record and their spot in the SEC
      // Standings list, so the two always match. Anyone else: ESPN's summary.
      let place = standing, conf = "";
      try {
        const names = [t.location, t.shortDisplayName, t.displayName, t.name].filter(Boolean).map(normalizeTeam);
        const row = (await loadSecStandings()).find(r => (r.id && r.id === String(t.id)) || names.includes(normalizeTeam(r.name)));
        if (row) { place = `${row.tied ? "T-" : "#"}${row.place} SEC`; conf = row.conf; }
      } catch (e) {}
      col.querySelector(".sched-rec").textContent = `${record || ""}${conf && conf !== "-" ? ` (${conf})` : ""}`;
      col.querySelector(".sched-place").textContent = place || "";
    }, false, { compact: true, eventId });
  });
  fillSeries(body, away.team, home.team, finishedKickoff(comp));
  fillPodLinks(body, away.team, home.team, comp.date || ev.date, (ev.week && ev.week.number) || (s && s.header && s.header.week) || null);
  fillStatRanks(body, away.team, home.team);
}

// Where, when, TV and the betting line, from the summary or the scoreboard.
function gameInfoHtml(s, ev, sbComp, comp) {
  const info = (s && s.gameInfo) || {};
  const rows = [];

  const venue = info.venue || sbComp.venue || {};
  const city = venue.address ? [venue.address.city, venue.address.state].filter(Boolean).join(", ") : "";
  const where = [venue.fullName, city].filter(Boolean).join(", ");
  const date = new Date(comp.date || ev.date || sbComp.date);

  // Indoor games get the dome icon and no forecast; outdoor games get an
  // icon for the conditions, then the temperature and the forecast text.
  const indoor = venue.indoor === true || (sbComp.venue && sbComp.venue.indoor === true);
  // The summary's forecast often has only a temperature and a condition
  // code, so the wording falls back to the scoreboard's, then to the code.
  const forecasts = [info.weather, ev.weather, sbComp.weather].filter(Boolean);
  const pickField = (...keys) => {
    for (const f of forecasts) for (const k of keys) if (f[k] !== undefined && f[k] !== null && f[k] !== "") return f[k];
    return undefined;
  };
  let weather = "";
  if (indoor) {
    weather = `<span class="weather-chip">${DOME_ICON} Indoors</span>`;
  } else if (forecasts.length) {
    const conditionId = pickField("conditionId");
    const desc = pickField("displayValue", "conditionDescription") || conditionText(conditionId);
    const temp = pickField("temperature", "highTemperature");
    const icon = weatherIcon(desc, date);
    if (temp !== undefined || desc) {
      weather = `<span class="weather-chip">${icon ? `<span class="weather-icon">${icon}</span>` : ""}${temp !== undefined ? `${temp}°` : ""}${desc ? ` ${desc}` : ""}</span>`;
    }
  }
  if (where || weather) rows.push(["Where", [where, weather].filter(Boolean).join(" · ")]);

  const when = [];
  if (!isNaN(date.getTime())) {
    when.push(date.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" }));
    when.push(date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" }));
  }
  const tv = tvNetwork(sbComp) || tvNetwork(comp);
  if (tv) when.push(tv);
  if (when.length) rows.push(["When", when.join(" · ")]);

  const pick = (s && s.pickcenter && s.pickcenter[0]) || (sbComp.odds && sbComp.odds[0]) || null;
  if (pick && (pick.details || pick.overUnder)) {
    rows.push(["Line", [pick.details, pick.overUnder ? `O/U ${pick.overUnder}` : ""].filter(Boolean).join(" · ")]);
  }

  if (!rows.length) return "";
  return `<div class="details-info">${rows.map(([k, v]) => `<div class="details-info-row"><span class="details-info-label">${k}</span><span>${v}</span></div>`).join("")}</div>`;
}

// ---- All-time series, from CollegeFootballData.com ----
// The "series" Supabase Edge Function asks CFBD with the show's hidden key
// and caches each matchup for a day. Team names are CFBD's school names,
// which match ESPN's "location" names ("LSU", "Ole Miss", "Texas A&M").

const seriesCache = {};
const seriesName = t => (t && (t.location || t.shortDisplayName || t.displayName)) || "";

// finished: kickoff time of a game between them that's over, so the function
// knows to fetch fresh history once if its saved copy is older than that game.
async function loadSeries(name1, name2, finished) {
  const key = [name1, name2].sort().join("|");
  if (!seriesCache[key]) {
    seriesCache[key] = supabaseClient.functions.invoke("series", { body: { team1: name1, team2: name2, finished: finished || "" } })
      .then(({ data, error }) => {
        if (error || !data || !Array.isArray(data.games)) throw error || new Error("no series data");
        return data;
      });
    seriesCache[key].catch(() => { delete seriesCache[key]; });
  }
  return seriesCache[key];
}

// Start loading series history, the episode list and the stat rankings in
// the background, so the details popup usually has them ready by the time
// someone taps it.
function preloadDetails(eventIds) {
  setTimeout(() => {
    loadEpisodes().catch(() => {});
    loadTeamStats().catch(() => {});
    (eventIds || []).forEach(id => {
      const ev = id && findScoreboardEvent(String(id));
      const comp = ev && ev.competitions && ev.competitions[0];
      const teams = ((comp && comp.competitors) || []).map(c => seriesName(c.team));
      if (teams.length === 2 && teams.every(Boolean)) loadSeries(teams[0], teams[1], finishedKickoff(comp)).catch(() => {});
    });
  }, 500);
}

// Series the two schools count differently. The other side's record is
// worked out from the games each time, so it stays right in future seasons.
const DISPUTED_SERIES = [
  {
    teams: ["Florida", "Georgia"],
    season: 1904,
    note: altRecord => `Georgia counts a 1904 win that Florida doesn't. Without it: ${altRecord}.`
  }
];

// "LSU leads 33-23-1", or "Series tied 10-10".
function seriesCounts(played, nameA, won) {
  let a = 0, b = 0, ties = 0;
  played.forEach(g => {
    if (g.homeScore === g.awayScore) ties++;
    else if (won(g, nameA)) a++;
    else b++;
  });
  return { a, b, ties };
}

function seriesRecordText(played, nameA, nameB, won) {
  const { a, b, ties } = seriesCounts(played, nameA, won);
  const tieText = ties ? `-${ties}` : "";
  return a === b ? `Series tied ${a}-${b}${tieText}`
    : a > b ? `${nameA} leads ${a}-${b}${tieText}` : `${nameB} leads ${b}-${a}${tieText}`;
}

// What the Series History box shows: win counts for the bar, first and last
// meeting, current streak, and a note for disputed series.
function seriesSummary(data, nameA, nameB) {
  const played = data.games
    .filter(g => g.homeScore !== null && g.homeScore !== undefined && g.awayScore !== null && g.awayScore !== undefined)
    .sort((x, y) => (x.season - y.season) || (new Date(x.date) - new Date(y.date)));
  if (!played.length) return null;

  const won = (g, team) => g.winner ? g.winner === team : (g.homeTeam === team ? g.homeScore > g.awayScore : g.awayScore > g.homeScore);
  const isTie = g => g.homeScore === g.awayScore;

  // Only noted when the disputed game is actually in the data.
  let note = "";
  const dispute = DISPUTED_SERIES.find(d => d.teams.includes(nameA) && d.teams.includes(nameB));
  if (dispute && played.some(g => g.season === dispute.season)) {
    note = dispute.note(seriesRecordText(played.filter(g => g.season !== dispute.season), nameA, nameB, won));
  }

  const latest = played[played.length - 1];
  const hi = Math.max(latest.homeScore, latest.awayScore), lo = Math.min(latest.homeScore, latest.awayScore);
  const lastWinner = isTie(latest) ? null : (won(latest, nameA) ? nameA : nameB);

  // Same winner in a row, ending with the latest game.
  let streak = "Last game was a tie";
  if (lastWinner) {
    let n = 0;
    for (let i = played.length - 1; i >= 0 && !isTie(played[i]) && won(played[i], lastWinner); i--) n++;
    streak = n > 1 ? `${lastWinner} has won ${n} straight` : `${lastWinner} won the last one`;
  }

  return {
    meetings: String(played.length),
    first: String(played[0].season),
    last: `${latest.season} ${lastWinner ? `${lastWinner} won ${hi}-${lo}` : `Tied ${hi}-${lo}`}`,
    counts: seriesCounts(played, nameA, won),
    streak,
    note
  };
}

// Team colors for the bar, from ESPN. A color too dark to see on the card
// uses the team's alternate color, and if the two teams still look alike
// the second team switches too.
const HEX = /^[0-9a-f]{6}$/i;
const rgbOf = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const colorGap = (c1, c2) => {
  const [x, y] = [rgbOf(c1), rgbOf(c2)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const colorsTooClose = (c1, c2) => colorGap(c1, c2) < 90;
const tooDark = c => colorGap(c, "#162032") < 75 || rgbOf(c).reduce((sum, v) => sum + v, 0) < 120;

function teamColors(t) {
  return [t && t.color, t && t.alternateColor].filter(c => c && HEX.test(c)).map(c => `#${c}`);
}

function barColors(teamA, teamB) {
  const pick = (options, avoid) => options.find(c => !tooDark(c) && !(avoid && colorsTooClose(c, avoid)));
  const a = pick(teamColors(teamA)) || "#60a5fa";
  const b = pick(teamColors(teamB), a) || (colorsTooClose(a, "#fbbf24") ? "#f8fafc" : "#fbbf24");
  return [a, b];
}

// A finished game's kickoff time, or "" if it hasn't been played.
function finishedKickoff(comp) {
  const state = comp && comp.status && comp.status.type && comp.status.type.state;
  return state === "post" && comp.date ? comp.date : "";
}

const SERIES_WAIT = 10000;

async function fillSeries(body, teamA, teamB, finished) {
  const box = body.querySelector(".series-box");
  if (!box) return;
  const nameA = seriesName(teamA), nameB = seriesName(teamB);
  if (!nameA || !nameB) { box.remove(); return; }
  // After 10 seconds with no answer, say so instead of "Loading..." forever.
  const slow = setTimeout(() => {
    const lines = box.querySelector(".series-lines");
    if (lines && !box.querySelector(".series-bar")) lines.innerHTML = `<div class="series-line">Series history unavailable right now.</div>`;
  }, SERIES_WAIT);
  try {
    const sum = seriesSummary(await loadSeries(nameA, nameB, finished), nameA, nameB);
    clearTimeout(slow);
    const lines = box.querySelector(".series-lines");
    if (!sum) { lines.innerHTML = `<div class="series-line">First meeting</div>`; return; }

    const [colorA, colorB] = barColors(teamA, teamB);

    const { a, b, ties } = sum.counts;
    const total = a + b + ties;
    const pct = n => `${(n / total * 100).toFixed(2)}%`;
    const logo = t => { const l = teamLogoFrom(t); return l ? `<img src="${l}" alt="" onerror="this.style.display='none'">` : ""; };
    const side = (t, wins, cls) => `<div class="series-side ${cls}">${logo(t)}<span class="series-wins">${wins}</span><span class="series-wins-label">${wins === 1 ? "Win" : "Wins"}</span></div>`;
    const line = (label, value) => `<div class="series-line"><span class="series-label">${label}:</span> ${value}</div>`;

    lines.innerHTML = `
      <div class="series-counts">
        ${side(teamA, a, "left")}
        ${ties ? `<div class="series-ties"><span class="series-wins">${ties}</span><span class="series-wins-label">${ties === 1 ? "Tie" : "Ties"}</span></div>` : ""}
        ${side(teamB, b, "right")}
      </div>
      <div class="series-bar" role="img" aria-label="${nameA} ${a}, ${nameB} ${b}${ties ? `, ${ties} ties` : ""}">
        <span style="width: ${pct(a)}; background: ${colorA};"></span>
        ${ties ? `<span class="series-bar-ties" style="width: ${pct(ties)};"></span>` : ""}
        <span style="width: ${pct(b)}; background: ${colorB};"></span>
      </div>
      ${sum.note ? `<div class="series-note">${sum.note}</div>` : ""}
      ${line("Meetings", sum.meetings)}${line("First", sum.first)}${line("Last", sum.last)}${line("Streak", sum.streak)}`;
  } catch (err) {
    clearTimeout(slow);
    console.error("Series error:", err);
    const lines = box.querySelector(".series-lines");
    if (lines) lines.innerHTML = `<div class="series-line">Series history unavailable right now.</div>`;
  }
}

// ---- "On the pod": links to where the hosts talk about this game ----
// The "episodes" Edge Function reads the show's YouTube feed. A game gets a
// link when an episode from the week before kickoff has a chapter naming its
// SEC team(s), e.g. "6:30 -- Mizzou at Ole Miss".

let episodesPromise = null;

function loadEpisodes() {
  if (!SITE.youtubeChannelId) return Promise.resolve([]);
  if (!episodesPromise) {
    episodesPromise = supabaseClient.functions.invoke("episodes", { body: { channel: SITE.youtubeChannelId } })
      .then(({ data, error }) => {
        if (error || !data) throw error || new Error("no episodes");
        return data.episodes || [];
      });
    episodesPromise.catch(() => { episodesPromise = null; });
  }
  return episodesPromise;
}

function chapterNamesGame(label, teams) {
  const sides = label.split(/\s+(?:at|vs\.?|v\.?|@|versus)\s+|\s+[-–—]\s+/i).map(normalizeTeam);
  const secTeams = teams.filter(isSecTeam);
  const needed = (secTeams.length ? secTeams : teams).map(normalizeTeam);
  return needed.length > 0 && needed.every(t => sides.includes(t));
}

const clockText = sec => {
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

// Whether an episode is about a given week: its title names that week
// ("Week 8", anywhere) and has one of the config.js podEpisodes words
// ("Preview", "Prediction"). With no week given, any week number counts.
function podShowFor(title, week) {
  const weeks = [...title.matchAll(/\bweek\s*(\d+)/gi)].map(m => Number(m[1]));
  if (!weeks.length || (week && !weeks.includes(Number(week)))) return false;
  return (SITE.podEpisodes || []).some(word => title.toLowerCase().includes(word.toLowerCase()));
}

// A small red YouTube-style play button (there's no emoji for it).
const YT_ICON = `<svg class="yt-icon" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5" fill="#FF0000"/><path d="M11 5.5v9l8-4.5z" fill="#fff"/></svg>`;

// The link text: the episode title up to the colon ("Week 7 SEC Preview"),
// or the whole title when the week is only named after it.
const podLinkLabel = ep => {
  const head = ep.title.split(/[:!?|]/)[0].trim();
  return /\bweek\s*\d+/i.test(head) ? head : ep.title.trim();
};

async function fillPodLinks(body, teamA, teamB, kickoffDate, week) {
  const box = body.querySelector(".pod-links");
  const kickoff = new Date(kickoffDate);
  if (!box || isNaN(kickoff.getTime())) return;
  try {
    const teams = [seriesName(teamA), seriesName(teamB)].filter(Boolean);
    const weekBefore = kickoff.getTime() - 9 * 86400000;
    // Every episode about this game's week, posted before kickoff, that has
    // a chapter on this game, oldest first.
    const found = [];
    (await loadEpisodes())
      .filter(ep => { const t = new Date(ep.published).getTime(); return t >= weekBefore && t <= kickoff.getTime(); })
      .sort((x, y) => new Date(x.published) - new Date(y.published))
      .forEach(ep => {
        const ch = podShowFor(ep.title, week) && (ep.chapters || []).find(c => chapterNamesGame(c.label, teams));
        if (ch) found.push({ label: podLinkLabel(ep), ep, ch });
      });
    const links = found.map(({ label, ep, ch }) =>
      `<a href="https://www.youtube.com/watch?v=${encodeURIComponent(ep.id)}&t=${ch.seconds}s" target="_blank" rel="noopener noreferrer"><span>${label}</span><span class="pod-time">${YT_ICON}${clockText(ch.seconds)}</span></a>`);
    if (!links.length) return;
    box.innerHTML = `<div class="pod-label">🎙️ On the Pod</div>${links.join("")}`;
    box.style.display = "";
  } catch (err) {
    console.error("Episodes error:", err);
  }
}

// ---- Stat Rankings: each team's national rank in a few season stats ----
// The "teamstats" Edge Function ranks every FBS team from CollegeFootballData
// season totals (one call, saved for 12 hours). Names are CFBD's school
// names, the same as the series history uses.

// Each row compares the same stat for both teams (the way the show's
// graphic does it, and what the Discord vote picked).
const STAT_ROWS = [
  ["scoringOffense", "Scoring Offense"], ["scoringDefense", "Scoring Defense"],
  ["passingOffense", "Passing Offense"], ["passingDefense", "Passing Defense"],
  ["rushingOffense", "Rushing Offense"], ["rushingDefense", "Rushing Defense"],
  ["thirdDownOffense", "3rd Down Offense"], ["thirdDownDefense", "3rd Down Defense"]
];

// A small football, marking the better rank in each row.
const FOOTBALL_ICON = `<svg class="football-icon" viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(-35 12 12)"><ellipse cx="12" cy="12" rx="11" ry="6.6" fill="#8b4513"/><path d="M4.2 8.6 Q4.9 12 4.2 15.4 M19.8 8.6 Q19.1 12 19.8 15.4" stroke="#fff" stroke-width="1.3" fill="none"/><path d="M8.5 12 H15.5 M9.5 10.6 V13.4 M11.2 10.6 V13.4 M12.8 10.6 V13.4 M14.5 10.6 V13.4" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/></g></svg>`;

let teamStatsPromise = null;

function loadTeamStats() {
  if (!teamStatsPromise) {
    teamStatsPromise = supabaseClient.functions.invoke("teamstats", { body: { year: SEASON.football } })
      .then(({ data, error }) => {
        if (error || !data || !data.ranks) throw error || new Error("no team stats");
        return data;
      });
    teamStatsPromise.catch(() => { teamStatsPromise = null; });
  }
  return teamStatsPromise;
}

// One row per stat: the away team's rank on the left, the home team's on
// the right, and a football by the better one.
async function fillStatRanks(body, teamA, teamB) {
  const box = body.querySelector(".stat-ranks");
  const nameA = seriesName(teamA), nameB = seriesName(teamB);
  if (!box || !nameA || !nameB) return;
  try {
    const { ranks, counts } = await loadTeamStats();
    const a = ranks[nameA] || {}, b = ranks[nameB] || {};
    // Top third green, middle third pale green, bottom third red.
    const tier = (rank, key) => {
      const share = rank / (counts[key] || 134);
      return share <= 1 / 3 ? "good" : share <= 2 / 3 ? "ok" : "bad";
    };
    const pill = (rank, key, end) => `<span class="stat-rank ${end} ${rank ? tier(rank, key) : "none"}">${rank ? `#${rank}` : "-"}</span>`;
    const logo = t => { const l = teamLogoFrom(t); return l ? `<img src="${l}" alt="" onerror="this.style.display='none'">` : ""; };
    const rows = STAT_ROWS
      .filter(([key]) => a[key] || b[key])
      .map(([key, label]) => {
        const ra = a[key], rb = b[key];
        const ballA = ra && (!rb || ra < rb), ballB = rb && (!ra || rb < ra);
        // Offense rows are light, defense rows dark, like the show's graphic.
        const side = /Offense$/.test(key) ? "off" : "def";
        return `<div class="stat-rank-row ${side}">
          <span class="stat-ball">${ballA ? FOOTBALL_ICON : ""}</span>
          ${pill(ra, key, "left")}
          <span class="stat-rank-label">${label}</span>
          ${pill(rb, key, "right")}
          <span class="stat-ball">${ballB ? FOOTBALL_ICON : ""}</span>
        </div>`;
      }).join("");
    if (!rows) return;
    box.innerHTML = `
      <div class="stat-rank-row stat-rank-head">
        <span class="stat-side">${logo(teamA)}<span>Away</span></span>
        <span class="stat-rank-title">Stat Rankings</span>
        <span class="stat-side">${logo(teamB)}<span>Home</span></span>
      </div>
      ${rows}`;
    box.style.display = "";
  } catch (err) {
    console.error("Team stats error:", err);
  }
}

// ---- Your Team: season stat ranks and player leaders ----
// Ranks come from the "teamstats" function above; leaders from the
// "leaders" function (one CFBD call for the whole SEC, saved 12 hours).
let leadersPromise = null;
function loadLeaders() {
  if (!leadersPromise) {
    leadersPromise = supabaseClient.functions.invoke("leaders", { body: { year: SEASON.football } })
      .then(({ data, error }) => {
        if (error || !data || !data.teams) throw error || new Error("no leaders");
        return data;
      });
    leadersPromise.catch(() => { leadersPromise = null; });
  }
  return leadersPromise;
}

// Your Team's stat rows: offense rank, defense rank. A stat the
// "teamstats" function doesn't send is skipped.
const MY_TEAM_STATS = [
  ["scoringOffense", "scoringDefense", "Scoring"],
  ["totalOffense", "totalDefense", "Total Yards"],
  ["passingOffense", "passingDefense", "Passing"],
  ["rushingOffense", "rushingDefense", "Rushing"],
  ["firstDownOffense", "firstDownDefense", "1st Downs"],
  ["thirdDownOffense", "thirdDownDefense", "3rd Down"],
  ["fourthDownOffense", "fourthDownDefense", "4th Down"],
  ["turnoverOffense", "turnoverDefense", "Turnovers"],
  ["sackOffense", "sackDefense", "Sacks"]
];

const LEADER_ROWS = [
  ["passing", "Passing", v => `${v.value.toLocaleString()} yds`, { TD: "TD", INT: "INT" }],
  ["rushing", "Rushing", v => `${v.value.toLocaleString()} yds`, { TD: "TD", CAR: "car" }],
  ["receiving", "Receiving", v => `${v.value.toLocaleString()} yds`, { TD: "TD", REC: "rec" }],
  ["tackles", "Tackles", v => `${v.value}`, { TFL: "TFL" }],
  ["sacks", "Sacks", v => `${v.value}`, {}]
];

async function fillMyTeamStats(box, team) {
  const name = seriesName(team);
  if (!box || !name) return;
  const holder = document.createElement("div");
  holder.className = "my-team-stats";
  box.appendChild(holder);
  const [ranksRes, leadersRes] = await Promise.allSettled([loadTeamStats(), loadLeaders()]);
  const parts = [];

  if (ranksRes.status === "fulfilled") {
    const { ranks, counts } = ranksRes.value;
    const mine = ranks[name] || {};
    const tier = (rank, key) => {
      const share = rank / (counts[key] || 134);
      return share <= 1 / 3 ? "good" : share <= 2 / 3 ? "ok" : "bad";
    };
    // One row per stat, offense rank then defense rank.
    const pill = key => mine[key] ? `<span class="stat-rank ${tier(mine[key], key)}">#${mine[key]}</span>` : `<span class="stat-rank none">-</span>`;
    const cells = MY_TEAM_STATS.filter(([off, def]) => mine[off] || mine[def]).map(([off, def, label]) =>
      `<span class="my-stat-label">${label}</span>${pill(off)}${pill(def)}`).join("");
    if (cells) parts.push(`<div class="my-team-col"><div class="my-team-sub">Team Stats</div>
      <div class="my-stat-grid"><span></span><span class="my-stat-head">Off</span><span class="my-stat-head">Def</span>${cells}</div></div>`);
  }

  if (leadersRes.status === "fulfilled") {
    const mine = leadersRes.value.teams[name] || {};
    const rows = LEADER_ROWS.filter(([key]) => mine[key]).map(([key, label, main, extras]) => {
      const v = mine[key];
      const more = Object.entries(extras).filter(([s]) => v.extra && v.extra[s] !== undefined)
        .map(([s, word]) => `${v.extra[s]} ${word}`);
      return `<div class="my-leader">
        <span class="my-leader-cat">${label}</span>
        <span class="my-leader-name">${escapeHtml(v.name)}</span>
        <span class="my-leader-stat">${[main(v), ...more].map(x => `<span>${x}</span>`).join(" · ")}</span>
      </div>`;
    }).join("");
    if (rows) parts.push(`<div class="my-team-col"><div class="my-team-sub">Leaders</div>${rows}</div>`);
  }

  if (parts.length) holder.innerHTML = parts.join("");
  else holder.remove();
}

function ordinal(n) {
  const v = n % 100;
  return n + (v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"));
}

function detailsSection(title, html) {
  return `<div class="details-section"><div class="details-heading">${title}</div>${html}</div>`;
}

function pregameSections(s, away, home) {
  const out = [];

  // Most recent meeting, if ESPN includes the series.
  const series = (s.seasonseries && s.seasonseries[0]) || null;
  const meeting = series && series.events && series.events[series.events.length - 1];
  if (meeting && meeting.competitors) {
    const parts = meeting.competitors.map(c => `${(c.team && (c.team.abbreviation || c.team.displayName)) || ""} ${c.score || ""}`);
    const when = meeting.date ? new Date(meeting.date).getFullYear() : "";
    out.push(detailsSection("Last Meeting", `<div class="details-note">${parts.join(" - ")}${when ? ` (${when})` : ""}</div>`));
  }

  // Injury report: players listed as anything other than active.
  const injuries = s.injuries || [];
  if (injuries.length) {
    const rows = [away, home].map(c => {
      const entry = injuries.find(i => i.team && c.team && String(i.team.id) === String(c.team.id));
      const list = (entry && entry.injuries) || [];
      const names = list.slice(0, 8).map(p => {
        const a = p.athlete || {};
        const pos = a.position && a.position.abbreviation ? ` ${a.position.abbreviation}` : "";
        return `<div class="injury-line"><span>${a.displayName || a.shortName || "Unknown"}${pos}</span><span class="injury-status">${p.status || (p.type && p.type.description) || ""}</span></div>`;
      }).join("");
      return `<div class="details-team-block">${detailsTeamCell(c.team || {})}${names || `<div class="details-note">None reported</div>`}</div>`;
    }).join("");
    out.push(detailsSection("Injury Report", rows));
  }
  return out;
}

function gameSections(s, away, home, state, comp) {
  const out = [];

  // Score by quarter.
  const lines = [away, home].map(c => (c.linescores || []).map(l => l.displayValue !== undefined ? l.displayValue : l.value));
  const periods = Math.max(lines[0].length, lines[1].length);
  if (periods > 0) {
    const label = i => i < 4 ? `Q${i + 1}` : (periods > 5 ? `OT${i - 3}` : "OT");
    const head = `<tr><th></th>${Array.from({ length: periods }, (_, i) => `<th>${label(i)}</th>`).join("")}<th>T</th></tr>`;
    const row = (c, l) => `<tr><td>${detailsTeamCell(c.team || {})}</td>${Array.from({ length: periods }, (_, i) => `<td>${l[i] !== undefined ? l[i] : ""}</td>`).join("")}<td class="details-total">${c.score !== undefined ? c.score : ""}</td></tr>`;
    const status = (comp && comp.status && comp.status.type && (comp.status.type.shortDetail || comp.status.type.detail)) || (state === "post" ? "Final" : "Live");
    out.push(detailsSection(status, `<table class="details-table">${head}${row(away, lines[0])}${row(home, lines[1])}</table>`));
  }

  // Key team stats, side by side.
  const teams = (s.boxscore && s.boxscore.teams) || [];
  const statsFor = c => {
    const t = teams.find(x => x.team && c.team && String(x.team.id) === String(c.team.id));
    const map = {};
    ((t && t.statistics) || []).forEach(st => { map[st.name] = st; });
    return map;
  };
  const a = statsFor(away), h = statsFor(home);
  const wanted = [
    ["totalYards", "Total Yards"], ["netPassingYards", "Passing"], ["rushingYards", "Rushing"],
    ["firstDowns", "First Downs"], ["thirdDownEff", "3rd Down"], ["turnovers", "Turnovers"],
    ["totalPenaltiesYards", "Penalties"], ["possessionTime", "Possession"]
  ];
  const statRows = wanted
    .filter(([key]) => a[key] || h[key])
    .map(([key, label]) => `<tr><td>${(a[key] && a[key].displayValue) || "-"}</td><th>${label}</th><td>${(h[key] && h[key].displayValue) || "-"}</td></tr>`)
    .join("");
  if (statRows) {
    const abbr = c => (c.team && (c.team.abbreviation || c.team.shortDisplayName)) || "";
    out.push(detailsSection("Team Stats", `<table class="details-table stats"><tr><th>${abbr(away)}</th><th></th><th>${abbr(home)}</th></tr>${statRows}</table>`));
  }

  // Every player's stat line (common.js).
  const box = boxScoreSection(s, away, home, "cfb");
  if (box) out.push(box);

  // Win probability over the game, home team's chance as the line.
  const wpHtml = winProbSection(s, home, away, state, 4, 900);
  if (wpHtml) out.push(wpHtml);
  return out;
}
