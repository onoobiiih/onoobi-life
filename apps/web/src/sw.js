/* Service worker do ONOOBI LIFE.
 * - Faz cache somente do "app shell" (HTML/JS/CSS/ícones) para abrir rápido e instalar como PWA.
 * - NUNCA armazena respostas da API (/api/*): dados pessoais e financeiros não ficam no cache do navegador.
 * - Sincronização offline de lançamentos é implementada a partir da Etapa 2 (fila local com idempotência).
 */
const VERSION = "%VERSION%";
const CACHE = `onoobi-shell-${VERSION}`;
const PRECACHE = %PRECACHE%;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("onoobi-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (req.mode === "navigate") {
    // Rede primeiro para HTML; sem conexão, abre o shell em cache.
    event.respondWith(fetch(req).catch(() => caches.match("/")));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
