// Everything that makes this site belong to one podcast. To set it up for
// another show, change the values below and replace logo.png. Nothing else
// in the code needs editing.

const SITE = {
  // The podcast's name, shown in page titles and the logo's alt text.
  name: "That SEC Podcast",

  // Logo image and the line under it. The browser tab and home-screen
  // icons are icon.png and apple-touch-icon.png, square copies of it.
  // {season} becomes the football season's year on its own.
  logo: "logo.png",
  headline: "{season} Pick'em Headquarters",

  // Footer links and contact line. contact can include simple HTML.
  website: { url: "https://www.thatsecpodcast.com", label: "thatsecpodcast.com" },
  discord: "https://discord.gg/XsPnGkxFSM",
  contact: "Issues, comments, or suggestions? Reach out to <strong>Liquid</strong> on Discord.",

  // Who players message on Discord when they can't sign in or someone has
  // their name. Shown on the sign-in and picks pages.
  accountHelp: "Liquid",

  // More ways to reach accountHelp, shown on the sign-in page and in the
  // footer. contactForm sends messages through the "contact" Edge Function
  // ; set it to false until that's set up. "" hides one.
  contactEmail: "xLiquidFlames@gmail.com",
  contactX: "LiquidFlames",
  // The name to look for on Discord. The link goes to the server invite above.
  contactDiscord: "Liquid",
  contactForm: true,

  // The hosts, in the order they appear. Each host's picks are saved
  // under this exact name, so don't rename a host mid-season.
  hosts: ["Mike", "Shane", "Steven"],

  // What the show calls its listeners who play.
  players: { one: "Cousin", many: "Cousins" },

  // The show's Supabase project (Project Settings > API).
  supabase: {
    url: "https://kxkctllysuxertyjjppd.supabase.co",
    key: "sb_publishable_DW2n3YQdAW6jEYNTP-Jm4Q_ejgFJ7nd"
  },

  // The show's YouTube channel ID (starts with "UC"). Game details link to
  // the episode chapter where the hosts discuss that game. "" turns it off.
  youtubeChannelId: "UC8aQL-yFS2ZoSkUBeMfYesA",

  // Which episodes get linked from a game's Details: those whose YouTube
  // title has the game's week ("Week 8") and one of these words, and that
  // have a chapter naming the game. The link shows the title up to the colon.
  podEpisodes: ["Preview", "Prediction"],

  // GoatCounter visitor stats. Set to "" to turn off.
  analytics: "https://liquidflames.goatcounter.com/count",

  // Optional color overrides, using the names at the top of styles.css.
  // Example: { "--accent-gold": "#fa4616", "--bg-main": "#0021a5" }
  colors: {}
};
