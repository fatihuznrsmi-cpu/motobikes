import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import {
  deleteObject,
  getStorage,
  ref,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import { app } from "./firebase.js";
import {
  initDashboardShell,
  isAdminUser,
  showToast,
} from "./dashboard-shell.js";

const db = getFirestore(app);
const storage = getStorage(app);
const status = document.querySelector("#admin-status");
const adminContent = document.querySelector("#admin-content");
const modelForm = document.querySelector("#model-form");
const modelFormTitle = document.querySelector("#model-form-title");
const modelSaveButton = document.querySelector("#save-model");
const modelCancelButton = document.querySelector("#cancel-model-edit");
const modelMessage = document.querySelector("#model-message");
const modelList = document.querySelector("#admin-model-list");
const modelListMessage = document.querySelector("#model-list-message");
const communityForm = document.querySelector("#community-form");
const communityFormTitle = document.querySelector("#community-form-title");
const communitySaveButton = document.querySelector("#save-community");
const communityCancelButton = document.querySelector("#cancel-community-edit");
const communityMessage = document.querySelector("#community-message");
const communityList = document.querySelector("#admin-community-list");
const communityListMessage = document.querySelector("#community-list-message");
const postList = document.querySelector("#admin-post-list");
const postListMessage = document.querySelector("#post-list-message");
const routeList = document.querySelector("#admin-route-list");
const routeListMessage = document.querySelector("#route-list-message");

let isAdmin = false;
let editingModelId = null;
let editingCommunityId = null;
let motorcycleModels = [];
let communities = [];
let sharedPosts = [];
let sharedRoutes = [];

function setMessage(element, text, state = "error") {
  element.textContent = text;
  element.dataset.state = state;
}

function getFirestoreErrorMessage(error) {
  if (error?.code === "permission-denied") {
    return "İşlem izni yok. Yönetici e-postanı doğrula ve güncel firestore.rules kurallarını yayımla.";
  }
  if (error?.code === "unavailable") {
    return "Firestore'a bağlanılamadı. İnternet bağlantını kontrol et.";
  }

  console.error("Firebase admin Firestore error:", error);
  return "İşlem tamamlanamadı. Firebase Firestore ayarlarını kontrol et.";
}

function setModelEditState(model = null) {
  editingModelId = model?.id ?? null;
  modelFormTitle.textContent = model ? "Motosiklet modelini düzenle" : "Motosiklet modeli ekle";
  modelSaveButton.textContent = model ? "Değişiklikleri kaydet" : "Modeli kaydet";
  modelCancelButton.hidden = !model;

  if (model) {
    modelForm.elements.brand.value = model.brand;
    modelForm.elements.model.value = model.model;
    modelForm.elements.category.value = model.category;
    modelForm.elements.year.value = model.year;
    modelForm.elements.displacementCc.value = model.displacementCc ?? "";
    modelForm.elements.horsepower.value = model.horsepower ?? "";
    modelForm.elements.description.value = model.description;
  } else {
    modelForm.reset();
  }
}

function setCommunityEditState(community = null) {
  editingCommunityId = community?.id ?? null;
  communityFormTitle.textContent = community ? "Topluluğu düzenle" : "Topluluk oluştur";
  communitySaveButton.textContent = community ? "Değişiklikleri kaydet" : "Topluluğu kaydet";
  communityCancelButton.hidden = !community;

  if (community) {
    communityForm.elements.name.value = community.name;
    communityForm.elements.category.value = community.category;
    communityForm.elements.description.value = community.description;
  } else {
    communityForm.reset();
  }
}

function createRecordRow({ title, subtitle, description, id, type }) {
  const row = document.createElement("article");
  row.className = "admin-record";

  const copy = document.createElement("div");
  copy.className = "admin-record-copy";

  const heading = document.createElement("strong");
  heading.textContent = title;
  const details = document.createElement("p");
  details.textContent = subtitle;
  const summary = document.createElement("p");
  summary.className = "admin-record-description";
  summary.textContent = description;
  copy.append(heading, details, summary);

  const actions = document.createElement("div");
  actions.className = "admin-record-actions";
  const editButton = document.createElement("button");
  editButton.className = "page-button page-button-secondary";
  editButton.type = "button";
  editButton.dataset[`edit${type}`] = id;
  editButton.textContent = "Düzenle";
  const deleteButton = document.createElement("button");
  deleteButton.className = "remove-bike";
  deleteButton.type = "button";
  deleteButton.dataset[`delete${type}`] = id;
  deleteButton.textContent = "Sil";
  actions.append(editButton, deleteButton);
  row.append(copy, actions);
  return row;
}

function renderMotorcycleModels() {
  document.querySelector("#admin-model-count").textContent = String(motorcycleModels.length);
  document.querySelector("#model-list-count").textContent = `${motorcycleModels.length} kayıt`;
  modelList.replaceChildren(
    ...motorcycleModels.map((model) => createRecordRow({
      title: `${model.brand} ${model.model}`,
      subtitle: `${model.category} · ${model.year}`,
      description: [
        Number.isInteger(model.displacementCc) ? `${model.displacementCc} cc` : "",
        Number.isInteger(model.horsepower) ? `${model.horsepower} hp` : "",
        model.description,
      ].filter(Boolean).join(" · "),
      id: model.id,
      type: "Model",
    })),
  );
  if (motorcycleModels.length === 0) {
    const empty = document.createElement("p");
    empty.className = "admin-list-empty";
    empty.textContent = "Henüz katalog modeli eklenmemiş.";
    modelList.append(empty);
  }
}

function renderCommunities() {
  document.querySelector("#admin-community-count").textContent = String(communities.length);
  document.querySelector("#community-list-count").textContent = `${communities.length} kayıt`;
  communityList.replaceChildren(
    ...communities.map((community) => createRecordRow({
      title: community.name,
      subtitle: community.category,
      description: community.description,
      id: community.id,
      type: "Community",
    })),
  );
  if (communities.length === 0) {
    const empty = document.createElement("p");
    empty.className = "admin-list-empty";
    empty.textContent = "Henüz topluluk oluşturulmamış.";
    communityList.append(empty);
  }
}

function formatModerationDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") {
    return "Tarih bilgisi yok";
  }
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp.toDate());
}

function createModerationRow({ title, subtitle, description, id, type }) {
  const row = document.createElement("article");
  row.className = "admin-record";
  const copy = document.createElement("div");
  copy.className = "admin-record-copy";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const details = document.createElement("p");
  details.textContent = subtitle;
  const summary = document.createElement("p");
  summary.className = "admin-record-description";
  summary.textContent = description;
  copy.append(heading, details, summary);

  const actions = document.createElement("div");
  actions.className = "admin-record-actions";
  const deleteButton = document.createElement("button");
  deleteButton.className = "remove-bike";
  deleteButton.type = "button";
  deleteButton.dataset[`delete${type}`] = id;
  deleteButton.textContent = "Paylaşımı sil";
  actions.append(deleteButton);
  row.append(copy, actions);
  return row;
}

function renderSharedPosts() {
  document.querySelector("#admin-post-count").textContent = String(sharedPosts.length);
  document.querySelector("#post-list-count").textContent = `${sharedPosts.length} paylaşım`;
  postList.replaceChildren(
    ...sharedPosts.map(({ id, ...post }) => createModerationRow({
      title: post.caption?.trim().slice(0, 100)
        || (post.mediaType === "video" ? "Video paylaşımı" : "Fotoğraf paylaşımı"),
      subtitle: `${post.authorName || "Yoldaş sürücüsü"} · ${formatModerationDate(post.createdAt)}`,
      description: post.postType === "garage"
        ? "Garaj paylaşımı"
        : post.mediaPath
          ? `${post.mediaType === "video" ? "Video" : "Fotoğraf"} ekli`
          : "Yazılı hikâye",
      id,
      type: "Post",
    })),
  );
  if (sharedPosts.length === 0) {
    const empty = document.createElement("p");
    empty.className = "admin-list-empty";
    empty.textContent = "Henüz paylaşım yok.";
    postList.append(empty);
  }
}

function renderSharedRoutes() {
  document.querySelector("#admin-route-count").textContent = String(sharedRoutes.length);
  document.querySelector("#route-list-count").textContent = `${sharedRoutes.length} rota`;
  routeList.replaceChildren(
    ...sharedRoutes.map(({ id, ...route }) => createModerationRow({
      title: route.title || "İsimsiz rota",
      subtitle: `${route.authorName || "Yoldaş sürücüsü"} · ${route.start || "?"} → ${route.destination || "?"}`,
      description: `${route.distanceKm ?? "?"} km · ${route.status === "completed" ? "Tamamlandı" : "Planlandı"} · ${formatModerationDate(route.createdAt)}`,
      id,
      type: "Route",
    })),
  );
  if (sharedRoutes.length === 0) {
    const empty = document.createElement("p");
    empty.className = "admin-list-empty";
    empty.textContent = "Henüz paylaşılan rota yok.";
    routeList.append(empty);
  }
}

function startAdminData() {
  onSnapshot(
    collection(db, "motorcycleModels"),
    (snapshot) => {
      motorcycleModels = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      renderMotorcycleModels();
    },
    (error) => {
      console.error("Firebase motorcycle model listener error:", error);
      setMessage(modelListMessage, getFirestoreErrorMessage(error));
    },
  );

  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      communities = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      renderCommunities();
    },
    (error) => {
      console.error("Firebase community listener error:", error);
      setMessage(communityListMessage, getFirestoreErrorMessage(error));
    },
  );

  onSnapshot(
    query(
      collection(db, "posts"),
      orderBy("createdAt", "desc"),
      limit(100),
    ),
    (snapshot) => {
      sharedPosts = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      renderSharedPosts();
    },
    (error) => {
      console.error("Firebase shared post moderation listener error:", error);
      setMessage(postListMessage, getFirestoreErrorMessage(error));
    },
  );

  onSnapshot(
    query(
      collection(db, "routes"),
      where("isPublic", "==", true),
      limit(100),
    ),
    (snapshot) => {
      sharedRoutes = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      renderSharedRoutes();
    },
    (error) => {
      console.error("Firebase route moderation listener error:", error);
      setMessage(routeListMessage, getFirestoreErrorMessage(error));
    },
  );
}

initDashboardShell("admin", async (user) => {
  try {
    isAdmin = await isAdminUser(user, true);
    if (!isAdmin) {
      status.textContent = "Bu sayfaya erişim iznin yok. Hesabın için yönetici yetkisi tanımlanmalı.";
      status.classList.add("access-denied");
      return;
    }

    status.hidden = true;
    adminContent.hidden = false;
    startAdminData();
  } catch (error) {
    console.error("Firebase admin page authorization error:", error);
    status.textContent = "Yönetici yetkisi doğrulanamadı. Bağlantını kontrol edip tekrar dene.";
    status.classList.add("access-denied");
  }
});

modelForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isAdmin) {
    setMessage(modelMessage, "Yönetici erişimi doğrulanmadı.");
    return;
  }

  const values = new FormData(modelForm);
  const displacementText = String(values.get("displacementCc")).trim();
  const horsepowerText = String(values.get("horsepower")).trim();
  const model = {
    brand: String(values.get("brand")).trim(),
    model: String(values.get("model")).trim(),
    category: String(values.get("category")).trim(),
    year: Number(values.get("year")),
    displacementCc: displacementText ? Number(displacementText) : null,
    horsepower: horsepowerText ? Number(horsepowerText) : null,
    description: String(values.get("description")).trim(),
  };

  const wasEditing = Boolean(editingModelId);
  modelSaveButton.disabled = true;
  setMessage(modelMessage, "");
  try {
    if (editingModelId) {
      await updateDoc(doc(db, "motorcycleModels", editingModelId), model);
    } else {
      await addDoc(collection(db, "motorcycleModels"), model);
    }
    setModelEditState();
    setMessage(modelMessage, wasEditing ? "Model güncellendi." : "Model kataloğa eklendi.", "success");
    showToast(wasEditing ? "Model güncellendi." : "Model eklendi.");
  } catch (error) {
    setMessage(modelMessage, getFirestoreErrorMessage(error));
  } finally {
    modelSaveButton.disabled = false;
  }
});

communityForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!isAdmin) {
    setMessage(communityMessage, "Yönetici erişimi doğrulanmadı.");
    return;
  }

  const values = new FormData(communityForm);
  const community = {
    name: String(values.get("name")).trim(),
    category: String(values.get("category")).trim(),
    description: String(values.get("description")).trim(),
  };

  communitySaveButton.disabled = true;
  setMessage(communityMessage, "");
  const wasEditing = Boolean(editingCommunityId);
  try {
    if (editingCommunityId) {
      await updateDoc(doc(db, "communities", editingCommunityId), community);
    } else {
      await addDoc(collection(db, "communities"), community);
    }
    setCommunityEditState();
    setMessage(communityMessage, wasEditing ? "Topluluk güncellendi." : "Topluluk oluşturuldu.", "success");
    showToast(wasEditing ? "Topluluk güncellendi." : "Topluluk oluşturuldu.");
  } catch (error) {
    setMessage(communityMessage, getFirestoreErrorMessage(error));
  } finally {
    communitySaveButton.disabled = false;
  }
});

modelCancelButton.addEventListener("click", () => {
  setModelEditState();
  setMessage(modelMessage, "");
});

communityCancelButton.addEventListener("click", () => {
  setCommunityEditState();
  setMessage(communityMessage, "");
});

modelList.addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-model]");
  if (editButton) {
    const model = motorcycleModels.find((item) => item.id === editButton.dataset.editModel);
    if (model) {
      setModelEditState(model);
      modelForm.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const deleteButton = event.target.closest("[data-delete-model]");
  if (!deleteButton || !isAdmin || !window.confirm("Bu modeli katalogdan silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "motorcycleModels", deleteButton.dataset.deleteModel));
    showToast("Model katalogdan silindi.");
  } catch (error) {
    deleteButton.disabled = false;
    setMessage(modelListMessage, getFirestoreErrorMessage(error));
  }
});

communityList.addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-community]");
  if (editButton) {
    const community = communities.find((item) => item.id === editButton.dataset.editCommunity);
    if (community) {
      setCommunityEditState(community);
      communityForm.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }

  const deleteButton = event.target.closest("[data-delete-community]");
  if (!deleteButton || !isAdmin || !window.confirm("Bu topluluğu silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "communities", deleteButton.dataset.deleteCommunity));
    showToast("Topluluk silindi.");
  } catch (error) {
    deleteButton.disabled = false;
    setMessage(communityListMessage, getFirestoreErrorMessage(error));
  }
});

postList.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest("[data-delete-post]");
  if (!deleteButton || !isAdmin) {
    return;
  }
  const postId = deleteButton.dataset.deletePost;
  const post = sharedPosts.find((item) => item.id === postId);
  if (!post || !window.confirm("Bu kullanıcı paylaşımını silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "posts", postId));
    if (post.mediaPath) {
      try {
        await deleteObject(ref(storage, post.mediaPath));
      } catch (cleanupError) {
        if (cleanupError?.code !== "storage/object-not-found") {
          console.error("Firebase moderated media cleanup error:", cleanupError);
          setMessage(
            postListMessage,
            `Gönderi silindi; medya dosyası temizlenemedi (${cleanupError?.code || "bilinmeyen hata"}). Storage kurallarını ve doğru bucket'ı kontrol et.`,
          );
          showToast("Gönderi silindi; medya dosyası temizlenemedi. Firebase Storage ayarlarını kontrol et.");
          return;
        }
      }
    }
    showToast("Paylaşım ve varsa medyası silindi.");
  } catch (error) {
    console.error("Firebase moderated post deletion error:", error);
    const message = error?.code === "permission-denied"
      ? "Silme reddedildi (permission-denied). Oturumu yenile; yönetici e-postasının doğrulandığını veya admin claim bulunduğunu ve firestore.rules dosyasının doğru projede yayımlandığını kontrol et."
      : `Gönderi silinemedi (${error?.code || "bilinmeyen hata"}). Firebase bağlantısını ve kuralları kontrol et.`;
    setMessage(postListMessage, message);
    showToast(message);
    deleteButton.disabled = false;
  }
});

routeList.addEventListener("click", async (event) => {
  const deleteButton = event.target.closest("[data-delete-route]");
  if (!deleteButton || !isAdmin) {
    return;
  }
  const routeId = deleteButton.dataset.deleteRoute;
  if (!sharedRoutes.some((item) => item.id === routeId)
    || !window.confirm("Bu herkese açık rotayı silmek istiyor musun?")) {
    return;
  }

  deleteButton.disabled = true;
  try {
    await deleteDoc(doc(db, "routes", routeId));
    showToast("Paylaşılan rota silindi.");
  } catch (error) {
    console.error("Firebase moderated route deletion error:", error);
    const message = error?.code === "permission-denied"
      ? "Silme reddedildi (permission-denied). Yönetici yetkisini doğrula ve güncel firestore.rules dosyasını Firebase'e yayımla."
      : getFirestoreErrorMessage(error);
    setMessage(routeListMessage, message);
    showToast(message);
    deleteButton.disabled = false;
  }
});
