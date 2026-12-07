"use strict";

const DB_NAME = "poppy-tower";
const DB_VERSION = 2;
const FORMAT_VERSION = 2;
const EVENT_TYPES = Object.freeze([
  { code: "watering", label: "Innaffiatura" },
  { code: "fertilizing", label: "Concimazione" },
  { code: "repotting", label: "Rinvaso" },
  { code: "pruning", label: "Potatura" },
  { code: "treatment", label: "Trattamento" },
  { code: "observation", label: "Osservazione" },
  { code: "other", label: "Altro" },
]);
const EVENT_TYPE_CODES = new Set(EVENT_TYPES.map((item) => item.code));
const view = document.querySelector("#view");
const dialogHost = document.querySelector("#dialogHost");
const toastEl = document.querySelector("#toast");
const backButton = document.querySelector("#backButton");
const homeActions = document.querySelector("#homeActions");
let db;
let currentRoute = { page: "home" };
let toastTimer;

function makeId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      const transaction = request.transaction;
      if (!database.objectStoreNames.contains("plants"))
        database.createObjectStore("plants", { keyPath: "id" });
      if (!database.objectStoreNames.contains("settings"))
        database.createObjectStore("settings", { keyPath: "key" });
      if (event.oldVersion < 2) {
        const cursorRequest = transaction.objectStore("plants").openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          try {
            const plant = cursor.value;
            const existing = Array.isArray(plant.events) ? plant.events : [];
            const existingWaterDates = new Set(
              existing
                .filter((item) => item?.type === "watering")
                .map((item) => item.date),
            );
            const migratedDates = new Set();
            const history = Array.isArray(plant.wateringHistory)
              ? plant.wateringHistory
              : [];
            for (const date of history) {
              if (
                !validDate(date) ||
                migratedDates.has(date) ||
                existingWaterDates.has(date)
              )
                continue;
              migratedDates.add(date);
              existing.push({
                id: makeId(),
                date,
                type: "watering",
                notes: "",
              });
            }
            plant.events = existing;
            delete plant.wateringHistory;
            cursor.update(plant);
            cursor.continue();
          } catch (error) {
            try {
              transaction.abort();
            } catch {
              /* transazione già terminata */
            }
            reject(error);
          }
        };
        cursorRequest.onerror = () => {
          try {
            transaction.abort();
          } catch {
            /* transazione già terminata */
          }
        };
      }
    };
    request.onblocked = () =>
      reject(
        new Error(
          "Chiudi le altre schede di POPPY TOWER per completare l'aggiornamento del database.",
        ),
      );
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error || new Error("Operazione annullata."));
  });
}
function storeGetAll(name) {
  return requestResult(
    db.transaction(name, "readonly").objectStore(name).getAll(),
  );
}
function storeGet(name, key) {
  return requestResult(
    db.transaction(name, "readonly").objectStore(name).get(key),
  );
}
async function putRecord(store, value) {
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value);
  await transactionDone(tx);
}
async function removePlant(id) {
  const tx = db.transaction("plants", "readwrite");
  tx.objectStore("plants").delete(id);
  await transactionDone(tx);
}
async function getSettings() {
  return (
    (await storeGet("settings", "general"))?.value || {
      redDelay: 3,
      sort: "name",
    }
  );
}
async function saveSettings(settings) {
  await putRecord("settings", { key: "general", value: settings });
}
async function readAll() {
  const [plants, settings] = await Promise.all([
    storeGetAll("plants"),
    getSettings(),
  ]);
  return { plants, settings };
}

const pad = (value) => String(value).padStart(2, "0");
function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return (
    date.getFullYear() === y &&
    date.getMonth() === m - 1 &&
    date.getDate() === d
  );
}
function daysBetween(start, end = todayISO()) {
  if (!validDate(start) || !validDate(end)) return 0;
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  return Math.round(
    (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000,
  );
}
function latestWatering(plant) {
  return (plant.events || [])
    .filter((item) => item.type === "watering")
    .reduce(
      (latest, item) => (!latest || item.date > latest ? item.date : latest),
      null,
    );
}
function eventLabel(type) {
  return EVENT_TYPES.find((item) => item.code === type)?.label || "Altro";
}
function statusFor(plant, settings) {
  const last = latestWatering(plant);
  if (!last)
    return {
      key: "gray",
      label: "NON REGISTRATA",
      bg: "var(--gray)",
      border: "var(--gray-border)",
    };
  const elapsed = daysBetween(last);
  const frequencyDays =
    plant.frequency * (plant.frequencyUnit === "weeks" ? 7 : 1);
  if (elapsed < frequencyDays)
    return {
      key: "green",
      label: "TUTTO OK",
      bg: "var(--green)",
      border: "var(--green-border)",
    };
  if (elapsed === frequencyDays || elapsed < frequencyDays + settings.redDelay)
    return {
      key: "yellow",
      label: "DA CONTROLLARE",
      bg: "var(--yellow)",
      border: "var(--yellow-border)",
    };
  return {
    key: "red",
    label: "IN RITARDO",
    bg: "var(--red)",
    border: "var(--red-border)",
  };
}
function escapeHTML(value = "") {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800);
}
function showDialog(title, message, actions) {
  dialogHost.innerHTML = `<div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><h2 id="dialogTitle">${escapeHTML(title)}</h2><p>${escapeHTML(message)}</p><div class="button-row"></div></section></div>`;
  const row = dialogHost.querySelector(".button-row");
  for (const action of actions) {
    const button = document.createElement("button");
    button.className = `button ${action.primary ? "primary" : action.danger ? "danger" : "subtle"}`;
    button.textContent = action.label;
    button.onclick = () => {
      dialogHost.replaceChildren();
      action.run?.();
    };
    row.append(button);
  }
  dialogHost
    .querySelector(".dialog-backdrop")
    .addEventListener("click", (event) => {
      if (event.target === event.currentTarget) dialogHost.replaceChildren();
    });
}
function dateInput(value = "") {
  return `<input type="date" value="${escapeHTML(value)}" max="${todayISO()}">`;
}
function setRoute(route) {
  currentRoute = route;
  render().catch(showFatal);
}
function showFatal(error) {
  console.error(error);
  view.innerHTML = `<div class="empty-state"><h2>Impossibile aprire i dati</h2><p>${escapeHTML(error?.message || "Il database locale non è disponibile.")}</p></div>`;
}

async function render() {
  const page = currentRoute.page;
  homeActions.classList.toggle("hidden", page !== "home");
  backButton.classList.toggle("hidden", page === "home");
  if (page === "home") return renderHome();
  if (page === "new") return renderNewPlant();
  if (page === "detail") return renderDetail(currentRoute.id);
  if (page === "settings") return renderSettings();
}
async function renderHome() {
  const { plants, settings } = await readAll();
  plants.sort((a, b) => {
    if (settings.sort !== "days") return a.name.localeCompare(b.name, "it");
    const waterA = latestWatering(a);
    const waterB = latestWatering(b);
    if (!waterA && !waterB) return a.name.localeCompare(b.name, "it");
    if (!waterA) return 1;
    if (!waterB) return -1;
    return (
      daysBetween(waterB) - daysBetween(waterA) ||
      a.name.localeCompare(b.name, "it")
    );
  });
  view.innerHTML = `<div class="page-heading"><div><h1>I Condomini</h1><p>${plants.length} ${plants.length === 1 ? "inquilino registrato" : "inquilini registrati"}</p></div></div>${
    plants.length
      ? `<div class="plant-list">${plants
          .map((plant) => {
            const status = statusFor(plant, settings);
            const last = latestWatering(plant);
            const elapsed = last ? daysBetween(last) : null;
            return `<article class="plant-card" style="--status-bg:${status.bg};--status-border:${status.border}" data-open="${escapeHTML(plant.id)}" role="button" tabindex="0" aria-label="Apri la scheda di ${escapeHTML(plant.name)}"><span class="plant-name">${escapeHTML(plant.name)}</span><span class="status">${status.label}</span><div class="plant-age">${last ? `<strong>${elapsed}</strong><span class="age-label">${elapsed === 1 ? "giorno" : "giorni"} dall'ultima innaffiatura</span>` : `<strong class="age-label">Non registrata</strong>`}</div><button class="water-button" data-actions="${escapeHTML(plant.id)}">AZIONI</button></article>`;
          })
          .join("")}</div>`
      : `<div class="empty-state"><div class="flower">✿</div><h2>La torre attende i suoi inquilini</h2><p>L'amministrazione è pronta ad accogliere i primi abitanti verdi. Registra il tuo primo inquilino e inaugura ufficialmente il condominio botanico!</p></div>`
  }`;
  view.querySelectorAll("[data-open]").forEach((card) => {
    card.addEventListener("click", () =>
      setRoute({ page: "detail", id: card.dataset.open }),
    );
    card.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setRoute({ page: "detail", id: card.dataset.open });
      }
    });
  });
  view.querySelectorAll("[data-actions]").forEach((button) =>
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      showEventForm(button.dataset.actions);
    }),
  );
}
function showEventForm(plantId, existing = null) {
  const isEdit = Boolean(existing);
  const options = EVENT_TYPES.map(
    (item) =>
      `<option value="${item.code}" ${existing?.type === item.code ? "selected" : !existing && item.code === "watering" ? "selected" : ""}>${item.label}</option>`,
  ).join("");
  dialogHost.innerHTML = `<div class="dialog-backdrop"><section class="dialog event-dialog" role="dialog" aria-modal="true" aria-labelledby="eventDialogTitle"><h2 id="eventDialogTitle">${isEdit ? "Modifica evento" : "Registra un evento"}</h2><form id="eventForm" novalidate><div class="form-grid"><div class="field full"><label for="eventType">Tipo di evento</label><select id="eventType" name="type">${options}</select></div><div class="field full"><label for="eventDate">Data</label><input id="eventDate" name="date" type="date" max="${todayISO()}" value="${escapeHTML(existing?.date || todayISO())}" required></div><div class="field full"><label for="eventNotes">Note (facoltative)</label><textarea id="eventNotes" name="notes" maxlength="5000">${escapeHTML(existing?.notes || "")}</textarea></div></div><div class="button-row"><button class="button primary" type="submit">${isEdit ? "SALVA EVENTO" : "REGISTRA EVENTO"}</button><button class="button subtle" id="cancelEvent" type="button">ANNULLA</button></div></form></section></div>`;
  const close = () => dialogHost.replaceChildren();
  dialogHost.querySelector("#cancelEvent").onclick = close;
  dialogHost
    .querySelector(".dialog-backdrop")
    .addEventListener("click", (event) => {
      if (event.target === event.currentTarget) close();
    });
  dialogHost.querySelector("#eventForm").onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const type = String(data.get("type"));
    const date = String(data.get("date"));
    const notes = String(data.get("notes") || "").trim();
    if (
      !EVENT_TYPE_CODES.has(type) ||
      !validDate(date) ||
      date > todayISO() ||
      notes.length > 5000
    )
      return toast(
        "Inserisci un tipo, una data valida e note entro 5000 caratteri.",
      );
    try {
      const plant = await storeGet("plants", plantId);
      if (!plant) throw new Error("Pianta non trovata.");
      if (plant.entryDate && date < plant.entryDate)
        return toast(
          "La data dell'evento non può precedere la data di ingresso.",
        );
      const events = plant.events || [];
      if (
        type === "watering" &&
        events.some(
          (item) =>
            item.type === "watering" &&
            item.date === date &&
            item.id !== existing?.id,
        )
      )
        return toast("Hai già registrato un'innaffiatura in questa data.");
      if (isEdit) {
        const target = events.find((item) => item.id === existing.id);
        if (!target) throw new Error("Evento non trovato.");
        Object.assign(target, { type, date, notes });
      } else {
        events.push({ id: makeId(), date, type, notes });
      }
      plant.events = events;
      await putRecord("plants", plant);
      close();
      if (currentRoute.page === "detail" && currentRoute.id === plantId)
        await renderDetail(plantId);
      else await renderHome();
      toast(isEdit ? "Evento aggiornato." : "Evento registrato.");
    } catch (error) {
      toast(`Salvataggio non riuscito: ${error.message}`);
    }
  };
}
function plantForm(plant = {}) {
  const frequency = plant.frequency ?? "";
  const unit = plant.frequencyUnit || "days";
  return `<div class="form-card"><form id="plantForm" novalidate><div class="form-grid"><div class="field full"><label for="plantName">Nome *</label><input id="plantName" name="name" maxlength="80" required value="${escapeHTML(plant.name || "")}" placeholder="Es. Bulby"></div><div class="field"><label for="entryDate">Data di ingresso</label>${dateInput(plant.entryDate || "").replace("<input", '<input id="entryDate" name="entryDate"')}</div>${plant.id ? "" : `<div class="field"><label for="initialWater">Ultima innaffiatura (facoltativa)</label>${dateInput("").replace("<input", '<input id="initialWater" name="initialWater"')}</div>`}<div class="field full"><span class="field-label">Frequenza di innaffiatura *</span><div class="frequency-row"><input aria-label="Frequenza" name="frequency" type="number" min="1" max="3650" step="1" required value="${escapeHTML(frequency)}" placeholder="Numero"><select name="frequencyUnit" aria-label="Unità della frequenza"><option value="days" ${unit === "days" ? "selected" : ""}>giorni</option><option value="weeks" ${unit === "weeks" ? "selected" : ""}>settimane</option></select></div></div><div class="field full"><label for="notes">Note</label><textarea id="notes" name="notes" maxlength="5000" placeholder="Note per l'amministrazione">${escapeHTML(plant.notes || "")}</textarea></div></div><div class="button-row"><button class="button primary" type="submit">${plant.id ? "SALVA" : "CONFERMA"}</button><button class="button subtle" type="button" id="cancelForm">ANNULLA</button></div></form></div>`;
}
async function renderNewPlant() {
  view.innerHTML = `<div class="page-heading"><div><h1>Nuovo inquilino</h1><p>Aggiungi un nuovo inquilino all'anagrafe condominiale</p></div></div>${plantForm()}`;
  view.querySelector("#cancelForm").onclick = () => setRoute({ page: "home" });
  view.querySelector("#plantForm").onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") || "").trim();
    const frequency = Number(data.get("frequency"));
    const entryDate = String(data.get("entryDate") || "");
    const initialWater = String(data.get("initialWater") || "");
    if (
      !name ||
      !Number.isInteger(frequency) ||
      frequency < 1 ||
      frequency > 3650
    )
      return toast(
        "Inserisci un nome e una frequenza intera maggiore di zero.",
      );
    if (
      (entryDate &&
        (!validDate(entryDate) || entryDate > todayISO())) ||
      (initialWater && (!validDate(initialWater) || initialWater > todayISO()))
    )
      return toast("Le date devono essere valide e non future.");
    if (entryDate && initialWater && initialWater < entryDate)
      return toast("L'innaffiatura non può precedere la data di ingresso.");
    const plant = {
      id: makeId(),
      name,
      entryDate,
      frequency,
      frequencyUnit: data.get("frequencyUnit"),
      notes: String(data.get("notes") || "").trim(),
      events: initialWater
        ? [{ id: makeId(), date: initialWater, type: "watering", notes: "" }]
        : [],
    };
    try {
      await putRecord("plants", plant);
      setRoute({ page: "home" });
      toast("Pianta aggiunta.");
    } catch (error) {
      toast(`Salvataggio non riuscito: ${error.message}`);
    }
  };
}
async function renderDetail(id) {
  const plant = await storeGet("plants", id);
  if (!plant) {
    setRoute({ page: "home" });
    return;
  }
  const history = [...(plant.events || [])].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      eventLabel(a.type).localeCompare(eventLabel(b.type), "it"),
  );
  const settings = await getSettings();
  const status = statusFor(plant, settings);
  const historyHTML = history.length
    ? `<div class="history-table-wrap"><table class="history-table"><thead><tr><th>Data</th><th>Tipo di evento</th><th>Note</th><th>Azioni</th></tr></thead><tbody>${history.map((item) => `<tr><td>${escapeHTML(new Date(item.date + "T00:00:00").toLocaleDateString("it-IT"))}</td><td>${escapeHTML(eventLabel(item.type))}</td><td>${escapeHTML(item.notes || "") || "—"}</td><td><div class="history-actions"><button class="small-button" data-edit-event="${escapeHTML(item.id)}">Modifica</button><button class="small-button delete" data-delete-event="${escapeHTML(item.id)}">Elimina</button></div></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="help-text">Nessun evento registrato.</p>`;
  view.innerHTML = `<div class="page-heading"><div><h1>Scheda inquilino</h1><p>Modifica i dati anagrafici e lo storico degli eventi</p></div></div><div class="detail-card"><div class="detail-heading"><div><h1>${escapeHTML(plant.name)}</h1><p>Ultima innaffiatura: <strong>${latestWatering(plant) || "Non registrata"}</strong></p></div><span class="status" style="--status-bg:${status.bg};--status-border:${status.border}">${status.label}</span></div><h2 class="section-title">Dati dell'inquilino</h2>${plantForm(plant)}<div class="history-heading"><h2 class="section-title">Storico eventi</h2><button class="small-button" id="addEvent">AGGIUNGI EVENTO</button></div>${historyHTML}<div class="button-row"><button class="button danger" id="deletePlant">ALLONTANA INQUILINO</button></div></div>`;
  const form = view.querySelector("#plantForm");
  form.querySelector("#cancelForm").remove();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const name = String(data.get("name") || "").trim();
    const frequency = Number(data.get("frequency"));
    const entryDate = String(data.get("entryDate") || "");
    if (
      !name ||
      !Number.isInteger(frequency) ||
      frequency < 1 ||
      frequency > 3650
    )
      return toast(
        "Inserisci un nome e una frequenza intera maggiore di zero.",
      );
    if (entryDate && (!validDate(entryDate) || entryDate > todayISO()))
      return toast("La data di ingresso deve essere valida e non futura.");
    const fresh = await storeGet("plants", id);
    if (entryDate && fresh.events.some((item) => item.date < entryDate))
      return toast(
        "La data di ingresso non può essere successiva a un evento registrato.",
      );
    Object.assign(fresh, {
      name,
      entryDate,
      frequency,
      frequencyUnit: data.get("frequencyUnit"),
      notes: String(data.get("notes") || "").trim(),
    });
    try {
      await putRecord("plants", fresh);
      await renderDetail(id);
      toast("Modifiche salvate.");
    } catch (error) {
      toast(error.message);
    }
  };
  view.querySelector("#addEvent").onclick = () => showEventForm(id);
  view.querySelectorAll("[data-edit-event]").forEach(
    (button) =>
      (button.onclick = () => {
        const item = history.find(
          (event) => event.id === button.dataset.editEvent,
        );
        if (item) showEventForm(id, item);
      }),
  );
  view.querySelectorAll("[data-delete-event]").forEach(
    (button) =>
      (button.onclick = () => {
        const item = history.find(
          (event) => event.id === button.dataset.deleteEvent,
        );
        if (!item) return;
        showDialog(
          "Eliminare l'evento?",
          `Verrà eliminato l'evento ${eventLabel(item.type)} del ${item.date}.`,
          [
            { label: "ANNULLA" },
            {
              label: "ELIMINA",
              danger: true,
              run: async () => {
                try {
                  const fresh = await storeGet("plants", id);
                  fresh.events = fresh.events.filter(
                    (event) => event.id !== item.id,
                  );
                  await putRecord("plants", fresh);
                  await renderDetail(id);
                  toast("Evento eliminato.");
                } catch (error) {
                  toast(error.message);
                }
              },
            },
          ],
        );
      }),
  );
  view.querySelector("#deletePlant").onclick = () =>
    showDialog(
      "Eliminare la pianta?",
      `La pianta ${plant.name} e tutto il suo storico verranno eliminati definitivamente.`,
      [
        { label: "ANNULLA" },
        {
          label: "ELIMINA",
          danger: true,
          run: async () => {
            await removePlant(id);
            setRoute({ page: "home" });
            toast("Pianta eliminata.");
          },
        },
      ],
    );
}
async function renderSettings() {
  const settings = await getSettings();
  view.innerHTML = `<div class="page-heading"><div><h1>Impostazioni</h1><p>Preferenze e backup del dispositivo</p></div></div><div class="settings-card"><div class="setting-row"><div><label for="redDelay">Soglia GIALLO → ROSSO</label><p>Giorni di tolleranza oltre la frequenza.</p></div><input id="redDelay" type="number" min="0" max="365" step="1" value="${settings.redDelay}"></div><div class="setting-row"><div><label for="sortOrder">Ordina piante</label><p>Le piante senza data restano in fondo.</p></div><select id="sortOrder"><option value="name" ${settings.sort === "name" ? "selected" : ""}>Nome (A–Z)</option><option value="days" ${settings.sort === "days" ? "selected" : ""}>Giorni trascorsi</option></select></div><div class="button-row"><button id="saveSettings" class="button primary">SALVA IMPOSTAZIONI</button></div><h2 class="section-title">Backup del database</h2><p class="help-text">Il file contiene piante, eventi e impostazioni. Conservalo in un luogo sicuro per poterlo importare in seguito.</p><div class="backup-actions"><button id="exportButton" class="button">ESPORTA DATABASE</button><button id="importButton" class="button">IMPORTA DATABASE</button><input id="importFile" type="file" accept=".json,application/json" hidden></div><p class="app-version">Formato backup POPPY TOWER v${FORMAT_VERSION}</p></div>`;
  view.querySelector("#saveSettings").onclick = async () => {
    const redDelay = Number(view.querySelector("#redDelay").value);
    if (!Number.isInteger(redDelay) || redDelay < 0 || redDelay > 365)
      return toast("La soglia deve essere un numero intero tra 0 e 365.");
    await saveSettings({
      redDelay,
      sort: view.querySelector("#sortOrder").value,
    });
    toast("Impostazioni salvate.");
  };
  view.querySelector("#exportButton").onclick = exportBackup;
  const fileInput = view.querySelector("#importFile");
  view.querySelector("#importButton").onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    if (fileInput.files?.[0]) {
      try {
        await importBackup(fileInput.files[0]);
      } finally {
        fileInput.value = "";
      }
    }
  };
}
async function exportBackup() {
  try {
    const { plants, settings } = await readAll();
    const backup = {
      format: "poppy-tower-backup",
      version: FORMAT_VERSION,
      schemaVersion: 2,
      exportedAt: todayISO(),
      settings,
      plants: plants.map((plant) => ({
        id: plant.id,
        name: plant.name,
        entryDate: plant.entryDate || "",
        frequency: plant.frequency,
        frequencyUnit: plant.frequencyUnit,
        notes: plant.notes || "",
        events: (plant.events || [])
          .map((item) => ({
            id: item.id,
            date: item.date,
            type: item.type,
            notes: item.notes || "",
          }))
          .sort((a, b) => b.date.localeCompare(a.date)),
      })),
    };
    const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], {
      type: "application/json",
    });
    const fileName = `poppy-tower-backup-${todayISO()}.json`;
    const file = new File([blob], fileName, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] }) && navigator.share) {
      try {
        await navigator.share({ files: [file], title: "Backup POPPY TOWER" });
        toast("Backup condiviso.");
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Backup scaricato.");
  } catch (error) {
    toast(`Esportazione non riuscita: ${error.message}`);
  }
}
function validateBackup(data) {
  const fail = (message) => {
    throw new Error(message);
  };
  if (!data || typeof data !== "object" || Array.isArray(data))
    fail("Il file non contiene un oggetto JSON.");
  const isV2 = data.schemaVersion === 2;
  const isV1 =
    data.format === "poppy-tower-backup" &&
    data.version === 1 &&
    data.schemaVersion === undefined;
  if (
    !(isV2 && data.format === "poppy-tower-backup" && data.version === 2) &&
    !isV1
  )
    fail("Formato o versione del backup non supportati.");
  if (
    data.exportedAt !== undefined &&
    (!validDate(data.exportedAt) || data.exportedAt > todayISO())
  )
    fail("La data di esportazione non è valida o è futura.");
  if (!Array.isArray(data.plants)) fail("Manca l'elenco delle piante.");
  if (
    !data.settings ||
    typeof data.settings !== "object" ||
    !Number.isInteger(data.settings.redDelay) ||
    data.settings.redDelay < 0 ||
    data.settings.redDelay > 365 ||
    !["name", "days"].includes(data.settings.sort)
  )
    fail("Le impostazioni del backup non sono valide.");
  const plantIds = new Set();
  const eventIds = new Set();
  const today = todayISO();
  const plants = data.plants.map((plant, index) => {
    if (!plant || typeof plant !== "object" || Array.isArray(plant))
      fail(`Dati non validi per la pianta ${index + 1}.`);
    if (
      typeof plant.id !== "string" ||
      !plant.id.trim() ||
      plantIds.has(plant.id)
    )
      fail(`Identificativo mancante o duplicato alla pianta ${index + 1}.`);
    plantIds.add(plant.id);
    if (
      typeof plant.name !== "string" ||
      !plant.name.trim() ||
      plant.name.length > 80
    )
      fail(`Nome non valido alla pianta ${index + 1}.`);
    if (
      plant.entryDate !== "" &&
      (!validDate(plant.entryDate) || plant.entryDate > today)
    )
      fail(`Data di ingresso non valida per ${plant.name}.`);
    if (
      !Number.isInteger(plant.frequency) ||
      plant.frequency < 1 ||
      plant.frequency > 3650 ||
      !["days", "weeks"].includes(plant.frequencyUnit)
    )
      fail(`Frequenza non valida per ${plant.name}.`);
    if (
      typeof (plant.notes || "") !== "string" ||
      (plant.notes || "").length > 5000
    )
      fail(`Note non valide per ${plant.name}.`);
    let events;
    if (isV1) {
      if (!Array.isArray(plant.wateringHistory))
        fail(`Storico mancante o non valido per ${plant.name}.`);
      const dates = new Set();
      for (const date of plant.wateringHistory) {
        if (!validDate(date) || date > today)
          fail(`Data futura o non valida nello storico di ${plant.name}.`);
        if (dates.has(date))
          fail(`Registrazione duplicata nello storico di ${plant.name}.`);
        if (plant.entryDate && date < plant.entryDate)
          fail(`Lo storico di ${plant.name} precede la data di ingresso.`);
        dates.add(date);
      }
      events = [...dates].map((date) => ({
        id: makeId(),
        date,
        type: "watering",
        notes: "",
      }));
    } else {
      if (!Array.isArray(plant.events))
        fail(`Elenco eventi mancante o non valido per ${plant.name}.`);
      events = plant.events.map((item, eventIndex) => {
        if (!item || typeof item !== "object" || Array.isArray(item))
          fail(`Evento ${eventIndex + 1} non valido per ${plant.name}.`);
        if (
          typeof item.id !== "string" ||
          !item.id.trim() ||
          eventIds.has(item.id)
        )
          fail(`Identificativo evento mancante o duplicato per ${plant.name}.`);
        eventIds.add(item.id);
        if (
          !validDate(item.date) ||
          item.date > today ||
          (plant.entryDate && item.date < plant.entryDate)
        )
          fail(`Data evento non valida per ${plant.name}.`);
        if (!EVENT_TYPE_CODES.has(item.type))
          fail(`Tipo evento non supportato per ${plant.name}.`);
        if (typeof item.notes !== "string" || item.notes.length > 5000)
          fail(`Note evento non valide per ${plant.name}.`);
        return {
          id: item.id,
          date: item.date,
          type: item.type,
          notes: item.notes,
        };
      });
      const wateringDates = events
        .filter((item) => item.type === "watering")
        .map((item) => item.date);
      if (new Set(wateringDates).size !== wateringDates.length)
        fail(`Innaffiature duplicate per ${plant.name}.`);
    }
    return {
      id: plant.id,
      name: plant.name.trim(),
      entryDate: plant.entryDate || "",
      frequency: plant.frequency,
      frequencyUnit: plant.frequencyUnit,
      notes: plant.notes || "",
      events,
    };
  });
  return {
    plants,
    settings: { redDelay: data.settings.redDelay, sort: data.settings.sort },
  };
}
async function importBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    toast("Il file non è un JSON valido.");
    return;
  }
  let backup;
  try {
    backup = validateBackup(parsed);
  } catch (error) {
    toast(error.message);
    return;
  }
  showDialog(
    "Sostituire tutti i dati?",
    "L'importazione sostituirà completamente tutti i dati attualmente presenti in POPPY TOWER. Vuoi procedere?",
    [
      { label: "ANNULLA" },
      {
        label: "CONFERMA",
        primary: true,
        run: async () => {
          try {
            const tx = db.transaction(["plants", "settings"], "readwrite");
            const plants = tx.objectStore("plants");
            const settings = tx.objectStore("settings");
            plants.clear();
            for (const plant of backup.plants) plants.put(plant);
            settings.clear();
            settings.put({ key: "general", value: backup.settings });
            await transactionDone(tx);
            setRoute({ page: "home" });
            toast("Database importato correttamente.");
          } catch (error) {
            toast(`Importazione non riuscita: ${error.message}`);
          }
        },
      },
    ],
  );
}

document.querySelector("#addButton").onclick = () => setRoute({ page: "new" });
document.querySelector("#settingsButton").onclick = () =>
  setRoute({ page: "settings" });
backButton.onclick = () => setRoute({ page: "home" });
window.addEventListener("hashchange", () => {
  if (location.hash === "#home") setRoute({ page: "home" });
});
async function start() {
  try {
    db = await openDatabase();
    const existing = await storeGet("settings", "general");
    if (!existing) await saveSettings({ redDelay: 3, sort: "name" });
    await render();
  } catch (error) {
    showFatal(
      new Error(
        `Il database locale non è disponibile: ${error.message || "Apri l'app tramite un server locale o HTTPS e riprova."}`,
      ),
    );
  }
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  )
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
}
start();
