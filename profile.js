import {
  updateProfile,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import {
  collection,
  getFirestore,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { firebaseConfig } from "./firebase-config.js";
import {
  convertImageToJpeg,
  MAX_SOURCE_IMAGE_SIZE,
} from "./image-utils.js";
import {
  initDashboardShell,
  setUserDetails,
  showToast,
} from "./dashboard-shell.js";

const profileForm = document.querySelector("#profile-form");
const displayNameInput = document.querySelector("#display-name");
const profileMessage = document.querySelector("#profile-message");
const saveProfileButton = document.querySelector("#save-profile");
const avatarInput = document.querySelector("#avatar-file");
const storage = getStorage(app, `gs://${firebaseConfig.storageBucket}`);
const db = getFirestore(app);
const MAX_AVATAR_SIZE = 4 * 1024 * 1024;

let currentUser;

function showProfileMessage(text, state = "error") {
  profileMessage.textContent = text;
  profileMessage.dataset.state = state;
}

function getAvatarErrorMessage(error, stage) {
  if (error?.code?.startsWith("image-conversion/")) {
    return error.message;
  }
  if (error?.code === "storage/unauthorized") {
    return "Firebase Storage yüklemeyi reddetti. storage.rules kurallarının bu projede yayımlandığını kontrol et.";
  }
  if (error?.code === "storage/unauthenticated") {
    return "Oturum doğrulanamadı. Hesabından çıkıp tekrar giriş yaptıktan sonra yeniden dene.";
  }
  if (error?.code === "storage/bucket-not-found" || error?.code === "storage/project-not-found") {
    return "Firebase Storage bucket bulunamadı. Firebase Console'da Storage'ı etkinleştirip bucket ayarını kontrol et.";
  }
  if (error?.code === "storage/quota-exceeded") {
    return "Firebase Storage kotası dolmuş. Firebase Console'dan kullanım ve faturalandırma durumunu kontrol et.";
  }
  if (error?.code === "storage/retry-limit-exceeded" || error?.code === "storage/canceled") {
    return "Fotoğraf yüklemesi tamamlanamadı. İnternet bağlantısını kontrol edip yeniden dene.";
  }
  if (error?.code === "auth/network-request-failed") {
    return "Firebase Auth'a ulaşılamadı. İnternet bağlantını kontrol edip yeniden dene.";
  }
  if (error?.code === "auth/invalid-profile-attribute") {
    return "Firebase profil fotoğrafı URL'sini kabul etmedi. Profil fotoğrafı kaydı başarısız oldu.";
  }
  return `Fotoğraf ${stage} aşamasında başarısız oldu (${error?.code || "bilinmeyen hata"}). Firebase Console ve bağlantıyı kontrol et.`;
}

initDashboardShell("profile", (user) => {
  currentUser = user;
  displayNameInput.value = user.displayName || user.email?.split("@")[0] || "";
  onSnapshot(
    collection(db, "users", user.uid, "motorcycles"),
    (snapshot) => {
      document.querySelector("#garage-count").textContent = String(snapshot.size);
    },
    (error) => {
      console.error("Firestore profile garage count error:", error);
      showToast("Garaj sayısı alınamadı. Firestore ayarlarını kontrol et.");
    },
  );
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = displayNameInput.value.trim();

  if (!displayName || !currentUser) {
    showProfileMessage("Görünen adını yazıp tekrar dene.");
    return;
  }

  saveProfileButton.disabled = true;
  showProfileMessage("");

  try {
    await updateProfile(currentUser, { displayName });
    setUserDetails(currentUser);
    showProfileMessage("Profil adın güncellendi.", "success");
  } catch (error) {
    console.error("Firebase profile update error:", error);
    showProfileMessage("Profil güncellenemedi. Lütfen tekrar dene.");
  } finally {
    saveProfileButton.disabled = false;
  }
});

avatarInput.addEventListener("change", async () => {
  const file = avatarInput.files?.[0];
  if (!file || !currentUser) {
    return;
  }

  if (file.size > MAX_SOURCE_IMAGE_SIZE) {
    showToast("Seçilen fotoğraf 50 MB sınırını aşıyor.");
    avatarInput.value = "";
    return;
  }

  avatarInput.disabled = true;
  showToast("Profil fotoğrafı JPEG'e dönüştürülüyor...");
  let stage = "fotoğraf dönüştürme";

  try {
    const jpegFile = await convertImageToJpeg(file, MAX_AVATAR_SIZE);
    if (jpegFile.type !== "image/jpeg" || jpegFile.size >= 5 * 1024 * 1024) {
      throw new Error("Dönüştürülen fotoğraf Firebase Storage boyut sınırını aşıyor.");
    }
    showToast(`JPEG hazır (${Math.ceil(jpegFile.size / 1024).toLocaleString("tr-TR")} KB). Firebase Storage'a yükleniyor...`);
    const avatarRef = ref(storage, `users/${currentUser.uid}/avatar/profile`);
    stage = "Firebase Storage'a yükleme";
    await uploadBytes(avatarRef, jpegFile, { contentType: "image/jpeg" });
    stage = "yüklenen fotoğrafın URL'sini alma";
    const photoURL = await getDownloadURL(avatarRef);
    stage = "Firebase Auth profiline kaydetme";
    await updateProfile(currentUser, { photoURL });
    setUserDetails(currentUser);
    showToast("Profil fotoğrafın güncellendi.");
  } catch (error) {
    console.error("Firebase avatar upload error:", error);
    showToast(getAvatarErrorMessage(error, stage));
  } finally {
    avatarInput.disabled = false;
    avatarInput.value = "";
  }
});
