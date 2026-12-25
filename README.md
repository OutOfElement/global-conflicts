# Global Conflicts

Interactive 3D globe of global conflicts, by theater (Ukraine / Middle East /
Global), with three clearly separated data layers. Designed and built by
[Out of Element](https://outofelement.com).

## Data sources and provenance

The three layers are never merged, in data or in presentation. Each has its
own marker shape, toggle, legend entry, feed section, and detail cards that
state where the data came from.

1. **◆ GDELT Project (live)** — white-bone diamond markers from the
   [GDELT Project](https://www.gdeltproject.org/) DOC API: conflict-related
   news articles from the last 24 hours, refreshed once every 24 hours.
   The DOC API returns article metadata, not coordinates, so placement is
   headline place-matching against a gazetteer with a theater-level fallback;
   the placement basis is printed on every GDELT detail card.
   Data: GDELT Project.
2. **▲ Air raid alerts, Ukraine (live)** — red/yellow triangle markers, one
   per Ukrainian oblast currently under air raid alert (red = missile /
   mass-strike level, yellow = drone level), from
   [alerts.in.ua](https://alerts.in.ua). A server-side function
   (`functions/api/alerts.js`) fetches the public situation report at
   https://alerts.in.ua/llm (marked OPEN SOURCE / PUBLIC INFORMATION),
   parses its CURRENT WARNING STATUS section, and serves the parsed oblasts
   same-origin, cached 15 minutes. The browser cannot fetch alerts.in.ua
   directly (no CORS headers). Ukrainian oblasts only — Russian oblasts, the
   nominal standing alerts for occupied Luhanska oblast and Crimea, and
   cross-border launch-site entries are excluded. Markers sit at oblast
   centroids. **Informational only — not an official alert channel.**
   Data: alerts.in.ua.
3. **● ISW-style assessments (illustrative demo)** — round dots that are
   **illustrative demo data in the style of** Institute for the Study of War
   assessments. They are **not live ISW data** and not ISW reporting. ISW
   has no public API, and its Fair Use and Attribution Policy requires prior
   written permission before incorporating ISW materials into another
   mapping platform; a permission request has been sent and is pending.
   Until/unless permission is granted, ISW appears only as a link-out to
   [understandingwar.org](https://understandingwar.org), and this layer
   stays clearly labelled demo data on a 30-day demo timeline
   (Oct 12 – Nov 10, 2026).

Country borders and coastlines are drawn from the Natural Earth dataset
(1:50m, via world-atlas), bundled into the app.

## Stack

- React + Three.js (vendored bundle in `client/src/assets/`) globe on a
  starfield, Tactical Ops theme, pinch / wheel / +/− zoom, auto-rotation
  off by default.
- Static client build with relative asset paths, so it works under any
  sub-path. The only server piece is the alerts Pages Function.

## Build and deploy (Cloudflare Pages)

```sh
bun install
bun run build        # -> dist/ (index.html + assets/)
bunx wrangler pages deploy dist --project-name global-conflicts
```

`functions/api/alerts.js` is picked up by Wrangler from the project root and
served at `<app-path>/api/alerts`. The client resolves that endpoint
relative to its own path, so the same build works at `/experiments/`,
`/experiments/global-conflicts/`, or a `*.pages.dev` root.

See `DATA-PLAN.md` for the full data-layer design notes.
