import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { auth } from "./firebase.js";

const form = document.querySelector("#auth-form");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const passwordToggle = document.querySelector("#toggle-password");
const message = document.querySelector("#form-message");
const switchModeButton = document.querySelector("#switch-mode");
const submitLabel = document.querySelector("#submit-label");
const switchPrompt = document.querySelector("#switch-prompt");
const forgotPasswordButton = document.querySelector("#forgot-password");
const submitButton = form.querySelector('button[type="submit"]');

let isSignup = false;

function showMessage(text, state = "error") {
  message.textContent = text;
  message.dataset.state = state;
}

function getAuthErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Bu e-posta adresiyle zaten bir hesap var. Giriş yapmayı dene.",
    "auth/invalid-credential": "E-posta adresi veya şifre hatalı.",
    "auth/invalid-email": "Geçerli bir e-posta adresi gir.",
    "auth/missing-email": "Önce e-posta adresini gir.",
    "auth/network-request-failed": "Bağlantı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.",
    "auth/operation-not-allowed": "E-posta ve şifre girişi Firebase Console'da etkin değil.",
    "auth/too-many-requests": "Çok fazla deneme yapıldı. Bir süre bekleyip tekrar dene.",
    "auth/unauthorized-domain": "Bu adres Firebase'de yetkili alan adı olarak tanımlanmamış.",
    "auth/user-disabled": "Bu hesap devre dışı bırakılmış. Destek ekibiyle iletişime geç.",
    "auth/weak-password": "Şifren en az 8 karakter olmalı.",
  };

  if (error?.code && messages[error.code]) {
    return messages[error.code];
  }

  console.error("Firebase Authentication error:", error);
  return "İşlem tamamlanamadı. Lütfen tekrar dene.";
}

function setBusy(isBusy) {
  submitButton.disabled = isBusy;
  switchModeButton.disabled = isBusy;
  forgotPasswordButton.disabled = isBusy;
  submitLabel.textContent = isBusy
    ? "Lütfen bekle..."
    : isSignup
      ? "Hesap oluştur"
      : "Giriş yap";
}

passwordToggle.addEventListener("click", () => {
  const isVisible = password.type === "text";
  password.type = isVisible ? "password" : "text";
  passwordToggle.setAttribute("aria-pressed", String(!isVisible));
  passwordToggle.setAttribute(
    "aria-label",
    isVisible ? "Şifreyi göster" : "Şifreyi gizle",
  );
});

switchModeButton.addEventListener("click", () => {
  isSignup = !isSignup;
  submitLabel.textContent = isSignup ? "Hesap oluştur" : "Giriş yap";
  switchPrompt.textContent = isSignup ? "Zaten Yoldaş mısın?" : "Yoldaş değil misin?";
  switchModeButton.textContent = isSignup ? "Giriş yap" : "Aramıza katıl";
  password.autocomplete = isSignup ? "new-password" : "current-password";
  showMessage("");
});

forgotPasswordButton.addEventListener("click", async () => {
  if (!email.value.trim()) {
    showMessage("Şifre yenileme bağlantısı için e-posta adresini gir.");
    email.focus();
    return;
  }

  if (!email.checkValidity()) {
    email.reportValidity();
    return;
  }

  forgotPasswordButton.disabled = true;
  showMessage("");

  try {
    await sendPasswordResetEmail(auth, email.value.trim());
    showMessage("Şifre yenileme bağlantısı e-posta adresine gönderildi.", "success");
  } catch (error) {
    showMessage(getAuthErrorMessage(error));
  } finally {
    forgotPasswordButton.disabled = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  setBusy(true);
  showMessage("");

  try {
    const persistence = form.elements.remember.checked
      ? browserLocalPersistence
      : browserSessionPersistence;

    await setPersistence(auth, persistence);

    if (isSignup) {
      await createUserWithEmailAndPassword(auth, email.value.trim(), password.value);
      window.location.replace("index.html");
    } else {
      await signInWithEmailAndPassword(auth, email.value.trim(), password.value);
      window.location.replace("index.html");
    }
  } catch (error) {
    showMessage(getAuthErrorMessage(error));
  } finally {
    setBusy(false);
  }
});
