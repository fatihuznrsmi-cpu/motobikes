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
import { initDashboardShell, showToast } from "./dashboard-shell.js";

const db = getFirestore(app);
const activePage = document.body.dataset.page;
const publicRouteList = document.querySelector("#public-route-list");
const myRouteList = document.querySelector("#my-route-list");
const MAX_ROUTE_STOPS = 8;
const REST_STOP_INTERVAL_MINUTES = 120;
const REST_STOP_INTERVAL_TOLERANCE_MINUTES = 45;
const MAX_REST_STOP_SUGGESTIONS = 20;
let currentUser;
let activeTracking;
let trackingTimer;
let routeCalculationTimer;
let routeCalculationSequence = 0;
const routeGeocodeCache = new Map();
const routeGeocodePending = new Map();
let nominatimQueue = Promise.resolve();
let lastNominatimRequestAt = 0;
let lastCalculatedRouteCoordinates = [];
let lastCalculatedRouteDurationMinutes = null;
let restStopSuggestions = [];
let restStopSearchSequence = 0;
let leafletLoadPromise;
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

function routeAverageSpeedKmh(distanceKm, durationMinutes) {
  const distance = Number(distanceKm);
  const duration = Number(durationMinutes);
  if (!Number.isFinite(distance) || !Number.isFinite(duration) || distance <= 0 || duration <= 0) {
    return null;
  }
  return Math.round((distance * 60 / duration) * 10) / 10;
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

function createRouteIconButton(label, action, routeId) {
  const button = document.createElement("button");
  button.className = `route-icon-button${action === "delete" ? " is-danger" : ""}`;
  button.type = "button";
  button.dataset.action = action;
  button.dataset.routeId = routeId;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = action === "edit"
    ? '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12.8 4.2 3 3M3.5 16.5l3.4-.7L16 6.7a2.1 2.1 0 0 0-3-3l-9.1 9.1-.4 3.7Z"/></svg>'
    : '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m2.8 0-.7 11H5.9l-.7-11m3.3 3v5m3-5v5"/></svg>';
  return button;
}

function createRouteVisibilityButton(route, routeId) {
  const button = document.createElement("button");
  button.className = `route-visibility-button${route.isPublic ? " is-public" : " is-private"}`;
  button.type = "button";
  button.dataset.action = route.isPublic ? "unpublish" : "publish";
  button.dataset.routeId = routeId;
  button.setAttribute(
    "aria-label",
    route.isPublic ? "Rotayı gizli yap" : "Rotayı herkese aç",
  );
  button.innerHTML = route.isPublic
    ? '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="8" width="12" height="9" rx="2"/><path d="M7 8V6a3 3 0 0 1 6 0v2"/></svg>'
    : '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2 2 2 12 0 14M10 3c-2 2-2 12 0 14"/></svg>';
  const label = document.createElement("span");
  label.textContent = route.isPublic ? "Gizli yap" : "Herkese aç";
  button.append(label);
  return button;
}

function createRouteCard(item, isMine, showPublicOwnerActions = false) {
  const route = item.data();
  const card = document.createElement("article");
  card.className = "route-card";
  card.id = `route-${item.id}`;
  card.dataset.routeId = item.id;
  card.dataset.visibility = route.isPublic ? "public" : "private";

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
  const authorLabel = document.createElement(route.ownerId ? "a" : "strong");
  if (route.ownerId) {
    authorLabel.className = "profile-name-link";
    authorLabel.href = `profile.html?uid=${encodeURIComponent(route.ownerId)}`;
  }
  authorLabel.textContent = authorName;
  const createdLabel = document.createElement("small");
  createdLabel.textContent = routeDate(route.createdAt);
  authorDetails.append(authorLabel, createdLabel);
  identity.append(author, authorDetails);

  const statusGroup = document.createElement("div");
  statusGroup.className = "route-status-group";

  const status = document.createElement("span");
  status.className = `route-status-badge${route.status === "completed" ? " is-complete" : ""}`;
  status.textContent = route.status === "completed" ? "TAMAMLANDI" : "PLANLANDI";
  statusGroup.append(status);

  if (isMine && !showPublicOwnerActions) {
    statusGroup.append(createRouteVisibilityButton(route, item.id));
  } else if (showPublicOwnerActions && isMine) {
    statusGroup.append(createRouteVisibilityButton(route, item.id));
  } else {
    const visibility = document.createElement("span");
    visibility.className = `route-status-badge${route.isPublic ? " is-public" : " is-private"}`;
    visibility.textContent = route.isPublic ? "HERKESE AÇIK" : "GİZLİ";
    statusGroup.append(visibility);
  }
  header.append(identity, statusGroup);

  const title = document.createElement("h3");
  title.className = "route-card-title";
  title.textContent = route.title || "İsimsiz rota";

  const locations = document.createElement("p");
  locations.className = "route-card-locations";
  const start = document.createElement("span");
  start.className = "route-card-origin";
  start.textContent = route.start || "Başlangıç belirtilmedi";
  const arrow = document.createElement("span");
  arrow.className = "route-card-arrow";
  arrow.textContent = "→";
  const destination = document.createElement("span");
  destination.className = "route-card-destination";
  destination.textContent = route.destination || "Varış belirtilmedi";
  locations.append(start, arrow, destination);

  const metrics = document.createElement("div");
  metrics.className = "route-card-metrics";
  const distance = document.createElement("span");
  const distanceLabel = document.createElement("small");
  distanceLabel.textContent = route.status === "completed" && route.actualDistanceKm != null
    ? "Gerçekleşen"
    : "Planlanan";
  const distanceValue = document.createElement("strong");
  distanceValue.textContent = route.status === "completed" && route.actualDistanceKm != null
    ? routeDistance(route.actualDistanceKm)
    : routeDistance(route.distanceKm);
  distance.replaceChildren(distanceLabel, distanceValue);

  const duration = document.createElement("span");
  const durationLabel = document.createElement("small");
  durationLabel.textContent = route.status === "completed" && route.actualDurationMinutes != null
    ? "Süre"
    : "Tahmini süre";
  const durationValue = document.createElement("strong");
  durationValue.textContent = route.status === "completed" && route.actualDurationMinutes != null
    ? routeDuration(route.actualDurationMinutes)
    : routeDuration(route.durationMinutes);
  duration.replaceChildren(durationLabel, durationValue);

  const hasActualRouteMetrics = route.status === "completed"
    && route.actualDistanceKm != null
    && route.actualDurationMinutes != null
    && Number(route.actualDurationMinutes) > 0;
  const averageSpeedKmh = routeAverageSpeedKmh(
    hasActualRouteMetrics ? route.actualDistanceKm : route.distanceKm,
    hasActualRouteMetrics ? route.actualDurationMinutes : route.durationMinutes,
  );
  const averageSpeed = document.createElement("span");
  if (averageSpeedKmh != null) {
    const averageSpeedLabel = document.createElement("small");
    averageSpeedLabel.textContent = "Ortalama hız";
    const averageSpeedValue = document.createElement("strong");
    averageSpeedValue.textContent = `${averageSpeedKmh.toLocaleString("tr-TR", {
      maximumFractionDigits: 1,
    })} km/sa`;
    averageSpeed.replaceChildren(averageSpeedLabel, averageSpeedValue);
  }
  const difficulty = document.createElement("span");
  const difficultyLabel = document.createElement("small");
  difficultyLabel.textContent = "Zorluk";
  const difficultyValue = document.createElement("strong");
  difficultyValue.textContent = route.difficulty || "Orta";
  difficulty.replaceChildren(difficultyLabel, difficultyValue);
  metrics.append(distance, duration);
  if (averageSpeedKmh != null) {
    metrics.append(averageSpeed);
  }
  metrics.append(difficulty);

  const notes = document.createElement("p");
  notes.className = "route-card-notes";
  notes.textContent = route.notes || "Bu rota için ek not yok.";

  const planTime = document.createElement("p");
  planTime.className = "route-card-plan-time";
  const departureText = routeDateTime(route.departureAt);
  const arrivalText = routeDateTime(route.estimatedArrivalAt);
  if (departureText && arrivalText) {
    const departureLabel = document.createElement("span");
    const departureMark = document.createElement("i");
    departureMark.textContent = "ÇIKIŞ";
    departureLabel.append(departureMark, document.createTextNode(departureText));

    const arrivalLabel = document.createElement("span");
    const arrivalMark = document.createElement("i");
    arrivalMark.textContent = "VARIŞ";
    arrivalLabel.append(arrivalMark, document.createTextNode(arrivalText));

    planTime.replaceChildren(departureLabel, arrivalLabel);
  }

  const stopList = Array.isArray(route.stops) ? route.stops.filter((stop) => typeof stop === "string") : [];
  const stops = document.createElement("p");
  stops.className = "route-card-stops";
  stops.textContent = stopList.length
    ? `Duraklama noktaları: ${stopList.join(" · ")}`
    : "";

  const mapLink = document.createElement("a");
  mapLink.className = "page-link-button";
  if (route.start && route.destination) {
    mapLink.href = googleMapsDirectionsUrl(route.start, route.destination, stopList);
  } else {
    const mapUrl = new URL("https://www.google.com/maps/search/");
    mapUrl.searchParams.set("api", "1");
    mapUrl.searchParams.set("query", route.start || route.destination || route.title || "Türkiye");
    mapLink.href = mapUrl.href;
  }
  mapLink.target = "_blank";
  mapLink.rel = "noopener noreferrer";
  const mapLinkLabel = document.createElement("span");
  mapLinkLabel.textContent = "Maps'ta Aç";
  mapLink.replaceChildren(mapLinkLabel);

  const actions = document.createElement("div");
  actions.className = "route-actions";
  actions.append(mapLink);
  if (isMine) {
    if (!showPublicOwnerActions && route.status !== "completed") {
      actions.append(
        createRouteButton("GPS ile sürüşe başla", "track", item.id),
        createRouteButton("Sürüşü tamamla", "complete", item.id, true),
      );
    }
    if (showPublicOwnerActions) {
      actions.append(
        createRouteButton("Bağlantıyı paylaş", "share", item.id),
      );
    }
  } else {
    actions.append(
      createRouteButton("Planıma kopyala", "copy", item.id),
      createRouteButton("Bağlantıyı paylaş", "share", item.id, true),
    );
  }

  const titleRow = document.createElement("div");
  titleRow.className = "route-card-title-row";
  titleRow.append(title);
  if (isMine) {
    const titleActions = document.createElement("div");
    titleActions.className = "route-card-title-actions";
    if (route.status === "planned") {
      titleActions.append(createRouteIconButton("Rotayı düzenle", "edit", item.id));
    }
    titleActions.append(createRouteIconButton("Rotayı sil", "delete", item.id));
    titleRow.append(titleActions);
  }

  const summary = document.createElement("div");
  summary.className = "route-card-summary";
  summary.append(titleRow, locations);

  const details = document.createElement("div");
  details.className = "route-card-details";
  details.append(metrics);
  if (planTime.textContent) {
    details.append(planTime);
  }
  if (stops.textContent) {
    details.append(stops);
  }
  if (route.notes) {
    details.append(notes);
  }

  card.append(header, summary, details, actions);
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
  let activeFilter = "all";
  let myRoutes = [];

  const renderMyRoutes = () => {
    const planned = myRoutes.filter((item) => item.data().status === "planned");
    const publicRoutes = myRoutes.filter((item) => item.data().isPublic === true);
    const completed = myRoutes.filter((item) => item.data().status === "completed");

    document.querySelector("#my-routes-total").textContent = String(myRoutes.length);
    document.querySelector("#my-routes-planned").textContent = String(planned.length);
    document.querySelector("#my-routes-public").textContent = String(publicRoutes.length);
    document.querySelector("#my-routes-completed").textContent = String(completed.length);

    const filteredRoutes = myRoutes.filter((item) => {
      const route = item.data();
      if (activeFilter === "planned") return route.status === "planned";
      if (activeFilter === "public") return route.isPublic === true;
      if (activeFilter === "completed") return route.status === "completed";
      return true;
    });

    myRouteList.replaceChildren(...filteredRoutes.map((item) => createRouteCard(item, true)));
    myRouteList.hidden = filteredRoutes.length === 0;
    empty.hidden = filteredRoutes.length > 0;
    empty.querySelector("strong").textContent = myRoutes.length === 0
      ? "Henüz kayıtlı rotan yok"
      : "Bu filtrede rota bulunamadı";
    empty.querySelector("p").textContent = myRoutes.length === 0
      ? "Yukarıdaki formdan ilk rotanı planla."
      : "Farklı bir filtre seçerek diğer rotalarını gör.";
  };

  document.querySelectorAll("[data-route-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.routeFilter;
      document.querySelectorAll("[data-route-filter]").forEach((filterButton) => {
        const isActive = filterButton === button;
        filterButton.classList.toggle("active", isActive);
        filterButton.setAttribute("aria-pressed", String(isActive));
      });
      renderMyRoutes();
    });
  });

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
      myRoutes = routes;
      attachRouteData(snapshot, currentRouteData);
      renderMyRoutes();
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
    input.labels[0].firstChild.textContent = `Duraklama ${index + 1} adresi `;
  });
  document.querySelector("#route-stops-empty").hidden = inputs.length > 0;
  document.querySelector("#add-route-stop").disabled = inputs.length >= MAX_ROUTE_STOPS;
  updateRestStopSuggestionButtons();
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
  input.placeholder = "Duraklama adresi veya yer adı";
  input.value = value;
  input.required = true;
  const remove = document.createElement("button");
  remove.className = "page-button page-button-secondary route-remove-stop";
  remove.type = "button";
  remove.textContent = "Kaldır";
  remove.setAttribute("aria-label", "Bu duraklama noktasını kaldır");
  label.append(document.createTextNode(`Duraklama ${inputs.length + 1} adresi `), input);
  row.append(label, remove);
  document.querySelector("#route-stops-list").append(row);
  updateRouteStopLabels();
}

function readRouteStops() {
  return routeStopInputs().map((input) => input.value.trim());
}

function updateRestStopSuggestionButtons() {
  const stopLimitReached = routeStopInputs().length >= MAX_ROUTE_STOPS;
  document.querySelectorAll(".rest-stop-add").forEach((button) => {
    const suggestion = restStopSuggestions[Number(button.dataset.suggestionIndex)];
    button.disabled = stopLimitReached || suggestion?.added === true;
    button.textContent = suggestion?.added ? "Eklendi" : "Duraklama noktası ekle";
  });
}

function addSuggestedRestStop(button) {
  const suggestion = restStopSuggestions[Number(button.dataset.suggestionIndex)];
  if (!suggestion || suggestion.added) {
    return;
  }
  if (routeStopInputs().length >= MAX_ROUTE_STOPS) {
    setRestStopsStatus(`En fazla ${MAX_ROUTE_STOPS} duraklama noktası ekleyebilirsin.`, "error");
    updateRestStopSuggestionButtons();
    return;
  }

  const [longitude, latitude] = suggestion.coordinates;
  const coordinateSuffix = ` (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`;
  const label = [suggestion.name, suggestion.locality].filter(Boolean).join(", ");
  const stopValue = `${label.slice(0, 100 - coordinateSuffix.length).trim() || suggestion.category}${coordinateSuffix}`;
  addRouteStopInput(stopValue);
  suggestion.added = true;
  invalidateRouteEstimate({ preserveRestStops: true });
  updateRestStopSuggestionButtons();
  const message = `${suggestion.name} duraklama noktalarına eklendi. Konumu değiştirmek için sondaki koordinatları düzenle veya sil, sonra rotayı hesapla.`;
  setRestStopsStatus(message, "info");
  setRouteFormMessage(message, "info");
}

function clearRestStopSuggestions() {
  restStopSearchSequence += 1;
  restStopSuggestions = [];
  document.querySelector("#rest-stops-suggestions").replaceChildren();
  const status = document.querySelector("#rest-stops-status");
  status.textContent = "";
  status.hidden = true;
}

function getCoordinatesFromStopLabel(address) {
  const match = address.match(/\((-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)$/);
  if (!match) {
    return null;
  }
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return Number.isFinite(latitude)
    && latitude >= -90
    && latitude <= 90
    && Number.isFinite(longitude)
    && longitude >= -180
    && longitude <= 180
    ? [longitude, latitude]
    : null;
}

function googleMapsLocationValue(location) {
  const coordinates = getCoordinatesFromStopLabel(location);
  return coordinates
    ? `${coordinates[1]},${coordinates[0]}`
    : location;
}

function googleMapsDirectionsUrl(origin, destination, stops = []) {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("origin", origin);
  url.searchParams.set("destination", destination);
  url.searchParams.set("travelmode", "driving");
  const waypoints = stops.map(googleMapsLocationValue).filter(Boolean);
  if (waypoints.length) {
    url.searchParams.set("waypoints", waypoints.join("|"));
  }
  return url.href;
}

function setRestStopsStatus(text, state = "info") {
  const status = document.querySelector("#rest-stops-status");
  status.textContent = text;
  status.dataset.state = state;
  status.hidden = !text;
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

function invalidateRouteEstimate({ preserveRestStops = false } = {}) {
  window.clearTimeout(routeCalculationTimer);
  routeCalculationTimer = undefined;
  routeCalculationSequence += 1;
  lastCalculatedRouteCoordinates = [];
  lastCalculatedRouteDurationMinutes = null;
  document.querySelector("#find-rest-stops").disabled = true;
  if (!preserveRestStops) {
    clearRestStopSuggestions();
  }
  document.querySelector("#route-distance").value = "";
  document.querySelector("#route-duration").value = "";
  document.querySelector("#route-average-speed").value = "";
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
  const averageSpeedKmh = Number(form.elements.namedItem("averageSpeedKmh").value);
  const routeIsValid = Number.isFinite(distanceKm)
    && distanceKm >= 0.1
    && distanceKm <= 20000
    && Number.isInteger(durationMinutes)
    && durationMinutes >= 1
    && durationMinutes <= 100000
    && Number.isFinite(averageSpeedKmh)
    && averageSpeedKmh >= 0.1
    && averageSpeedKmh <= 400;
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

function queueNominatimRequest(requestCallback) {
  const request = nominatimQueue.then(async () => {
    const wait = Math.max(0, 1100 - (Date.now() - lastNominatimRequestAt));
    if (wait > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, wait));
    }
    lastNominatimRequestAt = Date.now();
    return requestCallback();
  });
  nominatimQueue = request.then(() => undefined, () => undefined);
  return request;
}

function geocodeRouteAddress(address) {
  const stopCoordinates = getCoordinatesFromStopLabel(address);
  if (stopCoordinates) {
    return Promise.resolve(stopCoordinates);
  }
  const cacheKey = address.trim().toLocaleLowerCase("tr-TR");
  const cachedCoordinates = routeGeocodeCache.get(cacheKey);
  if (cachedCoordinates) {
    return Promise.resolve(cachedCoordinates);
  }
  const pendingRequest = routeGeocodePending.get(cacheKey);
  if (pendingRequest) {
    return pendingRequest;
  }

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "tr");
  url.searchParams.set("accept-language", "tr");
  url.searchParams.set("q", address.trim());

  const nominatimRequest = queueNominatimRequest(async () => {
    const response = await fetchRouteProvider(url, "nominatim", {
      referrerPolicy: "strict-origin-when-cross-origin",
    });
    if (!response.ok) {
      throw new Error(`nominatim_http_${response.status}`);
    }

    const result = await readProviderJson(response, "nominatim");
    if (!Array.isArray(result)) {
      throw new Error("nominatim_response_error");
    }
    const firstResult = result[0];
    const coordinates = firstResult
      ? [Number(firstResult.lon), Number(firstResult.lat)]
      : null;
    return (
      coordinates
      && Number.isFinite(coordinates[0])
      && Number.isFinite(coordinates[1])
    )
      ? coordinates
      : null;
  });

  const request = nominatimRequest.then(
    async (nominatimCoordinates) => nominatimCoordinates || geocodeWithPhoton(address),
    async (nominatimError) => {
      console.warn("Nominatim geocoding failed; trying Photon:", nominatimError);
      try {
        return await geocodeWithPhoton(address);
      } catch (photonError) {
        throw new Error(
          `address_search_failed: ${nominatimError?.message || "nominatim_unknown"}; ${photonError?.message || "photon_unknown"}`,
        );
      }
    },
  ).then((coordinates) => {
    if (
      !coordinates
      || !Number.isFinite(coordinates[0])
      || !Number.isFinite(coordinates[1])
    ) {
      throw new Error("photon_location_not_found");
    }
    routeGeocodeCache.set(cacheKey, coordinates);
    return coordinates;
  });
  routeGeocodePending.set(cacheKey, request);
  request.then(
    () => routeGeocodePending.delete(cacheKey),
    () => routeGeocodePending.delete(cacheKey),
  );
  return request;
}

async function fetchRouteProvider(url, provider, options) {
  const requestOptions = options || {};
  const controller = requestOptions.signal ? null : new AbortController();
  let timedOut = false;
  const timeout = controller
    ? window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000)
    : null;

  try {
    return await fetch(url, {
      ...requestOptions,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (error) {
    throw new Error(timedOut
      ? `${provider}_timeout`
      : `${provider}_network_error: ${error?.message || "unknown"}`);
  } finally {
    if (timeout !== null) {
      window.clearTimeout(timeout);
    }
  }
}

async function readProviderJson(response, provider) {
  try {
    return await response.json();
  } catch {
    throw new Error(`${provider}_response_error`);
  }
}

async function geocodeWithPhoton(address) {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", address.trim());
  url.searchParams.set("limit", "5");
  url.searchParams.set("lang", "tr");
  url.searchParams.set("lat", "39");
  url.searchParams.set("lon", "35");
  url.searchParams.set("zoom", "4");
  const response = await fetchRouteProvider(url, "photon", {
    referrerPolicy: "strict-origin-when-cross-origin",
  });
  if (!response.ok) {
    throw new Error(`photon_http_${response.status}`);
  }

  const result = await readProviderJson(response, "photon");
  if (!result || !Array.isArray(result.features)) {
    throw new Error("photon_response_error");
  }
  const turkishResult = result.features?.find((feature) => (
    String(feature.properties?.countrycode || "").toUpperCase() === "TR"
    && Array.isArray(feature.geometry?.coordinates)
    && feature.geometry.coordinates.length >= 2
    && Number.isFinite(feature.geometry.coordinates[0])
    && Number.isFinite(feature.geometry.coordinates[1])
  ));
  if (!turkishResult) {
    throw new Error("photon_location_not_found");
  }
  return turkishResult.geometry.coordinates;
}

async function calculateOpenStreetMapRoute(coordinates) {
  const path = coordinates.map((coordinate) => coordinate.join(",")).join(";");
  const endpoints = [
    "https://router.project-osrm.org/route/v1/driving/",
    "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
  ];
  let lastError;

  for (const endpoint of endpoints) {
    const url = new URL(`${endpoint}${path}`);
    url.searchParams.set("overview", "full");
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("steps", "false");

    try {
      const response = await fetchRouteProvider(url, "osrm");
      if (!response.ok) {
        throw new Error(`osrm_http_${response.status}`);
      }

      const result = await readProviderJson(response, "osrm");
      if (!result || typeof result !== "object") {
        throw new Error("osrm_response_error");
      }
      if (result.code !== "Ok") {
        const routeError = String(result.code || "unknown").toLowerCase().replace(/[^a-z0-9]+/g, "_");
        throw new Error(`osrm_${routeError}`);
      }
      const summary = result.routes?.[0];
      if (
        !summary
        || !Number.isFinite(summary.distance)
        || !Number.isFinite(summary.duration)
        || !Array.isArray(summary.geometry?.coordinates)
        || summary.geometry.coordinates.length < 2
      ) {
        throw new Error("osrm_route_not_found");
      }
      return {
        distance: summary.distance,
        duration: summary.duration,
        coordinates: summary.geometry.coordinates,
      };
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("osrm_route_not_found");
}

function distanceBetweenCoordinatesMeters(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(second[1] - first[1]);
  const longitudeDifference = radians(second[0] - first[0]);
  const firstLatitude = radians(first[1]);
  const secondLatitude = radians(second[1]);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(firstLatitude)
      * Math.cos(secondLatitude)
      * Math.sin(longitudeDifference / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function sampleRouteCoordinatesForRestStops(coordinates) {
  if (coordinates.length < 2) {
    throw new Error("rest_stop_route_unavailable");
  }
  const cumulativeDistances = [0];
  for (let index = 1; index < coordinates.length; index += 1) {
    cumulativeDistances.push(
      cumulativeDistances[index - 1]
      + distanceBetweenCoordinatesMeters(coordinates[index - 1], coordinates[index]),
    );
  }
  const routeDistanceMeters = cumulativeDistances[cumulativeDistances.length - 1];
  const sampleCount = Math.min(80, Math.max(2, Math.ceil(routeDistanceMeters / 6000) + 1));
  const samples = [];
  let segmentIndex = 1;

  for (let index = 0; index < sampleCount; index += 1) {
    const targetDistance = routeDistanceMeters * index / (sampleCount - 1);
    while (
      segmentIndex < cumulativeDistances.length - 1
      && cumulativeDistances[segmentIndex] < targetDistance
    ) {
      segmentIndex += 1;
    }
    const segmentStartDistance = cumulativeDistances[segmentIndex - 1];
    const segmentEndDistance = cumulativeDistances[segmentIndex];
    const segmentLength = segmentEndDistance - segmentStartDistance;
    const segmentProgress = segmentLength
      ? (targetDistance - segmentStartDistance) / segmentLength
      : 0;
    const start = coordinates[segmentIndex - 1];
    const end = coordinates[segmentIndex];
    samples.push([
      start[0] + (end[0] - start[0]) * segmentProgress,
      start[1] + (end[1] - start[1]) * segmentProgress,
    ]);
  }

  return samples;
}

function getRestStopSearchRadius(coordinates, sampleCount) {
  const routeDistanceMeters = coordinates.slice(1).reduce(
    (distance, coordinate, index) => (
      distance + distanceBetweenCoordinatesMeters(coordinates[index], coordinate)
    ),
    0,
  );
  const sampleSpacingMeters = routeDistanceMeters / (sampleCount - 1);
  return Math.min(10000, Math.max(3500, Math.ceil(sampleSpacingMeters / 2 + 1000)));
}

async function fetchRestStopElements(query) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 12000);

  try {
    const response = await fetchRouteProvider(
      "https://overpass-api.de/api/interpreter",
      "overpass",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      throw new Error(`overpass_http_${response.status}`);
    }

    const result = await readProviderJson(response, "overpass");
    if (result.remark || !Array.isArray(result.elements)) {
      throw new Error("overpass_response_error");
    }
    return result.elements;
  } catch (error) {
    throw timedOut ? new Error("overpass_timeout") : error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function routeSearchViewbox(coordinates, radiusMeters) {
  const bounds = coordinates.reduce((result, [longitude, latitude]) => ({
    west: Math.min(result.west, longitude),
    north: Math.max(result.north, latitude),
    east: Math.max(result.east, longitude),
    south: Math.min(result.south, latitude),
  }), {
    west: Infinity,
    north: -Infinity,
    east: -Infinity,
    south: Infinity,
  });
  const latitudePadding = radiusMeters / 111320;
  const middleLatitude = (bounds.north + bounds.south) / 2;
  const longitudePadding = radiusMeters
    / (111320 * Math.max(0.1, Math.cos(middleLatitude * Math.PI / 180)));
  return [
    bounds.west - longitudePadding,
    bounds.north + latitudePadding,
    bounds.east + longitudePadding,
    bounds.south - latitudePadding,
  ].map((coordinate) => coordinate.toFixed(5)).join(",");
}

async function searchNominatimRestStops(coordinates, radiusMeters) {
  const viewbox = routeSearchViewbox(coordinates, radiusMeters);
  const categories = [
    { query: "rest area", types: ["rest_area", "services"] },
  ];
  const elements = [];

  for (const category of categories) {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "50");
    url.searchParams.set("countrycodes", "tr");
    url.searchParams.set("bounded", "1");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("viewbox", viewbox);
    url.searchParams.set("q", category.query);

    const places = await queueNominatimRequest(async () => {
      const response = await fetchRouteProvider(url, "nominatim");
      if (!response.ok) {
        throw new Error(`nominatim_http_${response.status}`);
      }
      const result = await readProviderJson(response, "nominatim");
      if (!Array.isArray(result)) {
        throw new Error("nominatim_response_error");
      }
      return result;
    });

    places.forEach((place) => {
      if (place.category !== "highway" || !category.types.includes(place.type)) {
        return;
      }
      const latitude = Number(place.lat);
      const longitude = Number(place.lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return;
      }
      elements.push({
        type: place.osm_type || "node",
        id: place.osm_id || place.place_id,
        lat: latitude,
        lon: longitude,
        tags: {
          highway: place.type,
          name: place.name || place.display_name,
          "addr:city": place.address?.city
            || place.address?.town
            || place.address?.village
            || place.address?.suburb
            || "",
        },
      });
    });
  }

  return elements;
}

function createRestStopSuggestions(elements, samples, radiusMeters) {
  const uniqueElements = new Map();
  elements.forEach((element) => {
    const key = `${element.type}/${element.id}`;
    if (!uniqueElements.has(key)) {
      uniqueElements.set(key, element);
    }
  });

  const suggestions = [];
  uniqueElements.forEach((element) => {
    const tags = element.tags || {};
    if (tags.highway !== "services" && tags.highway !== "rest_area") {
      return;
    }
    const category = tags.highway === "services"
      ? "Yol üzeri servis tesisi"
      : "Yol dinlenme alanı";

    const latitude = Number(element.lat ?? element.center?.lat);
    const longitude = Number(element.lon ?? element.center?.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return;
    }
    const coordinates = [longitude, latitude];
    let nearestRoutePointIndex = 0;
    let distanceFromRouteMeters = Infinity;
    samples.forEach((sample, index) => {
      const distance = distanceBetweenCoordinatesMeters(sample, coordinates);
      if (distance < distanceFromRouteMeters) {
        distanceFromRouteMeters = distance;
        nearestRoutePointIndex = index;
      }
    });
    if (distanceFromRouteMeters > radiusMeters) {
      return;
    }

    const locality = tags["addr:city"]
      || tags["addr:town"]
      || tags["addr:village"]
      || tags["addr:suburb"]
      || "";
    suggestions.push({
      id: `${element.type}/${element.id}`,
      name: tags.name || tags.brand || tags.operator || category,
      category,
      locality,
      coordinates,
      distanceFromRouteMeters,
      routeProgress: nearestRoutePointIndex / (samples.length - 1),
    });
  });

  return suggestions
    .sort((first, second) => first.routeProgress - second.routeProgress
      || first.distanceFromRouteMeters - second.distanceFromRouteMeters);
}

function selectRestStopsAtIntervals(suggestions, durationMinutes) {
  if (durationMinutes < REST_STOP_INTERVAL_MINUTES) {
    return [];
  }

  const targets = [];
  for (
    let targetMinutes = REST_STOP_INTERVAL_MINUTES;
    targetMinutes < durationMinutes - 30;
    targetMinutes += REST_STOP_INTERVAL_MINUTES
  ) {
    targets.push(targetMinutes);
  }
  if (!targets.length) {
    targets.push(durationMinutes - 15);
  }

  const selected = [];
  targets.forEach((targetMinutes) => {
    const candidates = suggestions
      .filter((suggestion) => (
        Math.abs(suggestion.routeProgress * durationMinutes - targetMinutes)
          <= REST_STOP_INTERVAL_TOLERANCE_MINUTES
        && selected.every((selectedSuggestion) => (
          Math.abs(suggestion.routeProgress - selectedSuggestion.routeProgress)
            * durationMinutes >= REST_STOP_INTERVAL_MINUTES
        ))
      ))
      .sort((first, second) => (
        Math.abs(first.routeProgress * durationMinutes - targetMinutes)
          - Math.abs(second.routeProgress * durationMinutes - targetMinutes)
        || first.distanceFromRouteMeters - second.distanceFromRouteMeters
      ));
    if (candidates[0]) {
      selected.push(candidates[0]);
    }
  });
  return selected
    .sort((first, second) => first.routeProgress - second.routeProgress)
    .slice(0, MAX_REST_STOP_SUGGESTIONS)
    .map((suggestion) => ({
      ...suggestion,
      routeTimeMinutes: Math.round(suggestion.routeProgress * durationMinutes),
    }));
}

async function findRestStopsNearRoute(coordinates, durationMinutes) {
  if (durationMinutes < REST_STOP_INTERVAL_MINUTES) {
    return [];
  }

  const samples = sampleRouteCoordinatesForRestStops(coordinates);
  const radiusMeters = getRestStopSearchRadius(coordinates, samples.length);
  let suggestions = [];
  let nominatimError;

  try {
    const elements = await searchNominatimRestStops(coordinates, radiusMeters);
    suggestions = createRestStopSuggestions(elements, samples, radiusMeters);
  } catch (error) {
    nominatimError = error;
    console.warn("Nominatim POI search failed; trying Overpass:", error);
  }

  if (!suggestions.length) {
    const selectors = samples.map(([longitude, latitude]) => (
      `nwr(around:${radiusMeters},${latitude.toFixed(5)},${longitude.toFixed(5)})[highway~"^(services|rest_area)$"];`
    ));
    const query = `[out:json][timeout:12];\n(\n${selectors.join("\n")}\n);\nout center tags;`;
    try {
      const elements = await fetchRestStopElements(query);
      suggestions = createRestStopSuggestions(elements, samples, radiusMeters);
    } catch (overpassError) {
      const sourceErrors = [nominatimError?.message, overpassError?.message].filter(Boolean);
      throw new Error(`rest_stop_search_failed: ${sourceErrors.join("; ") || "unknown"}`);
    }
  }

  return selectRestStopsAtIntervals(suggestions, durationMinutes);
}

function renderRestStopSuggestions() {
  const container = document.querySelector("#rest-stops-suggestions");
  const fragment = document.createDocumentFragment();
  restStopSuggestions.forEach((suggestion, index) => {
    const card = document.createElement("article");
    card.className = "rest-stop-suggestion";
    const details = document.createElement("div");
    details.className = "rest-stop-suggestion-details";
    const name = document.createElement("strong");
    name.textContent = suggestion.name;
    const distance = suggestion.distanceFromRouteMeters < 1000
      ? "Rota üzerinde"
      : `${(suggestion.distanceFromRouteMeters / 1000).toLocaleString("tr-TR", {
        maximumFractionDigits: 1,
      })} km rota yakını`;
    const metadata = document.createElement("small");
    metadata.textContent = [
      suggestion.category,
      suggestion.locality,
      `Yaklaşık ${routeDuration(suggestion.routeTimeMinutes)} sürüş`,
      distance,
    ]
      .filter(Boolean)
      .join(" · ");
    details.append(name, metadata);

    const addButton = document.createElement("button");
    addButton.className = "page-button page-button-secondary rest-stop-add";
    addButton.type = "button";
    addButton.dataset.suggestionIndex = String(index);
    addButton.textContent = "Duraklama noktası ekle";
    card.append(details, addButton);
    fragment.append(card);
  });
  container.replaceChildren(fragment);
  container.hidden = restStopSuggestions.length === 0;
  updateRestStopSuggestionButtons();
}

async function findRestStopsAlongRoute() {
  if (lastCalculatedRouteCoordinates.length < 2) {
    setRestStopsStatus("Önce rotayı hesapla.", "error");
    return;
  }
  if (lastCalculatedRouteDurationMinutes < REST_STOP_INTERVAL_MINUTES) {
    setRestStopsStatus("Tesis önerileri yalnızca tahmini sürüş süresi 2 saat veya daha uzun rotalarda gösterilir.", "info");
    return;
  }

  const routeSequence = routeCalculationSequence;
  const searchSequence = ++restStopSearchSequence;
  const routeCoordinates = lastCalculatedRouteCoordinates;
  const button = document.querySelector("#find-rest-stops");
  button.disabled = true;
  button.textContent = "Tesisler aranıyor...";
  restStopSuggestions = [];
  renderRestStopSuggestions();
  setRestStopsStatus("Rota üzerindeki belirlenmiş dinlenme ve servis alanları aranıyor; her 2 saatlik sürüş aralığı için en yakını önerilecek...", "info");

  try {
    const suggestions = await findRestStopsNearRoute(
      routeCoordinates,
      lastCalculatedRouteDurationMinutes,
    );
    if (searchSequence !== restStopSearchSequence || routeSequence !== routeCalculationSequence) {
      return;
    }
    restStopSuggestions = suggestions;
    renderRestStopSuggestions();
    setRestStopsStatus(
      suggestions.length
        ? `${suggestions.length} yol dinlenme/servis tesisi bulundu. İstediklerini elle duraklama noktası olarak ekleyebilirsin.`
        : "Bu güzergâhta 2 saatlik mola aralıklarına yakın, OpenStreetMap'te yol dinlenme/servis alanı olarak kayıtlı tesis bulunamadı.",
      suggestions.length ? "success" : "info",
    );
  } catch (error) {
    if (searchSequence !== restStopSearchSequence || routeSequence !== routeCalculationSequence) {
      return;
    }
    console.error("Rest stop suggestions error:", error);
    setRestStopsStatus(getRouteErrorMessage(error), "error");
  } finally {
    if (searchSequence === restStopSearchSequence) {
      button.disabled = lastCalculatedRouteCoordinates.length < 2
        || lastCalculatedRouteDurationMinutes < REST_STOP_INTERVAL_MINUTES;
      button.textContent = "Rota üzerindeki tesisleri öner";
    }
  }
}

function getRouteErrorMessage(error) {
  const details = `${error?.code || ""} ${error?.status || ""} ${error?.message || ""}`.toUpperCase();
  if (details.includes("ROUTE_OUT_OF_RANGE")) {
    return "Rota desteklenen mesafe veya süre sınırının dışında.";
  }
  if (details.includes("ADDRESS_SEARCH_FAILED")) {
    return "Nominatim ve Photon adres arama servisleri yanıt vermedi. Bağlantını kontrol edip biraz sonra yeniden dene.";
  }
  if (details.includes("PHOTON_LOCATION_NOT_FOUND")) {
    return "Nominatim ve Photon bu adresi Türkiye'de bulamadı. İl, ilçe ve mümkünse mahalle veya cadde bilgisi ekleyip yeniden dene.";
  }
  if (details.includes("OSRM_NOSEGMENT")) {
    return "Bir noktanın yakınında sürülebilir yol bulunamadı. Duraklama adresini veya sondaki koordinatları düzenleyip yeniden dene.";
  }
  if (
    details.includes("OSRM_INVALIDQUERY")
    || details.includes("OSRM_INVALIDURL")
    || details.includes("OSRM_INVALIDVALUE")
  ) {
    return "Rota servisi bir adresi veya duraklama noktasını kullanamadı. Duraklama adresini ya da koordinatını düzeltip yeniden dene.";
  }
  if (
    details.includes("OSRM_NOROUTE")
    || details.includes("OSRM_ROUTE_NOT_FOUND")
  ) {
    return "Bu noktalar arasında sürüş rotası bulunamadı. Başlangıç, varış veya duraklama noktası adreslerini değiştirip dene.";
  }
  if (details.includes("REST_STOP_SEARCH_FAILED")) {
    return "Tesis önerileri alınamadı. Nominatim bu rota için sonuç bulamadı veya yanıt vermedi; Overpass yedeği de kullanılamıyor. Biraz sonra yeniden dene.";
  }
  if (details.includes("OVERPASS_RESPONSE_ERROR")) {
    return "Tesis arama servisi sorguyu tamamlayamadı. Rota uzun olabilir veya servis yoğun olabilir; daha sonra yeniden dene.";
  }
  if (details.includes("OVERPASS_TIMEOUT")) {
    return "Tesis arama servisleri zamanında yanıt vermedi. Biraz sonra yeniden dene.";
  }
  if (details.includes("NOMINATIM_NETWORK_ERROR")) {
    return "Nominatim adres arama servisine bağlanılamadı. Bağlantıyı, reklam engelleyiciyi ve tarayıcı ağ izinlerini kontrol et.";
  }
  if (details.includes("NOMINATIM_TIMEOUT")) {
    return "Nominatim adres arama servisi zamanında yanıt vermedi. Biraz sonra yeniden dene.";
  }
  if (details.includes("NOMINATIM_RESPONSE_ERROR")) {
    return "Nominatim adres/tesis arama servisi beklenmeyen yanıt verdi. Biraz sonra yeniden dene.";
  }
  if (details.includes("PHOTON_NETWORK_ERROR")) {
    return "Photon yedek adres arama servisine bağlanılamadı. Bağlantıyı, reklam engelleyiciyi ve tarayıcı ağ izinlerini kontrol et.";
  }
  if (details.includes("PHOTON_TIMEOUT")) {
    return "Yedek adres arama servisi zamanında yanıt vermedi. Adresi daha ayrıntılı yazıp yeniden dene.";
  }
  if (details.includes("PHOTON_RESPONSE_ERROR")) {
    return "Photon yedek adres arama servisi beklenmeyen yanıt verdi. Adresi kontrol edip yeniden dene.";
  }
  if (details.includes("OSRM_NETWORK_ERROR")) {
    return "OSRM rota servisine bağlanılamadı. Bağlantıyı, reklam engelleyiciyi ve tarayıcı ağ izinlerini kontrol et.";
  }
  if (details.includes("OSRM_TIMEOUT")) {
    return "OSRM rota servisi zamanında yanıt vermedi. Biraz sonra yeniden dene.";
  }
  if (details.includes("OSRM_RESPONSE_ERROR")) {
    return "OSRM rota servisi beklenmeyen yanıt verdi. Biraz sonra yeniden dene.";
  }
  if (details.includes("OVERPASS_NETWORK_ERROR")) {
    return "Tesis öneri servisine bağlanılamadı. Bir süre sonra yeniden dene.";
  }
  if (
    details.includes("NOMINATIM_HTTP_429")
    || details.includes("PHOTON_HTTP_429")
    || details.includes("OSRM_HTTP_429")
    || details.includes("OVERPASS_HTTP_429")
  ) {
    return "Herkese açık harita servisi istek sınırına ulaştı. Bir süre bekleyip yeniden dene.";
  }
  if (
    details.includes("NOMINATIM_HTTP_403")
    || details.includes("PHOTON_HTTP_403")
    || details.includes("OSRM_HTTP_403")
    || details.includes("OVERPASS_HTTP_403")
    || details.includes("_HTTP_5")
  ) {
    return "Herkese açık harita servisi şu anda isteği karşılayamıyor. Bir süre sonra yeniden dene.";
  }
  if (details.includes("_HTTP_400") || details.includes("_HTTP_404")) {
    return "Herkese açık harita servisi isteği reddetti. Sayfayı yenileyip yeniden dene.";
  }
  if (details.includes("OSRM_")) {
    return "OSRM sürüş rotasını bulamadı. Başlangıç, varış ve duraklama noktalarını kontrol edip yeniden dene.";
  }
  const diagnostic = String(error?.message || error || "bilinmeyen hata")
    .replace(/\s+/g, " ")
    .slice(0, 180);
  return `Rota hesaplanamadı (${diagnostic}). Bağlantını kontrol edip yeniden dene.`;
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
    setRouteFormMessage("Başlangıç ve varış noktalarını doldur; eklediğin duraklama noktalarının adresini de yaz.", "error");
    return;
  }
  if (stops.length > MAX_ROUTE_STOPS) {
    setRouteFormMessage(`En fazla ${MAX_ROUTE_STOPS} duraklama noktası ekleyebilirsin.`, "error");
    return;
  }
  const departure = departureValue ? new Date(departureValue) : null;
  if (departureValue && !Number.isFinite(departure.getTime())) {
    setRouteFormMessage("Geçerli bir çıkış tarihi ve saati seç.", "error");
    return;
  }

  const sequence = ++routeCalculationSequence;
  lastCalculatedRouteCoordinates = [];
  lastCalculatedRouteDurationMinutes = null;
  document.querySelector("#find-rest-stops").disabled = true;
  clearRestStopSuggestions();
  calculateButton.disabled = true;
  calculateButton.textContent = "Hesaplanıyor...";
  document.querySelector("#save-route").disabled = true;
  setRouteFormMessage("Adresler bulunuyor ve yol mesafesi hesaplanıyor...", "info");

  try {
    const addresses = [start, ...stops, destination];
    const coordinates = await Promise.all(addresses.map(geocodeRouteAddress));
    if (sequence !== routeCalculationSequence) {
      return;
    }
    const route = await calculateOpenStreetMapRoute(coordinates);
    if (sequence !== routeCalculationSequence) {
      return;
    }
    const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
    const durationMinutes = Math.max(1, Math.ceil(route.duration / 60));
    const averageSpeedKmh = routeAverageSpeedKmh(distanceKm, durationMinutes);
    if (
      distanceKm < 0.1
      || distanceKm > 20000
      || durationMinutes > 100000
      || averageSpeedKmh == null
      || averageSpeedKmh < 0.1
      || averageSpeedKmh > 400
    ) {
      throw new Error("route_out_of_range");
    }
    document.querySelector("#route-distance").value = distanceKm.toFixed(1);
    document.querySelector("#route-duration").value = String(durationMinutes);
    document.querySelector("#route-average-speed").value = averageSpeedKmh.toFixed(1);
    clearRestStopSuggestions();
    lastCalculatedRouteCoordinates = route.coordinates;
    lastCalculatedRouteDurationMinutes = durationMinutes;
    document.querySelector("#find-rest-stops").disabled = (
      durationMinutes < REST_STOP_INTERVAL_MINUTES
    );
    const arrival = updateEstimatedArrival();
    updateRouteSaveAvailability();
    setRouteFormMessage(
      `Rota hesaplandı: ${routeDistance(distanceKm)} · ${routeDuration(durationMinutes)} sürüş · tahmini ortalama ${averageSpeedKmh.toLocaleString("tr-TR", {
        maximumFractionDigits: 1,
      })} km/sa.${arrival
        ? ` Tahmini varış: ${routeDateTime(arrival)}.`
        : " Varış saatini görmek için çıkış tarih ve saatini seç."} Trafik ve duraklama süresi tahmine dahil değildir.`,
      "success",
    );
    void findRestStopsAlongRoute();
  } catch (error) {
    if (sequence !== routeCalculationSequence) {
      return;
    }
    console.error("Route estimate error:", error);
    setRouteFormMessage(getRouteErrorMessage(error), "error");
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
  const shareCheckbox = form.elements.namedItem("isPublic");
  const updateShareDescription = () => {
    document.querySelector("#route-share-title").textContent =
      shareCheckbox.checked ? "Herkese aç" : "Rotamı gizli tut";
    document.querySelector("#route-share-description").textContent =
      shareCheckbox.checked
        ? "Tüm giriş yapmış sürücüler bu rotayı görebilir."
        : "Yalnızca sen görebilirsin. Başkaları bu rotayı göremez.";
  };
  shareCheckbox.addEventListener("change", updateShareDescription);
  updateShareDescription();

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
  document.querySelector("#rest-stops-suggestions").addEventListener("click", (event) => {
    const button = event.target.closest(".rest-stop-add");
    if (button) {
      addSuggestedRestStop(button);
    }
  });
  document.querySelector("#find-rest-stops").addEventListener("click", findRestStopsAlongRoute);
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
    const averageSpeedKmh = Number(formData.get("averageSpeedKmh"));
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
      setRouteFormMessage(`Duraklama noktası adreslerini kontrol et; en fazla ${MAX_ROUTE_STOPS} nokta ekleyebilirsin.`, "error");
      return;
    }
    if (!Number.isFinite(distanceKm) || distanceKm < 0.1 || distanceKm > 20000
      || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 100000
      || !Number.isFinite(averageSpeedKmh) || averageSpeedKmh < 0.1 || averageSpeedKmh > 400) {
      setRouteFormMessage("Önce başlangıç, varış ve duraklama noktalarını kullanarak rotayı hesapla.", "error");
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
    const isPublic = formData.get("isPublic") === "on";
    setRouteFormMessage(wasEditing ? "Rota güncelleniyor..." : "Rota kaydediliyor...", "info");
    try {
      const routeDetails = {
        title,
        start,
        destination,
        stops,
        distanceKm,
        durationMinutes,
        averageSpeedKmh,
        departureAt: Timestamp.fromDate(departureDate),
        estimatedArrivalAt: Timestamp.fromDate(estimatedArrival),
        difficulty: String(formData.get("difficulty")),
        notes: String(formData.get("notes")).trim(),
      };
      if (wasEditing) {
        await updateDoc(doc(db, "routes", editingRouteId), {
          ...routeDetails,
          isPublic,
        });
        editingRouteId = undefined;
      } else {
        await addDoc(collection(db, "routes"), {
          ownerId: currentUser.uid,
          authorName: getUserName(currentUser),
          authorPhotoUrl: currentUser.photoURL?.length <= 2048
            ? currentUser.photoURL || null
            : null,
          ...routeDetails,
          isPublic,
          status: "planned",
          actualDistanceKm: null,
          actualDurationMinutes: null,
          completedAt: null,
          createdAt: serverTimestamp(),
        });
      }
      form.reset();
      form.elements.namedItem("isPublic").disabled = false;
      form.elements.namedItem("isPublic").dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector("#cancel-route-edit").hidden = true;
      submitButton.textContent = "Rotayı kaydet";
      resetRoutePlanningFields();
      setRouteFormMessage(
        wasEditing
          ? isPublic
            ? "Rota güncellendi ve herkese açıldı."
            : "Rota gizli olarak güncellendi. Kimse göremez."
          : isPublic
            ? "Rotan herkese açıldı."
            : "Rotan gizli olarak kaydedildi. Kimse göremez.",
        "success",
      );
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

function loadLeaflet() {
  if (window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletLoadPromise) {
    return leafletLoadPromise;
  }

  const stylesheetPromise = new Promise((resolve, reject) => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    stylesheet.onload = resolve;
    stylesheet.onerror = () => reject(new Error("leaflet_stylesheet_load_failed"));
    document.head.append(stylesheet);
  });
  const scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => (
      window.L
        ? resolve(window.L)
        : reject(new Error("leaflet_script_missing"))
    );
    script.onerror = () => reject(new Error("leaflet_script_load_failed"));
    document.head.append(script);
  });
  leafletLoadPromise = Promise.all([stylesheetPromise, scriptPromise])
    .then(() => window.L);
  return leafletLoadPromise;
}

async function initializeTrackingMap(tracking) {
  let map;
  try {
    const L = await loadLeaflet();
    if (activeTracking !== tracking || !tracking.lastPosition) {
      return;
    }

    const container = document.querySelector("#tracking-live-map");
    const center = [tracking.lastPosition.latitude, tracking.lastPosition.longitude];
    container.hidden = false;
    container.replaceChildren();
    map = L.map(container, { scrollWheelZoom: false }).setView(center, 15);
    const tileLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    tracking.mapPath = L.polyline(tracking.pathCoordinates, {
      color: "#d8f36a",
      weight: 4,
      opacity: 0.9,
    }).addTo(map);
    tracking.mapMarker = L.marker(center, { title: "Mevcut konum" }).addTo(map);
    tracking.mapAccuracy = L.circle(center, {
      radius: tracking.lastAccuracy,
      color: "#d8f36a",
      fillColor: "#d8f36a",
      fillOpacity: 0.12,
      weight: 1,
    }).addTo(map);
    tracking.map = map;
    tileLayer.on("tileerror", () => {
      if (!tracking.mapTilesFailed && activeTracking === tracking) {
        tracking.mapTilesFailed = true;
        document.querySelector("#tracking-status").textContent +=
          " Harita altlığı yüklenemedi; Google Maps bağlantısını kullan.";
      }
    });
    window.requestAnimationFrame(() => {
      if (activeTracking === tracking) {
        tracking.map?.invalidateSize();
      }
    });
  } catch (error) {
    console.error("Live tracking map error:", error);
    map?.remove();
    tracking.mapLoadFailed = true;
    if (activeTracking === tracking) {
      const status = document.querySelector("#tracking-status");
      status.textContent += " Canlı harita yüklenemedi; Google Maps bağlantısını kullan.";
    }
  } finally {
    tracking.mapLoading = false;
  }
}

function updateTrackingMap(tracking, accuracy) {
  if (!tracking.lastPosition) {
    return;
  }
  const point = [tracking.lastPosition.latitude, tracking.lastPosition.longitude];
  const previous = tracking.pathCoordinates[tracking.pathCoordinates.length - 1];
  if (
    !previous
    || distanceBetweenCoordinatesMeters(
      [previous[1], previous[0]],
      [point[1], point[0]],
    ) >= 10
  ) {
    tracking.pathCoordinates.push(point);
    if (tracking.pathCoordinates.length > 1000) {
      tracking.pathCoordinates = tracking.pathCoordinates.filter((_, index) => index % 2 === 0);
    }
  }

  if (tracking.map) {
    tracking.mapMarker.setLatLng(point);
    tracking.mapAccuracy.setLatLng(point).setRadius(accuracy);
    tracking.mapPath.setLatLngs(tracking.pathCoordinates);
    tracking.map.panTo(point, { animate: false });
  } else if (!tracking.mapLoading && !tracking.mapLoadFailed) {
    tracking.mapLoading = true;
    void initializeTrackingMap(tracking);
  }
}

function googleMapsCoordinateUrl(latitude, longitude) {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", `${latitude},${longitude}`);
  return url.href;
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
  if (activeTracking?.map) {
    activeTracking.map.remove();
  }
  window.clearInterval(trackingTimer);
  trackingTimer = undefined;
  activeTracking = undefined;
  const mapContainer = document.querySelector("#tracking-live-map");
  mapContainer.hidden = true;
  mapContainer.replaceChildren();
  const mapLink = document.querySelector("#tracking-google-maps");
  mapLink.hidden = true;
  mapLink.removeAttribute("href");
  document.querySelector("#route-tracker").hidden = true;
  document.querySelector("#route-tracking-empty").hidden = false;
}

function startRouteTracking(routeId, route) {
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
    destination: route.destination || "",
    stops: Array.isArray(route.stops)
      ? route.stops.filter((stop) => typeof stop === "string")
      : [],
    startedAt: null,
    distanceKm: 0,
    lastPosition: null,
    watchId: null,
    lastAccuracy: null,
    pathCoordinates: [],
    map: null,
    mapMarker: null,
    mapPath: null,
    mapAccuracy: null,
    mapLoading: false,
    mapLoadFailed: false,
    mapTilesFailed: false,
  };
  document.querySelector("#route-tracker").hidden = false;
  document.querySelector("#route-tracking-empty").hidden = true;
  document.querySelector("#tracking-state").textContent = "GPS bekleniyor";
  document.querySelector("#tracking-state").dataset.state = "waiting";
  document.querySelector("#tracking-route-title").textContent = route.title || "Sürüş takibi";
  document.querySelector("#tracking-status").textContent = "GPS sinyali bekleniyor...";
  const mapLink = document.querySelector("#tracking-google-maps");
  mapLink.hidden = true;
  mapLink.removeAttribute("href");
  document.querySelector("#finish-route").disabled = true;
  updateTrackingDisplay();
  trackingTimer = window.setInterval(updateTrackingDisplay, 1000);

  activeTracking.watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (!activeTracking || position.coords.accuracy > 100) {
        if (activeTracking) {
          document.querySelector("#tracking-status").textContent =
            "GPS doğruluğu düşük; daha açık alanda sinyal bekleniyor.";
          document.querySelector("#tracking-state").textContent = "Sinyal zayıf";
          document.querySelector("#tracking-state").dataset.state = "warning";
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
      activeTracking.lastAccuracy = position.coords.accuracy;
      updateTrackingMap(activeTracking, position.coords.accuracy);
      const mapLink = document.querySelector("#tracking-google-maps");
      mapLink.href = activeTracking.destination
        ? googleMapsDirectionsUrl(
          `${next.latitude},${next.longitude}`,
          activeTracking.destination,
          activeTracking.stops,
        )
        : googleMapsCoordinateUrl(next.latitude, next.longitude);
      mapLink.textContent = activeTracking.destination
        ? "Rotayı Google Maps'te takip et ↗"
        : "Konumumu Google Maps'te aç ↗";
      mapLink.hidden = false;
      document.querySelector("#tracking-status").textContent =
        `Sürüş kaydediliyor. GPS doğruluğu yaklaşık ±${Math.round(position.coords.accuracy)} m; konum noktaları bu cihazda işlenir.`;
      document.querySelector("#tracking-state").textContent = "Sürüş aktif";
      document.querySelector("#tracking-state").dataset.state = "active";
      document.querySelector("#finish-route").disabled = false;
      updateTrackingDisplay();
    },
    (error) => {
      console.error("Browser route geolocation error:", error);
      const status = document.querySelector("#tracking-status");
      status.textContent = error.code === 1
        ? "Konum izni verilmedi. Tarayıcı ayarlarından izin ver veya sürüşü elle tamamla."
        : "GPS konumu alınamadı. Sinyali kontrol et veya sürüşü elle tamamla.";
      document.querySelector("#tracking-state").textContent = "Sinyal yok";
      document.querySelector("#tracking-state").dataset.state = "warning";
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
        case "edit":
          if (route.ownerId !== currentUser.uid || route.status !== "planned") {
            showToast("Yalnızca kendi planlanmış rotanı düzenleyebilirsin.");
            button.disabled = false;
            return;
          }
          window.location.href = `my-routes.html?edit=${encodeURIComponent(button.dataset.routeId)}`;
          return;
        case "track":
          button.disabled = false;
          startRouteTracking(button.dataset.routeId, route);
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
          showToast("Rota herkese açıldı.");
          return;
        case "unpublish":
          await updateDoc(doc(db, "routes", button.dataset.routeId), { isPublic: false });
          showToast("Rota gizli tutuldu.");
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
      ? route.ownerId !== currentUser.uid || route.status !== "planned"
      : route.isPublic !== true) {
      showToast(editRouteId
        ? "Yalnızca kendi planlanmış rotanı düzenleyebilirsin."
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
    form.elements.namedItem("isPublic").disabled = false;
    document.querySelector("#route-share-title").textContent =
      route.isPublic === true ? "Herkese aç" : "Rotamı gizli tut";
    document.querySelector("#route-share-description").textContent =
      route.isPublic === true
        ? "Tüm giriş yapmış sürücüler bu rotayı görebilir."
        : "Yalnızca sen görebilirsin. Başkaları bu rotayı göremez.";
    (Array.isArray(route.stops) ? route.stops : []).forEach((stop) => addRouteStopInput(stop));
    invalidateRouteEstimate();
    scheduleRouteEstimate();
    if (editRouteId) {
      editingRouteId = routeId;
      document.querySelector("#save-route").textContent = "Değişiklikleri kaydet";
      document.querySelector("#cancel-route-edit").hidden = false;
    }
    const message = document.querySelector("#route-form-message");
    message.textContent = editRouteId
      ? route.isPublic
        ? "Paylaşılan rotayı düzenliyorsun. Değişiklikler kaydedildiğinde toplulukta güncellenir."
        : "Planlanmış rotanı düzenliyorsun. Değişiklikler kaydedildiğinde kaydedilir."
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
  document.querySelector("#cancel-route-edit").addEventListener("click", () => {
    if (!editingRouteId) return;
    editingRouteId = undefined;
    const form = document.querySelector("#route-form");
    form.reset();
    form.elements.namedItem("isPublic").disabled = false;
    form.elements.namedItem("isPublic").dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelector("#cancel-route-edit").hidden = true;
    document.querySelector("#save-route").textContent = "Rotayı kaydet";
    resetRoutePlanningFields();
    setRouteFormMessage("Düzenleme iptal edildi. Rota kaydın değiştirilmedi.", "info");
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("edit");
    window.history.replaceState(null, "", cleanUrl);
  });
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
