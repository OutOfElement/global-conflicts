# Data Plan

## Context provenance
- `Rebuild it with a server-side fetch so the alerts actually load` (verbatim build request; the one functional change in this rebuild)
- `alerts.in.ua sends no CORS headers, so a browser fetch is blocked` (handed-off brief; the client must never fetch alerts.in.ua directly — a same-origin server action does it instead)
- `Replicate the existing app exactly` (handed-off brief; the static isw-globe artifact at ~/workspace/ts-spaces/isw-globe/index.html is the source of truth for layout, theme, demo data, GDELT logic, and the alerts parser — all ported, not redesigned)
- `GDELT feed doesn't need to update every 15 min. Once every 24 hours is sufficient.` (prior user statement in parent conversation; already reflected in the static app and preserved)
- `add the same tag we have in other projects to the bottom about who made this` (prior user statement; the 'Designed and built by Out of Element' footer linking to https://outofelement.com is preserved)
- ISW permission request was sent by the user and is unanswered (parent conversation + memory): demo markers stay clearly labelled illustrative, ISW stays link-out only, no ISW data is fetched or copied.

## Tested sources
### alerts.in.ua public situation report (server-side only)
**Used by**: `getAlerts` server action (the only fetcher; client never touches this host)
**Test command**: `curl -sL --max-time 30 -A 'Mozilla/5.0' 'https://alerts.in.ua/llm'`
**Sample output**: HTTP 200 after a 302 redirect to `https://api.alerts.in.ua/v3/alerts/active.md`, 27,437 bytes of Markdown. Header block: `WARNING STATE  ACTIVE — 62 areas in 19 oblasts (39 red, 23 yellow)`, `RELEASABILITY  OPEN SOURCE / PUBLIC INFORMATION`, `LOCAL TIME  Thursday, 12 November 2026, 05:31 (Europe/Kyiv...)`. Section `## 3. CURRENT WARNING STATUS` present at line 38, followed by `## 4. THREAT ACTIVITY`.
**Processing**: Port the static app's parser verbatim to the server: split section 3 into paragraphs, keep only paragraphs whose heading matches the 24-entry Ukrainian oblast gazetteer (name + centroid lat/lon); skip headings matching `Nominal alerts|Cross-border` and any non-gazetteer name (this excludes the Russian oblasts the report lists — Tambovska, Kirovska, Smolenska, Kaluzka, Riazanska, Moskovska, Krasnodarskyi krai, Respublika Adyheia — plus occupied Luhanska/Crimea nominal alerts and the cross-border launch-site section). Per oblast extract: level (red if any red areas or 'Alert level: red', yellow if drone-only; mixed red+yellow → red with a mixed flag; unlevelled → red with a note, per the report's own rule), alert start (`in effect since ...`), duration (`ongoing for ...`), threat types (artillery shelling threat / air raid alert), areas affected count + list (Cyrillic parentheticals stripped), most recent area to go under alert. Parser verified against the live report with a standalone Bun run of the exact ported code: exactly 11 items — Dnipropetrovsk (red, mixed), Donetsk (red), Kharkiv (red), Zaporizhzhia (red), Chernihiv (yellow), Kyiv (yellow), Zhytomyr (yellow), Kirovohrad (yellow), Rivne (yellow), Poltava (red), Khmelnytskyi (yellow) — with correct since/duration/areas/types for each. Server caches the fetch for up to 15 minutes (module-level cache). On any fetch/parse failure the action returns an error status and the client shows the visible 'Air raid alerts unavailable' status box + banner with Retry and plots nothing.

### GDELT Project DOC API (client-side, unchanged from static app)
**Used by**: client GDELT layer, exactly as in the static app (per-theater query, ArtList mode, timespan=24h, maxrecords=25)
**Test command**: `curl -s --max-time 30 'https://api.gdeltproject.org/api/v2/doc/doc?query=(Ukraine OR Kyiv)&mode=ArtList&maxrecords=3&format=json&sort=DateDesc&timespan=24h'`
**Sample output**: Empty response after ~20s — consistent with the rate-limiting/slowness the user already reported ('why is the gdelt feed unreachable?'). Not a blocker: the layer's existing honest states (loading / live / empty / unreachable-with-Retry banner, demo markers unaffected) are replicated as-is, and the 24h per-theater cache + 24h refresh cadence are preserved.
**Processing**: Headline place-matching against the static app's gazetteer, falling back to theater-level placement; the placement basis is printed on every GDELT detail card. Metadata + source links only.

### Three.js (vendored, no runtime host)
The static app's bundled three.min.js (865KB, sets `globalThis.THREE`, includes OrbitControls etc.) is copied byte-for-byte into `client/src/assets/` and side-effect-imported by the client, so the globe code is identical and no CDN is involved at runtime.

### Natural Earth country borders via world-atlas (bundled, build-time only)
**Used by**: `client/src/Globe.tsx` — decoded once at globe init; the same rings drive (a) the land-fill canvas texture (replacing the old hand-drawn continent blobs) and (b) a static `THREE.LineSegments` layer of country borders/coastlines at radius 1.638, bone off-white (`0xece7d9`) at 0.36 opacity, child of the globe group so it rotates/zooms with the globe in all theaters. Long segments are subdivided to ≤2° so chords never dip below the surface; texture rings are longitude-unwrapped so antimeridian-crossing polygons (Russia, Alaska, Fiji, Antarctica) fill correctly.
**Test command**: `curl -sL --max-time 30 -o countries-50m.json https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json`
**Sample output**: HTTP 200, 739 KB TopoJSON (Topology, 241 country geometries, 1,959 delta-encoded arcs, transform scale [0.0036000360003600037, 0.001736003453784538], translate [-180, -89.999]). Decoded with a standalone Node run: 1,629 rings, 99,539 points.
**Processing**: Build-time only — names/ids stripped, geometry kept verbatim (transform, arcs, polygon arc references) in `client/src/countries-topo.ts` (717 KB). Natural Earth is public domain. No runtime fetch, no external tiles/map service; the dataset ships inside the bundle and works offline.

## Web-search sources
None — no web search needed; all content comes from the handed-off brief, the existing static artifact, and the two tested feeds.

## Agent-task sources
None.

## Long-term data behavior
- **Refresh policy**: Alerts — client polls the `getAlerts` action every 15 minutes plus a manual Refresh/Retry button; the action itself caches the upstream fetch for up to 15 minutes. GDELT — client-side fetch per theater with a 24-hour in-memory cache and a 24-hour refresh interval (user-set cadence). Demo markers — static, bundled, never refreshed. No cron/schedules added.
- **Growth**: No user data is stored. The scaffold `entries` table/actions are removed; the DB is unused by this app. Nothing accumulates.
- **Ordering**: Alerts feed lists oblasts in report order; GDELT feed newest-first (API sort=DateDesc); demo feed newest demo day first.
- **Time semantics**: Alert start times and durations are the report's own Europe/Kyiv local-time strings, displayed verbatim; 'updated' timestamps render viewer-local. GDELT seen-times render in UTC as in the static app. Demo timeline is the fixed 12 Oct – 10 Nov 2026 window.

## Marker declutter (rendering only, no data change)
- Desktop/theater zoom: repulsion layout spreads markers sharing a spot to ≥2.15° apart (previous fix).
- Mobile fix (2026-11-12, user: "Fix the mobile marker stacking too"): at phone widths Ukraine spans ~60px, so geographic spreading cannot separate ~20 markers. `Globe.tsx` computeLayout now projects the current zoom/viewport: when markers would land within ~26px of each other on a narrow viewport (<720px) — or at extreme zoom-out on any screen — markers within that distance collapse into a numbered cluster badge (canvas-texture sprite, dark disc + count) at their centroid. Badges participate in the same repulsion pass; the layout recomputes when the camera zoom drifts >15% and on resize, so badges split into individual markers as the user zooms in. Tapping a badge centers + zooms the globe on it and opens a detail card listing every member (each row opens that marker's own detail with its own provenance). Grouping is plotting-only: sources are never merged in data or presentation. Desktop theater views are unchanged.

## Rejected approaches
- **Tried**: Keeping the static app's browser fetch of alerts.in.ua/llm
  **Why rejected**: alerts.in.ua sends no CORS headers, so the browser blocks it — the exact failure this rebuild exists to fix. The client now calls only the same-origin `getAlerts` action.
- **Tried**: Using the alerts.in.ua private/developer API
  **Why rejected**: Explicitly forbidden by the brief; it also needs a personal token. Only the public /llm report is fetched, server-side.
- **Tried**: Loading Three.js from a CDN or npm `three` package
  **Why rejected**: The vendored bundle from the static app guarantees an identical globe (same version and extras) with no new runtime dependency.
