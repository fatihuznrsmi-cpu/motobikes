import {
  onAuthStateChanged,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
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
  initAccountMenu,
  isAdminUser,
  setUserDetails,
  showToast,
} from "./dashboard-shell.js";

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

function createSharedPost(item) {
  const post = item.data();
  const isGarageShare = post.postType === "garage";
  const card = document.createElement("article");
  card.className = "post-card shared-post-card";
  card.dataset.type = isGarageShare ? "bike" : "story";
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
  const name = document.createElement("strong");
  name.textContent = authorName;
  const meta = document.createElement("small");
  meta.textContent = `${formatPostDate(post.createdAt)} · Topluluk paylaşımı`;
  author.append(name, meta);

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
  const name = document.createElement("strong");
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
  details.textContent = `${Number(route.distanceKm || 0).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} km · ${route.durationMinutes || 0} dk · ${route.difficulty || "Orta"}`;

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
    if (post.mediaPath) {
      try {
        await deleteObject(ref(storage, post.mediaPath));
      } catch (cleanupError) {
        if (cleanupError?.code !== "storage/object-not-found") {
          console.error("Firebase deleted post media cleanup error:", cleanupError);
          showToast("Gönderi silindi; medya dosyası temizlenemedi. Storage kurallarını kontrol et.");
          return;
        }
      }
    }
    showToast("Gönderi silindi.");
  } catch (error) {
    console.error("Firebase post deletion error:", error);
    const message = error?.code === "permission-denied"
      ? "Silme izni reddedildi. Oturumu yenile; yönetici e-postasının doğrulandığını ve firestore.rules dosyasının bu projede yayımlandığını kontrol et."
      : `Gönderi silinemedi (${error?.code || "bilinmeyen hata"}). Firebase bağlantısını ve kuralları kontrol et.`;
    showToast(message);
    deleteButton.disabled = false;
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
    initAccountMenu(user);
    body.classList.remove("auth-pending");
    try {
      canModeratePosts = await isAdminUser(user, true);
    } catch (error) {
      console.error("Firebase feed moderation authorization error:", error);
      canModeratePosts = false;
    }
    listenForSharedPosts();
    listenForSharedRoutes();
    onSnapshot(
      collection(db, "users", user.uid, "motorcycles"),
      (snapshot) => {
        document.querySelector("#garage-count").textContent = String(snapshot.size);
      },
      (error) => {
        console.error("Firestore home garage count listener error:", error);
        showToast("Garaj sayısı alınamadı. Firestore ayarlarını kontrol et.");
      },
    );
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

document.querySelectorAll(".like-button, .bookmark-button").forEach((button) => {
  button.addEventListener("click", () => {
    const isPressed = button.getAttribute("aria-pressed") === "true";
    button.setAttribute("aria-pressed", String(!isPressed));

    if (button.classList.contains("like-button")) {
      const count = button.querySelector(".like-count");
      count.textContent = String(Number(count.textContent) + (isPressed ? -1 : 1));
    } else {
      showToast(isPressed ? "Kaydedilenlerden çıkarıldı." : "Kaydedilenlere eklendi.");
    }
  });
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
