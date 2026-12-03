// Service worker de Contacte.ar
// - Precachea el "app shell" (HTML, CSS, JS y fuentes propias) para abrir la app sin conexión.
// - Todo lo propio (páginas, JS, CSS, imágenes) y supabase-js: caché primero y se refresca en segundo
//   plano (stale-while-revalidate). Así la app abre al instante, con o sin conexión, y no espera a que
//   la red falle por timeout. Los cambios publicados se ven a la segunda carga (o al subir SHELL_VERSION).
// - Sin caché (primera vez) se usa la red, con un tope de espera para páginas y scripts.
// - Solo se cachean recursos de la app y de cdn.jsdelivr.net (supabase-js). Las llamadas a la API de
//   Supabase (otro origen) no pasan por acá: los datos de usuario se guardan cifrados en IndexedDB.
//
// Subir SHELL_VERSION fuerza la actualización de todo lo cacheado.
const SHELL_VERSION = 4;
const NETWORK_TIMEOUT_MS = 4000;
const CACHE_NAME = `contacte-shell-v${SHELL_VERSION}`;
const OFFLINE_URL = "./offline.html";

const SHELL = [
  "./", "./index.html", "./lists.html", "./contacts.html", "./profile.html", "./offline.html",
  "./auth/auth-login.html",
  "./manifest.json",
  "./assets/compiled/css/app.css",
  "./assets/compiled/css/app-dark.css",
  "./public/css/custom.css",
  "./assets/extensions/@fortawesome/fontawesome-free/css/all.min.css",
  "./assets/extensions/sweetalert2/sweetalert2.min.css",
  "./assets/extensions/toastify-js/src/toastify.css",
  "./assets/compiled/js/app.js",
  "./assets/static/js/initTheme.js",
  "./assets/static/js/components/dark.js",
  "./assets/extensions/sweetalert2/sweetalert2.min.js",
  "./assets/extensions/toastify-js/src/toastify.js",
  "./public/js/supabase.js",
  "./public/js/header.js",
  "./public/js/lists.js",
  "./public/js/contacts.js",
  "./public/js/profile.js",
  "./public/js/escape.js",
  "./public/js/import.js",
  "./public/js/import-parsers.js",
  "./public/js/offline-store.js",
  "./public/js/offline-ui.js",
  "./public/js/offline-sync.js",
  "./public/img/mingcute--contacts-3-fill-128.png",
  "./public/img/mingcute--contacts-3-fill.png",
  "./assets/compiled/fonts/bootstrap-icons.woff2",
  "./assets/compiled/fonts/nunito-latin-400-normal.woff2",
  "./assets/compiled/fonts/nunito-latin-600-normal.woff2",
  "./assets/compiled/fonts/nunito-latin-700-normal.woff2",
  "./assets/extensions/@fortawesome/fontawesome-free/webfonts/fa-solid-900.woff2",
  "./assets/extensions/@fortawesome/fontawesome-free/webfonts/fa-regular-400.woff2",
  "./assets/extensions/@fortawesome/fontawesome-free/webfonts/fa-brands-400.woff2",
];

// supabase-js se carga desde jsDelivr (módulo ESM que a su vez importa otros módulos del mismo CDN).
// Se descarga acá, con sus dependencias, para que la app arranque sin conexión.
const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const SUPABASE_UMD = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

async function precacheEsm(cache, url, seen = new Set()) {
  if (seen.has(url) || seen.size > 40) return;
  seen.add(url);
  const response = await fetch(new Request(url, { mode: "cors" }));
  if (!response.ok) return;
  await cache.put(new Request(url, { mode: "cors" }), response.clone());
  const text = await response.text();
  const re = /(?:from|import)\s*["'](\/[^"']+)["']/g;
  let match;
  while ((match = re.exec(text))) {
    await precacheEsm(cache, new URL(match[1], url).href, seen);
  }
}

async function precacheSupabase(cache) {
  await Promise.allSettled([
    precacheEsm(cache, SUPABASE_ESM),
    fetch(new Request(SUPABASE_UMD, { mode: "no-cors" })).then((r) => cache.put(SUPABASE_UMD, r)),
  ]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // Uno por uno: si falta un archivo opcional, el resto igual se guarda.
      await Promise.allSettled(
        SHELL.map((url) => cache.add(new Request(url, { cache: "reload" })))
      );
      await precacheSupabase(cache);
    })()
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Borra cachés de versiones anteriores (incluida la vieja "offline").
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)));
      if ("navigationPreload" in self.registration) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })()
  );
});

async function putIfOk(request, response) {
  if (response && (response.ok || response.type === "opaque")) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

function fetchWithTimeout(request, ms = NETWORK_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  // Con no-cors/cors de otro origen se reutiliza la request original; se le pasa la señal.
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

async function offlineFallback(request) {
  if (request.mode === "navigate") {
    const cache = await caches.open(CACHE_NAME);
    const offline = await cache.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return Response.error();
}

// Caché primero + actualización en segundo plano. ignoreSearch: contacts.html?list=123 y
// contacts.js?v=1.3.0 usan la misma copia cacheada que el app shell.
async function staleWhileRevalidate(event, preload) {
  const { request } = event;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreSearch: true });

  const refresh = (async () => {
    const preloaded = preload ? await preload : null;
    const response = preloaded || (await fetchWithTimeout(request));
    // Se guarda con la URL sin query para que coincida con el app shell
    const key = new URL(request.url);
    const sameOrigin = key.origin === self.location.origin;
    if (sameOrigin) key.search = "";
    await putIfOk(sameOrigin ? new Request(key.href) : request, response);
    return response;
  })();

  if (cached) {
    event.waitUntil(refresh.catch(() => null));
    return cached;
  }
  try {
    return await refresh;
  } catch (error) {
    return offlineFallback(request);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin || url.hostname === "cdn.jsdelivr.net") {
    // Páginas y recursos propios, y supabase-js (módulo ESM y script UMD) del CDN.
    event.respondWith(staleWhileRevalidate(event, request.mode === "navigate" ? event.preloadResponse : null));
  }
});
