"use strict";

const dailyDialog = byId("daily-print-dialog");
const dailySave = byId("save-daily-print");
let dailyDraft;

function cashCounts() {
  return Object.fromEntries(denominations.map((cents, index) => [cents / 100, cashInputs[index].value]));
}

function documentLink(id, kind, text = "") {
  const label = kind === "remit" ? "Open remit receipt" : "Open daily report";
  const link = el("a", "", "button outline table-link");
  link.href = `/print/${id}`;
  link.target = "_blank";
  link.rel = "noopener";
  link.title = label;
  link.setAttribute("aria-label", text || label);
  link.append(actionIcon("receipt"), text || "Open");
  return link;
}

function saleReceiptLink(id, label = "Open receipt", kind = "sales-invoice") {
  const link = rowAction([label, "receipt", `/${kind}/${id}`], "");
  link.classList.remove("icon-only");
  link.setAttribute("aria-label", label);
  link.append(label);
  return link;
}

byId("remit-cash").onclick = () => {
  if (!state.today || !cashForm.reportValidity()) return;
  dailyDraft = { id: newEntryId(), business_date: state.today, counts: cashCounts() };
  const count = peso.format(countedCashCents / 100);
  byId("daily-print-copy").textContent =
    `This saves ${count} as a remit for ${businessDate(state.today)} and prepares a receipt to print. It is also added to Expenses.`;
  notice("daily-print-error", "");
  dailyDialog.showModal();
};
byId("cancel-daily-print").onclick = () => { if (!dailySave.disabled) dailyDialog.close(); };
dailyDialog.addEventListener("cancel", event => { if (dailySave.disabled) event.preventDefault(); });
byId("daily-print-form").onsubmit = async (event) => {
  event.preventDefault();
  if (dailySave.disabled) return;
  setLabel(dailySave, "Saving…", true);
  notice("daily-print-error", "");
  try {
    const { id } = await api("/api/prints/remit", dailyDraft);
    dailyDialog.close();
    await loadRecords();
    showFeedback("Remit saved. It was also added to Expenses.", documentLink(id, "remit", "Open receipt"));
  } catch (error) {
    notice("daily-print-error", error.message);
  } finally {
    setLabel(dailySave, "Save remit", false);
  }
};

const remitEditor = byId("edit-remit-dialog");
const remitEditForm = byId("edit-remit-form");
const remitEditSave = byId("save-remit-edit");
let remitEditDraft;
let savingRemitEdit = false;

async function openRemitEditor(record) {
  const draft = { id: record.id };
  remitEditDraft = draft;
  byId("edit-remit-fields").hidden = true;
  setLabel(remitEditSave, "Save changes", true);
  notice("edit-remit-error", "");
  remitEditor.showModal();
  try {
    const { expense, cash } = await api(`/api/remits/${record.id}`);
    if (!remitEditor.open || remitEditDraft !== draft) return;
    draft.revision = expense.revision;
    byId("remit-description").value = expense.description;
    byId("remit-date").value = expense.business_date;
    byId("edit-remit-counts").replaceChildren(...cash.map(line => {
      const input = decimalInput(`remit-${line.name}`, "1", String(line.qty));
      input.max = "999999999";
      return inputField(wholePeso.format(line.name), input);
    }));
    byId("edit-remit-fields").hidden = false;
    updateRemitTotal();
    remitEditSave.disabled = false;
    byId("remit-description").focus();
  } catch (error) {
    if (remitEditDraft === draft) notice("edit-remit-error", error.message);
  }
}

function updateRemitTotal() {
  let total = 0;
  for (const input of byId("edit-remit-counts").querySelectorAll("input")) {
    if (input.validity.valid) total += (input.valueAsNumber || 0) * Number(input.name.slice(6));
  }
  byId("edit-remit-total").value = peso.format(total);
}

remitEditForm.addEventListener("input", updateRemitTotal);
remitEditor.addEventListener("cancel", event => { if (savingRemitEdit) event.preventDefault(); });
remitEditForm.onsubmit = async event => {
  event.preventDefault();
  if (remitEditSave.disabled) return;
  const draft = remitEditDraft;
  const input = Object.fromEntries(new FormData(remitEditForm));
  const counts = Object.fromEntries(denominations.map(cents => [cents / 100, input[`remit-${cents / 100}`]]));
  if (!await confirmAction("Save changes to this remit?",
    `The remit and its receipt will change to ${byId("edit-remit-total").value} for ${businessDate(input.business_date)}.`,
    { label: "Save changes" })) return;
  const controls = Array.from(remitEditForm.elements).filter(control => !control.disabled);
  savingRemitEdit = true;
  for (const control of controls) control.disabled = true;
  setLabel(remitEditSave, "Saving…", true);
  notice("edit-remit-error", "");
  try {
    await api(`/api/remits/${draft.id}`, { description: input.description, business_date: input.business_date,
      counts, revision: draft.revision });
    remitEditor.close();
    await loadRecords();
    showFeedback("Remit updated.", documentLink(draft.id, "remit", "Open receipt"));
  } catch (error) {
    notice("edit-remit-error", error.message);
  } finally {
    savingRemitEdit = false;
    for (const control of controls) control.disabled = false;
    setLabel(remitEditSave, "Save changes", false);
  }
};

const reportSave = byId("save-report");
const reportRefresh = byId("refresh-report");
let reportDraft;
let reportRequest = 0;
let savingReport = false;
let reportSaved = false;
let savedReportId = null;

function showReportReceipt(html) {
  // Reuse only the server-rendered, autoescaped receipt and its tables.
  const page = new DOMParser().parseFromString(html, "text/html");
  const receipt = page.querySelector(".receipt");
  const tables = Array.from(receipt.querySelectorAll(".report-section"), section => section.cloneNode(true));
  const reportTables = byId("report-tables");
  releaseTableViewports(reportTables);
  for (const section of tables) {
    const table = section.querySelector("table");
    if (table) {
      table.remove();
      section.append(tableViewport(table, table.getAttribute("aria-label")));
    }
  }
  reportTables.replaceChildren(...tables);
  byId("report-paper").replaceChildren(receipt);
  byId("report-paper").hidden = false;
}

async function refreshReportPreview(force = false) {
  if (!state.today || byId("report").hidden || savingReport || (reportSaved && !force)) return;
  reportSaved = false;
  const request = ++reportRequest;
  const draft = { id: newEntryId(), business_date: state.today, counts: cashCounts() };
  reportDraft = null;
  savedReportId = null;
  byId("report-print-action").hidden = true;
  reportSave.hidden = false;
  setLabel(reportSave, "Print", true);
  reportRefresh.disabled = true;
  notice("report-error", "");
  notice("report-status", "Getting today’s report ready…");
  try {
    const { receipt, version } = await api("/api/prints/report/preview", draft);
    if (request !== reportRequest) return;
    showReportReceipt(receipt);
    reportDraft = { ...draft, preview_version: version };
    reportSave.disabled = false;
  } catch (error) {
    if (request !== reportRequest) return;
    releaseTableViewports(byId("report-tables"));
    byId("report-tables").replaceChildren();
    byId("report-paper").hidden = true;
    notice("report-error", error.message);
  } finally {
    if (request === reportRequest) {
      reportRefresh.disabled = false;
      notice("report-status", "");
    }
  }
}

reportRefresh.onclick = () => void refreshReportPreview(true);
window.addEventListener("hashchange", () => void refreshReportPreview(true));
reportSave.onclick = async () => {
  // One button: the first press saves today's report and prints it; later presses print the saved copy again.
  if (savedReportId) {
    window.open(`/print/${savedReportId}`, "_blank", "noopener");
    return;
  }
  if (!reportDraft || savingReport) return;
  const draft = reportDraft;
  const printWindow = window.open("about:blank", "_blank");
  if (printWindow) printWindow.opener = null;
  savingReport = true;
  setLabel(reportSave, "Printing…", true);
  reportRefresh.disabled = true;
  notice("report-error", "");
  try {
    const { id, receipt } = await api("/api/prints/report", draft);
    showReportReceipt(receipt);
    savedReportId = id;
    reportSaved = true;
    const url = `/print/${id}?print=1`;
    if (printWindow && !printWindow.closed) printWindow.location.replace(url);
    else window.open(url, "_blank", "noopener");
    showFeedback("Report saved and sent to the print window.");
    await loadRecords();
  } catch (error) {
    if (printWindow && !printWindow.closed) printWindow.close();
    notice("report-error", error.message);
  } finally {
    savingReport = false;
    reportRefresh.disabled = false;
    setLabel(reportSave, "Print", false);
  }
};

const refundDialog = byId("refund-dialog");
const refundForm = byId("refund-form");
const refundSave = byId("save-refund");
const refundPreview = byId("preview-refund");
let refundDraft;
let returnPackKg = 0;
let refundQuote = null;
let refundRequest = 0;
let savingRefund = false;

function refundQuantityFields() {
  const kg = byId("refund-basis").value === "kg";
  const returned = byId("refund-quantity");
  returned.step = returned.min = kg ? "0.001" : "1";
  returned.max = kg ? "999999999.999" : "999999999";
  clampQuantity(returned);
  const missing = byId("refund-missing");
  const showMissing = !kg && (returnPackKg === 25 || returnPackKg === 50);
  missing.disabled = byId("refund-missing-field").hidden = !showMissing;
  if (showMissing) {
    missing.max = String(returnPackKg - 0.001);
    clampQuantity(missing);
  }
  const exchange = byId("refund-method").value === "exchange";
  byId("refund-amount").labels[0].textContent = exchange ? "Credit for the returned rice (₱)" : "Cash to give back (₱)";
  const replacement = byId("replacement-product");
  const amount = byId("replacement-qty");
  replacement.disabled = byId("replacement-product-field").hidden = !exchange;
  amount.disabled = byId("replacement-qty-field").hidden = !exchange;
  byId("replacement-discount").disabled = byId("replacement-discount-field").hidden = !exchange;
  const byKg = state.products.find(product => product.id === replacement.value)?.weight_class === "KLS";
  byId("replacement-discount-field").querySelector("label").textContent = `Discount on the new product (₱ per ${byKg ? "kilo" : "item"})`;
  amount.step = amount.min = byKg ? "0.001" : "1";
  updateRefundValue();
}

// A registered product's return value is worked out from its current price, less the discount.
function updateRefundValue() {
  const product = state.products.find(row => row.id === byId("returned-product").value);
  const value = byId("refund-amount");
  const discount = byId("refund-discount");
  discount.disabled = byId("refund-discount-field").hidden = !product;
  value.readOnly = Boolean(product);
  byId("refund-amount-help").textContent = product ? "Worked out from the product’s price." : "";
  if (!product) return;
  const byKilo = byId("refund-basis").value === "kg";
  discount.labels[0].textContent = `Discount (₱ per ${byKilo ? "kilo" : "item"})`;
  const qty = Number(byId("refund-quantity").value) || 0;
  const missing = byId("refund-missing").disabled ? 0 : Number(byId("refund-missing").value) || 0;
  const perKilo = product.weight_class === "KLS" ? product.price_cents : product.price_cents / (returnPackKg || 1);
  const gross = byKilo ? qty * perKilo : qty * product.price_cents - missing * perKilo;
  const cents = Math.round(gross - qty * Math.round((Number(discount.value) || 0) * 100));
  value.value = cents > 0 ? (cents / 100).toFixed(2) : "";
}

function resetRefundQuote() {
  refundRequest++;
  refundQuote = null;
  refundSave.disabled = true;
  setLabel(refundPreview, "Check the amounts", false);
  notice("refund-quote", "");
}

function updateReturnedProduct() {
  const selected = byId("returned-product").value;
  const product = state.products.find(row => row.id === selected);
  byId("returned-name").disabled = byId("returned-name-field").hidden = selected !== "other";
  returnPackKg = Number.parseInt(product?.weight_class, 10) || 0;
  const unit = byId("refund-basis");
  unit.replaceChildren();
  if (product?.weight_class !== "KLS") unit.append(new Option("Whole sacks or packs", "items"));
  if (product) unit.append(new Option("Kilos", "kg"));
}

function openRefund() {
  if (!state.today) return;
  refundForm.reset();
  refundDraft = { id: newEntryId(), business_date: state.today };
  const returnedProduct = byId("returned-product");
  const products = byId("replacement-product");
  products.replaceChildren(new Option("Choose a product", ""));
  for (const product of state.products) products.append(new Option(`${product.name} (${product.weight_class})`, product.id));
  returnedProduct.replaceChildren(...Array.from(products.options, option => new Option(option.text, option.value)),
    new Option("Something else (type the name)", "other"));
  updateReturnedProduct();
  refundQuantityFields();
  resetRefundQuote();
  notice("refund-error", "");
  refundDialog.showModal();
}

refundForm.addEventListener("input", event => {
  if (savingRefund) return;
  if (event.target.id === "returned-product") updateReturnedProduct();
  refundQuantityFields();
  resetRefundQuote();
  notice("refund-error", "");
});

function refundInput() {
  return { ...Object.fromEntries(new FormData(refundForm)), ...refundDraft };
}

function showRefundQuote(quote) {
  const container = byId("refund-quote");
  const rows = el("dl");
  const addRow = (label, amount, className = "") => {
    const row = el("div", "", className);
    row.append(el("dt", label), el("dd", peso.format(amount / 100)));
    rows.append(row);
  };
  if (byId("refund-method").value === "exchange") {
    addRow("Price of the new product", quote.replacement_cents + quote.replacement_discount_total_cents);
    if (quote.replacement_discount_total_cents) addRow("Discount", -quote.replacement_discount_total_cents);
    addRow("Credit for the returned rice", -quote.credit_cents || 0);
    if (quote.charge_cents) addRow("Customer pays you", quote.charge_cents, "refund-settlement");
    else if (quote.cash_cents) addRow("You give back", quote.cash_cents, "refund-settlement");
    else addRow("Even swap, no cash", 0, "refund-settlement");
  } else {
    addRow("You give back", quote.cash_cents, "refund-settlement");
  }
  container.replaceChildren(rows);
  container.hidden = false;
}

refundPreview.onclick = async () => {
  if (savingRefund || !refundForm.reportValidity()) return;
  const request = ++refundRequest;
  refundSave.disabled = true;
  setLabel(refundPreview, "Working it out…", true);
  notice("refund-error", "");
  try {
    const { quote } = await api("/api/refunds/quote", refundInput());
    if (request !== refundRequest || !refundDialog.open) return;
    refundQuote = quote;
    showRefundQuote(quote);
    refundSave.disabled = false;
  } catch (error) {
    if (request === refundRequest) notice("refund-error", error.message);
  } finally {
    if (request === refundRequest) setLabel(refundPreview, "Check the amounts", false);
  }
};

refundForm.onsubmit = async event => {
  event.preventDefault();
  if (savingRefund || !refundQuote || refundSave.disabled) return;
  const data = { ...refundInput(), quote: refundQuote };
  const exchange = data.method === "exchange";
  const type = exchange ? "exchange" : "refund";
  const settlement = refundQuote.charge_cents ? `Collect ${peso.format(refundQuote.charge_cents / 100)} from the customer.` :
    refundQuote.cash_cents ? `Give ${peso.format(refundQuote.cash_cents / 100)} back in cash.` : "No cash changes hands.";
  if (!await confirmAction(`Save this ${type}?`, `${refundQuote.source.product}. ${settlement}`,
    { label: `Save ${type}` })) return;
  const controls = [...refundForm.elements].filter(control => !control.disabled);
  savingRefund = true;
  for (const control of controls) control.disabled = true;
  setLabel(refundSave, "Saving…", true);
  notice("refund-error", "");
  try {
    await api("/api/refunds/save", data);
    refundDialog.close();
    await loadRecords();
    showFeedback(data.method === "exchange" ? "Exchange saved." : "Refund saved.",
      saleReceiptLink(data.id, "Open refund receipt", "refund-receipt"));
  } catch (error) {
    notice("refund-error", error.message);
  } finally {
    savingRefund = false;
    for (const control of controls) control.disabled = false;
    setLabel(refundSave, "Save", false);
  }
};
byId("cancel-refund").onclick = () => { if (!savingRefund) refundDialog.close(); };
refundDialog.addEventListener("cancel", event => { if (savingRefund) event.preventDefault(); });
refundDialog.addEventListener("close", resetRefundQuote);

byId("open-refund").onclick = openRefund;

const stockDialog = byId("stock-dialog");
const stockInput = byId("stock-quantity");
const stockSave = byId("save-stock");
let stockDraft;

function openStock(product, action) {
  stockDraft = { product, action };
  const adding = action === "add-stock";
  const loose = product.weight_class === "KLS";
  const available = historyStock(product) ?? 0;
  const label = adding ? "Add stock" : "Deduct stock";
  byId("stock-title").textContent = label;
  byId("stock-copy").textContent = `${product.name} (${product.weight_class}). Right now: ${quantity.format(available)} ${loose ? "kg" : "in stock"}.`;
  stockInput.labels[0].textContent = loose ? "How many kilos" : "How many";
  stockInput.step = stockInput.min = loose ? "0.001" : "1";
  stockInput.max = adding ? (loose ? "999999999.999" : "999999999") : String(available);
  stockInput.value = "";
  setLabel(stockSave, label, !adding && available === 0);
  notice("stock-error", !adding && available === 0 ? "There is no stock left to deduct." : "");
  stockDialog.showModal();
}

byId("stock-form").onsubmit = async event => {
  event.preventDefault();
  if (stockSave.disabled) return;
  const { product, action } = stockDraft;
  const label = stockSave.textContent;
  const amount = stockInput.value;
  const unit = product.weight_class === "KLS" ? "kg" : "items";
  const adding = action === "add-stock";
  if (!await confirmAction(adding ? "Add to stock?" : "Take away from stock?",
    `${adding ? "Add" : "Take away"} ${quantity.format(Number(amount))} ${unit} ${adding ? "to" : "from"} ${product.name}?`,
    { label })) return;
  const cancel = stockDialog.querySelector("[data-close]");
  setLabel(stockSave, "Saving…", true);
  cancel.disabled = true;
  notice("stock-error", "");
  try {
    await api(`/api/records/products/${product.id}/${action}`, { quantity: amount, revision: product.revision });
    stockDialog.close();
    await loadRecords();
    showFeedback(action === "add-stock" ? "Stock added." : "Stock taken away.");
  } catch (error) {
    notice("stock-error", error.message);
  } finally {
    cancel.disabled = false;
    setLabel(stockSave, label, false);
  }
};
stockDialog.addEventListener("cancel", event => {
  if (stockDialog.querySelector("[data-close]").disabled) event.preventDefault();
});

const reservationDialog = byId("reservation-dialog");
const reservationSave = byId("save-reservation");
const reservationBack = byId("close-reservation");
let reservationDraft;

function openReservation(record, action) {
  reservationDraft = { record, action, id: newEntryId() };
  void runReservation();
}

reservationDialog.addEventListener("cancel", event => { if (reservationSave.disabled) event.preventDefault(); });
async function runReservation() {
  const { record, action, id } = reservationDraft;
  const complete = action === "complete";
  try {
    await api(`/api/reservations/${record.id}/${action}`, { id, revision: record.revision });
    await loadRecords();
    if (action === "reinstate") showFeedback("Reservation reinstated. It counts on the Daily Report again.");
    else showFeedback(complete ? "Reservation completed." : "Reservation canceled.", complete ? saleReceiptLink(id) :
      record.deposit_cents ? saleReceiptLink(id, "Open refund receipt", "refund-receipt") : null);
  } catch (error) {
    showFeedback(error.message);
  }
}
