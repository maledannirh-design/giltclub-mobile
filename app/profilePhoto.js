import { auth } from "./firebase.js";
import { showToast } from "./ui.js";

const DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbx2vL7uvJdevfJQH_A1jRtNHWQYKs9VVK6UXYJpaVUkI4O9UKz3uMMnqze3aDktxr7U/exec";
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const LOCAL_DB_NAME = "gmtc-member-photo-cache";
const LOCAL_STORE_NAME = "pending-photos";
const LOCAL_DB_VERSION = 1;

let photoMapPromise = null;
let previewObjectUrl = null;
let localDbPromise = null;


function openLocalPhotoDB() {
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("Browser tidak mendukung penyimpanan foto lokal."));
  }

  if (!localDbPromise) {
    localDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(LOCAL_DB_NAME, LOCAL_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(LOCAL_STORE_NAME)) {
          db.createObjectStore(LOCAL_STORE_NAME, { keyPath: "uid" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Gagal membuka penyimpanan foto lokal."));
      request.onblocked = () => reject(new Error("Penyimpanan foto lokal sedang diblokir tab lain."));
    }).catch(error => {
      localDbPromise = null;
      throw error;
    });
  }

  return localDbPromise;
}

async function saveLocalPhoto(uid, file) {
  const db = await openLocalPhotoDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(LOCAL_STORE_NAME, "readwrite");
    transaction.objectStore(LOCAL_STORE_NAME).put({
      uid,
      blob: file,
      fileName: file.name,
      mimeType: file.type,
      savedAt: Date.now()
    });

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error || new Error("Gagal menyimpan preview foto."));
    transaction.onabort = () => reject(transaction.error || new Error("Penyimpanan preview foto dibatalkan."));
  });
}

async function getLocalPhoto(uid) {
  const db = await openLocalPhotoDB();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(LOCAL_STORE_NAME, "readonly");
    const request = transaction.objectStore(LOCAL_STORE_NAME).get(uid);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error("Gagal membaca preview foto lokal."));
  });
}

function applyLocalPreview(avatarTrigger, blob) {
  if (!avatarTrigger || !blob) return;

  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = URL.createObjectURL(blob);

  let image = avatarTrigger.querySelector("img.account-avatar-img");
  if (!image) {
    image = document.createElement("img");
    image.className = "account-avatar-img";
    image.alt = "Preview foto profil";
    avatarTrigger.replaceChildren(image);
  }

  image.src = previewObjectUrl;
}

export async function getOfficialPhotoUrl(uid) {
  if (!uid) return "";

  try {
    if (!photoMapPromise) {
      const mappingUrl = new URL("./member-photos.json", import.meta.url);
      // Versioned URL prevents an older service-worker/browser cache from hiding new approvals.
      mappingUrl.searchParams.set("v", "20261217-photos-2");
      photoMapPromise = fetch(mappingUrl, {
        cache: "reload"
      }).then(response => {
        if (!response.ok) throw new Error("Photo mapping unavailable");
        return response.json();
      }).catch(error => {
        photoMapPromise = null;
        throw error;
      });
    }

    const photoMap = await photoMapPromise;
    const photoPath = photoMap && photoMap[uid];

    if (typeof photoPath !== "string" || !photoPath.trim()) return "";

    return new URL(photoPath, import.meta.url).href;
  } catch (error) {
    console.warn("Official member photo mapping could not be loaded:", error);
    return "";
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIndex = result.indexOf(",");
      if (commaIndex < 0) {
        reject(new Error("File photo tidak dapat dibaca."));
        return;
      }
      resolve(result.slice(commaIndex + 1));
    };

    reader.onerror = () => reject(new Error("Gagal membaca file foto."));
    reader.readAsDataURL(file);
  });
}

export function bindPhotoUpload() {
  const photoInput = document.getElementById("photoInput");
  const avatarTrigger = document.getElementById("avatarTrigger");
  const user = auth.currentUser;

  if (!photoInput || !avatarTrigger || !user) return;

  // Restore the member's own pending preview after page refresh.
  getLocalPhoto(user.uid)
    .then(savedPhoto => {
      if (savedPhoto && savedPhoto.blob && auth.currentUser?.uid === user.uid) {
        applyLocalPreview(avatarTrigger, savedPhoto.blob);
      }
    })
    .catch(error => {
      console.warn("Could not restore local profile photo preview:", error);
    });

  if (photoInput.dataset.photoUploadBound === "true") return;
  photoInput.dataset.photoUploadBound = "true";

  photoInput.addEventListener("change", async event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const currentUser = auth.currentUser;
    if (!currentUser) {
      showToast("Silakan login terlebih dahulu.", "error");
      photoInput.value = "";
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      showToast("Gunakan foto JPG, PNG, atau WebP.", "error");
      photoInput.value = "";
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      showToast("Ukuran foto maksimal 5 MB.", "error");
      photoInput.value = "";
      return;
    }

    // Display immediately, then persist the original Blob in IndexedDB.
    applyLocalPreview(avatarTrigger, file);

    try {
      await saveLocalPhoto(currentUser.uid, file);
    } catch (error) {
      console.error("Local photo persistence failed:", error);
      showToast("Foto tampil, tetapi belum tersimpan di perangkat.", "error");
    }

    try {

      const idToken = await currentUser.getIdToken();
      const base64 = await fileToBase64(file);

      const payload = {
        uid: currentUser.uid,
        idToken,
        fileName: file.name,
        mimeType: file.type,
        base64
      };

      // no-cors prevents preflight, but the browser cannot inspect the
      // Apps Script response. A dispatch is not proof of Drive acceptance.
      await fetch(DRIVE_UPLOAD_URL, {
        method: "POST",
        mode: "no-cors",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(payload)
      });

      showToast(
        "Foto berhasil dikirim, menunggu verifikasi admin untuk ditampilkan publik.",
        "success"
      );
    } catch (error) {
      console.error("GMTC photo upload dispatch failed:", error);
      showToast("Upload foto gagal. Silakan coba lagi.", "error");
    } finally {
      photoInput.value = "";
    }
  });
}


// Shared click-to-zoom behavior for official profile photos in TERAS and Member List.
export function bindProfilePhotoZoom(root) {
  if (!root || root.dataset.profilePhotoZoomBound === "true") return;
  root.dataset.profilePhotoZoomBound = "true";

  root.addEventListener("click", event => {
    const photo = event.target.closest("img[data-profile-zoom='true']");
    if (!photo || !root.contains(photo)) return;

    event.preventDefault();
    event.stopPropagation();

    const overlay = document.createElement("div");
    overlay.className = "member-photo-zoom";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Foto profil member");

    const enlarged = document.createElement("img");
    enlarged.src = photo.currentSrc || photo.src;
    enlarged.alt = photo.alt || "Foto profil member";

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "member-photo-zoom-close";
    closeButton.setAttribute("aria-label", "Tutup foto");
    closeButton.textContent = "×";

    const closeZoom = () => {
      overlay.remove();
      document.removeEventListener("keydown", handleZoomKey);
    };
    const handleZoomKey = keyEvent => {
      if (keyEvent.key === "Escape") closeZoom();
    };

    // One tap anywhere on the enlarged view or translucent backdrop closes it.
    overlay.addEventListener("click", closeZoom);
    overlay.append(enlarged, closeButton);
    document.body.appendChild(overlay);
    document.addEventListener("keydown", handleZoomKey);
    closeButton.focus();
  });
}
