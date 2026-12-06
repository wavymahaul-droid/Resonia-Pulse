#!/usr/bin/env node
// One-off keyword scan across LinkedIn, X, Instagram and Facebook (e.g. Vedanta ExtruEdge mentions).
// MODE=store prints candidate actors; MODE=scan runs the searches. Output between SCAN_JSON_START/END.
const T = process.env.APIFY_TOKEN, API = "https://api.apify.com/v2";
const H = { Authorization: `Bearer ${T}`, "Content-Type": "application/json" };
const TERMS = (process.env.TERMS || "ExtruEdge,ExtruVajra,ExtruTez,ExtruViraat").split(",");
const SINCE = process.env.SINCE || "2026-12-03";
const get = async (p) => (await fetch(API + p, { headers: H })).json();
async function run(actor, input, cap = 0.3, max = 200) {
  const r = await fetch(`${API}/acts/${actor}/run-sync-get-dataset-items?timeout=280&maxTotalChargeUsd=${cap}&maxItems=${max}`, { method: "POST", headers: H, body: JSON.stringify(input) });
  const t = await r.text();
  if (!r.ok) return { error: `${r.status} ${t.slice(0, 300)}` };
  try { return { items: JSON.parse(t) }; } catch { return { error: t.slice(0, 300) }; }
}
const out = {};
if (process.env.MODE === "schema") {
  for (const a of (process.env.FB_ACTOR || "").split(",")) {
    const b = await get(`/acts/${a}/builds/default`);
    const sc = b.data?.inputSchema ? JSON.parse(b.data.inputSchema) : b.data?.actorDefinition?.input;
    out[a] = sc ? Object.fromEntries(Object.entries(sc.properties || {}).map(([k, v]) => [k, `${v.type} ${v.default ?? v.prefill ?? ""} ${(v.description || "").slice(0, 80)}`])) : b;
  }
} else if (process.env.MODE === "store") {
  const lim = await get("/users/me/limits");
  out.limits = lim.data?.current;
  out.maxUsd = lim.data?.limits?.maxMonthlyUsageUsd;
  for (const q of ["facebook posts search", "facebook search", "instagram search", "instagram hashtag"]) {
    const s = await get(`/store?search=${encodeURIComponent(q)}&limit=6`);
    out[q] = (s.data?.items || []).map((a) => `${a.username}~${a.name} | ${a.title} | ${a.currentPricingInfo?.pricingModel} ${a.currentPricingInfo?.pricePerUnitUsd ?? ""}`);
  }
} else {
  const re = new RegExp(TERMS.map((t) => t.replace(/(Extru)/i, "Extru\\s?")).join("|"), "i");
  const only = (process.env.ONLY || "linkedin,x,instagram,facebook").split(",");
  if (only.includes("linkedin")) {
    const r = await run("harvestapi~linkedin-post-search", { searchQueries: [TERMS.join(" OR "), ...TERMS, ...(process.env.EXTRA_Q ? process.env.EXTRA_Q.split("|") : [])], maxPosts: 50, postedLimitDate: SINCE, sortBy: "date" }, 0.5, 250);
    out.linkedin = r.error || r.items.map((p) => ({ date: p.postedAt?.date, author: p.author?.name, url: p.linkedinUrl, hit: (p.content || "").match(re)?.[0] || null, text: (p.content || "").slice(0, 3000) }));
  }
  if (only.includes("x")) {
    const q = `(${TERMS.join(" OR ")}) since:${SINCE}`;
    const r = await run("scrape.badger~twitter-tweets-scraper", { mode: "Advanced Search", query: q, query_type: "Latest", max_results: 100 }, 0.1, 100);
    out.x = r.error || r.items.map((t) => ({ date: t.created_at || t.createdAt, author: t.user?.screen_name || t.author?.userName || t.username, url: t.url || t.tweet_url, text: (t.full_text || t.text || "").slice(0, 1000) }));
  }
  if (only.includes("instagram")) {
    const r = await run("apify~instagram-hashtag-scraper", { hashtags: TERMS.map((t) => t.toLowerCase()), resultsLimit: 30, onlyPostsNewerThan: SINCE }, 0.3, 120);
    out.instagram = r.error || r.items.filter((p) => !p.timestamp || p.timestamp >= SINCE).map((p) => ({ date: p.timestamp, author: p.ownerUsername, url: p.url, text: (p.caption || "").slice(0, 2000) }));
  }
  if (only.includes("facebook") && process.env.FB_ACTOR) {
    const r = await run(process.env.FB_ACTOR, JSON.parse(process.env.FB_INPUT || "{}"), 0.3, 100);
    out.facebook = r.error || r.items.map((p) => ({ date: p.published_at || p.time || p.timestamp || p.takenAt || p.taken_at || p.date, author: p.author?.name || p.pageName || p.ownerUsername || p.username || p.owner?.username || p.author, url: p.url || p.postUrl || p.permalink, hit: JSON.stringify(p).match(re)?.[0] || null, text: (p.message || p.text || p.caption || "").slice(0, 300) }));
  }
}
console.log("SCAN_JSON_START"); console.log(JSON.stringify(out)); console.log("SCAN_JSON_END");
