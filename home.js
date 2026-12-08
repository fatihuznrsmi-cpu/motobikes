import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getFirestore,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { app, auth } from "./firebase.js";
import {
  convertImageToJpeg,
  MAX_SOURCE_IMAGE_SIZE,
} from "./image-utils.js";
import {
  initDashboardChrome,
  initAccountMenu,
  initProfileMenu,
  isAdminUser,
  listenForFeaturedRoute,
  syncPublicProfile,
  listenForRightRailPopularDrivers,
  listenForRightRailGarage,
  listenForRightRailCommunities,
  listenForRightRailRoutes,
  setUserDetails,
  showToast,
} from "./dashboard-shell.js";

initDashboardChrome("feed");

const db = getFirestore(app);
const storage = getStorage(app);
const body = document.body;
const feedSearch = document.querySelector("#feed-search");
const emptyState = document.querySelector("#empty-state");
const signoutButtons = [...document.querySelectorAll("[data-signout]")];
const sharedFeedPosts = document.querySelector("#shared-feed-posts");
const sharedRoutePosts = document.querySelector("#shared-route-posts");
const postComposer = document.querySelector("#post-composer");
const postForm = document.querySelector("#post-form");
const postCaption = document.querySelector("#post-caption");
const postMediaInput = document.querySelector("#post-media");
const postSelectedFile = document.querySelector("#post-selected-file");
const postMediaPreview = document.querySelector("#post-media-preview");
const postMessage = document.querySelector("#post-message");
const submitPostButton = document.querySelector("#submit-post");
const quickPostForm = document.querySelector("#quick-post-form");
const quickPostCaption = document.querySelector("#quick-post-caption");
const quickPostMessage = document.querySelector("#quick-post-message");
const quickPostSubmitButton = document.querySelector("#submit-quick-post");
let currentUser;
let previewObjectUrl;
let isSubmittingPost = false;
let canModeratePosts = false;
let sharedPosts = [];
let sharedRoutes = [];
const publicUsernameCache = new Map();

function getPublicUsername(userId) {
  if (!userId) return Promise.resolve(null);
  if (!publicUsernameCache.has(userId)) {
    publicUsernameCache.set(userId, getDoc(doc(db, "publicProfiles", userId))
      .then((snapshot) => snapshot.exists() ? snapshot.data().username || null : null)
      .catch((error) => {
        console.error("Firebase post author username error:", error);
        return null;
      }));
  }
  return publicUsernameCache.get(userId);
}

function updateFeed() {
  const searchTerm = feedSearch.value.trim().toLocaleLowerCase("tr-TR");
  const activeFilter = document.querySelector(".feed-tab.selected").dataset.filter;
  const feedCards = [...document.querySelectorAll(".post-card")];
  let visibleCount = 0;

  feedCards.forEach((card) => {
    const matchesFilter = activeFilter === "all" || card.dataset.type === activeFilter;
    const matchesSearch = card.dataset.search.includes(searchTerm);
    const isVisible = matchesFilter && matchesSearch;
    card.hidden = !isVisible;
    visibleCount += Number(isVisible);
  });

  emptyState.hidden = visibleCount > 0;
}

function formatPostDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") {
    return "Az önce";
  }

  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp.toDate());
}

function loadSharedPostMedia(post, container) {
  getDownloadURL(ref(storage, post.mediaPath))
    .then((url) => {
      if (post.mediaType === "video") {
        const video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        const source = document.createElement("source");
        source.src = url;
        source.type = post.contentType;
        video.append(source);
        container.replaceChildren(video);
        return;
      }

      const image = document.createElement("img");
      image.src = url;
      image.alt = "Toplulukta paylaşılan fotoğraf";
      image.loading = "lazy";
      container.replaceChildren(image);
    })
    .catch((error) => {
      console.error("Firebase shared post media error:", error);
      container.textContent = "Paylaşılan medya yüklenemedi.";
    });
}

function setPostInteractionStatus(card, text, state = "info") {
  const status = card.querySelector("[data-post-interaction-status]");
  status.textContent = text;
  status.dataset.state = state;
  status.hidden = !text;
}

function getPostInteractionErrorMessage(error, action) {
  if (error?.code === "permission-denied") {
    return `${action} izni yok. firestore.rules dosyasındaki gönderi etkileşim kurallarını yayımla.`;
  }
  if (error?.code === "unavailable" || error?.code === "offline") {
    return `${action} kaydedilemedi. İnternet bağlantını kontrol edip tekrar dene.`;
  }
  return `${action} işlemi başarısız (${error?.code || "bilinmeyen hata"}).`;
}

function createPostInteractions(postId) {
  const interactions = document.createElement("section");
  interactions.className = "post-interactions";
  const actions = document.createElement("div");
  actions.className = "post-interaction-actions";

  const likeButton = document.createElement("button");
  likeButton.className = "post-action like-button";
  likeButton.type = "button";
  likeButton.dataset.postLike = postId;
  likeButton.setAttribute("aria-pressed", "false");
  likeButton.disabled = true;
  likeButton.textContent = "Beğen";
  const likeCount = document.createElement("span");
  likeCount.className = "post-interaction-count";
  likeCount.dataset.likeCount = "";
  likeCount.textContent = "...";

  const commentsButton = document.createElement("button");
  commentsButton.className = "post-action";
  commentsButton.type = "button";
  commentsButton.dataset.togglePostComments = postId;
  commentsButton.setAttribute("aria-expanded", "false");
  commentsButton.textContent = "Yorum yap";
  const commentCount = document.createElement("span");
  commentCount.className = "post-interaction-count";
  commentCount.dataset.commentCount = "";
  commentCount.textContent = "...";
  actions.append(likeButton, likeCount, commentsButton, commentCount);

  const status = document.createElement("p");
  status.className = "post-interaction-status";
  status.dataset.postInteractionStatus = "";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.hidden = true;

  const commentsPanel = document.createElement("div");
  commentsPanel.className = "post-comments-panel";
  commentsPanel.id = `post-comments-${postId}`;
  commentsPanel.dataset.postCommentsPanel = "";
  commentsPanel.hidden = true;
  commentsButton.setAttribute("aria-controls", commentsPanel.id);
  const commentsList = document.createElement("div");
  commentsList.className = "post-comment-list";
  commentsList.dataset.postCommentList = "";
  const form = document.createElement("form");
  form.className = "post-comment-form";
  form.dataset.postCommentForm = postId;
  const input = document.createElement("textarea");
  input.name = "body";
  input.maxLength = 500;
  input.rows = 2;
  input.required = true;
  input.placeholder = "Yorumunu yaz...";
  input.setAttribute("aria-label", "Gönderi yorumu");
  const submit = document.createElement("button");
  submit.className = "post-action post-comment-submit";
  submit.type = "submit";
  submit.textContent = "Yorum gönder";
  form.append(input, submit);
  commentsPanel.append(commentsList, form);
  interactions.append(actions, status, commentsPanel);
  return interactions;
}

async function loadPostInteractionSummary(postId, card) {
  if (!currentUser) {
    return;
  }
  const likeButton = card.querySelector("[data-post-like]");
  const likes = collection(db, "posts", postId, "likes");
  const comments = collection(db, "posts", postId, "comments");

  try {
    const [likeCount, commentCount, userLike] = await Promise.all([
      getCountFromServer(likes),
      getCountFromServer(comments),
      getDoc(doc(likes, currentUser.uid)),
    ]);
    if (!card.isConnected) {
      return;
    }
    card.querySelector("[data-like-count]").textContent = String(likeCount.data().count);
    card.querySelector("[data-comment-count]").textContent = String(commentCount.data().count);
    const isLiked = userLike.exists();
    likeButton.setAttribute("aria-pressed", String(isLiked));
    likeButton.textContent = isLiked ? "Beğenildi" : "Beğen";
  } catch (error) {
    console.error("Firebase post interaction summary error:", error);
    if (card.isConnected) {
      setPostInteractionStatus(
        card,
        error?.code === "permission-denied"
          ? "Beğeni ve yorumları okumak için firestore.rules etkileşim kurallarını yayımla."
          : "Beğeni ve yorum sayıları yüklenemedi. Bağlantını kontrol et.",
        "error",
      );
    }
  } finally {
    if (card.isConnected) {
      likeButton.disabled = false;
    }
  }
}

function renderPostComments(postId, card, commentDocuments) {
  const commentsList = card.querySelector("[data-post-comment-list]");
  const fragment = document.createDocumentFragment();
  const comments = [...commentDocuments].reverse();
  if (!comments.length) {
    const emptyMessage = document.createElement("p");
    emptyMessage.className = "post-comments-empty";
    emptyMessage.textContent = "Henüz yorum yok. İlk yorumu sen yaz.";
    fragment.append(emptyMessage);
  }

  comments.forEach((commentDocument) => {
    const comment = commentDocument.data();
    const entry = document.createElement("article");
    entry.className = "post-comment";
    const details = document.createElement("div");
    details.className = "post-comment-details";
    const identity = document.createElement("div");
    identity.className = "post-comment-identity";
    const avatar = document.createElement("span");
    avatar.className = "avatar post-comment-avatar";
    const initials = document.createElement("span");
    const authorNameText = comment.authorName || "Yoldaş sürücüsü";
    initials.textContent = authorNameText
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toLocaleUpperCase("tr-TR") || "Y";
    avatar.append(initials);
    if (comment.authorPhotoUrl) {
      const image = document.createElement("img");
      image.className = "avatar-image";
      image.src = comment.authorPhotoUrl;
      image.alt = "";
      avatar.append(image);
      initials.hidden = true;
    }

    const authorIdentity = document.createElement("div");
    authorIdentity.className = "post-comment-author";
    const author = document.createElement(comment.authorId ? "a" : "strong");
    if (comment.authorId) {
      author.className = "profile-name-link";
      author.href = `profile.html?uid=${encodeURIComponent(comment.authorId)}`;
    }
    author.textContent = authorNameText;
    authorIdentity.append(author);
    if (comment.authorId) {
      const username = document.createElement("small");
      username.className = "post-comment-username";
      username.textContent = comment.authorUsername
        ? `@${comment.authorUsername}`
        : "Kullanıcı adı yükleniyor...";
      authorIdentity.append(username);
      getPublicUsername(comment.authorId).then((publicUsername) => {
        if (!username.isConnected) return;
        username.textContent =
          `@${comment.authorUsername || publicUsername || `surucu_${comment.authorId.slice(0, 8)}`}`;
      });
    }
    identity.append(avatar, authorIdentity);
    const date = document.createElement("small");
    date.textContent = formatPostDate(comment.createdAt);
    const body = document.createElement("p");
    body.textContent = comment.body || "";
    details.append(identity, date, body);
    entry.append(details);

    if (comment.authorId === currentUser?.uid || canModeratePosts) {
      const deleteButton = document.createElement("button");
      deleteButton.className = "post-action post-comment-delete";
      deleteButton.type = "button";
      deleteButton.dataset.deletePostComment = commentDocument.id;
      deleteButton.dataset.postId = postId;
      deleteButton.textContent = "Sil";
      entry.append(deleteButton);
    }
    fragment.append(entry);
  });

  if (commentDocuments.length === 50) {
    const limitMessage = document.createElement("p");
    limitMessage.className = "post-comments-limit";
    limitMessage.textContent = "Son 50 yorum gösteriliyor.";
    fragment.append(limitMessage);
  }
  commentsList.replaceChildren(fragment);
}

async function loadPostComments(postId, card) {
  const comments = collection(db, "posts", postId, "comments");
  const status = card.querySelector("[data-post-interaction-status]");
  const commentsList = card.querySelector("[data-post-comment-list]");
  commentsList.textContent = "Yorumlar yükleniyor...";
  setPostInteractionStatus(card, "Yorumlar yükleniyor.", "info");

  try {
    const snapshot = await getDocs(query(comments, orderBy("createdAt", "desc"), limit(50)));
    if (!card.isConnected) {
      return false;
    }
    renderPostComments(postId, card, snapshot.docs);
    card.querySelector("[data-post-comments-panel]").dataset.loaded = "true";
    status.hidden = true;
    try {
      const count = await getCountFromServer(comments);
      if (card.isConnected) {
        card.querySelector("[data-comment-count]").textContent = String(count.data().count);
      }
    } catch (countError) {
      console.error("Firebase post comment count error:", countError);
      if (card.isConnected) {
        setPostInteractionStatus(card, "Yorumlar yüklendi; yorum sayısı yenilenemedi.", "error");
      }
    }
    return true;
  } catch (error) {
    console.error("Firebase post comments load error:", error);
    if (card.isConnected) {
      commentsList.replaceChildren();
      setPostInteractionStatus(
        card,
        error?.code === "permission-denied"
          ? "Yorumları okumak için firestore.rules etkileşim kurallarını yayımla."
          : "Yorumlar yüklenemedi. Bağlantını kontrol edip tekrar dene.",
        "error",
      );
    }
    return false;
  }
}

async function deletePostInteractionData(postId) {
  for (const subcollectionName of ["likes", "comments"]) {
    const subcollection = collection(db, "posts", postId, subcollectionName);
    while (true) {
      const snapshot = await getDocs(query(subcollection, limit(450)));
      if (snapshot.empty) {
        break;
      }
      const batch = writeBatch(db);
      snapshot.docs.forEach((item) => batch.delete(item.ref));
      await batch.commit();
      if (snapshot.size < 450) {
        break;
      }
    }
  }
}

async function togglePostLike(button) {
  if (!currentUser) {
    showToast("Gönderileri beğenmek için oturum açmalısın.");
    return;
  }
  const postId = button.dataset.postLike;
  const card = button.closest(".shared-post-card");
  const likeReference = doc(db, "posts", postId, "likes", currentUser.uid);
  button.disabled = true;

  try {
    const isLiked = await runTransaction(db, async (transaction) => {
      const likeSnapshot = await transaction.get(likeReference);
      if (likeSnapshot.exists()) {
        transaction.delete(likeReference);
        return false;
      }
      transaction.set(likeReference, {
        userId: currentUser.uid,
        postOwnerId: card.dataset.postAuthorId,
        createdAt: serverTimestamp(),
      });
      return true;
    });
    button.setAttribute("aria-pressed", String(isLiked));
    button.textContent = isLiked ? "Beğenildi" : "Beğen";
    try {
      const count = await getCountFromServer(collection(db, "posts", postId, "likes"));
      if (card.isConnected) {
        card.querySelector("[data-like-count]").textContent = String(count.data().count);
      }
    } catch (countError) {
      console.error("Firebase post like count error:", countError);
      setPostInteractionStatus(card, "Beğeni kaydedildi; beğeni sayısı yenilenemedi.", "error");
    }
  } catch (error) {
    console.error("Firebase post like error:", error);
    setPostInteractionStatus(card, getPostInteractionErrorMessage(error, "Beğeni"), "error");
  } finally {
    if (button.isConnected) {
      button.disabled = false;
    }
  }
}

function createSharedPost(item) {
  const post = item.data();
  const isGarageShare = post.postType === "garage";
  const card = document.createElement("article");
  card.className = "post-card shared-post-card";
  card.dataset.type = isGarageShare ? "bike" : "story";
  card.dataset.postAuthorId = post.authorId;
  card.dataset.search = [
    post.authorName || "",
    post.caption || "",
    post.mediaType || "",
  ].join(" ").toLocaleLowerCase("tr-TR");

  const header = document.createElement("div");
  header.className = "post-header";
  const avatar = document.createElement("span");
  avatar.className = "avatar avatar-cool";
  const authorName = post.authorName || "Yoldaş sürücüsü";
  avatar.textContent = authorName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR");
  if (post.authorPhotoUrl) {
    const image = document.createElement("img");
    image.className = "avatar-image";
    image.src = post.authorPhotoUrl;
    image.alt = "";
    avatar.append(image);
  }

  const author = document.createElement("div");
  author.className = "post-author";
  const name = document.createElement(post.authorId ? "a" : "strong");
  if (post.authorId) {
    name.className = "profile-name-link";
    name.href = `profile.html?uid=${encodeURIComponent(post.authorId)}`;
  }
  name.textContent = authorName;
  const meta = document.createElement("small");
  meta.textContent = post.postType === "garage"
    ? `${formatPostDate(post.createdAt)} · Garajından paylaşım`
    : `${formatPostDate(post.createdAt)} · Topluluk paylaşımı`;
  author.append(name);
  if (post.authorId) {
    const username = document.createElement("small");
    username.className = "post-username";
    username.textContent = post.authorUsername ? `@${post.authorUsername}` : "Kullanıcı adı yükleniyor...";
    author.append(username);
    getPublicUsername(post.authorId).then((publicUsername) => {
      if (!username.isConnected) return;
      username.textContent = `@${post.authorUsername || publicUsername || `surucu_${post.authorId.slice(0, 8)}`}`;
    });
  }
  author.append(meta);

  const label = document.createElement("span");
  label.className = `post-type-label${isGarageShare ? " post-type-bike" : ""}`;
  const marker = document.createElement("span");
  label.append(marker, document.createTextNode(isGarageShare ? " GARAJINDAN" : " PAYLAŞIM"));
  header.append(avatar, author, label);
  card.append(header);

  if (post.caption) {
    const copy = document.createElement("div");
    copy.className = "post-copy";
    const text = document.createElement("p");
    text.textContent = post.caption;
    copy.append(text);
    card.append(copy);
  }

  if (post.mediaPath && (post.mediaType === "image" || post.mediaType === "video")) {
    const media = document.createElement("div");
    media.className = "shared-post-media";
    const loading = document.createElement("p");
    loading.className = "shared-post-media-status";
    loading.textContent = "Medya yükleniyor...";
    media.append(loading);
    card.append(media);
    loadSharedPostMedia(post, media);
  }

  card.append(createPostInteractions(item.id));
  void loadPostInteractionSummary(item.id, card);

  if (post.authorId === currentUser?.uid || canModeratePosts) {
    const footer = document.createElement("div");
    footer.className = "post-footer";
    const deleteButton = document.createElement("button");
    deleteButton.className = "post-action post-delete-action";
    deleteButton.type = "button";
    deleteButton.dataset.deletePost = item.id;
    deleteButton.textContent = "Paylaşımı sil";
    footer.append(deleteButton);
    card.append(footer);
  }

  return card;
}

function createSharedRoute(item) {
  const route = item.data();
  const card = document.createElement("article");
  card.className = "post-card shared-post-card shared-route-card";
  card.dataset.type = "route";
  card.dataset.search = [
    route.authorName || "",
    route.title || "",
    route.start || "",
    route.destination || "",
  ].join(" ").toLocaleLowerCase("tr-TR");

  const header = document.createElement("div");
  header.className = "post-header";
  const avatar = document.createElement("span");
  avatar.className = "avatar avatar-warm";
  const authorName = route.authorName || "Yoldaş sürücüsü";
  avatar.textContent = authorName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR");
  const author = document.createElement("div");
  author.className = "post-author";
  const name = document.createElement(route.ownerId ? "a" : "strong");
  if (route.ownerId) {
    name.className = "profile-name-link";
    name.href = `profile.html?uid=${encodeURIComponent(route.ownerId)}`;
  }
  name.textContent = authorName;
  const meta = document.createElement("small");
  meta.textContent = `${formatPostDate(route.createdAt)} · Rota paylaşımı`;
  author.append(name, meta);
  const label = document.createElement("span");
  label.className = "post-type-label";
  const marker = document.createElement("span");
  label.append(marker, document.createTextNode(" ROTA PAYLAŞIMI"));
  header.append(avatar, author, label);

  const title = document.createElement("h3");
  title.className = "shared-route-title";
  title.textContent = route.title || "İsimsiz rota";
  const locations = document.createElement("p");
  locations.className = "shared-route-locations";
  locations.textContent = `${route.start || "Başlangıç belirtilmedi"} → ${route.destination || "Varış belirtilmedi"}`;
  const details = document.createElement("p");
  details.className = "shared-route-details";
  const distanceKm = Number(route.distanceKm || 0);
  const durationMinutes = Number(route.durationMinutes || 0);
  const savedAverageSpeed = Number(route.averageSpeedKmh);
  const averageSpeedKmh = Number.isFinite(savedAverageSpeed) && savedAverageSpeed > 0
    ? savedAverageSpeed
    : durationMinutes > 0
      ? Math.round((distanceKm * 60 / durationMinutes) * 10) / 10
      : null;
  const averageSpeedText = averageSpeedKmh == null
    ? ""
    : ` · Ort. ${averageSpeedKmh.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km/sa`;
  details.textContent = `${distanceKm.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km · ${durationMinutes} dk${averageSpeedText} · ${route.difficulty || "Orta"}`;

  const footer = document.createElement("div");
  footer.className = "post-footer";
  const openLink = document.createElement("a");
  openLink.className = "post-action shared-route-open";
  openLink.href = `routes.html#route-${encodeURIComponent(item.id)}`;
  openLink.textContent = "Rotayı aç";
  footer.append(openLink);
  if (route.ownerId === currentUser?.uid && route.status === "planned") {
    const editLink = document.createElement("a");
    editLink.className = "post-action";
    editLink.href = `my-routes.html?edit=${encodeURIComponent(item.id)}`;
    editLink.textContent = "Rotayı düzenle";
    footer.append(editLink);
  }
  if (route.ownerId === currentUser?.uid || canModeratePosts) {
    const deleteButton = document.createElement("button");
    deleteButton.className = "post-action post-delete-action";
    deleteButton.type = "button";
    deleteButton.dataset.deleteRoute = item.id;
    deleteButton.textContent = "Rotayı sil";
    footer.append(deleteButton);
  }

  card.append(header, title, locations, details, footer);
  return card;
}

function listenForSharedPosts() {
  const sharedPostsQuery = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc"),
    limit(30),
  );
  onSnapshot(
    sharedPostsQuery,
    (snapshot) => {
      sharedPosts = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      sharedFeedPosts.replaceChildren(...snapshot.docs.map(createSharedPost));
      updateFeed();
    },
    (error) => {
      console.error("Firebase shared posts listener error:", error);
      showToast(
        error?.code === "permission-denied"
          ? "Paylaşımları görüntüleme izni yok. firestore.rules dosyasını yayımla."
          : "Topluluk paylaşımları yüklenemedi. Firebase ayarlarını kontrol et.",
      );
    },
  );
}

function listenForSharedRoutes() {
  const sharedRoutesQuery = query(
    collection(db, "routes"),
    where("isPublic", "==", true),
    limit(50),
  );
  onSnapshot(
    sharedRoutesQuery,
    (snapshot) => {
      sharedRoutes = [...snapshot.docs].sort(
        (a, b) => (b.data().createdAt?.toMillis?.() || 0) - (a.data().createdAt?.toMillis?.() || 0),
      );
      sharedRoutePosts.replaceChildren(...sharedRoutes.map(createSharedRoute));
      updateFeed();
    },
    (error) => {
      console.error("Firebase shared routes listener error:", error);
      showToast(error?.code === "permission-denied"
        ? "Rota paylaşımlarını görüntüleme izni yok. firestore.rules dosyasını kontrol et."
        : "Rota paylaşımları yüklenemedi. Firebase bağlantısını kontrol et.");
    },
  );
}

sharedFeedPosts.addEventListener("click", async (event) => {
  const likeButton = event.target.closest("[data-post-like]");
  if (likeButton) {
    if (!likeButton.disabled) {
      await togglePostLike(likeButton);
    }
    return;
  }

  const commentsButton = event.target.closest("[data-toggle-post-comments]");
  if (commentsButton) {
    const card = commentsButton.closest(".shared-post-card");
    const commentsPanel = card.querySelector("[data-post-comments-panel]");
    commentsPanel.hidden = !commentsPanel.hidden;
    commentsButton.setAttribute("aria-expanded", String(!commentsPanel.hidden));
    commentsButton.textContent = commentsPanel.hidden ? "Yorum yap" : "Yorumları gizle";
    if (!commentsPanel.hidden) {
      await loadPostComments(commentsButton.dataset.togglePostComments, card);
    }
    return;
  }

  const deleteCommentButton = event.target.closest("[data-delete-post-comment]");
  if (deleteCommentButton) {
    if (!currentUser || deleteCommentButton.disabled
      || !window.confirm("Bu yorumu silmek istiyor musun?")) {
      return;
    }
    const postId = deleteCommentButton.dataset.postId;
    const card = deleteCommentButton.closest(".shared-post-card");
    deleteCommentButton.disabled = true;
    try {
      await deleteDoc(doc(
        db,
        "posts",
        postId,
        "comments",
        deleteCommentButton.dataset.deletePostComment,
      ));
      const commentsLoaded = await loadPostComments(postId, card);
      setPostInteractionStatus(
        card,
        commentsLoaded
          ? "Yorum silindi."
          : "Yorum silindi ancak yorum listesi yenilenemedi.",
        commentsLoaded ? "success" : "error",
      );
    } catch (error) {
      console.error("Firebase post comment deletion error:", error);
      setPostInteractionStatus(card, getPostInteractionErrorMessage(error, "Yorum silme"), "error");
      deleteCommentButton.disabled = false;
    }
    return;
  }

  const deleteButton = event.target.closest("[data-delete-post]");
  if (!deleteButton || !currentUser || deleteButton.disabled) {
    return;
  }
  const post = sharedPosts.find((item) => item.id === deleteButton.dataset.deletePost);
  if (!post
    || (post.authorId !== currentUser.uid && !canModeratePosts)
    || !window.confirm("Bu gönderiyi silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "posts", post.id));
    let cleanupWarning = "";
    try {
      await deletePostInteractionData(post.id);
    } catch (cleanupError) {
      console.error("Firebase deleted post interactions cleanup error:", cleanupError);
      cleanupWarning = "beğeni ve yorum verileri temizlenemedi.";
    }
    if (post.mediaPath) {
      try {
        await deleteObject(ref(storage, post.mediaPath));
      } catch (cleanupError) {
        if (cleanupError?.code !== "storage/object-not-found") {
          console.error("Firebase deleted post media cleanup error:", cleanupError);
          cleanupWarning = cleanupWarning
            ? `${cleanupWarning} Medya dosyası da temizlenemedi.`
            : "medya dosyası temizlenemedi. Storage kurallarını kontrol et.";
        }
      }
    }
    showToast(cleanupWarning
      ? `Gönderi silindi; ${cleanupWarning}`
      : "Gönderi silindi.");
  } catch (error) {
    console.error("Firebase post deletion error:", error);
    const message = error?.code === "permission-denied"
      ? "Silme izni reddedildi. Oturumu yenile; yönetici e-postasının doğrulandığını ve firestore.rules dosyasının bu projede yayımlandığını kontrol et."
      : `Gönderi silinemedi (${error?.code || "bilinmeyen hata"}). Firebase bağlantısını ve kuralları kontrol et.`;
    showToast(message);
    deleteButton.disabled = false;
  }
});

sharedFeedPosts.addEventListener("submit", async (event) => {
  const form = event.target.closest("[data-post-comment-form]");
  if (!form) {
    return;
  }
  event.preventDefault();
  if (!currentUser) {
    showToast("Yorum yapmak için oturum açmalısın.");
    return;
  }

  const postId = form.dataset.postCommentForm;
  const card = form.closest(".shared-post-card");
  const body = form.querySelector('textarea[name="body"]').value.trim();
  const authorName = (
    currentUser.displayName
    || currentUser.email?.split("@")[0]
    || "Yoldaş sürücüsü"
  ).trim().slice(0, 80) || "Yoldaş sürücüsü";
  if (!body || body.length > 500) {
    setPostInteractionStatus(card, "Yorum 1-500 karakter arasında olmalı.", "error");
    return;
  }

  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  setPostInteractionStatus(card, "Yorum gönderiliyor...", "info");
  try {
    await setDoc(doc(collection(db, "posts", postId, "comments")), {
      authorId: currentUser.uid,
      postOwnerId: card.dataset.postAuthorId,
      authorName,
      authorPhotoUrl: (currentUser.photoURL || "").slice(0, 2048),
      body,
      createdAt: serverTimestamp(),
    });
    form.reset();
    const commentsLoaded = await loadPostComments(postId, card);
    setPostInteractionStatus(
      card,
      commentsLoaded
        ? "Yorum eklendi."
        : "Yorum eklendi ancak yorum listesi yenilenemedi.",
      commentsLoaded ? "success" : "error",
    );
  } catch (error) {
    console.error("Firebase post comment creation error:", error);
    setPostInteractionStatus(card, getPostInteractionErrorMessage(error, "Yorum gönderme"), "error");
  } finally {
    if (submitButton.isConnected) {
      submitButton.disabled = false;
    }
  }
});

sharedRoutePosts.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest("[data-delete-route]");
  if (!deleteButton || !currentUser || deleteButton.disabled) {
    return;
  }
  const route = sharedRoutes.find((item) => item.id === deleteButton.dataset.deleteRoute);
  if (!route
    || (route.data().ownerId !== currentUser.uid && !canModeratePosts)
    || !window.confirm("Bu rota paylaşımını tamamen silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "routes", route.id));
    showToast("Rota paylaşımı silindi.");
  } catch (error) {
    console.error("Firebase route share deletion error:", error);
    const message = error?.code === "permission-denied"
      ? "Rota silinemedi; bu işlem için rota sahibi veya yönetici yetkisi gerekiyor."
      : `Rota silinemedi (${error?.code || "bilinmeyen hata"}). Firebase kurallarını kontrol et.`;
    showToast(message);
    deleteButton.disabled = false;
  }
});

function getMediaValidationError(file) {
  const videoTypes = ["video/mp4", "video/webm"];
  const maxVideoSize = 50 * 1024 * 1024;

  if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
    return file.size <= MAX_SOURCE_IMAGE_SIZE
      ? ""
      : "Kaynak fotoğraf 50 MB sınırını aşıyor.";
  }
  if (videoTypes.includes(file.type) && file.size <= maxVideoSize) {
    return "";
  }
  if (videoTypes.includes(file.type)) {
    return "Video 50 MB sınırını aşmamalı.";
  }
  return "Tarayıcının açabildiği bir fotoğraf veya MP4/WebM video seç.";
}

function setPostMessage(text, state = "error") {
  postMessage.textContent = text;
  postMessage.dataset.state = state;
}

function clearPostPreview() {
  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = undefined;
  }
  postMediaPreview.replaceChildren();
  postMediaPreview.hidden = true;
  postSelectedFile.textContent = "Henüz dosya seçilmedi";
}

function previewSelectedMedia() {
  clearPostPreview();
  const file = postMediaInput.files?.[0];
  if (!file) {
    setPostMessage("");
    return;
  }

  const validationError = getMediaValidationError(file);
  if (validationError) {
    postMediaInput.value = "";
    setPostMessage(validationError);
    return;
  }

  postSelectedFile.textContent = file.type.startsWith("image/")
    ? `${file.name} · JPEG'e dönüştürülecek`
    : file.name;
  previewObjectUrl = URL.createObjectURL(file);
  const preview = document.createElement(file.type.startsWith("video/") ? "video" : "img");
  preview.src = previewObjectUrl;
  if (preview instanceof HTMLVideoElement) {
    preview.controls = true;
    preview.playsInline = true;
  } else {
    preview.alt = "Paylaşım önizlemesi";
  }
  postMediaPreview.replaceChildren(preview);
  postMediaPreview.hidden = false;
  setPostMessage("");
}

function getPostErrorMessage(error) {
  if (error?.code?.startsWith("image-conversion/")) {
    return error.message;
  }
  if (error?.code === "storage/unauthorized") {
    return "Firebase Storage yüklemeyi reddetti. storage.rules dosyasının bu projede yayımlandığını kontrol et.";
  }
  if (error?.code?.startsWith("storage/")) {
    return `Firebase Storage yüklemesi başarısız (${error.code}). Bucket ve Storage kurallarını kontrol et.`;
  }
  if (error?.code === "permission-denied") {
    return "Firestore paylaşım izni yok. firestore.rules dosyasının bu projede yayımlandığını kontrol et.";
  }
  if (error?.code === "storage/canceled") {
    return "Medya yüklemesi iptal edildi.";
  }
  if (error?.code === "unavailable" || error?.code === "storage/retry-limit-exceeded") {
    return "Bağlantı kurulamadı. İnternet bağlantını kontrol edip tekrar dene.";
  }
  return "Paylaşım tamamlanamadı. Firebase ayarlarını kontrol edip tekrar dene.";
}

function getAuthorName(user) {
  return user.displayName?.trim()
    || user.email?.split("@")[0]
    || "Yoldaş sürücüsü";
}

async function savePost(caption, file = null) {
  const postReference = doc(collection(db, "posts"));
  let uploadedMediaRef;
  let mediaUploadCompleted = false;
  let mediaPath = null;
  let mediaType = null;
  let contentType = null;

  try {
    if (file) {
      const uploadFile = file.type.startsWith("image/")
        ? await convertImageToJpeg(file, 9 * 1024 * 1024)
        : file;
      if (file.type.startsWith("image/")) {
        setPostMessage(
          `JPEG hazır (${Math.ceil(uploadFile.size / 1024).toLocaleString("tr-TR")} KB). Firebase Storage'a yükleniyor...`,
          "info",
        );
      }
      mediaType = uploadFile.type.startsWith("image/") ? "image" : "video";
      contentType = uploadFile.type;
      mediaPath = `posts/${currentUser.uid}/${postReference.id}/media`;
      uploadedMediaRef = ref(storage, mediaPath);
      await uploadBytes(uploadedMediaRef, uploadFile, { contentType });
      mediaUploadCompleted = true;
    }

    await setDoc(postReference, {
      authorId: currentUser.uid,
      authorName: getAuthorName(currentUser).slice(0, 80),
      authorPhotoUrl: currentUser.photoURL?.length <= 2048
        ? currentUser.photoURL || null
        : null,
      caption,
      mediaPath,
      mediaType,
      contentType,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    if (mediaUploadCompleted) {
      try {
        await deleteObject(uploadedMediaRef);
      } catch (cleanupError) {
        console.error("Firebase post media cleanup error:", cleanupError);
      }
    }
    throw error;
  }
}

document.querySelector("#open-post-composer").addEventListener("click", () => {
  if (!currentUser) {
    showToast("Paylaşım yapmak için oturum açmalısın.");
    return;
  }
  postComposer.showModal();
  postCaption.focus();
});

document.querySelector("#quick-post-add-media").addEventListener("click", () => {
  if (!currentUser) {
    showToast("Paylaşım yapmak için oturum açmalısın.");
    return;
  }
  postCaption.value = quickPostCaption.value.trim();
  postComposer.showModal();
  postCaption.focus();
});

quickPostForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const caption = quickPostCaption.value.trim();
  if (!currentUser) {
    quickPostMessage.textContent = "Oturum doğrulanıyor. Biraz bekleyip tekrar dene.";
    return;
  }
  if (!caption) {
    quickPostMessage.textContent = "Gönderi metnini yaz.";
    return;
  }

  quickPostSubmitButton.disabled = true;
  quickPostMessage.dataset.state = "info";
  quickPostMessage.textContent = "Gönderi paylaşılıyor...";
  try {
    await savePost(caption);
    quickPostForm.reset();
    quickPostMessage.dataset.state = "success";
    quickPostMessage.textContent = "Gönderin topluluk akışında paylaşıldı.";
    showToast("Gönderin paylaşıldı.");
  } catch (error) {
    console.error("Firebase quick post creation error:", error);
    quickPostMessage.dataset.state = "error";
    quickPostMessage.textContent = getPostErrorMessage(error);
  } finally {
    quickPostSubmitButton.disabled = false;
  }
});

document.querySelector("#close-post-composer").addEventListener("click", () => {
  postComposer.close();
});
document.querySelector("#cancel-post").addEventListener("click", () => {
  postComposer.close();
});
postComposer.addEventListener("click", (event) => {
  if (!isSubmittingPost && event.target === postComposer) {
    postComposer.close();
  }
});
postComposer.addEventListener("cancel", (event) => {
  if (isSubmittingPost) {
    event.preventDefault();
  }
});
postComposer.addEventListener("close", () => {
  postForm.reset();
  clearPostPreview();
  setPostMessage("");
});
postMediaInput.addEventListener("change", previewSelectedMedia);

postForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const caption = postCaption.value.trim();
  const file = postMediaInput.files?.[0] ?? null;
  if (!currentUser) {
    setPostMessage("Oturum doğrulanıyor. Biraz bekleyip tekrar dene.");
    return;
  }
  if (!caption && !file) {
    setPostMessage("Bir hikâye yaz veya fotoğraf/video ekle.");
    return;
  }
  if (file) {
    const validationError = getMediaValidationError(file);
    if (validationError) {
      setPostMessage(validationError);
      return;
    }
  }

  isSubmittingPost = true;
  submitPostButton.disabled = true;
  document.querySelector("#close-post-composer").disabled = true;
  document.querySelector("#cancel-post").disabled = true;
  setPostMessage(
    file?.type.startsWith("image/")
      ? "Fotoğraf JPEG'e dönüştürülüp yükleniyor..."
      : file ? "Video yükleniyor..." : "Paylaşım gönderiliyor.",
    "info",
  );

  try {
    await savePost(caption, file);
    quickPostForm.reset();
    quickPostMessage.textContent = "";
    postComposer.close();
    showToast("Paylaşımın topluluk akışına eklendi.");
  } catch (error) {
    console.error("Firebase post creation error:", error);
    setPostMessage(getPostErrorMessage(error));
  } finally {
    isSubmittingPost = false;
    submitPostButton.disabled = false;
    document.querySelector("#close-post-composer").disabled = false;
    document.querySelector("#cancel-post").disabled = false;
  }
});

onAuthStateChanged(
  auth,
  async (user) => {
    if (!user) {
      window.location.replace("login.html");
      return;
    }

    currentUser = user;
    setUserDetails(user);
    syncPublicProfile(user).catch((error) => {
      console.error("Firebase public profile sync error:", error);
    });
    initAccountMenu(user);
    initProfileMenu(user);
    body.classList.remove("auth-pending");
    try {
      canModeratePosts = await isAdminUser(user, true);
    } catch (error) {
      console.error("Firebase feed moderation authorization error:", error);
      canModeratePosts = false;
    }
    listenForSharedPosts();
    listenForSharedRoutes();
    listenForFeaturedRoute();
    listenForRightRailPopularDrivers();
    listenForRightRailCommunities(user);
    listenForRightRailGarage(user);
    listenForRightRailRoutes(user);
  },
  (error) => {
    console.error("Firebase Authentication state error:", error);
    document.querySelector("#auth-loading").textContent =
      "Oturum doğrulanamadı. Sayfayı yenileyip tekrar dene.";
  },
);

document.querySelectorAll(".feed-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".feed-tab").forEach((item) => {
      const selected = item === tab;
      item.classList.toggle("selected", selected);
      item.setAttribute("aria-selected", String(selected));
    });
    updateFeed();
  });
});

feedSearch.addEventListener("input", updateFeed);

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k") {
    event.preventDefault();
    feedSearch.focus();
  }
});

document.querySelectorAll("[data-demo-action]").forEach((button) => {
  button.addEventListener("click", () => {
    showToast(`${button.dataset.demoAction} özelliği sonraki geliştirme aşamasında eklenecek.`);
  });
});

document.querySelector("#refresh-feed").addEventListener("click", () => {
  feedSearch.value = "";
  document.querySelector('[data-filter="all"]').click();
  showToast("Örnek akış yenilendi.");
});

async function handleSignOut() {
  signoutButtons.forEach((button) => {
    button.disabled = true;
  });

  try {
    await signOut(auth);
  } catch (error) {
    console.error("Firebase sign-out error:", error);
    showToast("Çıkış yapılamadı. Lütfen tekrar dene.");
    signoutButtons.forEach((button) => {
      button.disabled = false;
    });
  }
}

signoutButtons.forEach((button) => {
  button.addEventListener("click", handleSignOut);
});
