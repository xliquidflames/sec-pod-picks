// The leaderboard's Bracket Challenge tab (index.html): every CFP bracket,
// filled out on the Bowls & CFP Round 1 picks page and saved with that
// week's picks (sec.js, "The CFP bracket"), scored from ESPN's results.
// Loaded by siteScript() in load.js; index.js's showPicksTab calls
// showBracketChallenge.

const bc = { field: null, entries: [], results: {}, finalTotal: null, open: new Set(), me: "" };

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

// Each name opens its bracket right under it; any number can be open.
function bcRenderStandings() {
  const box = document.getElementById("bcLeaderboard");
  const ranked = bcRanked();
  const done = !!bc.results.f;
  const started = Object.keys(bc.results).length > 0;
  if (!ranked.length) {
    box.innerHTML = `<p class="bc-note">No one has filled out a bracket yet.</p>`;
    return;
  }
  const top = ranked[0];
  const rows = ranked.map((e, i) => {
    const prev = ranked[i - 1];
    // No places until a game has been played: everyone's tied at 0.
    const place = !started || (prev && e.points === prev.points && (!done || e.off === prev.off)) ? "" : i + 1;
    const champ = bracketTeam(bc.field, e.picks.f);
    const trophies = done ? [
      e === top ? `<span title="Bracket Champion">&#127942;</span>` : "",
      e.picks.f === bc.results.f ? `<span title="Called It: picked the national champion">&#127919;</span>` : "",
      e.right === 11 ? `<span title="Perfect Bracket">&#128142;</span>` : ""
    ].join("") : "";
    const key = `${e.host ? "host:" : ""}${e.name}`;
    const open = bc.open.has(key);
    return `
      <div class="bc-entry${open ? " open" : ""}${e.name.toLowerCase() === bc.me && !e.host ? " me" : ""}" data-key="${escapeHtml(key)}">
        <button type="button" class="bc-row" aria-expanded="${open}" onclick="bcToggle(this.parentElement)">
          <span class="bc-place">${place}</span>
          <span class="bc-who">${escapeHtml(e.name)}${e.host ? ` <small class="bc-host">HOST</small>` : ""} ${trophies}</span>
          ${champ ? `<img class="bc-champ" src="${bracketLogo(champ.id)}" alt="${escapeHtml(champ.name)}" title="Champion pick: ${escapeHtml(champ.name)}" data-fixed-size>` : `<span class="bc-champ"></span>`}
          <span class="bc-pts">${e.points}<small>${done ? "" : ` / ${e.max}`}</small></span>
          <span class="bc-chev" aria-hidden="true">&#9662;</span>
        </button>
        <div class="bc-entry-body">${open ? bcEntryHtml(e) : ""}</div>
      </div>`;
  }).join("");
  box.innerHTML = `
    <div>
      <p class="bc-note">${done ? `Final. The title game had ${bc.finalTotal} points.` : bracketOpen() ? `${ranked.length} bracket${ranked.length === 1 ? "" : "s"} in. They can change until the lock.` : "Points so far / the most each bracket can still get."} <strong>Tap a name to see their bracket.</strong></p>
      <div class="bc-head"><span></span><span>Name</span><span>Champ</span><span>Pts</span><span></span></div>
      ${rows}
    </div>`;
}

function bcEntryHtml(e) {
  const s = bracketScore(e.picks, bc.results, bc.field);
  return `<p class="bc-note"><strong>${s.points} points</strong> (${s.right} of 11 right)${bc.results.f ? "" : `, up to ${s.max} possible`}. Tiebreaker: ${e.tiebreak ?? "none"} total points.</p>
    ${bracketGridHtml(e.picks, bc.field, { results: bc.results })}`;
}

// Opens or closes one name's bracket in place.
function bcToggle(el) {
  const key = el.dataset.key;
  const open = !bc.open.has(key);
  if (open) bc.open.add(key); else bc.open.delete(key);
  el.classList.toggle("open", open);
  el.querySelector(".bc-row").setAttribute("aria-expanded", open);
  const entry = bc.entries.find(e => `${e.host ? "host:" : ""}${e.name}` === key);
  el.querySelector(".bc-entry-body").innerHTML = open && entry ? bcEntryHtml(entry) : "";
}

let bcLoaded = null;

// Loads once, then opens the named bracket if one's given.
async function showBracketChallenge(name) {
  if (!bcLoaded) bcLoaded = bcStart();
  await bcLoaded;
  if (!name) return;
  const hit = bc.entries.find(e => e.name.toLowerCase() === String(name).toLowerCase());
  const el = hit && document.querySelector(`.bc-entry[data-key="${CSS.escape(`${hit.host ? "host:" : ""}${hit.name}`)}"]`);
  if (el && !el.classList.contains("open")) bcToggle(el);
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
  const open = bracketOpen();
  sub.textContent = open ? `Fill out your bracket on the ${weekName(RW + 1)} picks page. Brackets lock ${when}.` : `Brackets locked ${when}.`;
  ({ results: bc.results, finalTotal: bc.finalTotal } = bracketResults(bc.field));
  bcRenderStandings();
  // After the lock, the real Playoff under the standings; before it, nothing.
  card.style.display = open ? "none" : "";
  if (!open) card.innerHTML = `<h2 class="section-title">The Playoff so far</h2>${bracketGridHtml(bc.results, bc.field, { results: bc.results })}`;
  // Until the lock: the way to fill one out (or change it), above the standings.
  if (open) {
    const mine = bc.entries.some(e => !e.host && e.name.toLowerCase() === bc.me);
    document.getElementById("bcLeaderboard").insertAdjacentHTML("afterbegin",
      `<a class="btn-submit bc-signin" href="${picksPage}">${mine ? "Change Your Bracket" : "Fill Out Your Bracket"} &rarr;</a>`);
  }
}
