"use strict";

const home = new URL("./", self.location);
const prefix = "fogli-viaggio-pdf:" + home.pathname + ":";
const version = "v11.1.1-test";
const cacheName = prefix + version;
const indexPath = new URL("index.html", home).pathname;
const assets = new Set([
  "./", "style.css", "app.js", "pdf-servizio.js", "pdf-fields.js", "pdf-lib.min.js",
  "gestione-tour.js", "pdf-impaginazione.js", "pdf-resoconto.js", "pdf-tour.js",
  "installazione.js", "drive-sync.js",
  "manifest.webmanifest", "https://giomaglione75-crypto.github.io/app-spese-viaggio/icon-192.png", "https://giomaglione75-crypto.github.io/app-spese-viaggio/icon-512.png", "https://giomaglione75-crypto.github.io/app-spese-viaggio/favicon.ico", "https://giomaglione75-crypto.github.io/app-spese-viaggio/apple-touch-icon.png", "https://giomaglione75-crypto.github.io/app-spese-viaggio/logo-modello.png"
].map(file => new URL(file, home).href));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // The hosting service redirects index.html. Cache the canonical page directly.
    try {
      await cache.addAll([...assets].map(url => new Request(url, {
        cache: "reload", redirect: "error"
      })));
      const [shell, script] = await Promise.all([
        cache.match(home.href).then(response => response.text()),
        cache.match(new URL("app.js", home).href).then(response => response.text())
      ]);
      if (!shell.includes('name="application-version" content="' + version + '"') ||
          !script.includes('const appVersion = "' + version + '";')) {
        throw new Error("I file della nuova versione non sono ancora allineati.");
      }
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", event => {
  if (event.data?.type !== "ACTIVATE_APP_UPDATE" || !event.ports[0] || !event.source?.id) return;
  const reply = event.ports[0];
  event.waitUntil((async () => {
    try {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const appWindows = windows.filter(client => new URL(client.url).pathname.startsWith(home.pathname));
      if (!appWindows.some(client => client.id === event.source.id)) {
        reply.postMessage({ ok: false });
        return;
      }
      if (appWindows.some(client => client.id !== event.source.id)) {
        reply.postMessage({ ok: false, reason: "other-tabs" });
        return;
      }
      await self.skipWaiting();
      reply.postMessage({ ok: true });
    } catch {
      reply.postMessage({ ok: false });
    }
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== home.origin) return;
  const navigation = request.mode === "navigate";
  if (navigation && url.pathname !== home.pathname && url.pathname !== indexPath) return;
  const asset = navigation ? home.href : url.href;
  if (!assets.has(asset)) return;
  event.respondWith((async () => {
    const cached = await caches.match(asset, { cacheName }).catch(() => undefined);
    if (cached && !cached.redirected) return cached;
    return fetch(request);
  })());
});
