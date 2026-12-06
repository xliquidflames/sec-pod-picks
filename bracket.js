// bracket.html's own code: the CFP Bracket Challenge. Each account fills out
// the whole Playoff bracket before Round 1 (saved by save_cfp_bracket in
// supabase/cfp-bracket.sql); after it locks, everyone's brackets are scored
// here from ESPN's results. Loaded by siteScript() in load.js, after sec.js.

// The 12-team bracket. Round 1: 5-12, 8-9, 6-11, 7-10. The top four seeds
// wait in the quarterfinals; semis pair the 4/5/12 side with the 1/8/9 side
// and the 3/6/11 side with the 2/7/10 side (as the Bracket tab draws it).
const BC_SLOTS = {
  r1a: { seeds: [5, 12] }, r1b: { seeds: [8, 9] }, r1c: { seeds: [6, 11] }, r1d: { seeds: [7, 10] },
  qfa: { seed: 4, from: ["r1a"] }, qfb: { seed: 1, from: ["r1b"] }, qfc: { seed: 3, from: ["r1c"] }, qfd: { seed: 2, from: ["r1d"] },
  sfa: { from: ["qfa", "qfb"] }, sfb: { from: ["qfc", "qfd"] },
  f: { from: ["sfa", "sfb"] }
};
const BC_ROUNDS = [
  { name: "First Round", points: 1, slots: ["r1a", "r1b", "r1c", "r1d"] },
  { name: "Quarterfinals", points: 2, slots: ["qfa", "qfb", "qfc", "qfd"] },
  { name: "Semifinals", points: 4, slots: ["sfa", "sfb"] },
  { name: "National Championship", points: 8, slots: ["f"] }
];
const BC_ORDER = BC_ROUNDS.flatMap(r => r.slots);
const BC_POINTS = Object.fromEntries(BC_ROUNDS.flatMap(r => r.slots.map(s => [s, r.points])));

const bc = {
  season: SEASON.football,
  field: [],          // the 12 teams by seed: { id, name, logo, seed }
  lockAt: null,
  account: null,
  mine: { picks: {}, tiebreak: null },
  saved: "",          // what's saved, to tell when there are changes
  entries: [],        // everyone's brackets, once locked
  results: {},        // slot -> winning team id, as games finish
  finalTotal: null,   // the title game's total points, once it's over
  viewing: null       // whose bracket is shown after the lock
};

const bcTeam = id => bc.field.find(t => t.id === id) || null;
const bcSeedTeam = n => bc.field[n - 1] || null;
const bcLocked = () => bc.lockAt && Date.now() >= bc.lockAt.getTime();

// The two teams in a slot, from the given winners (a bracket's picks, or
// the real results). null where it isn't known yet.
function bcTeamsIn(slot, winners) {
  const s = BC_SLOTS[slot];
  if (s.seeds) return s.seeds.map(n => (bcSeedTeam(n) || {}).id || null);
  if (s.seed) return [(bcSeedTeam(s.seed) || {}).id || null, winners[s.from[0]] || null];
  return s.from.map(f => winners[f] || null);
}

// Picking a team clears any later pick that it knocked out of the bracket.
function bcTidy(picks) {
  BC_ORDER.forEach(slot => {
    if (picks[slot] && !bcTeamsIn(slot, picks).includes(picks[slot])) delete picks[slot];
  });
  return picks;
}

// ---- Scoring ----
const bcLosers = () => new Set(BC_ORDER.filter(s => bc.results[s])
  .flatMap(s => bcTeamsIn(s, bc.results).filter(id => id && id !== bc.results[s])));

function bcScore(picks) {
  const out = new Set(bcLosers());
  let points = 0, max = 0, right = 0;
  BC_ORDER.forEach(slot => {
    const pick = picks[slot];
    if (!pick) return;
    if (bc.results[slot]) {
      if (bc.results[slot] === pick) { points += BC_POINTS[slot]; max += BC_POINTS[slot]; right++; }
    } else if (!out.has(pick)) {
      max += BC_POINTS[slot];
    }
  });
  return { points, max, right };
}

// How a pick stands: right, wrong, out (its team already lost) or open.
function bcPickState(slot, pick) {
  if (!pick) return "";
  if (bc.results[slot]) return bc.results[slot] === pick ? "right" : "wrong";
  return bcLosers().has(pick) ? "out" : "";
}

// ---- Loading ----
async function bcLoadField() {
  const { seeds } = await loadCfpPolls();
  if (!seeds) return;
  bc.field = seeds.ranks.slice().sort((a, b) => a.current - b.current).slice(0, 12).map((r, i) => {
    const t = r.team || {};
    return { id: String(t.id || ""), name: t.location || t.shortDisplayName || t.name || t.displayName || "", logo: teamLogoFrom(t), seed: i + 1 };
  });
}

// The real results, from ESPN's Playoff games: each slot's game is the one
// between the two teams the real results put there.
async function bcLoadResults() {
  const { byWeek } = await loadPostseason();
  const noteOf = ev => [...((((ev.competitions || [])[0]) || {}).notes || []), ...(ev.notes || [])].map(n => n.headline || n.text || "").join(" ");
  const games = Object.values(byWeek).flat().filter(ev => /playoff|cfp/i.test(noteOf(ev))).map(ev => {
    const comp = (ev.competitions || [])[0] || {};
    const sides = (comp.competitors || []).map(c => ({ id: String((c.team && c.team.id) || c.id || ""), won: c.winner === true, score: parseInt(c.score && c.score.value !== undefined ? c.score.value : c.score, 10) }));
    return { ids: sides.map(s => s.id), sides, done: !!(comp.status && comp.status.type && comp.status.type.completed) };
  });
  bc.results = {};
  BC_ORDER.forEach(slot => {
    const teams = bcTeamsIn(slot, bc.results);
    if (!teams[0] || !teams[1]) return;
    const game = games.find(g => g.done && teams.every(id => g.ids.includes(id)));
    const winner = game && game.sides.find(s => s.won);
    if (winner) bc.results[slot] = winner.id;
    if (slot === "f" && game) bc.finalTotal = game.sides.reduce((sum, s) => sum + (isNaN(s.score) ? 0 : s.score), 0);
  });
}

async function bcLoadEntries() {
  const { data, error } = await supabaseClient.rpc("get_cfp_brackets", { p_season: bc.season });
  if (error) throw error;
  bc.entries = (data || []).map(e => ({ name: e.display_name, picks: bcTidy({ ...(e.picks || {}) }), tiebreak: e.tiebreak, isMe: e.is_me }));
  const me = bc.entries.find(e => e.isMe);
  if (me) bc.mine = { picks: { ...me.picks }, tiebreak: me.tiebreak };
  bc.saved = JSON.stringify(bc.mine);
}

// ---- Drawing ----
function bcTeamHtml(id, attrs = "", cls = "") {
  const t = bcTeam(id);
  if (!t) return `<div class="bc-team empty ${cls}"><span class="bc-seed"></span><span class="bc-name">${attrs}</span></div>`;
  return `<span class="bc-seed">${t.seed}</span>${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="" data-fixed-size>` : ""}<span class="bc-name">${escapeHtml(t.name)}</span>`;
}

// Who fills an empty spot, before the picks before it are made.
function bcWaitingFor(slot, side) {
  const s = BC_SLOTS[slot];
  const from = s.seed ? s.from[0] : s.from[side];
  const seeds = BC_SLOTS[from].seeds;
  return seeds ? `Winner of #${seeds[0]} / #${seeds[1]}` : "Pick the game before";
}

// The bracket, round by round. editable: tap a team to pick it.
function bcBracketHtml(picks, editable) {
  return BC_ROUNDS.map(round => `
    <div class="bc-round">
      <div class="bc-round-head"><span>${round.name}</span><span>${round.points} pt${round.points > 1 ? "s" : ""} each</span></div>
      ${round.slots.map(slot => {
        const teams = bcTeamsIn(slot, picks);
        const rows = teams.map((id, side) => {
          if (!id) return `<div class="bc-team empty"><span class="bc-seed"></span><span class="bc-name">${bcWaitingFor(slot, side)}</span></div>`;
          const picked = picks[slot] === id;
          const state = picked && !editable ? bcPickState(slot, id) : "";
          const mark = state === "right" ? `<span class="bc-mark ok">&#10003;</span>` : state === "wrong" || state === "out" ? `<span class="bc-mark no">&#10007;</span>` : "";
          const real = !editable && bc.results[slot] === id && !picked ? `<span class="bc-real">Won</span>` : "";
          const inner = `${bcTeamHtml(id)}${mark}${real}`;
          return editable
            ? `<button type="button" class="bc-team${picked ? " picked" : ""}" onclick="bcPick('${slot}', '${id}')">${inner}</button>`
            : `<div class="bc-team${picked ? ` picked ${state}` : ""}">${inner}</div>`;
        }).join("");
        return `<div class="bc-game">${rows}</div>`;
      }).join("")}
    </div>`).join("");
}

function bcLockText() {
  return bc.lockAt.toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
}

function bcRenderEditor() {
  const card = document.getElementById("bcBracketCard");
  const count = BC_ORDER.filter(s => bc.mine.picks[s]).length;
  const champ = bcTeam(bc.mine.picks.f);
  if (!bc.account || !bc.account.name) {
    card.innerHTML = `
      <h2 class="section-title">Your bracket</h2>
      <p class="bc-note">Sign in to fill out your bracket. It takes a minute, and you don't need to have played this season.</p>
      <a class="btn-submit bc-signin" href="${signInUrl()}">Sign In to Play</a>
      <div class="bc-preview">${bcBracketHtml({}, false)}</div>`;
    return;
  }
  card.innerHTML = `
    <h2 class="section-title">Your bracket</h2>
    <p class="bc-note">Tap the team you think wins each game. Each pick moves that team on to the next round. <strong>${count} of 11</strong> picked.</p>
    ${bcBracketHtml(bc.mine.picks, true)}
    <div class="bc-tiebreak">
      <label for="bcTiebreak">Tiebreaker: total points scored in the title game${champ ? ` (your champion: ${escapeHtml(champ.name)})` : ""}</label>
      <input type="number" class="form-field" id="bcTiebreak" min="0" max="250" inputmode="numeric" placeholder="e.g. 52" value="${bc.mine.tiebreak ?? ""}" oninput="bcSetTiebreak(this.value)">
    </div>
    <div class="bc-savebar">
      <div id="statusAlert" class="status-alert"></div>
      <button type="button" class="btn-submit" id="bcSave" onclick="bcSave()">Save Bracket</button>
    </div>`;
  bcUpdateSaveButton();
}

function bcPick(slot, id) {
  bc.mine.picks[slot] = id;
  bcTidy(bc.mine.picks);
  const y = window.scrollY;
  bcRenderEditor();
  window.scrollTo(0, y);
}

function bcSetTiebreak(value) {
  const n = parseInt(value, 10);
  bc.mine.tiebreak = isNaN(n) ? null : n;
  bcUpdateSaveButton();
}

function bcUpdateSaveButton() {
  const btn = document.getElementById("bcSave");
  if (!btn) return;
  const changed = JSON.stringify(bc.mine) !== bc.saved;
  btn.disabled = !changed;
  btn.textContent = changed ? "Save Bracket" : bc.saved && JSON.parse(bc.saved).picks && Object.keys(JSON.parse(bc.saved).picks).length ? "Saved" : "Save Bracket";
}

async function bcSave() {
  if (bcLocked()) return setStatus("var(--danger)", "Brackets are locked.");
  const count = BC_ORDER.filter(s => bc.mine.picks[s]).length;
  if (count < 11) return setStatus("var(--danger)", `Pick all 11 games first (${11 - count} to go).`);
  if (bc.mine.tiebreak === null) return setStatus("var(--danger)", "Add your tiebreaker: total points in the title game.");
  setStatus("var(--text-muted)", "Saving...");
  const { error } = await supabaseClient.rpc("save_cfp_bracket", { p_season: bc.season, p_picks: bc.mine.picks, p_tiebreak: bc.mine.tiebreak });
  if (error) return setStatus("var(--danger)", error.message);
  bc.saved = JSON.stringify(bc.mine);
  bcUpdateSaveButton();
  setStatus("var(--success)", `Saved! You can change it until ${bcLockText()}.`);
}

// After the lock: the standings, then whichever bracket is picked.
function bcRanked() {
  const done = !!bc.results.f;
  return bc.entries.map(e => ({ ...e, ...bcScore(e.picks), off: done && e.tiebreak !== null ? Math.abs(e.tiebreak - bc.finalTotal) : null }))
    .sort((a, b) => (b.points - a.points) || (done ? ((a.off ?? 999) - (b.off ?? 999)) : (b.max - a.max)) || a.name.localeCompare(b.name));
}

function bcRenderStandings() {
  const box = document.getElementById("bcLeaderboard");
  const ranked = bcRanked();
  if (!ranked.length) {
    box.innerHTML = `<div class="card"><h2 class="section-title">Standings</h2><p class="bc-note">No one filled out a bracket this year.</p></div>`;
    return;
  }
  const done = !!bc.results.f;
  const top = ranked[0];
  const rows = ranked.map((e, i) => {
    const place = i > 0 && e.points === ranked[i - 1].points && (!done || e.off === ranked[i - 1].off) ? "" : i + 1;
    const champ = bcTeam(e.picks.f);
    const trophies = done ? [
      e === top ? `<span title="Bracket Champion">&#127942;</span>` : "",
      e.picks.f === bc.results.f ? `<span title="Called It: picked the national champion">&#127919;</span>` : "",
      e.right === 11 ? `<span title="Perfect Bracket">&#128142;</span>` : ""
    ].join("") : "";
    return `
      <button type="button" class="bc-row${e.isMe ? " me" : ""}${bc.viewing === e.name ? " viewing" : ""}" onclick="bcView('${escapeHtml(e.name).replace(/'/g, "&#39;")}')">
        <span class="bc-place">${place}</span>
        <span class="bc-who">${escapeHtml(e.name)} ${trophies}</span>
        ${champ && champ.logo ? `<img class="bc-champ" src="${escapeHtml(champ.logo)}" alt="${escapeHtml(champ.name)}" title="Champion pick: ${escapeHtml(champ.name)}" data-fixed-size>` : `<span class="bc-champ"></span>`}
        <span class="bc-pts">${e.points}<small>${done ? "" : ` / ${e.max}`}</small></span>
      </button>`;
  }).join("");
  box.innerHTML = `
    <div class="card">
      <h2 class="section-title">Standings</h2>
      <p class="bc-note">${done ? `Final. The title game had ${bc.finalTotal} points.` : "Points so far / the most each bracket can still get. Tap a name to see their bracket."}</p>
      <div class="bc-head"><span></span><span>Name</span><span>Champ</span><span>Pts</span></div>
      ${rows}
    </div>`;
}

function bcView(name) {
  bc.viewing = name;
  bcRenderStandings();
  bcRenderViewer();
  document.getElementById("bcBracketCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function bcRenderViewer() {
  const card = document.getElementById("bcBracketCard");
  const entry = bc.entries.find(e => e.name === bc.viewing) || bc.entries.find(e => e.isMe);
  if (!entry) {
    card.innerHTML = `<h2 class="section-title">The Playoff</h2><p class="bc-note">Brackets locked ${bcLockText()}.</p>${bcBracketHtml(bc.results, false)}`;
    return;
  }
  bc.viewing = entry.name;
  const s = bcScore(entry.picks);
  card.innerHTML = `
    <h2 class="section-title">${entry.isMe ? "Your bracket" : `${escapeHtml(entry.name)}'s bracket`}</h2>
    <p class="bc-note"><strong>${s.points} points</strong> (${s.right} of 11 right)${bc.results.f ? "" : `, up to ${s.max} possible`}. Tiebreaker: ${entry.tiebreak ?? "none"} total points.</p>
    ${bcBracketHtml(entry.picks, false)}`;
}

async function bcStart() {
  const card = document.getElementById("bcBracketCard");
  try {
    const [, lock, account] = await Promise.all([
      bcLoadField(),
      supabaseClient.rpc("cfp_bracket_lock", { p_season: bc.season }),
      currentAccount()
    ]);
    bc.account = account;
    if (lock.error) throw lock.error;
    bc.lockAt = new Date(lock.data);
  } catch (e) {
    console.error("bracket", e);
    card.innerHTML = `<div class="team-sched-note">Couldn't load the bracket right now. Try again in a minute.</div>`;
    return;
  }
  if (bc.field.length < 12) {
    const day = typeof selectionDay === "function" ? selectionDay().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }) : "Selection Day";
    document.getElementById("bcSub").textContent = "The bracket opens once the Playoff field is set.";
    card.innerHTML = `<div class="team-sched-note">The committee sets the 12-team field on ${day}. Come back then to fill out your bracket.</div>`;
    return;
  }
  try { await bcLoadEntries(); } catch (e) { console.error("brackets", e); }

  if (!bcLocked()) {
    document.getElementById("bcSub").textContent = `Pick every Playoff game. Brackets lock ${bcLockText()}.`;
    bcRenderEditor();
    // Lock on time even with the page open.
    setTimeout(() => location.reload(), Math.min(bc.lockAt.getTime() - Date.now() + 1000, 2147483647));
    return;
  }
  document.getElementById("bcSub").textContent = `Brackets locked ${bcLockText()}.`;
  try { await bcLoadResults(); } catch (e) { console.error("results", e); }
  bcRenderStandings();
  bcRenderViewer();
}

bcStart();
