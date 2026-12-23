"use strict";

const catalogForm = byId("milling-catalog");
let catalogDirty = false;
let catalogVersion = null;
let serviceCatalogVersion = null;
let serviceRates = null;
let quoteRequest = 0;

function inputField(label, input) {
  const field = el("label", "", "field field-label");
  field.append(el("span", label), input);
  return field;
}

function decimalInput(name, step, value = "") {
  const input = el("input");
  input.type = "number";
  input.name = name;
  input.min = "0";
  input.step = step;
  input.inputMode = step === "1" ? "numeric" : "decimal";
  input.value = value;
  return input;
}

function rateValue(cents) {
  return cents === null || cents === undefined ? "" : (cents / 100).toFixed(2);
}

function appendSackRate(option) {
  const list = byId("sack-rates");
  const row = el("div", "", "repeating-row sack-rate-row");
  row.dataset.optionId = option?.id || newEntryId();
  const name = el("input");
  name.name = "sack_name";
  name.maxLength = 60;
  name.required = true;
  name.value = option?.name || "";
  const weight = el("select");
  weight.name = "sack_weight";
  weight.required = true;
  weight.append(new Option("25 kg", "25"), new Option("50 kg", "50"));
  weight.value = String(option?.weight || 25);
  const price = decimalInput("sack_rate", "0.01", rateValue(option?.rate));
  const remove = el("button", "", "button outline remove-action");
  remove.type = "button";
  remove.append(actionIcon("trash"), "Remove");
  remove.setAttribute("aria-label", "Remove this sack price");
  remove.title = "Remove this sack price";
  remove.onclick = () => {
    row.remove();
    catalogDirty = true;
    byId("add-sack-rate").disabled = false;
    byId("add-sack-rate").focus();
  };
  row.append(inputField("Sack name", name), inputField("Size", weight), inputField("Price (₱)", price), remove);
  list.append(row);
  byId("add-sack-rate").disabled = list.childElementCount >= 20;
  if (!option) name.focus();
}

function appendLessRate(line = {name: "", rate: null}) {
  const list = byId("less-rates");
  if (list.childElementCount >= 20) return;
  const row = el("div", "", "repeating-row");
  const name = el("input");
  name.name = "less_name";
  name.maxLength = 60;
  name.required = true;
  name.value = line.name;
  const price = decimalInput("less_rate", "0.01", rateValue(line.rate));
  const remove = el("button", "Remove", "button outline");
  remove.type = "button";
  remove.onclick = () => {
    row.remove();
    catalogDirty = true;
    byId("add-less-rate").disabled = false;
  };
  row.append(inputField("Item name", name), inputField("Price per kilo (₱)", price), remove);
  list.append(row);
  byId("add-less-rate").disabled = list.childElementCount >= 20;
}

function renderCatalog() {
  const catalog = state.catalog;
  if (!catalog || catalogDirty || catalogVersion === catalog.version) return;
  catalogVersion = catalog.version;
  byId("milling-rate").value = rateValue(catalog.milling_rate);
  byId("sack-rates").replaceChildren();
  byId("add-sack-rate").disabled = false;
  for (const option of catalog.sacks) appendSackRate(option);
  byId("less-rates").replaceChildren();
  byId("add-less-rate").disabled = false;
  for (const line of catalog.deductions) appendLessRate(line);
}

catalogForm.addEventListener("input", () => { catalogDirty = true; });
byId("add-sack-rate").onclick = () => {
  if (byId("sack-rates").childElementCount >= 20) return;
  appendSackRate();
  catalogDirty = true;
};
byId("add-less-rate").onclick = () => {
  appendLessRate();
  catalogDirty = true;
  byId("less-rates").lastElementChild.querySelector("input").focus();
};

function catalogData() {
  const sacks = Array.from(byId("sack-rates").children, row => ({
    id: row.dataset.optionId, name: row.querySelector("[name=sack_name]").value,
    weight: row.querySelector("[name=sack_weight]").value, rate: row.querySelector("[name=sack_rate]").value,
  }));
  const deductions = Array.from(byId("less-rates").children, row => ({
    name: row.querySelector("[name=less_name]").value, rate: row.querySelector("[name=less_rate]").value,
  }));
  return { milling_rate: byId("milling-rate").value, sacks, deductions };
}

// Prices save by themselves: when you leave Prices and rates, and every minute while you stay on it.
let catalogSaving = false;
async function saveCatalog() {
  if (!catalogDirty || catalogSaving) return;
  const status = byId("catalog-message");
  if (!catalogForm.checkValidity()) {
    status.textContent = "Not saved yet: fill in or fix the boxes marked in red.";
    return;
  }
  const sent = catalogData();
  catalogSaving = true;
  status.textContent = "";
  try {
    const { catalog } = await api("/api/milling/catalog", { version: catalogVersion, ...sent }, { keepalive: true });
    state.catalog = catalog;
    catalogVersion = catalog.version;
    // Anything typed while saving stays unsaved for the next round.
    if (JSON.stringify(catalogData()) === JSON.stringify(sent)) catalogDirty = false;
    // A blank milling form opened before this save still holds the old prices: rebuild it.
    if (entryKind === "cono" && !entryDirty && !editingRecord) ensureEntryForm(true);
    showFeedback("Prices saved.");
  } catch (error) {
    status.textContent = error.message;
  } finally {
    catalogSaving = false;
  }
}

catalogForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void saveCatalog();
});
window.addEventListener("hashchange", () => { if (byId("services").hidden) void saveCatalog(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) void saveCatalog(); });
setInterval(() => { if (!byId("services").hidden) void saveCatalog(); }, 60_000);

function appendDeduction(saved = null) {
  const list = byId("invoice-deductions");
  if (list.childElementCount >= 10) return;
  const row = el("div", "", "repeating-row");
  const select = el("select");
  select.required = true;
  select.append(new Option("Choose an item", ""));
  for (const item of serviceRates.deductions) {
    if (item.rate !== null) select.append(new Option(`${item.name} (${peso.format(item.rate / 100)} per kilo)`, item.name));
  }
  if (saved) select.value = saved.name;
  const weight = decimalInput("deduction-kg", "0.001", saved ? saved.kilos / 1000 : "");
  weight.required = true;
  weight.min = "0.001";
  const remove = el("button", "Remove", "button outline");
  remove.type = "button";
  remove.onclick = () => {
    row.remove();
    invalidateQuote();
    byId("new-deduction").disabled = false;
  };
  row.append(inputField("Item", select), inputField("Kilos", weight), remove);
  list.append(row);
  byId("new-deduction").disabled = list.childElementCount >= 10;
  if (!saved) select.focus();
}

function updateSackChoices() {
  const rows = Array.from(byId("invoice-sacks").children);
  const selects = rows.map(row => row.querySelector("select"));
  const selected = selects.map(select => select.value);
  for (const select of selects) {
    for (const option of select.options) {
      option.disabled = Boolean(option.value && option.value !== select.value && selected.includes(option.value));
    }
  }
  const add = byId("new-sack");
  const available = serviceRates.sacks.filter(option => option.rate !== null).length;
  add.disabled = rows.length >= Math.min(2, available);
}

function appendSack(key = "", count = "") {
  const list = byId("invoice-sacks");
  const row = el("div", "", "repeating-row");
  const select = el("select");
  select.required = true;
  select.append(new Option("Choose a sack", ""));
  for (const option of serviceRates.sacks) {
    if (option.rate !== null) {
      select.append(new Option(`${option.name}, ${option.weight} kg (${peso.format(option.rate / 100)} each)`, option.id));
    }
  }
  select.value = key;
  select.onchange = updateSackChoices;
  const amount = decimalInput("", "1", count);
  amount.min = "1";
  amount.max = "999999999";
  amount.required = true;
  const remove = el("button", "Remove", "button outline");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remove sack");
  remove.onclick = () => {
    row.remove();
    updateSackChoices();
    invalidateQuote();
    const add = byId("new-sack");
    if (!add.disabled) add.focus();
    else list.lastElementChild?.querySelector("select").focus();
  };
  row.append(inputField("Sack", select), inputField("How many", amount), remove);
  list.append(row);
  updateSackChoices();
  if (!key) select.focus();
}

function addMillingFields(grid, saved) {
  serviceCatalogVersion = state.catalog.version;
  serviceRates = state.catalog;
  if (saved) {
    const sacks = new Map(state.catalog.sacks.map(option => [option.id, option]));
    for (const line of saved.sacks) {
      const id = line.id || `${line.kind.toLowerCase()}_${line.weight}`;
      sacks.set(id, { id, name: line.kind, weight: line.weight, rate: line.rate });
    }
    const deductions = new Map(state.catalog.deductions.map(line => [line.name, line.rate]));
    for (const line of saved.deductions) deductions.set(line.name, line.rate);
    serviceRates = {...state.catalog, milling_rate: saved.milling_rate, sacks: Array.from(sacks.values()),
      deductions: Array.from(deductions, ([name, rate]) => ({ name, rate })) };
  }
  quoteRequest++;
  setLabel(byId("quote-milling"), "Preview receipt", false);
  const milling = serviceRates.milling_rate;
  grid.prepend(el("p", milling === null ? "Set the milling fee in Prices and rates before saving a milling job."
    : `Milling charge: ${peso.format(milling / 100)} per kilo`, "field-help wide"));
  const weight = el("fieldset", "", "wide invoice-fields milling-weight");
  weight.append(el("legend", "How much rice was milled?"));
  byId("entry-bags_50").parentElement.before(weight);
  weight.append(...millingInputs.map(name => byId(`entry-${name}`).parentElement));
  const sacks = el("fieldset", "", "wide invoice-fields");
  const sackList = el("div", "", "repeating-fields");
  sackList.id = "invoice-sacks";
  const addSack = el("button", "Add a sack", "button outline");
  addSack.type = "button";
  addSack.id = "new-sack";
  addSack.onclick = () => { appendSack(); invalidateQuote(); };
  sacks.append(el("legend", "Sacks used"), sackList, addSack);
  if (!serviceRates.sacks.some(option => option.rate !== null)) {
    sacks.append(el("p", "Set sack prices in Prices and rates first.", "field-help"));
  }
  const deductions = el("fieldset", "", "wide invoice-fields");
  const list = el("div", "", "repeating-fields");
  list.id = "invoice-deductions";
  const add = el("button", "Add a “Less by” item", "button outline");
  add.type = "button";
  add.id = "new-deduction";
  add.disabled = !serviceRates.deductions.some(item => item.rate !== null);
  add.onclick = () => { appendDeduction(); invalidateQuote(); };
  deductions.append(el("legend", "Less by (taken off the bill)"), list, add);
  if (add.disabled) deductions.append(el("p", "Set “Less by” prices in Prices and rates first.", "field-help"));
  const comment = byId("entry-comment").parentElement;
  const total = el("output", "–");
  total.id = "milling-total";
  total.setAttribute("aria-labelledby", "milling-total-label");
  const summary = el("div", "", "wide sale-total");
  const totalLabel = el("span", "Total to pay");
  totalLabel.id = "milling-total-label";
  summary.append(totalLabel, total);
  comment.before(sacks, deductions, summary);
  for (const [key, count] of Object.entries(saved?.entry.sacks || {})) {
    if (count) appendSack(key, count);
  }
  updateSackChoices();
  for (const line of saved?.entry.deductions || []) appendDeduction(line);
  updateMillingTotal();
}

// Same sums as make_invoice in milling.py, so the form shows the total before saving.
function updateMillingTotal() {
  const output = byId("milling-total");
  if (!output) return;
  const numbers = byId("entry-form").querySelectorAll("input[type=number]");
  const valid = Array.from(numbers).every(input => input.validity.valid || input.validity.valueMissing);
  const milli = input => Math.round((Number(input.value) || 0) * 1000);
  const kilos = milli(byId("entry-bags_50")) * 50 + milli(byId("entry-bags_25")) * 25 + milli(byId("entry-loose"));
  const rate = serviceRates.milling_rate;
  if (!valid || !kilos || rate === null) {
    output.value = "–";
    return;
  }
  let total = Math.floor((kilos * rate + 500) / 1000);
  for (const row of byId("invoice-sacks").children) {
    const option = serviceRates.sacks.find(item => item.id === row.querySelector("select").value);
    if (option?.rate) total += (Number(row.querySelector("input").value) || 0) * option.rate;
  }
  for (const row of byId("invoice-deductions").children) {
    const item = serviceRates.deductions.find(line => line.name === row.querySelector("select").value);
    if (item?.rate) total -= Math.floor((milli(row.querySelector("input")) * item.rate + 500) / 1000);
  }
  output.value = total < 0 ? "–" : peso.format(total / 100);
}

function addMillingData(data) {
  data.catalog_version = serviceCatalogVersion;
  data.sacks = Object.fromEntries(Array.from(byId("invoice-sacks").children, row => [
    row.querySelector("select").value, row.querySelector("input").value,
  ]));
  data.deductions = Array.from(byId("invoice-deductions").children, row => ({
    name: row.querySelector("select").value, kilos: row.querySelector("input").value,
  }));
}

function invalidateQuote() {
  quoteRequest++;
  updateMillingTotal();
  setLabel(byId("quote-milling"), "Preview receipt", false);
}

byId("entry-form").addEventListener("input", () => { if (!byId("quote-milling").hidden) invalidateQuote(); });
byId("entry-dialog").addEventListener("close", () => { quoteRequest++; });
byId("quote-milling").onclick = async () => {
  const form = byId("entry-form");
  if (byId("save-entry").disabled || !form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  data.id = entryId;
  addMillingData(data);
  const request = ++quoteRequest;
  setLabel(byId("quote-milling"), "Working it out…", true);
  notice("form-error", "");
  try {
    const { receipt } = await api("/api/milling/quote", data);
    if (request !== quoteRequest || !byId("entry-dialog").open) return;
    // The server renders the same autoescaped Jinja receipt as the print view.
    const preview = new DOMParser().parseFromString(receipt, "text/html").querySelector(".receipt");
    byId("receipt-preview-content").replaceChildren(preview);
    notice("receipt-save-error", "");
    byId("receipt-preview").showModal();
  } catch (error) {
    if (request === quoteRequest && entryKind === "cono") notice("form-error", error.message);
  } finally {
    if (request === quoteRequest && entryKind === "cono") setLabel(byId("quote-milling"), "Preview receipt", false);
  }
};

const denominations = [100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 100];
const wholePeso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const cashForm = byId("cash-count");
const cashAmounts = [];
const cashInputs = denominations.map(cents => {
  const input = decimalInput(`cash-${cents}`, "1");
  input.max = "999999999";
  input.placeholder = "0";
  const row = el("label", "", "cash-row");
  const multiply = el("span", "×", "cash-multiplier");
  multiply.setAttribute("aria-hidden", "true");
  // Shows what this row adds up to, so the total is easy to follow.
  const amount = el("output", "", "cash-amount");
  cashAmounts.push(amount);
  row.append(el("span", wholePeso.format(cents / 100), "cash-denomination"), multiply, input, amount);
  byId("cash-fields").append(row);
  return input;
});
function updateCashAmounts() {
  cashInputs.forEach((input, index) => {
    const lineCents = input.validity.valid ? (input.valueAsNumber || 0) * denominations[index] : 0;
    cashAmounts[index].textContent = lineCents ? peso.format(lineCents / 100) : "";
  });
}
cashForm.addEventListener("input", () => {
  countedCashCents = cashInputs.reduce((sum, input, index) => sum + (input.validity.valid ? (input.valueAsNumber || 0) : 0) * denominations[index], 0);
  byId("cash-total").value = peso.format(countedCashCents / 100);
  updateCashAmounts();
  renderCashDifference();
});
cashForm.addEventListener("reset", () => {
  countedCashCents = 0;
  byId("cash-total").value = peso.format(0);
  for (const amount of cashAmounts) amount.textContent = "";
  renderCashDifference();
});
cashForm.addEventListener("submit", event => event.preventDefault());
byId("clear-cash-counts").onclick = async () => {
  if (cashInputs.some(input => Number(input.value) || input.validity.badInput) &&
    !await confirmAction("Start the cash count over?", "Every count goes back to zero.", { label: "Start over" })) return;
  cashForm.reset();
};
