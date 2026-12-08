import { app, auth } from "./firebase.js";
import {
  collection,
  doc,
  getFirestore,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  getIdTokenResult,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

const db = getFirestore(app);

const navigationItems = [
  {
    id: "feed",
    label: "Akış",
    href: "index.html",
    icon: '<path d="M3 4h14v4H3zM3 11h6v5H3zM12 11h5v5h-5z" />',
  },
  {
    id: "routes",
    label: "Rotalar",
    href: "routes.html",
    icon: '<circle cx="5" cy="15" r="2" /><circle cx="15" cy="5" r="2" /><path d="M7 15c7 0 1-10 6-10" />',
  },
  {
    id: "communities",
    label: "Topluluklar",
    href: "communities.html",
    icon: '<circle cx="7" cy="7" r="3" /><circle cx="14" cy="8" r="2.5" /><path d="M2 17c0-3 2-5 5-5s5 2 5 5m1-4c2.8-.5 5 .9 5 3" />',
  },
  {
    id: "drivers",
    label: "Sürücüler",
    href: "drivers.html",
    icon: '<path d="M3 11.5a7 7 0 0 1 14 0V13h-3.5l-2 2H8l-1.5-2H3z" /><path d="M7 11h8l-1.5-3.5h-3z" />',
  },
  {
    id: "my-routes",
    label: "Rotalarım",
    href: "my-routes.html",
    icon: '<path d="M3 4.5c2-1 4-.5 7 .5s5 1.5 7 .5v10c-2 1-4 .5-7-.5s-5-1.5-7-.5z" /><path d="M10 5v10" />',
  },
  {
    id: "my-communities",
    label: "Topluluklarım",
    href: "my-communities.html",
    icon: '<circle cx="7" cy="7" r="3" /><circle cx="14" cy="8" r="2.5" /><path d="M2 17c0-3 2-5 5-5s5 2 5 5m1-4c2.8-.5 5 .9 5 3" />',
  },
  {
    id: "garage",
    label: "Garajım",
    href: "garage.html",
    icon: '<path d="m2 8 8-5 8 5v9H2z" /><path d="M7 17v-6h6v6m-8-6h10" />',
  },
  {
    id: "profile",
    label: "Profilim",
    href: "profile.html",
    icon: '<circle cx="10" cy="6" r="3.2" /><path d="M3.5 17c0-3.5 2.5-5.5 6.5-5.5s6.5 2 6.5 5.5" />',
  },
];

// This allowlist unlocks the UI only; privileged backend actions still need server-side authorization.
const adminEmailAllowlist = new Set(["officialfthuzun@gmail.com"]);

function renderNavigation(activePage) {
  const primaryItems = navigationItems.slice(0, 4);
  const personalItems = navigationItems.slice(4);
  const mobileActivePage = activePage === "my-routes"
    ? "routes"
    : activePage === "my-communities"
      ? "communities"
      : activePage;
  const renderLinks = (items) =>
    items
      .map(
        ({ id, label, href, icon }) => {
          const isActive = activePage === id;
          return `
          <a class="nav-link${isActive ? " active" : ""}" href="${href}" title="${label}"${isActive ? ' aria-current="page"' : ""}>
            <svg viewBox="0 0 20 20" aria-hidden="true">${icon}</svg>
            <span>${label}</span>
          </a>`;
        },
      )
      .join("");

  return `
    <header class="topbar" id="top">
      <a class="brand" href="index.html" aria-label="Yoldaş ana sayfa">
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 40" fill="none">
            <path d="M7 25.5 13.2 14h13.6L33 25.5H7Z" />
            <path d="m15.4 14 4.6 11.5L24.6 14M10.2 20h19.6" />
            <circle cx="10" cy="27.5" r="3.5" />
            <circle cx="30" cy="27.5" r="3.5" />
          </svg>
        </span>
        <span>yoldaş<span class="brand-period">.</span></span>
      </a>
      <form class="search-box" action="index.html" method="get" role="search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.8" cy="8.8" r="5.8" /><path d="m13.2 13.2 4 4" /></svg>
        <input id="feed-search" name="q" type="search" placeholder="Akışta ara..." aria-label="Akışta ara" />
        <kbd>Ctrl K</kbd>
      </form>
      <div class="top-actions">
        <span class="top-location"><span></span> TÜRKİYE</span>
        <div class="account-menu-container">
          <button class="avatar avatar-small avatar-menu-toggle" type="button" data-account-menu-toggle aria-label="Hesap menüsünü aç" aria-expanded="false" aria-controls="account-menu">
            <span data-avatar>Y</span>
          </button>
          <div class="account-menu" id="account-menu" role="group" aria-label="Hesap menüsü" hidden>
            <div class="account-menu-user">
              <strong data-user-name>Yoldaş sürücüsü</strong>
              <small data-user-email></small>
            </div>
            <a class="account-menu-item" href="profile.html">Profilim</a>
            <a class="account-menu-item" href="settings.html">Ayarlar</a>
            <a class="account-menu-item" data-admin-only href="admin.html" hidden>Yönetim paneli</a>
            <div class="account-menu-divider"></div>
            <button class="account-menu-item account-menu-signout" type="button" data-signout>Çıkış yap</button>
          </div>
        </div>
      </div>
    </header>
    <aside class="sidebar" aria-label="Ana menü">
      <p class="nav-caption">MENÜ</p>
      <nav class="side-nav" aria-label="Keşfet">${renderLinks(primaryItems)}</nav>
      <p class="nav-caption nav-caption-spaced">BENİM ALANIM</p>
      <nav class="side-nav" aria-label="Kişisel sayfalar">${renderLinks(personalItems)}</nav>
      <div class="sidebar-bottom">
        <a class="sidebar-user" href="profile.html">
          <span class="avatar"><span data-avatar>Y</span></span>
          <span class="sidebar-user-copy">
            <strong data-user-name>Yoldaş sürücüsü</strong>
            <small data-user-email></small>
          </span>
        </a>
        <button class="signout-button" type="button" data-signout>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 3H4v14h4m4-3 4-4-4-4m4 4H7" /></svg>
          Çıkış yap
        </button>
      </div>
    </aside>
    <nav class="mobile-nav" aria-label="Mobil menü">
      ${navigationItems
        .filter(({ id }) => ["feed", "routes", "communities", "drivers", "garage", "profile"].includes(id))
        .map(
          ({ id, label, href, icon }) => `
            <a class="mobile-link${mobileActivePage === id ? " active" : ""}" href="${href}"${mobileActivePage === id ? ' aria-current="page"' : ""} title="${label}">
              <svg class="mobile-nav-icon" viewBox="0 0 20 20" aria-hidden="true">${icon}</svg>
              <span class="mobile-nav-label">${label === "Topluluklar" ? "Gruplar" : label === "Garajım" ? "Garaj" : label === "Profilim" ? "Profil" : label === "Sürücüler" ? "Sürücü" : label}</span>
            </a>`,
        )
        .join("")}
    </nav>`;
}

function renderCommonFooter() {
  return `
    <footer class="site-footer">
      <div class="site-footer-inner">
        <a class="brand" href="index.html" aria-label="Yoldaş ana sayfa">
          <span class="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40" fill="none">
              <path d="M7 25.5 13.2 14h13.6L33 25.5H7Z" />
              <path d="m15.4 14 4.6 11.5L24.6 14M10.2 20h19.6" />
              <circle cx="10" cy="27.5" r="3.5" />
              <circle cx="30" cy="27.5" r="3.5" />
            </svg>
          </span>
          <span>yoldaş<span class="brand-period">.</span></span>
        </a>
        <nav class="site-footer-links" aria-label="Alt menü">
          ${navigationItems.map(({ label, href }) =>
            `<a href="${href}">${label}</a>`,
          ).join("")}
        </nav>
        <a class="site-footer-top" href="#top">Başa dön ↑</a>
      </div>
    </footer>`;
}

function renderCommonRightRail(activePage) {
  return `
    <aside class="right-column" aria-label="Sayfa özeti">
      <section class="profile-card" id="profile">
        <div class="profile-card-top">
          <span class="profile-avatar"><span data-avatar>Y</span><i></i></span>
          <span class="profile-identity"><strong data-user-name>Yoldaş sürücüsü</strong><small data-user-email></small></span>
          <div class="profile-menu-container">
            <button class="profile-menu" type="button" data-profile-menu-toggle aria-label="Profil menüsünü aç" aria-expanded="false" aria-controls="profile-menu">···</button>
            <div class="profile-menu-dropdown" id="profile-menu" role="menu" hidden>
              <a href="profile.html" role="menuitem">Profilime git</a>
              <a href="settings.html" role="menuitem">Ayarlar</a>
              <a data-admin-only href="admin.html" role="menuitem" hidden>Yönetim paneli</a>
              <button type="button" role="menuitem" data-signout>Çıkış yap</button>
            </div>
          </div>
        </div>
        <div class="profile-stats">
          <a href="my-routes.html"><strong id="right-route-count">0</strong><span>Rotalarım</span></a>
          <a href="my-communities.html"><strong id="right-community-count">0</strong><span>Topluluklarım</span></a>
          <a href="garage.html"><strong id="right-garage-count">0</strong><span>Motosiklet</span></a>
        </div>
      </section>
      <section class="side-card route-card" id="routes">
        <div class="side-card-heading">
          <div><p class="section-eyebrow">KEŞFET</p><h2>Topluluktan rota</h2></div>
          <span class="side-card-icon">⌁</span>
        </div>
        <div class="mini-map" id="featured-route-map" hidden aria-hidden="true">
          <svg viewBox="0 0 280 120" preserveAspectRatio="xMidYMid slice">
            <path d="M-10 97c42 2 42-49 90-44s39 37 85 12 54-41 119-35" stroke="#D8F36A" stroke-opacity=".18" stroke-width="22" fill="none" />
            <path d="M-10 97c42 2 42-49 90-44s39 37 85 12 54-41 119-35" stroke="#D8F36A" stroke-width="2" stroke-dasharray="5 6" fill="none" />
            <circle cx="80" cy="53" r="5" fill="#D8F36A" /><circle cx="225" cy="29" r="5" fill="#D8F36A" />
            <path d="M0 20h280M0 65h280M40 0v120M155 0v120" stroke="#E4E7D7" stroke-opacity=".06" />
          </svg>
          <span class="mini-map-pin" id="featured-route-map-label"></span>
        </div>
        <p class="route-side-empty" id="featured-route-status" aria-live="polite">Paylaşılan rotalar yükleniyor...</p>
        <div class="route-card-copy" id="featured-route-copy" hidden>
          <strong id="featured-route-title"></strong>
          <span id="featured-route-path"></span>
          <span id="featured-route-details"></span>
        </div>
        <a class="text-link" id="featured-route-link" href="routes.html" hidden>Rotayı incele <span>↗</span></a>
      </section>
      <section class="side-card drivers-popular-card" aria-labelledby="drivers-popular-heading">
        <div class="side-card-heading">
          <div><p class="section-eyebrow">TOPLULUKTA ÖNE ÇIKANLAR</p><h2 id="drivers-popular-heading">En popüler sürücüler</h2></div>
          <span class="side-card-icon" aria-hidden="true">🏆</span>
        </div>
        <ol class="drivers-popular-list" id="drivers-popular-list" aria-live="polite">
          <li class="drivers-popular-empty">Sürücüler yükleniyor...</li>
        </ol>
      </section>
      <section class="side-card communities-card" id="groups">
        <div class="side-card-heading">
          <div><p class="section-eyebrow">BİRLİKTE DAHA GÜZEL</p><h2>Topluluklar</h2></div>
          <a class="subtle-link" href="communities.html">Tümü</a>
        </div>
        <div id="right-community-list" aria-live="polite">
          <p class="community-side-empty">Topluluklar yükleniyor...</p>
        </div>
        <a class="right-side-action" href="my-communities.html">＋ Topluluk oluştur</a>
      </section>
      <section class="side-card garage-card" id="garage">
        <div class="side-card-heading">
          <div><p class="section-eyebrow">MAKİNE REHBERİ</p><h2>Garajım</h2></div>
          <span class="side-card-icon">✳</span>
        </div>
        <div id="right-garage-list" aria-live="polite">
          <p class="garage-side-empty">Garajın yükleniyor...</p>
        </div>
        <a class="text-link" href="garage.html">Garajı yönet <span>↗</span></a>
      </section>
      <section class="side-card garage-card" id="my-routes">
        <div class="side-card-heading">
          <div><p class="section-eyebrow">SIRADAKİ MACERA</p><h2>Rotalarım</h2></div>
          <span class="side-card-icon">⌖</span>
        </div>
        <div id="right-route-list" aria-live="polite">
          <p class="route-side-empty">Rotaların yükleniyor...</p>
        </div>
        <a class="text-link" href="my-routes.html">Rotaları yönet <span>↗</span></a>
      </section>
    </aside>`;
}

let featuredRouteListenerStarted = false;

export function listenForFeaturedRoute() {
  const status = document.querySelector("#featured-route-status");
  const copy = document.querySelector("#featured-route-copy");
  const title = document.querySelector("#featured-route-title");
  const path = document.querySelector("#featured-route-path");
  const details = document.querySelector("#featured-route-details");
  const map = document.querySelector("#featured-route-map");
  const mapLabel = document.querySelector("#featured-route-map-label");
  const link = document.querySelector("#featured-route-link");
  if (!status || !copy || !title || !path || !details || !map || !mapLabel || !link
    || featuredRouteListenerStarted) {
    return;
  }
  featuredRouteListenerStarted = true;

  onSnapshot(
    query(collection(db, "routes"), where("isPublic", "==", true), limit(100)),
    (snapshot) => {
      const routes = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      const route = routes[0];
      if (!route) {
        copy.hidden = true;
        map.hidden = true;
        link.hidden = true;
        status.textContent = "Henüz paylaşıma açık rota yok.";
        status.hidden = false;
        return;
      }

      title.textContent = route.title || "İsimsiz rota";
      const routePath = [route.start, route.destination].filter(Boolean).join(" → ");
      path.textContent = routePath || "Başlangıç ve varış belirtilmemiş";
      mapLabel.textContent = routePath || "Paylaşılan rota";
      const distance = Number(route.distanceKm);
      const duration = Number(route.durationMinutes);
      const metrics = [];
      if (Number.isFinite(distance) && distance > 0) {
        metrics.push(`${distance.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km`);
      }
      if (Number.isFinite(duration) && duration > 0) {
        const hours = Math.floor(duration / 60);
        const minutes = duration % 60;
        metrics.push([
          hours ? `${hours} sa` : "",
          minutes ? `${minutes} dk` : "",
        ].filter(Boolean).join(" "));
      }
      if (route.difficulty) metrics.push(route.difficulty);
      details.textContent = metrics.join(" · ") || "Rota ayrıntısı yok";
      link.href = `routes.html#route-${encodeURIComponent(route.id)}`;
      copy.hidden = false;
      map.hidden = false;
      link.hidden = false;
      status.hidden = true;
    },
    (error) => {
      console.error("Firebase featured public route listener error:", error);
      copy.hidden = true;
      map.hidden = true;
      link.hidden = true;
      status.textContent = "Paylaşılan rota yüklenemedi.";
      status.hidden = false;
    },
  );
}

export function setUserDetails(user) {
  const emailName = user.email?.split("@")[0]?.replace(/[._-]+/g, " ").trim();
  const name = user.displayName || (emailName
    ? emailName
        .split(/\s+/)
        .map((part) => part[0].toLocaleUpperCase("tr-TR") + part.slice(1))
        .join(" ")
    : "Yoldaş sürücüsü");
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toLocaleUpperCase("tr-TR");

  document.querySelectorAll("[data-user-name]").forEach((element) => {
    element.textContent = name;
  });
  document.querySelectorAll("[data-user-email]").forEach((element) => {
    element.textContent = user.email ?? "";
  });
  document.querySelectorAll("[data-avatar]").forEach((element) => {
    element.textContent = initials || "Y";
    element.hidden = false;

    const avatar = element.closest(".avatar, .profile-avatar");
    if (!avatar) {
      return;
    }

    let image = avatar.querySelector(".avatar-image");
    if (user.photoURL) {
      if (!image) {
        image = document.createElement("img");
        image.className = "avatar-image";
        image.alt = "";
        avatar.append(image);
      }

      image.src = user.photoURL;
      element.hidden = true;
    } else {
      image?.remove();
    }
  });
}

export async function syncPublicProfile(user) {
  const displayName = user.displayName?.trim()
    || user.email?.split("@")[0]?.trim()
    || "Yoldaş sürücüsü";
  const profileRef = doc(db, "publicProfiles", user.uid);
  const existingProfile = await getDoc(profileRef);
  const emailUsername = user.email?.split("@")[0]
    ?.toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9._]/g, "")
    .slice(0, 24);
  const username = existingProfile.data()?.username
    || (emailUsername && emailUsername.length >= 3
      ? emailUsername
      : `surucu_${user.uid.slice(0, 8)}`);

  await setDoc(profileRef, {
    displayName: displayName.slice(0, 80),
    username,
    photoURL: user.photoURL || null,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export function showToast(text) {
  const toast = document.querySelector("#toast");
  if (!toast) {
    return;
  }

  toast.textContent = text;
  toast.classList.add("visible");
  window.clearTimeout(showToast.timeoutId);
  showToast.timeoutId = window.setTimeout(() => {
    toast.classList.remove("visible");
  }, 3200);
}

export async function isAdminUser(user, forceRefresh = false) {
  const tokenResult = await getIdTokenResult(user, forceRefresh);
  const tokenEmail = tokenResult.claims.email;
  const isAllowlistedAndVerified =
    tokenResult.claims.email_verified === true
    && typeof tokenEmail === "string"
    && adminEmailAllowlist.has(tokenEmail.toLowerCase());

  return tokenResult.claims.admin === true || isAllowlistedAndVerified;
}

export function initAccountMenu(user) {
  const toggle = document.querySelector("[data-account-menu-toggle]");
  const container = document.querySelector(".account-menu-container");
  const menu = document.querySelector("#account-menu");
  const adminLink = menu.querySelector("[data-admin-only]");

  if (adminLink) {
    adminLink.hidden = true;
    isAdminUser(user)
      .then((isAdmin) => {
        adminLink.hidden = !isAdmin;
      })
      .catch((error) => {
        console.error("Firebase admin menu authorization error:", error);
        adminLink.hidden = true;
      });
  }

  const setOpen = (isOpen) => {
    menu.hidden = !isOpen;
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", isOpen ? "Hesap menüsünü kapat" : "Hesap menüsünü aç");
  };

  toggle.addEventListener("click", () => setOpen(menu.hidden));
  document.addEventListener("click", (event) => {
    if (!container.contains(event.target)) {
      setOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  menu.querySelectorAll("a, button").forEach((item) => {
    item.addEventListener("click", () => setOpen(false));
  });
}

export function initProfileMenu(user) {
  const toggle = document.querySelector("[data-profile-menu-toggle]");
  const container = toggle?.closest(".profile-menu-container");
  const menu = document.querySelector("#profile-menu");
  if (!toggle || !container || !menu) return;

  const adminLink = menu.querySelector("[data-admin-only]");
  if (adminLink) {
    isAdminUser(user)
      .then((isAdmin) => {
        adminLink.hidden = !isAdmin;
      })
      .catch(() => {
        adminLink.hidden = true;
      });
  }

  const setOpen = (isOpen) => {
    menu.hidden = !isOpen;
    toggle.setAttribute("aria-expanded", String(isOpen));
    toggle.setAttribute("aria-label", isOpen ? "Profil menüsünü kapat" : "Profil menüsünü aç");
  };

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(menu.hidden);
  });
  document.addEventListener("click", (event) => {
    if (!container.contains(event.target)) setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  menu.querySelectorAll("a, button").forEach((item) => {
    item.addEventListener("click", () => setOpen(false));
  });
}

export function initDashboardChrome(activePage) {
  const appLayout = document.querySelector("#app");
  appLayout.querySelectorAll(":scope > .topbar, :scope > .sidebar, :scope > .mobile-nav")
    .forEach((element) => element.remove());
  appLayout.querySelector(":scope > .site-footer")?.remove();
  appLayout.insertAdjacentHTML("afterbegin", renderNavigation(activePage));
  appLayout.insertAdjacentHTML("beforeend", renderCommonFooter());

  const content = appLayout.querySelector("main.content");
  if (content) {
    const existingRightRail = content.querySelector(":scope > .right-column");
    existingRightRail?.remove();
    content.insertAdjacentHTML("beforeend", renderCommonRightRail(activePage));
  }

  appLayout.querySelector(".site-footer-top")?.addEventListener("click", (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

let rightPopularDriversListenerStarted = false;

export function listenForRightRailPopularDrivers() {
  const popularList = document.querySelector("#drivers-popular-list");
  if (!popularList || rightPopularDriversListenerStarted) return;
  rightPopularDriversListenerStarted = true;

  const profiles = new Map();
  const followersByUserId = new Map();

  const renderPopularDrivers = () => {
    const topDrivers = [...profiles.values()]
      .sort((left, right) => {
        const followerDifference =
          (followersByUserId.get(right.uid) || 0) - (followersByUserId.get(left.uid) || 0);
        if (followerDifference !== 0) return followerDifference;
        const leftName = left.data.displayName || `Yoldaş sürücüsü ${left.uid.slice(0, 6)}`;
        const rightName = right.data.displayName || `Yoldaş sürücüsü ${right.uid.slice(0, 6)}`;
        return leftName.localeCompare(rightName, "tr");
      })
      .slice(0, 5);

    if (topDrivers.length === 0) {
      popularList.innerHTML =
        '<li class="drivers-popular-empty">Henüz sürücü yok.</li>';
      return;
    }

    popularList.replaceChildren(
      ...topDrivers.map(({ uid, data }, index) => {
        const item = document.createElement("li");
        const link = document.createElement("a");
        link.className = "drivers-popular-link";
        link.href = `profile.html?uid=${encodeURIComponent(uid)}`;

        const rank = document.createElement("span");
        rank.className = "drivers-popular-number";
        rank.textContent = String(index + 1);

        const name = data.displayName || `Yoldaş sürücüsü ${uid.slice(0, 6)}`;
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
        const count = followersByUserId.get(uid) || 0;
        followerCount.textContent = `${count} takipçi`;
        followerCount.setAttribute("aria-label", `${count} takipçi`);

        link.append(rank, avatar, identity, followerCount);
        item.append(link);
        return item;
      }),
    );
  };

  onSnapshot(
    collection(db, "publicProfiles"),
    (snapshot) => {
      snapshot.docs.forEach((item) => {
        profiles.set(item.id, {
          uid: item.id,
          data: { ...profiles.get(item.id)?.data, ...item.data() },
        });
      });
      renderPopularDrivers();
    },
    (error) => {
      console.error("Firebase popular drivers profiles listener error:", error);
      popularList.innerHTML =
        '<li class="drivers-popular-empty">Sürücüler yüklenemedi.</li>';
    },
  );

  onSnapshot(
    collection(db, "posts"),
    (snapshot) => {
      snapshot.docs.forEach((item) => {
        const post = item.data();
        if (!post.authorId || profiles.has(post.authorId)) return;
        profiles.set(post.authorId, {
          uid: post.authorId,
          data: {
            displayName: post.authorName,
            photoURL: post.authorPhotoUrl || null,
          },
        });
      });
      renderPopularDrivers();
    },
    (error) => {
      console.error("Firebase popular drivers posts listener error:", error);
    },
  );

  onSnapshot(
    query(collection(db, "routes"), where("isPublic", "==", true)),
    (snapshot) => {
      snapshot.docs.forEach((item) => {
        const route = item.data();
        if (!route.ownerId || profiles.has(route.ownerId)) return;
        profiles.set(route.ownerId, {
          uid: route.ownerId,
          data: {
            displayName: route.authorName,
            photoURL: route.authorPhotoUrl || null,
          },
        });
      });
      renderPopularDrivers();
    },
    (error) => {
      console.error("Firebase popular drivers routes listener error:", error);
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
      renderPopularDrivers();
    },
    (error) => {
      console.error("Firebase popular drivers follows listener error:", error);
    },
  );
}

let rightCommunityListenerStarted = false;

export function listenForRightRailCommunities(user) {
  const rightCommunityList = document.querySelector("#right-community-list");
  if (!rightCommunityList || rightCommunityListenerStarted) return;
  rightCommunityListenerStarted = true;

  const memberListeners = new Map();
  const membershipByCommunity = new Map();
  const currentUserId = user.uid;

  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      const communities = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .slice(0, 4);

      memberListeners.forEach((unsubscribe) => unsubscribe());
      memberListeners.clear();
      membershipByCommunity.clear();

      snapshot.docs.forEach((item) => {
        const community = item.data();
        const isOwner = community.createdBy === currentUserId;
        const unsubscribe = onSnapshot(
          doc(db, "communities", item.id, "members", currentUserId),
          (membershipSnapshot) => {
            membershipByCommunity.set(item.id, isOwner || membershipSnapshot.exists());
            const count = [...membershipByCommunity.values()].filter(Boolean).length;
            const countElement = document.querySelector("#right-community-count");
            if (countElement) countElement.textContent = String(count);
          },
          (error) => {
            console.error("Firebase right rail community membership error:", error);
          },
        );
        memberListeners.set(item.id, unsubscribe);
      });

      if (communities.length === 0) {
        rightCommunityList.innerHTML =
          '<p class="community-side-empty">Henüz topluluk oluşturulmamış.</p>';
        const countElement = document.querySelector("#right-community-count");
        if (countElement) countElement.textContent = "0";
        return;
      }

      rightCommunityList.replaceChildren(
        ...communities.map((community, index) => {
          const link = document.createElement("a");
          link.className = "community-row";
          link.href = `community.html?id=${encodeURIComponent(community.id)}`;

          const mark = document.createElement("span");
          mark.className = `community-mark ${["mark-lime", "mark-orange", "mark-blue"][index % 3]}`;
          mark.textContent = String(community.name?.slice(0, 1) || "T")
            .toLocaleUpperCase("tr-TR");

          const copy = document.createElement("span");
          copy.className = "community-copy";
          const title = document.createElement("strong");
          title.textContent = community.name || "Adsız topluluk";
          const subtitle = document.createElement("small");
          subtitle.textContent = community.category || "Topluluğa katıl";
          copy.append(title, subtitle);

          const arrow = document.createElement("span");
          arrow.className = "community-arrow";
          arrow.textContent = "↗";
          link.append(mark, copy, arrow);
          return link;
        }),
      );
    },
    (error) => {
      console.error("Firebase right rail communities error:", error);
      rightCommunityList.innerHTML =
        '<p class="community-side-empty">Topluluklar yüklenemedi.</p>';
    },
  );
}

let rightGarageListenerStarted = false;

export function listenForRightRailGarage(user) {
  const garageList = document.querySelector("#right-garage-list");
  const garageCount = document.querySelector("#right-garage-count");
  if (!garageList || rightGarageListenerStarted) return;
  rightGarageListenerStarted = true;

  onSnapshot(
    query(collection(db, "users", user.uid, "motorcycles")),
    (snapshot) => {
      const motorcycles = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .slice(0, 4);

      if (garageCount) {
        garageCount.textContent = String(snapshot.size);
      }

      if (motorcycles.length === 0) {
        garageList.innerHTML =
          '<p class="garage-side-empty">Garajında henüz motosiklet yok.</p>';
        return;
      }

      garageList.replaceChildren(
        ...motorcycles.map((motorcycle) => {
          const row = document.createElement("a");
          row.className = "garage-side-row";
          row.href = "garage.html";

          const mark = document.createElement("span");
          mark.className = "garage-side-mark";
          mark.textContent = String(motorcycle.brand?.slice(0, 1) || "M")
            .toLocaleUpperCase("tr-TR");

          const copy = document.createElement("span");
          copy.className = "garage-side-copy";
          const title = document.createElement("strong");
          title.textContent = [motorcycle.brand, motorcycle.model]
            .filter(Boolean)
            .join(" ") || motorcycle.nickname || "Motosiklet";
          const subtitle = document.createElement("small");
          subtitle.textContent = [
            motorcycle.nickname,
            motorcycle.year,
            motorcycle.displacementCc ? `${motorcycle.displacementCc} cc` : null,
          ].filter(Boolean).join(" · ");
          copy.append(title, subtitle);

          const arrow = document.createElement("span");
          arrow.className = "garage-side-arrow";
          arrow.textContent = "↗";
          row.append(mark, copy, arrow);
          return row;
        }),
      );
    },
    (error) => {
      console.error("Firebase right rail garage error:", error);
      garageList.innerHTML =
        '<p class="garage-side-empty">Garaj yüklenemedi.</p>';
    },
  );
}

let rightRouteListenerStarted = false;

export function listenForRightRailRoutes(user) {
  const routeList = document.querySelector("#right-route-list");
  if (!routeList || rightRouteListenerStarted) return;
  rightRouteListenerStarted = true;

  const routesQuery = query(
    collection(db, "routes"),
    where("ownerId", "==", user.uid),
    limit(100),
  );

  onSnapshot(
    routesQuery,
    (snapshot) => {
      const routes = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((a, b) => {
          const aTime = a.createdAt?.toMillis?.() || 0;
          const bTime = b.createdAt?.toMillis?.() || 0;
          return bTime - aTime;
        })
        .slice(0, 4);
      const count = document.querySelector("#right-route-count");
      if (count) count.textContent = String(snapshot.size);

      if (routes.length === 0) {
        routeList.innerHTML =
          '<p class="route-side-empty">Henüz planlanmış rotan yok.</p>';
        return;
      }

      routeList.replaceChildren(
        ...routes.map((route) => {
          const row = document.createElement("a");
          row.className = "route-side-row";
          row.href = "my-routes.html";

          const mark = document.createElement("span");
          mark.className = `route-side-status${route.status === "completed" ? " is-complete" : ""}`;
          mark.textContent = route.status === "completed" ? "✓" : "↗";

          const copy = document.createElement("span");
          copy.className = "route-side-copy";
          const title = document.createElement("strong");
          title.textContent = route.title || "İsimsiz rota";
          const subtitle = document.createElement("small");
          const distance = Number(route.status === "completed"
            ? route.actualDistanceKm
            : route.distanceKm);
          const distanceText = Number.isFinite(distance) && distance > 0
            ? `${distance.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km`
            : "Mesafe hesaplanmadı";
          subtitle.textContent = `${route.start || "Başlangıç"} → ${route.destination || "Varış"} · ${distanceText}`;
          copy.append(title, subtitle);
          row.append(mark, copy);
          return row;
        }),
      );
    },
    (error) => {
      console.error("Firebase right rail routes error:", error);
      routeList.innerHTML =
        '<p class="route-side-empty">Rotalar yüklenemedi.</p>';
    },
  );
}

export function initDashboardShell(activePage, onAuthenticated) {
  initDashboardChrome(activePage);

  document.querySelectorAll("[data-signout]").forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await signOut(auth);
      } catch (error) {
        console.error("Firebase sign-out error:", error);
        showToast("Çıkış yapılamadı. Lütfen tekrar dene.");
        button.disabled = false;
      }
    });
  });

  const searchForm = document.querySelector(".search-box");
  const searchInput = searchForm.querySelector("input");
  searchForm.addEventListener("submit", (event) => {
    const isFeedPage = activePage === "feed";
    if (isFeedPage || !searchInput.value.trim()) {
      return;
    }

    event.preventDefault();
    window.location.href = `index.html?q=${encodeURIComponent(searchInput.value.trim())}`;
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
      event.preventDefault();
      searchInput.focus();
    }
  });

  onAuthStateChanged(
    auth,
    (user) => {
      if (!user) {
        window.location.replace("login.html");
        return;
      }

      setUserDetails(user);
      document.body.classList.remove("auth-pending");
      initAccountMenu(user);
      initProfileMenu(user);
      listenForFeaturedRoute();
      listenForRightRailPopularDrivers();
      listenForRightRailCommunities(user);
      listenForRightRailGarage(user);
      listenForRightRailRoutes(user);
      syncPublicProfile(user).catch((error) => {
        console.error("Firebase public profile sync error:", error);
      });
      onAuthenticated?.(user);
    },
    (error) => {
      console.error("Firebase Authentication state error:", error);
      document.querySelector("#auth-loading").textContent =
        "Oturum doğrulanamadı. Sayfayı yenileyip tekrar dene.";
    },
  );
}
