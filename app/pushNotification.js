import { auth, db } from "./firebase.js";
import { getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getMessaging, getToken, deleteToken, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";
import {
  collection, doc, getDocs, setDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { showToast } from "./ui.js";

// Public VAPID key only. Replace this placeholder with the Firebase Web Push
// certificate's public key; never put the private key or service-account JSON here.
const VAPID_PUBLIC_KEY = "BNbHI3W-TdYPdoRwJbIMQQeZU7bNqJOVuiOAlOxqwxUDvOVydPEMPM8ETatSYJZ5tlQr3aXNeAk7LI6op7EwFVM";

async function deviceId(token) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}


let loginPushPromptShown = false;

async function saveCurrentPushToken(user) {
  const registration = await navigator.serviceWorker.ready;
  const messaging = getMessaging(getApps()[0]);
  const token = await getToken(messaging, {
    vapidKey: VAPID_PUBLIC_KEY,
    serviceWorkerRegistration: registration
  });
  if (!token) throw new Error("Token perangkat tidak berhasil dibuat.");
  const id = await deviceId(token);
  await setDoc(doc(db, "users", user.uid, "pushSubscriptions", id), {
    token,
    platform: /Android/i.test(navigator.userAgent) ? "android-web" : "web",
    userAgent: navigator.userAgent.slice(0, 300),
    updatedAt: serverTimestamp()
  }, { merge: true });
  return token;
}

// Called after a successful authenticated session. Browser permission is never
// requested silently: users must tap the explicit opt-in button.
export async function initPushForUser(user) {
  if (!user || !("Notification" in window) || !("serviceWorker" in navigator)) return;
  const supported = await isSupported().catch(() => false);
  if (!supported) return;

  if (Notification.permission === "granted") {
    try {
      await saveCurrentPushToken(user);
    } catch (error) {
      console.warn("GMTC push token refresh skipped:", error);
    }
    return;
  }

  const promptKey = "gmtcPushPromptSeen:" + user.uid;
  const disabledKey = "gmtcPushDisabled:" + user.uid;
  if (localStorage.getItem(disabledKey) === "1") return;
  if (Notification.permission === "denied" ||
      localStorage.getItem(promptKey) === "1" ||
      loginPushPromptShown) return;

  loginPushPromptShown = true;
  const showPrompt = () => {
    if (document.getElementById("gmtcPushOptIn")) return;
    const panel = document.createElement("div");
    panel.id = "gmtcPushOptIn";
    panel.innerHTML = `
      <div style="position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100000;display:flex;align-items:center;justify-content:center;padding:20px;">
        <div style="width:100%;max-width:360px;background:var(--card-bg,#fff);color:var(--text-color,#111);border-radius:18px;padding:22px;box-shadow:0 16px 50px rgba(0,0,0,.3);">
          <div style="font-size:28px;margin-bottom:8px;">🔔</div>
          <h3 style="margin:0 0 8px;">Aktifkan Notifikasi GMTC</h3>
          <p style="font-size:14px;line-height:1.55;opacity:.8;">Terima pemberitahuan pesan chat dan informasi penting GMTC, termasuk saat aplikasi tidak sedang dibuka.</p>
          <button id="gmtcPushAllow" class="btn-primary" style="width:100%;margin-top:10px;">Aktifkan Notifikasi</button>
          <button id="gmtcPushLater" class="btn-secondary" style="width:100%;margin-top:8px;">Nanti saja</button>
        </div>
      </div>`;
    document.body.appendChild(panel);
    panel.querySelector("#gmtcPushLater").onclick = () => {
      localStorage.setItem(promptKey, "1");
      panel.remove();
    };
    panel.querySelector("#gmtcPushAllow").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          localStorage.setItem(promptKey, "1");
          throw new Error("Izin notifikasi belum diberikan.");
        }
        await saveCurrentPushToken(user);
        localStorage.setItem(promptKey, "1");
        showToast("Notifikasi GMTC aktif di perangkat ini.", "success");
        panel.remove();
      } catch (error) {
        button.disabled = false;
        showToast(error.message || "Gagal mengaktifkan notifikasi.", "error");
        if (Notification.permission === "denied") {
          localStorage.setItem(promptKey, "1");
          panel.remove();
        }
      }
    };
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showPrompt, { once: true });
  } else {
    showPrompt();
  }
}

export async function renderPushSettings() {
  const content = document.getElementById("content");
  if (!content) return;
  const user = auth.currentUser;
  if (!user) {
    content.innerHTML = '<div class="account-container"><h2>Notifikasi GMTC</h2><p>Silakan login terlebih dahulu.</p></div>';
    return;
  }

  content.innerHTML = `
    <div class="account-container page-fade">
      <div class="account-card">
        <h2>🔔 Notifikasi GMTC</h2>
        <p style="line-height:1.6;opacity:.8;">Aktifkan notifikasi untuk menerima pesan chat dan informasi penting GMTC, termasuk reminder Play Session.</p>
        <p id="pushPermissionStatus" style="font-size:13px;opacity:.75;">Memeriksa status notifikasi...</p>
        <button id="enablePushBtn" class="btn-primary" style="width:100%;margin-top:12px;">Aktifkan Notifikasi</button>
        <button id="disablePushBtn" class="btn-secondary" style="width:100%;margin-top:8px;">Nonaktifkan di Perangkat Ini</button>
        <p style="font-size:12px;line-height:1.5;opacity:.65;margin-top:14px;">Notifikasi dapat digunakan untuk pesan chat dan informasi penting GMTC.</p>
      </div>
    </div>
  `;

  const status = document.getElementById("pushPermissionStatus");
  const enableBtn = document.getElementById("enablePushBtn");
  const disableBtn = document.getElementById("disablePushBtn");

  const supported = "Notification" in window && "serviceWorker" in navigator &&
    await isSupported().catch(() => false);
  if (!supported) {
    status.textContent = "Browser ini belum mendukung Web Push. Coba Chrome Android atau browser desktop yang mendukung notifikasi.";
    enableBtn.disabled = true;
    disableBtn.disabled = true;
    return;
  }
  if (!VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.includes("PASTE_")) {
    status.textContent = "Konfigurasi VAPID Public Key belum dipasang. Hubungi admin GMTC.";
    enableBtn.disabled = true;
  } else {
    status.textContent = "Izin browser: " + Notification.permission;
  }

  enableBtn.onclick = async () => {
    try {
      if (!VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY.includes("PASTE_")) {
        throw new Error("VAPID Public Key belum dikonfigurasi.");
      }
      enableBtn.disabled = true;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Izin notifikasi belum diberikan.");
      localStorage.removeItem("gmtcPushDisabled:" + user.uid);
      const registration = await navigator.serviceWorker.ready;
      const messaging = getMessaging(getApps()[0]);
      const token = await getToken(messaging, {
        vapidKey: VAPID_PUBLIC_KEY,
        serviceWorkerRegistration: registration
      });
      if (!token) throw new Error("Token perangkat tidak berhasil dibuat.");
      const id = await deviceId(token);
      await setDoc(doc(db, "users", user.uid, "pushSubscriptions", id), {
        token,
        platform: /Android/i.test(navigator.userAgent) ? "android-web" : "web",
        userAgent: navigator.userAgent.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      localStorage.removeItem("gmtcPushDisabled:" + user.uid);
      localStorage.setItem("gmtcPushPromptSeen:" + user.uid, "1");
      status.textContent = "Notifikasi aktif di perangkat ini.";
      showToast("Notifikasi GMTC berhasil diaktifkan.", "success");
    } catch (error) {
      console.error("Enable GMTC push failed:", error);
      status.textContent = error.message || "Gagal mengaktifkan notifikasi.";
      showToast(status.textContent, "error");
    } finally {
      enableBtn.disabled = false;
    }
  };

  disableBtn.onclick = async () => {
    try {
      disableBtn.disabled = true;
      localStorage.setItem("gmtcPushDisabled:" + user.uid, "1");
      const registration = await navigator.serviceWorker.ready;
      const messaging = getMessaging(getApps()[0]);
      const currentToken = await getToken(messaging, {
        vapidKey: VAPID_PUBLIC_KEY,
        serviceWorkerRegistration: registration
      }).catch(() => null);
      if (currentToken) {
        const subscriptions = await getDocs(collection(db, "users", user.uid, "pushSubscriptions"));
        await Promise.all(subscriptions.docs
          .filter(item => item.data().token === currentToken)
          .map(item => deleteDoc(item.ref)));
      }
      await deleteToken(messaging).catch(() => {});
      await registration.pushManager.getSubscription().then(subscription => subscription?.unsubscribe()).catch(() => {});
      status.textContent = "Subscription notifikasi di perangkat ini telah dinonaktifkan.";
      showToast("Notifikasi dinonaktifkan.", "success");
    } catch (error) {
      console.error("Disable GMTC push failed:", error);
      showToast(error.message || "Gagal menonaktifkan notifikasi.", "error");
    } finally {
      disableBtn.disabled = false;
    }
  };
}
