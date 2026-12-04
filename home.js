// Home page: every episode as a grid of thumbnails that open on YouTube,
// and the live banner when the show is on. The "latest-videos" Edge
// Function reads the channel (the episode list cached an hour, the live
// check 10 minutes), so new episodes show up on their own.

const YT_CHANNEL = "UC8aQL-yFS2ZoSkUBeMfYesA";
// If the function can't be reached: one player of the channel's uploads,
// which YouTube keeps current itself.
const YT_UPLOADS_EMBED = `https://www.youtube-nocookie.com/embed/videoseries?list=UU${YT_CHANNEL.slice(2)}&rel=0&playsinline=1`;
// Episodes shown at first, and with each "Show more".
const EPISODES_PER_PAGE = 24;

const homeEsc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

const episodeCard = v => `
  <a class="ep-card" href="https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}" target="_blank" rel="noopener">
    <div class="ep-thumb"><img src="https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/hqdefault.jpg" alt="" loading="lazy"></div>
    <div class="ep-title">${homeEsc(v.title)}</div>
  </a>`;

async function loadEpisodes() {
  const grid = document.getElementById("episodeGrid");
  const more = document.getElementById("moreEpisodes");
  try {
    if (!supabaseClient) throw new Error("no Supabase");
    const { data, error } = await withTimeout(supabaseClient.functions.invoke("latest-videos", { body: { all: true } }), 12000);
    if (error || !data || !data.episodes || !data.episodes.length) throw error || new Error("no episodes");
    let shown = 0;
    const showMore = () => {
      grid.insertAdjacentHTML("beforeend", data.episodes.slice(shown, shown + EPISODES_PER_PAGE).map(episodeCard).join(""));
      shown += EPISODES_PER_PAGE;
      more.hidden = shown >= data.episodes.length;
    };
    grid.innerHTML = "";
    showMore();
    more.onclick = showMore;
  } catch (e) {
    console.error("episodes", e);
    grid.outerHTML = `<div class="ep-player"><iframe src="${YT_UPLOADS_EMBED}" title="Latest episodes" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
  }
}

// The live banner, from the same function's 10-minute live check.
async function loadLive() {
  if (!supabaseClient) return;
  try {
    const { data } = await withTimeout(supabaseClient.functions.invoke("latest-videos"), 8000);
    const live = data && data.live;
    const bar = document.getElementById("liveBar");
    if (!bar) return;
    bar.hidden = !live;
    if (live) document.getElementById("liveTitle").textContent = live.title;
  } catch (e) {
    console.error("latest-videos", e);
  }
}

// Share: the phone's share sheet, or copy the link.
async function shareShow(btn) {
  const url = location.href.split(/[?#]/)[0];
  const share = { title: "That SEC Podcast", text: "Every SEC football team, every week. Watch live or listen anywhere.", url };
  try {
    if (navigator.share) { await navigator.share(share); return; }
    await navigator.clipboard.writeText(url);
    btn.textContent = "Link copied!";
  } catch (_) { /* closed the share sheet */ }
}

async function copyFeed(btn) {
  try {
    await navigator.clipboard.writeText(btn.dataset.feed);
    btn.querySelector("span").textContent = "Feed link copied!";
  } catch (_) {
    btn.querySelector("span").textContent = btn.dataset.feed;
  }
}

loadEpisodes();
loadLive();

// ---- News: Mike's posts (site_news, from the admin page) ----
// Timing rules are in site.js (NEWS_FRESH_HOURS and the rest). The bar
// shows posts first, then big commits and portal moves (last 10 days).
const TICKER_MS = 5000;

async function loadNews() {
  if (!supabaseClient) return [];
  try {
    const { data, error } = await supabaseClient.from("site_news")
      .select(NEWS_FIELDS).order("created_at", { ascending: false }).limit(30);
    if (error) throw error;
    const box = document.getElementById("newsSection");
    if (box && data.length) {
      box.querySelector(".news-list").outerHTML = `<div class="news-wrap">${newsListHtml(data)}</div>`;
      box.hidden = false;
      addNewsEditLinks(box);
    }
    return data;
  } catch (e) {
    console.error("site_news", e);
    return [];
  }
}

// The standalone Signing Class page lives on the Pick'em, so it can be
// shared without pointing anyone at this site.
const SIGNING_URL = "https://xliquidflames.github.io/sec-pod-picks/recruiting.html";

function tickerText(n) {
  if (n.kind === "news") return homeEsc(n.headline);
  // Commits and portal moves keep the red Breaking label.
  const stars = `${n.stars}&#9733;`;
  const who = `${stars} ${homeEsc(n.pos)} ${homeEsc(n.name)}`;
  if (n.kind === "commit") return `<b>Commit</b> ${who} picks ${homeEsc(n.team)}`;
  if (n.kind === "entered") return `<b>Portal</b> ${who} leaves ${homeEsc(n.from)}`;
  return `<b>Portal</b> ${who}: ${homeEsc(n.from)} &rarr; ${homeEsc(n.to)}`;
}

async function loadTicker(newsLoad) {
  const bar = document.getElementById("newsTicker");
  if (!bar || !supabaseClient) return;
  const [news, recruiting] = await Promise.all([
    newsLoad,
    supabaseClient.functions.invoke("recruiting", { body: { ticker: true } })
      .then(({ data, error }) => (!error && data && Array.isArray(data.ticker) ? data.ticker : []))
      .catch(() => [])
  ]);
  const fresh = news.filter(n => newsHours(n) < NEWS_BAR_HOURS)
    .map(n => ({ kind: "news", id: n.id, headline: n.headline, breaking: newsHours(n) < NEWS_FRESH_HOURS }));
  const items = [...fresh, ...recruiting];
  if (!items.length) return;
  const page = name => (SITE_TEAMS.find(t => t[3] === name) || [])[0] || "#";
  const slot = bar.querySelector(".ticker-item");
  const label = bar.querySelector(".ticker-label");
  let i = 0;
  const show = () => {
    const n = items[i % items.length];
    slot.classList.remove("in");
    setTimeout(() => {
      slot.innerHTML = tickerText(n);
      const old = n.kind === "news" && !n.breaking;
      label.innerHTML = old ? "News" : "&#128680; Breaking";
      label.classList.toggle("ticker-label-old", old);
      // A commit opens the Signing Class page with that player marked.
      slot.href = n.kind === "news" ? `#news-${n.id}`
        : n.kind === "commit" ? `${SIGNING_URL}?p=${encodeURIComponent(n.name)}` : page(n.team);
      slot.classList.add("in");
    }, 250);
    i++;
  };
  bar.hidden = false;
  show();
  if (items.length > 1) setInterval(show, TICKER_MS);
}

loadTicker(loadNews());
