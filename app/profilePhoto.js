import { auth } from "./firebase.js";
import { showToast } from "./ui.js";

const DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbx2vL7uvJdevfJQH_A1jRtNHWQYKs9VVK6UXYJpaVUkI4O9UKz3uMMnqze3aDktxr7U/exec";
const MAX_FILE_SIZE = 5 * 1024 * 1024;

let photoMapPromise = null;
let previewObjectUrl = null;

export async function getOfficialPhotoUrl(uid) {
  if (!uid) return "";

  try {
    if (!photoMapPromise) {
      photoMapPromise = fetch(new URL("./member-photos.json", import.meta.url), {
        cache: "no-cache"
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

    // Mapping values are paths relative to the app directory, e.g.
    // assets/member-photos/UID.webp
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

  if (!photoInput || photoInput.dataset.photoUploadBound === "true") return;
  photoInput.dataset.photoUploadBound = "true";

  photoInput.addEventListener("change", async event => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const user = auth.currentUser;
    if (!user) {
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

    // Local preview is immediate and does not change the official photo.
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = URL.createObjectURL(file);

    if (avatarTrigger) {
      let image = avatarTrigger.querySelector("img.account-avatar-img");
      if (!image) {
        image = document.createElement("img");
        image.className = "account-avatar-img";
        image.alt = "Preview foto profil";
        avatarTrigger.replaceChildren(image);
      }
      image.src = previewObjectUrl;
    }

    try {
      showToast("Foto dipilih. Mengirim foto asli ke Drive...", "default");

      const idToken = await user.getIdToken();
      const base64 = await fileToBase64(file);

      const payload = {
        uid: user.uid,
        idToken,
        fileName: file.name,
        mimeType: file.type,
        base64
      };

      // Apps Script ContentService redirects its response cross-origin.
      // no-cors avoids a preflight; the browser will not expose the response
      // body/status, so this confirms dispatch, not Drive-side acceptance.
      await fetch(DRIVE_UPLOAD_URL, {
        method: "POST",
        mode: "no-cors",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(payload)
      });

      showToast(
        "Permintaan upload dikirim. Periksa folder Drive untuk memastikan file tersimpan.",
        "success"
      );
    } catch (error) {
      console.error("GMTC photo upload dispatch failed:", error);
      showToast("Pengiriman foto gagal. Silakan coba lagi.", "error");
    } finally {
      // Allow selecting the same file again.
      photoInput.value = "";
    }
  });
}
