import { auth } from "./firebase.js";
import {
  getIdTokenResult,
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";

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
    id: "my-routes",
    label: "Rotalarım",
    href: "my-routes.html",
    icon: '<path d="M3 4.5c2-1 4-.5 7 .5s5 1.5 7 .5v10c-2 1-4 .5-7-.5s-5-1.5-7-.5z" /><path d="M10 5v10" />',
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
  const primaryItems = navigationItems.slice(0, 3);
  const personalItems = navigationItems.slice(3);
  const mobileActivePage = activePage === "my-routes"
    ? "routes"
    : activePage;
  const renderLinks = (items) =>
    items
      .map(
        ({ id, label, href, icon }) => `
          <a class="nav-link${activePage === id ? " active" : ""}" href="${href}" title="${label}"${activePage === id ? ' aria-current="page"' : ""}>
            <svg viewBox="0 0 20 20" aria-hidden="true">${icon}</svg>
            <span>${label}</span>
          </a>`,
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
        .filter(({ id }) => ["feed", "routes", "communities", "garage", "profile"].includes(id))
        .map(
          ({ id, label, href, icon }) => `
            <a class="mobile-link${mobileActivePage === id ? " active" : ""}" href="${href}"${mobileActivePage === id ? ' aria-current="page"' : ""} title="${label}">
              <svg class="mobile-nav-icon" viewBox="0 0 20 20" aria-hidden="true">${icon}</svg>
              <span class="mobile-nav-label">${label === "Topluluklar" ? "Gruplar" : label === "Garajım" ? "Garaj" : label === "Profilim" ? "Profil" : label}</span>
            </a>`,
        )
        .join("")}
    </nav>`;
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

export function initDashboardShell(activePage, onAuthenticated) {
  const appLayout = document.querySelector("#app");
  appLayout.insertAdjacentHTML("afterbegin", renderNavigation(activePage));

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
      onAuthenticated?.(user);
    },
    (error) => {
      console.error("Firebase Authentication state error:", error);
      document.querySelector("#auth-loading").textContent =
        "Oturum doğrulanamadı. Sayfayı yenileyip tekrar dene.";
    },
  );
}
