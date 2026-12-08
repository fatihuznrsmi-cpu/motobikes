import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app } from "./firebase.js";
import { firebaseConfig } from "./firebase-config.js";
import { initDashboardShell, showToast } from "./dashboard-shell.js";

const db = getFirestore(app);
const activePage = document.body.dataset.page;
const publicRouteList = document.querySelector("#public-route-list");
const myRouteList = document.querySelector("#my-route-list");
const MAX_ROUTE_STOPS = 8;
const GOOGLE_MAPS_CALLBACK = "__yoldasGoogleMapsReady";
let currentUser;
let activeTracking;
let trackingTimer;
let routeCalculationTimer;
let routeCalculationSequence = 0;
let googleMapsPromise;
let editingRouteId;

function routeDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours} sa ${remainder} dk` : `${remainder} dk`;
}

function routeDate(timestamp) {
  if (!timestamp || typeof timestamp.toDate !== "function") {
    return "Yeni rota";
  }
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
  }).format(timestamp.toDate());
}

function routeDateTime(timestamp) {
  const date = timestamp && typeof timestamp.toDate === "function"
    ? timestamp.toDate()
    : timestamp instanceof Date
      ? timestamp
      : timestamp
        ? new Date(timestamp)
        : null;
  return date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("tr-TR", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date)
    : "";
}

function localDateTimeValue(timestamp) {
  const date = timestamp && typeof timestamp.toDate === "function"
    ? timestamp.toDate()
    : timestamp instanceof Date
      ? timestamp
      : timestamp
        ? new Date(timestamp)
        : null;
  if (!date || !Number.isFinite(date.getTime())) {
    return "";
  }
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function routeDistance(distance) {
  return `${Number(distance).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
  })} km`;
}

function createRouteButton(label, action, routeId, secondary = false) {
  const button = document.createElement("button");
  button.className = `page-button${secondary ? " page-button-secondary" : ""}`;
  button.type = "button";
  button.dataset.action = action;
  button.dataset.routeId = routeId;
  button.textContent = label;
  return button;
}

function createRouteCard(item, isMine, showPublicOwnerActions = false) {
  const route = item.data();
  const card = document.createElement("article");
  card.className = "route-card";
  card.id = `route-${item.id}`;
  card.dataset.routeId = item.id;

  const header = document.createElement("div");
  header.className = "route-card-header";
  const identity = document.createElement("div");
  identity.className = "route-card-identity";
  const author = document.createElement("span");
  author.className = "route-card-avatar";
  const authorName = route.authorName || "Yoldaş sürücüsü";
  author.textContent = authorName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase("tr-TR");
  const authorDetails = document.createElement("span");
  authorDetails.className = "route-card-author";
  const authorLabel = document.createElement("strong");
  authorLabel.textContent = authorName;
  const createdLabel = document.createElement("small");
  createdLabel.textContent = routeDate(route.createdAt);
  authorDetails.append(authorLabel, createdLabel);
  identity.append(author, authorDetails);

  const status = document.createElement("span");
  status.className = `route-status-badge${route.status === "completed" ? " is-complete" : ""}`;
  status.textContent = route.status === "completed" ? "TAMAMLANDI" : "PLANLANDI";
  header.append(identity, status);

  const title = document.createElement("h3");
  title.className = "route-card-title";
  title.textContent = route.title || "İsimsiz rota";

  const locations = document.createElement("p");
  locations.className = "route-card-locations";
  const start = document.createElement("span");
  start.textContent = route.start || "Başlangıç belirtilmedi";
  const arrow = document.createElement("span");
  arrow.className = "route-card-arrow";
  arrow.textContent = "→";
  const destination = document.createElement("span");
  destination.textContent = route.destination || "Varış belirtilmedi";
  locations.append(start, arrow, destination);

  const metrics = document.createElement("div");
  metrics.className = "route-card-metrics";
  const distance = document.createElement("span");
  distance.textContent = route.status === "completed" && route.actualDistanceKm != null
    ? `Gerçekleşen ${routeDistance(route.actualDistanceKm)}`
    : `Planlanan ${routeDistance(route.distanceKm)}`;
  const duration = document.createElement("span");
  duration.textContent = route.status === "completed" && route.actualDurationMinutes != null
    ? `Süre ${routeDuration(route.actualDurationMinutes)}`
    : `Tahmini ${routeDuration(route.durationMinutes)}`;
  const difficulty = document.createElement("span");
  difficulty.textContent = route.difficulty || "Orta";
  metrics.append(distance, duration, difficulty);

  const notes = document.createElement("p");
  notes.className = "route-card-notes";
  notes.textContent = route.notes || "Bu rota için ek not yok.";

  const planTime = document.createElement("p");
  planTime.className = "route-card-plan-time";
  const departureText = routeDateTime(route.departureAt);
  const arrivalText = routeDateTime(route.estimatedArrivalAt);
  planTime.textContent = departureText && arrivalText
    ? `Çıkış ${departureText} · Tahmini varış ${arrivalText}`
    : "";

  const stopList = Array.isArray(route.stops) ? route.stops.filter((stop) => typeof stop === "string") : [];
  const stops = document.createElement("p");
  stops.className = "route-card-stops";
  stops.textContent = stopList.length
    ? `Duraklar: ${stopList.join(" · ")}`
    : "";

  const mapLink = document.createElement("a");
  mapLink.className = "page-link-button";
  const mapsUrl = new URL("https://www.google.com/maps/dir/");
  mapsUrl.searchParams.set("api", "1");
  mapsUrl.searchParams.set("origin", route.start || "");
  mapsUrl.searchParams.set("destination", route.destination || "");
  mapsUrl.searchParams.set("travelmode", "driving");
  if (stopList.length) {
    mapsUrl.searchParams.set("waypoints", stopList.join("|"));
  }
  mapLink.href = mapsUrl.href;
  mapLink.target = "_blank";
  mapLink.rel = "noopener noreferrer";
  mapLink.textContent = "Haritada aç ↗";

  const actions = document.createElement("div");
  actions.className = "route-actions";
  actions.append(mapLink);
  if (isMine) {
    if (!showPublicOwnerActions && route.status !== "completed") {
      actions.append(
        createRouteButton("GPS ile sürüşe başla", "track", item.id),
        createRouteButton("Tamamlandı işaretle", "complete", item.id, true),
      );
    }
    if (showPublicOwnerActions) {
      actions.append(
        ...(route.status === "planned"
          ? [createRouteButton("Rotayı düzenle", "edit", item.id)]
          : []),
        createRouteButton("Bağlantıyı paylaş", "share", item.id),
        createRouteButton("Paylaşımı durdur", "unpublish", item.id, true),
        createRouteButton("Rotayı sil", "delete", item.id, true),
      );
    } else {
      actions.append(
        createRouteButton(
          route.isPublic ? "Bağlantıyı paylaş" : "Toplulukta paylaş",
          route.isPublic ? "share" : "publish",
          item.id,
          !route.isPublic,
        ),
        ...(route.isPublic
          ? [createRouteButton("Paylaşımı durdur", "unpublish", item.id, true)]
          : []),
        createRouteButton("Sil", "delete", item.id, true),
      );
    }
  } else {
    actions.append(
      createRouteButton("Planıma kopyala", "copy", item.id),
      createRouteButton("Bağlantıyı paylaş", "share", item.id, true),
    );
  }

  card.append(header, title, locations, metrics);
  if (planTime.textContent) {
    card.append(planTime);
  }
  if (stops.textContent) {
    card.append(stops);
  }
  if (route.notes) {
    card.append(notes);
  }
  card.append(actions);
  return card;
}

function displayLoadError(status, error, subject) {
  console.error(`Firebase ${subject} listener error:`, error);
  status.textContent = error?.code === "permission-denied"
    ? `${subject} için okuma izni yok. firestore.rules dosyasını Firebase'e yayımla.`
    : `${subject} yüklenemedi. Firebase bağlantısını kontrol et.`;
  status.hidden = false;
  status.dataset.state = "error";
}

function listenForPublicRoutes() {
  const status = document.querySelector("#public-routes-status");
  const empty = document.querySelector("#public-routes-empty");
  let checkedSharedLink = false;
  const publicRoutesQuery = query(
    collection(db, "routes"),
    where("isPublic", "==", true),
    limit(50),
  );

  onSnapshot(
    publicRoutesQuery,
    (snapshot) => {
      const routes = [...snapshot.docs].sort((a, b) => {
        const aTime = a.data().createdAt?.toMillis?.() || 0;
        const bTime = b.data().createdAt?.toMillis?.() || 0;
        return bTime - aTime;
      });
      attachRouteData(snapshot, publicRouteData);
      publicRouteList.replaceChildren(...routes.map((item) => createRouteCard(
        item,
        item.data().ownerId === currentUser.uid,
        true,
      )));
      publicRouteList.hidden = routes.length === 0;
      empty.hidden = routes.length > 0;
      status.hidden = true;
      const linkedRouteId = window.location.hash.startsWith("#route-")
        ? window.location.hash.slice("#route-".length)
        : "";
      if (!checkedSharedLink && linkedRouteId) {
        checkedSharedLink = true;
        if (!publicRouteData.has(linkedRouteId)) {
          loadLinkedPublicRoute(linkedRouteId);
        }
      }
    },
    (error) => displayLoadError(status, error, "Topluluk rotaları"),
  );
}

async function loadLinkedPublicRoute(routeId) {
  try {
    const snapshot = await getDoc(doc(db, "routes", routeId));
    if (!snapshot.exists() || snapshot.data().isPublic !== true) {
      showToast("Bu rota paylaşılmıyor veya artık mevcut değil.");
      return;
    }
    if (!document.getElementById(`route-${routeId}`)) {
    publicRouteData.set(routeId, snapshot.data());
    publicRouteList.prepend(createRouteCard(
      snapshot,
      snapshot.data().ownerId === currentUser.uid,
      true,
    ));
      publicRouteList.hidden = false;
      document.querySelector("#public-routes-empty").hidden = true;
    }
    document.getElementById(`route-${routeId}`).scrollIntoView({ behavior: "smooth" });
  } catch (error) {
    console.error("Firebase shared route lookup error:", error);
    showToast("Paylaşılan rota yüklenemedi. Bağlantıyı ve Firebase kurallarını kontrol et.");
  }
}

function listenForMyRoutes() {
  const status = document.querySelector("#my-routes-status");
  const empty = document.querySelector("#my-routes-empty");
  const myRoutesQuery = query(
    collection(db, "routes"),
    where("ownerId", "==", currentUser.uid),
    limit(100),
  );

  onSnapshot(
    myRoutesQuery,
    (snapshot) => {
      const routes = [...snapshot.docs].sort((a, b) => {
        const aTime = a.data().createdAt?.toMillis?.() || 0;
        const bTime = b.data().createdAt?.toMillis?.() || 0;
        return bTime - aTime;
      });
      attachRouteData(snapshot, currentRouteData);
      myRouteList.replaceChildren(...routes.map((item) => createRouteCard(item, true)));
      myRouteList.hidden = routes.length === 0;
      empty.hidden = routes.length > 0;
      status.hidden = true;
    },
    (error) => displayLoadError(status, error, "Rotaların"),
  );
}

function getUserName(user) {
  const emailName = user.email?.split("@")[0];
  return (user.displayName?.trim() || emailName || "Yoldaş sürücüsü").slice(0, 80);
}

function setRouteFormMessage(text, state = "info") {
  const message = document.querySelector("#route-form-message");
  message.textContent = text;
  message.dataset.state = state;
}

function routeStopInputs() {
  return [...document.querySelectorAll(".route-stop-input")];
}

function updateRouteStopLabels() {
  const inputs = routeStopInputs();
  inputs.forEach((input, index) => {
    input.labels[0].firstChild.textContent = `Durak ${index + 1} adresi `;
  });
  document.querySelector("#route-stops-empty").hidden = inputs.length > 0;
  document.querySelector("#add-route-stop").disabled = inputs.length >= MAX_ROUTE_STOPS;
}

function addRouteStopInput(value = "") {
  const inputs = routeStopInputs();
  if (inputs.length >= MAX_ROUTE_STOPS) {
    return;
  }

  const row = document.createElement("div");
  row.className = "route-stop-row";
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.className = "route-stop-input";
  input.type = "text";
  input.maxLength = 100;
  input.placeholder = "Durak adresi veya yer adı";
  input.value = value;
  input.required = true;
  const remove = document.createElement("button");
  remove.className = "page-button page-button-secondary route-remove-stop";
  remove.type = "button";
  remove.textContent = "Kaldır";
  remove.setAttribute("aria-label", "Bu durağı kaldır");
  label.append(document.createTextNode(`Durak ${inputs.length + 1} adresi `), input);
  row.append(label, remove);
  document.querySelector("#route-stops-list").append(row);
  updateRouteStopLabels();
}

function readRouteStops() {
  return routeStopInputs().map((input) => input.value.trim());
}

function updateEstimatedArrival() {
  const departureValue = document.querySelector("#route-departure").value;
  const durationMinutes = Number(document.querySelector("#route-duration").value);
  const arrival = document.querySelector("#route-arrival");
  if (!durationMinutes) {
    arrival.textContent = "Tahmini varış: rota hesaplandıktan sonra gösterilir.";
    return null;
  }
  if (!departureValue) {
    arrival.textContent = "Sürüş süresi hazır. Tahmini varış için çıkış tarih ve saatini seç.";
    return null;
  }
  const departure = new Date(departureValue);
  if (!Number.isFinite(departure.getTime())) {
    arrival.textContent = "Geçerli bir çıkış tarihi ve saati seç.";
    return null;
  }
  const estimatedArrival = new Date(departure.getTime() + durationMinutes * 60000);
  arrival.textContent = `Tahmini varış: ${routeDateTime(estimatedArrival)} (yerel saat)`;
  return estimatedArrival;
}

function invalidateRouteEstimate() {
  window.clearTimeout(routeCalculationTimer);
  routeCalculationTimer = undefined;
  routeCalculationSequence += 1;
  document.querySelector("#route-distance").value = "";
  document.querySelector("#route-duration").value = "";
  const calculateButton = document.querySelector("#calculate-route");
  calculateButton.disabled = false;
  calculateButton.textContent = "Rotayı hesapla";
  updateEstimatedArrival();
  updateRouteSaveAvailability();
}

function updateRouteSaveAvailability() {
  const form = document.querySelector("#route-form");
  const departureValue = form.elements.namedItem("departureAt").value;
  const departureDate = new Date(departureValue);
  const distanceKm = Number(form.elements.namedItem("distanceKm").value);
  const durationMinutes = Number(form.elements.namedItem("durationMinutes").value);
  const routeIsValid = Number.isFinite(distanceKm)
    && distanceKm >= 0.1
    && distanceKm <= 20000
    && Number.isInteger(durationMinutes)
    && durationMinutes >= 1
    && durationMinutes <= 100000;
  const requiredDetailsAreValid = form.elements.namedItem("title").value.trim()
    && form.elements.namedItem("start").value.trim()
    && form.elements.namedItem("destination").value.trim()
    && readRouteStops().every(Boolean);
  document.querySelector("#save-route").disabled = !(
    routeIsValid
    && requiredDetailsAreValid
    && departureValue
    && Number.isFinite(departureDate.getTime())
  );
}

function loadGoogleMapsApi() {
  if (window.google?.maps?.importLibrary) {
    return Promise.resolve(window.google.maps);
  }
  if (googleMapsPromise) {
    return googleMapsPromise;
  }
  if (!firebaseConfig.apiKey) {
    return Promise.reject(new Error("google_maps_key_missing"));
  }

  googleMapsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const scriptUrl = new URL("https://maps.googleapis.com/maps/api/js");
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      fail(new Error("google_maps_load_timeout"));
    }, 20000);
    const fail = (error) => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      delete window[GOOGLE_MAPS_CALLBACK];
      script.remove();
      reject(error);
    };

    window[GOOGLE_MAPS_CALLBACK] = () => {
      if (!window.google?.maps?.importLibrary) {
        fail(new Error("google_maps_unavailable"));
        return;
      }
      settled = true;
      window.clearTimeout(timeoutId);
      delete window[GOOGLE_MAPS_CALLBACK];
      resolve(window.google.maps);
    };
    script.async = true;
    script.onerror = () => fail(new Error("google_maps_script_failed"));
    scriptUrl.searchParams.set("key", firebaseConfig.apiKey);
    scriptUrl.searchParams.set("v", "weekly");
    scriptUrl.searchParams.set("loading", "async");
    scriptUrl.searchParams.set("callback", GOOGLE_MAPS_CALLBACK);
    scriptUrl.searchParams.set("language", "tr");
    scriptUrl.searchParams.set("region", "TR");
    script.src = scriptUrl.href;
    document.head.append(script);
  }).catch((error) => {
    googleMapsPromise = undefined;
    throw error;
  });
  return googleMapsPromise;
}

async function loadGoogleRoutesLibrary() {
  const maps = await loadGoogleMapsApi();
  const library = await maps.importLibrary("routes");
  if (!library.Route) {
    throw new Error("google_routes_api_unavailable");
  }
  return library.Route;
}

function getGoogleRouteErrorMessage(error) {
  const details = `${error?.code || ""} ${error?.message || ""}`;
  if (details.includes("google_maps_key_missing")) {
    return "Google Maps API anahtarı bulunamadı. Firebase yapılandırmasındaki API anahtarını kontrol et.";
  }
  if (
    details.includes("google_route_out_of_range")
  ) {
    return "Google Maps rotası desteklenen mesafe veya süre sınırının dışında.";
  }
  if (
    details.includes("google_route_not_found")
    || details.includes("ZERO_RESULTS")
    || details.includes("NOT_FOUND")
  ) {
    return "Google Maps bu adresler arasında rota bulamadı. Başlangıç, varış ve durakları kontrol et.";
  }
  if (
    details.includes("google_maps_load")
    || details.includes("google_maps_script")
    || details.includes("google_maps_unavailable")
    || details.includes("google_routes_api_unavailable")
    || details.includes("ApiNotActivatedMapError")
    || details.includes("BillingNotEnabledMapError")
    || details.includes("InvalidKeyMapError")
    || details.includes("RefererNotAllowedMapError")
    || details.includes("ApiTargetBlockedMapError")
    || details.includes("REQUEST_DENIED")
  ) {
    return "Google Maps hesaplaması açılamadı. Maps JavaScript API ve Routes API'yi etkinleştir; faturalandırma ile bu sitenin API anahtarı izinlerini kontrol et.";
  }
  return "Google Maps rotayı hesaplayamadı. Adresleri kontrol et; Maps API'lerinin, faturalandırmanın ve anahtar izinlerinin açık olduğundan emin ol.";
}

async function calculateRouteEstimate() {
  window.clearTimeout(routeCalculationTimer);
  routeCalculationTimer = undefined;
  const form = document.querySelector("#route-form");
  const calculateButton = document.querySelector("#calculate-route");
  const start = form.elements.namedItem("start").value.trim();
  const destination = form.elements.namedItem("destination").value.trim();
  const departureValue = form.elements.namedItem("departureAt").value;
  const stops = readRouteStops();
  if (!start || !destination || stops.some((stop) => !stop)) {
    setRouteFormMessage("Başlangıç ve varış noktalarını doldur; eklediğin durakların adresini de yaz.", "error");
    return;
  }
  if (stops.length > MAX_ROUTE_STOPS) {
    setRouteFormMessage(`En fazla ${MAX_ROUTE_STOPS} durak ekleyebilirsin.`, "error");
    return;
  }
  const departure = departureValue ? new Date(departureValue) : null;
  if (departureValue && !Number.isFinite(departure.getTime())) {
    setRouteFormMessage("Geçerli bir çıkış tarihi ve saati seç.", "error");
    return;
  }

  const sequence = ++routeCalculationSequence;
  calculateButton.disabled = true;
  calculateButton.textContent = "Hesaplanıyor...";
  document.querySelector("#save-route").disabled = true;
  setRouteFormMessage("Adresler bulunuyor ve yol mesafesi hesaplanıyor...", "info");

  try {
    const Route = await loadGoogleRoutesLibrary();
    const request = {
      origin: start,
      destination,
      travelMode: "DRIVING",
      routingPreference: "TRAFFIC_UNAWARE",
      region: "TR",
      language: "tr",
      fields: ["distanceMeters", "durationMillis"],
    };
    if (stops.length) {
      request.intermediates = stops.map((location) => ({ location }));
    }
    const result = await Route.computeRoutes(request);
    const route = result.routes?.[0];
    if (
      !route
      || !Number.isFinite(route.distanceMeters)
      || !Number.isFinite(route.durationMillis)
    ) {
      throw new Error("google_route_not_found");
    }
    if (sequence !== routeCalculationSequence) {
      return;
    }
    const distanceKm = Math.round((route.distanceMeters / 1000) * 10) / 10;
    const durationMinutes = Math.max(1, Math.ceil(route.durationMillis / 60000));
    if (distanceKm < 0.1 || distanceKm > 20000 || durationMinutes > 100000) {
      throw new Error("route_out_of_range");
    }
    document.querySelector("#route-distance").value = distanceKm.toFixed(1);
    document.querySelector("#route-duration").value = String(durationMinutes);
    const arrival = updateEstimatedArrival();
    updateRouteSaveAvailability();
    setRouteFormMessage(
      `Rota hesaplandı: ${routeDistance(distanceKm)} · ${routeDuration(durationMinutes)} sürüş.${arrival
        ? ` Tahmini varış: ${routeDateTime(arrival)}.`
        : " Varış saatini görmek için çıkış tarih ve saatini seç."} Trafik ve duraklama süresi tahmine dahil değildir.`,
      "success",
    );
  } catch (error) {
    if (sequence !== routeCalculationSequence) {
      return;
    }
    console.error("Route estimate error:", error);
    setRouteFormMessage(getGoogleRouteErrorMessage(error), "error");
  } finally {
    if (sequence === routeCalculationSequence) {
      calculateButton.disabled = false;
      calculateButton.textContent = "Rotayı hesapla";
    }
  }
}

function scheduleRouteEstimate() {
  window.clearTimeout(routeCalculationTimer);
  const form = document.querySelector("#route-form");
  const start = form.elements.namedItem("start").value.trim();
  const destination = form.elements.namedItem("destination").value.trim();
  const stops = readRouteStops();
  if (start && destination && stops.every(Boolean)) {
    routeCalculationTimer = window.setTimeout(calculateRouteEstimate, 850);
  }
}

function resetRoutePlanningFields() {
  invalidateRouteEstimate();
  document.querySelector("#route-stops-list").replaceChildren();
  updateRouteStopLabels();
}

function initRoutePlanningForm() {
  const form = document.querySelector("#route-form");
  form.addEventListener("input", (event) => {
    if (event.target.matches("#route-start, #route-destination, .route-stop-input")) {
      invalidateRouteEstimate();
      scheduleRouteEstimate();
    } else if (event.target.matches("#route-departure")) {
      updateEstimatedArrival();
      updateRouteSaveAvailability();
      if (!document.querySelector("#route-duration").value) {
        scheduleRouteEstimate();
      }
    } else if (event.target.matches("#route-title")) {
      updateRouteSaveAvailability();
    }
  });
  form.addEventListener("change", (event) => {
    if (event.target.matches("#route-start, #route-destination, .route-stop-input")) {
      invalidateRouteEstimate();
      scheduleRouteEstimate();
    } else if (event.target.matches("#route-departure")) {
      updateEstimatedArrival();
      updateRouteSaveAvailability();
      if (!document.querySelector("#route-duration").value) {
        scheduleRouteEstimate();
      }
    } else if (event.target.matches("#route-title")) {
      updateRouteSaveAvailability();
    }
  });
  document.querySelector("#add-route-stop").addEventListener("click", () => {
    addRouteStopInput();
    invalidateRouteEstimate();
  });
  document.querySelector("#route-stops-list").addEventListener("click", (event) => {
    const button = event.target.closest(".route-remove-stop");
    if (!button) {
      return;
    }
    button.closest(".route-stop-row").remove();
    updateRouteStopLabels();
    invalidateRouteEstimate();
    scheduleRouteEstimate();
  });
  document.querySelector("#calculate-route").addEventListener("click", calculateRouteEstimate);
}

function submitRouteForm() {
  const form = document.querySelector("#route-form");
  const submitButton = document.querySelector("#save-route");
  let isSaving = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isSaving) {
      return;
    }
    const formData = new FormData(form);
    const distanceKm = Number(formData.get("distanceKm"));
    const durationMinutes = Number(formData.get("durationMinutes"));
    const title = String(formData.get("title")).trim();
    const start = String(formData.get("start")).trim();
    const destination = String(formData.get("destination")).trim();
    const stops = readRouteStops();
    const departureDate = new Date(String(formData.get("departureAt")));
    if (!title || !start || !destination) {
      setRouteFormMessage("Rota adı, başlangıç ve varış noktalarını doldur.", "error");
      return;
    }
    if (stops.length > MAX_ROUTE_STOPS || stops.some((stop) => !stop || stop.length > 100)) {
      setRouteFormMessage(`Durak adreslerini kontrol et; en fazla ${MAX_ROUTE_STOPS} durak ekleyebilirsin.`, "error");
      return;
    }
    if (!Number.isFinite(distanceKm) || distanceKm < 0.1 || distanceKm > 20000
      || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 100000) {
      setRouteFormMessage("Önce başlangıç, varış ve durakları kullanarak rotayı hesapla.", "error");
      return;
    }
    if (!Number.isFinite(departureDate.getTime())) {
      setRouteFormMessage("Yola çıkış tarihi ve saatini seç.", "error");
      return;
    }
    const estimatedArrival = new Date(departureDate.getTime() + durationMinutes * 60000);

    isSaving = true;
    submitButton.disabled = true;
    const wasEditing = Boolean(editingRouteId);
    setRouteFormMessage(wasEditing ? "Rota güncelleniyor..." : "Rota kaydediliyor...", "info");
    try {
      const routeDetails = {
        title,
        start,
        destination,
        stops,
        distanceKm,
        durationMinutes,
        departureAt: Timestamp.fromDate(departureDate),
        estimatedArrivalAt: Timestamp.fromDate(estimatedArrival),
        difficulty: String(formData.get("difficulty")),
        notes: String(formData.get("notes")).trim(),
      };
      if (wasEditing) {
        await updateDoc(doc(db, "routes", editingRouteId), routeDetails);
        editingRouteId = undefined;
      } else {
        await addDoc(collection(db, "routes"), {
          ownerId: currentUser.uid,
          authorName: getUserName(currentUser),
          authorPhotoUrl: currentUser.photoURL?.length <= 2048
            ? currentUser.photoURL || null
            : null,
          ...routeDetails,
          isPublic: formData.get("isPublic") === "on",
          status: "planned",
          actualDistanceKm: null,
          actualDurationMinutes: null,
          completedAt: null,
          createdAt: serverTimestamp(),
        });
      }
      form.reset();
      form.elements.namedItem("isPublic").disabled = false;
      submitButton.textContent = "Rotayı kaydet";
      resetRoutePlanningFields();
      setRouteFormMessage(wasEditing ? "Rota güncellendi." : "Rotan kaydedildi.", "success");
    } catch (error) {
      console.error(`Firebase route ${wasEditing ? "update" : "creation"} error:`, error);
      setRouteFormMessage(
        error?.code === "permission-denied"
          ? `Rota ${wasEditing ? "güncelleme" : "oluşturma"} izni yok. Güncel firestore.rules dosyasını Firebase'e yayımla.`
          : `Rota ${wasEditing ? "güncellenemedi" : "kaydedilemedi"}. Bilgileri ve Firebase bağlantısını kontrol et.`,
        "error",
      );
    } finally {
      isSaving = false;
      updateRouteSaveAvailability();
    }
  });
}

function updateTrackingDisplay() {
  if (!activeTracking) {
    return;
  }
  const elapsedSeconds = activeTracking.startedAt
    ? Math.floor((Date.now() - activeTracking.startedAt) / 1000)
    : 0;
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  document.querySelector("#tracking-duration").textContent =
    `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  document.querySelector("#tracking-distance").textContent =
    `${activeTracking.distanceKm.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} km`;
}

function clearActiveTracking() {
  if (activeTracking?.watchId != null) {
    navigator.geolocation.clearWatch(activeTracking.watchId);
  }
  window.clearInterval(trackingTimer);
  trackingTimer = undefined;
  activeTracking = undefined;
  document.querySelector("#route-tracker").hidden = true;
}

function startRouteTracking(routeId, title) {
  if (!navigator.geolocation) {
    showToast("Bu tarayıcı GPS konum takibini desteklemiyor.");
    return;
  }
  if (activeTracking) {
    showToast("Önce devam eden sürüşü tamamla veya takibi durdur.");
    return;
  }

  activeTracking = {
    routeId,
    startedAt: null,
    distanceKm: 0,
    lastPosition: null,
    watchId: null,
  };
  document.querySelector("#route-tracker").hidden = false;
  document.querySelector("#tracking-route-title").textContent = title;
  document.querySelector("#tracking-status").textContent = "GPS sinyali bekleniyor...";
  document.querySelector("#finish-route").disabled = true;
  updateTrackingDisplay();
  trackingTimer = window.setInterval(updateTrackingDisplay, 1000);

  activeTracking.watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (!activeTracking || position.coords.accuracy > 100) {
        if (activeTracking) {
          document.querySelector("#tracking-status").textContent =
            "GPS doğruluğu düşük; daha açık alanda sinyal bekleniyor.";
        }
        return;
      }

      const next = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      if (!activeTracking.startedAt) {
        activeTracking.startedAt = Date.now();
      }
      if (activeTracking.lastPosition) {
        const previous = activeTracking.lastPosition;
        const toRadians = (degrees) => degrees * Math.PI / 180;
        const latitudeDelta = toRadians(next.latitude - previous.latitude);
        const longitudeDelta = toRadians(next.longitude - previous.longitude);
        const haversine = Math.sin(latitudeDelta / 2) ** 2
          + Math.cos(toRadians(previous.latitude))
          * Math.cos(toRadians(next.latitude))
          * Math.sin(longitudeDelta / 2) ** 2;
        const segmentKm = 6371 * 2 * Math.atan2(
          Math.sqrt(haversine),
          Math.sqrt(1 - haversine),
        );
        if (segmentKm < 5) {
          activeTracking.distanceKm += segmentKm;
        }
      }
      activeTracking.lastPosition = next;
      document.querySelector("#tracking-status").textContent =
        "Sürüş kaydediliyor. Konum noktaları bu cihazda işlenir.";
      document.querySelector("#finish-route").disabled = false;
      updateTrackingDisplay();
    },
    (error) => {
      console.error("Browser route geolocation error:", error);
      const status = document.querySelector("#tracking-status");
      status.textContent = error.code === 1
        ? "Konum izni verilmedi. Tarayıcı ayarlarından izin ver veya sürüşü elle tamamla."
        : "GPS konumu alınamadı. Sinyali kontrol et veya sürüşü elle tamamla.";
    },
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
  );
}

async function finishTrackedRoute() {
  if (!activeTracking?.lastPosition) {
    showToast("Sürüşü tamamlamak için en az bir GPS konumu gerekli.");
    return;
  }
  const finishButton = document.querySelector("#finish-route");
  finishButton.disabled = true;
  document.querySelector("#tracking-status").textContent = "Sürüş tamamlanıyor...";
  const elapsedMinutes = Math.max(
    1,
    Math.round((Date.now() - activeTracking.startedAt) / 60000),
  );
  const actualDistanceKm = Math.round(activeTracking.distanceKm * 100) / 100;
  try {
    await updateDoc(doc(db, "routes", activeTracking.routeId), {
      status: "completed",
      actualDistanceKm,
      actualDurationMinutes: elapsedMinutes,
      completedAt: serverTimestamp(),
    });
    clearActiveTracking();
    showToast(`Sürüş tamamlandı · ${routeDistance(actualDistanceKm)} kaydedildi.`);
  } catch (error) {
    console.error("Firebase route completion error:", error);
    document.querySelector("#tracking-status").textContent =
      error?.code === "permission-denied"
        ? "Tamamlama izni yok. firestore.rules dosyasını Firebase'e yayımla."
        : "Sürüş kaydedilemedi. Bağlantını kontrol edip tekrar dene.";
    finishButton.disabled = false;
  }
}

async function completeRouteManually(routeId) {
  if (!window.confirm("Rotayı GPS ölçümü olmadan tamamlandı olarak işaretleyelim mi?")) {
    return;
  }
  try {
    await updateDoc(doc(db, "routes", routeId), {
      status: "completed",
      actualDistanceKm: null,
      actualDurationMinutes: null,
      completedAt: serverTimestamp(),
    });
    if (activeTracking?.routeId === routeId) {
      clearActiveTracking();
    }
    showToast("Rota tamamlandı olarak kaydedildi.");
  } catch (error) {
    console.error("Firebase manual route completion error:", error);
    showToast(error?.code === "permission-denied"
      ? "Tamamlama izni yok. firestore.rules dosyasını Firebase'e yayımla."
      : "Rota tamamlanamadı. Bağlantını kontrol edip tekrar dene.");
  }
}

async function shareRoute(routeId, title, start, destination) {
  const shareUrl = new URL("routes.html", window.location.href);
  shareUrl.hash = `route-${routeId}`;
  const shareData = {
    title: `Yoldaş rotası · ${title}`,
    text: `${start} → ${destination}`,
    url: shareUrl.href,
  };
  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(shareUrl.href);
      showToast("Rota bağlantısı panoya kopyalandı.");
    } else {
      showToast("Bu tarayıcı bağlantı paylaşımını desteklemiyor.");
    }
  } catch (error) {
    if (error?.name !== "AbortError") {
      console.error("Route sharing error:", error);
      showToast("Rota bağlantısı paylaşılamadı.");
    }
  }
}

function handleMyRouteActions() {
  myRouteList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const route = currentRouteData.get(button.dataset.routeId);
    if (!route) {
      showToast("Rota bilgisi bulunamadı. Listeyi yenile.");
      return;
    }
    button.disabled = true;
    try {
      switch (button.dataset.action) {
        case "track":
          button.disabled = false;
          startRouteTracking(button.dataset.routeId, route.title);
          return;
        case "complete":
          button.disabled = false;
          await completeRouteManually(button.dataset.routeId);
          return;
        case "share":
          button.disabled = false;
          await shareRoute(button.dataset.routeId, route.title, route.start, route.destination);
          return;
        case "publish":
          await updateDoc(doc(db, "routes", button.dataset.routeId), { isPublic: true });
          showToast("Rota artık topluluk tarafından görülebilir.");
          return;
        case "unpublish":
          await updateDoc(doc(db, "routes", button.dataset.routeId), { isPublic: false });
          showToast("Rota artık toplulukta görünmüyor.");
          return;
        case "delete":
          if (!window.confirm("Bu rotayı silmek istediğine emin misin?")) {
            button.disabled = false;
            return;
          }
          await deleteDoc(doc(db, "routes", button.dataset.routeId));
          if (activeTracking?.routeId === button.dataset.routeId) {
            clearActiveTracking();
          }
          showToast("Rota silindi.");
          return;
        default:
          button.disabled = false;
      }
    } catch (error) {
      console.error("Firebase route action error:", error);
      button.disabled = false;
      showToast(error?.code === "permission-denied"
        ? "Bu işlem için iznin yok. firestore.rules dosyasını Firebase'e yayımla."
        : "İşlem tamamlanamadı. Bağlantını kontrol edip tekrar dene.");
    }
  });
}

function handlePublicRouteActions() {
  publicRouteList.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const route = publicRouteData.get(button.dataset.routeId);
    if (!route) {
      showToast("Rota bilgisi bulunamadı.");
      return;
    }
    if (button.dataset.action === "copy") {
      window.location.href = `my-routes.html?copy=${encodeURIComponent(button.dataset.routeId)}`;
      return;
    }
    if (button.dataset.action === "share") {
      await shareRoute(button.dataset.routeId, route.title, route.start, route.destination);
      return;
    }
    if (button.dataset.action === "edit" && route.ownerId === currentUser.uid) {
      window.location.href = `my-routes.html?edit=${encodeURIComponent(button.dataset.routeId)}`;
      return;
    }
    if (button.dataset.action !== "unpublish" && button.dataset.action !== "delete") {
      return;
    }
    if (button.dataset.action === "delete"
      && !window.confirm("Bu rotayı tamamen silmek istiyor musun?")) {
      return;
    }

    button.disabled = true;
    try {
      if (button.dataset.action === "unpublish") {
        await updateDoc(doc(db, "routes", button.dataset.routeId), { isPublic: false });
        showToast("Rota paylaşımı durduruldu.");
      } else {
        await deleteDoc(doc(db, "routes", button.dataset.routeId));
        showToast("Rota ve paylaşımı silindi.");
      }
    } catch (error) {
      console.error("Firebase public route owner action error:", error);
      button.disabled = false;
      showToast(error?.code === "permission-denied"
        ? "Bu rotayı değiştirme iznin yok. Rota sahibi hesabıyla tekrar dene."
        : "Rota işlemi tamamlanamadı. Bağlantını kontrol et.");
    }
  });
}

const currentRouteData = new Map();
const publicRouteData = new Map();

async function prefillFromSharedRoute() {
  const searchParams = new URLSearchParams(window.location.search);
  const editRouteId = searchParams.get("edit");
  const copyRouteId = searchParams.get("copy");
  const routeId = editRouteId || copyRouteId;
  if (!routeId) {
    return;
  }
  try {
    const snapshot = await getDoc(doc(db, "routes", routeId));
    if (!snapshot.exists()) {
      showToast("Bu rota artık mevcut değil.");
      return;
    }
    const route = snapshot.data();
    if (editRouteId
      ? route.ownerId !== currentUser.uid || route.isPublic !== true || route.status !== "planned"
      : route.isPublic !== true) {
      showToast(editRouteId
        ? "Yalnızca kendi paylaşımda olan ve henüz tamamlanmamış rotanı düzenleyebilirsin."
        : "Bu rota artık paylaşılamıyor.");
      return;
    }
    const form = document.querySelector("#route-form");
    form.elements.namedItem("title").value = route.title;
    form.elements.namedItem("start").value = route.start;
    form.elements.namedItem("destination").value = route.destination;
    form.elements.namedItem("departureAt").value = localDateTimeValue(route.departureAt);
    form.elements.namedItem("difficulty").value = route.difficulty;
    form.elements.namedItem("notes").value = route.notes || "";
    form.elements.namedItem("isPublic").checked = editRouteId
      ? route.isPublic === true
      : false;
    form.elements.namedItem("isPublic").disabled = Boolean(editRouteId);
    (Array.isArray(route.stops) ? route.stops : []).forEach((stop) => addRouteStopInput(stop));
    invalidateRouteEstimate();
    scheduleRouteEstimate();
    if (editRouteId) {
      editingRouteId = routeId;
      document.querySelector("#save-route").textContent = "Değişiklikleri kaydet";
    }
    const message = document.querySelector("#route-form-message");
    message.textContent = editRouteId
      ? "Paylaşılan rotayı düzenliyorsun. Değişiklikler kaydedildiğinde toplulukta güncellenir."
      : "Rotanın ayrıntıları eklendi. Kaydetmeden önce düzenleyebilir, paylaşımı ayrıca açabilirsin.";
    message.dataset.state = "info";
    document.querySelector("#route-title").focus();
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete(editRouteId ? "edit" : "copy");
    window.history.replaceState(null, "", cleanUrl);
  } catch (error) {
    console.error(`Firebase shared route ${editRouteId ? "edit" : "copy"} error:`, error);
    showToast(editRouteId
      ? "Rota düzenleme bilgileri alınamadı. Bağlantıyı ve Firebase kurallarını kontrol et."
      : "Rota bilgileri alınamadı. Bağlantıyı ve Firebase kurallarını kontrol et.");
  }
}

function initMyRoutes() {
  initRoutePlanningForm();
  submitRouteForm();
  handleMyRouteActions();
  listenForMyRoutes();
  prefillFromSharedRoute();
  document.querySelector("#finish-route").addEventListener("click", finishTrackedRoute);
  document.querySelector("#cancel-tracking").addEventListener("click", () => {
    clearActiveTracking();
    showToast("GPS takibi durduruldu. Rota planlandı olarak kaldı.");
  });
  window.addEventListener("pagehide", clearActiveTracking);
}

function initPublicRoutes() {
  handlePublicRouteActions();
  listenForPublicRoutes();
}

function attachRouteData(snapshot, dataMap) {
  dataMap.clear();
  snapshot.docs.forEach((item) => dataMap.set(item.id, item.data()));
}

initDashboardShell(activePage, (user) => {
  currentUser = user;
  if (activePage === "routes") {
    initPublicRoutes();
  } else if (activePage === "my-routes") {
    initMyRoutes();
  }
});
