import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { initDashboardShell, showToast } from "./dashboard-shell.js";

const db = getFirestore(app);
const form = document.querySelector("#motorcycle-form");
const addButton = document.querySelector("#add-motorcycle");
const message = document.querySelector("#garage-message");
const loading = document.querySelector("#garage-loading");
const empty = document.querySelector("#garage-empty");
const list = document.querySelector("#motorcycle-list");
const total = document.querySelector("#garage-total");
const brandInput = document.querySelector("#brand");
const modelInput = document.querySelector("#model");
const yearSelect = document.querySelector("#year");
const displacementSelect = document.querySelector("#displacement");
const modelCatalogMessage = document.querySelector("#model-catalog-message");
const manualEntryFields = document.querySelector("#manual-motorcycle-fields");
const manualBrandInput = document.querySelector("#manual-brand");
const manualModelInput = document.querySelector("#manual-model");
const manualYearInput = document.querySelector("#manual-year");
const manualDisplacementInput = document.querySelector("#manual-displacement");
const manualEntryButton = document.querySelector("#toggle-manual-entry");
const catalogSelects = [brandInput, modelInput, yearSelect, displacementSelect];
const queryParams = new URLSearchParams(window.location.search);
const requestedBrand = queryParams.get("brand") ?? "";
const requestedModel = queryParams.get("model") ?? "";

let currentUser;
let garageMotorcycles = [];
let motorcycleModels = [];
let isManualEntry = false;
let handledQueryPrefill = false;

function normalizedCatalogValue(value) {
  return String(value || "").trim().toLocaleLowerCase("tr-TR");
}

function uniqueSorted(values) {
  const unique = new Map();
  values.forEach((value) => {
    const text = String(value).trim();
    const normalized = normalizedCatalogValue(text);
    if (normalized && !unique.has(normalized)) {
      unique.set(normalized, text);
    }
  });
  return [...unique.values()].sort((a, b) => a.localeCompare(b, "tr"));
}

function replaceSelectOptions(select, placeholder, values) {
  select.replaceChildren(
    new Option(placeholder, ""),
    ...values.map((value) => new Option(value.label ?? value, value.value ?? value)),
  );
}

function selectedModelVariants() {
  return motorcycleModels.filter((item) =>
    normalizedCatalogValue(item.brand) === normalizedCatalogValue(brandInput.value)
    && normalizedCatalogValue(item.model) === normalizedCatalogValue(modelInput.value));
}

function updateYearOptions(preferredYear = "") {
  const variants = selectedModelVariants();
  const availableCc = uniqueSorted(variants
    .map((item) => item.displacementCc)
    .filter(Number.isInteger)
    .map(String));
  const selectedCc = displacementSelect.value;
  const needsCcSelection = availableCc.length > 1 && !selectedCc;
  const matchingVariants = selectedCc
    ? variants.filter((item) => String(item.displacementCc) === selectedCc)
    : variants;
  const years = [...new Set(matchingVariants.map((item) => item.year))]
    .sort((a, b) => b - a);

  replaceSelectOptions(
    yearSelect,
    needsCcSelection ? "Önce motor hacmi seç" : "Model yılı seç",
    years.map(String),
  );
  yearSelect.disabled = needsCcSelection || years.length === 0;
  yearSelect.value = years.some((year) => String(year) === preferredYear)
    ? preferredYear
    : years.length === 1
      ? String(years[0])
      : "";
}

function updateModelOptions(preferredModel = "", preferredCc = "", preferredYear = "") {
  const availableModels = uniqueSorted(motorcycleModels
    .filter((item) => normalizedCatalogValue(item.brand) === normalizedCatalogValue(brandInput.value))
    .map((item) => item.model));
  replaceSelectOptions(
    modelInput,
    brandInput.value ? "Model seç" : "Önce marka seç",
    availableModels,
  );
  modelInput.disabled = availableModels.length === 0;
  modelInput.value = availableModels.find(
    (model) => normalizedCatalogValue(model) === normalizedCatalogValue(preferredModel),
  ) || "";

  const variants = selectedModelVariants();
  const ccValues = [...new Set(variants
    .map((item) => item.displacementCc)
    .filter(Number.isInteger))].sort((a, b) => a - b);
  replaceSelectOptions(
    displacementSelect,
    ccValues.length ? "Motor hacmi seç" : "Katalogda cc belirtilmemiş",
    ccValues.map((cc) => ({ label: `${cc.toLocaleString("tr-TR")} cc`, value: String(cc) })),
  );
  displacementSelect.disabled = ccValues.length === 0;
  displacementSelect.required = ccValues.length > 0;
  displacementSelect.value = ccValues.some((cc) => String(cc) === preferredCc)
    ? preferredCc
    : ccValues.length === 1
      ? String(ccValues[0])
      : "";
  updateYearOptions(preferredYear);
}

function populateBrandOptions() {
  const brands = uniqueSorted(motorcycleModels.map((item) => item.brand));
  delete modelCatalogMessage.dataset.state;
  replaceSelectOptions(
    brandInput,
    brands.length ? "Marka seç" : "Katalogda marka yok",
    brands,
  );
  brandInput.disabled = brands.length === 0;
  modelCatalogMessage.textContent = brands.length
    ? `${brands.length} marka kataloğa yüklendi. Marka ve modeli seçince cc/yıl bilgileri listelenir.`
    : "Katalogda henüz model yok. Yönetici panelinden eklenmesini isteyebilir veya elle girebilirsin.";
  if (!handledQueryPrefill && requestedBrand) {
    handledQueryPrefill = true;
    const match = brands.find((brand) =>
      normalizedCatalogValue(brand) === normalizedCatalogValue(requestedBrand));
    if (match) {
      brandInput.value = match;
      updateModelOptions(requestedModel);
      if (requestedModel && !modelInput.value) {
        setManualEntryMode(true);
        manualBrandInput.value = requestedBrand;
        manualModelInput.value = requestedModel;
      }
    } else {
      setManualEntryMode(true);
      manualBrandInput.value = requestedBrand;
      manualModelInput.value = requestedModel;
    }
  } else {
    updateModelOptions();
  }
}

function setManualEntryMode(enabled) {
  isManualEntry = enabled;
  catalogSelects.forEach((select) => {
    select.closest(".field").hidden = enabled;
    select.disabled = enabled || (select === brandInput && motorcycleModels.length === 0);
  });
  manualEntryFields.hidden = !enabled;
  manualEntryFields.querySelectorAll("input").forEach((input) => {
    input.disabled = !enabled;
  });
  manualEntryButton.textContent = enabled
    ? "Katalogdan seçim yap"
    : "Listede bulamadım, elle gireceğim";
  if (!enabled) {
    updateModelOptions(modelInput.value, displacementSelect.value, yearSelect.value);
  }
}

function watchMotorcycleModels() {
  onSnapshot(
    collection(db, "motorcycleModels"),
    (snapshot) => {
      motorcycleModels = snapshot.docs
        .map((item) => item.data())
        .filter((item) => typeof item.brand === "string"
          && item.brand.trim()
          && typeof item.model === "string"
          && item.model.trim()
          && Number.isInteger(item.year)
          && (item.displacementCc == null
            || (Number.isInteger(item.displacementCc)
              && item.displacementCc >= 50
              && item.displacementCc <= 3000)));
      populateBrandOptions();
    },
    (error) => {
      console.error("Firebase motorcycle model listener error:", error);
      motorcycleModels = [];
      populateBrandOptions();
      modelCatalogMessage.textContent =
        `${getFirestoreErrorMessage(error)} Katalog açılamazsa elle giriş seçeneğini kullan.`;
      modelCatalogMessage.dataset.state = "error";
    },
  );
}

function showGarageMessage(text, state = "error") {
  message.textContent = text;
  message.dataset.state = state;
}

function getFirestoreErrorMessage(error) {
  if (error?.code === "permission-denied") {
    return "Garaja erişim izni yok. firestore.rules dosyasını Firebase'e yayımla.";
  }
  if (error?.code === "unavailable") {
    return "Firestore'a bağlanılamadı. İnternet bağlantını kontrol et.";
  }
  if (error?.code === "not-found") {
    return "Firestore veritabanı henüz oluşturulmamış. Firebase Console'dan veritabanı kur.";
  }

  console.error("Firestore garage error:", error);
  return "Garaj işlemi tamamlanamadı. Lütfen Firebase ayarlarını kontrol et.";
}

function createMotorcycleCard(id, motorcycle) {
  const card = document.createElement("article");
  card.className = "motorcycle-card";

  const brand = document.createElement("p");
  brand.className = "motorcycle-brand";
  brand.textContent = motorcycle.brand;

  const title = document.createElement("h3");
  title.textContent = motorcycle.model;

  const details = document.createElement("p");
  const specs = [String(motorcycle.year)];
  if (Number.isInteger(motorcycle.displacementCc)) {
    specs.push(`${motorcycle.displacementCc} cc`);
  }
  details.textContent = specs.join(" · ");

  card.append(brand, title, details);

  if (motorcycle.nickname) {
    const nickname = document.createElement("p");
    nickname.className = "motorcycle-nickname";
    nickname.textContent = `Garaj adı: ${motorcycle.nickname}`;
    card.append(nickname);
  }

  const formattedOdometer = Number.isInteger(motorcycle.odometer)
    ? `${motorcycle.odometer.toLocaleString("tr-TR")} ${motorcycle.odometerUnit || "km"}`
    : "";
  const extraDetails = [
    ["Yakıt", motorcycle.fuelType],
    ["Mesafe", formattedOdometer],
    ["Dış renk", motorcycle.exteriorColor],
    ["İç renk", motorcycle.interiorColor],
    ["VIN", motorcycle.vin],
    ["Plaka", motorcycle.licensePlate],
    ["Paket donanım", motorcycle.equipmentPackage],
    ["Seri", motorcycle.series],
    ["Vites tipi", motorcycle.transmissionType],
  ].filter(([, value]) => value);

  if (extraDetails.length) {
    const detailList = document.createElement("dl");
    detailList.className = "motorcycle-details";
    extraDetails.forEach(([labelText, valueText]) => {
      const item = document.createElement("div");
      const label = document.createElement("dt");
      const value = document.createElement("dd");
      label.textContent = labelText;
      value.textContent = valueText;
      item.append(label, value);
      detailList.append(item);
    });
    card.append(detailList);
  }

  const actions = document.createElement("div");
  actions.className = "motorcycle-card-actions";
  const shareButton = document.createElement("button");
  shareButton.className = "page-button page-button-secondary";
  shareButton.type = "button";
  shareButton.dataset.shareMotorcycle = id;
  shareButton.textContent = "Toplulukta paylaş";
  const removeButton = document.createElement("button");
  removeButton.className = "remove-bike";
  removeButton.type = "button";
  removeButton.dataset.removeBike = id;
  removeButton.textContent = "Garajdan kaldır";
  actions.append(shareButton, removeButton);
  card.append(actions);

  return card;
}

function watchGarage(user) {
  currentUser = user;
  watchMotorcycleModels();
  const garageQuery = query(
    collection(db, "users", user.uid, "motorcycles"),
    orderBy("addedAt", "desc"),
  );

  onSnapshot(
    garageQuery,
    (snapshot) => {
      garageMotorcycles = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data(),
      }));

      list.replaceChildren(
        ...garageMotorcycles.map(({ id, ...motorcycle }) => createMotorcycleCard(id, motorcycle)),
      );
      total.textContent = String(garageMotorcycles.length);
      loading.hidden = true;
      empty.hidden = garageMotorcycles.length > 0;
    },
    (error) => {
      console.error("Firestore garage listener error:", error);
      loading.textContent = getFirestoreErrorMessage(error);
      empty.hidden = true;
    },
  );
}

brandInput.addEventListener("change", () => updateModelOptions());
modelInput.addEventListener("change", () => updateModelOptions(modelInput.value));
displacementSelect.addEventListener("change", () => {
  updateYearOptions();
});
manualEntryButton.addEventListener("click", () => {
  if (!isManualEntry) {
    manualBrandInput.value = brandInput.value;
    manualModelInput.value = modelInput.value;
    manualYearInput.value = yearSelect.value;
    manualDisplacementInput.value = displacementSelect.value;
  }
  setManualEntryMode(!isManualEntry);
});

initDashboardShell("garage", watchGarage);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentUser) {
    showGarageMessage("Oturum doğrulanıyor. Biraz bekleyip tekrar dene.");
    return;
  }

  const values = new FormData(form);
  const brand = isManualEntry
    ? manualBrandInput.value.trim()
    : brandInput.value.trim();
  const model = isManualEntry
    ? manualModelInput.value.trim()
    : modelInput.value.trim();
  const yearValue = isManualEntry
    ? manualYearInput.value
    : yearSelect.value;
  const displacementText = isManualEntry
    ? manualDisplacementInput.value.trim()
    : displacementSelect.value.trim();
  const odometerText = String(values.get("odometer")).trim();
  const motorcycle = {
    brand,
    model,
    year: Number(yearValue),
    nickname: String(values.get("nickname")).trim(),
    displacementCc: displacementText ? Number(displacementText) : null,
    fuelType: String(values.get("fuelType")).trim(),
    odometer: odometerText ? Number(odometerText) : null,
    odometerUnit: String(values.get("odometerUnit")).trim(),
    exteriorColor: String(values.get("exteriorColor")).trim(),
    interiorColor: String(values.get("interiorColor")).trim(),
    vin: String(values.get("vin")).trim().toUpperCase(),
    licensePlate: String(values.get("licensePlate")).trim().toUpperCase(),
    equipmentPackage: String(values.get("equipmentPackage")).trim(),
    series: String(values.get("series")).trim(),
    transmissionType: String(values.get("transmissionType")).trim(),
    addedAt: serverTimestamp(),
  };

  addButton.disabled = true;
  showGarageMessage("");

  try {
    await addDoc(collection(db, "users", currentUser.uid, "motorcycles"), motorcycle);
    form.reset();
    setManualEntryMode(false);
    updateModelOptions();
    showGarageMessage("Motosikletin garajına eklendi.", "success");
  } catch (error) {
    showGarageMessage(getFirestoreErrorMessage(error));
  } finally {
    addButton.disabled = false;
  }
});

list.addEventListener("click", async (event) => {
  const shareButton = event.target.closest("[data-share-motorcycle]");
  if (shareButton && currentUser) {
    const motorcycle = garageMotorcycles.find((item) => item.id === shareButton.dataset.shareMotorcycle);
    if (!motorcycle) {
      showToast("Motosiklet bilgisi bulunamadı. Garajı yenileyip tekrar dene.");
      return;
    }

    const details = [
      `${motorcycle.brand} ${motorcycle.model} · ${motorcycle.year}`,
      Number.isInteger(motorcycle.displacementCc) ? `${motorcycle.displacementCc} cc` : "",
    ].filter(Boolean).join(" · ");
    const authorName = currentUser.displayName?.trim()
      || currentUser.email?.split("@")[0]
      || "Yoldaş sürücüsü";
    shareButton.disabled = true;
    try {
      await addDoc(collection(db, "posts"), {
        authorId: currentUser.uid,
        authorName: authorName.slice(0, 80),
        authorPhotoUrl: currentUser.photoURL?.length <= 2048
          ? currentUser.photoURL || null
          : null,
        caption: `Garajımdan: ${details}`.slice(0, 500),
        mediaPath: null,
        mediaType: null,
        contentType: null,
        createdAt: serverTimestamp(),
        postType: "garage",
      });
      showToast("Motosikletin topluluk akışında paylaşıldı.");
    } catch (error) {
      console.error("Firebase motorcycle share error:", error);
      showToast(error?.code === "permission-denied"
        ? "Garaj paylaşım izni yok. Güncel firestore.rules dosyasını yayımla."
        : "Motosiklet paylaşılamadı. Firebase bağlantısını kontrol et.");
    } finally {
      shareButton.disabled = false;
    }
    return;
  }

  const button = event.target.closest("[data-remove-bike]");
  if (!button || !currentUser) {
    return;
  }

  if (!window.confirm("Bu motosikleti garajından kaldırmak istiyor musun?")) {
    return;
  }

  button.disabled = true;
  try {
    await deleteDoc(doc(db, "users", currentUser.uid, "motorcycles", button.dataset.removeBike));
    showToast("Motosiklet garajından kaldırıldı.");
  } catch (error) {
    console.error("Firestore motorcycle delete error:", error);
    button.disabled = false;
    showToast(getFirestoreErrorMessage(error));
  }
});
