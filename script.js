/* ============================================================
   script.js — GeoChat Terminal
   Obsługuje: mapę Leaflet, geolokalizację, czat z localStorage
   ============================================================ */

'use strict';

/* ── Stałe konfiguracyjne ─────────────────────────────────── */
const MAX_MESSAGES   = 10;          // Maksymalna liczba wiadomości w czacie
const LS_KEY         = 'geochat_messages'; // Klucz w localStorage
const DEFAULT_LAT    = 52.2297;     // Domyślny widok mapy (Warszawa)
const DEFAULT_LNG    = 21.0122;
const DEFAULT_ZOOM   = 5;
const USER_ZOOM      = 14;          // Zoom po pobraniu lokalizacji

/* ── Stan aplikacji ──────────────────────────────────────── */
let map         = null;             // Instancja mapy Leaflet
let userMarker  = null;             // Marker użytkownika
let userLocation = null;            // { lat, lng } lub null
let userIP       = null;            // Publiczny IP (pobrany z API)

/* ── Elementy DOM ────────────────────────────────────────── */
const statusDot        = document.getElementById('statusDot');
const statusText       = document.getElementById('statusText');
const coordDisplay     = document.getElementById('coordDisplay');
const locationOverlay  = document.getElementById('locationOverlay');
const denyMessage      = document.getElementById('denyMessage');
const btnAccept        = document.getElementById('btnAccept');
const btnDeny          = document.getElementById('btnDeny');
const chatMessages     = document.getElementById('chatMessages');
const msgCount         = document.getElementById('msgCount');
const inputName        = document.getElementById('inputName');
const inputMsg         = document.getElementById('inputMsg');
const btnSend          = document.getElementById('btnSend');
const locationNotice   = document.getElementById('locationNotice');
const locationNoticeText = document.getElementById('locationNoticeText');

/* ════════════════════════════════════════════════════════════
   INICJALIZACJA MAPY
   ════════════════════════════════════════════════════════════ */

/**
 * Tworzy instancję mapy Leaflet z kafelkami OpenStreetMap.
 * Leaflet.js jest bezpłatny i nie wymaga klucza API.
 */
function initMap() {
  map = L.map('map', {
    center:  [DEFAULT_LAT, DEFAULT_LNG],
    zoom:    DEFAULT_ZOOM,
    zoomControl: true,
  });

  // Kafelki OpenStreetMap – darmowy dostawca bez klucza API
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(map);
}

/* ════════════════════════════════════════════════════════════
   GEOLOKALIZACJA
   ════════════════════════════════════════════════════════════ */

/**
 * Pobiera publiczne IP użytkownika przez darmowe API ipify.
 * Używane do informowania, jakie dane będą widoczne przed wysłaniem.
 */
async function fetchPublicIP() {
  try {
    const res = await fetch('https://api.ipify.org?format=json');
    const data = await res.json();
    userIP = data.ip;
  } catch {
    userIP = 'niedostępne';
  }
}

/**
 * Uruchamia po kliknięciu „Zezwól".
 * Pobiera IP, następnie pyta przeglądarkę o GPS.
 */
async function requestLocation() {
  setStatus('pobieranie danych...', 'warn');

  // Najpierw pobierz IP (asynchronicznie)
  await fetchPublicIP();

  if (!navigator.geolocation) {
    showError('Twoja przeglądarka nie obsługuje geolokalizacji.');
    return;
  }

  navigator.geolocation.getCurrentPosition(onLocationSuccess, onLocationError, {
    enableHighAccuracy: true,
    timeout: 10000,
    maximumAge: 0,
  });
}

/**
 * Wywoływane gdy użytkownik zatwierdził dostęp do GPS.
 * Zapisuje lokalizację, umieszcza marker na mapie.
 */
function onLocationSuccess(position) {
  const { latitude: lat, longitude: lng, accuracy } = position.coords;
  userLocation = { lat, lng, accuracy };

  // Schowaj overlay zgody
  locationOverlay.classList.add('hidden');

  // Ustaw widok mapy na lokalizację użytkownika
  map.setView([lat, lng], USER_ZOOM);

  // Własna ikona markera (div z CSS)
  const icon = L.divIcon({
    className: '',
    html: '<div class="user-marker-icon"></div>',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });

  // Dodaj marker z popupem
  userMarker = L.marker([lat, lng], { icon }).addTo(map);
  userMarker.bindPopup(
    `<b>Twoja lokalizacja</b><br>` +
    `LAT: ${lat.toFixed(5)}<br>` +
    `LNG: ${lng.toFixed(5)}<br>` +
    `Dokładność: ~${Math.round(accuracy)}m`
  ).openPopup();

  // Wyświetl współrzędne w nagłówku panelu
  coordDisplay.textContent =
    `LAT: ${lat.toFixed(4)} | LNG: ${lng.toFixed(4)}`;

  // Aktualizuj status
  setStatus('lokalizacja aktywna', 'active');

  // Zaktualizuj informację w formularzu czatu
  updateLocationNotice();

  // Zapisz dane lokalizacji w localStorage (tylko do celów informacyjnych)
  saveLocationData(lat, lng);
}

/**
 * Wywoływane gdy użytkownik odmówił lub wystąpił błąd GPS.
 */
function onLocationError(error) {
  locationOverlay.classList.add('hidden');
  denyMessage.classList.remove('hidden');

  const msgs = {
    1: 'Dostęp do lokalizacji odmówiony przez użytkownika.',
    2: 'Nie udało się ustalić lokalizacji.',
    3: 'Czas oczekiwania na lokalizację minął.',
  };

  setStatus(msgs[error.code] || 'Błąd geolokalizacji.', 'error');
  updateLocationNotice();
}

/**
 * Obsługa przycisku „Odmów" – ukrywa overlay, pokazuje komunikat.
 */
function denyLocation() {
  locationOverlay.classList.add('hidden');
  denyMessage.classList.remove('hidden');
  setStatus('lokalizacja odmówiona', 'error');
  updateLocationNotice();
}

/* ════════════════════════════════════════════════════════════
   ZAPIS DANYCH LOKALIZACJI (localStorage)
   ════════════════════════════════════════════════════════════ */

/**
 * Zapisuje dane lokalizacji i IP do localStorage.
 * Dane są czysto lokalne – nie są wysyłane na żaden serwer.
 */
function saveLocationData(lat, lng) {
  const locationData = {
    lat,
    lng,
    ip: userIP,
    timestamp: new Date().toISOString(),
    accuracy: userLocation?.accuracy,
  };

  try {
    localStorage.setItem('geochat_location', JSON.stringify(locationData));
  } catch (e) {
    console.warn('Nie można zapisać danych lokalizacji:', e);
  }
}

/**
 * Odczytuje zapisane dane lokalizacji z localStorage.
 * @returns {object|null}
 */
function loadLocationData() {
  try {
    const raw = localStorage.getItem('geochat_location');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/* ════════════════════════════════════════════════════════════
   CZAT
   ════════════════════════════════════════════════════════════ */

/**
 * Wczytuje wiadomości z localStorage.
 * @returns {Array} tablica obiektów wiadomości
 */
function loadMessages() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Zapisuje tablicę wiadomości do localStorage.
 * Przechowuje maksymalnie MAX_MESSAGES wiadomości (stare są usuwane).
 * @param {Array} messages
 */
function saveMessages(messages) {
  // Ogranicz do MAX_MESSAGES – usuń najstarsze
  const trimmed = messages.slice(-MAX_MESSAGES);
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(trimmed));
  } catch (e) {
    console.warn('Błąd zapisu do localStorage:', e);
  }
}

/**
 * Renderuje wszystkie wiadomości w panelu czatu.
 * Automatycznie przewija do najnowszej wiadomości.
 */
function renderMessages() {
  const messages = loadMessages();

  if (messages.length === 0) {
    chatMessages.innerHTML =
      '<div class="chat-empty">// brak wiadomości — napisz pierwszą</div>';
    msgCount.textContent = '0 / 10 wiad.';
    return;
  }

  chatMessages.innerHTML = '';
  messages.forEach(msg => {
    const el = document.createElement('div');
    el.className = 'msg';
    el.innerHTML = `
      <div class="msg-meta">
        <span class="msg-user">${escapeHtml(msg.user)}</span>
        <span class="msg-time">${msg.time}</span>
      </div>
      <div class="msg-text">${escapeHtml(msg.text)}</div>
    `;
    chatMessages.appendChild(el);
  });

  // Przewiń do najnowszej wiadomości
  chatMessages.scrollTop = chatMessages.scrollHeight;

  // Aktualizuj licznik
  msgCount.textContent = `${messages.length} / ${MAX_MESSAGES} wiad.`;
}

/**
 * Wysyła nową wiadomość: waliduje, tworzy obiekt, zapisuje i renderuje.
 */
function sendMessage() {
  const name = inputName.value.trim();
  const text = inputMsg.value.trim();

  // Walidacja
  if (!name) {
    inputName.focus();
    inputName.style.borderColor = 'var(--red)';
    setTimeout(() => { inputName.style.borderColor = ''; }, 1500);
    return;
  }

  if (!text) {
    inputMsg.focus();
    return;
  }

  // Pobierz istniejące wiadomości
  const messages = loadMessages();

  // Zbuduj nową wiadomość
  const now  = new Date();
  const time = now.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  const newMsg = {
    id:   Date.now(),
    user: name,
    text,
    time,
  };

  // Dodaj i ogranicz do MAX_MESSAGES
  messages.push(newMsg);
  saveMessages(messages);

  // Wyczyść pole wiadomości
  inputMsg.value = '';
  inputMsg.focus();

  // Przerenderuj
  renderMessages();

  // Zapisz ostatnią nazwę użytkownika w localStorage (wygoda)
  try { localStorage.setItem('geochat_username', name); } catch {}
}

/* ════════════════════════════════════════════════════════════
   UI HELPERS
   ════════════════════════════════════════════════════════════ */

/**
 * Aktualizuje statusową kropkę i tekst w nagłówku.
 * @param {string} text    – wyświetlany tekst
 * @param {string} type    – 'active' | 'error' | 'warn' | '' (domyślny)
 */
function setStatus(text, type = '') {
  statusText.textContent = text;
  statusDot.className    = 'status-dot';
  if (type) statusDot.classList.add(type);
}

/**
 * Wyświetla błąd w nagłówku.
 * @param {string} msg
 */
function showError(msg) {
  locationOverlay.classList.add('hidden');
  setStatus(msg, 'error');
}

/**
 * Aktualizuje informację o lokalizacji w formularzu czatu.
 * Informuje użytkownika PRZED wysłaniem, jakie dane będą widoczne.
 */
function updateLocationNotice() {
  if (userLocation) {
    const ip  = userIP || 'niedostępne';
    locationNoticeText.textContent =
      `Dane dołączane do czatu → IP: ${ip} | ` +
      `LAT: ${userLocation.lat.toFixed(4)} | LNG: ${userLocation.lng.toFixed(4)}`;
    locationNotice.style.borderColor = 'var(--green-dim)';
  } else {
    locationNoticeText.textContent = 'Dane lokalizacji: niedostępne (dostęp odmówiony)';
    locationNotice.style.borderColor = '';
  }
}

/**
 * Zabezpiecza tekst przed XSS – zamienia znaki specjalne HTML.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/* ════════════════════════════════════════════════════════════
   OBSŁUGA ZDARZEŃ
   ════════════════════════════════════════════════════════════ */

// Przycisk „Zezwól" na dostęp do lokalizacji
btnAccept.addEventListener('click', requestLocation);

// Przycisk „Odmów"
btnDeny.addEventListener('click', denyLocation);

// Przycisk „Wyślij" w czacie
btnSend.addEventListener('click', sendMessage);

// Wysyłanie Enter w polu wiadomości
inputMsg.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// Zapisz nazwę użytkownika automatycznie po zmianie
inputName.addEventListener('change', () => {
  try { localStorage.setItem('geochat_username', inputName.value.trim()); } catch {}
});

/* ════════════════════════════════════════════════════════════
   START APLIKACJI
   ════════════════════════════════════════════════════════════ */

(function init() {
  // 1. Inicjalizuj mapę (pokazuje cały świat przed zgodą)
  initMap();

  // 2. Ustaw wstępny status
  setStatus('oczekiwanie na zgodę...', 'warn');

  // 3. Przywróć ostatnią nazwę użytkownika z localStorage
  try {
    const savedName = localStorage.getItem('geochat_username');
    if (savedName) inputName.value = savedName;
  } catch {}

  // 4. Wczytaj i wyświetl zapisane wiadomości
  renderMessages();

  // 5. Sprawdź czy są stare dane lokalizacji (opcjonalnie informuj)
  const prevLocation = loadLocationData();
  if (prevLocation) {
    // Dane były wcześniej zapisane – ale overlay i tak się pojawi
    console.info('Poprzednia lokalizacja z localStorage:', prevLocation);
  }
})();
