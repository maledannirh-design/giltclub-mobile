const CACHE = "giltclub-v4";
const APP_SHELL_URL = "/app/";

// Keep only one canonical HTML entry in Cache Storage.
// /app/ and /app/index.html serve the same app shell, so caching both wastes space.

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    try {
      const response = await fetch(APP_SHELL_URL, { cache: "no-store" });
      if (!response.ok) throw new Error("App shell fetch failed: " + response.status);
      const cache = await caches.open(CACHE);
      try {
        await cache.put(APP_SHELL_URL, response);
      } catch (error) {
        // Storage pressure must not prevent the new worker from installing.
        console.warn("GMTC app-shell cache skipped:", error);
      }
    } catch (error) {
      console.warn("GMTC app-shell pre-cache skipped:", error);
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith("giltclub-") && key !== CACHE)
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// FCM sends data-only messages. This worker displays the notification so the
// same push is not rendered twice by both FCM and a custom notification handler.
self.addEventListener("push", event => {
  if (!event.data) return;
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data.json(); } catch (_) { return; }
    const data = payload.data || payload;
    const title = data.title || "GMTC Community";
    const options = {
      body: data.body || "Ada pengingat sesi GMTC untuk kamu.",
      icon: "/app/image/logo_giltclub.webp",
      badge: "/app/image/logo_giltclub.webp",
      tag: data.type === "chat-message" && data.roomId ? "gmtc-chat-" + data.roomId : (data.scheduleId ? "gmtc-session-" + data.scheduleId : "gmtc-push"),
      renotify: false,
      data: { url: data.url || "/app/", type: data.type || "", roomId: data.roomId || "" }
    };
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "/app/", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if ("focus" in client) {
        await client.focus();
        if ("navigate" in client) await client.navigate(targetUrl);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isAppShell = url.pathname === "/app/" || url.pathname === "/app/index.html";
  if (!isAppShell) {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }

  event.respondWith((async () => {
    try {
      const fresh = await fetch(request, { cache: "no-store" });
      if (fresh.ok) {
        try {
          const cache = await caches.open(CACHE);
          // Store only one canonical copy regardless of which shell URL was requested.
          await cache.put(APP_SHELL_URL, fresh.clone());
        } catch (error) {
          // Do not let a cache quota failure break normal online navigation.
          console.warn("GMTC app-shell cache update skipped:", error);
        }
      }
      return fresh;
    } catch (error) {
      return (await caches.match(APP_SHELL_URL)) || Response.error();
    }
  })());
});
