"use strict";

const DB_NAME = "poppy-tower";
const DB_VERSION = 1;
const FORMAT_VERSION = 1;
const view = document.querySelector("#view");
const dialogHost = document.querySelector("#dialogHost");
const toastEl = document.querySelector("#toast");
const backButton = document.querySelector("#backButton");
const homeActions = document.querySelector("#homeActions");
let db;
let currentRoute = { page: "home" };
let toastTimer;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("plants")) database.createObjectStore("plants", { keyPath: "id" });
      if (!database.objectStoreNames.contains("settings")) database.createObjectStore("settings", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function requestResult(request) { return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
function transactionDone(transaction) { return new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error || new Error("Operazione annullata.")); }); }
function storeGetAll(name) { return requestResult(db.transaction(name, "readonly").objectStore(name).getAll()); }
function storeGet(name, key) { return requestResult(db.transaction(name, "readonly").objectStore(name).get(key)); }
async function putRecord(store, value) { const tx = db.transaction(store, "readwrite"); tx.objectStore(store).put(value); await transactionDone(tx); }
async function removePlant(id) { const tx = db.transaction("plants", "readwrite"); tx.objectStore("plants").delete(id); await transactionDone(tx); }
async function getSettings() { return (await storeGet("settings", "general"))?.value || { redDelay: 3, sort: "name" }; }
async function saveSettings(settings) { await putRecord("settings", { key: "general", value: settings }); }
async function readAll() { const [plants, settings] = await Promise.all([storeGetAll("plants"), getSettings()]); return { plants, settings }; }

const pad = value => String(value).padStart(2, "0");
function todayISO() { const now = new Date(); return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`; }
function validDate(value) { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const [y, m, d] = value.split("-").map(Number); const date = new Date(y, m - 1, d); return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d; }
function daysBetween(start, end = todayISO()) { if (!validDate(start) || !validDate(end)) return 0; const [sy, sm, sd] = start.split("-").map(Number); const [ey, em, ed] = end.split("-").map(Number); return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000); }
function latestHistory(plant) { return [...(plant.wateringHistory || [])].sort().at(-1) || null; }
function statusFor(plant, settings) {
  const last = latestHistory(plant);
  if (!last) return { key: "gray", label: "NON REGISTRATA", bg: "var(--gray)", border: "var(--gray-border)" };
  const elapsed = daysBetween(last);
  const frequencyDays = plant.frequency * (plant.frequencyUnit === "weeks" ? 7 : 1);
  if (elapsed < frequencyDays) return { key: "green", label: "TUTTO OK", bg: "var(--green)", border: "var(--green-border)" };
  if (elapsed === frequencyDays || elapsed < frequencyDays + settings.redDelay) return { key: "yellow", label: "DA CONTROLLARE", bg: "var(--yellow)", border: "var(--yellow-border)" };
  return { key: "red", label: "IN RITARDO", bg: "var(--red)", border: "var(--red-border)" };
}
function escapeHTML(value = "") { return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function toast(message) { toastEl.textContent = message; toastEl.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800); }
function showDialog(title, message, actions) {
  dialogHost.innerHTML = `<div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><h2 id="dialogTitle">${escapeHTML(title)}</h2><p>${escapeHTML(message)}</p><div class="button-row"></div></section></div>`;
  const row = dialogHost.querySelector(".button-row");
  for (const action of actions) { const button = document.createElement("button"); button.className = `button ${action.primary ? "primary" : action.danger ? "danger" : "subtle"}`; button.textContent = action.label; button.onclick = () => { dialogHost.replaceChildren(); action.run?.(); }; row.append(button); }
  dialogHost.querySelector(".dialog-backdrop").addEventListener("click", event => { if (event.target === event.currentTarget) dialogHost.replaceChildren(); });
}
function dateInput(value = "") { return `<input type="date" value="${escapeHTML(value)}" max="${todayISO()}">`; }
function setRoute(route) { currentRoute = route; render().catch(showFatal); }
function showFatal(error) { console.error(error); view.innerHTML = `<div class="empty-state"><h2>Impossibile aprire i dati</h2><p>${escapeHTML(error?.message || "Il database locale non è disponibile.")}</p></div>`; }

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
  plants.sort((a, b) => settings.sort === "days" ? (latestHistory(b) ? daysBetween(latestHistory(b)) : -1) - (latestHistory(a) ? daysBetween(latestHistory(a)) : -1) || a.name.localeCompare(b.name, "it") : a.name.localeCompare(b.name, "it"));
  view.innerHTML = `<div class="page-heading"><div><h1>Le tue piante</h1><p>${plants.length} ${plants.length === 1 ? "pianta registrata" : "piante registrate"}</p></div></div>${plants.length ? `<div class="plant-list">${plants.map(plant => {
    const status = statusFor(plant, settings); const last = latestHistory(plant); const elapsed = last ? daysBetween(last) : null;
    return `<article class="plant-card" style="--status-bg:${status.bg};--status-border:${status.border}" data-open="${escapeHTML(plant.id)}" role="button" tabindex="0" aria-label="Apri la scheda di ${escapeHTML(plant.name)}"><span class="plant-name">${escapeHTML(plant.name)}</span><span class="status">${status.label}</span><div class="plant-age">${last ? `<strong>${elapsed}</strong><span class="age-label">${elapsed === 1 ? "giorno" : "giorni"} dall'ultima innaffiatura</span>` : `<strong class="age-label">Non registrata</strong>`}</div><button class="water-button" data-water="${escapeHTML(plant.id)}" ${last === todayISO() ? "disabled title=\"Innaffiatura già registrata oggi\"" : ""}>${last === todayISO() ? "FATTO OGGI" : "ACQUA"}</button></article>`;
  }).join("")}</div>` : `<div class="empty-state"><div class="flower">✿</div><h2>La torre è pronta a fiorire</h2><p>Aggiungi la tua prima pianta per iniziare a tenere traccia delle innaffiature.</p></div>`}`;
  view.querySelectorAll("[data-open]").forEach(card => { card.addEventListener("click", () => setRoute({ page: "detail", id: card.dataset.open })); card.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setRoute({ page: "detail", id: card.dataset.open }); } }); });
  view.querySelectorAll("[data-water]").forEach(button => button.addEventListener("click", event => { event.stopPropagation(); askWater(button.dataset.water); }));
}
async function askWater(id) {
  const plant = await storeGet("plants", id); if (!plant) return;
  if (latestHistory(plant) === todayISO()) { toast("Hai già registrato l'innaffiatura di oggi."); return; }
  showDialog("Registra innaffiatura", `Confermi di aver innaffiato ${plant.name} oggi?`, [{ label: "ANNULLA", run: () => {} }, { label: "CONFERMA", primary: true, run: async () => { try { const fresh = await storeGet("plants", id); if (latestHistory(fresh) !== todayISO()) { fresh.wateringHistory.push(todayISO()); fresh.wateringHistory.sort().reverse(); await putRecord("plants", fresh); } await render(); toast("Innaffiatura registrata."); } catch (error) { toast(error.message); } } }]);
}
function plantForm(plant = {}) {
  const frequency = plant.frequency ?? ""; const unit = plant.frequencyUnit || "days";
  return `<div class="form-card"><form id="plantForm" novalidate><div class="form-grid"><div class="field full"><label for="plantName">Nome *</label><input id="plantName" name="name" maxlength="80" required value="${escapeHTML(plant.name || "")}" placeholder="Es. Bulby"></div><div class="field"><label for="purchaseDate">Data di acquisto</label>${dateInput(plant.purchaseDate || "") .replace("<input", '<input id="purchaseDate" name="purchaseDate"')}</div>${plant.id ? "" : `<div class="field"><label for="initialWater">Ultima innaffiatura (facoltativa)</label>${dateInput("").replace("<input", '<input id="initialWater" name="initialWater"')}</div>`}<div class="field full"><span class="field-label">Frequenza di innaffiatura *</span><div class="frequency-row"><input aria-label="Frequenza" name="frequency" type="number" min="1" max="3650" step="1" required value="${escapeHTML(frequency)}" placeholder="Numero"><select name="frequencyUnit" aria-label="Unità della frequenza"><option value="days" ${unit === "days" ? "selected" : ""}>giorni</option><option value="weeks" ${unit === "weeks" ? "selected" : ""}>settimane</option></select></div></div><div class="field full"><label for="notes">Note</label><textarea id="notes" name="notes" maxlength="5000" placeholder="Indicazioni per la cura della pianta">${escapeHTML(plant.notes || "")}</textarea></div></div><div class="button-row"><button class="button primary" type="submit">${plant.id ? "SALVA" : "CONFERMA"}</button><button class="button subtle" type="button" id="cancelForm">ANNULLA</button></div></form></div>`;
}
async function renderNewPlant() {
  view.innerHTML = `<div class="page-heading"><div><h1>Nuova pianta</h1><p>Aggiungi una pianta al registro</p></div></div>${plantForm()}`;
  view.querySelector("#cancelForm").onclick = () => setRoute({ page: "home" });
  view.querySelector("#plantForm").onsubmit = async event => {
    event.preventDefault(); const data = new FormData(event.currentTarget); const name = String(data.get("name") || "").trim(); const frequency = Number(data.get("frequency")); const purchaseDate = String(data.get("purchaseDate") || ""); const initialWater = String(data.get("initialWater") || "");
    if (!name || !Number.isInteger(frequency) || frequency < 1 || frequency > 3650) return toast("Inserisci un nome e una frequenza intera maggiore di zero.");
    if ((purchaseDate && (!validDate(purchaseDate) || purchaseDate > todayISO())) || (initialWater && (!validDate(initialWater) || initialWater > todayISO()))) return toast("Le date devono essere valide e non future.");
    if (purchaseDate && initialWater && initialWater < purchaseDate) return toast("L'innaffiatura non può precedere la data di acquisto.");
    const plant = { id: crypto.randomUUID(), name, purchaseDate, frequency, frequencyUnit: data.get("frequencyUnit"), notes: String(data.get("notes") || "").trim(), wateringHistory: initialWater ? [initialWater] : [] };
    try { await putRecord("plants", plant); setRoute({ page: "home" }); toast("Pianta aggiunta."); } catch (error) { toast(`Salvataggio non riuscito: ${error.message}`); }
  };
}
async function renderDetail(id) {
  const plant = await storeGet("plants", id); if (!plant) { setRoute({ page: "home" }); return; }
  const history = [...plant.wateringHistory].sort().reverse();
  view.innerHTML = `<div class="page-heading"><div><h1>Scheda pianta</h1><p>Modifica i dati e lo storico</p></div></div><div class="detail-card"><div class="detail-heading"><div><h1>${escapeHTML(plant.name)}</h1><p>Ultima innaffiatura: <strong>${latestHistory(plant) || "Non registrata"}</strong></p></div><span class="status" style="--status-bg:${statusFor(plant, await getSettings()).bg};--status-border:${statusFor(plant, await getSettings()).border}">${statusFor(plant, await getSettings()).label}</span></div><h2 class="section-title">Dati della pianta</h2>${plantForm(plant)}<h2 class="section-title">Storico innaffiature</h2><div class="history-list">${history.length ? history.map((date, index) => `<div class="history-row"><label class="help-text" for="history-${index}">${index === 0 ? "Più recente" : "Data"}</label><input id="history-${index}" type="date" value="${date}" max="${todayISO()}" data-history-index="${index}"><button class="small-button delete" data-delete-history="${index}" aria-label="Elimina registrazione ${date}">Elimina</button></div>`).join("") : `<p class="help-text">Nessuna innaffiatura registrata.</p>`}</div><div class="button-row"><button class="button danger" id="deletePlant">ELIMINA PIANTA</button></div></div>`;
  const form = view.querySelector("#plantForm"); form.querySelector("#cancelForm").remove();
  form.onsubmit = async event => {
    event.preventDefault(); const data = new FormData(form); const name = String(data.get("name") || "").trim(); const frequency = Number(data.get("frequency")); const purchaseDate = String(data.get("purchaseDate") || "");
    if (!name || !Number.isInteger(frequency) || frequency < 1 || frequency > 3650) return toast("Inserisci un nome e una frequenza intera maggiore di zero.");
    if (purchaseDate && (!validDate(purchaseDate) || purchaseDate > todayISO())) return toast("La data di acquisto deve essere valida e non futura.");
    const fresh = await storeGet("plants", id); if (purchaseDate && fresh.wateringHistory.some(date => date < purchaseDate)) return toast("La data di acquisto non può essere successiva a un'innaffiatura registrata.");
    Object.assign(fresh, { name, purchaseDate, frequency, frequencyUnit: data.get("frequencyUnit"), notes: String(data.get("notes") || "").trim() });
    try { await putRecord("plants", fresh); await renderDetail(id); toast("Modifiche salvate."); } catch (error) { toast(error.message); }
  };
  view.querySelectorAll("[data-history-index]").forEach(input => input.addEventListener("change", async () => {
    const rowIndex = Number(input.dataset.historyIndex); const oldDate = history[rowIndex]; const newDate = input.value; const fresh = await storeGet("plants", id);
    if (!validDate(newDate) || newDate > todayISO() || fresh.wateringHistory.includes(newDate) && newDate !== oldDate || fresh.purchaseDate && newDate < fresh.purchaseDate) { toast("La data non è valida, è duplicata o precede l'acquisto."); await renderDetail(id); return; }
    fresh.wateringHistory = fresh.wateringHistory.map(date => date === oldDate ? newDate : date).sort().reverse(); await putRecord("plants", fresh); await renderDetail(id); toast("Storico aggiornato.");
  }));
  view.querySelectorAll("[data-delete-history]").forEach(button => button.onclick = () => { const date = history[Number(button.dataset.deleteHistory)]; showDialog("Eliminare registrazione?", `Verrà eliminata l'innaffiatura del ${date}.`, [{ label: "ANNULLA" }, { label: "ELIMINA", danger: true, run: async () => { const fresh = await storeGet("plants", id); fresh.wateringHistory = fresh.wateringHistory.filter(item => item !== date); await putRecord("plants", fresh); await renderDetail(id); toast("Registrazione eliminata."); } }]); });
  view.querySelector("#deletePlant").onclick = () => showDialog("Eliminare la pianta?", `La pianta ${plant.name} e tutto il suo storico verranno eliminati definitivamente.`, [{ label: "ANNULLA" }, { label: "ELIMINA", danger: true, run: async () => { await removePlant(id); setRoute({ page: "home" }); toast("Pianta eliminata."); } }]);
}
async function renderSettings() {
  const settings = await getSettings();
  view.innerHTML = `<div class="page-heading"><div><h1>Impostazioni</h1><p>Preferenze e backup del dispositivo</p></div></div><div class="settings-card"><div class="setting-row"><div><label for="redDelay">Soglia GIALLO → ROSSO</label><p>Giorni di tolleranza oltre la frequenza.</p></div><input id="redDelay" type="number" min="0" max="365" step="1" value="${settings.redDelay}"></div><div class="setting-row"><div><label for="sortOrder">Ordina piante</label><p>Le piante senza data restano in fondo.</p></div><select id="sortOrder"><option value="name" ${settings.sort === "name" ? "selected" : ""}>Nome (A–Z)</option><option value="days" ${settings.sort === "days" ? "selected" : ""}>Giorni trascorsi</option></select></div><div class="button-row"><button id="saveSettings" class="button primary">SALVA IMPOSTAZIONI</button></div><h2 class="section-title">Backup del database</h2><p class="help-text">Il file contiene piante, storico e impostazioni. Conservalo in un luogo sicuro per poterlo importare in seguito.</p><div class="backup-actions"><button id="exportButton" class="button">ESPORTA DATABASE</button><button id="importButton" class="button">IMPORTA DATABASE</button><input id="importFile" type="file" accept=".json,application/json" hidden></div><p class="app-version">Formato backup POPPY TOWER v${FORMAT_VERSION}</p></div>`;
  view.querySelector("#saveSettings").onclick = async () => { const redDelay = Number(view.querySelector("#redDelay").value); if (!Number.isInteger(redDelay) || redDelay < 0 || redDelay > 365) return toast("La soglia deve essere un numero intero tra 0 e 365."); await saveSettings({ redDelay, sort: view.querySelector("#sortOrder").value }); toast("Impostazioni salvate."); };
  view.querySelector("#exportButton").onclick = exportBackup;
  const fileInput = view.querySelector("#importFile"); view.querySelector("#importButton").onclick = () => fileInput.click();
  fileInput.onchange = async () => { if (fileInput.files?.[0]) { try { await importBackup(fileInput.files[0]); } finally { fileInput.value = ""; } } };
}
async function exportBackup() {
  try {
    const { plants, settings } = await readAll();
    const backup = { format: "poppy-tower-backup", version: FORMAT_VERSION, exportedAt: todayISO(), settings, plants: plants.map(plant => ({ id: plant.id, name: plant.name, purchaseDate: plant.purchaseDate || "", frequency: plant.frequency, frequencyUnit: plant.frequencyUnit, notes: plant.notes || "", wateringHistory: [...plant.wateringHistory].sort().reverse() })) };
    const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], { type: "application/json" }); const fileName = `poppy-tower-backup-${todayISO()}.json`; const file = new File([blob], fileName, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] }) && navigator.share) { try { await navigator.share({ files: [file], title: "Backup POPPY TOWER" }); toast("Backup condiviso."); return; } catch (error) { if (error.name === "AbortError") return; } }
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = fileName; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); toast("Backup scaricato.");
  } catch (error) { toast(`Esportazione non riuscita: ${error.message}`); }
}
function validateBackup(data) {
  const fail = message => { throw new Error(message); };
  if (!data || typeof data !== "object" || Array.isArray(data)) fail("Il file non contiene un oggetto JSON.");
  if (data.format !== "poppy-tower-backup" || data.version !== FORMAT_VERSION) fail("Formato o versione del backup non supportati.");
  if (data.exportedAt !== undefined && (!validDate(data.exportedAt) || data.exportedAt > todayISO())) fail("La data di esportazione non è valida o è futura.");
  if (!Array.isArray(data.plants)) fail("Manca l'elenco delle piante.");
  if (!data.settings || typeof data.settings !== "object" || !Number.isInteger(data.settings.redDelay) || data.settings.redDelay < 0 || data.settings.redDelay > 365 || !["name", "days"].includes(data.settings.sort)) fail("Le impostazioni del backup non sono valide.");
  const ids = new Set(); const today = todayISO();
  const plants = data.plants.map((plant, index) => {
    if (!plant || typeof plant !== "object" || Array.isArray(plant)) fail(`Dati non validi per la pianta ${index + 1}.`);
    if (typeof plant.id !== "string" || !plant.id.trim() || ids.has(plant.id)) fail(`Identificativo mancante o duplicato alla pianta ${index + 1}.`); ids.add(plant.id);
    if (typeof plant.name !== "string" || !plant.name.trim() || plant.name.length > 80) fail(`Nome non valido alla pianta ${index + 1}.`);
    if (plant.purchaseDate !== "" && (!validDate(plant.purchaseDate) || plant.purchaseDate > today)) fail(`Data di acquisto non valida per ${plant.name}.`);
    if (!Number.isInteger(plant.frequency) || plant.frequency < 1 || plant.frequency > 3650 || !["days", "weeks"].includes(plant.frequencyUnit)) fail(`Frequenza non valida per ${plant.name}.`);
    if (typeof (plant.notes || "") !== "string" || (plant.notes || "").length > 5000) fail(`Note non valide per ${plant.name}.`);
    if (!Array.isArray(plant.wateringHistory)) fail(`Storico mancante o non valido per ${plant.name}.`);
    const historySet = new Set();
    for (const date of plant.wateringHistory) { if (!validDate(date) || date > today) fail(`Data futura o non valida nello storico di ${plant.name}.`); if (historySet.has(date)) fail(`Registrazione duplicata nello storico di ${plant.name}.`); if (plant.purchaseDate && date < plant.purchaseDate) fail(`Lo storico di ${plant.name} precede la data di acquisto.`); historySet.add(date); }
    return { id: plant.id, name: plant.name.trim(), purchaseDate: plant.purchaseDate || "", frequency: plant.frequency, frequencyUnit: plant.frequencyUnit, notes: plant.notes || "", wateringHistory: [...plant.wateringHistory].sort().reverse() };
  });
  return { plants, settings: { redDelay: data.settings.redDelay, sort: data.settings.sort } };
}
async function importBackup(file) {
  let parsed; try { parsed = JSON.parse(await file.text()); } catch { toast("Il file non è un JSON valido."); return; }
  let backup; try { backup = validateBackup(parsed); } catch (error) { toast(error.message); return; }
  showDialog("Sostituire tutti i dati?", "L'importazione sostituirà completamente tutti i dati attualmente presenti in POPPY TOWER. Vuoi procedere?", [{ label: "ANNULLA" }, { label: "CONFERMA", primary: true, run: async () => {
    try { const tx = db.transaction(["plants", "settings"], "readwrite"); const plants = tx.objectStore("plants"); const settings = tx.objectStore("settings"); plants.clear(); for (const plant of backup.plants) plants.put(plant); settings.clear(); settings.put({ key: "general", value: backup.settings }); await transactionDone(tx); setRoute({ page: "home" }); toast("Database importato correttamente."); }
    catch (error) { toast(`Importazione non riuscita: ${error.message}`); }
  } }]);
}

document.querySelector("#addButton").onclick = () => setRoute({ page: "new" });
document.querySelector("#settingsButton").onclick = () => setRoute({ page: "settings" });
backButton.onclick = () => setRoute({ page: "home" });
window.addEventListener("hashchange", () => { if (location.hash === "#home") setRoute({ page: "home" }); });
async function start() {
  try { db = await openDatabase(); const existing = await storeGet("settings", "general"); if (!existing) await saveSettings({ redDelay: 3, sort: "name" }); await render(); }
  catch (error) { showFatal(new Error("Il database locale non è disponibile. Apri l'app tramite un server locale o HTTPS e riprova.")); }
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) navigator.serviceWorker.register("./service-worker.js").catch(() => {});
}
start();
