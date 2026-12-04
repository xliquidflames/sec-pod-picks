// Site colors, chosen on the Account page: Standard (navy and gold, the
// default), Dark, or Team (the player's favorite team's colors, for that
// page's sport). The same file is on the Pick'em and the main site.
//
// It runs in each page's <head>, before anything is drawn, from a copy kept
// on this device; the account's saved choice (profiles.theme) refreshes that
// copy when the account loads (siteTheme.sync, from common.js and site.js).
// Team colors come from ESPN and are kept with the copy, so pages don't wait
// on them. Main site team pages keep their own team's colors.
(function () {
  const KEY = "siteTheme";
  const page = location.pathname.split("/").pop() || "index.html";
  const sport = /^nfl/i.test(page) ? "nfl" : /^hoops/i.test(page) ? "hoops" : "cfb";
  const ESPN = {
    cfb: "football/college-football",
    nfl: "football/nfl",
    hoops: "basketball/mens-college-basketball"
  };
  const VARS = ["--bg-main", "--bg-card", "--bg-card-alt", "--bg-card-inner", "--border-color",
    "--accent-gold", "--accent-gold-hover", "--accent-light", "--accent-light-hover", "--bar-bg"];
  const DARK = {
    "--bg-main": "#0a0a0b", "--bg-card": "#18181b", "--bg-card-alt": "#121214", "--bg-card-inner": "#121214",
    "--border-color": "#2e2e33", "--bar-bg": "rgba(10, 10, 11, 0.96)"
  };

  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  const write = v => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (_) {} };

  // ---- Colors ----
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const hex = c => "#" + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v * t + y[i] * (1 - t))); };
  const lum = h => {
    const c = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const colorful = h => { const c = rgb(h); return Math.max(...c) - Math.min(...c) > 40; };

  // A dark page tinted with the team's main color, and its brightest
  // readable color for headings, links and buttons (dark text goes on it).
  function palette(c1, c2) {
    const tint = colorful(c1) ? c1 : colorful(c2) ? c2 : c1;
    const bg = mix(tint, "#0a0a0a", 0.18);
    const card = mix(tint, "#161616", 0.26);
    const accent = [c2, c1].find(c => contrast(c, card) >= 3.5 && lum(c) >= 0.18) || "#ffffff";
    return {
      "--bg-main": bg, "--bg-card": card, "--bg-card-alt": mix(tint, "#101010", 0.22),
      "--bg-card-inner": mix(tint, "#101010", 0.22), "--border-color": mix(tint, "#3a3a3a", 0.35),
      "--accent-gold": accent, "--accent-gold-hover": mix(accent, "#ffffff", 0.85),
      "--accent-light": mix(accent, "#ffffff", 0.75), "--accent-light-hover": mix(accent, "#ffffff", 0.6), "--bar-bg": bg + "f5"
    };
  }

  // The team's colors from ESPN: its own team page, or else the whole
  // league's team list (the one the Playoffs tiles use).
  const LISTS = { cfb: "?groups=80&limit=300", nfl: "", hoops: "?limit=500" };
  async function espnJson(path) {
    for (const host of ["site.api.espn.com", "site.web.api.espn.com"]) {
      try {
        const res = await fetch(`https://${host}/apis/site/v2/sports/${path}`);
        if (res.ok) return await res.json();
      } catch (_) {}
    }
    return null;
  }
  async function teamPalette(sportKey, id) {
    let t = ((await espnJson(`${ESPN[sportKey]}/teams/${id}`)) || {}).team;
    if (!t || !t.color) {
      const list = await espnJson(`${ESPN[sportKey]}/teams${LISTS[sportKey]}`);
      const leagues = (list && list.sports && list.sports[0] && list.sports[0].leagues) || [];
      t = leagues.flatMap(l => (l.teams || []).map(x => x.team)).find(x => x && String(x.id) === String(id));
    }
    const ok = c => /^[0-9a-f]{6}$/i.test((t && c) || "") ? `#${c}` : null;
    const c1 = t && ok(t.color), c2 = t && (ok(t.alternateColor) || c1);
    if (!c1) console.warn(`Team colors: ESPN didn't send colors for ${sportKey} team ${id}.`);
    return c1 ? palette(c1, c2) : null;
  }

  // ---- Applying ----
  function apply() {
    const root = document.documentElement;
    VARS.forEach(v => root.style.removeProperty(v));
    delete root.dataset.theme;
    if (/^team-/i.test(page)) return;
    const saved = read();
    const colors = saved.mode === "dark" ? DARK
      : saved.mode === "team" ? (saved.palettes || {})[sport] : null;
    if (!colors) return;
    root.dataset.theme = saved.mode;
    Object.entries(colors).forEach(([name, value]) => root.style.setProperty(name, value));
  }

  // The account's choice ("dark", "team" or null for Standard) and its
  // favorite teams. Fetches team colors only when a team changed.
  async function sync(mode, favorites) {
    const saved = read();
    const next = { mode: mode || null, teams: {}, palettes: {} };
    if (mode === "team") {
      await Promise.all(Object.keys(ESPN).map(async key => {
        const id = favorites && favorites[key] && favorites[key].id;
        if (!id) return;
        next.teams[key] = id;
        next.palettes[key] = saved.teams && saved.teams[key] === id && saved.palettes && saved.palettes[key]
          ? saved.palettes[key] : await teamPalette(key, id);
      }));
    }
    const changed = JSON.stringify(next) !== JSON.stringify({ mode: saved.mode || null, teams: saved.teams || {}, palettes: saved.palettes || {} });
    write(next);
    if (changed) apply();
  }

  window.siteTheme = { apply, sync, mode: () => read().mode || null };
  apply();
})();
