import { sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { auth } from "./firebase.js";
import { initDashboardShell } from "./dashboard-shell.js";

const emailElement = document.querySelector("#account-email");
const resetForm = document.querySelector("#password-reset-form");
const resetButton = document.querySelector("#password-reset-button");
const message = document.querySelector("#settings-message");
let accountEmail = "";

function showMessage(text, state = "error") {
  message.textContent = text;
  message.dataset.state = state;
}

initDashboardShell("settings", (user) => {
  accountEmail = user.email || "";
  emailElement.textContent = accountEmail || "Hesabında e-posta adresi tanımlı değil.";
  resetButton.disabled = !accountEmail;
});

resetForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!accountEmail) {
    showMessage("Şifre sıfırlamak için hesabında e-posta adresi bulunmalı.");
    return;
  }

  resetButton.disabled = true;
  showMessage("");
  try {
    await sendPasswordResetEmail(auth, accountEmail);
    showMessage("Şifre sıfırlama bağlantısı e-posta adresine gönderildi.", "success");
  } catch (error) {
    console.error("Firebase password reset error:", error);
    if (error?.code === "auth/too-many-requests") {
      showMessage("Çok fazla deneme yapıldı. Bir süre sonra tekrar dene.");
    } else if (error?.code === "auth/network-request-failed") {
      showMessage("Bağlantı kurulamadı. İnternet bağlantını kontrol et.");
    } else {
      showMessage("Bağlantı gönderilemedi. Firebase Authentication ayarlarını kontrol et.");
    }
  } finally {
    resetButton.disabled = !accountEmail;
  }
});
