// Client for the same-origin alerts endpoint (Cloudflare Pages Function at
// functions/api/alerts.js). The function fetches the alerts.in.ua public
// report server-side — the browser cannot, alerts.in.ua sends no CORS
// headers — and returns the parsed oblasts under air raid alert.
//
// The URL is resolved relative to the current directory so the app works
// under any sub-path (e.g. /experiments/ or /experiments/global-conflicts/).

export interface AlertItem {
  name: string;
  lat: number;
  lon: number;
  level: "red" | "yellow";
  mixed: boolean;
  levelNote: string;
  types: string;
  since: string;
  duration: string;
  areasCount: number | null;
  areasText: string;
  recent: string;
}

export interface AlertsData {
  ok: boolean;
  items: AlertItem[];
  fetchedAt: string;
  reportTime: string;
  error: string;
}

export type ApiResponse<T, K extends keyof T> = T[K] extends (
  ...args: never[]
) => Promise<infer R>
  ? R
  : never;

async function getAlerts(): Promise<AlertsData> {
  const base = window.location.pathname.endsWith("/")
    ? window.location.pathname
    : window.location.pathname + "/";
  const res = await fetch(base + "api/alerts", { cache: "no-store" });
  if (!res.ok) throw new Error(`alerts endpoint returned HTTP ${res.status}`);
  return (await res.json()) as AlertsData;
}

export const api = { getAlerts };
