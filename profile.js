import {
  updateProfile,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { firebaseConfig } from "./firebase-config.js";
import {
  convertImageToJpeg,
  MAX_SOURCE_IMAGE_SIZE,
} from "./image-utils.js";
import {
  initDashboardShell,
  setUserDetails,
  showToast,
  syncPublicProfile,
} from "./dashboard-shell.js";

const profileForm = document.querySelector("#profile-form");
const displayNameInput = document.querySelector("#display-name");
const profileMessage = document.querySelector("#profile-message");
const saveProfileButton = document.querySelector("#save-profile");
const avatarInput = document.querySelector("#avatar-file");
const storage = getStorage(app, `gs://${firebaseConfig.storageBucket}`);
const db = getFirestore(app);
const MAX_AVATAR_SIZE = 4 * 1024 * 1024;

let currentUser;
let profileUserId = null;
let isFollowingProfile = false;
let followActionBusy = false;
let viewedProfileExists = true;
const publicUsernameCache = new Map();

function getPublicUsername(userId) {
  if (!userId) return Promise.resolve(null);
  if (!publicUsernameCache.has(userId)) {
    publicUsernameCache.set(userId, getDoc(doc(db, "publicProfiles", userId))
      .then((snapshot) => snapshot.exists() ? snapshot.data().username || null : null)
      .catch((error) => {
        console.error("Firebase profile post username error:", error);
        return null;
      }));
  }
  return publicUsernameCache.get(userId);
}

function showProfileMessage(text, state = "error") {
  profileMessage.textContent = text;
  profileMessage.dataset.state = state;
}

function getAvatarErrorMessage(error, stage) {
  if (error?.code?.startsWith("image-conversion/")) {
    return error.message;
  }
  if (error?.code === "storage/unauthorized") {
    return "Firebase Storage yüklemeyi reddetti. storage.rules kurallarının bu projede yayımlandığını kontrol et.";
  }
  if (error?.code === "storage/unauthenticated") {
    return "Oturum doğrulanamadı. Hesabından çıkıp tekrar giriş yaptıktan sonra yeniden dene.";
  }
  if (error?.code === "storage/bucket-not-found" || error?.code === "storage/project-not-found") {
    return "Firebase Storage bucket bulunamadı. Firebase Console'da Storage'ı etkinleştirip bucket ayarını kontrol et.";
  }
  if (error?.code === "storage/quota-exceeded") {
    return "Firebase Storage kotası dolmuş. Firebase Console'dan kullanım ve faturalandırma durumunu kontrol et.";
  }
  if (error?.code === "storage/retry-limit-exceeded" || error?.code === "storage/canceled") {
    return "Fotoğraf yüklemesi tamamlanamadı. İnternet bağlantısını kontrol edip yeniden dene.";
  }
  if (error?.code === "auth/network-request-failed") {
    return "Firebase Auth'a ulaşılamadı. İnternet bağlantını kontrol edip yeniden dene.";
  }
  if (error?.code === "auth/invalid-profile-attribute") {
    return "Firebase profil fotoğrafı URL'sini kabul etmedi. Profil fotoğrafı kaydı başarısız oldu.";
  }
  return `Fotoğraf ${stage} aşamasında başarısız oldu (${error?.code || "bilinmeyen hata"}). Firebase Console ve bağlantıyı kontrol et.`;
}

function setProfileAvatar(name, photoURL) {
  const avatar = document.querySelector(".profile-page-avatar");
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR");
  const initial = avatar.querySelector("[data-avatar]");
  initial.textContent = initials || "Y";
  const existingImage = avatar.querySelector(".avatar-image");
  if (photoURL) {
    const image = existingImage || document.createElement("img");
    image.className = "avatar-image";
    image.alt = "";
    image.src = photoURL;
    if (!existingImage) avatar.append(image);
    initial.hidden = true;
  } else {
    existingImage?.remove();
    initial.hidden = false;
  }
}

function watchFollowCounts(userId) {
  onSnapshot(
    query(collection(db, "follows"), where("followingId", "==", userId)),
    (snapshot) => {
      document.querySelector("#followers-count").textContent = String(snapshot.size);
    },
    (error) => {
      console.error("Firestore profile followers count error:", error);
    },
  );
  onSnapshot(
    query(collection(db, "follows"), where("followerId", "==", userId)),
    (snapshot) => {
      document.querySelector("#following-count").textContent = String(snapshot.size);
    },
    (error) => {
      console.error("Firestore profile following count error:", error);
    },
  );
}

function showPublicProfile(profile) {
  const name = profile.displayName || "Yoldaş sürücüsü";
  viewedProfileExists = true;
  document.querySelector(".profile-banner-copy h2").textContent = name;
  document.querySelector(".profile-banner-copy > p:last-child").textContent = "Yoldaş sürücüsü";
  document.querySelector("#profile-username").textContent =
    `@${profile.username || `surucu_${profileUserId.slice(0, 8)}`}`;
  setProfileAvatar(name, profile.photoURL);
  document.querySelector("#profile-stat-grid").classList.add("is-public-profile");
  document.querySelector("#profile-page-title").textContent = "Sürücü profili";
  document.querySelector("#profile-page-description").textContent =
    "Sürücü bilgilerini görüntüle ve yol arkadaşlarınla bağlantı kur.";
  const followButton = document.querySelector("#profile-follow-button");
  followButton.hidden = false;
  followButton.disabled = false;
}

async function findLegacyPublicProfile(userId) {
  const [posts, routes] = await Promise.all([
    getDocs(query(
      collection(db, "posts"),
      where("authorId", "==", userId),
      limit(1),
    )),
    getDocs(query(
      collection(db, "routes"),
      where("isPublic", "==", true),
      limit(100),
    )),
  ]);
  const post = posts.docs[0]?.data();
  const route = routes.docs.find((item) => item.data().ownerId === userId)?.data();
  const displayName = post?.authorName || route?.authorName;
  if (!displayName) return null;

  return {
    displayName,
    username: `surucu_${userId.slice(0, 8)}`,
    photoURL: post?.authorPhotoUrl || route?.authorPhotoUrl || null,
  };
}

function formatProfilePostDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") return "Yeni paylaşım";
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp.toDate());
}

function createProfilePost(item) {
  const post = item.data();
  const card = document.createElement("article");
  card.className = "profile-post";

  const heading = document.createElement("div");
  heading.className = "profile-post-heading";
  const author = document.createElement("strong");
  author.textContent = post.authorName || "Yoldaş sürücüsü";
  const identity = document.createElement("div");
  identity.className = "profile-post-author";
  identity.append(author);
  if (post.authorId) {
    const username = document.createElement("small");
    username.className = "post-username";
    username.textContent = post.authorUsername ? `@${post.authorUsername}` : "Kullanıcı adı yükleniyor...";
    identity.append(username);
    getPublicUsername(post.authorId).then((publicUsername) => {
      if (!username.isConnected) return;
      username.textContent = `@${post.authorUsername || publicUsername || `surucu_${post.authorId.slice(0, 8)}`}`;
    });
  }
  const date = document.createElement("small");
  date.textContent = formatProfilePostDate(post.createdAt);
  heading.append(identity, date);
  card.append(heading);

  if (post.caption) {
    const caption = document.createElement("p");
    caption.className = "profile-post-caption";
    caption.textContent = post.caption;
    card.append(caption);
  }

  if (post.mediaPath && ["image", "video"].includes(post.mediaType)) {
    const media = document.createElement("div");
    media.className = "profile-post-media";
    media.textContent = "Medya yükleniyor...";
    card.append(media);
    getDownloadURL(ref(storage, post.mediaPath))
      .then((url) => {
        if (post.mediaType === "video") {
          const video = document.createElement("video");
          video.controls = true;
          video.playsInline = true;
          video.preload = "metadata";
          const source = document.createElement("source");
          source.src = url;
          source.type = post.contentType || "video/mp4";
          video.append(source);
          media.replaceChildren(video);
          return;
        }

        const image = document.createElement("img");
        image.src = url;
        image.alt = "Profil paylaşımı";
        image.loading = "lazy";
        media.replaceChildren(image);
      })
      .catch((error) => {
        console.error("Firebase profile post media error:", error);
        media.textContent = "Paylaşılan medya yüklenemedi.";
      });
  }

  return card;
}

function listenForProfilePosts(userId) {
  const list = document.querySelector("#profile-post-list");
  const status = document.querySelector("#profile-post-status");
  const empty = document.querySelector("#profile-posts-empty");
  onSnapshot(
    query(collection(db, "posts"), where("authorId", "==", userId)),
    (snapshot) => {
      const posts = [...snapshot.docs].sort((a, b) =>
        (b.data().createdAt?.toMillis?.() || 0) - (a.data().createdAt?.toMillis?.() || 0),
      ).slice(0, 50);
      list.replaceChildren(...posts.map(createProfilePost));
      empty.hidden = posts.length > 0;
      status.hidden = true;
    },
    (error) => {
      console.error("Firestore profile posts listener error:", error);
      status.textContent = "Paylaşımlar yüklenemedi. Firestore kurallarını kontrol et.";
      status.hidden = false;
      empty.hidden = true;
    },
  );
}

function initViewedProfile(user) {
  currentUser = user;
  const requestedUserId = new URLSearchParams(window.location.search).get("uid");
  profileUserId = requestedUserId || user.uid;
  const isOwnProfile = profileUserId === user.uid;
  const followButton = document.querySelector("#profile-follow-button");
  viewedProfileExists = isOwnProfile;

  watchFollowCounts(profileUserId);
  listenForProfilePosts(profileUserId);
  if (isOwnProfile) {
    displayNameInput.value = user.displayName || user.email?.split("@")[0] || "";
    setProfileAvatar(user.displayName || displayNameInput.value, user.photoURL);
    const defaultUsername = user.email?.split("@")[0]
      ?.toLocaleLowerCase("en-US")
      .replace(/[^a-z0-9._]/g, "")
      .slice(0, 24);
    document.querySelector("#profile-username").textContent =
      `@${defaultUsername && defaultUsername.length >= 3
        ? defaultUsername
        : `surucu_${user.uid.slice(0, 8)}`}`;
    onSnapshot(
      doc(db, "publicProfiles", user.uid),
      (snapshot) => {
        if (snapshot.exists() && snapshot.data().username) {
          document.querySelector("#profile-username").textContent =
            `@${snapshot.data().username}`;
        }
      },
      (error) => {
        console.error("Firestore own public profile read error:", error);
      },
    );
    return;
  }

  document.querySelector("#profile-page-title").textContent = "Sürücü profili";
  document.querySelector("#profile-page-description").textContent =
    "Sürücü bilgilerini görüntüle ve yol arkadaşlarınla bağlantı kur.";
  document.querySelector("#avatar-upload").hidden = true;
  document.querySelector("#profile-edit-card").hidden = true;
  document.querySelector("#profile-personal-areas").hidden = true;
  document.querySelector("#profile-motorcycle-stat").hidden = true;
  followButton.hidden = false;
  followButton.disabled = true;

  onSnapshot(
    doc(db, "publicProfiles", profileUserId),
    (snapshot) => {
      if (!snapshot.exists()) {
        findLegacyPublicProfile(profileUserId)
          .then((profile) => {
            if (profile) {
              showPublicProfile(profile);
              return;
            }

            viewedProfileExists = false;
            document.querySelector("#profile-page-title").textContent = "Profil bulunamadı";
            document.querySelector("#profile-page-description").textContent =
              "Bu sürücünün herkese açık profil bilgisi henüz mevcut değil.";
            followButton.hidden = true;
          })
          .catch((error) => {
            console.error("Firebase legacy public profile lookup error:", error);
            viewedProfileExists = false;
            document.querySelector("#profile-page-title").textContent = "Profil yüklenemedi";
            document.querySelector("#profile-page-description").textContent =
              "Profil bilgileri alınamadı. Firestore bağlantısını ve kuralları kontrol et.";
          });
        return;
      }

      const profile = snapshot.data();
      showPublicProfile(profile);
    },
    (error) => {
      console.error("Firestore public profile read error:", error);
      document.querySelector("#profile-page-description").textContent =
        "Profil yüklenemedi. Bağlantını ve Firestore kurallarını kontrol et.";
      followButton.hidden = true;
    },
  );

  onSnapshot(
    doc(db, "follows", `${user.uid}__${profileUserId}`),
    (snapshot) => {
      isFollowingProfile = snapshot.exists();
      followButton.textContent = isFollowingProfile ? "Takibi bırak" : "Takip et";
      followButton.classList.toggle("page-button-secondary", isFollowingProfile);
      followButton.disabled = !viewedProfileExists;
    },
    (error) => {
      console.error("Firestore profile follow status error:", error);
      followButton.disabled = true;
      showToast("Takip durumu yüklenemedi. Firestore kurallarını kontrol et.");
    },
  );
}

initDashboardShell("profile", (user) => {
  initViewedProfile(user);
  const isOwnProfile = profileUserId === user.uid;
  if (!isOwnProfile) return;

  onSnapshot(
    collection(db, "users", user.uid, "motorcycles"),
    (snapshot) => {
      document.querySelector("#garage-count").textContent = String(snapshot.size);
      document.querySelector("#profile-garage-count").textContent =
        `${snapshot.size} motosiklet`;
    },
    (error) => {
      console.error("Firestore profile garage count error:", error);
      showToast("Garaj sayısı alınamadı. Firestore ayarlarını kontrol et.");
    },
  );

  onSnapshot(
    query(collection(db, "routes"), where("ownerId", "==", user.uid)),
    (snapshot) => {
      document.querySelector("#profile-route-count").textContent =
        `${snapshot.size} rota`;
    },
    (error) => {
      console.error("Firestore profile route count error:", error);
    },
  );

  const communityMembership = new Map();
  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      communityMembership.forEach((unsubscribe) => unsubscribe());
      communityMembership.clear();

      const communities = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));
      const counts = new Map();

      if (communities.length === 0) {
        document.querySelector("#profile-community-count").textContent = "0 topluluk";
      }

      communities.forEach((community) => {
        const unsubscribe = onSnapshot(
          doc(db, "communities", community.id, "members", user.uid),
          (membershipSnapshot) => {
            counts.set(
              community.id,
              community.createdBy === user.uid
              || membershipSnapshot.exists(),
            );
            const count = [...counts.values()].filter(Boolean).length;
            document.querySelector("#profile-community-count").textContent =
              `${count} topluluk`;
          },
          (error) => {
            console.error("Firestore profile community count error:", error);
          },
        );
        communityMembership.set(community.id, unsubscribe);
      });
    },
    (error) => {
      console.error("Firestore profile communities error:", error);
    },
  );
});

document.querySelector("#profile-follow-button").addEventListener("click", async () => {
  if (!currentUser || !profileUserId || !viewedProfileExists
    || profileUserId === currentUser.uid || followActionBusy) {
    return;
  }

  const button = document.querySelector("#profile-follow-button");
  followActionBusy = true;
  button.disabled = true;
  try {
    const followRef = doc(db, "follows", `${currentUser.uid}__${profileUserId}`);
    if (isFollowingProfile) {
      await deleteDoc(followRef);
      showToast("Takibi bıraktın.");
    } else {
      await setDoc(followRef, {
        followerId: currentUser.uid,
        followingId: profileUserId,
        createdAt: serverTimestamp(),
      });
      showToast("Sürücüyü takip etmeye başladın.");
    }
  } catch (error) {
    console.error("Firestore profile follow action error:", error);
    showToast(error?.code === "permission-denied"
      ? "Takip işlemi için izin yok. Güncel Firestore kurallarını yayımla."
      : "Takip işlemi tamamlanamadı. Tekrar dene.");
  } finally {
    followActionBusy = false;
    button.disabled = false;
  }
});

const followListDialog = document.querySelector("#follow-list-dialog");
document.querySelector("#close-follow-list").addEventListener("click", () => {
  followListDialog.close();
});

document.querySelectorAll("[data-follow-list]").forEach((button) => {
  button.addEventListener("click", async () => {
    if (!profileUserId) return;
    const kind = button.dataset.followList;
    const isFollowers = kind === "followers";
    const heading = document.querySelector("#follow-list-title");
    const status = document.querySelector("#follow-list-status");
    const list = document.querySelector("#follow-list");
    heading.textContent = isFollowers ? "Takipçiler" : "Takip edilenler";
    status.textContent = "Liste yükleniyor...";
    status.hidden = false;
    list.replaceChildren();
    followListDialog.showModal();

    try {
      const relationQuery = query(
        collection(db, "follows"),
        where(isFollowers ? "followingId" : "followerId", "==", profileUserId),
      );
      const relations = await getDocs(relationQuery);
      const userIds = relations.docs.map((item) =>
        isFollowers ? item.data().followerId : item.data().followingId,
      );
      const profiles = await Promise.all(userIds.map(async (userId) => {
        const profileSnapshot = await getDoc(doc(db, "publicProfiles", userId));
        const legacyProfile = profileSnapshot.exists()
          ? null
          : await findLegacyPublicProfile(userId);
        return {
          uid: userId,
          displayName: profileSnapshot.exists()
            ? profileSnapshot.data().displayName
            : legacyProfile?.displayName || "Yoldaş sürücüsü",
          username: profileSnapshot.exists() && profileSnapshot.data().username
            ? profileSnapshot.data().username
            : legacyProfile?.username || `surucu_${userId.slice(0, 8)}`,
          photoURL: profileSnapshot.exists()
            ? profileSnapshot.data().photoURL
            : legacyProfile?.photoURL || null,
        };
      }));

      if (profiles.length === 0) {
        status.textContent = "Henüz kimse yok.";
        return;
      }

      status.hidden = true;
      list.replaceChildren(...profiles.map((profile) => {
        const link = document.createElement("a");
        link.className = "follow-list-person";
        link.href = `profile.html?uid=${encodeURIComponent(profile.uid)}`;
        const avatar = document.createElement("span");
        avatar.className = "avatar";
        const initials = document.createElement("span");
        initials.textContent = profile.displayName
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0] || "")
          .join("")
          .toLocaleUpperCase("tr-TR") || "Y";
        avatar.append(initials);
        if (profile.photoURL) {
          const image = document.createElement("img");
          image.className = "avatar-image";
          image.alt = "";
          image.src = profile.photoURL;
          avatar.append(image);
          initials.hidden = true;
        }
        link.append(avatar);
        const name = document.createElement("strong");
        name.textContent = profile.displayName;
        const identity = document.createElement("span");
        identity.className = "follow-list-identity";
        const username = document.createElement("small");
        username.textContent = `@${profile.username}`;
        identity.append(name, username);
        link.append(identity);
        return link;
      }));
    } catch (error) {
      console.error("Firestore follow list load error:", error);
      status.textContent = "Takip listesi yüklenemedi.";
    }
  });
});

profileForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = displayNameInput.value.trim();

  if (!displayName || !currentUser) {
    showProfileMessage("Görünen adını yazıp tekrar dene.");
    return;
  }

  saveProfileButton.disabled = true;
  showProfileMessage("");

  try {
    await updateProfile(currentUser, { displayName });
    await syncPublicProfile(currentUser);
    setUserDetails(currentUser);
    showProfileMessage("Profil adın güncellendi.", "success");
  } catch (error) {
    console.error("Firebase profile update error:", error);
    showProfileMessage("Profil güncellenemedi. Lütfen tekrar dene.");
  } finally {
    saveProfileButton.disabled = false;
  }
});

avatarInput.addEventListener("change", async () => {
  const file = avatarInput.files?.[0];
  if (!file || !currentUser) {
    return;
  }

  if (file.size > MAX_SOURCE_IMAGE_SIZE) {
    showToast("Seçilen fotoğraf 50 MB sınırını aşıyor.");
    avatarInput.value = "";
    return;
  }

  avatarInput.disabled = true;
  showToast("Profil fotoğrafı JPEG'e dönüştürülüyor...");
  let stage = "fotoğraf dönüştürme";

  try {
    const jpegFile = await convertImageToJpeg(file, MAX_AVATAR_SIZE);
    if (jpegFile.type !== "image/jpeg" || jpegFile.size >= 5 * 1024 * 1024) {
      throw new Error("Dönüştürülen fotoğraf Firebase Storage boyut sınırını aşıyor.");
    }
    showToast(`JPEG hazır (${Math.ceil(jpegFile.size / 1024).toLocaleString("tr-TR")} KB). Firebase Storage'a yükleniyor...`);
    const avatarRef = ref(storage, `users/${currentUser.uid}/avatar/profile`);
    stage = "Firebase Storage'a yükleme";
    await uploadBytes(avatarRef, jpegFile, { contentType: "image/jpeg" });
    stage = "yüklenen fotoğrafın URL'sini alma";
    const photoURL = await getDownloadURL(avatarRef);
    stage = "Firebase Auth profiline kaydetme";
    await updateProfile(currentUser, { photoURL });
    await syncPublicProfile(currentUser);
    setUserDetails(currentUser);
    showToast("Profil fotoğrafın güncellendi.");
  } catch (error) {
    console.error("Firebase avatar upload error:", error);
    showToast(getAvatarErrorMessage(error, stage));
  } finally {
    avatarInput.disabled = false;
    avatarInput.value = "";
  }
});
