import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { app } from "./firebase.js";
import { convertImageToJpeg } from "./image-utils.js";
import {
  initDashboardShell,
  isAdminUser,
  showToast,
} from "./dashboard-shell.js";

const db = getFirestore(app);
const storage = getStorage(app);
const communityId = new URLSearchParams(window.location.search).get("id");
const status = document.querySelector("#community-detail-status");
const detail = document.querySelector("#community-detail");
const missing = document.querySelector("#community-detail-missing");
const membershipButton = document.querySelector("#community-membership-button");
const deleteCommunityButton = document.querySelector("#community-delete-button");
const transferCommunityButton = document.querySelector("#community-transfer-button");
const transferCommunityForm = document.querySelector("#community-transfer-form");
const transferMemberSelect = document.querySelector("#community-transfer-member");
const transferSubmitButton = document.querySelector("#community-transfer-submit");
const transferStatus = document.querySelector("#community-transfer-status");
const privateGate = document.querySelector("#community-private-gate");
const privateGateMessage = document.querySelector("#community-private-gate-message");
const communityTabs = document.querySelector("#community-tabs");
const announcementsTab = document.querySelector("#community-announcements-tab");
const membersTab = document.querySelector("#community-members-tab");
const reviewTab = document.querySelector("#community-review-tab");
const communityTabList = document.querySelector(".community-tabs-list");
const membersSection = document.querySelector("#community-members-section");
const tabMemberCount = document.querySelector("#community-tab-member-count");
const tabPendingCount = document.querySelector("#community-tab-pending-count");

let activeUser;
let community;
let isMember = false;
let isCommunityAdmin = false;
let isCommunityModerator = false;
let hasPendingJoinRequest = false;
let membershipStatusLoaded = false;
let joinRequestStatusLoaded = false;
let communityMemberCount = null;
let communityMemberDocuments = [];
let memberStatusListenerStarted = false;
let memberListListenerStarted = false;
let memberRenderSequence = 0;
let transferMembersRenderSequence = 0;
let joinRequestRenderSequence = 0;
let joinRequestListenerStarted = false;
let contentListenersStarted = false;
let isCommunityOwner = false;
let activeCommunityTab = "announcements";
let approvedPosts = [];
let pendingPosts = [];
let announcements = [];
let shareableRoutes = [];
let mediaPreviewUrl;
let memberListUnsubscribe;
const contentUnsubscribers = [];
const MAX_SHOWN_MEMBERS = 12;

const announcementsSection = document.querySelector("#community-announcements-section");
const announcementForm = document.querySelector("#community-announcement-form");
const announcementText = document.querySelector("#community-announcement-text");
const announcementMessage = document.querySelector("#community-announcement-message");
const announcementList = document.querySelector("#community-announcement-list");
const announcementsStatus = document.querySelector("#community-announcements-status");
const postsSection = document.querySelector("#community-posts-section");
const postForm = document.querySelector("#community-post-form");
const postCaption = document.querySelector("#community-post-caption");
const postMediaInput = document.querySelector("#community-post-media");
const postSelectedFile = document.querySelector("#community-post-selected-file");
const postMediaPreview = document.querySelector("#community-post-media-preview");
const postMessage = document.querySelector("#community-post-message");
const postSubmitButton = document.querySelector("#community-post-submit");
const announcementRoutePicker = {
  toggle: document.querySelector("#community-announcement-route-toggle"),
  panel: document.querySelector("#community-announcement-route-picker"),
  select: document.querySelector("#community-announcement-route"),
  status: document.querySelector("#community-announcement-route-status"),
  selection: document.querySelector("#community-announcement-route-selection"),
};
const postRoutePicker = {
  toggle: document.querySelector("#community-route-toggle"),
  panel: document.querySelector("#community-route-picker"),
  select: document.querySelector("#community-post-route"),
  status: document.querySelector("#community-route-status"),
  selection: document.querySelector("#community-route-selection"),
};
const routePickers = [announcementRoutePicker, postRoutePicker];
const postJoinHint = document.querySelector("#community-post-join-hint");
const reviewSection = document.querySelector("#community-review-section");
const postReviewSection = document.querySelector(".community-post-review");
const reviewList = document.querySelector("#community-review-list");
const reviewStatus = document.querySelector("#community-review-status");
const joinRequestList = document.querySelector("#community-join-request-list");
const joinRequestStatus = document.querySelector("#community-join-request-status");
const joinRequestCount = document.querySelector("#community-join-request-count");
const postsStatus = document.querySelector("#community-posts-status");
const postList = document.querySelector("#community-post-list");

function updateContentAccess() {
  const canView = isMember || isCommunityOwner;
  const canPost = isMember || isCommunityOwner;
  announcementForm.hidden = !isCommunityOwner;
  postForm.hidden = !canPost;
  postJoinHint.hidden = canPost;
  privateGate.hidden = canView;
  communityTabs.hidden = !canView && !isCommunityModerator;
  announcementsTab.hidden = !canView;
  membersTab.hidden = !canView;
  postsSection.hidden = !canView;
  privateGateMessage.textContent = hasPendingJoinRequest
    ? "Katılma isteğin kurucu onayını bekliyor. Onaylandığında topluluk içerikleri açılacak."
    : "Duyuruları, üyeleri ve gönderileri görmek için katılma isteği gönder. Kurucu onayladığında erişim açılır.";
  reviewTab.hidden = !isCommunityModerator;
  postReviewSection.hidden = !isCommunityOwner;
  transferCommunityButton.hidden = !isCommunityOwner;
  if (!isCommunityOwner) transferCommunityForm.hidden = true;
  communityTabList.classList.toggle("has-review", canView && isCommunityModerator);
  communityTabList.classList.toggle("has-review-only", !canView && isCommunityModerator);
  activateCommunityTab(activeCommunityTab);
  if (canView) {
    listenForCommunityContent();
    listenForCommunityMembers();
  } else {
    stopCommunityContentListeners();
    stopCommunityMembersListener();
  }
  if (isCommunityModerator) listenForJoinRequests();
}

function activateCommunityTab(activeTab) {
  const canView = isMember || isCommunityOwner;
  activeCommunityTab = activeTab === "review" && !isCommunityModerator
    ? "announcements"
    : activeTab !== "review" && !canView
      ? isCommunityModerator ? "review" : "announcements"
      : activeTab;
  const showAnnouncements = activeCommunityTab === "announcements" && canView;
  const showMembers = activeCommunityTab === "members" && canView;
  const showReview = activeCommunityTab === "review" && isCommunityModerator;
  announcementsTab.classList.toggle("is-active", showAnnouncements);
  announcementsTab.setAttribute("aria-selected", String(showAnnouncements));
  announcementsTab.tabIndex = showAnnouncements ? 0 : -1;
  announcementsSection.hidden = !showAnnouncements;

  membersTab.classList.toggle("is-active", showMembers);
  membersTab.setAttribute("aria-selected", String(showMembers));
  membersTab.tabIndex = showMembers ? 0 : -1;
  membersSection.hidden = !showMembers;

  reviewTab.classList.toggle("is-active", showReview);
  reviewTab.setAttribute("aria-selected", String(showReview));
  reviewTab.tabIndex = showReview ? 0 : -1;
  reviewTab.hidden = !isCommunityModerator;
  reviewSection.hidden = !showReview;
}

announcementsTab.addEventListener("click", () => activateCommunityTab("announcements"));
membersTab.addEventListener("click", () => activateCommunityTab("members"));
reviewTab.addEventListener("click", () => activateCommunityTab("review"));
communityTabList.addEventListener("keydown", (event) => {
  const tabs = [announcementsTab, membersTab, reviewTab].filter((tab) => !tab.hidden);
  const activeIndex = tabs.indexOf(document.activeElement);
  if (activeIndex < 0) return;
  let nextIndex;
  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
    nextIndex = (activeIndex + 1) % tabs.length;
  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
    nextIndex = (activeIndex + tabs.length - 1) % tabs.length;
  } else if (event.key === "Home") {
    nextIndex = 0;
  } else if (event.key === "End") {
    nextIndex = tabs.length - 1;
  } else {
    return;
  }
  event.preventDefault();
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
});

function formatContentDate(timestamp) {
  const date = timestamp?.toDate?.();
  if (!date) return "Az önce";
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function setContentMessage(element, message, visible = true) {
  element.textContent = message;
  element.hidden = !visible;
}

function createContentIdentity(name, uid) {
  const link = document.createElement("a");
  link.className = "community-content-author";
  link.href = `profile.html?uid=${encodeURIComponent(uid)}`;
  link.textContent = name || "Topluluk üyesi";
  return link;
}

function createSharedRouteCard(route) {
  const card = document.createElement("article");
  card.className = "community-shared-route";
  const eyebrow = document.createElement("span");
  eyebrow.className = "community-shared-route-eyebrow";
  eyebrow.textContent = "PAYLAŞILAN ROTA";
  const title = document.createElement("h3");
  title.textContent = route.title || "İsimsiz rota";
  const locations = document.createElement("p");
  locations.className = "community-shared-route-locations";
  locations.textContent = `${route.start || "Başlangıç"} → ${route.destination || "Varış"}`;

  const details = document.createElement("div");
  details.className = "community-shared-route-details";
  const distance = document.createElement("span");
  distance.textContent = `${Number(route.distanceKm || 0).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
  })} km`;
  const durationMinutes = Number(route.durationMinutes || 0);
  const duration = document.createElement("span");
  duration.textContent = durationMinutes
    ? `${Math.floor(durationMinutes / 60)} sa ${durationMinutes % 60} dk`
    : "Süre belirtilmedi";
  details.append(distance, duration);
  if (route.difficulty) {
    const difficulty = document.createElement("span");
    difficulty.textContent = route.difficulty;
    details.append(difficulty);
  }
  if (route.stops?.length) {
    const stops = document.createElement("p");
    stops.className = "community-shared-route-stops";
    stops.textContent = `Duraklar: ${route.stops.join(" · ")}`;
    card.append(eyebrow, title, locations, details, stops);
  } else {
    card.append(eyebrow, title, locations, details);
  }

  const mapUrl = new URL("https://www.google.com/maps/dir/");
  mapUrl.searchParams.set("api", "1");
  mapUrl.searchParams.set("origin", route.start || "");
  mapUrl.searchParams.set("destination", route.destination || "");
  mapUrl.searchParams.set("travelmode", "driving");
  if (route.stops?.length) {
    mapUrl.searchParams.set("waypoints", route.stops.join("|"));
  }
  const mapLink = document.createElement("a");
  mapLink.className = "community-shared-route-map";
  mapLink.href = mapUrl.toString();
  mapLink.target = "_blank";
  mapLink.rel = "noopener noreferrer";
  mapLink.textContent = "Maps'ta aç";
  card.append(mapLink);
  return card;
}

function renderShareableRoutes(snapshot) {
  shareableRoutes = snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((route) => route.isPublic === true && ["planned", "completed"].includes(route.status))
    .sort((left, right) =>
      (right.createdAt?.toMillis?.() || 0) - (left.createdAt?.toMillis?.() || 0));

  routePickers.forEach((picker) => {
    const selectedRouteId = picker.select.value;
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Rota seç...";
    picker.select.replaceChildren(placeholder);
    shareableRoutes.forEach((route) => {
      const option = document.createElement("option");
      option.value = route.id;
      option.textContent = `${route.title} · ${route.start} → ${route.destination}`;
      picker.select.append(option);
    });
    picker.select.value = shareableRoutes.some((route) => route.id === selectedRouteId)
      ? selectedRouteId
      : "";
    picker.select.disabled = shareableRoutes.length === 0;
    setContentMessage(
      picker.status,
      shareableRoutes.length
        ? ""
        : "Paylaşmak için önce Rotalarım sayfasından bir rotanı herkese aç.",
      shareableRoutes.length === 0,
    );
    renderSelectedRoute(picker);
  });
}

function listenForShareableRoutes() {
  onSnapshot(
    query(
      collection(db, "routes"),
      where("ownerId", "==", activeUser.uid),
      limit(50),
    ),
    renderShareableRoutes,
    (error) => {
      console.error("Firebase community shareable routes listener error:", error);
      routePickers.forEach((picker) => {
        setContentMessage(picker.status, "Rotaların yüklenemedi. Lütfen daha sonra tekrar dene.");
      });
    },
  );
}

function renderSelectedRoute(picker) {
  const route = shareableRoutes.find((item) => item.id === picker.select.value);
  picker.selection.replaceChildren();
  if (!route) {
    picker.selection.hidden = true;
    return;
  }

  const preview = createSharedRouteCard(route);
  const removeButton = document.createElement("button");
  removeButton.className = "community-text-button";
  removeButton.type = "button";
  removeButton.textContent = "Rotayı kaldır";
  removeButton.addEventListener("click", () => {
    picker.select.value = "";
    renderSelectedRoute(picker);
  });
  const controls = document.createElement("div");
  controls.className = "community-route-selection-actions";
  controls.append(removeButton);
  picker.selection.append(preview, controls);
  picker.selection.hidden = false;
}

function configureRoutePicker(picker) {
  picker.toggle.addEventListener("click", () => {
    const isOpening = picker.panel.hidden;
    picker.panel.hidden = !isOpening;
    picker.toggle.setAttribute("aria-expanded", String(isOpening));
    if (isOpening) picker.select.focus();
  });
  picker.select.addEventListener("change", () => renderSelectedRoute(picker));
}

function getSelectedShareableRoute(select) {
  return shareableRoutes.find((route) =>
    route.id === select.value
    && route.ownerId === activeUser.uid
    && route.isPublic === true
    && ["planned", "completed"].includes(route.status));
}

function createSharedRouteSnapshot(route) {
  return route
    ? {
      id: route.id,
      title: route.title,
      start: route.start,
      destination: route.destination,
      stops: Array.isArray(route.stops) ? route.stops : [],
      distanceKm: Number(route.distanceKm),
      durationMinutes: Number(route.durationMinutes),
      difficulty: route.difficulty,
    }
    : null;
}

function resetRoutePicker(picker) {
  picker.select.value = "";
  renderSelectedRoute(picker);
  picker.panel.hidden = true;
  picker.toggle.setAttribute("aria-expanded", "false");
}

async function renderPostMedia(container, post) {
  if (!post.mediaPath) return;
  try {
    const url = await getDownloadURL(ref(storage, post.mediaPath));
    if (!container.isConnected) return;
    if (post.mediaType === "video") {
      const video = document.createElement("video");
      video.src = url;
      video.controls = true;
      video.preload = "metadata";
      video.playsInline = true;
      container.append(video);
    } else {
      const image = document.createElement("img");
      image.src = url;
      image.alt = "Topluluk gönderisi";
      image.loading = "lazy";
      container.append(image);
    }
  } catch (error) {
    console.error("Firebase community post media error:", error);
    if (container.isConnected) {
      const message = document.createElement("span");
      message.textContent = "Medya şu anda yüklenemedi.";
      container.append(message);
    }
  }
}

function createPostCard(post, { pending = false, review = false } = {}) {
  const card = document.createElement("article");
  card.className = "community-post-card";

  const header = document.createElement("div");
  header.className = "community-post-header";
  const identity = document.createElement("div");
  identity.className = "community-post-identity";
  identity.append(createContentIdentity(post.authorName, post.authorId));
  const date = document.createElement("time");
  date.textContent = formatContentDate(post.createdAt);
  identity.append(date);
  header.append(identity);

  if (pending) {
    const badge = document.createElement("span");
    badge.className = "community-post-status";
    badge.textContent = "Onay bekliyor";
    header.append(badge);
  }
  card.append(header);

  if (post.caption) {
    const caption = document.createElement("p");
    caption.className = "community-post-caption";
    caption.textContent = post.caption;
    card.append(caption);
  }

  if (post.sharedRoute) {
    card.append(createSharedRouteCard(post.sharedRoute));
  }

  if (post.mediaPath) {
    const media = document.createElement("div");
    media.className = "community-post-media";
    card.append(media);
    renderPostMedia(media, post);
  }

  const actions = document.createElement("div");
  actions.className = "community-post-actions";
  if (review) {
    const approveButton = document.createElement("button");
    approveButton.className = "page-button";
    approveButton.type = "button";
    approveButton.textContent = "Onayla";
    approveButton.addEventListener("click", () => approveCommunityPost(post.id, approveButton));
    actions.append(approveButton);

    const rejectButton = document.createElement("button");
    rejectButton.className = "page-button page-button-secondary";
    rejectButton.type = "button";
    rejectButton.textContent = "Reddet";
    rejectButton.addEventListener("click", () =>
      removeCommunityPost(post.id, rejectButton, "Gönderi reddedildi."));
    actions.append(rejectButton);
  } else if (pending || post.authorId === activeUser.uid || isCommunityOwner) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "community-text-button";
    deleteButton.type = "button";
    deleteButton.textContent = "Gönderiyi sil";
    deleteButton.addEventListener("click", () => removeCommunityPost(post.id, deleteButton));
    actions.append(deleteButton);
  }
  if (actions.childElementCount > 0) card.append(actions);
  return card;
}

function renderAnnouncements() {
  announcementList.replaceChildren(...announcements.map((announcement) => {
    const card = document.createElement("article");
    card.className = "community-announcement-card";
    const header = document.createElement("div");
    header.className = "community-post-header";
    const identity = document.createElement("div");
    identity.className = "community-post-identity";
    identity.append(createContentIdentity(announcement.authorName, announcement.authorId));
    const date = document.createElement("time");
    date.textContent = formatContentDate(announcement.createdAt);
    identity.append(date);
    header.append(identity);
    if (isCommunityOwner) {
      const removeButton = document.createElement("button");
      removeButton.className = "community-text-button";
      removeButton.type = "button";
      removeButton.textContent = "Sil";
      removeButton.addEventListener("click", () => removeAnnouncement(announcement.id, removeButton));
      header.append(removeButton);
    }
    const body = document.createElement("p");
    body.className = "community-post-caption";
    body.textContent = announcement.body;
    card.append(header, body);
    if (announcement.sharedRoute) {
      card.append(createSharedRouteCard(announcement.sharedRoute));
    }
    return card;
  }));
  setContentMessage(
    announcementsStatus,
    announcements.length ? "" : "Henüz duyuru paylaşılmamış.",
    announcements.length === 0,
  );
}

function renderPosts() {
  const visiblePosts = [...approvedPosts];
  if (!isCommunityOwner) {
    visiblePosts.push(...pendingPosts.filter((post) => post.authorId === activeUser.uid));
  }
  visiblePosts.sort((left, right) =>
    (right.createdAt?.toMillis?.() || 0) - (left.createdAt?.toMillis?.() || 0));
  postList.replaceChildren(...visiblePosts.map((post) =>
    createPostCard(post, {
      pending: post.status === "pending",
    })));

  const reviewItems = isCommunityOwner ? pendingPosts : [];
  tabPendingCount.textContent = new Intl.NumberFormat("tr-TR").format(reviewItems.length);
  reviewList.replaceChildren(...reviewItems.map((post) =>
    createPostCard(post, { pending: true, review: true })));
  setContentMessage(reviewStatus, reviewItems.length ? "" : "Onay bekleyen gönderi yok.", reviewItems.length === 0);
  setContentMessage(postsStatus, visiblePosts.length ? "" : "Henüz gönderi paylaşılmamış.", visiblePosts.length === 0);
}

function listenForCommunityContent() {
  if (contentListenersStarted || !community) return;
  contentListenersStarted = true;

  contentUnsubscribers.push(onSnapshot(
    query(
      collection(db, "communities", communityId, "announcements"),
      orderBy("createdAt", "desc"),
      limit(20),
    ),
    (snapshot) => {
      announcements = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      renderAnnouncements();
    },
    (error) => {
      console.error("Firebase community announcements listener error:", error);
      setContentMessage(announcementsStatus, "Duyurular yüklenemedi.");
    },
  ));

  contentUnsubscribers.push(onSnapshot(
    query(collection(db, "communities", communityId, "posts"), where("status", "==", "approved")),
    (snapshot) => {
      approvedPosts = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
      renderPosts();
    },
    (error) => {
      console.error("Firebase community posts listener error:", error);
      setContentMessage(postsStatus, "Gönderiler yüklenemedi.");
    },
  ));

  const pendingQuery = isCommunityOwner
    ? query(collection(db, "communities", communityId, "posts"), where("status", "==", "pending"))
    : query(collection(db, "communities", communityId, "posts"), where("authorId", "==", activeUser.uid));
  contentUnsubscribers.push(onSnapshot(
    pendingQuery,
    (snapshot) => {
      pendingPosts = snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((post) => post.status === "pending");
      renderPosts();
    },
    (error) => {
      console.error("Firebase community pending posts listener error:", error);
      setContentMessage(
        isCommunityOwner ? reviewStatus : postsStatus,
        "Bekleyen gönderiler yüklenemedi.",
      );
    },
  ));
}

function stopCommunityContentListeners() {
  contentUnsubscribers.splice(0).forEach((unsubscribe) => unsubscribe());
  contentListenersStarted = false;
  announcements = [];
  approvedPosts = [];
  pendingPosts = [];
  announcementList.replaceChildren();
  postList.replaceChildren();
  reviewList.replaceChildren();
}

function stopCommunityMembersListener() {
  memberListUnsubscribe?.();
  memberListUnsubscribe = undefined;
  memberListListenerStarted = false;
  memberRenderSequence += 1;
  communityMemberCount = null;
  communityMemberDocuments = [];
  document.querySelector("#community-member-list").replaceChildren();
  document.querySelector("#community-members-shown").textContent = "";
  document.querySelector("#community-members-status").hidden = true;
}

function listenForJoinRequests() {
  if (joinRequestListenerStarted || !community) return;
  joinRequestListenerStarted = true;
  onSnapshot(
    collection(db, "communities", communityId, "joinRequests"),
    (snapshot) => {
      joinRequestCount.textContent = new Intl.NumberFormat("tr-TR").format(snapshot.size);
      renderJoinRequests(snapshot.docs);
    },
    (error) => {
      console.error("Firebase community join requests listener error:", error);
      setContentMessage(joinRequestStatus, "Katılım istekleri yüklenemedi.");
    },
  );
}

async function renderJoinRequests(requestDocuments) {
  const sequence = ++joinRequestRenderSequence;
  const pendingRequests = requestDocuments
    .filter((request) => request.data().status === "pending")
    .sort((left, right) =>
      (right.data().requestedAt?.toMillis?.() || 0)
      - (left.data().requestedAt?.toMillis?.() || 0));
  if (pendingRequests.length === 0) {
    joinRequestList.replaceChildren();
    setContentMessage(joinRequestStatus, "Bekleyen katılım isteği yok.");
    return;
  }

  const profiles = await Promise.allSettled(
    pendingRequests.map(async (request) => ({
      snapshot: await getDoc(doc(db, "publicProfiles", request.id)),
    })),
  );
  if (sequence !== joinRequestRenderSequence) return;
  profiles.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Firebase join request profile read error:", result.reason);
    }
  });

  joinRequestList.replaceChildren(...pendingRequests.map((request, index) => {
    const profileResult = profiles[index];
    const profile = profileResult.status === "fulfilled"
      && profileResult.value.snapshot.exists()
      ? profileResult.value.snapshot.data()
      : {};
    const name = profile.displayName || `Yoldaş sürücüsü ${request.id.slice(0, 6)}`;
    const card = document.createElement("article");
    card.className = "community-join-request-card";

    const identity = createContentIdentity(name, request.id);
    const requestedAt = request.data().requestedAt?.toDate?.();
    const date = document.createElement("small");
    date.className = "community-join-request-date";
    date.textContent = requestedAt
      ? `İstek gönderildi · ${requestedAt.toLocaleDateString("tr-TR")}`
      : "Katılma isteği gönderildi";

    const actions = document.createElement("div");
    actions.className = "community-join-request-actions";
    const approveButton = document.createElement("button");
    approveButton.className = "page-button";
    approveButton.type = "button";
    approveButton.textContent = "Onayla";
    approveButton.addEventListener("click", () =>
      decideJoinRequest(request.id, true, approveButton));
    const rejectButton = document.createElement("button");
    rejectButton.className = "page-button page-button-secondary";
    rejectButton.type = "button";
    rejectButton.textContent = "Reddet";
    rejectButton.addEventListener("click", () =>
      decideJoinRequest(request.id, false, rejectButton));
    actions.append(approveButton, rejectButton);
    card.append(identity, date, actions);
    return card;
  }));
  setContentMessage(joinRequestStatus, "");
}

async function decideJoinRequest(requesterId, approve, button) {
  button.disabled = true;
  try {
    const requestRef = doc(db, "communities", communityId, "joinRequests", requesterId);
    if (approve) {
      const membershipRef = doc(db, "communities", communityId, "members", requesterId);
      await runTransaction(db, async (transaction) => {
        const requestSnapshot = await transaction.get(requestRef);
        const membershipSnapshot = await transaction.get(membershipRef);
        if (!requestSnapshot.exists() || requestSnapshot.data().status !== "pending") {
          throw new Error("Join request is no longer pending.");
        }
        if (!membershipSnapshot.exists()) {
          transaction.set(membershipRef, { joinedAt: serverTimestamp() });
        }
        transaction.delete(requestRef);
      });
      showToast("Katılım isteği onaylandı.");
    } else {
      await deleteDoc(requestRef);
      showToast("Katılım isteği reddedildi.");
    }
  } catch (error) {
    console.error("Firebase community join request decision error:", error);
    showToast(error?.code === "permission-denied"
      ? "Katılım isteği işlemi için iznin yok."
      : "Katılım isteği işlenemedi.");
    button.disabled = false;
  }
}

async function removeCommunityPost(postId, button, successMessage = "Gönderi silindi.") {
  button.disabled = true;
  try {
    const postRef = doc(db, "communities", communityId, "posts", postId);
    const snapshot = await getDoc(postRef);
    const mediaPath = snapshot.exists() ? snapshot.data().mediaPath : null;
    await deleteDoc(postRef);
    if (mediaPath) {
      try {
        await deleteObject(ref(storage, mediaPath));
      } catch (error) {
        console.error("Firebase community post media cleanup error:", error);
        showToast("Gönderi silindi ancak medya dosyası kaldırılamadı.");
        return;
      }
    }
    showToast(successMessage);
  } catch (error) {
    console.error("Firebase community post delete error:", error);
    showToast(error?.code === "permission-denied"
      ? "Bu gönderiyi silme iznin yok."
      : "Gönderi silinemedi.");
    button.disabled = false;
  }
}

async function approveCommunityPost(postId, button) {
  button.disabled = true;
  try {
    await updateDoc(doc(db, "communities", communityId, "posts", postId), {
      status: "approved",
      approvedBy: activeUser.uid,
      approvedAt: serverTimestamp(),
    });
    showToast("Gönderi onaylandı ve toplulukta yayımlandı.");
  } catch (error) {
    console.error("Firebase community post approval error:", error);
    showToast(error?.code === "permission-denied"
      ? "Gönderi onaylanamadı. Paylaşılan rota varsa herkese açık olduğundan emin ol."
      : "Gönderi onaylanamadı.");
    button.disabled = false;
  }
}

async function removeAnnouncement(announcementId, button) {
  button.disabled = true;
  try {
    await deleteDoc(doc(db, "communities", communityId, "announcements", announcementId));
    showToast("Duyuru silindi.");
  } catch (error) {
    console.error("Firebase community announcement delete error:", error);
    showToast(error?.code === "permission-denied"
      ? "Bu duyuruyu silme iznin yok."
      : "Duyuru silinemedi.");
    button.disabled = false;
  }
}

function renderMembership() {
  const memberCountLabel = communityMemberCount === null
    ? "—"
    : new Intl.NumberFormat("tr-TR").format(communityMemberCount);
  document.querySelector("#community-detail-member-count").textContent =
    memberCountLabel;
  tabMemberCount.textContent = memberCountLabel;
  document.querySelector("#community-detail-membership-note").textContent = isCommunityOwner
    ? "Bu topluluğu sen oluşturdun."
    : isMember
      ? "Bu topluluğun üyesisin."
      : hasPendingJoinRequest
        ? "Katılma isteğin kurucu onayını bekliyor."
        : "Üyelik için kurucudan onay iste.";
  membershipButton.disabled = isCommunityOwner
    || !membershipStatusLoaded
    || (!isMember && !joinRequestStatusLoaded);
  membershipButton.textContent = isCommunityOwner
    ? "Topluluk oluşturucususun"
    : isMember
      ? "Topluluktan ayrıl"
      : hasPendingJoinRequest
        ? "İsteği geri çek"
        : "Katılma isteği gönder";
  membershipButton.classList.toggle(
    "page-button-secondary",
    isMember || isCommunityOwner || hasPendingJoinRequest,
  );
  updateContentAccess();
}

function listenForMembershipStatus() {
  if (memberStatusListenerStarted || !community) return;
  memberStatusListenerStarted = true;
  onSnapshot(
    doc(db, "communities", communityId, "members", activeUser.uid),
    (snapshot) => {
      membershipStatusLoaded = true;
      isMember = snapshot.exists();
      renderMembership();
    },
    (error) => {
      console.error("Firebase community membership status listener error:", error);
      status.textContent = "Üyelik bilgileri yüklenemedi.";
      status.hidden = false;
    },
  );
  onSnapshot(
    doc(db, "communities", communityId, "joinRequests", activeUser.uid),
    (snapshot) => {
      joinRequestStatusLoaded = true;
      hasPendingJoinRequest = snapshot.exists() && snapshot.data().status === "pending";
      renderMembership();
    },
    (error) => {
      console.error("Firebase community join request status listener error:", error);
      status.textContent = "Katılım isteği durumu yüklenemedi.";
      status.hidden = false;
    },
  );
}

function listenForCommunityMembers() {
  if (memberListListenerStarted || !community) return;
  memberListListenerStarted = true;
  memberListUnsubscribe = onSnapshot(
    collection(db, "communities", communityId, "members"),
    async (snapshot) => {
      communityMemberCount = snapshot.size;
      communityMemberDocuments = snapshot.docs;
      renderMembership();
      await Promise.all([
        renderCommunityMembers(snapshot.docs),
        isCommunityOwner
          ? renderCommunityTransferMembers(snapshot.docs)
          : Promise.resolve(),
      ]);
    },
    (error) => {
      console.error("Firebase community detail members listener error:", error);
      status.textContent = "Üyelik bilgileri yüklenemedi.";
      status.hidden = false;
    },
  );
}

async function renderCommunityTransferMembers(memberDocuments) {
  const sequence = ++transferMembersRenderSequence;
  const candidates = memberDocuments.filter((member) => member.id !== activeUser.uid);
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = candidates.length
    ? "Üye seç..."
    : "Devredilecek başka üye yok";

  if (candidates.length === 0) {
    transferMemberSelect.replaceChildren(placeholder);
    transferSubmitButton.disabled = true;
    transferStatus.textContent = "";
    return;
  }

  const profiles = await Promise.allSettled(
    candidates.map(async (member) => ({
      snapshot: await getDoc(doc(db, "publicProfiles", member.id)),
    })),
  );
  if (sequence !== transferMembersRenderSequence || !isCommunityOwner) return;
  profiles.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Firebase community transfer profile error:", result.reason);
    }
  });

  const options = profiles.map((result, index) => {
    const member = candidates[index];
    const profile = result.status === "fulfilled" && result.value.snapshot.exists()
      ? result.value.snapshot.data()
      : {};
    const option = document.createElement("option");
    option.value = member.id;
    option.textContent = [
      profile.displayName || `Yoldaş sürücüsü ${member.id.slice(0, 6)}`,
      profile.username ? `@${profile.username}` : "",
    ].filter(Boolean).join(" · ");
    return option;
  });
  transferMemberSelect.replaceChildren(placeholder, ...options);
  transferSubmitButton.disabled = false;
  transferStatus.textContent = "";
}

async function renderCommunityMembers(memberDocuments) {
  const sequence = ++memberRenderSequence;
  const list = document.querySelector("#community-member-list");
  const status = document.querySelector("#community-members-status");
  const shown = document.querySelector("#community-members-shown");
  const recentMembers = [...memberDocuments]
    .sort((left, right) =>
      (right.data().joinedAt?.toMillis?.() || 0)
      - (left.data().joinedAt?.toMillis?.() || 0))
    .slice(0, MAX_SHOWN_MEMBERS);

  shown.textContent = memberDocuments.length > MAX_SHOWN_MEMBERS
    ? `Son ${MAX_SHOWN_MEMBERS} / ${memberDocuments.length} üye`
    : `${memberDocuments.length} üye`;

  if (recentMembers.length === 0) {
    list.replaceChildren();
    status.textContent = "Bu topluluğa henüz üye katılmamış.";
    status.hidden = false;
    return;
  }

  const memberProfiles = await Promise.allSettled(
    recentMembers.map(async (member) => ({
      uid: member.id,
      snapshot: await getDoc(doc(db, "publicProfiles", member.id)),
    })),
  );
  if (sequence !== memberRenderSequence) return;

  const failedProfiles = memberProfiles.filter((result) => result.status === "rejected");
  failedProfiles.forEach((result) => {
    console.error("Firebase community member public profile error:", result.reason);
  });

  list.replaceChildren(...memberProfiles.map((result, index) => {
    const member = recentMembers[index];
    const profile = result.status === "fulfilled" && result.value.snapshot.exists()
      ? result.value.snapshot.data()
      : {};
    const name = profile.displayName || `Yoldaş sürücüsü ${member.id.slice(0, 6)}`;
    const link = document.createElement("a");
    link.className = "community-member-card";
    link.href = `profile.html?uid=${encodeURIComponent(member.id)}`;

    const avatar = document.createElement("span");
    avatar.className = "community-member-avatar";
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toLocaleUpperCase("tr-TR") || "Y";
    if (profile.photoURL) {
      const image = document.createElement("img");
      image.src = profile.photoURL;
      image.alt = "";
      image.loading = "lazy";
      avatar.append(image);
    } else {
      avatar.textContent = initials;
    }

    const identity = document.createElement("span");
    identity.className = "community-member-identity";
    const memberName = document.createElement("strong");
    memberName.textContent = name;
    const username = document.createElement("small");
    username.textContent = profile.username
      ? `@${profile.username}`
      : member.id === community.createdBy
        ? "Topluluk kurucusu"
        : "Topluluk üyesi";
    identity.append(memberName, username);
    link.append(avatar, identity);
    return link;
  }));
  status.hidden = failedProfiles.length === 0;
  if (failedProfiles.length > 0) {
    status.textContent = "Bazı üye profilleri yüklenemedi.";
  }
}

function listenForCommunity() {
  if (!communityId) {
    status.hidden = true;
    missing.hidden = false;
    return;
  }

  onSnapshot(
    doc(db, "communities", communityId),
    (snapshot) => {
      if (!snapshot.exists()) {
        detail.hidden = true;
        status.hidden = true;
        missing.hidden = false;
        return;
      }

      community = { id: snapshot.id, ...snapshot.data() };
      isCommunityOwner = community.createdBy === activeUser.uid;
      isCommunityModerator = isCommunityOwner || isCommunityAdmin;
      deleteCommunityButton.hidden = !isCommunityModerator;
      transferCommunityButton.hidden = !isCommunityOwner;
      if (isCommunityOwner && communityMemberDocuments.length > 0) {
        renderCommunityTransferMembers(communityMemberDocuments);
      }
      document.title = `Yoldaş — ${community.name || "Topluluk"}`;
      document.querySelector("#community-detail-art").textContent =
        String(community.name?.slice(0, 1) || "T").toLocaleUpperCase("tr-TR");
      document.querySelector("#community-detail-category").textContent =
        community.category || "TOPLULUK";
      document.querySelector("#community-detail-name").textContent =
        community.name || "Adsız topluluk";
      document.querySelector("#community-detail-description").textContent =
        community.description || "Bu topluluk için henüz açıklama eklenmemiş.";
      detail.hidden = false;
      missing.hidden = true;
      status.hidden = true;
      renderMembership();
      listenForMembershipStatus();
    },
    (error) => {
      console.error("Firebase community detail listener error:", error);
      status.textContent = error?.code === "permission-denied"
        ? "Bu topluluğu görüntüleme iznin yok."
        : "Topluluk yüklenemedi. Bağlantını kontrol et.";
      status.hidden = false;
    },
  );
}

initDashboardShell("communities", async (user) => {
  activeUser = user;
  try {
    isCommunityAdmin = await isAdminUser(user, true);
  } catch (error) {
    console.error("Firebase community admin authorization error:", error);
    showToast("Yönetici yetkisi doğrulanamadı; yalnızca kurucu onayı etkin.");
  }
  listenForShareableRoutes();
  listenForCommunity();
});

membershipButton.addEventListener("click", async () => {
  if (!activeUser || !community || isCommunityOwner
    || !membershipStatusLoaded || (!isMember && !joinRequestStatusLoaded)) return;
  membershipButton.disabled = true;
  try {
    if (isMember) {
      await deleteDoc(doc(db, "communities", communityId, "members", activeUser.uid));
      showToast("Topluluktan ayrıldın.");
    } else if (hasPendingJoinRequest) {
      await deleteDoc(doc(db, "communities", communityId, "joinRequests", activeUser.uid));
      showToast("Katılma isteğin geri çekildi.");
    } else {
      await setDoc(doc(db, "communities", communityId, "joinRequests", activeUser.uid), {
        requesterId: activeUser.uid,
        status: "pending",
        requestedAt: serverTimestamp(),
      });
      showToast("Katılma isteğin kurucuya gönderildi.");
    }
  } catch (error) {
    console.error("Firebase community detail membership error:", error);
    showToast(error?.code === "permission-denied"
      ? "Katılma isteği veya üyelik işlemi için iznin yok."
      : "Katılma isteği veya üyelik işlemi tamamlanamadı.");
    membershipButton.disabled = false;
  }
});

deleteCommunityButton.addEventListener("click", async () => {
  if (!activeUser || !community || (!isCommunityOwner && !isCommunityAdmin)
    || !window.confirm(`"${community.name}" topluluğunu silmek istiyor musun? Bu işlem geri alınamaz.`)) {
    return;
  }

  deleteCommunityButton.disabled = true;
  try {
    await deleteDoc(doc(db, "communities", communityId));
    showToast("Topluluk silindi.");
    window.location.href = "communities.html";
  } catch (error) {
    console.error("Firebase community delete error:", error);
    showToast(error?.code === "permission-denied"
      ? "Bu topluluğu silme iznin yok."
      : "Topluluk silinemedi.");
    deleteCommunityButton.disabled = false;
  }
});

transferCommunityButton.addEventListener("click", () => {
  if (!isCommunityOwner) return;
  transferCommunityForm.hidden = false;
  transferMemberSelect.focus();
});

document.querySelector("#community-transfer-cancel").addEventListener("click", () => {
  transferCommunityForm.reset();
  transferCommunityForm.hidden = true;
  transferStatus.textContent = "";
});

transferCommunityForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const newOwnerId = transferMemberSelect.value;
  if (!activeUser || !community || !isCommunityOwner || !newOwnerId) return;

  const newOwnerName = transferMemberSelect.selectedOptions[0]?.textContent || "seçilen üye";
  if (!window.confirm(`Topluluğu ${newOwnerName} adlı üyeye devretmek istiyor musun?`)) {
    return;
  }

  transferSubmitButton.disabled = true;
  transferStatus.textContent = "";
  const communityRef = doc(db, "communities", communityId);
  const newOwnerMembershipRef = doc(db, "communities", communityId, "members", newOwnerId);
  const currentOwnerMembershipRef = doc(db, "communities", communityId, "members", activeUser.uid);
  try {
    await runTransaction(db, async (transaction) => {
      const [communitySnapshot, newOwnerMembership, currentOwnerMembership] =
        await Promise.all([
          transaction.get(communityRef),
          transaction.get(newOwnerMembershipRef),
          transaction.get(currentOwnerMembershipRef),
        ]);
      if (!communitySnapshot.exists()
        || communitySnapshot.data().createdBy !== activeUser.uid) {
        throw new Error("Only the current community owner can transfer ownership.");
      }
      if (!newOwnerMembership.exists()) {
        throw new Error("The new owner must already be a community member.");
      }
      if (!currentOwnerMembership.exists()) {
        transaction.set(currentOwnerMembershipRef, { joinedAt: serverTimestamp() });
      }
      transaction.update(communityRef, { createdBy: newOwnerId });
    });
    transferCommunityForm.hidden = true;
    showToast("Topluluk yeni kurucuya devredildi.");
  } catch (error) {
    console.error("Firebase community ownership transfer error:", error);
    transferStatus.textContent = error?.code === "permission-denied"
      ? "Topluluk devredilemedi. Yalnızca kurucu, mevcut bir üyeye devredebilir."
      : "Topluluk devredilemedi. Üyelik durumunu kontrol edip tekrar dene.";
    transferSubmitButton.disabled = false;
  }
});

function showSelectedMedia(file) {
  if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
  mediaPreviewUrl = undefined;
  postMediaPreview.replaceChildren();
  if (!file) {
    postSelectedFile.hidden = true;
    postMediaPreview.hidden = true;
    return;
  }

  postSelectedFile.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
  postSelectedFile.hidden = false;
  postMediaPreview.hidden = false;
  mediaPreviewUrl = URL.createObjectURL(file);
  if (file.type.startsWith("video/")) {
    const video = document.createElement("video");
    video.src = mediaPreviewUrl;
    video.controls = true;
    video.muted = true;
    video.playsInline = true;
    postMediaPreview.append(video);
  } else {
    const image = document.createElement("img");
    image.src = mediaPreviewUrl;
    image.alt = "Seçilen medya önizlemesi";
    postMediaPreview.append(image);
  }
}

postMediaInput.addEventListener("change", () => {
  showSelectedMedia(postMediaInput.files?.[0] || null);
});
routePickers.forEach(configureRoutePicker);

announcementForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isCommunityOwner) return;
  const body = announcementText.value.trim();
  const selectedRoute = getSelectedShareableRoute(announcementRoutePicker.select);
  if (!body) {
    setContentMessage(announcementMessage, "Duyuru metnini yaz.");
    return;
  }
  if (announcementRoutePicker.select.value && !selectedRoute) {
    setContentMessage(announcementMessage, "Seçilen rota artık herkese açık değil. Başka bir rota seç.");
    return;
  }

  const submitButton = announcementForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  setContentMessage(announcementMessage, "Duyuru yayımlanıyor...");
  try {
    const announcementRef = doc(collection(db, "communities", communityId, "announcements"));
    await setDoc(announcementRef, {
      authorId: activeUser.uid,
      authorName: activeUser.displayName || "Topluluk kurucusu",
      authorPhotoUrl: activeUser.photoURL || null,
      body,
      sharedRoute: createSharedRouteSnapshot(selectedRoute),
      createdAt: serverTimestamp(),
    });
    announcementForm.reset();
    resetRoutePicker(announcementRoutePicker);
    setContentMessage(announcementMessage, "", false);
    showToast("Duyuru yayımlandı.");
  } catch (error) {
    console.error("Firebase community announcement create error:", error);
    setContentMessage(
      announcementMessage,
      error?.code === "permission-denied"
        ? "Duyuruyu yalnızca topluluk kurucusu yayımlayabilir."
        : "Duyuru yayımlanamadı. Lütfen tekrar dene.",
    );
  } finally {
    submitButton.disabled = false;
  }
});

postForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!(isMember || isCommunityOwner)) return;
  const caption = postCaption.value.trim();
  const selectedFile = postMediaInput.files?.[0] || null;
  const selectedRoute = getSelectedShareableRoute(postRoutePicker.select);
  if (postRoutePicker.select.value && !selectedRoute) {
    setContentMessage(postMessage, "Seçilen rota artık herkese açık değil. Başka bir rota seç.");
    return;
  }
  if (!caption && !selectedFile && !selectedRoute) {
    setContentMessage(postMessage, "Bir metin yaz, fotoğraf/video ekle veya rota paylaş.");
    return;
  }

  postSubmitButton.disabled = true;
  setContentMessage(postMessage, "Gönderi hazırlanıyor...");
  let uploadedMediaRef;
  try {
    let uploadFile = selectedFile;
    let mediaType = null;
    let contentType = "text";
    let mediaPath = null;
    const postRef = doc(collection(db, "communities", communityId, "posts"));
    if (selectedFile) {
      if (selectedFile.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(selectedFile.name)) {
        uploadFile = await convertImageToJpeg(selectedFile, 9 * 1024 * 1024);
        mediaType = "image";
        contentType = "image";
      } else if (["video/mp4", "video/webm"].includes(selectedFile.type)
        && selectedFile.size <= 50 * 1024 * 1024) {
        mediaType = "video";
        contentType = "video";
      } else if (selectedFile.type.startsWith("video/")) {
        throw new Error("MP4 veya WebM biçiminde, en fazla 50 MB boyutunda bir video seç.");
      } else {
        throw new Error("JPG, PNG, WebP, MP4 veya WebM biçiminde bir dosya seç.");
      }

      mediaPath = `community-posts/${communityId}/${activeUser.uid}/${postRef.id}/media`;
      uploadedMediaRef = ref(storage, mediaPath);
      setContentMessage(postMessage, "Medya yükleniyor...");
      await uploadBytes(uploadedMediaRef, uploadFile, { contentType: uploadFile.type });
    }

    setContentMessage(postMessage, "Gönderi onaya iletiliyor...");
    await setDoc(postRef, {
      authorId: activeUser.uid,
      authorName: activeUser.displayName || "Topluluk üyesi",
      authorPhotoUrl: activeUser.photoURL || null,
      caption,
      sharedRoute: createSharedRouteSnapshot(selectedRoute),
      mediaPath,
      mediaType,
      contentType,
      status: "pending",
      approvedBy: null,
      approvedAt: null,
      createdAt: serverTimestamp(),
    });

    postForm.reset();
    showSelectedMedia(null);
    resetRoutePicker(postRoutePicker);
    setContentMessage(postMessage, "", false);
    showToast("Gönderin kurucu onayına iletildi.");
  } catch (error) {
    console.error("Firebase community post create error:", error);
    if (uploadedMediaRef) {
      try {
        await deleteObject(uploadedMediaRef);
      } catch (cleanupError) {
        console.error("Firebase community post upload cleanup error:", cleanupError);
      }
    }
    setContentMessage(
      postMessage,
      error?.code === "permission-denied"
        ? "Paylaşım izni yok. Üyeliğini ve rotanın herkese açık olduğunu kontrol et."
        : error.message || "Gönderi gönderilemedi. Lütfen tekrar dene.",
    );
  } finally {
    postSubmitButton.disabled = false;
  }
});

window.addEventListener("beforeunload", () => {
  if (mediaPreviewUrl) URL.revokeObjectURL(mediaPreviewUrl);
});
