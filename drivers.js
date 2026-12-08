import {
  collection,
  getFirestore,
  onSnapshot,
  query,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { initDashboardShell } from "./dashboard-shell.js";

const db = getFirestore(app);
const driverList = document.querySelector("#drivers-list");
const driversStatus = document.querySelector("#drivers-status");
const driversEmpty = document.querySelector("#drivers-empty");
const driversCount = document.querySelector("#drivers-count");
const driversSearch = document.querySelector("#drivers-search");
const driversSort = document.querySelector("#drivers-sort");
const driversResults = document.querySelector("#drivers-results");
const driversEmptyTitle = document.querySelector("#drivers-empty-title");
const driversEmptyDescription = document.querySelector("#drivers-empty-description");
const driversSectionTitle = document.querySelector("#drivers-section-title");
const driversSectionDescription = document.querySelector("#drivers-section-description");

let profiles = [];
let profilesLoaded = false;
let profileLoadFailed = false;
let vehicleLoadFailed = false;
let followersLoadFailed = false;
let searchTerm = "";
const legacyProfiles = new Map();
const publicVehicles = new Map();
const followersByUserId = new Map();

function displayNameFor(profile, userId) {
  return profile.displayName || `Yoldaş sürücüsü ${userId.slice(0, 6)}`;
}

function createDriverCard(userId, profile, followerCount, rank) {
  const card = document.createElement("article");
  card.className = "driver-card";
  if (rank && rank <= 3 && followerCount > 0) {
    card.dataset.popularRank = String(rank);
    const rankBadge = document.createElement("span");
    rankBadge.className = "driver-popular-rank";
    rankBadge.textContent = `#${rank} POPÜLER`;
    card.append(rankBadge);
  }

  const profileLink = document.createElement("a");
  profileLink.className = "driver-profile";
  profileLink.href = `profile.html?uid=${encodeURIComponent(userId)}`;

  const name = displayNameFor(profile, userId);
  const avatar = document.createElement("span");
  avatar.className = "avatar driver-avatar";
  const initials = document.createElement("span");
  initials.textContent = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR") || "Y";
  avatar.append(initials);
  if (profile.photoURL) {
    const image = document.createElement("img");
    image.className = "avatar-image";
    image.src = profile.photoURL;
    image.alt = "";
    avatar.append(image);
    initials.hidden = true;
  }

  const identity = document.createElement("span");
  identity.className = "driver-identity";
  const driverName = document.createElement("strong");
  driverName.textContent = name;
  const username = document.createElement("small");
  username.textContent = `@${profile.username || `surucu_${userId.slice(0, 8)}`}`;
  identity.append(driverName, username);
  const profileArrow = document.createElement("span");
  profileArrow.className = "driver-profile-arrow";
  profileArrow.setAttribute("aria-hidden", "true");
  profileArrow.textContent = "↗";
  profileLink.append(avatar, identity, profileArrow);

  const vehicleIcon = document.createElement("span");
  vehicleIcon.className = "driver-vehicle-icon";
  vehicleIcon.setAttribute("aria-hidden", "true");
  vehicleIcon.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="m6 17 4-7h4l4 7m-8-7 3 7h5m-8-7H8m10 7h2" /></svg>';
  const vehicleCopy = document.createElement("span");
  vehicleCopy.className = "driver-vehicle-copy";

  const vehicle = document.createElement("div");
  vehicle.className = "driver-vehicle";
  const vehicleLabel = document.createElement("small");
  vehicleLabel.textContent = "MOTOSİKLET";
  const vehicleDetails = document.createElement("strong");
  vehicleDetails.textContent = publicVehicles.get(userId) || "Henüz motosiklet paylaşımı yok";
  vehicleCopy.append(vehicleLabel, vehicleDetails);
  vehicle.append(vehicleIcon, vehicleCopy);

  const cardFooter = document.createElement("div");
  cardFooter.className = "driver-card-footer";
  const footerNote = document.createElement("span");
  footerNote.className = "driver-followers";
  footerNote.textContent = `${followerCount} takipçi`;
  const viewProfile = document.createElement("a");
  viewProfile.className = "driver-view-profile";
  viewProfile.href = profileLink.href;
  viewProfile.textContent = "Profili gör";
  viewProfile.setAttribute("aria-label", `${name} profilini gör`);
  const viewArrow = document.createElement("span");
  viewArrow.setAttribute("aria-hidden", "true");
  viewArrow.textContent = "→";
  viewProfile.append(viewArrow);
  cardFooter.append(footerNote, viewProfile);

  card.append(profileLink, vehicle, cardFooter);
  return card;
}

function createPopularDriverItem({ uid, data }, rank) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.className = "drivers-popular-link";
  link.href = `profile.html?uid=${encodeURIComponent(uid)}`;

  const rankNumber = document.createElement("span");
  rankNumber.className = "drivers-popular-number";
  rankNumber.textContent = String(rank);

  const name = displayNameFor(data, uid);
  const avatar = document.createElement("span");
  avatar.className = "avatar drivers-popular-avatar";
  const initials = document.createElement("span");
  initials.textContent = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR") || "Y";
  avatar.append(initials);
  if (data.photoURL) {
    const image = document.createElement("img");
    image.className = "avatar-image";
    image.src = data.photoURL;
    image.alt = "";
    avatar.append(image);
    initials.hidden = true;
  }

  const identity = document.createElement("span");
  identity.className = "drivers-popular-identity";
  const driverName = document.createElement("strong");
  driverName.textContent = name;
  const username = document.createElement("small");
  username.textContent = `@${data.username || `surucu_${uid.slice(0, 8)}`}`;
  identity.append(driverName, username);

  const followerCount = document.createElement("small");
  followerCount.className = "drivers-popular-count";
  followerCount.textContent = `${followersByUserId.get(uid) || 0} takipçi`;
  followerCount.setAttribute(
    "aria-label",
    `${followersByUserId.get(uid) || 0} takipçi`,
  );
  link.append(rankNumber, avatar, identity, followerCount);
  item.append(link);
  return item;
}

function createFeaturedDriverCard({ uid, data }, rank) {
  const item = document.createElement("li");
  const link = document.createElement("a");
  link.className = "driver-featured-link";
  link.href = `profile.html?uid=${encodeURIComponent(uid)}`;

  const rankNumber = document.createElement("span");
  rankNumber.className = "driver-featured-number";
  rankNumber.textContent = String(rank);

  const name = displayNameFor(data, uid);
  const avatar = document.createElement("span");
  avatar.className = "avatar driver-featured-avatar";
  const initials = document.createElement("span");
  initials.textContent = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR") || "Y";
  avatar.append(initials);
  if (data.photoURL) {
    const image = document.createElement("img");
    image.className = "avatar-image";
    image.src = data.photoURL;
    image.alt = "";
    avatar.append(image);
    initials.hidden = true;
  }

  const identity = document.createElement("span");
  identity.className = "driver-featured-identity";
  const driverName = document.createElement("strong");
  driverName.textContent = name;
  const username = document.createElement("small");
  username.textContent = `@${data.username || `surucu_${uid.slice(0, 8)}`}`;
  identity.append(driverName, username);

  const followerCount = document.createElement("small");
  followerCount.className = "driver-featured-followers";
  followerCount.textContent = `${followersByUserId.get(uid) || 0} takipçi`;
  link.append(rankNumber, avatar, identity, followerCount);
  item.append(link);
  return item;
}

function renderPopularDrivers(allProfiles) {
  const popularList = document.querySelector("#drivers-popular-list");
  const featuredList = document.querySelector("#drivers-popular-featured");
  if (!popularList && !featuredList) return;

  const topDrivers = [...allProfiles.values()]
    .sort((left, right) => {
      const followerDifference =
        (followersByUserId.get(right.uid) || 0) - (followersByUserId.get(left.uid) || 0);
      if (followerDifference !== 0) return followerDifference;
      return displayNameFor(left.data, left.uid)
        .localeCompare(displayNameFor(right.data, right.uid), "tr");
    })
    .slice(0, 5);

  if (topDrivers.length === 0) {
    const empty = document.createElement("li");
    empty.className = "drivers-popular-empty";
    empty.textContent = "Henüz sürücü yok.";
    popularList?.replaceChildren(empty.cloneNode(true));
    featuredList?.replaceChildren(empty);
    return;
  }

  if (popularList) {
    popularList.replaceChildren(...topDrivers.map((driver, index) =>
      createPopularDriverItem(driver, index + 1),
    ));
  }
  if (featuredList) {
    featuredList.replaceChildren(...topDrivers.map((driver, index) =>
      createFeaturedDriverCard(driver, index + 1),
    ));
  }
}

function renderDrivers() {
  if (!profilesLoaded) return;
  const allProfiles = new Map(legacyProfiles);
  profiles.forEach(({ uid, data }) => {
    allProfiles.set(uid, {
      uid,
      data: { ...allProfiles.get(uid)?.data, ...data },
    });
  });
  renderPopularDrivers(allProfiles);
  const orderedProfiles = [...allProfiles.values()]
    .sort((left, right) => {
      if (driversSort.value === "popular") {
        const followerDifference =
          (followersByUserId.get(right.uid) || 0) - (followersByUserId.get(left.uid) || 0);
        if (followerDifference !== 0) return followerDifference;
      }
      return displayNameFor(left.data, left.uid)
        .localeCompare(displayNameFor(right.data, right.uid), "tr");
    });
  const filteredProfiles = searchTerm
    ? orderedProfiles.filter(({ uid, data }) =>
      [
        displayNameFor(data, uid),
        data.username || "",
        publicVehicles.get(uid) || "",
      ].join(" ").toLocaleLowerCase("tr-TR").includes(searchTerm))
    : orderedProfiles;

  driverList.replaceChildren(...filteredProfiles.map(({ uid, data }, index) =>
    createDriverCard(
      uid,
      data,
      followersByUserId.get(uid) || 0,
      driversSort.value === "popular" ? index + 1 : null,
    ),
  ));
  driverList.hidden = filteredProfiles.length === 0;
  driversEmpty.hidden = filteredProfiles.length !== 0;
  driversCount.textContent = String(orderedProfiles.length);
  driversResults.textContent = searchTerm
    ? `${filteredProfiles.length} / ${orderedProfiles.length} sonuç`
    : `${orderedProfiles.length} sürücü listeleniyor`;
  driversSectionTitle.textContent = driversSort.value === "popular"
    ? "En popüler sürücüler"
    : "Tüm sürücüler";
  driversSectionDescription.textContent = driversSort.value === "popular"
    ? "Takipçi sayısına göre topluluktaki yol arkadaşların."
    : "Yol arkadaşlarını ada göre keşfet.";

  if (orderedProfiles.length === 0) {
    driversEmptyTitle.textContent = "Henüz sürücü profili yok";
    driversEmptyDescription.textContent = "Herkese açık profiller burada görünecek.";
  } else if (filteredProfiles.length === 0) {
    driversEmptyTitle.textContent = "Eşleşen sürücü bulunamadı";
    driversEmptyDescription.textContent = "Farklı bir isim, kullanıcı adı veya motosiklet adıyla tekrar ara.";
  }

  if (profileLoadFailed) {
    driversStatus.textContent = "Sürücü listesi güncellenemedi.";
    driversStatus.hidden = false;
  } else if (vehicleLoadFailed) {
    driversStatus.textContent = "Sürücüler yüklendi ancak herkese açık araç paylaşımları alınamadı.";
    driversStatus.hidden = false;
  } else if (followersLoadFailed) {
    driversStatus.textContent = "Sürücüler yüklendi ancak popülerlik sıralaması alınamadı.";
    driversStatus.hidden = false;
  } else {
    driversStatus.hidden = true;
  }
}

driversSearch.addEventListener("input", () => {
  searchTerm = driversSearch.value.trim().toLocaleLowerCase("tr-TR");
  renderDrivers();
});

driversSort.addEventListener("change", renderDrivers);

function listenForDrivers() {
  onSnapshot(
    collection(db, "publicProfiles"),
    (snapshot) => {
      profiles = snapshot.docs.map((item) => ({ uid: item.id, data: item.data() }));
      profilesLoaded = true;
      profileLoadFailed = false;
      renderDrivers();
    },
    (error) => {
      console.error("Firebase public drivers listener error:", error);
      profileLoadFailed = true;
      driversStatus.textContent = error?.code === "permission-denied"
        ? "Sürücü profillerini görüntüleme izni yok. Firestore kurallarını kontrol et."
        : "Sürücü listesi yüklenemedi. Bağlantını kontrol et.";
      driversStatus.hidden = false;
      driverList.hidden = true;
      driversEmpty.hidden = true;
    },
  );

  onSnapshot(
    collection(db, "posts"),
    (snapshot) => {
      vehicleLoadFailed = false;
      publicVehicles.clear();
      snapshot.docs.forEach((item) => {
        const post = item.data();
        if (!post.authorId) return;
        if (!legacyProfiles.has(post.authorId)) {
          legacyProfiles.set(post.authorId, {
            uid: post.authorId,
            data: {
              displayName: post.authorName,
              photoURL: post.authorPhotoUrl || null,
            },
          });
        }
        if (post.postType !== "garage" || publicVehicles.has(post.authorId)) return;
        const vehicle = String(post.caption || "").replace(/^Garajımdan:\s*/i, "").trim();
        if (vehicle) publicVehicles.set(post.authorId, vehicle);
      });
      renderDrivers();
    },
    (error) => {
      console.error("Firebase public driver vehicles listener error:", error);
      vehicleLoadFailed = true;
      renderDrivers();
    },
  );

  onSnapshot(
    query(collection(db, "routes"), where("isPublic", "==", true)),
    (snapshot) => {
      snapshot.docs.forEach((item) => {
        const route = item.data();
        if (!route.ownerId || legacyProfiles.has(route.ownerId)) return;
        legacyProfiles.set(route.ownerId, {
          uid: route.ownerId,
          data: {
            displayName: route.authorName,
            photoURL: route.authorPhotoUrl || null,
          },
        });
      });
      renderDrivers();
    },
    (error) => {
      console.error("Firebase public driver routes error:", error);
    },
  );

  onSnapshot(
    collection(db, "follows"),
    (snapshot) => {
      followersByUserId.clear();
      snapshot.docs.forEach((item) => {
        const followingId = item.data().followingId;
        if (!followingId) return;
        followersByUserId.set(
          followingId,
          (followersByUserId.get(followingId) || 0) + 1,
        );
      });
      followersLoadFailed = false;
      renderDrivers();
    },
    (error) => {
      console.error("Firebase driver popularity listener error:", error);
      followersLoadFailed = true;
      renderDrivers();
    },
  );
}

initDashboardShell("drivers", listenForDrivers);
