// Three.js globe for Global Conflicts — ported from the static app.
// The vendored three.min.js bundle sets globalThis.THREE; it is imported
// for its side effect by App before this component mounts.
//
// The scene is imperative (drag/pinch/raycast), so this component keeps a
// mutable mirror of the React snapshot in a ref and rebuilds marker groups
// whenever the snapshot changes.

import {
forwardRef,
useEffect,
useImperativeHandle,
useRef,
} from "react";
import {
ALERT_RED,
ALERT_YELLOW,
CAT_COLOR,
EVENTS,
FRONTLINES,
GDELT_COLOR,
RUSSIAN_COLOR,
type DemoCat,
type GdeltArticle,
type Theater,
} from "./data";
import type { ApiResponse } from "./api";
import type { api } from "./api";
import { COUNTRIES_TOPO } from "./countries-topo";

export type AlertItem = ApiResponse<typeof api, "getAlerts">["items"][number];
export type LayerKey = DemoCat | "gdelt" | "alerts";
export type SelKind = "demo" | "gdelt" | "alert";

/** One marker inside a cluster badge. `id` is the demo event id, or the
 *  index into the snapshot's gdeltArticles / alertItems arrays. */
export interface ClusterMember {
  kind: SelKind;
  id: number;
}

export interface GlobeSnapshot {
  theater: Theater;
  day: number;
  rotating: boolean;
  layers: Record<LayerKey, boolean>;
  selectedKind: SelKind;
  selectedId: number;
  selectedGdelt: number;
  selectedAlert: number;
  gdeltStatus: "idle" | "loading" | "live" | "empty" | "error";
  gdeltArticles: GdeltArticle[];
  alertsLive: boolean;
  alertItems: AlertItem[];
  viewNonce: number;
  viewRotY: number;
  viewRotX: number;
  viewZoom: number;
}

export interface GlobeHandle {
  zoomIn: () => void;
  zoomOut: () => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

function getTHREE(): Any {
  return (globalThis as Any).THREE;
}

const MIN_ZOOM = 3.4;
const MAX_ZOOM = 7;
const DEFAULT_ZOOM = 5.2;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

// Cluster badge texture: a dark disc with a bone ring and the member count,
// drawn on a canvas so the number stays crisp at any globe zoom. Amber ring
// when one of the badge's members is the current selection.
function makeBadgeTexture(THREE: Any, count: number, selected: boolean): Any {
  const S = 160;
  const cv = document.createElement("canvas");
  cv.width = S;
  cv.height = S;
  const x = cv.getContext("2d") as CanvasRenderingContext2D;
  x.beginPath();
  x.arc(S / 2, S / 2, 66, 0, Math.PI * 2);
  x.fillStyle = "rgba(16,16,15,0.94)";
  x.fill();
  x.lineWidth = 7;
  x.strokeStyle = selected ? "#d0a95c" : "#ece7d9";
  x.stroke();
  x.beginPath();
  x.arc(S / 2, S / 2, 52, 0, Math.PI * 2);
  x.lineWidth = 2;
  x.strokeStyle = "rgba(236,231,217,0.35)";
  x.stroke();
  x.fillStyle = "#f2edde";
  x.font = `700 ${count >= 10 ? 54 : 64}px Oswald, "Arial Narrow", sans-serif`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(String(count), S / 2, S / 2 + 3);
  const tex = new THREE.CanvasTexture(cv);
  return tex;
}

function latLonToVec3(THREE: Any, lat: number, lon: number, r: number): Any {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lon + 180) * Math.PI) / 180;
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  );
}

// ---- Country borders & landmass (Natural Earth, bundled) ----
// countries-topo.ts holds the world-atlas countries-50m TopoJSON (Natural
// Earth, public domain), bundled into the app so the globe needs no tiles
// or map service at runtime. Decoded once, lazily: TopoJSON arcs are
// delta-encoded and shared between neighbouring countries, so the rings
// below are every country's outline at 1:50m resolution — coastlines and
// international borders in one geometry set.
interface CountryPoly {
  tone: number;
  rings: Array<Array<[number, number]>>;
}

let cachedPolys: CountryPoly[] | null = null;

function countryPolys(): CountryPoly[] {
  if (cachedPolys) return cachedPolys;
  const topo: Any = COUNTRIES_TOPO;
  const scale = topo.transform.scale as number[];
  const translate = topo.transform.translate as number[];
  const sx = scale[0] ?? 1;
  const sy = scale[1] ?? 1;
  const tx = translate[0] ?? 0;
  const ty = translate[1] ?? 0;
  const arcs: Array<Array<[number, number]>> = (
    topo.arcs as Array<Array<[number, number]>>
  ).map((arc) => {
    let ax = 0;
    let ay = 0;
    return arc.map((pt) => {
      ax += pt[0];
      ay += pt[1];
      return [ax * sx + tx, ay * sy + ty] as [number, number];
    });
  });
  const arcPoints = (idx: number): Array<[number, number]> => {
    const a = idx >= 0 ? arcs[idx] : arcs[~idx];
    if (!a) return [];
    return idx >= 0 ? a : a.slice().reverse();
  };
  const ringFromArcs = (refs: number[]): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (const r of refs) {
      const pts = arcPoints(r);
      for (let i = out.length ? 1 : 0; i < pts.length; i++) {
        const p = pts[i];
        if (p) out.push(p);
      }
    }
    return out;
  };
  const polys: CountryPoly[] = [];
  const geoms = topo.objects.countries.geometries as Array<Any>;
  geoms.forEach((g, gi) => {
    const tone = gi % 3;
    if (g.type === "Polygon") {
      polys.push({ tone, rings: (g.arcs as number[][]).map(ringFromArcs) });
    } else if (g.type === "MultiPolygon") {
      for (const poly of g.arcs as number[][][]) {
        polys.push({ tone, rings: poly.map(ringFromArcs) });
      }
    }
  });
  cachedPolys = polys;
  return polys;
}

// Land fill texture, drawn from the same decoded dataset as the 3D border
// lines so coasts and borders line up exactly. Equirectangular canvas;
// each ring's longitudes are unwrapped so polygons crossing the
// antimeridian (Russia, Alaska, Fiji, Antarctica) stay continuous, then
// the polygon is drawn at every 360° shift that intersects the canvas.
function makeEarthTexture(THREE: Any): Any {
  const W = 2048;
  const H = 1024;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const x = cv.getContext("2d") as CanvasRenderingContext2D;
  x.fillStyle = "#191917";
  x.fillRect(0, 0, W, H);
  const tones = ["#2e2c27", "#34312a", "#2b2924"];
  for (const poly of countryPolys()) {
    const unwrapped = poly.rings.map((ring) => {
      const out: Array<[number, number]> = [];
      let offset = 0;
      let prevLon = 0;
      ring.forEach((pt, i) => {
        let lon = pt[0] + offset;
        if (i > 0) {
          while (lon - prevLon > 180) {
            offset -= 360;
            lon -= 360;
          }
          while (lon - prevLon < -180) {
            offset += 360;
            lon += 360;
          }
        }
        prevLon = lon;
        out.push([lon, pt[1]]);
      });
      return out;
    });
    let minLon = Infinity;
    let maxLon = -Infinity;
    unwrapped.forEach((r) =>
      r.forEach((p) => {
        if (p[0] < minLon) minLon = p[0];
        if (p[0] > maxLon) maxLon = p[0];
      }),
    );
    const shifts = [0];
    if (minLon < -180) shifts.push(360);
    if (maxLon > 180) shifts.push(-360);
    x.fillStyle = tones[poly.tone] ?? "#2e2c27";
    for (const shift of shifts) {
      x.beginPath();
      for (const ring of unwrapped) {
        ring.forEach((pt, i) => {
          const qx = ((pt[0] + shift + 180) / 360) * W;
          const qy = ((90 - pt[1]) / 180) * H;
          if (i === 0) x.moveTo(qx, qy);
          else x.lineTo(qx, qy);
        });
        x.closePath();
      }
      x.fill();
    }
  }
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "rgba(216,210,191,0.05)");
  g.addColorStop(0.5, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(216,210,191,0.04)");
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  return new THREE.CanvasTexture(cv);
}

// Crisp country borders as line segments floating just above the sphere
// surface (radius 1.638 vs the sphere's 1.62; markers sit higher, at
// 1.66+). One static BufferGeometry for the whole world — built once,
// rotates and zooms with the globe group, costs nothing per frame.
function buildBorders(THREE: Any): Any {
  const positions: number[] = [];
  const pushPt = (lat: number, lon: number) => {
    const v = latLonToVec3(THREE, lat, lon, 1.638);
    positions.push(v.x, v.y, v.z);
  };
  for (const poly of countryPolys()) {
    for (const ring of poly.rings) {
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1];
        const b = ring[i];
        if (!a || !b) continue;
        let dlon = b[0] - a[0];
        if (dlon > 180) dlon -= 360;
        else if (dlon < -180) dlon += 360;
        const dlat = b[1] - a[1];
        // Subdivide long straight runs (desert borders, Antarctica) so a
        // segment's chord never dips below the sphere's surface.
        const steps = Math.max(
          1,
          Math.ceil(Math.max(Math.abs(dlon), Math.abs(dlat)) / 2),
        );
        for (let s = 0; s < steps; s++) {
          pushPt(a[1] + (dlat * s) / steps, a[0] + (dlon * s) / steps);
          pushPt(
            a[1] + (dlat * (s + 1)) / steps,
            a[0] + (dlon * (s + 1)) / steps,
          );
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  return new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({
      color: 0xece7d9,
      transparent: true,
      opacity: 0.36,
    }),
  );
}

interface SceneRefs {
  THREE: Any;
  renderer: Any;
  scene: Any;
  camera: Any;
  globeGroup: Any;
  markerGroup: Any;
  gdeltGroup: Any;
  alertGroup: Any;
  lineGroup: Any;
  raycaster: Any;
  pointer: Any;
}

interface GlobeProps {
  snapshot: GlobeSnapshot;
  onSelectDemo: (id: number) => void;
  onSelectGdelt: (index: number) => void;
  onSelectAlert: (index: number) => void;
  onSelectCluster: (members: ClusterMember[], lat: number, lon: number) => void;
  onZoomChange: (pct: number, atMin: boolean, atMax: boolean) => void;
  onError: (message: string) => void;
}

export const Globe = forwardRef<GlobeHandle, GlobeProps>(function Globe(
  props,
  ref,
) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const snapRef = useRef<GlobeSnapshot>(props.snapshot);
  snapRef.current = props.snapshot;
  const cbRef = useRef(props);
  cbRef.current = props;
  const sceneRef = useRef<SceneRefs | null>(null);
  const viewRef = useRef({
    targetRotY: props.snapshot.viewRotY,
    targetRotX: props.snapshot.viewRotX,
    targetZoom: DEFAULT_ZOOM,
    autoAngle: props.snapshot.viewRotY,
    isDragging: false,
  });
  const lastViewNonce = useRef(props.snapshot.viewNonce);

  function reportZoom() {
    const v = viewRef.current;
    cbRef.current.onZoomChange(
      Math.round((DEFAULT_ZOOM / v.targetZoom) * 100),
      v.targetZoom <= MIN_ZOOM + 0.01,
      v.targetZoom >= MAX_ZOOM - 0.01,
    );
  }

  function zoomStep(dir: number) {
    const v = viewRef.current;
    v.targetZoom = clampZoom(v.targetZoom * (dir > 0 ? 0.78 : 1 / 0.78));
    reportZoom();
  }

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomStep(1),
    zoomOut: () => zoomStep(-1),
  }));

  // ---- marker builders (read the mutable snapshot mirror) ----
  function visibleEvents() {
    const s = snapRef.current;
    return EVENTS.filter((ev) => {
      if (ev.day > s.day) return false;
      if (!s.layers[ev.cat]) return false;
      if (s.theater === "global") return true;
      return ev.theater === s.theater;
    });
  }

  function clearGroup(group: Any) {
    while (group.children.length) group.remove(group.children[0]);
  }

  // ---- declutter layout ----
  // Markers from the three layers routinely land on the same spot: a demo
  // city marker sits exactly on its oblast's alert centroid (Kyiv, Kharkiv,
  // Odesa, Zaporizhzhia, Poltava, Kherson…), and neighbouring oblast
  // centroids are only a degree or two apart.
  //
  // Two-stage declutter:
  //  1. Repulsion (all screens): every pair of rendered markers is pushed
  //     apart until they sit at least ~2.2° from each other, while a weak
  //     spring keeps each marker near its true position. On desktop at
  //     theater zoom that alone separates the Ukraine cluster.
  //  2. Clustering (narrow screens, or any screen zoomed far out): on a
  //     phone the whole of Ukraine is ~60px wide, so NO geographic spread
  //     can separate ~20 markers — they still touch after stage 1. When
  //     the projected size of a degree is so small that markers would land
  //     within ~26px of each other, markers whose true positions fall
  //     within that pixel distance collapse into one numbered badge at
  //     their centroid. The badge splits back into individual markers as
  //     the user zooms in (the layout is recomputed as the camera moves),
  //     and tapping it opens a member list, so every marker stays
  //     reachable at every zoom. Only the plotting is grouped — the
  //     underlying sources are never merged.
  // Positions stay truthful at oblast/theater scale (an alert triangle
  // marks its oblast as a whole, never a precise point).
  const layoutRef = useRef(new Map<string, { lat: number; lon: number }>());
  const layoutDistRef = useRef(0);
  const clusterRef = useRef<{
    clusters: Array<{ lat: number; lon: number; members: ClusterMember[] }>;
    memberToCluster: Map<string, number>;
  }>({ clusters: [], memberToCluster: new Map() });

  function computeLayout() {
    const s = snapRef.current;
    interface Entry {
      key: string;
      lat: number;
      lon: number;
      member: ClusterMember;
    }
    const entries: Entry[] = [];
    visibleEvents().forEach((ev) =>
      entries.push({
        key: "d" + ev.id,
        lat: ev.lat,
        lon: ev.lon,
        member: { kind: "demo", id: ev.id },
      }),
    );
    if (s.layers.gdelt && s.gdeltStatus === "live") {
      s.gdeltArticles.forEach((a, i) => {
        const p = a._place || { lat: 0, lon: 0 };
        entries.push({
          key: "g" + i,
          lat: p.lat,
          lon: p.lon,
          member: { kind: "gdelt", id: i },
        });
      });
    }
    if (s.layers.alerts && s.alertsLive && s.theater !== "middleeast") {
      s.alertItems.forEach((it, i) =>
        entries.push({
          key: "a" + i,
          lat: it.lat,
          lon: it.lon,
          member: { kind: "alert", id: i },
        }),
      );
    }

    // ---- stage 2 decision: would markers land within ~26px of each
    // other on screen at the current zoom and viewport size? ----
    const wrap = wrapRef.current;
    const widthPx = wrap?.clientWidth || 1024;
    const heightPx = wrap?.clientHeight || 768;
    const dist = sceneRef.current
      ? sceneRef.current.camera.position.z
      : viewRef.current.targetZoom;
    layoutDistRef.current = dist;
    // Camera fov is 42°, so the visible world height at the globe is
    // 2 * dist * tan(21°); one degree of arc at marker radius is
    // pi * 1.66 / 180 world units.
    const pxPerUnit = heightPx / (2 * dist * Math.tan((21 * Math.PI) / 180));
    const pxPerDeg = (pxPerUnit * Math.PI * 1.66) / 180;
    const cellDeg = 26 / Math.max(pxPerDeg, 0.001);
    const clustering =
      cellDeg > 2.3 && (widthPx < 720 || cellDeg > 5);

    const groups: Array<{ lat: number; lon: number; members: ClusterMember[] }> =
      [];
    const keyToGroup = new Map<string, number>();
    if (clustering) {
      // Greedy single pass over true positions: join the first group whose
      // centroid is within one cell, else start a new group.
      for (const e of entries) {
        const cos = Math.cos((e.lat * Math.PI) / 180) || 1;
        let found = -1;
        for (let gi = 0; gi < groups.length; gi++) {
          const g = groups[gi];
          if (!g) continue;
          const dLat = e.lat - g.lat;
          const dLon = (e.lon - g.lon) * cos;
          if (Math.sqrt(dLat * dLat + dLon * dLon) <= cellDeg) {
            found = gi;
            break;
          }
        }
        if (found >= 0) {
          const g = groups[found];
          if (g) {
            const n = g.members.length;
            g.lat = (g.lat * n + e.lat) / (n + 1);
            g.lon = (g.lon * n + e.lon) / (n + 1);
            g.members.push(e.member);
            keyToGroup.set(e.key, found);
          }
        } else {
          groups.push({ lat: e.lat, lon: e.lon, members: [e.member] });
          keyToGroup.set(e.key, groups.length - 1);
        }
      }
    }
    // Only groups of 2+ become badges; singletons render as themselves.
    const badges = groups.filter((g) => g.members.length >= 2);
    const memberToCluster = new Map<string, number>();
    if (clustering) {
      for (const [key, gi] of keyToGroup) {
        const g = groups[gi];
        if (!g || g.members.length < 2) continue;
        const bi = badges.indexOf(g);
        if (bi >= 0) memberToCluster.set(key, bi);
      }
    }
    clusterRef.current = { clusters: badges, memberToCluster };

    // ---- stage 1: repulsion among the entities actually rendered
    // (singletons at their true spots, badges at their centroids) ----
    const pts: Array<{
      key: string;
      lat0: number;
      lon0: number;
      lat: number;
      lon: number;
      cos: number;
    }> = [];
    for (const e of entries) {
      if (memberToCluster.has(e.key)) continue;
      pts.push({
        key: e.key,
        lat0: e.lat,
        lon0: e.lon,
        lat: e.lat,
        lon: e.lon,
        cos: Math.cos((e.lat * Math.PI) / 180) || 1,
      });
    }
    badges.forEach((c, ci) => {
      pts.push({
        key: "c" + ci,
        lat0: c.lat,
        lon0: c.lon,
        lat: c.lat,
        lon: c.lon,
        cos: Math.cos((c.lat * Math.PI) / 180) || 1,
      });
    });
    const MIN_SEP = clustering ? Math.max(2.15, cellDeg * 0.8) : 2.15;
    for (let iter = 0; iter < 90; iter++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i];
          const b = pts[j];
          if (!a || !b) continue;
          let dLat = b.lat - a.lat;
          let dLon = (b.lon - a.lon) * a.cos;
          let dist2 = Math.sqrt(dLat * dLat + dLon * dLon);
          if (dist2 >= MIN_SEP) continue;
          if (dist2 < 1e-4) {
            // Coincident points: split along a deterministic direction.
            const ang = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
            dLat = Math.cos(ang);
            dLon = Math.sin(ang);
            dist2 = 1;
          }
          const push = (MIN_SEP - Math.min(dist2, MIN_SEP)) / 2;
          const ux = dLat / dist2;
          const uy = dLon / dist2;
          a.lat -= ux * push;
          a.lon -= (uy * push) / a.cos;
          b.lat += ux * push;
          b.lon += (uy * push) / b.cos;
        }
      }
      for (const p of pts) {
        p.lat += (p.lat0 - p.lat) * 0.05;
        p.lon += (p.lon0 - p.lon) * 0.05;
      }
    }
    const map = new Map<string, { lat: number; lon: number }>();
    for (const p of pts) map.set(p.key, { lat: p.lat, lon: p.lon });
    layoutRef.current = map;
  }

  function laidOut(
    key: string,
    lat: number,
    lon: number,
  ): { lat: number; lon: number } {
    return layoutRef.current.get(key) ?? { lat, lon };
  }

  function buildMarkers() {
    const sc = sceneRef.current;
    if (!sc) return;
    const { THREE, markerGroup } = sc;
    const s = snapRef.current;
    clearGroup(markerGroup);
    visibleEvents().forEach((ev) => {
      if (clusterRef.current.memberToCluster.has("d" + ev.id)) return;
      const at = laidOut("d" + ev.id, ev.lat, ev.lon);
      const pos = latLonToVec3(THREE, at.lat, at.lon, 1.66);
      const col =
        ev.cat === "control"
          ? ev.title.indexOf("Russian control") > -1 ||
            ev.place.indexOf("Donetsk") === 0
            ? RUSSIAN_COLOR
            : CAT_COLOR[ev.cat]
          : CAT_COLOR[ev.cat];
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(
          ev.id === s.selectedId && s.selectedKind === "demo" ? 0.042 : 0.027,
          16,
          16,
        ),
        new THREE.MeshBasicMaterial({ color: col }),
      );
      m.position.copy(pos);
      m.userData.eventId = ev.id;
      markerGroup.add(m);
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      hit.position.copy(pos);
      hit.userData.eventId = ev.id;
      markerGroup.add(hit);
      // The selection ring is drawn only for the selected marker: one ring
      // per dot made every cluster a stack of overlapping circles.
      if (ev.id === s.selectedId && s.selectedKind === "demo") {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.042, 0.054, 32),
          new THREE.MeshBasicMaterial({
            color: col,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide,
          }),
        );
        ring.position.copy(latLonToVec3(THREE, at.lat, at.lon, 1.665));
        ring.lookAt(latLonToVec3(THREE, at.lat, at.lon, 3));
        ring.userData.eventId = ev.id;
        markerGroup.add(ring);
      }
      if (ev.cat === "strikes") {
        const glow = new THREE.Mesh(
          new THREE.SphereGeometry(0.058, 16, 16),
          new THREE.MeshBasicMaterial({
            color: 0xbf7f52,
            transparent: true,
            opacity: 0.16,
          }),
        );
        glow.position.copy(pos);
        glow.userData.pulse = true;
        glow.userData.eventId = ev.id;
        markerGroup.add(glow);
      }
    });
  }

  function buildLines() {
    const sc = sceneRef.current;
    if (!sc) return;
    const { THREE, lineGroup } = sc;
    const s = snapRef.current;
    clearGroup(lineGroup);
    if (!s.layers.frontline) return;
    const lines = FRONTLINES[s.theater] || FRONTLINES.global;
    const pts = lines.map((p) => latLonToVec3(THREE, p[0], p[1], 1.67));
    const curve = new THREE.CatmullRomCurve3(pts);
    lineGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 64, 0.012, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xd0a95c }),
      ),
    );
    lineGroup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 64, 0.032, 6, false),
        new THREE.MeshBasicMaterial({
          color: 0xd0a95c,
          transparent: true,
          opacity: 0.15,
        }),
      ),
    );
  }

  function buildGdeltMarkers() {
    const sc = sceneRef.current;
    if (!sc) return;
    const { THREE, gdeltGroup } = sc;
    const s = snapRef.current;
    clearGroup(gdeltGroup);
    if (!s.layers.gdelt || s.gdeltStatus !== "live") return;
    s.gdeltArticles.forEach((a, i) => {
      if (clusterRef.current.memberToCluster.has("g" + i)) return;
      const p = a._place || { lat: 0, lon: 0 };
      const at = laidOut("g" + i, p.lat, p.lon);
      const pos = latLonToVec3(THREE, at.lat, at.lon, 1.68);
      const size = s.selectedKind === "gdelt" && s.selectedGdelt === i ? 0.055 : 0.04;
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(size),
        new THREE.MeshBasicMaterial({ color: GDELT_COLOR }),
      );
      m.position.copy(pos);
      m.userData.gdeltIndex = i;
      m.userData.gdeltDiamond = true;
      gdeltGroup.add(m);
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      hit.position.copy(pos);
      hit.userData.gdeltIndex = i;
      gdeltGroup.add(hit);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.06, 0.072, 4),
        new THREE.MeshBasicMaterial({
          color: 0xd0a95c,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
        }),
      );
      ring.position.copy(latLonToVec3(THREE, at.lat, at.lon, 1.685));
      ring.lookAt(latLonToVec3(THREE, at.lat, at.lon, 3));
      ring.rotation.z = Math.PI / 4;
      ring.userData.gdeltIndex = i;
      gdeltGroup.add(ring);
    });
  }

  function buildAlertMarkers() {
    const sc = sceneRef.current;
    if (!sc) return;
    const { THREE, alertGroup } = sc;
    const s = snapRef.current;
    clearGroup(alertGroup);
    if (!s.layers.alerts || !s.alertsLive) return;
    if (s.theater === "middleeast") return;
    s.alertItems.forEach((it, i) => {
      if (clusterRef.current.memberToCluster.has("a" + i)) return;
      const col = it.level === "red" ? ALERT_RED : ALERT_YELLOW;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0.04);
      shape.lineTo(-0.034, -0.028);
      shape.lineTo(0.034, -0.028);
      shape.closePath();
      const m = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }),
      );
      const at = laidOut("a" + i, it.lat, it.lon);
      const pos = latLonToVec3(THREE, at.lat, at.lon, 1.685);
      m.position.copy(pos);
      m.lookAt(latLonToVec3(THREE, at.lat, at.lon, 3));
      m.userData.alertIndex = i;
      m.userData.alertTri = true;
      if (s.selectedKind === "alert" && s.selectedAlert === i)
        m.scale.set(1.35, 1.35, 1.35);
      alertGroup.add(m);
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      hit.position.copy(pos);
      hit.userData.alertIndex = i;
      alertGroup.add(hit);
    });
  }

  // Cluster badges: one numbered disc per group of markers that would
  // stack on screen at this zoom/viewport (see computeLayout stage 2).
  // The sprite is visual only — raycast is disabled on it and an invisible
  // hit sphere carries the tap, so sprite raycasting quirks in the
  // vendored three.js build can never break marker picking.
  function buildClusters() {
    const sc = sceneRef.current;
    if (!sc) return;
    const { THREE, markerGroup } = sc;
    const s = snapRef.current;
    const { clusters } = clusterRef.current;
    clusters.forEach((c, ci) => {
      const at = laidOut("c" + ci, c.lat, c.lon);
      const pos = latLonToVec3(THREE, at.lat, at.lon, 1.7);
      const hasSelected = c.members.some(
        (m) =>
          (m.kind === "demo" && s.selectedKind === "demo" && s.selectedId === m.id) ||
          (m.kind === "gdelt" && s.selectedKind === "gdelt" && s.selectedGdelt === m.id) ||
          (m.kind === "alert" && s.selectedKind === "alert" && s.selectedAlert === m.id),
      );
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: makeBadgeTexture(THREE, c.members.length, hasSelected),
          depthWrite: false,
        }),
      );
      sprite.position.copy(pos);
      const sc2 = hasSelected ? 0.21 : 0.18;
      sprite.scale.set(sc2, sc2, 1);
      sprite.raycast = () => {};
      markerGroup.add(sprite);
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(0.115, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      hit.position.copy(pos);
      hit.userData.clusterMembers = c.members;
      hit.userData.clusterLat = c.lat;
      hit.userData.clusterLon = c.lon;
      markerGroup.add(hit);
    });
  }

  function rebuildAll() {
    computeLayout();
    buildMarkers();
    buildLines();
    buildGdeltMarkers();
    buildAlertMarkers();
    buildClusters();
  }

  // ---- scene init (once) ----
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const THREE = getTHREE();
    if (!THREE) {
      cbRef.current.onError(
        "WebGL globe failed to start in this browser. Controls, feeds and assessments below still work.",
      );
      return;
    }
    let renderer: Any;
    try {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(
        42,
        wrap.clientWidth / wrap.clientHeight,
        0.1,
        100,
      );
      camera.position.set(0, 0, wrap.clientWidth < 720 ? 5.0 : 3.85);
      viewRef.current.targetZoom = camera.position.z;
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(wrap.clientWidth, wrap.clientHeight);
      wrap.appendChild(renderer.domElement);

      const globeGroup = new THREE.Group();
      scene.add(globeGroup);
      scene.add(new THREE.AmbientLight(0xbdb6a4, 0.9));
      const dir = new THREE.DirectionalLight(0xf2edde, 1.25);
      dir.position.set(5, 3, 5);
      scene.add(dir);
      const rim = new THREE.DirectionalLight(0xd8d2bf, 0.65);
      rim.position.set(-6, -2, -4);
      scene.add(rim);
      const earthMesh = new THREE.Mesh(
        new THREE.SphereGeometry(1.62, 64, 64),
        new THREE.MeshPhongMaterial({
          map: makeEarthTexture(THREE),
          shininess: 10,
          specular: new THREE.Color(0x3a3a35),
        }),
      );
      globeGroup.add(earthMesh);
      globeGroup.add(buildBorders(THREE));
      const atmo = new THREE.Mesh(
        new THREE.SphereGeometry(1.78, 64, 64),
        new THREE.ShaderMaterial({
          vertexShader:
            "varying vec3 vN; void main(){vN=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
          fragmentShader:
            "varying vec3 vN; void main(){float i=pow(0.68-dot(vN,vec3(0.,0.,1.)),3.5); gl_FragColor=vec4(0.85,0.82,0.72,1.0)*i*0.85;}",
          blending: THREE.AdditiveBlending,
          side: THREE.BackSide,
          transparent: true,
          depthWrite: false,
        }),
      );
      scene.add(atmo);
      const dotGeo = new THREE.BufferGeometry();
      const pts: number[] = [];
      for (let i = 0; i < 900; i++) {
        const y = 1 - (i / 899) * 2;
        const r = Math.sqrt(1 - y * y);
        const th = i * 2.39996;
        pts.push(Math.cos(th) * r * 1.625, y * 1.625, Math.sin(th) * r * 1.625);
      }
      dotGeo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(pts, 3),
      );
      globeGroup.add(
        new THREE.Points(
          dotGeo,
          new THREE.PointsMaterial({
            color: 0xa09b8f,
            size: 0.012,
            transparent: true,
            opacity: 0.22,
          }),
        ),
      );
      const sg = new THREE.BufferGeometry();
      const sp: number[] = [];
      for (let j = 0; j < 600; j++) {
        const v = new THREE.Vector3()
          .randomDirection()
          .multiplyScalar(9 + Math.random() * 14);
        sp.push(v.x, v.y, v.z);
      }
      sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
      scene.add(
        new THREE.Points(
          sg,
          new THREE.PointsMaterial({
            color: 0xece7d9,
            size: 0.05,
            transparent: true,
            opacity: 0.55,
          }),
        ),
      );
      const markerGroup = new THREE.Group();
      globeGroup.add(markerGroup);
      const gdeltGroup = new THREE.Group();
      globeGroup.add(gdeltGroup);
      const alertGroup = new THREE.Group();
      globeGroup.add(alertGroup);
      const lineGroup = new THREE.Group();
      globeGroup.add(lineGroup);
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      sceneRef.current = {
        THREE,
        renderer,
        scene,
        camera,
        globeGroup,
        markerGroup,
        gdeltGroup,
        alertGroup,
        lineGroup,
        raycaster,
        pointer,
      };
      globeGroup.rotation.y = viewRef.current.autoAngle;
      globeGroup.rotation.x = viewRef.current.targetRotX;
      rebuildAll();
      reportZoom();

      // ---- pointer interaction (drag rotate, pinch zoom, tap select) ----
      const el = renderer.domElement as HTMLCanvasElement;
      el.style.touchAction = "none";
      el.style.cursor = "grab";
      const activePointers: Record<number, { x: number; y: number }> = {};
      let pinching = false;
      let pinchDist = 0;
      let prevX = 0;
      let prevY = 0;
      let downX = 0;
      let downY = 0;
      let movedDist = 0;
      let suppressTap = false;
      const view = viewRef.current;
      const pointerCount = () => Object.keys(activePointers).length;
      const currentPinchDist = () => {
        const ks = Object.keys(activePointers);
        if (ks.length < 2) return 0;
        const a = activePointers[Number(ks[0])] as { x: number; y: number };
        const b = activePointers[Number(ks[1])] as { x: number; y: number };
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        return Math.sqrt(dx * dx + dy * dy);
      };
      const handleTap = (e: PointerEvent) => {
        const r = wrap.getBoundingClientRect();
        pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const targets = markerGroup.children.concat(
          gdeltGroup.children,
          alertGroup.children,
        );
        const hits = raycaster.intersectObjects(targets, false);
        // Scan ALL hits front-to-back: overlapping markers and strike glow
        // halos sit in front of the marker they belong to, so the first hit
        // carrying an ID wins.
        for (let i = 0; i < hits.length; i++) {
          const u = hits[i].object.userData;
          if (Array.isArray(u.clusterMembers)) {
            // Badge tap: center the globe on the badge and zoom in — the
            // layout recomputes as the camera closes in, so the badge
            // splits into its individual markers — and let the app list
            // every member so each stays reachable even at max zoom.
            const v = latLonToVec3(THREE, u.clusterLat, u.clusterLon, 1);
            let ry = Math.atan2(-v.x, v.z);
            const z2 = Math.sqrt(v.x * v.x + v.z * v.z);
            while (ry - view.targetRotY > Math.PI) ry -= Math.PI * 2;
            while (view.targetRotY - ry > Math.PI) ry += Math.PI * 2;
            view.targetRotY = ry;
            view.autoAngle = ry;
            view.targetRotX = Math.max(
              -1.1,
              Math.min(1.1, Math.atan2(v.y, z2)),
            );
            view.targetZoom = clampZoom(view.targetZoom * 0.6);
            reportZoom();
            cbRef.current.onSelectCluster(
              u.clusterMembers,
              u.clusterLat,
              u.clusterLon,
            );
            return;
          }
          if (typeof u.alertIndex === "number") {
            cbRef.current.onSelectAlert(u.alertIndex);
            return;
          }
          if (typeof u.gdeltIndex === "number") {
            cbRef.current.onSelectGdelt(u.gdeltIndex);
            return;
          }
          if (u.eventId) {
            cbRef.current.onSelectDemo(u.eventId);
            return;
          }
        }
      };
      const onPointerDown = (e: PointerEvent) => {
        activePointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* noop */
        }
        if (pointerCount() === 2) {
          pinching = true;
          view.isDragging = false;
          pinchDist = currentPinchDist();
          el.style.cursor = "grabbing";
        } else if (pointerCount() === 1) {
          view.isDragging = true;
          prevX = e.clientX;
          prevY = e.clientY;
          downX = e.clientX;
          downY = e.clientY;
          movedDist = 0;
          el.style.cursor = "grabbing";
        }
      };
      const onPointerMove = (e: PointerEvent) => {
        if (!activePointers[e.pointerId]) return;
        activePointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        if (pinching && pointerCount() >= 2) {
          const nd = currentPinchDist();
          if (pinchDist > 0 && nd > 0) {
            view.targetZoom = clampZoom(view.targetZoom * (pinchDist / nd));
            reportZoom();
          }
          if (nd > 0) pinchDist = nd;
          return;
        }
        if (!view.isDragging) return;
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        prevX = e.clientX;
        prevY = e.clientY;
        movedDist = Math.max(
          movedDist,
          Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY),
        );
        view.targetRotY += dx * 0.005;
        view.targetRotX += dy * 0.003;
        view.targetRotX = Math.max(-1.1, Math.min(1.1, view.targetRotX));
        view.autoAngle = view.targetRotY;
      };
      const endPointer = (e: PointerEvent) => {
        const wasPinching = pinching;
        delete activePointers[e.pointerId];
        if (pointerCount() < 2) pinching = false;
        if (pointerCount() === 1) {
          const ks = Object.keys(activePointers);
          const p = activePointers[Number(ks[0])] as { x: number; y: number };
          prevX = p.x;
          prevY = p.y;
          view.isDragging = true;
          suppressTap = true;
        } else if (pointerCount() === 0) {
          view.isDragging = false;
          el.style.cursor = "grab";
          if (!wasPinching && !suppressTap && movedDist <= 8) handleTap(e);
          suppressTap = false;
          movedDist = 0;
        }
      };
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        view.targetZoom = clampZoom(view.targetZoom + e.deltaY * 0.003);
        reportZoom();
      };
      el.addEventListener("pointerdown", onPointerDown);
      el.addEventListener("pointermove", onPointerMove);
      el.addEventListener("pointerup", endPointer);
      el.addEventListener("pointercancel", endPointer);
      el.addEventListener("wheel", onWheel, { passive: false });

      const ro = new ResizeObserver(() => {
        const w = wrap.clientWidth;
        const h = wrap.clientHeight;
        if (!w || !h) return;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        // Clustering depends on the viewport size: crossing the narrow
        // threshold (rotation, window resize) re-decides badge vs dots.
        rebuildAll();
      });
      ro.observe(wrap);

      let raf = 0;
      let clockT = 0;
      const animate = () => {
        raf = requestAnimationFrame(animate);
        try {
          clockT += 0.016;
          const s = snapRef.current;
          if (s.rotating && !view.isDragging && !pinching) {
            view.autoAngle += 0.0016;
            view.targetRotY = view.autoAngle;
          }
          if (Math.abs(camera.position.z - view.targetZoom) > 0.001) {
            camera.position.z +=
              (view.targetZoom - camera.position.z) * 0.14;
          }
          // Zoom-dependent separation: once the camera has closed in (or
          // pulled back) by ~15% since the layout was computed, recompute
          // it — cluster badges split into individual markers on the way
          // in and re-form on the way out.
          if (
            layoutDistRef.current > 0 &&
            Math.abs(camera.position.z - layoutDistRef.current) /
              layoutDistRef.current >
              0.15
          ) {
            rebuildAll();
          }
          if (!view.isDragging) {
            globeGroup.rotation.y +=
              (view.targetRotY - globeGroup.rotation.y) * 0.06;
            globeGroup.rotation.x +=
              (view.targetRotX - globeGroup.rotation.x) * 0.06;
          } else {
            globeGroup.rotation.y = view.targetRotY;
            globeGroup.rotation.x = view.targetRotX;
          }
          markerGroup.children.forEach((ch: Any, i: number) => {
            if (ch.userData.pulse) {
              const sc2 = 1 + 0.35 * Math.sin(clockT * 3 + i);
              ch.scale.set(sc2, sc2, sc2);
            }
          });
          gdeltGroup.children.forEach((ch: Any, i: number) => {
            if (ch.userData.gdeltDiamond) {
              const sc2 = 1 + 0.18 * Math.sin(clockT * 2.4 + i);
              ch.scale.set(sc2, sc2, sc2);
              ch.rotation.y += 0.01;
            }
          });
          alertGroup.children.forEach((ch: Any, i: number) => {
            if (ch.userData.alertTri) {
              const base =
                s.selectedKind === "alert" &&
                s.selectedAlert === ch.userData.alertIndex
                  ? 1.35
                  : 1;
              const sc2 = base * (1 + 0.16 * Math.sin(clockT * 3 + i));
              ch.scale.set(sc2, sc2, sc2);
            }
          });
          renderer.render(scene, camera);
        } catch {
          /* keep loop */
        }
      };
      animate();

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        el.removeEventListener("pointerdown", onPointerDown);
        el.removeEventListener("pointermove", onPointerMove);
        el.removeEventListener("pointerup", endPointer);
        el.removeEventListener("pointercancel", endPointer);
        el.removeEventListener("wheel", onWheel);
        sceneRef.current = null;
        try {
          renderer.dispose();
        } catch {
          /* noop */
        }
        if (el.parentElement === wrap) wrap.removeChild(el);
      };
    } catch {
      cbRef.current.onError(
        "WebGL globe failed to start in this browser. Controls, feeds and assessments below still work.",
      );
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- rebuild markers when the snapshot changes; apply theater jumps ----
  useEffect(() => {
    if (!sceneRef.current) return;
    const s = props.snapshot;
    if (s.viewNonce !== lastViewNonce.current) {
      lastViewNonce.current = s.viewNonce;
      viewRef.current.targetRotY = s.viewRotY;
      viewRef.current.targetRotX = s.viewRotX;
      viewRef.current.autoAngle = s.viewRotY;
      viewRef.current.targetZoom = s.viewZoom;
      reportZoom();
    }
    rebuildAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.snapshot]);

  return <div id="three-wrap" ref={wrapRef} />;
});

/** 2D starfield canvas behind the globe (ported from the static app). */
export function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let stars: Array<{ x: number; y: number; r: number; p: number; s: number }> =
      [];
    let W = 0;
    let H = 0;
    const resize = () => {
      W = c.width = window.innerWidth;
      H = c.height = window.innerHeight;
      stars = [];
      for (let i = 0; i < 380; i++) {
        stars.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: Math.random() * 1.3 + 0.2,
          p: Math.random() * Math.PI * 2,
          s: 0.4 + Math.random() * 1.2,
        });
      }
    };
    window.addEventListener("resize", resize);
    resize();
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    let raf = 0;
    const tick = (t: number) => {
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i] as { x: number; y: number; r: number; p: number; s: number };
        const a = reduced
          ? 0.7
          : 0.3 + 0.5 * Math.abs(Math.sin(t * 0.0004 * s.s + s.p));
        ctx.globalAlpha = a;
        ctx.fillStyle =
          i % 7 === 0 ? "#d8d2bf" : i % 5 === 0 ? "#d0a95c" : "#ece7d9";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas id="stars" ref={canvasRef} aria-hidden="true" />;
}
