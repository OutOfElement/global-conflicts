// Static demo data and the client-side GDELT layer for Global Conflicts.
// Ported from the static app. Air raid alerts are NOT here: they arrive from
// the getAlerts server action (the client never fetches alerts.in.ua).

export type Theater = "ukraine" | "middleeast" | "global";
export type DemoCat = "control" | "frontline" | "strikes" | "assessments";

export interface DemoEvent {
  id: number;
  theater: Theater;
  cat: DemoCat;
  lat: number;
  lon: number;
  day: number;
  place: string;
  title: string;
  body: string;
  tag: string;
}

// ---------- DEMO DATA (illustrative, ISW-style — NOT live ISW reporting) ----------
// day: 0 = 12 Oct 2026 ... 29 = 10 Nov 2026
export const EVENTS: DemoEvent[] = [
  { id: 1, theater: "ukraine", cat: "frontline", lat: 48.14, lon: 37.52, day: 29, place: "Pokrovsk, Donetsk Oblast", title: "Pokrovsk axis — pressure continues, no operational breakthrough", body: "Russian forces maintain offensive pressure toward Pokrovsk, with geolocated advances measured in hundreds of metres. Ukrainian defences trade space for attrition along prepared lines. The pattern is a grinding advance, not a collapse — logistics and artillery preparation remain the limiting factors.", tag: "Front line" },
  { id: 2, theater: "ukraine", cat: "control", lat: 50.45, lon: 30.52, day: 28, place: "Kyiv", title: "Kyiv — Ukrainian control, air defence active", body: "The capital remains under Ukrainian control. Nightly Shahed and missile waves test layered air defence; interceptions over the oblast are the recurring signal, not territorial change.", tag: "Assessed control • UA" },
  { id: 3, theater: "ukraine", cat: "control", lat: 46.48, lon: 30.72, day: 27, place: "Odesa", title: "Odesa — port corridor under strike threat", body: "Odesa and the Black Sea corridor remain Ukrainian-held. The risk picture is strikes on port and energy infrastructure rather than a ground threat.", tag: "Assessed control • UA" },
  { id: 4, theater: "ukraine", cat: "control", lat: 49.99, lon: 36.23, day: 26, place: "Kharkiv", title: "Kharkiv — border pressure, city holds", body: "Russian probing north of Kharkiv has not translated into a threat to the city itself. Glide-bomb strikes remain the principal danger to civilians and infrastructure.", tag: "Assessed control • UA" },
  { id: 5, theater: "ukraine", cat: "frontline", lat: 48.0, lon: 37.8, day: 25, place: "Donetsk City area", title: "Donetsk — Russian control, staging area", body: "Donetsk city remains a Russian staging and logistics hub for operations westward. Force generation here feeds the Pokrovsk and Kurakhove axes.", tag: "Front line" },
  { id: 6, theater: "ukraine", cat: "strikes", lat: 47.84, lon: 35.18, day: 29, place: "Zaporizhzhia", title: "Strike — energy infrastructure, Zaporizhzhia", body: "A long-range strike package targeted energy infrastructure. Damage assessments in this demo illustrate how ISW maps separate a strike location from any claim about lasting effect.", tag: "Strike / event" },
  { id: 7, theater: "ukraine", cat: "strikes", lat: 49.59, lon: 34.55, day: 22, place: "Poltava Oblast", title: "Strike — airfield support facilities", body: "Illustrative strike marker for a reported attack on support facilities. In a live build this would link to the daily assessment paragraph and geolocated footage note.", tag: "Strike / event" },
  { id: 8, theater: "ukraine", cat: "assessments", lat: 48.46, lon: 35.04, day: 29, place: "Dnipro", title: "Assessment — manpower rotation is the pacing factor", body: "Analyst judgment: rotation, training throughput and artillery ammunition — not a single breakthrough — will pace operations into winter. This is the kind of key judgment the globe surfaces first.", tag: "Assessment" },
  { id: 9, theater: "ukraine", cat: "frontline", lat: 46.64, lon: 32.61, day: 20, place: "Kherson / Dnipro River", title: "Kherson — river line largely static", body: "The Dnipro remains a natural barrier. Raids and artillery exchanges continue, with no assessed change in control on either bank in this window.", tag: "Front line" },
  { id: 10, theater: "ukraine", cat: "control", lat: 48.70, lon: 37.58, day: 24, place: "Kramatorsk", title: "Kramatorsk — Ukrainian hub in northern Donetsk", body: "Kramatorsk functions as a Ukrainian administrative and logistics hub. Its retention anchors the northern Donetsk defence.", tag: "Assessed control • UA" },
  { id: 11, theater: "middleeast", cat: "assessments", lat: 35.69, lon: 51.42, day: 29, place: "Tehran, Iran", title: "Tehran — regime decision-making under pressure", body: "Illustrative assessment marker for Iran: missile, proxy and nuclear-file decisions are treated as one connected picture, as ISW and CTP do in their Iran updates.", tag: "Assessment" },
  { id: 12, theater: "middleeast", cat: "frontline", lat: 31.50, lon: 34.47, day: 28, place: "Gaza", title: "Gaza — operations and humanitarian corridors", body: "Demo marker for a dense urban theater where front-line geometry changes block by block — the case for a globe that can zoom from theater to city.", tag: "Front line" },
  { id: 13, theater: "middleeast", cat: "control", lat: 33.51, lon: 36.29, day: 26, place: "Damascus, Syria", title: "Damascus — fragmented control picture", body: "Syria illustrates why a single control colour fails: regime, opposition, Kurdish-led and external forces require layered control, not one fill.", tag: "Assessed control" },
  { id: 14, theater: "middleeast", cat: "strikes", lat: 33.89, lon: 35.50, day: 27, place: "Beirut, Lebanon", title: "Beirut — strike marker, southern suburbs", body: "Illustrative strike location. In production, a marker like this carries a confidence note and a link back to the sourced assessment text.", tag: "Strike / event" },
  { id: 15, theater: "middleeast", cat: "control", lat: 33.31, lon: 44.36, day: 23, place: "Baghdad, Iraq", title: "Baghdad — militia and state forces co-exist", body: "Iraq marker showing overlapping authority — exactly the nuance a flat country-colour map hides and a layered globe can show.", tag: "Assessed control" },
  { id: 16, theater: "middleeast", cat: "assessments", lat: 32.08, lon: 34.78, day: 25, place: "Tel Aviv, Israel", title: "Assessment — multi-front deterrence strain", body: "Analyst note: simultaneous pressure from Gaza, Lebanon and long-range Iranian capabilities strains air defence and deterrence — a recurring ISW/CTP theme.", tag: "Assessment" },
  { id: 17, theater: "global", cat: "assessments", lat: 55.75, lon: 37.62, day: 29, place: "Moscow, Russia", title: "Moscow — force generation and defence industry", body: "Global view adds the strategic rear: recruitment, defence-industrial output and long-range strike generation that shape both active theaters.", tag: "Assessment" },
  { id: 18, theater: "global", cat: "assessments", lat: 39.90, lon: 116.40, day: 21, place: "Beijing, China", title: "Beijing — materiel and dual-use support watch", body: "Illustrative global marker for the support ecosystem analysts track alongside battlefield maps — exports, components and diplomatic cover.", tag: "Assessment" },
  { id: 19, theater: "global", cat: "strikes", lat: 38.90, lon: -77.04, day: 18, place: "Washington, DC", title: "Washington — policy decision point", body: "Not a strike — in Global view this pin marks a policy node (aid, sanctions, authorisations) whose decisions appear on the battlefield weeks later. Category is shown as event in the demo data.", tag: "Strike / event" },
  { id: 20, theater: "global", cat: "assessments", lat: 25.03, lon: 121.56, day: 19, place: "Taipei, Taiwan", title: "Taipei — second-theater watch", body: "A reminder that the same globe must hold a future theater without a redesign: same layers, same timeline, different campaign.", tag: "Assessment" },
];

export const FRONTLINES: Record<Theater, Array<[number, number]>> = {
  ukraine: [[49.2, 31.5], [48.9, 34.2], [48.4, 36.8], [48.14, 37.52], [47.9, 37.9], [47.2, 36.5], [46.7, 33.8]],
  middleeast: [[33.3, 35.8], [32.9, 35.2], [31.9, 34.9], [31.5, 34.47], [31.1, 34.25]],
  global: [[49.2, 31.5], [48.14, 37.52], [47.2, 36.5], [33.3, 35.8], [31.5, 34.47]],
};

/* Tactical Ops marker palette (desaturated bone / gold / rust / sage) */
export const CAT_COLOR: Record<DemoCat, number> = { control: 0xb9b4a6, frontline: 0xd0a95c, strikes: 0xbf7f52, assessments: 0x8f9782 };
export const CAT_CSS: Record<DemoCat, string> = { control: "#b9b4a6", frontline: "#d0a95c", strikes: "#bf7f52", assessments: "#8f9782" };
export const RUSSIAN_COLOR = 0xc08a7d;
export const GDELT_COLOR = 0xf2edde;
export const GDELT_CSS = "#f2edde";
export const ALERT_RED = 0xd9533b;
export const ALERT_YELLOW = 0xe6c93f;
export const ALERT_RED_CSS = "#d9533b";
export const ALERT_YELLOW_CSS = "#e6c93f";

export const DATES: Date[] = (() => {
  const start = new Date(2026, 9, 12);
  const out: Date[] = [];
  for (let i = 0; i < 30; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    out.push(d);
  }
  return out;
})();

export function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// ---------- GDELT LIVE LAYER (original GDELT Project DOC API — metadata + links only) ----------
// The DOC API returns article metadata (title, url, seendate, domain, language,
// sourcecountry), not coordinates. Placement is headline place-matching against
// a small gazetteer, falling back to a theater-level position — the basis is
// shown on every GDELT card.
export const GDELT_QUERIES: Record<Theater, string> = {
  ukraine: "(Ukraine OR Kyiv OR Kharkiv OR Odesa OR Zaporizhzhia OR Pokrovsk)",
  middleeast: "(Gaza OR Israel OR Lebanon OR Beirut OR Tehran OR Iran OR Syria)",
  global: "(Ukraine OR Gaza OR Israel OR Iran OR war OR conflict OR missile OR airstrike)",
};

const THEATER_CENTER: Record<Theater, [number, number]> = {
  ukraine: [49.0, 32.0],
  middleeast: [33.0, 38.0],
  global: [30.0, 20.0],
};

const GAZETTEER: Array<[string, number, number]> = [
  ["pokrovsk", 48.14, 37.52], ["avdiivka", 48.13, 37.75], ["donetsk", 48.0, 37.8], ["kharkiv", 49.99, 36.23],
  ["zaporizhzhia", 47.84, 35.18], ["kramatorsk", 48.70, 37.58], ["kherson", 46.64, 32.61], ["dnipro", 48.46, 35.04],
  ["kyiv", 50.45, 30.52], ["kiev", 50.45, 30.52], ["odesa", 46.48, 30.72], ["odessa", 46.48, 30.72], ["poltava", 49.59, 34.55],
  ["ukraine", 49.0, 32.0], ["moscow", 55.75, 37.62], ["russia", 55.75, 37.62],
  ["gaza", 31.50, 34.47], ["beirut", 33.89, 35.50], ["lebanon", 33.85, 35.86], ["damascus", 33.51, 36.29], ["syria", 34.8, 38.99],
  ["baghdad", 33.31, 44.36], ["iraq", 33.22, 43.68], ["tel aviv", 32.08, 34.78], ["jerusalem", 31.77, 35.21], ["israel", 31.05, 34.85],
  ["tehran", 35.69, 51.42], ["iran", 32.43, 53.69], ["taipei", 25.03, 121.56], ["taiwan", 23.7, 120.96],
  ["beijing", 39.90, 116.40], ["china", 35.0, 105.0], ["washington", 38.90, -77.04],
];

export interface GdeltArticle {
  title?: string;
  url?: string;
  seendate?: string;
  domain?: string;
  language?: string;
  sourcecountry?: string;
  _place?: { lat: number; lon: number; basis: string };
}

export function gdeltSeenLabel(a: GdeltArticle): string {
  if (!a.seendate) return "";
  const s = String(a.seendate);
  const m = s.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
  if (!m) return s;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])));
  return (
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
    " " +
    d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) +
    " UTC"
  );
}

export function placeArticle(a: GdeltArticle, idx: number, theater: Theater): { lat: number; lon: number; basis: string } {
  const t = (a.title || "").toLowerCase();
  for (const g of GAZETTEER) {
    if (t.indexOf(g[0]) > -1) return { lat: g[1], lon: g[2], basis: "Headline place match: " + g[0] };
  }
  const c = THEATER_CENTER[theater] || THEATER_CENTER.global;
  const ang = idx * 2.39996;
  const rad = 1.2 + ((idx * 7) % 10) * 0.45;
  return {
    lat: c[0] + Math.sin(ang) * rad * 1.4,
    lon: c[1] + Math.cos(ang) * rad * 2.2,
    basis: "Theater-level placement — headline names no gazetteer place",
  };
}

export function parseGdelt(text: string): GdeltArticle[] {
  const trimmed = (text || "").trim();
  if (!trimmed) throw new Error("Empty response from GDELT");
  if (trimmed.charAt(0) !== "{")
    throw new Error("GDELT asked us to slow down (rate limit) or returned a non-JSON notice");
  const data = JSON.parse(trimmed) as { articles?: unknown };
  if (!data || !Array.isArray(data.articles)) throw new Error("Unexpected GDELT response shape");
  return data.articles as GdeltArticle[];
}
