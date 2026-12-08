import {
  collection,
  getFirestore,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { initDashboardShell, showToast } from "./dashboard-shell.js";

const activePage = document.body.dataset.page;
const db = getFirestore(app);

function createManagedCommunityCard(community) {
  const card = document.createElement("article");
  card.className = "community-card";
  const top = document.createElement("div");
  top.className = "community-card-top";

  const mark = document.createElement("span");
  mark.className = "community-art";
  mark.textContent = community.name.slice(0, 1).toLocaleUpperCase("tr-TR");
  const copy = document.createElement("div");
  const title = document.createElement("h2");
  title.textContent = community.name;
  const description = document.createElement("p");
  description.textContent = community.description;
  copy.append(title, description);
  top.append(mark, copy);

  const meta = document.createElement("div");
  meta.className = "community-meta";
  const category = document.createElement("span");
  category.textContent = community.category;
  const button = document.createElement("button");
  button.className = "page-button page-button-secondary";
  button.type = "button";
  button.disabled = true;
  button.textContent = "Üyelik yakında";
  meta.append(category, button);
  card.append(top, meta);
  return card;
}

function listenForManagedCommunities() {
  const container = document.querySelector("#managed-communities");
  const status = document.querySelector("#communities-status");
  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      const items = snapshot.docs.map((item) => item.data());
      container.replaceChildren(...items.map(createManagedCommunityCard));
      container.hidden = items.length === 0;
      status.hidden = true;
    },
    (error) => {
      console.error("Firebase managed communities read error:", error);
      status.textContent = error?.code === "permission-denied"
        ? "Toplulukları görüntüleme izni yok. Firestore kurallarını kontrol et."
        : "Yönetilen topluluklar yüklenemedi. Firestore bağlantısını kontrol et.";
      status.hidden = false;
    },
  );
}

initDashboardShell(activePage, () => {
  if (activePage === "communities") {
    listenForManagedCommunities();
  }
});

document.querySelectorAll("[data-demo-action]").forEach((button) => {
  button.addEventListener("click", () => {
    showToast(`${button.dataset.demoAction} özelliği sonraki geliştirme aşamasında eklenecek.`);
  });
});
