// Cloudflare Pages Function: GET api/alerts
// Server-side fetch of the alerts.in.ua public situation report
// (https://alerts.in.ua/llm, marked OPEN SOURCE / PUBLIC INFORMATION).
// The browser cannot fetch it directly (no CORS headers), so this function
// fetches and parses its CURRENT WARNING STATUS section and returns the
// Ukrainian oblasts currently under air raid alert. Ukrainian oblasts ONLY:
// the gazetteer below is the allowlist, so Russian oblasts, the nominal
// standing alerts for occupied Luhanska oblast and Crimea, and the
// cross-border launch-site section can never match. Cached 15 minutes.
// Data: alerts.in.ua — informational only, not an official alert channel.

const REPORT_URL = "https://alerts.in.ua/llm";
const CACHE_MS = 15 * 60 * 1000;

const OBLASTS = [
  ["Vinnytska oblast", "Vinnytsia Oblast", 49.23, 28.41],
  ["Volynska oblast", "Volyn Oblast", 50.75, 25.32],
  ["Dnipropetrovska oblast", "Dnipropetrovsk Oblast", 48.45, 34.98],
  ["Donetska oblast", "Donetsk Oblast", 48.0, 37.8],
  ["Zhytomyrska oblast", "Zhytomyr Oblast", 50.25, 28.66],
  ["Zakarpatska oblast", "Zakarpattia Oblast", 48.62, 22.3],
  ["Zaporizka oblast", "Zaporizhzhia Oblast", 47.84, 35.18],
  ["Ivano-Frankivska oblast", "Ivano-Frankivsk Oblast", 48.92, 24.71],
  ["Kyivska oblast", "Kyiv Oblast", 49.85, 30.1],
  ["m. Kyiv", "Kyiv City", 50.45, 30.52],
  ["Kirovohradska oblast", "Kirovohrad Oblast", 48.51, 32.26],
  ["Lvivska oblast", "Lviv Oblast", 49.84, 24.03],
  ["Mykolaivska oblast", "Mykolaiv Oblast", 46.97, 31.99],
  ["Odeska oblast", "Odesa Oblast", 46.48, 30.72],
  ["Poltavska oblast", "Poltava Oblast", 49.59, 34.55],
  ["Rivnenska oblast", "Rivne Oblast", 50.62, 26.25],
  ["Sumska oblast", "Sumy Oblast", 50.91, 34.8],
  ["Ternopilska oblast", "Ternopil Oblast", 49.55, 25.59],
  ["Kharkivska oblast", "Kharkiv Oblast", 49.99, 36.23],
  ["Khersonska oblast", "Kherson Oblast", 46.64, 32.61],
  ["Khmelnytska oblast", "Khmelnytskyi Oblast", 49.42, 26.99],
  ["Cherkaska oblast", "Cherkasy Oblast", 49.44, 32.06],
  ["Chernivetska oblast", "Chernivtsi Oblast", 48.29, 25.94],
  ["Chernihivska oblast", "Chernihiv Oblast", 51.5, 31.3],
];

function stripUa(s) {
  return s
    .replace(/\s*\([\u0400-\u04FF][^)]*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Ported verbatim from the static app's verified parser.
function parseAlerts(text) {
  const m = String(text || "").match(
    /## 3\. CURRENT WARNING STATUS([\s\S]*?)(?:\n## 4\.|$)/,
  );
  if (!m || m[1] == null) {
    throw new Error(
      "Section 3 (CURRENT WARNING STATUS) not found in the report",
    );
  }
  const paras = m[1].split(/\n\s*\n/);
  const items = [];
  for (const rawPara of paras) {
    const p = rawPara.trim();
    if (!p.startsWith("**")) continue;
    const hm = p.match(/^\*\*(.+?)\*\*/);
    if (!hm || hm[1] == null) continue;
    const head = hm[1];
    if (/Nominal alerts|Cross-border/i.test(head)) continue;
    const name = (head.split(" (")[0] ?? "").trim();
    const g = OBLASTS.find((o) => name === o[0]);
    if (!g) continue;
    const body = p.slice(hm[0].length).replace(/^\s*—\s*/, "");
    const since = body.match(/in effect since (.+?), ongoing for/)?.[1] ?? "";
    const duration = body.match(/ongoing for ([^.]+)\./)?.[1] ?? "";
    const types = [];
    if (/artillery shelling threat/i.test(body))
      types.push("Artillery shelling threat");
    if (/air raid alert/i.test(body)) types.push("Air raid alert");
    if (!types.length) types.push("Air raid alert");
    const am = body.match(
      /(\d+) areas? affected: ([\s\S]+?)(?=\.\s*The most recent|\.\s*$)/,
    );
    const areasCount = am?.[1] != null ? parseInt(am[1], 10) : null;
    const areasText = am?.[2] != null ? stripUa(am[2]) : "";
    const hasRed = /red \(missile/i.test(body);
    const hasYellow = /yellow \(drone/i.test(body);
    const lvlMatch = body.match(/Alert level: (red|yellow)/i);
    let level;
    let mixed = false;
    let levelNote = "";
    if (hasRed && hasYellow) {
      level = "red";
      mixed = true;
    } else if (hasRed) {
      level = "red";
    } else if (hasYellow) {
      level = "yellow";
    } else if (lvlMatch?.[1] != null) {
      level = lvlMatch[1].toLowerCase();
    } else {
      level = "red";
      levelNote =
        "No level is reported for this oblast — per alerts.in.ua, an unlevelled warning is treated as red.";
    }
    const recent = body.match(
      /most recent to go under alert was (.+?) at ([\d:]+)/,
    );
    items.push({
      name: g[1],
      lat: g[2],
      lon: g[3],
      level,
      mixed,
      levelNote,
      types: types.join(" + "),
      since,
      duration,
      areasCount,
      areasText,
      recent:
        recent?.[1] != null && recent[2] != null
          ? `${stripUa(recent[1])} at ${recent[2]}`
          : "",
    });
  }
  return items;
}


let cache = null;

async function loadAlerts() {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.data;
  const res = await fetch(REPORT_URL, {
    signal: AbortSignal.timeout(14000),
    headers: { "user-agent": "Mozilla/5.0 (Global Conflicts, outofelement.com)" },
  });
  if (!res.ok) throw new Error(`alerts.in.ua returned HTTP ${res.status}`);
  const text = await res.text();
  const items = parseAlerts(text);
  const lt = text.match(/LOCAL TIME\s+(.+)/);
  const data = {
    ok: true,
    items,
    fetchedAt: new Date().toISOString(),
    reportTime: lt?.[1] != null ? lt[1].trim() : "",
    error: "",
  };
  cache = { at: Date.now(), data };
  return data;
}

export async function onRequestGet() {
  let data;
  try {
    data = await loadAlerts();
  } catch (err) {
    // Never serve stale data as live: on failure the client shows its
    // "Air raid alerts unavailable" state and plots nothing.
    data = {
      ok: false,
      items: [],
      fetchedAt: new Date().toISOString(),
      reportTime: "",
      error:
        err instanceof Error && err.name === "TimeoutError"
          ? "Request to alerts.in.ua timed out."
          : `The server could not fetch the alerts.in.ua public report (${err instanceof Error ? err.message : "network error"}).`,
    };
  }
  return new Response(JSON.stringify(data), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=900",
    },
  });
}
