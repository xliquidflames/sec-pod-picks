// bracket.html's own code: the CFP Bracket Challenge standings. Brackets are
// filled out on the Bowls & CFP Round 1 picks page and saved with that
// week's picks (sec.js, "The CFP bracket"). Once they lock, everyone's shows
// here, scored from ESPN's results. Loaded by siteScript() in load.js.

const bc = { field: null, entries: [], results: {}, finalTotal: null, viewing: null, me: "" };

// Every bracket: the cousins' (from their entries) and the hosts'.
async function bcLoad() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseClient.from(PICKS_TABLE).select("*")
      .eq("season", noteSeason()).eq("week_number", RW + 1).order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const groups = new Map();
  rows.forEach(r => {
    const key = `${r.is_host ? "host:" : ""}${(r.user_name || "").toLowerCase().trim()}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  });
  bc.field = await loadBracketField(rows);
  bc.entries = [...groups.values()].map(g => {
    const b = bracketFromRows(g);
    return b && { name: g[g.length - 1].user_name, host: !!g[0].is_host, picks: b.bracket, tiebreak: b.tiebreak };
  }).filter(Boolean);
}

function bcRanked() {
  const done = !!bc.results.f;
  return bc.entries.map(e => ({ ...e, ...bracketScore(e.picks, bc.results, bc.field), off: done && e.tiebreak !== null ? Math.abs(e.tiebreak - bc.finalTotal) : null }))
    .sort((a, b) => (b.points - a.points) || (done ? ((a.off ?? 999) - (b.off ?? 999)) : (b.max - a.max)) || a.name.localeCompare(b.name));
}

function bcRenderStandings() {
  const box = document.getElementById("bcLeaderboard");
  const ranked = bcRanked();
  const done = !!bc.results.f;
  if (!ranked.length) {
    box.innerHTML = `<div class="card"><h2 class="section-title">Standings</h2><p class="bc-note">No one filled out a bracket this year.</p></div>`;
    return;
  }
  const top = ranked[0];
  const rows = ranked.map((e, i) => {
    const prev = ranked[i - 1];
    const place = prev && e.points === prev.points && (!done || e.off === prev.off) ? "" : i + 1;
    const champ = bracketTeam(bc.field, e.picks.f);
    const trophies = done ? [
      e === top ? `<span title="Bracket Champion">&#127942;</span>` : "",
      e.picks.f === bc.results.f ? `<span title="Called It: picked the national champion">&#127919;</span>` : "",
      e.right === 11 ? `<span title="Perfect Bracket">&#128142;</span>` : ""
    ].join("") : "";
    const key = `${e.host ? "host:" : ""}${e.name}`;
    return `
      <button type="button" class="bc-row${e.name.toLowerCase() === bc.me ? " me" : ""}${bc.viewing === key ? " viewing" : ""}" onclick="bcView('${escapeHtml(key).replace(/'/g, "&#39;")}')">
        <span class="bc-place">${place}</span>
        <span class="bc-who">${escapeHtml(e.name)}${e.host ? ` <small class="bc-host">HOST</small>` : ""} ${trophies}</span>
        ${champ ? `<img class="bc-champ" src="${bracketLogo(champ.id)}" alt="${escapeHtml(champ.name)}" title="Champion pick: ${escapeHtml(champ.name)}" data-fixed-size>` : `<span class="bc-champ"></span>`}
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

function bcView(key) {
  bc.viewing = key;
  bcRenderStandings();
  bcRenderViewer();
  document.getElementById("bcBracketCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

function bcRenderViewer() {
  const card = document.getElementById("bcBracketCard");
  const keyOf = e => `${e.host ? "host:" : ""}${e.name}`;
  const entry = bc.entries.find(e => keyOf(e) === bc.viewing) || bc.entries.find(e => !e.host && e.name.toLowerCase() === bc.me);
  if (!entry) {
    card.innerHTML = `<h2 class="section-title">The Playoff so far</h2>${bracketGridHtml(bc.results, bc.field, { results: bc.results })}`;
    return;
  }
  bc.viewing = keyOf(entry);
  const s = bracketScore(entry.picks, bc.results, bc.field);
  const mine = !entry.host && entry.name.toLowerCase() === bc.me;
  card.innerHTML = `
    <h2 class="section-title">${mine ? "Your bracket" : `${escapeHtml(entry.name)}'s bracket`}</h2>
    <p class="bc-note"><strong>${s.points} points</strong> (${s.right} of 11 right)${bc.results.f ? "" : `, up to ${s.max} possible`}. Tiebreaker: ${entry.tiebreak ?? "none"} total points.</p>
    ${bracketGridHtml(entry.picks, bc.field, { results: bc.results })}`;
}

async function bcStart() {
  const card = document.getElementById("bcBracketCard");
  const sub = document.getElementById("bcSub");
  try {
    await loadPostseason();
    const [account] = await Promise.all([currentAccount(), bcLoad()]);
    bc.me = ((account && account.name) || "").toLowerCase();
  } catch (e) {
    console.error("bracket", e);
    card.innerHTML = `<div class="team-sched-note">Couldn't load the brackets right now. Try again in a minute.</div>`;
    return;
  }
  if (!bc.field) {
    sub.textContent = "Brackets open once the Playoff field is set on Selection Day.";
    card.innerHTML = `<div class="team-sched-note">Come back once the committee sets the 12-team field.</div>`;
    return;
  }
  const lock = bracketLockAt();
  const when = lock ? lock.toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }) : "at the first Round 1 kickoff";
  const picksPage = `makepicks.html?week=${RW + 1}`;
  if (bracketOpen()) {
    // Before the lock: who's in, and the way to fill one out. Brackets
    // show once they lock.
    sub.textContent = `Fill out your bracket on the ${weekName(RW + 1)} picks page. Brackets lock ${when}.`;
    const names = bc.entries.map(e => escapeHtml(e.name)).sort((a, b) => a.localeCompare(b));
    card.innerHTML = `
      <h2 class="section-title">${names.length} bracket${names.length === 1 ? "" : "s"} in</h2>
      <p class="bc-note">${names.length ? names.join(", ") : "No one yet. Be the first."}</p>
      <a class="btn-submit bc-signin" href="${picksPage}">Fill Out Your Bracket &rarr;</a>
      <p class="bc-note">Everyone's brackets and the standings show here once they lock.</p>`;
    return;
  }
  sub.textContent = `Brackets locked ${when}.`;
  ({ results: bc.results, finalTotal: bc.finalTotal } = bracketResults(bc.field));
  const asked = new URLSearchParams(location.search).get("name");
  if (asked) {
    const hit = bc.entries.find(e => e.name.toLowerCase() === asked.toLowerCase());
    if (hit) bc.viewing = `${hit.host ? "host:" : ""}${hit.name}`;
  }
  bcRenderStandings();
  bcRenderViewer();
}

bcStart();
