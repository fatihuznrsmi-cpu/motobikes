import {
  collection,
  getFirestore,
  onSnapshot,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { initDashboardShell } from "./dashboard-shell.js";

const activePage = document.body.dataset.page;
const db = getFirestore(app);

function filterManagedCommunities() {
  const container = document.querySelector("#managed-communities");
  const empty = document.querySelector("#communities-empty");
  const noResults = document.querySelector("#communities-no-results");
  const search = document.querySelector("#community-search")?.value
    .trim()
    .toLocaleLowerCase("tr-TR") || "";
  const cards = [...container.querySelectorAll("[data-community-id]")];
  let visibleCount = 0;

  cards.forEach((card) => {
    const matches = !search || card.dataset.search.includes(search);
    card.hidden = !matches;
    visibleCount += Number(matches);
  });

  container.hidden = visibleCount === 0;
  empty.hidden = cards.length !== 0;
  noResults.hidden = cards.length === 0 || visibleCount !== 0;
  document.querySelector("#communities-count").textContent = search
    ? `${visibleCount} / ${cards.length} topluluk`
    : `${cards.length} topluluk`;
}

function createManagedCommunityCard(community) {
  const card = document.createElement("article");
  card.className = "community-card";
  card.dataset.communityId = community.id;
  card.dataset.search = [
    community.name || "",
    community.category || "",
    community.description || "",
  ].join(" ").toLocaleLowerCase("tr-TR");
  const top = document.createElement("div");
  top.className = "community-card-top";

  const mark = document.createElement("span");
  mark.className = "community-art";
  mark.textContent = community.name.slice(0, 1).toLocaleUpperCase("tr-TR");
  const copy = document.createElement("div");
  const title = document.createElement("h2");
  const titleLink = document.createElement("a");
  titleLink.href = `community.html?id=${encodeURIComponent(community.id)}`;
  titleLink.className = "community-card-title-link";
  titleLink.textContent = community.name;
  title.append(titleLink);
  const description = document.createElement("p");
  description.textContent = community.description;
  copy.append(title, description);
  top.append(mark, copy);

  const meta = document.createElement("div");
  meta.className = "community-meta";
  const category = document.createElement("span");
  category.textContent = community.category;
  const detailsLink = document.createElement("a");
  detailsLink.className = "page-button page-button-secondary";
  detailsLink.href = `community.html?id=${encodeURIComponent(community.id)}`;
  detailsLink.textContent = "İncele ve istek gönder ↗";
  meta.append(category, detailsLink);
  card.append(top, meta);
  return card;
}

function listenForManagedCommunities() {
  const container = document.querySelector("#managed-communities");
  const status = document.querySelector("#communities-status");
  document.querySelector("#community-search").addEventListener("input", filterManagedCommunities);
  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      const items = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      container.replaceChildren(...items.map(createManagedCommunityCard));
      filterManagedCommunities();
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
