// Zone router Worker for outofelement.com
// Route: outofelement.com/experiments/global-conflicts/*
// Proxies that sub-path to the global-conflicts Pages project, preserving
// the suffix (so /experiments/global-conflicts/api/alerts reaches the
// Pages Function, and relative assets resolve under the sub-path).
// All other paths on the zone are untouched (Netlify origin unaffected).
//
// Deploy (dashboard or wrangler, needs zone Workers Routes permission):
//   wrangler deploy routing-worker.js --name global-conflicts-router \
//     --route "outofelement.com/experiments/global-conflicts/*"
// If the Pages project gets a different *.pages.dev hostname, update
// PAGES_ORIGIN below.

const PAGES_ORIGIN = "https://global-conflicts.pages.dev";
const PREFIX = "/experiments/global-conflicts";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self' https://api.gdeltproject.org",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join("; ");

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== PREFIX && !url.pathname.startsWith(PREFIX + "/")) {
      return fetch(request);
    }
    const suffix = url.pathname.slice(PREFIX.length) || "/";
    const target = new URL(PAGES_ORIGIN + suffix + url.search);
    const upstream = await fetch(target, {
      method: request.method,
      headers: request.headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual",
    });
    const headers = new Headers(upstream.headers);
    headers.set("content-security-policy", CSP);
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  },
};
