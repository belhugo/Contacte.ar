// Service worker de Contacte.ar
// - Precachea el "app shell" (HTML, CSS, JS y fuentes propias) para abrir la app sin conexión.
// - Páginas y JS propios: red primero, con respaldo en caché.
// - Recursos estáticos (assets/, imágenes): caché primero y se refrescan en segundo plano.
// - Solo se cachean recursos de la app y de cdn.jsdelivr.net (supabase-js). Las llamadas a la API de
//   Supabase (otro origen) no pasan por acá: los datos de usuario se guardan cifrados en IndexedDB.
//
// Subir SHELL_VERSION fuerza la actualización de todo lo cacheado.
const SHELL_VERSION = 3;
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

async function networkFirst(request, preload) {
  try {
    const preloaded = preload ? await preload : null;
    const response = preloaded || (await fetch(request));
    await putIfOk(request, response);
    return response;
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    // ignoreSearch: contacts.html?list=123 usa la misma página cacheada.
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === "navigate") {
      const offline = await cache.match(OFFLINE_URL);
      if (offline) return offline;
      return new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((r) => putIfOk(request, r)).catch(() => null);
  if (cached) return cached;
  const response = await refresh;
  return response || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") {
      event.respondWith(networkFirst(request, event.preloadResponse));
    } else if (url.pathname.includes("/assets/") || url.pathname.includes("/public/img/")) {
      event.respondWith(cacheFirst(request));
    } else {
      event.respondWith(networkFirst(request));
    }
  } else if (url.hostname === "cdn.jsdelivr.net") {
    // supabase-js (módulo ESM y script UMD): se cachea la primera vez que se carga con conexión.
    event.respondWith(cacheFirst(request));
  }
});
