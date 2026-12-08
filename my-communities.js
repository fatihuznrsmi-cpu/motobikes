import {
  addDoc,
  collection,
  getFirestore,
  onSnapshot,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { initDashboardShell, showToast } from "./dashboard-shell.js";

const db = getFirestore(app);
let activeUser = null;
const memberListeners = new Map();
const memberCountListeners = new Map();
const memberStates = new Map();

function createCommunityCard(community, memberCount) {
  const card = document.createElement("article");
  card.className = "community-card";

  const top = document.createElement("div");
  top.className = "community-card-top";
  const mark = document.createElement("span");
  mark.className = "community-art";
  mark.textContent = String(community.name?.slice(0, 1) || "T")
    .toLocaleUpperCase("tr-TR");
  const copy = document.createElement("div");
  const title = document.createElement("h2");
  const titleLink = document.createElement("a");
  titleLink.href = `community.html?id=${encodeURIComponent(community.id)}`;
  titleLink.className = "community-card-title-link";
  titleLink.textContent = community.name || "Adsız topluluk";
  title.append(titleLink);
  const description = document.createElement("p");
  description.textContent = community.description || "";
  copy.append(title, description);
  top.append(mark, copy);

  const meta = document.createElement("div");
  meta.className = "community-meta";
  const category = document.createElement("span");
  const role = community.createdBy === activeUser?.uid ? " · Oluşturucu" : "";
  category.textContent = `${community.category || "Topluluk"} · ${memberCount} üye${role}`;
  const detailsLink = document.createElement("a");
  detailsLink.className = "community-details-link";
  detailsLink.href = `community.html?id=${encodeURIComponent(community.id)}`;
  detailsLink.textContent = "Sayfayı aç ↗";
  meta.append(category, detailsLink);

  if (community.createdBy !== activeUser?.uid) {
    const actions = document.createElement("div");
    actions.className = "my-community-actions";
    const leaveButton = document.createElement("button");
    leaveButton.className = "page-button page-button-secondary";
    leaveButton.type = "button";
    leaveButton.dataset.leaveCommunity = community.id;
    leaveButton.textContent = "Topluluktan ayrıl";
    actions.append(leaveButton);
    meta.append(actions);
  }
  card.append(top, meta);
  return card;
}

function listenForMyCommunities(user) {
  activeUser = user;
  const list = document.querySelector("#my-communities-list");
  const empty = document.querySelector("#my-communities-empty");
  const status = document.querySelector("#my-communities-status");
  const count = document.querySelector("#my-communities-count");
  const communities = new Map();

  onSnapshot(
    collection(db, "communities"),
    (snapshot) => {
      communities.clear();
      snapshot.docs.forEach((item) => {
        communities.set(item.id, { id: item.id, ...item.data() });
      });

      memberListeners.forEach((unsubscribe) => unsubscribe());
      memberListeners.clear();
      memberCountListeners.forEach((unsubscribe) => unsubscribe());
      memberCountListeners.clear();
      memberStates.clear();

      const refresh = () => {
        const ownedOrJoined = [...communities.entries()]
          .filter(([communityId, community]) => {
            const state = memberStates.get(communityId);
            return community.createdBy === user.uid || state?.isMember === true;
          })
          .map(([communityId, community]) => ({
            ...community,
            memberCount: memberStates.get(communityId)?.memberCount || 0,
          }));

        list.replaceChildren(...ownedOrJoined.map((community) =>
          createCommunityCard(community, community.memberCount),
        ));
        list.hidden = ownedOrJoined.length === 0;
        empty.hidden = ownedOrJoined.length !== 0;
        count.textContent = `${ownedOrJoined.length} topluluk`;
        status.hidden = true;
      };

      communities.forEach((community, communityId) => {
        const unsubscribe = onSnapshot(
          doc(db, "communities", communityId, "members", user.uid),
          (membershipSnapshot) => {
            const isMember = membershipSnapshot.exists();
            const isOwner = community.createdBy === user.uid;
            memberStates.set(communityId, {
              isMember,
              memberCount: 0,
            });
            if ((isMember || isOwner) && !memberCountListeners.has(communityId)) {
              const countUnsubscribe = onSnapshot(
                collection(db, "communities", communityId, "members"),
                (memberSnapshot) => {
                  const current = memberStates.get(communityId);
                  if (!current) return;
                  memberStates.set(communityId, {
                    ...current,
                    memberCount: memberSnapshot.size,
                  });
                  refresh();
                },
                (error) => {
                  console.error("Firebase my community member count error:", error);
                  status.textContent = "Topluluk üye sayıları yüklenemedi.";
                  status.hidden = false;
                },
              );
              memberCountListeners.set(communityId, countUnsubscribe);
            } else if (!isMember && !isOwner) {
              memberCountListeners.get(communityId)?.();
              memberCountListeners.delete(communityId);
            }
            refresh();
          },
          (error) => {
            console.error("Firebase my community membership error:", error);
            status.textContent = "Topluluk üyelikleri yüklenemedi.";
            status.hidden = false;
          },
        );
        memberListeners.set(communityId, unsubscribe);
      });

      refresh();
    },
    (error) => {
      console.error("Firebase my communities error:", error);
      status.textContent = error?.code === "permission-denied"
        ? "Toplulukları görüntüleme izni yok."
        : "Topluluklar yüklenemedi.";
    },
  );
}

initDashboardShell("my-communities", listenForMyCommunities);

const descriptionInput = document.querySelector("#community-description");
const descriptionCount = document.querySelector("#community-description-count");
descriptionInput?.addEventListener("input", () => {
  descriptionCount.textContent = `${descriptionInput.value.length} / 240`;
});

document.querySelector("#create-community-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!activeUser) {
    const message = document.querySelector("#create-community-message");
    message.textContent = "Topluluk oluşturmak için oturum açmalısın.";
    message.dataset.state = "error";
    return;
  }

  const form = event.currentTarget;
  const values = new FormData(form);
  const name = String(values.get("name")).trim();
  const category = String(values.get("category")).trim();
  const description = String(values.get("description")).trim();
  const button = document.querySelector("#create-community-button");
  const message = document.querySelector("#create-community-message");

  if (!name || !category || !description) {
    message.textContent = "Lütfen tüm alanları doldur.";
    message.dataset.state = "error";
    return;
  }

  button.disabled = true;
  message.textContent = "";
  try {
    const communityRef = await addDoc(collection(db, "communities"), {
      name,
      category,
      description,
      createdBy: activeUser.uid,
    });
    await setDoc(doc(db, "communities", communityRef.id, "members", activeUser.uid), {
      joinedAt: serverTimestamp(),
    });
    form.reset();
    descriptionCount.textContent = "0 / 240";
    message.textContent = "Topluluk oluşturuldu.";
    message.dataset.state = "success";
    showToast("Topluluk oluşturuldu.");
  } catch (error) {
    console.error("Firebase create community error:", error);
    message.textContent = error?.code === "permission-denied"
      ? "Topluluk oluşturma izni yok."
      : "Topluluk oluşturulamadı.";
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#my-communities-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-leave-community]");
  if (!button || !activeUser) return;

  button.disabled = true;
  try {
    await deleteDoc(doc(db, "communities", button.dataset.leaveCommunity, "members", activeUser.uid));
    showToast("Topluluktan ayrıldın.");
  } catch (error) {
    console.error("Firebase leave community error:", error);
    showToast("Topluluktan ayrılma işlemi tamamlanamadı.");
  } finally {
    button.disabled = false;
  }
});
