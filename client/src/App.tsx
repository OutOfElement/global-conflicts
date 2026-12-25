// Global Conflicts — server-backed rebuild of the static app.
//
// Three layers, kept strictly separate:
//  A. GDELT live news (white-bone diamonds) — fetched client-side from the
//     original GDELT DOC API, refreshed once every 24 hours.
//  B. Air raid alerts (red/yellow triangles) — fetched SERVER-SIDE by the
//     getAlerts action from alerts.in.ua's public report (the browser is
//     blocked by CORS; the client never touches alerts.in.ua directly),
//     refreshed every 15 minutes.
//  C. ISW-style demo markers (round dots) — bundled illustrative data,
//     clearly labelled; ISW is a link-out only.

import "./assets/three.min.js";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import {
Globe,
Starfield,
type AlertItem,
type ClusterMember,
type GlobeHandle,
type GlobeSnapshot,
type LayerKey,
type SelKind,
} from "./Globe";
import {
ALERT_RED_CSS,
ALERT_YELLOW_CSS,
CAT_CSS,
DATES,
EVENTS,
GDELT_CSS,
GDELT_QUERIES,
fmtDate,
gdeltSeenLabel,
parseGdelt,
placeArticle,
type DemoCat,
type GdeltArticle,
type Theater,
} from "./data";

type AlertsData = ApiResponse<typeof api, "getAlerts">;
type GdeltStatus = "idle" | "loading" | "live" | "empty" | "error";

const THEATER_VIEWS: Record<Theater, { rotY: number; rotX: number; zoom: (narrow: boolean) => number }> = {
  ukraine: { rotY: -2.22, rotX: 0.68, zoom: (n) => (n ? 5.0 : 3.85) },
  middleeast: { rotY: -2.34, rotX: 0.5, zoom: (n) => (n ? 6.6 : 5.2) },
  global: { rotY: -1.4, rotX: 0.35, zoom: () => 6.4 },
};

interface Detail {
  kicker: string;
  kickerColor: string;
  title: string;
  body: string;
  chips: Array<{ label: string; cls?: string }>;
  source: React.ReactNode;
  extra?: React.ReactNode;
}

const DEMO_SOURCE = (
  <>
    <strong style={{ color: "#fff" }}>Provenance — demo marker</strong>
    <br />
    Illustrative demo data in ISW assessment style. Not ISW reporting and not
    live. For ISW's own analysis and maps, use the ISW link-out in the control
    panel.
  </>
);

export function App() {
  const [theater, setTheater] = useState<Theater>("ukraine");
  const [day, setDay] = useState(29);
  const [rotating, setRotating] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    control: true,
    frontline: true,
    strikes: true,
    assessments: true,
    gdelt: true,
    alerts: true,
  });
  const [selectedKind, setSelectedKind] = useState<SelKind>("demo");
  const [selectedId, setSelectedId] = useState(1);
  const [selectedGdelt, setSelectedGdelt] = useState(-1);
  const [selectedAlert, setSelectedAlert] = useState(-1);
  const [detailOverride, setDetailOverride] = useState<Detail | null>(null);
  const [view, setView] = useState({ nonce: 0, rotY: -2.22, rotX: 0.68, zoom: 3.85 });
  const [zoomUi, setZoomUi] = useState({ pct: 100, atMin: false, atMax: false });
  const [globeError, setGlobeError] = useState("");
  const globeRef = useRef<GlobeHandle | null>(null);

  // ---------- Air raid alerts (server-side fetch via action) ----------
  const alertsQuery = useQuery({
    queryKey: ["alerts"],
    queryFn: () => api.getAlerts({}),
    refetchInterval: 15 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const alertsData: AlertsData | undefined = alertsQuery.data;
  const alertsLive = !!alertsData && alertsData.ok;
  const alertItems: AlertItem[] = alertsLive ? alertsData.items : [];
  const alertsErrorMsg = alertsQuery.error
    ? "The alerts feed could not be reached. Try Retry."
    : alertsData && !alertsData.ok
      ? alertsData.error
      : "";
  const alertsFetchedAt = alertsData ? new Date(alertsData.fetchedAt) : null;

  const onZoomChange = useCallback((pct: number, atMin: boolean, atMax: boolean) => {
    setZoomUi({ pct, atMin, atMax });
  }, []);
  const onGlobeError = useCallback((msg: string) => setGlobeError(msg), []);

  // ---------- GDELT (client-side, as in the static app) ----------
  const [gdeltStatus, setGdeltStatus] = useState<GdeltStatus>("idle");
  const [gdeltArticles, setGdeltArticles] = useState<GdeltArticle[]>([]);
  const [gdeltFetchedAt, setGdeltFetchedAt] = useState<Date | null>(null);
  const [gdeltError, setGdeltError] = useState("");
  const gdeltRef = useRef({
    lastFetch: 0,
    cache: {} as Partial<Record<Theater, { at: number; articles: GdeltArticle[] }>>,
    status: "idle" as GdeltStatus,
  });

  const fetchGdelt = useCallback((force: boolean, forTheater: Theater) => {
    const g = gdeltRef.current;
    const now = Date.now();
    const cached = g.cache[forTheater];
    if (!force && cached && now - cached.at < 24 * 60 * 60 * 1000) {
      setGdeltArticles(cached.articles);
      setGdeltFetchedAt(new Date(cached.at));
      const st: GdeltStatus = cached.articles.length ? "live" : "empty";
      g.status = st;
      setGdeltStatus(st);
      g.lastFetch = cached.at;
      return;
    }
    if (now - g.lastFetch < 6000 && g.status === "loading") return;
    g.status = "loading";
    setGdeltStatus("loading");
    const wait = Math.max(0, 6000 - (now - g.lastFetch));
    window.setTimeout(() => {
      g.lastFetch = Date.now();
      const url =
        "https://api.gdeltproject.org/api/v2/doc/doc?query=" +
        encodeURIComponent(GDELT_QUERIES[forTheater]) +
        "&mode=ArtList&maxrecords=25&format=json&sort=DateDesc&timespan=24h";
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? window.setTimeout(() => ctrl.abort(), 14000) : null;
      fetch(url, ctrl ? { signal: ctrl.signal } : { cache: "no-store" })
        .then((res) => {
          if (timer) window.clearTimeout(timer);
          if (!res.ok) throw new Error("GDELT returned HTTP " + res.status);
          return res.text();
        })
        .then((text) => {
          const arts = parseGdelt(text)
            .filter((a) => a && a.title && a.url && String(a.url).indexOf("http") === 0)
            .slice(0, 25);
          arts.forEach((a, i) => {
            a._place = placeArticle(a, i, forTheater);
          });
          setGdeltArticles(arts);
          setGdeltFetchedAt(new Date());
          setGdeltError("");
          const st: GdeltStatus = arts.length ? "live" : "empty";
          g.status = st;
          setGdeltStatus(st);
          g.cache[forTheater] = { at: Date.now(), articles: arts };
        })
        .catch((err: unknown) => {
          g.status = "error";
          setGdeltStatus("error");
          setGdeltArticles([]);
          setGdeltError(
            err instanceof Error && err.name === "AbortError"
              ? "Request timed out after 14s."
              : "Could not reach the GDELT DOC API. " +
                  (err instanceof Error ? err.message : ""),
          );
        });
    }, wait);
  }, []);

  // Initial GDELT fetch + 24h refresh (static app behavior).
  useEffect(() => {
    fetchGdelt(false, "ukraine");
    const t = window.setInterval(() => fetchGdelt(true, theater), 24 * 60 * 60 * 1000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Timeline playback ----------
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setDay((d) => {
        if (d >= 29) {
          setPlaying(false);
          return 29;
        }
        return d + 1;
      });
    }, 650);
    return () => window.clearInterval(t);
  }, [playing]);

  // +/- keyboard zoom (static app behavior; skips text inputs).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
      if (e.key === "+" || e.key === "=") globeRef.current?.zoomIn();
      else if (e.key === "-" || e.key === "_") globeRef.current?.zoomOut();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // ---------- Selection ----------
  const selectEvent = useCallback((id: number) => {
    const ev = EVENTS.find((x) => x.id === id);
    if (!ev) return;
    setSelectedKind("demo");
    setSelectedId(id);
    setSelectedGdelt(-1);
    setSelectedAlert(-1);
    const theaterLabel =
      ev.theater === "ukraine" ? "Ukraine theater" : ev.theater === "middleeast" ? "Middle East theater" : "Global";
    const date = DATES[ev.day] as Date;
    setDetailOverride({
      kicker: `● Demo assessment — illustrative • ${ev.tag} • ${fmtDate(date)}`,
      kickerColor: CAT_CSS[ev.cat],
      title: ev.title,
      body: ev.body,
      chips: [
        { label: theaterLabel },
        { label: ev.tag },
        { label: ev.place },
        { label: "● ISW-style demo" },
      ],
      source: DEMO_SOURCE,
    });
  }, []);

  const selectGdelt = useCallback(
    (i: number) => {
      const a = gdeltArticles[i];
      if (!a) return;
      setSelectedKind("gdelt");
      setSelectedGdelt(i);
      setSelectedAlert(-1);
      setDetailOverride({
        kicker: "◆ GDELT Live — news event (not an ISW assessment)",
        kickerColor: GDELT_CSS,
        title: a.title || "(untitled)",
        body: "Live news headline indexed by the GDELT Project. This page shows GDELT metadata only — headline, publisher domain, language, source country and the time GDELT saw it. The full article lives at the source; open it below. This is a news event, not an ISW assessment.",
        chips: [
          { label: "◆ Data: GDELT Project", cls: "gdelt" },
          { label: a.domain || "Source" },
          ...(a.language ? [{ label: a.language }] : []),
          ...(a.sourcecountry ? [{ label: a.sourcecountry }] : []),
          { label: gdeltSeenLabel(a) || "Last 24h" },
        ],
        source: (
          <>
            <strong style={{ color: "#fff" }}>Provenance — live GDELT</strong>
            <br />
            Data: GDELT Project (original DOC API, gdeltproject.org). Placement:{" "}
            {a._place ? a._place.basis : "Theater-level"}. The DOC API returns
            article metadata, not coordinates, so treat the diamond's position
            as approximate.
            <br />
            <br />
            <a href={a.url} target="_blank" rel="noopener noreferrer">
              Read the source article ↗
            </a>
          </>
        ),
      });
    },
    [gdeltArticles],
  );

  const selectAlert = useCallback(
    (i: number) => {
      const it = alertItems[i];
      if (!it) return;
      setSelectedKind("alert");
      setSelectedAlert(i);
      setSelectedGdelt(-1);
      const col = it.level === "red" ? ALERT_RED_CSS : ALERT_YELLOW_CSS;
      const lvlLong =
        it.level === "red"
          ? "RED level — missile / mass-strike threat"
          : "YELLOW level — drone threat";
      let body = `${it.types} in effect since ${it.since}, ongoing for ${it.duration}.`;
      if (it.mixed)
        body +=
          " This oblast has both red- and yellow-level areas; the triangle shows the highest level, red.";
      if (it.levelNote) body += " " + it.levelNote;
      if (it.areasText)
        body += ` Areas affected (${it.areasCount ?? ""}): ${it.areasText}.`;
      if (it.recent) body += ` Most recent area to go under alert: ${it.recent}.`;
      setDetailOverride({
        kicker: "▲ Air raid alert — live • Data: alerts.in.ua",
        kickerColor: col,
        title: `${it.name} — air raid alert, ${lvlLong}`,
        body,
        chips: [
          { label: `▲ ${lvlLong}`, cls: it.level === "red" ? "alert-red" : "alert-yellow" },
          { label: "Ukraine" },
          { label: it.name },
          ...(alertsData?.reportTime
            ? [{ label: `Report: ${alertsData.reportTime}` }]
            : []),
        ],
        source: (
          <>
            <strong style={{ color: "#fff" }}>Provenance — live alerts.in.ua</strong>
            <br />
            Data:{" "}
            <a href="https://alerts.in.ua" target="_blank" rel="noopener noreferrer">
              alerts.in.ua
            </a>{" "}
            — live warning status from its public situation report (open source
            / public information), fetched server-side{" "}
            {alertsFetchedAt
              ? alertsFetchedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
              : ""}
            , refreshed every 15 minutes. Placement: oblast centroid from this
            page's gazetteer — the report contains no coordinates, so the
            triangle marks the oblast as a whole, not a precise location.
            Where several markers would land on the same spot, they are spread
            out around it so each one stays visible and tappable.
            <br />
            <br />
            <b style={{ color: "var(--bone)" }}>
              Informational only — not an official alert channel.
            </b>{" "}
            In Ukraine, follow official alert apps and sirens.
          </>
        ),
      });
    },
    [alertItems, alertsData, alertsFetchedAt],
  );

  // Cluster badge tap: on narrow screens (or far zoom-out) markers that
  // would stack into one blob are plotted as a single numbered badge.
  // Tapping it zooms the globe in; this card lists every member so each
  // one is openable right here, at any zoom.
  const selectCluster = useCallback(
    (members: ClusterMember[]) => {
      const nAlerts = members.filter((m) => m.kind === "alert").length;
      const nDemo = members.filter((m) => m.kind === "demo").length;
      const nGdelt = members.filter((m) => m.kind === "gdelt").length;
      const rows = members.map((m, i) => {
        if (m.kind === "alert") {
          const it = alertItems[m.id];
          if (!it) return null;
          return (
            <button
              key={i}
              type="button"
              className="gc-feed-item alert-item"
              onClick={() => selectAlert(m.id)}
            >
              <em style={{ color: it.level === "red" ? ALERT_RED_CSS : ALERT_YELLOW_CSS }}>
                ▲ alerts.in.ua Live •{" "}
                {it.level === "red" ? "RED — missile / mass-strike" : "YELLOW — drone"}
              </em>
              <b>{it.name}</b>
              <span>
                {it.types} • since {it.since || "—"} • ongoing {it.duration || "—"}
              </span>
            </button>
          );
        }
        if (m.kind === "gdelt") {
          const a = gdeltArticles[m.id];
          if (!a) return null;
          return (
            <button
              key={i}
              type="button"
              className="gc-feed-item gdelt-item"
              onClick={() => selectGdelt(m.id)}
            >
              <em style={{ color: GDELT_CSS }}>
                ◆ GDELT Live • {gdeltSeenLabel(a) || "Latest"}
              </em>
              <b>{a.title || "(untitled)"}</b>
              <span>
                {a.domain || ""}
                {a.sourcecountry ? ` • ${a.sourcecountry}` : ""}
              </span>
            </button>
          );
        }
        const ev = EVENTS.find((x) => x.id === m.id);
        if (!ev) return null;
        return (
          <button
            key={i}
            type="button"
            className="gc-feed-item"
            onClick={() => selectEvent(ev.id)}
          >
            <em style={{ color: CAT_CSS[ev.cat] }}>
              ● Demo • {ev.tag} • {fmtDate(DATES[ev.day] as Date)}
            </em>
            <b>{ev.title}</b>
            <span>{ev.place}</span>
          </button>
        );
      });
      setDetailOverride({
        kicker: "◉ Cluster badge — markers sharing one spot at this zoom",
        kickerColor: "var(--amber)",
        title: `${members.length} markers in one spot`,
        body: "At this zoom these markers fall within a few pixels of each other, so the globe plots them as one numbered badge instead of an unreadable stack. The globe is zooming in on the badge — it splits into individual markers as you get closer. Or open any marker directly from the list below.",
        chips: [
          ...(nAlerts ? [{ label: `▲ ${nAlerts} air raid alerts` }] : []),
          ...(nDemo ? [{ label: `● ${nDemo} demo markers` }] : []),
          ...(nGdelt ? [{ label: `◆ ${nGdelt} GDELT headlines` }] : []),
          { label: "One badge on the globe" },
        ],
        source: (
          <>
            <strong style={{ color: "#fff" }}>Provenance — grouped plotting only</strong>
            <br />
            The badge groups markers from this page's separate sources purely
            because they overlap on screen at this zoom. Nothing is merged in
            the data — open any item below and it keeps its own source,
            provenance and detail, exactly as in the feeds.
          </>
        ),
        extra: (
          <div className="gc-feed" style={{ marginTop: 14 }}>
            <h3>Markers in this badge — tap to open</h3>
            <div className="gc-feed-list">{rows}</div>
          </div>
        ),
      });
    },
    [alertItems, gdeltArticles, selectAlert, selectGdelt, selectEvent],
  );

  // Default detail (static app's initial card for event 1).
  const defaultDetail = useMemo<Detail>(() => {
    const ev = EVENTS[0] as (typeof EVENTS)[number];
    return {
      kicker: "● Demo assessment — illustrative",
      kickerColor: "var(--c-frontline)",
      title: ev.title,
      body: ev.body,
      chips: [
        { label: "Ukraine theater" },
        { label: "Front line" },
        { label: "Pokrovsk, Donetsk Oblast" },
        { label: "● ISW-style demo" },
      ],
      source: (
        <>
          <strong style={{ color: "#fff" }}>Provenance — demo marker</strong>
          <br />
          Illustrative demo data in ISW assessment style. Not ISW reporting and
          not live. For ISW's own analysis, use the link-out in the control
          panel.{" "}
          <em>
            Source line in a production build would read: Source: Institute for
            the Study of War — with permission required before any public use.
          </em>
        </>
      ),
    };
  }, []);
  const detail = detailOverride ?? defaultDetail;

  // ---------- Derived demo view ----------
  const visibleDemo = useMemo(
    () =>
      EVENTS.filter((ev) => {
        if (ev.day > day) return false;
        if (!layers[ev.cat]) return false;
        if (theater === "global") return true;
        return ev.theater === theater;
      }),
    [day, layers, theater],
  );
  const demoFeed = useMemo(
    () => visibleDemo.slice().sort((a, b) => b.day - a.day),
    [visibleDemo],
  );
  const statPlaces = useMemo(
    () => new Set(visibleDemo.map((e) => e.place)).size,
    [visibleDemo],
  );

  const snapshot: GlobeSnapshot = {
    theater,
    day,
    rotating,
    layers,
    selectedKind,
    selectedId,
    selectedGdelt,
    selectedAlert,
    gdeltStatus,
    gdeltArticles,
    alertsLive,
    alertItems,
    viewNonce: view.nonce,
    viewRotY: view.rotY,
    viewRotX: view.rotX,
    viewZoom: view.zoom,
  };

  // ---------- Controls ----------
  const chooseTheater = (t: Theater) => {
    setTheater(t);
    const v = THEATER_VIEWS[t];
    setView((prev) => ({
      nonce: prev.nonce + 1,
      rotY: v.rotY,
      rotX: v.rotX,
      zoom: v.zoom(window.innerWidth < 720),
    }));
    const first = EVENTS.filter((ev) => {
      if (ev.day > day) return false;
      if (!layers[ev.cat]) return false;
      if (t === "global") return true;
      return ev.theater === t;
    })[0];
    if (first) selectEvent(first.id);
    fetchGdelt(false, t);
  };

  const toggleLayer = (k: LayerKey) => {
    const next = !layers[k];
    setLayers((prev) => ({ ...prev, [k]: next }));
    if (k === "gdelt" && next && (gdeltStatus === "error" || gdeltStatus === "idle")) {
      fetchGdelt(true, theater);
    }
    if (k === "alerts" && next && !alertsLive) {
      void alertsQuery.refetch();
    }
  };

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (day >= 29) setDay(0);
    setPlaying(true);
  };

  const redCount = alertItems.filter((x) => x.level === "red").length;
  const alertsWhen = alertsFetchedAt
    ? alertsFetchedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : "";
  const gdeltWhen = gdeltFetchedAt
    ? gdeltFetchedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : "";
  const currentDate = DATES[day] as Date;

  return (
    <div className="gc-root">
      <Starfield />
      <div id="globe-stage" aria-hidden="true">
        <Globe
          ref={globeRef}
          snapshot={snapshot}
          onSelectDemo={selectEvent}
          onSelectGdelt={selectGdelt}
          onSelectAlert={selectAlert}
          onSelectCluster={selectCluster}
          onZoomChange={onZoomChange}
          onError={onGlobeError}
        />
      </div>
      <div className="gc-vignette" />

      <header className="gc-topbar">
        <div>
          <div className="gc-eyebrow">Global Conflicts • Tactical Ops View • Three Sources, Kept Separate</div>
          <h1>
            Global <span>Conflicts</span>
          </h1>
          <p>
            One globe, three provenances that never mix.{" "}
            <b>◆ White diamonds are live news from the GDELT Project</b> (metadata
            + source links).{" "}
            <b>▲ Triangles are live air raid alerts in Ukraine from alerts.in.ua</b>{" "}
            — red for missile / mass-strike level, yellow for drone level.{" "}
            <b>● Round dots are ISW-style illustrative demo markers</b> — not live
            ISW reporting. ISW itself is a link-out only. Drag to spin, tap any
            marker.
          </p>
        </div>
        <div className="gc-demo-pill">
          <span className="gc-badge live"><i></i>GDELT — Live News</span>
          <span className="gc-badge live tri"><i></i>alerts.in.ua — Live Air Raid Alerts</span>
          <span className="gc-badge demo"><i></i>ISW-Style — Illustrative Demo</span>
          <span className="gc-date-chip">
            Demo window <b>12 Oct — 10 Nov 2026</b> &nbsp;•&nbsp; <b>{fmtDate(currentDate)}</b>
          </span>
        </div>
      </header>

      <main className="gc-shell">
        {/* LEFT: controls */}
        <section className="gc-panel" aria-label="Globe controls">
          <h2>Theater</h2>
          <p className="gc-small">
            Jump the globe to a campaign theater. The globe stays still until you
            drag it — or turn on rotation in the timeline controls below.
          </p>
          <div className="gc-theaters" role="group" aria-label="Choose theater">
            {(["ukraine", "middleeast", "global"] as Theater[]).map((t) => (
              <button
                key={t}
                type="button"
                className={theater === t ? "active" : ""}
                aria-pressed={theater === t}
                onClick={() => chooseTheater(t)}
              >
                {t === "ukraine" ? "Ukraine" : t === "middleeast" ? "Middle East" : "Global"}
              </button>
            ))}
          </div>

          <div className="gc-src-head">
            <h3>Source A — Live News</h3>
            <span className="gc-src-tag live">◆ Live</span>
          </div>
          <div className="gc-layers">
            <button
              type="button"
              className={`gc-layer-btn${layers.gdelt ? "" : " off"}`}
              aria-pressed={layers.gdelt}
              onClick={() => toggleLayer("gdelt")}
            >
              <span className="diamond"></span>
              <span className="meta">
                <b>GDELT live events</b>
                <span>
                  Original GDELT Project DOC API — geocoded news, refreshes once
                  every 24 hours. Metadata &amp; source links only.
                </span>
              </span>
              <span className="state">{layers.gdelt ? "ON" : "OFF"}</span>
            </button>
          </div>
          <div className="gc-status" role="status">
            {gdeltStatus === "loading" || gdeltStatus === "idle" ? (
              <>
                <b>Connecting…</b>
                <br />
                Fetching the latest GDELT headlines for this theater.
              </>
            ) : gdeltStatus === "error" ? (
              <>
                <b className="err">Live feed unavailable</b>
                <br />
                {gdeltError}
                <br />
                The globe is showing <b>demo markers only</b> — no live events
                are plotted right now.
                <button type="button" onClick={() => fetchGdelt(true, theater)}>
                  Retry GDELT feed
                </button>
              </>
            ) : gdeltStatus === "empty" ? (
              <>
                <b>No live headlines</b>
                <br />
                GDELT returned no matching articles for this theater in the last
                24 hours. Demo markers only are plotted.
                <button type="button" onClick={() => fetchGdelt(true, theater)}>
                  Retry GDELT feed
                </button>
              </>
            ) : (
              <>
                <b className="ok">◆ Live — GDELT Project</b>
                <br />
                {gdeltArticles.length} headlines • fetched {gdeltWhen} • refreshes
                once every 24 hours.
                <br />
                <span>Data: GDELT Project — metadata &amp; source links only.</span>
              </>
            )}
          </div>

          <div className="gc-src-head">
            <h3>Source B — Air Raid Alerts</h3>
            <span className="gc-src-tag live">▲ Live</span>
          </div>
          <div className="gc-layers">
            <button
              type="button"
              className={`gc-layer-btn${layers.alerts ? "" : " off"}`}
              aria-pressed={layers.alerts}
              onClick={() => toggleLayer("alerts")}
            >
              <span className="tri"></span>
              <span className="meta">
                <b>Air raid alerts — Ukraine</b>
                <span>
                  One triangle per Ukrainian oblast currently under alert, from
                  alerts.in.ua's public situation report, fetched server-side;
                  refreshes every 15 minutes. Red = missile / mass-strike level,
                  yellow = drone level.
                </span>
              </span>
              <span className="state">{layers.alerts ? "ON" : "OFF"}</span>
            </button>
          </div>
          <div className="gc-status" role="status">
            {alertsQuery.isPending || (alertsQuery.isFetching && !alertsData) ? (
              <>
                <b>Connecting…</b>
                <br />
                Fetching the latest alerts.in.ua situation report.
              </>
            ) : !alertsLive ? (
              <>
                <b className="err">Air raid alerts unavailable</b>
                <br />
                {alertsErrorMsg}
                <br />
                No alert triangles are plotted — nothing stale is shown as live.
                <button type="button" onClick={() => void alertsQuery.refetch()}>
                  Retry alerts feed
                </button>
              </>
            ) : (
              <>
                <b className="ok">▲ Live — alerts.in.ua</b>
                <br />
                {alertItems.length} Ukrainian oblasts under alert • {redCount} red,{" "}
                {alertItems.length - redCount} yellow • updated {alertsWhen} •
                refreshes every 15 minutes.
                <br />
                <span>
                  Data:{" "}
                  <a href="https://alerts.in.ua" target="_blank" rel="noopener noreferrer">
                    alerts.in.ua
                  </a>{" "}
                  — informational only, not an official alert channel.
                </span>
                <button type="button" onClick={() => void alertsQuery.refetch()}>
                  Refresh now
                </button>
              </>
            )}
          </div>
          <p className="gc-small" style={{ marginTop: 10 }}>
            Data:{" "}
            <a href="https://alerts.in.ua" target="_blank" rel="noopener noreferrer">
              alerts.in.ua
            </a>
            . Air raid alerts here are{" "}
            <b style={{ color: "var(--bone)" }}>informational only</b> — this is
            not an official alert channel. In Ukraine, follow official alert apps
            and sirens, not this page.
          </p>

          <div className="gc-src-head">
            <h3>Source C — ISW-Style Demo</h3>
            <span className="gc-src-tag">● Illustrative</span>
          </div>
          <div className="gc-layers">
            {(
              [
                ["control", "#b9b4a6", "Assessed control", "Who the demo assessments credit with control"],
                ["frontline", "#d0a95c", "Front lines", "Contact lines & axes of advance (demo)"],
                ["strikes", "#bf7f52", "Strikes & events", "Long-range strikes, offensives, incidents (demo)"],
                ["assessments", "#8f9782", "Assessments", "Key judgments & analyst notes (demo)"],
              ] as Array<[DemoCat, string, string, string]>
            ).map(([k, color, name, desc]) => (
              <button
                key={k}
                type="button"
                className={`gc-layer-btn${layers[k] ? "" : " off"}`}
                aria-pressed={layers[k]}
                onClick={() => toggleLayer(k)}
              >
                <span className="dot" style={{ background: color }}></span>
                <span className="meta">
                  <b>{name}</b>
                  <span>{desc}</span>
                </span>
                <span className="state">{layers[k] ? "ON" : "OFF"}</span>
              </button>
            ))}
          </div>
          <p className="gc-small" style={{ marginTop: 10 }}>
            Round-dot markers are illustrative and written in ISW assessment style
            for this personal demo. No live ISW data is wired in — for the real
            thing, read ISW on its own site:
          </p>
          <a
            className="gc-isw-link"
            href="http://understandingwar.org/analysis/middle-east/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Read ISW assessments &amp; maps ↗
          </a>

          <h3>Timeline — Demo Markers Only</h3>
          <div className="gc-timeline-head">
            <b>{fmtDate(currentDate)}</b>
            <span>Day {day + 1} / 30</span>
          </div>
          <label htmlFor="gc-timeline" style={{ position: "absolute", left: -9999 }}>
            Timeline day
          </label>
          <input
            id="gc-timeline"
            type="range"
            min={0}
            max={29}
            value={day}
            step={1}
            onChange={(e) => setDay(parseInt(e.target.value, 10))}
          />
          <div className="gc-ticks">
            <span>12 OCT</span>
            <span>26 OCT</span>
            <span>10 NOV</span>
          </div>
          <div className="gc-transport">
            <button type="button" className="gc-btn" onClick={togglePlay}>
              {playing ? "❚❚ Pause timeline" : "▶ Play timeline"}
            </button>
            <button
              type="button"
              className={`gc-btn secondary${rotating ? " active" : ""}`}
              aria-pressed={rotating}
              onClick={() => setRotating((r) => !r)}
            >
              {rotating ? "⟳ Rotating" : "⟳ Paused"}
            </button>
          </div>
          <p className="gc-small" style={{ marginTop: 10 }}>
            The timeline scrubs the demo markers (12 Oct – 10 Nov 2026). GDELT
            diamonds are always live — the last 24 hours — and ignore the
            timeline.
          </p>

          <div className="gc-stats" aria-label="Counts in view">
            <div className="gc-stat">
              <b>{visibleDemo.length}</b>
              <span>Demo events</span>
            </div>
            <div className="gc-stat">
              <b>{statPlaces}</b>
              <span>Demo places</span>
            </div>
            <div className="gc-stat gdelt">
              <b>{gdeltStatus === "live" ? gdeltArticles.length : gdeltStatus === "loading" ? "…" : "—"}</b>
              <span>GDELT live</span>
            </div>
            <div className="gc-stat">
              <b>{theater === "ukraine" ? "UKR" : theater === "middleeast" ? "MDE" : "GLB"}</b>
              <span>Theater</span>
            </div>
          </div>
        </section>

        {/* CENTER: hint only, globe shows through */}
        <div className="gc-center-col">
          <div className="gc-hint">
            <i></i> Drag to rotate • Scroll / pinch to zoom • ◆ = GDELT live • ▲ =
            Air raid alerts • ● = Demo
          </div>
          <div className="gc-globe-label"></div>
          <div className="gc-zoom-controls" role="group" aria-label="Globe zoom">
            <button
              type="button"
              aria-label="Zoom in"
              disabled={zoomUi.atMin}
              onClick={() => globeRef.current?.zoomIn()}
            >
              +
            </button>
            <span className="gc-zoom-level" aria-live="polite">
              {zoomUi.pct}%
            </span>
            <button
              type="button"
              aria-label="Zoom out"
              disabled={zoomUi.atMax}
              onClick={() => globeRef.current?.zoomOut()}
            >
              −
            </button>
          </div>
        </div>

        {/* RIGHT: detail + feeds */}
        <section className="gc-panel gc-detail" aria-live="polite">
          <div className="gc-kicker" style={{ color: detail.kickerColor }}>
            {detail.kicker}
          </div>
          <h2>{detail.title}</h2>
          <p className="gc-body">{detail.body}</p>
          <div className="gc-meta-row">
            {detail.chips.map((c, i) => (
              <span key={i} className={`gc-chip${c.cls ? " " + c.cls : ""}`}>
                {c.label}
              </span>
            ))}
          </div>
          <div className="gc-source">{detail.source}</div>
          {detail.extra}

          <div className="gc-feed">
            <h3 style={{ marginTop: 18 }}>◆ Live — GDELT Project (last 24h)</h3>
            {gdeltStatus === "error" && (
              <div className="gc-banner">
                <b>GDELT live feed unreachable</b>
                <br />
                Nothing live is being shown. The diamonds are absent and the lists
                below this note are the ISW-style <b>demo</b> markers only — do
                not read them as live news. Use Retry, or check back later (GDELT
                refreshes once every 24 hours).
              </div>
            )}
            {gdeltStatus === "empty" && (
              <div className="gc-note">
                <b style={{ color: "var(--bone)" }}>
                  GDELT returned nothing for this theater (last 24h).
                </b>{" "}
                No live diamonds are plotted; only the demo markers below are
                shown.
              </div>
            )}
            <div className="gc-feed-list">
              {gdeltStatus === "loading" || gdeltStatus === "idle" ? (
                <div className="gc-note">
                  Loading live GDELT headlines… Demo markers below are unaffected.
                </div>
              ) : gdeltStatus === "live" ? (
                gdeltArticles.map((a, i) => (
                  <button
                    key={i}
                    type="button"
                    className="gc-feed-item gdelt-item"
                    onClick={() => selectGdelt(i)}
                  >
                    <em style={{ color: GDELT_CSS }}>
                      ◆ GDELT Live • {gdeltSeenLabel(a) || "Latest"}
                    </em>
                    <b>{a.title || "(untitled)"}</b>
                    <span>
                      {a.domain || ""}
                      {a.sourcecountry ? ` • ${a.sourcecountry}` : ""} — tap for
                      source link
                    </span>
                  </button>
                ))
              ) : null}
            </div>

            <h3 style={{ marginTop: 18 }}>▲ Live — Air Raid Alerts, Ukraine (alerts.in.ua)</h3>
            {!alertsLive &&
              (alertsQuery.isPending ? (
                <div className="gc-note">
                  Loading live air raid alerts from alerts.in.ua… GDELT and demo
                  layers are unaffected.
                </div>
              ) : (
                <div className="gc-banner">
                  <b>Air raid alerts unavailable</b>
                  <br />
                  The live alerts.in.ua report could not be fetched, so no air
                  raid alerts are shown right now. This is a feed problem only —
                  the GDELT and demo layers are unaffected. Use Retry, or read
                  the live map at{" "}
                  <a href="https://alerts.in.ua" target="_blank" rel="noopener noreferrer">
                    alerts.in.ua
                  </a>
                  .
                </div>
              ))}
            <div className="gc-feed-list">
              {alertsLive ? (
                theater === "middleeast" ? (
                  <div className="gc-note">
                    Air raid alerts cover Ukraine only. Switch to the Ukraine or
                    Global theater to see the {alertItems.length} oblasts
                    currently under alert.
                  </div>
                ) : alertItems.length === 0 ? (
                  <div className="gc-note">
                    <b style={{ color: "var(--bone)" }}>No active alerts.</b>{" "}
                    alerts.in.ua currently reports no Ukrainian oblasts under
                    warning. Updated {alertsWhen}.
                  </div>
                ) : (
                  alertItems.map((it, i) => (
                    <button
                      key={i}
                      type="button"
                      className="gc-feed-item alert-item"
                      onClick={() => selectAlert(i)}
                    >
                      <em style={{ color: it.level === "red" ? ALERT_RED_CSS : ALERT_YELLOW_CSS }}>
                        ▲ alerts.in.ua Live •{" "}
                        {it.level === "red" ? "RED — missile / mass-strike" : "YELLOW — drone"}
                      </em>
                      <b>{it.name}</b>
                      <span>
                        {it.types} • since {it.since || "—"} • ongoing{" "}
                        {it.duration || "—"}
                        {it.areasCount ? ` • ${it.areasCount} areas` : ""}
                      </span>
                    </button>
                  ))
                )
              ) : null}
            </div>

            <h3 style={{ marginTop: 18 }}>● Demo — ISW-Style Assessments</h3>
            <div className="gc-feed-list">
              {demoFeed.length === 0 ? (
                <p className="gc-small" style={{ padding: "8px 2px" }}>
                  No demo events in view for this day and layer set. Move the
                  timeline forward or turn a demo layer back on.
                </p>
              ) : (
                demoFeed.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    className="gc-feed-item"
                    onClick={() => selectEvent(ev.id)}
                  >
                    <em style={{ color: CAT_CSS[ev.cat] }}>
                      ● Demo • {ev.tag} • {fmtDate(DATES[ev.day] as Date)}
                    </em>
                    <b>{ev.title}</b>
                    <span>{ev.place}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="gc-bottom">
        <div className="gc-legend" aria-label="Legend">
          <span className="gc-legend-head">
            ◆ GDELT live (diamonds) • ▲ alerts.in.ua live (triangles) • ● demo
            (round dots) — three sources, never mixed
          </span>
          <span>
            <i className="dia" style={{ background: "#f2edde" }}></i> GDELT live news ◆
          </span>
          <span>
            <i className="tri" style={{ borderBottom: "9px solid #d9533b" }}></i> Air
            raid alert — red, missile / mass-strike ▲
          </span>
          <span>
            <i className="tri" style={{ borderBottom: "9px solid #e6c93f" }}></i> Air
            raid alert — yellow, drone ▲
          </span>
          <span>
            <i style={{ background: "#b9b4a6" }}></i> Ukrainian control ●
          </span>
          <span>
            <i style={{ background: "#c08a7d" }}></i> Russian / adversary ●
          </span>
          <span>
            <i style={{ background: "#d0a95c" }}></i> Front line ●
          </span>
          <span>
            <i style={{ background: "#bf7f52" }}></i> Strike / event ●
          </span>
          <span>
            <i style={{ background: "#8f9782" }}></i> Assessment ●
          </span>
        </div>
        <p>
          Data: GDELT Project — live article metadata and source links only,
          fetched from the original GDELT DOC API; headlines belong to their
          publishers. Air raid alerts: alerts.in.ua — live oblast warning status
          from its public situation report, fetched server-side; informational
          only, not an official alert channel. Demo markers are illustrative
          samples, not live ISW data; ISW is linked out, never copied in.
        </p>
      </footer>

      <div className="gc-credit">
        Designed and built by{" "}
        <a href="https://outofelement.com" target="_blank" rel="noopener noreferrer">
          Out of Element
        </a>
      </div>

      {globeError && (
        <div className="gc-error-overlay" role="alert">
          {globeError}
        </div>
      )}
    </div>
  );
}
