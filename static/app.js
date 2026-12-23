"use strict";

const byId = (id) => document.getElementById(id);
const pages = ["dashboard", "sales", "expenses", "cono", "products", "history", "services", "money", "report"];
const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const quantity = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });
const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const reportDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const tooltip = document.createElement("div");
tooltip.id = "sale-comment";
tooltip.className = "comment-tooltip";
tooltip.setAttribute("role", "tooltip");
tooltip.setAttribute("popover", "manual");
document.body.append(tooltip);
const menuToggle = document.querySelector(".nav-toggle");
const sidebar = menuToggle.closest(".sidebar");

const state = { today: "", sales: [], expenses: [], cono: [], products: [], history: [], refunds: [], documents: [],
  pending_export_resets: [], catalog: null };
let entryKind;
let entryDirty = false;
let entryId;
let editingRecord = null;
let pendingRemoval = null;
let loadingBooks = false;
let workbookAction = "";
let activeComment = null;
let earnedCents = 0;
let countedCashCents = 0;

const fields = {
  sales: [
    { name: "product_selection", label: "Product", wide: true },
    { name: "purpose", label: "What is this for?", options: ["SALES", "RESERVE", "OTHERS"], wide: true },
    { name: "deposit_cents", label: "Paid so far (₱)", step: "0.01", optional: true, placeholder: "0.00", wide: true },
    { name: "product", label: "Product name", maxLength: 140, wide: true },
    { name: "qty", label: "How many", step: "1", min: "1" },
    { name: "unit_price_cents", label: "Price each (₱)", step: "0.01" },
    { name: "discount_cents", label: "Discount per item (₱)", step: "0.01", optional: true, placeholder: "0.00" },
    { name: "comment", label: "Note", type: "textarea", maxLength: 1000, wide: true, optional: true },
  ],
  expenses: [
    { name: "description", label: "What was it for?", maxLength: 200, wide: true, placeholder: "For example: diesel for the mill" },
    { name: "business_date", label: "Date", type: "date" },
    { name: "amount_cents", label: "Amount (₱)", step: "0.01", min: "0.01" },
  ],
  cono: [
    { name: "reference_no", label: "Reference number", maxLength: 140, wide: true },
    { name: "business_date", label: "Date", type: "date", wide: true },
    { name: "bags_50", label: "50 kg bags", step: "1", placeholder: "0", optional: true },
    { name: "bags_25", label: "25 kg bags", step: "1", placeholder: "0", optional: true },
    { name: "loose", label: "Loose kilos", step: "0.001", placeholder: "0", optional: true },
    { name: "comment", label: "Note", type: "textarea", maxLength: 1000, wide: true, optional: true },
  ],
  products: [
    { name: "name", label: "Product name", maxLength: 140, wide: true },
    { name: "weight_class", label: "Size", options: ["50 KLS", "25 KLS", "10 KLS", "5 KLS", "KLS"], wide: true },
    { name: "price_cents", label: "Price each (₱)", step: "0.01" },
    { name: "stock", label: "How many in stock", step: "1" },
  ],
};
// Words shown in drop-downs. The saved values stay the same.
const optionText = {
  purpose: {
    SALES: "Sale (customer pays)", RESERVE: "Reserve (rice is the customer’s, balance paid later)",
    BOX: "Box (open sacks into the loose product)", CONO: "Cono (rice used by the store)", DONATION: "Donation (rice given away)", OTHERS: "Others (no price; say what it is for in the note)",
  },
  weight_class: {
    "50 KLS": "50 KLS (50 kg sack)", "25 KLS": "25 KLS (25 kg sack)", "10 KLS": "10 KLS (10 kg pack)",
    "5 KLS": "5 KLS (5 kg pack)", KLS: "KLS (sold loose, by the kilo)",
  },
};
const formTitles = { sales: "Record a sale", expenses: "Add an expense", cono: "Add a milling job", products: "Add a product" };
const recordNames = { sales: "sale", expenses: "expense", cono: "milling job", products: "product" };
const recordLists = { sales: "sales", expenses: "expenses", cono: "milling jobs", products: "products" };
const millingInputs = ["bags_50", "bags_25", "loose"];
const activityTotals = [
  ["sales", "total_cents"], ["expenses", "amount_cents"], ["cono", "fee_cents"],
];

function el(tag, content = "", className = "") {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}

function notice(id, message) {
  const element = byId(id);
  element.textContent = message || "";
  element.hidden = !message;
}

let feedbackTimeout;

function hideFeedback() {
  clearTimeout(feedbackTimeout);
  byId("feedback").hidden = true;
}

function showFeedback(message, link = null) {
  clearTimeout(feedbackTimeout);
  byId("feedback").hidden = false;
  byId("feedback-message").textContent = message;
  const action = byId("feedback-action");
  action.replaceChildren(...(link ? [link] : []));
  action.hidden = !link;
  feedbackTimeout = setTimeout(hideFeedback, 10_000);
}

function setLabel(button, text, disabled) {
  button.textContent = text;
  button.disabled = disabled;
}

// No "Are you sure?" panels: actions go straight through. (onConfirm still runs, e.g. to open the print window.)
function confirmAction(title, message, { onConfirm } = {}) {
  onConfirm?.();
  return Promise.resolve(true);
}

async function api(path, body, extra = {}) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...extra,
  };
  // Excel requests get a time limit so a frozen Excel can never leave a button stuck.
  const limited = path.startsWith("/api/excel/");
  const timer = limited ? new AbortController() : null;
  const timeout = limited ? setTimeout(() => timer.abort(), 22_000) : 0;
  let response;
  try {
    response = await fetch(path, limited ? { ...options, signal: timer.signal } : options);
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Excel is not answering. Look at Excel for a small message box, close it, then press the button again.");
    }
    throw new Error("The app can’t be reached. Make sure the black server window is still open, then try again.");
  } finally {
    clearTimeout(timeout);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "That didn’t work. Please try again.");
  return result;
}

function businessDate(value, format = shortDate) {
  return format.format(new Date(`${value}T12:00:00`));
}

function plural(count, single, multiple = `${single}s`) {
  return `${quantity.format(count)} ${count === 1 ? single : multiple}`;
}

function setNavigationOpen(open) {
  sidebar.classList.toggle("menu-open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
}

function showPage() {
  const requested = location.hash.slice(1);
  const page = requested === "product-history" ? "history" : pages.includes(requested) ? requested : "dashboard";
  for (const name of pages) {
    byId(name).hidden = name !== page;
    const link = document.querySelector(`[data-page="${name}"]`);
    if (!link) continue;
    if (name === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (sidebar.classList.contains("menu-open")) {
    setNavigationOpen(false);
    if (menuToggle.offsetWidth) {
      const heading = byId(page).querySelector("h1");
      heading.tabIndex = -1;
      heading.focus();
    }
  }
  hideFeedback();
  dismissComment();
  closeActionMenu();
  ensureEntryForm();
}

function showComment(button, comment) {
  activeComment = button;
  tooltip.textContent = comment;
  if (!tooltip.matches(":popover-open")) tooltip.showPopover();
  const anchor = button.getBoundingClientRect();
  const left = Math.max(12, Math.min(anchor.left, innerWidth - tooltip.offsetWidth - 12));
  const below = anchor.bottom + 8;
  const top = below + tooltip.offsetHeight <= innerHeight - 12 ? below : Math.max(12, anchor.top - tooltip.offsetHeight - 8);
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function dismissComment() {
  if (tooltip.matches(":popover-open")) tooltip.hidePopover();
  activeComment = null;
}

function productCell(sale, detailed) {
  const wrapper = el("div", "", "product-cell");
  const name = el("div", "", "product-name");
  name.append(el("span", sale.product));
  if (sale.purpose !== "SALES") {
    const target = state.products.find(product => product.id === sale.box_product_id);
    const purposeNames = { BOX: "Box", CONO: "Cono use", DONATION: "Donation", RESERVE: "Reservation", OTHERS: "Others" };
    name.append(el("span", target ? `Moved into ${target.name}` : purposeNames[sale.purpose] || sale.purpose, "chip"));
  }
  wrapper.append(name);
  if (sale.comment) {
    wrapper.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "touch") showComment(wrapper, sale.comment);
    });
    wrapper.addEventListener("pointerleave", dismissComment);
  }
  if (detailed) {
    const detail = el("div", "", "record-details");
    const label = exportStatus(sale);
    const style = ["Exported", "Previously synced"].includes(label) ? "ok" : label === "Queued" ? "queued" : "attention";
    const status = el("span", statusText[label] || label, `chip ${style}`);
    detail.append(el("time", businessDate(sale.business_date)), status);
    detail.querySelector("time").dateTime = sale.business_date;
    if (sale.refund_credit_cents) detail.append(el("span", `Credit for returned rice ${peso.format(sale.refund_credit_cents / 100)}`));
    if (sale.purpose === "RESERVE") {
      // Keep the row short: name, status, date and Excel status. The amount paid is in the Total column.
      if (sale.reservation_state === "completed") detail.append(el("span", "Completed"));
      else if (sale.reservation_state === "canceled") detail.append(el("span", "Canceled"));
    }
    if (sale.prepaid_cents) detail.append(el("span", `Already paid ${peso.format(sale.prepaid_cents / 100)}`));
    wrapper.append(detail);
    if (sale.sync_error) wrapper.append(el("p", sale.sync_error, "record-error"));
  }
  return wrapper;
}

// Plain-language wording for the Excel status shown in tables and chips.
const statusText = {
  "Local only": "Not for Excel", "Reset pending": "Undo in progress", "Excel review needed": "Changed since Excel: check",
  "Exported": "In Excel", "Previously synced": "In Excel (older)", "Review old sync": "Check Excel",
  "Check Excel save": "Check Excel save", "Retry or review": "Send didn’t finish", "Reservation": "Reservation",
  "Stock movement": "Stock only", "Queued": "Not in Excel yet", "Full Excel Sheet": "Full Excel Sheet",
};

// Entries that did not fit in rows 4-100 of their day sheet. Sends skip them; Undo save puts them back in the queue.
const fullSheetNote = (count) => count ? ` ${plural(count, "entry", "entries")} didn’t fit and got “Full Excel Sheet”.` : "";

function exportStatus(record) {
  if (["remit", "reservation_refund"].includes(record.category)) return "Local only";
  if (record.export_state === "resetting") return "Reset pending";
  if (record.export_state === "full") return "Full Excel Sheet";
  if (record.export_state && record.export_revision !== record.revision) return "Excel review needed";
  if (record.workbook_path && record.revision) return "Excel review needed";
  if (record.export_state === "saved") return "Exported";
  if (record.excel_row) return "Previously synced";
  if (record.workbook_path) return "Review old sync";
  if (record.export_state === "staged") return "Check Excel save";
  if (record.export_state === "reserved") return "Retry or review";
  if (record.purpose === "RESERVE") return record.reservation_state === "canceled" ? "Local only" : "Queued";
  if (record.purpose && !["SALES", "OTHERS"].includes(record.purpose)) return "Stock movement";
  return "Queued";
}

function exportAvailable(record) {
  // A reservation is sent to Excel with what was paid and its rice. The later payment is sent as money only.
  // Others is sent as rice out only (no amount), with its note.
  const reservedSale = record.purpose === "RESERVE" && record.reservation_state !== "canceled";
  return !["remit", "reservation_refund"].includes(record.category) &&
    (!record.purpose || ["SALES", "OTHERS"].includes(record.purpose) || reservedSale) &&
    !record.excel_row && !record.workbook_path && !["saved", "resetting", "full"].includes(record.export_state) &&
    (!record.export_state || record.export_revision === record.revision);
}

function recordName(kind, record) {
  if (kind === "cono") return conoReference(record);
  return { sales: record.product, expenses: record.description, products: record.name }[kind];
}

function conoReference(record) {
  return record.reference_no || record.id.slice(0, 8).toUpperCase();
}

function actionIcon(kind) {
  const paths = {
    edit: "M12 20h8M5 16l-1 4 4-1L20 7l-3-3L5 16ZM15 6l3 3",
    trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6",
    details: "M5 4h14v16H5zM8 8h8M8 12h8m-8 4h5",
    receipt: "M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5L15 21l-3-1.5L9 21l-2-1.5L5 21V3ZM8 9h8m-8 4h8m-8 4h4",
    comment: "M4 5h16v12H9l-5 4V5Zm4 4h8m-8 4h6",
    more: "M5 12h.01m6.99 0h.01m6.99 0h.01",
    complete: "M5 12l4 4L19 6",
    undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
    add: "M5 12h14M12 5v14",
    deduct: "M5 12h14",
  };
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("class", "action-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", kind === "more" ? "3" : "1.7");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", paths[kind]);
  icon.append(path);
  return icon;
}

const actionMenu = byId("record-overflow");
let actionAnchor = null;

function closeActionMenu(focus = false) {
  if (actionMenu.matches(":popover-open")) actionMenu.hidePopover();
  if (actionAnchor) {
    actionAnchor.setAttribute("aria-expanded", "false");
    if (focus) actionAnchor.focus({ preventScroll: true });
    actionAnchor = null;
  }
}

actionMenu.addEventListener("toggle", () => {
  if (!actionMenu.matches(":popover-open")) closeActionMenu();
});

// Short words shown on the row buttons; the full label is kept for screen readers and menus.
const shortLabels = {
  "Open invoice": "Receipt", "Open receipt": "Receipt", "Open remit receipt": "Receipt", "Open refund receipt": "Receipt",
  "Edit product": "Edit", "More actions": "More", "More details": "Details", "Complete reservation": "Complete",
};

function rowAction([label, icon, action], name, inMenu = false) {
  const link = typeof action === "string";
  const button = el(link ? "a" : "button", "", inMenu ? "overflow-action" : "button outline table-link");
  button.append(actionIcon(icon));
  button.append(inMenu ? label : shortLabels[label] || label);
  if (icon === "trash") button.classList.add("remove-action");
  button.title = label;
  button.setAttribute("aria-label", `${label} ${name}`);
  if (link) {
    button.href = action;
    button.target = "_blank";
    button.rel = "noopener";
  } else {
    button.type = "button";
  }
  button.onclick = () => {
    if (inMenu) closeActionMenu(true);
    if (!link) action();
  };
  return button;
}

// Every row action lives in the More menu.
function recordActions(controls, name) {
  const actions = el("div", "", "record-actions");
  const more = rowAction(["More actions", "more", () => {
    if (actionAnchor === more && actionMenu.matches(":popover-open")) {
      closeActionMenu();
      return;
    }
    closeActionMenu();
    actionAnchor = more;
    more.setAttribute("aria-expanded", "true");
    actionMenu.replaceChildren(...controls.map(control => rowAction(control, name, true)));
    actionMenu.showPopover();
    const anchor = more.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.right - actionMenu.offsetWidth, innerWidth - actionMenu.offsetWidth - 8));
    const top = anchor.bottom + actionMenu.offsetHeight + 8 <= innerHeight
      ? anchor.bottom + 4 : Math.max(8, anchor.top - actionMenu.offsetHeight - 4);
    actionMenu.style.left = `${left}px`;
    actionMenu.style.top = `${top}px`;
    actionMenu.firstElementChild.focus({ preventScroll: true });
  }], name);
  more.setAttribute("aria-controls", actionMenu.id);
  more.setAttribute("aria-expanded", "false");
  actions.append(more);
  return actions;
}

function actionColumn(kind) {
  return { label: "Actions", className: "table-actions", get: (record) => {
    const name = recordName(kind, record);
    const remit = kind === "expenses" && record.category === "remit";
    if (kind === "expenses" && ["refund", "reservation_refund"].includes(record.category)) return "–";
    if (kind === "products") return recordActions([
      ["Edit product", "edit", () => openEntry(kind, record)],
      ["Add stock", "add", () => openStock(record, "add-stock")],
      ["Deduct stock", "deduct", () => openStock(record, "deduct-stock")],
      ["Remove product", "trash", () => openRemoval(kind, record)],
    ], name);
    const controls = [["Edit", "edit", () => remit ? openRemitEditor(record) : openEntry(kind, record)]];
    if (kind === "sales" && record.purpose === "RESERVE") {
      controls.unshift(["Open receipt", "receipt", `/sales-invoice/${record.id}`]);
      if (record.reservation_state === "active") {
        controls.splice(1, 0, ["Complete reservation", "complete", () => openReservation(record, "complete")]);
        controls.push(["Cancel reservation", "trash", () => openReservation(record, "cancel")]);
      } else if (record.reservation_state === "canceled") {
        // Reinstate: counted on the Daily Report again. Remove: gone from the report, with its deposit refund.
        controls.push(["Reinstate reservation", "undo", () => openReservation(record, "reinstate")]);
        controls.push(["Remove", "trash", () => openRemoval(kind, record)]);
      }
    } else {
      controls.push(["Remove", "trash", () => openRemoval(kind, record)]);
    }
    if (kind === "sales" && record.purpose === "SALES") {
      controls.push(["Open receipt", "receipt", `/sales-invoice/${record.id}`]);
    }
    if (remit) controls.unshift(["Open remit receipt", "receipt", `/print/${record.id}`]);
    if (kind === "cono" && record.invoice) controls.unshift(["Open receipt", "receipt", `/invoice/${record.id}`]);
    if (record.comment) controls.push(["Read note", "comment", () => {
      dismissComment();
      byId("transaction-comments").textContent = record.comment;
      byId("comments-dialog").showModal();
    }]);
    return recordActions(controls, name);
  }};
}

const tableObserver = new ResizeObserver(entries => {
  for (const { target: table } of entries) {
    const row = table.tBodies[0]?.rows[6];
    if (row) table.parentElement.style.maxHeight =
      `${Math.round(row.getBoundingClientRect().top - table.getBoundingClientRect().top)}px`;
  }
});

function tableViewport(table, label) {
  const scroller = el("div", "", "table-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", label);
  scroller.append(table);
  if (table.tBodies[0]?.rows.length > 6) {
    scroller.classList.add("capped-table");
    tableObserver.observe(table);
  }
  return scroller;
}

function releaseTableViewports(container) {
  for (const table of container.querySelectorAll(".capped-table > table")) tableObserver.unobserve(table);
}

function renderTable(id, rows, columns, emptyText) {
  const container = byId(id);
  releaseTableViewports(container);
  container.replaceChildren();
  if (!rows.length) {
    container.append(el("p", emptyText, "empty"));
    return;
  }
  const heading = container.parentElement.querySelector("h2") || container.closest("section").querySelector("h1, h2");
  const table = el("table");
  const cellClasses = (column) => [column.numeric ? "numeric" : "", column.className].filter(Boolean);
  const header = table.createTHead().insertRow();
  for (const column of columns) {
    const th = el("th", column.label, cellClasses(column).join(" "));
    th.scope = "col";
    header.append(th);
  }
  const body = table.createTBody();
  for (const record of rows) {
    const row = body.insertRow();
    for (const column of columns) {
      const cell = row.insertCell();
      cell.classList.add(...cellClasses(column));
      const value = column.get(record);
      cell.append(value instanceof Node ? value : String(value));
    }
  }
  container.append(tableViewport(table, heading.textContent));
}

function salesColumns(detailed) {
  const columns = [
    { label: detailed ? "Qty" : "How many", numeric: true, className: "centered", get: (sale) => quantity.format(sale.qty) },
    { label: detailed ? "Product name" : "Product", get: (sale) => productCell(sale, detailed) },
    { label: "Sacks (50 kg)", numeric: true, className: "centered", get: (sale) => quantity.format(sale.sacks) },
    { label: "Small packs (kg)", numeric: true, className: "centered", get: (sale) => quantity.format(sale.kilos_milli / 1000) },
    { label: "Discount", numeric: true, get: (sale) =>
      peso.format(sale.discount_cents / 100) + (sale.unit_price_cents !== null && sale.discount_cents ? " each" : "") },
    { label: "Total", numeric: true, get: (sale) => peso.format((sale.purpose === "RESERVE" ? sale.deposit_cents : sale.total_cents) / 100) },
  ];
  // The Sales page shows only Qty, Product name, Discount, Total (and Action).
  return detailed ? columns.filter(column => !column.label.startsWith("Sacks") && !column.label.startsWith("Small")) : columns;
}

const dateColumn = { label: "Date", get: (row) => businessDate(row.business_date) };
const expenseColumns = [
  { label: "What for", get: (row) => {
    const description = el("span", row.description, "expense-description");
    description.title = row.description;
    return description;
  }},
  { label: "Amount", numeric: true, get: (row) => peso.format(row.amount_cents / 100) },
];
const conoColumns = [
  { label: "Reference no.", get: conoReference },
  { label: "Kilos milled", numeric: true, get: (row) => quantity.format(row.kilos_milli / 1000) },
  { label: "Charge", numeric: true, get: (row) => peso.format(row.fee_cents / 100) },
];

function invoiceLink(record, label = "") {
  if (!record.invoice) return "–";
  const link = el("a", "", "button outline table-link");
  link.append(actionIcon("receipt"));
  if (label) {
    link.append(label);
  } else {
    link.append("Receipt");
    link.setAttribute("aria-label", `Open receipt for ${conoReference(record)}`);
    link.title = "Open receipt";
  }
  link.href = `/invoice/${record.id}`;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}

// The history log stores short ALL-CAPS codes; show them as plain words.
const historySections = { "SALES": "Sales", "EXPENSES": "Expenses", "CONO SERVICES": "Milling (cono)", "PRODUCT": "Products",
  "SERVICES": "Prices and rates", "REMIT / MONEY": "Remit", "DAILY REPORT": "Daily report" };
const historyActions = { "CREATED": "Added", "EDITED": "Changed", "DELETED": "Removed" };
const sentenceCase = (text) => text ? text.charAt(0) + text.slice(1).toLowerCase() : text;
const historySection = (value) => historySections[value] || sentenceCase(value);
const historyAction = (value) => historyActions[value] || sentenceCase(value);
const historyLabels = {
  qty: "Quantity", total_cents: "Total", amount_cents: "Amount", fee_cents: "Service fee",
  discount_cents: "Discount per item", credit_cents: "Return value", cash_cents: "Cash refunded",
  price_cents: "Price", deposit_cents: "Deposit", loose_stock_milli: "Loose stock (kg)",
  kilos_milli: "Kilograms", quantity_milli: "Return quantity", missing_kilos_milli: "Missing weight (kg)",
  returned_kilos_milli: "Returned loose rice (kg)", replacement_id: "Method", return_weight_class: "Weight class",
  business_date: "Transaction date", payload: "Cash count", milling_rate: "Milling rate per kg", reference_no: "Reference number",
};

function historyValue(key, value) {
  if (key === "replacement_id") return value ? "Exchange" : "Cash refund";
  if (value == null || value === "") return "–";
  if (key.endsWith("_cents") || key === "milling_rate") return peso.format(value / 100);
  if (key.endsWith("_milli")) return quantity.format(value / 1000);
  if (key === "business_date") return businessDate(value);
  if (key === "payload") return JSON.parse(value).cash.map(line =>
    `${peso.format(line.name)} × ${quantity.format(line.qty)}`).join("\n");
  if (key === "invoice") {
    const invoice = JSON.parse(value);
    const { entry, sacks, deductions } = invoice;
    const lines = [
      `50 kg × ${entry.bags_50} · 25 kg × ${entry.bags_25} · ${quantity.format(entry.loose / 1000)} loose kg`,
      `Milling · ${peso.format(invoice.milling_charge / 100)}`,
      ...sacks.map(line => `${line.kind} · ${line.weight} kg × ${line.count} · ${peso.format(line.amount / 100)}`),
      ...deductions.map(line => `${line.name} · ${quantity.format(line.kilos / 1000)} kg · −${peso.format(line.amount / 100)}`),
      `Total · ${peso.format(invoice.total / 100)}`,
    ];
    return lines.join("\n");
  }
  if (Array.isArray(value)) return value.map(item =>
    `${item.name}${item.weight ? ` · ${item.weight} kg` : ""} · ${item.rate == null ? "–" : peso.format(item.rate / 100)}`).join("\n") || "–";
  return typeof value === "number" ? quantity.format(value) : String(value);
}

function historyDetails({ before, after, note }) {
  const list = el("dl", "", "history-details");
  function add(label, value) {
    const row = el("div");
    row.append(el("dt", label), el("dd", value));
    list.append(row);
  }
  if (note) add("Note", note);
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  for (const key of keys) {
    if (["id", "revision", "version"].includes(key)) continue;
    if (before && after && JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    if (!(before && after) && (after || before)[key] == null && key !== "replacement_id") continue;
    const label = key.replaceAll("_", " ");
    add(historyLabels[key] || label[0].toUpperCase() + label.slice(1), before && after
      ? `${historyValue(key, before[key])} → ${historyValue(key, after[key])}`
      : historyValue(key, (after || before)[key]));
  }
  return list;
}

let historyRequest = 0;
async function openHistory(row) {
  const request = ++historyRequest;
  const dialog = byId("history-dialog");
  const content = byId("history-event-details");
  byId("history-event-title").textContent = row.name;
  byId("history-event-date").textContent = `${historySection(row.section)}: ${historyAction(row.action)}, ${dateTime.format(new Date(row.recorded_at))}`;
  content.textContent = "Loading…";
  dialog.showModal();
  try {
    const { event } = await api(`/api/history/${row.id}`);
    if (dialog.open && request === historyRequest) content.replaceChildren(historyDetails(event));
  } catch (error) {
    if (dialog.open && request === historyRequest) content.textContent = error.message;
  }
}

function localHistoryDay(timestamp) {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, "0")).join("-");
}

function presetDates(today, period) {
  const current = new Date(`${today}T00:00:00Z`);
  const toISO = (date) => date.toISOString().slice(0, 10);
  const year = current.getUTCFullYear();
  const month = current.getUTCMonth();
  switch (period) {
    case "week": {
      const daysSinceMonday = (current.getUTCDay() + 6) % 7;
      const monday = new Date(current);
      monday.setUTCDate(current.getUTCDate() - daysSinceMonday);
      const saturday = new Date(monday);
      saturday.setUTCDate(monday.getUTCDate() + 5);
      return [toISO(monday), toISO(saturday)];
    }
    case "month":
      return [toISO(new Date(Date.UTC(year, month, 1))), toISO(new Date(Date.UTC(year, month + 1, 0)))];
    case "year":
      return [`${year}-01-01`, `${year}-12-31`];
    default:
      return [today, today];
  }
}

function readPeriod(section) {
  const period = byId(`${section}-period`).value;
  const custom = period === "custom";
  const from = byId(`${section}-from`);
  const caption = byId(`${section}-dates`);
  byId(`${section}-custom-range`).hidden = !custom;
  if (!from.defaultValue) from.defaultValue = state.today;
  // "Pick a date" is a single day, so the start and the end are the same day.
  const reserved = period === "reserved"; // Sales only: every reservation that is not completed, any date
  const [start, end] = custom ? [from.value, from.value] : reserved ? ["", ""] : presetDates(state.today, period);
  const invalid = custom && (!from.validity.valid || !/^\d{4}-\d{2}-\d{2}$/.test(start));
  const error = invalid ? "Pick a date." : "";
  from.setAttribute("aria-invalid", String(invalid));
  caption.classList.toggle("range-error", Boolean(error));
  for (const result of byId(section).querySelectorAll("[data-period-result]")) result.hidden = Boolean(error);
  const all = period === "all" || reserved;
  caption.textContent = error || (all || section === "dashboard" || section === "sales" ? "" :
    reportDate.formatRange(new Date(`${start}T00:00:00Z`), new Date(`${end}T00:00:00Z`)));
  return { start, end, all, reserved, valid: !error };
}

function rowsInPeriod(rows, range, dateFor = row => row.business_date) {
  if (!range.valid) return [];
  if (range.all) return rows;
  return rows.filter(row => {
    const day = dateFor(row);
    return day >= range.start && day <= range.end;
  });
}

function renderDashboard() {
  if (!state.today) return;
  dismissComment();
  closeActionMenu();
  const range = readPeriod("dashboard");
  if (!range.valid) return;
  const rowsInRange = {};
  for (const [kind, amount] of activityTotals) {
    const rows = rowsInPeriod(state[kind], range).filter(record =>
      !record.purpose || record.purpose === "SALES" || (record.purpose === "RESERVE" && record.deposit_cents));
    rowsInRange[kind] = rows;
    const total = rows.reduce((sum, row) => sum + (row.purpose === "RESERVE" ? row.deposit_cents : row[amount]), 0);
    byId(`${kind}-total`).textContent = peso.format(total / 100);
  }
  const dates = range.start === range.end ? [] : [dateColumn];
  renderTable("dashboard-sales", rowsInRange.sales, [...dates, ...salesColumns(false), actionColumn("sales")], "No sales yet for these dates.");
  renderTable("dashboard-expenses", rowsInRange.expenses, [...dates, ...expenseColumns, actionColumn("expenses")], "No expenses yet for these dates.");
  renderTable("dashboard-cono", rowsInRange.cono, [...dates, ...conoColumns, actionColumn("cono")], "No milling jobs yet for these dates.");
}

function reservedQuantities() {
  const reserved = new Map();
  for (const sale of state.sales) {
    if (sale.reservation_state === "active") {
      reserved.set(sale.product_id, (reserved.get(sale.product_id) || 0) + sale.qty);
    }
  }
  return reserved;
}

function historyStock(snapshot) {
  if (!snapshot) return null;
  return snapshot.stock ?? (snapshot.loose_stock_milli == null ? null : snapshot.loose_stock_milli / 1000);
}

function renderRegisters() {
  if (!state.today) return;
  dismissComment();
  closeActionMenu();
  const salesPeriod = readPeriod("sales");
  const sales = rowsInPeriod(state.sales, salesPeriod)
    .filter(sale => !salesPeriod.reserved || (sale.purpose === "RESERVE" && sale.reservation_state === "active"));
  renderTable("sale-register", sales, [...salesColumns(true), { ...actionColumn("sales"), label: "Action" }], salesPeriod.reserved ? "No reservations waiting to be completed." : "No sales yet for these dates. Use the form on the left to record one.");
  renderTable("refund-register", rowsInPeriod(state.refunds, salesPeriod), [
    dateColumn,
    { label: "Product", get: row => row.product },
    { label: "Came back", numeric: true, get: row => row.basis === "deposit" ? "Deposit" :
      (row.basis === "kg" ? `${quantity.format(row.quantity_milli / 1000)} kg` : plural(row.quantity_milli / 1000, "item")) +
      (row.missing_kilos_milli ? ` · ${quantity.format(row.missing_kilos_milli / 1000)} kg missing` : "") },
    { label: "Type", get: row => row.replacement_id ? "Exchange" : "Cash back" },
    { label: "Value of rice", numeric: true, get: row => peso.format(row.credit_cents / 100) },
    { label: "Cash given back", numeric: true, get: row => peso.format(row.cash_cents / 100) },
    { label: "Actions", className: "table-actions", get: row => recordActions([
      ["Open refund receipt", "receipt", `/refund-receipt/${row.id}`],
      ["Remove refund", "trash", () => openRemoval("refunds", row)],
    ], row.product) },
  ], "No refunds or exchanges for these dates.");
  renderTable("expense-register", rowsInPeriod(state.expenses, readPeriod("expenses")), [dateColumn, ...expenseColumns,
    { label: "In Excel?", get: row => statusText[exportStatus(row)] || exportStatus(row) }, actionColumn("expenses")], "No expenses yet for these dates. Use the form on the left to add one.");
  // Compact milling table: the date and Excel status sit under the reference number.
  renderTable("cono-register", rowsInPeriod(state.cono, readPeriod("cono")), [
    { label: "Reference no.", get: (row) => {
      const cell = el("div", "", "product-cell");
      cell.append(el("div", conoReference(row), "product-name"));
      const detail = el("div", "", "record-details");
      const label = row.invoice ? exportStatus(row) : "Local only";
      const style = ["Exported", "Previously synced"].includes(label) ? "ok" : label === "Queued" ? "queued" : "attention";
      const time = el("time", businessDate(row.business_date));
      time.dateTime = row.business_date;
      detail.append(time, el("span", statusText[label] || label, `chip ${style}`));
      cell.append(detail);
      return cell;
    }},
    ...conoColumns.slice(1),
    { ...actionColumn("cono"), label: "Action" },
  ], "No milling jobs yet for these dates. Use the form on the left to add one.");
  const products = state.products; // the product list always shows every product
  const reserved = reservedQuantities();
  renderTable("product-register", products, [
    { label: "Product", get: (row) => row.name }, { label: "Size", get: (row) => row.weight_class },
    { label: "Price", numeric: true, get: (row) => peso.format(row.price_cents / 100) },
    { label: "In stock", numeric: true, get: row => historyStock(row) === null ? "–" : quantity.format(historyStock(row)) },
    { label: "On hold", numeric: true, get: row => quantity.format(reserved.get(row.id) || 0) },
    actionColumn("products"),
  ], "No products yet. Use the form on the left to add your first one.");
  const history = rowsInPeriod(state.history, readPeriod("history"), row => localHistoryDay(row.recorded_at));
  renderTable("history-register", history, [
    { label: "When", get: row => dateTime.format(new Date(row.recorded_at)) },
    { label: "Where", get: row => historySection(row.section) },
    { label: "What happened", get: row => historyAction(row.action) },
    { label: "Item", get: row => row.name },
    { label: "Actions", className: "table-actions", get: row => recordActions([
      ["More details", "details", () => openHistory(row)],
      ["Remove entry", "trash", () => openRemoval("history", row)],
    ], row.name) },
  ], "Nothing was changed on these dates.");
  renderTable("print-register", rowsInPeriod(state.documents, readPeriod("money")), [
    dateColumn,
    { label: "Document", get: row => row.kind === "remit" ? "Remit" : "Daily report" },
    { label: "Saved at", get: row => dateTime.format(new Date(row.created_at)) },
    { label: "Cash total", numeric: true, get: row => peso.format(row.total / 100) },
    { label: "Receipt", className: "table-actions", get: row => recordActions([
      [row.kind === "remit" ? "Open remit receipt" : "Open daily report", "receipt", `/print/${row.id}`],
    ], businessDate(row.business_date)) },
  ], "No saved remits or reports for these dates.");
  const count = sales.filter(row => row.purpose === "SALES").length;
  const reservations = sales.filter(row => row.purpose === "RESERVE").length;
  const movements = sales.length - count - reservations;
  byId("sale-register-count").textContent = [plural(count, "sale"),
    reservations ? plural(reservations, "reservation") : "",
    movements ? plural(movements, "stock change") : ""].filter(Boolean).join(", ");
}

function render() {
  if (!state.today) return;
  const dateLabel = byId("today-date");
  dateLabel.dateTime = state.today;
  dateLabel.textContent = businessDate(state.today, fullDate);
  renderDashboard();
  renderRegisters();
  renderCatalog();
  let packs = 0;
  let kilos = 0;
  let stockValue = 0;
  for (const product of state.products) {
    // Reserved rice already belongs to the customer, so it is not counted as stock on the shelf.
    const stock = product.stock === null ? 0 : product.stock;
    const loose = product.weight_class === "KLS" ? (product.loose_stock_milli || 0) / 1000 : 0;
    packs += stock;
    kilos += stock * (Number.parseInt(product.weight_class, 10) || 0) + loose;
    stockValue += (stock + loose) * product.price_cents;
  }
  byId("inventory-packs").textContent = quantity.format(packs);
  byId("inventory-kilos").textContent = quantity.format(kilos);
  byId("inventory-value").textContent = peso.format(stockValue / 100);
  const totals = {};
  for (const [kind, amount] of activityTotals) {
    totals[kind] = state[kind].reduce((total, row) =>
      row.business_date === state.today && (!row.purpose || ["SALES", "RESERVE"].includes(row.purpose))
        ? total + (row.purpose === "RESERVE" ? row.deposit_cents : row[amount]) : total, 0);
  }
  earnedCents = totals.sales + totals.cono;
  byId("earned-total").textContent = peso.format(earnedCents / 100);
  byId("earned-sales").textContent = peso.format(totals.sales / 100);
  byId("earned-cono").textContent = peso.format(totals.cono / 100);
  byId("earned-expenses").textContent = peso.format(totals.expenses / 100);
  byId("earned-net").textContent = peso.format((earnedCents - totals.expenses) / 100);
  renderCashDifference();
  void refreshReportPreview();
}

function renderCashDifference() {
  const difference = countedCashCents - earnedCents;
  const waiting = countedCashCents === 0 && earnedCents !== 0;
  byId("cash-difference").textContent = waiting ? "Count your cash to check it" :
    difference === 0 ? "Matches today’s earnings ✓" :
    difference < 0 ? `Short by ${peso.format(-difference / 100)}` : `Over by ${peso.format(difference / 100)}`;
  const row = byId("cash-difference-row");
  row.classList.toggle("waiting", waiting);
  row.classList.toggle("discrepancy", !waiting && difference !== 0);
}

async function loadRecords() {
  try {
    Object.assign(state, await api("/api/records"));
    notice("app-error", "");
    render();
    // Keep the form beside the table up to date (new products, stock) unless someone is typing in it.
    if (!entryDirty && !editingRecord) ensureEntryForm(true);
  } catch (error) {
    notice("app-error", error.message);
  }
}

// "What is this for?" as three radio buttons in a row: Sales, Reserve, Others.
// Others has no price and takes the rice out of stock; the note says what it was for.
function purposeRadios(purpose, record) {
  const field = purpose.parentElement;
  const older = record && ["BOX", "CONO", "DONATION"].includes(record.purpose) ? record.purpose : null;
  if (older) purpose.append(new Option(optionText.purpose[older], older)); // keep an older record's own type when editing
  purpose.value = record?.purpose || "SALES";
  const group = el("fieldset", "", "purpose-radios field wide");
  group.append(el("legend", "What is this for?"));
  const row = el("div", "", "radio-row");
  const otherValue = older || "OTHERS";
  const radios = [["SALES", "Sales"], ["RESERVE", "Reserve"], [otherValue, "Others"]].map(([value, text]) => {
    const option = el("label", "", "radio-choice");
    const input = el("input");
    input.type = "radio";
    input.name = "purpose_choice";
    input.value = value;
    input.checked = purpose.value === value;
    input.disabled = Boolean(record) && ((value === "RESERVE") !== (record.purpose === "RESERVE"));
    input.addEventListener("change", () => {
      purpose.value = value;
      purpose.dispatchEvent(new Event("change"));
    });
    option.append(input, el("span", text));
    row.append(option);
    return input;
  });
  group.append(row);
  field.before(group);
  field.hidden = true; // the radio buttons replace the list
  purpose.addEventListener("change", () => { for (const radio of radios) radio.checked = radio.value === purpose.value; });
}

function setupSaleForm(record, grid) {
  const choice = byId("entry-product_selection");
  const purpose = byId("entry-purpose");
  purposeRadios(purpose, record);
  if (record) {
    for (const option of purpose.options) {
      if ((option.value === "RESERVE") !== (record.purpose === "RESERVE")) option.disabled = true;
    }
  }
  const deposit = byId("entry-deposit_cents");
  const name = byId("entry-product");
  const price = byId("entry-unit_price_cents");
  const qty = byId("entry-qty");
  const stockHelp = el("p", "", "field-help");
  stockHelp.id = "sale-stock-available";
  qty.parentElement.append(stockHelp);
  qty.setAttribute("aria-describedby", stockHelp.id);
  const discount = byId("entry-discount_cents");
  const discountLabel = discount.parentElement.querySelector("label").firstChild;
  const total = el("output", "–");
  total.setAttribute("aria-labelledby", "sale-total-label");
  total.setAttribute("for", [price.id, qty.id, discount.id].join(" "));
  const summary = el("div", "", "wide sale-total");
  const totalLabel = el("span", "Total to pay");
  totalLabel.id = "sale-total-label";
  summary.append(totalLabel, total);
  discount.parentElement.after(summary);
  const outstanding = el("output", "–");
  const balanceRow = el("div", "", "wide sale-total reserve-balance");
  balanceRow.append(el("span", "Still to pay"), outstanding);
  summary.after(balanceRow);
  const date = record ? businessDate(record.business_date, fullDate) : fullDate.format(new Date());
  grid.prepend(el("p", `Date: ${date}`, "field-help wide"));

  const isLegacy = () => choice.value === "current" && record?.purpose === "SALES" && record.unit_price_cents === null;
  const calculate = () => {
    clampQuantity(qty);
    qty.setCustomValidity("");
    discount.setCustomValidity("");
    deposit.setCustomValidity("");
    outstanding.value = "–";
    if (!["SALES", "RESERVE"].includes(purpose.value)) return;
    if (isLegacy()) {
      total.value = peso.format(record.total_cents / 100);
      return;
    }
    total.value = "–";
    if (!price.value || !qty.value || !price.validity.valid || !qty.validity.valid || !discount.validity.valid) return;
    const unitPrice = Math.round(Number(price.value) * 100);
    const perItem = Math.round(Number(discount.value || 0) * 100);
    if (perItem > unitPrice) {
      discount.setCustomValidity("The discount cannot be more than the price of one item.");
      return;
    }
    const thousandths = Math.round(Number(qty.value) * 1000);
    const amount = Math.floor((thousandths * (unitPrice - perItem) + 500) / 1000) -
      (record?.refund_credit_cents || 0) - (record?.prepaid_cents || 0);
    if (amount > 99999999999) {
      qty.setCustomValidity("The sale total cannot be more than ₱999,999,999.99.");
      return;
    }
    total.value = peso.format(amount / 100);
    if (purpose.value === "RESERVE") {
      const paid = Math.round(Number(deposit.value || 0) * 100);
      if (paid > amount) deposit.setCustomValidity("The amount paid so far cannot be more than the total.");
      else if (deposit.validity.valid) outstanding.value = peso.format((amount - paid) / 100);
    }
  };
  let otherPrice = record?.product_id === null ? rateValue(record.unit_price_cents) : "";
  let wasLegacy = false;
  const updateProduct = () => {
    const sale = purpose.value === "SALES";
    const reserve = purpose.value === "RESERVE";
    const paid = sale || reserve;
    choice.querySelector('[value="other"]').disabled = !sale;
    if (!sale && choice.value === "other") choice.value = "";
    const other = choice.value === "other";
    const legacy = paid && isLegacy();
    const selected = state.products.find(product => product.id === (choice.value === "current" ? record.product_id : choice.value));
    const weighed = (choice.value === "current" ? record?.weight_class : selected?.weight_class) === "KLS";
    qty.parentElement.querySelector("label").textContent = weighed ? "How many kilos" : "How many";
    qty.step = qty.min = weighed ? "0.001" : "1";
    qty.max = weighed ? "999999999.999" : "999999999";
    const available = weighed ? (selected?.loose_stock_milli ?? null) : (selected?.stock ?? null);
    if (available !== null && !legacy) {
      const oldQty = selected.id === record?.product_id ? record.qty : 0;
      qty.max = weighed ? String((available + Math.round(oldQty * 1000)) / 1000) : String(available + oldQty);
      stockHelp.textContent = `In stock: ${quantity.format(Number(qty.max))}${weighed ? " kg" : ""}`;
    } else {
      stockHelp.textContent = "";
    }
    name.parentElement.hidden = name.disabled = !other;
    price.parentElement.hidden = price.disabled = !paid || legacy || !choice.value;
    discount.parentElement.hidden = discount.disabled = summary.hidden = !paid;
    deposit.parentElement.hidden = deposit.disabled = balanceRow.hidden = !reserve;
    price.readOnly = !other;
    const savedPrice = choice.value === "current" && ["SALES", "RESERVE"].includes(record.purpose) ? record.unit_price_cents : selected?.price_cents;
    price.value = other ? otherPrice : rateValue(savedPrice);
    discountLabel.textContent = legacy ? "Saved discount (₱)" : "Discount per item (₱)";
    qty.readOnly = discount.readOnly = legacy;
    if (legacy) {
      qty.value = record.qty;
      discount.value = rateValue(record.discount_cents);
    } else if (wasLegacy) {
      discount.value = "";
    }
    wasLegacy = legacy;
    calculate();
    // Others: the note must say what the rice was for (cono, donation, box, …).
    const noteBox = byId("entry-comment");
    const othersChosen = purpose.value === "OTHERS";
    noteBox.required = othersChosen;
    noteBox.placeholder = othersChosen ? "What is it for? e.g. Cono, donation, box" : "";
    const optionalTag = noteBox.parentElement.querySelector(".optional");
    if (optionalTag) optionalTag.hidden = othersChosen;
    const productName = selected?.name || record?.product || "";
    autoNote(weighed && paid && !legacy ? `${productName} X ${qty.value}`
      : purpose.value === "BOX" && productName ? `${productName} ${selected?.weight_class || record?.weight_class || ""} X ${qty.value}, moved into loose ${productName}` : "");
  };
  // Loose (KLS) rice: fill the note with "Product X kilos". The person can change it; we stop once they do.
  const note = byId("entry-comment");
  let autoText = null;
  const autoNote = (text) => {
    if (!note) return;
    const untouched = autoText === null ? note.value === "" : note.value === autoText;
    if (!untouched) return;
    const wanted = text && qty.value && !text.startsWith(" ") ? text : "";
    note.value = wanted;
    autoText = wanted;
  };
  note?.addEventListener("input", () => { if (note.value !== autoText) autoText = undefined; });
  choice.addEventListener("change", updateProduct);
  purpose.addEventListener("change", updateProduct);
  price.addEventListener("input", () => {
    otherPrice = price.value;
    calculate();
  });
  qty.addEventListener("input", () => { calculate(); updateProduct(); });
  discount.addEventListener("input", calculate);
  deposit.addEventListener("input", calculate);
  updateProduct();
}

function clampQuantity(input) {
  if (input.value && input.max && input.valueAsNumber > Number(input.max)) input.value = input.max;
}

function newEntryId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Plain HTTP on an opted-in .com alias still supports cryptographic random bytes.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function openEntry(kind, record = null, auto = false) {
  if (!state.today) {
    void loadRecords();
    return;
  }
  dismissComment();
  if (kind === "cono") invalidateQuote();
  entryKind = kind;
  entryDirty = false;
  editingRecord = record;
  entryId = record?.id || newEntryId();
  byId("form-title").textContent = record ? `Edit ${recordNames[kind]}` : formTitles[kind];
  const grid = byId("form-fields");
  grid.replaceChildren();
  const legacyCono = kind === "cono" && record && !record.invoice;
  const controls = legacyCono ? [...fields.cono.slice(0, 2),
    { name: "kilos_milli", label: "Kilograms milled", step: "0.001", min: "0.001" },
    { name: "fee_cents", label: "Service fee", step: "0.01" }, fields.cono.at(-1)] : fields[kind];
  for (const field of controls) {
    const wrapper = el("div", "", field.wide ? "field wide" : "field");
    const label = el("label", field.label);
    if (field.optional && !millingInputs.includes(field.name)) label.append(el("span", "Optional", "optional"));
    const choosingProduct = field.name === "product_selection";
    const input = el(field.options || choosingProduct ? "select" : field.type === "textarea" ? "textarea" : "input");
    input.id = `entry-${field.name}`;
    input.name = field.name;
    input.required = !field.optional;
    label.htmlFor = input.id;
    if (input instanceof HTMLInputElement) input.type = field.step ? "number" : field.type || "text";
    if (field.options) {
      if (field.name === "weight_class") input.append(new Option("Choose a size", ""));
      for (const option of field.options) input.append(new Option(optionText[field.name]?.[option] || option, option));
    }
    if (choosingProduct) {
      input.append(new Option("Choose a product", ""));
      if (record) input.append(new Option(`Keep ${record.product}${record.weight_class ? ` (${record.weight_class})` : ""}`, "current"));
      // Same order as the Product list, no size headings; "Something else" is always last.
      for (const product of state.products) input.append(new Option(`${product.name} (${product.weight_class})`, product.id));
      input.append(new Option("Something else (type the name)", "other"));
      input.value = record ? "current" : "";
    }
    if (field.step) {
      input.step = field.step;
      input.min = field.min || "0";
      input.max = "999999999" + (field.step === "0.01" ? ".99" : field.step === "0.001" ? ".999" : "");
    }
    if (field.maxLength) input.maxLength = field.maxLength;
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.type === "date") input.value = record?.business_date || state.today;
    if (record && field.type !== "date" && !choosingProduct) {
      const source = record.invoice?.entry || record;
      const value = field.name === "reference_no" ? conoReference(record) : source[field.name];
      if (value !== null && value !== undefined) {
        input.value = field.name.endsWith("_cents") ? (value / 100).toFixed(2) :
          ["loose", "kilos_milli"].includes(field.name) ? String(value / 1000) : String(value);
      }
    }
    if (field.type === "textarea") input.rows = 3;
    if (!grid.childElementCount && !auto) input.autofocus = true;
    wrapper.append(label, input);
    if (field.hint) {
      const hint = el("p", field.hint, "field-help");
      hint.id = `${input.id}-help`;
      input.setAttribute("aria-describedby", hint.id);
      wrapper.append(hint);
    }
    grid.append(wrapper);
  }
  byId("quote-milling").hidden = kind !== "cono" || Boolean(legacyCono);
  if (kind === "cono" && !legacyCono) addMillingFields(grid, record?.invoice);
  if (kind === "sales") setupSaleForm(record, grid);
  if (kind === "products") {
    const weight = byId("entry-weight_class");
    const stock = byId("entry-stock");
    const updateStock = () => { stock.parentElement.hidden = stock.disabled = weight.value === "KLS"; };
    weight.addEventListener("change", updateStock);
    updateStock();
  }
  byId("save-entry").textContent = record ? "Save changes" : "Save";
  byId("clear-entry").textContent = record ? "Cancel edit" : "Clear";
  notice("form-error", "");
  // The form lives beside the table on its own page (about 1/3 of the width), not in a pop-up.
  const dialog = byId("entry-dialog");
  const dock = byId(`dock-${kind}`);
  const previous = document.activeElement;
  const scrolled = scrollY;
  if (dialog.parentElement !== dock) dock.append(dialog);
  if (!dialog.open) dialog.show();
  if (auto) {
    if (previous instanceof HTMLElement && previous !== document.body) previous.focus({ preventScroll: true });
    else document.activeElement?.blur();
    scrollTo(0, scrolled);
  }
  if (byId(kind).hidden) location.hash = kind;
  else if (record) dialog.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// Pages with a form beside the table always show a blank form for that page.
function ensureEntryForm(force = false) {
  const kind = ["sales", "expenses", "cono", "products"].find(name => !byId(name).hidden);
  if (!kind || !state.today) return;
  const dialog = byId("entry-dialog");
  if (!force && entryKind === kind && dialog.parentElement === byId(`dock-${kind}`) && dialog.open) return;
  openEntry(kind, null, true);
}

async function saveEntry(print = false) {
  const button = byId("save-entry");
  const preview = byId("receipt-preview");
  const printButton = byId("print-save-service");
  const form = byId("entry-form");
  if (button.disabled || !form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  data.id = entryId;
  if (entryKind === "cono" && !byId("quote-milling").hidden) {
    addMillingData(data);
  }
  if (editingRecord) data.revision = editingRecord.revision;
  const item = recordNames[entryKind];
  const errorBox = print ? "receipt-save-error" : "form-error";
  const label = print ? "Print and save" : editingRecord ? "Save changes" : "Save";
  let printWindow;
  const confirmed = await confirmAction(print ? "Print and save this job?" : `Save this ${item}?`,
    print ? "The milling job will be saved, then the print window will open for its receipt."
      : editingRecord ? `Save your changes to this ${item}?` : `Add this ${item} to your records?`, {
      label, onConfirm: print ? () => {
        printWindow = window.open("about:blank", "_blank");
        if (printWindow) printWindow.opener = null;
      } : undefined,
    });
  if (!confirmed) return;
  if (entryKind === "cono") invalidateQuote();
  setLabel(button, "Saving…", true);
  const back = preview.querySelector('button[type="submit"]');
  if (print) {
    setLabel(printButton, "Saving…", true);
    back.disabled = true;
  }
  notice(errorBox, "");
  try {
    const endpoint = editingRecord ? `/api/records/${entryKind}/${entryId}/edit` : `/api/records/${entryKind}`;
    const { record } = await api(endpoint, data);
    const message = entryKind === "sales"
      ? ({ SALES: "Sale saved. It will go to Excel when you use Send to Excel.", RESERVE: "Reservation saved.",
        BOX: "Rice moved into the loose product.", CONO: "Rice used by the store was saved.", DONATION: "Donation saved.", OTHERS: "Saved. The rice was taken out of stock." }[record.purpose]
        || "Saved.")
      : { expenses: "Expense saved.", products: "Product saved.", cono: "Milling job saved." }[entryKind];
    if (print) preview.close();
    if (print) {
      const url = `/invoice/${record.id}?print=1`;
      if (printWindow && !printWindow.closed) printWindow.location.replace(url);
      else location.assign(url);
    }
    await loadRecords();
    const workbookReview = editingRecord?.export_state || editingRecord?.workbook_path;
    const wasEditing = Boolean(editingRecord);
    let receipt = entryKind === "cono" && record.invoice ? invoiceLink(record, "Open receipt") : null;
    if (entryKind === "sales" && ["SALES", "RESERVE"].includes(record.purpose)) receipt = saleReceiptLink(record.id);
    const savedKind = entryKind;
    openEntry(savedKind, null, true); // ready for the next one
    showFeedback(wasEditing ? `Changes saved.${workbookReview ? " This one was already sent to Excel, so fix it in the Excel file too." : ""}` : message, receipt);
  } catch (error) {
    if (printWindow && !printWindow.closed) printWindow.close();
    notice(errorBox, error.message);
  } finally {
    setLabel(button, editingRecord ? "Save changes" : "Save", false);
    if (print) {
      back.disabled = false;
      setLabel(printButton, label, false);
    }
  }
}

function openRemoval(kind, record) {
  pendingRemoval = {kind, record};
  void performRemoval();
}

async function performRemoval() {
  const { kind, record } = pendingRemoval;
  const url = ["history", "refunds"].includes(kind) ? `/api/${kind}` : `/api/records/${kind}`;
  try {
    await api(`${url}/${record.id}/remove`, { revision: record.revision });
    await loadRecords();
    const note = record.export_state || record.workbook_path || record.in_workbook ? " It was already sent to Excel, so fix it in the Excel file too." : "";
    showFeedback((kind === "history" ? "History line removed." : kind === "refunds" ? "Refund removed." : "Removed.") + note);
  } catch (error) {
    showFeedback(error.message);
  }
}

function updateExportPicker() {
  const list = byId("excel-books");
  const date = byId("export-date").value;
  const count = (kind) => state[kind].filter((record) => record.business_date === date && exportAvailable(record) && (kind !== "cono" || record.invoice)).length;
  const sales = count("sales"), cono = count("cono"), expenses = count("expenses");
  const busy = Boolean(workbookAction);
  const pending = state.pending_export_resets.some(item =>
    item.business_date === date && item.path.toLowerCase() === list.value.toLowerCase());
  list.disabled = loadingBooks || busy || !Array.from(list.options).some((option) => option.value && !option.disabled);
  byId("export-date").disabled = busy;
  byId("refresh-workbooks").disabled = loadingBooks || busy;
  setLabel(byId("reset-export"), workbookAction === "reset" ? "Undoing…" : "Undo export",
    list.disabled || !list.value || !state.today || (date !== state.today && !pending));
  setLabel(byId("export-records"), workbookAction === "export" ? "Sending…" : "Send and save Excel file",
    list.disabled || !list.value || !date || !(sales || cono || expenses));
  notice("excel-destination", date
    ? `Ready to send to sheet ${Number(date.slice(-2))}: ${plural(sales, "sale")}, ${plural(cono, "milling job")} and ${plural(expenses, "expense")}.`
    : "");
}

async function loadWorkbooks() {
  const list = byId("excel-books");
  const selected = list.value;
  list.replaceChildren(new Option("Choose an Excel file", ""));
  loadingBooks = true;
  notice("excel-error", "");
  byId("excel-message").textContent = "Looking for open Excel files…";
  updateExportPicker();
  try {
    const { books, message } = await api("/api/excel/workbooks");
    for (const book of books) {
      const option = new Option(book.reason ? `${book.path} (${book.reason})` : book.path, book.path);
      option.disabled = !book.writable;
      list.add(option);
      if (book.writable && book.path === selected) list.value = selected;
    }
    byId("excel-message").textContent = message || (books.length ? "" : "No open Excel files were found. Open this month’s file, then press Look again.");
  } catch (error) {
    byId("excel-message").textContent = "";
    notice("excel-error", error.message);
  } finally {
    loadingBooks = false;
    updateExportPicker();
  }
}

async function exportToExcel(event) {
  event.preventDefault();
  if (byId("export-records").disabled) return;
  const data = { path: byId("excel-books").value, business_date: byId("export-date").value };
  if (!await confirmAction("Send to Excel?",
    `Send the entries for ${businessDate(data.business_date)} to sheet ${Number(data.business_date.slice(-2))} of ${data.path}? The Excel file will be saved.`,
    { label: "Send to Excel" })) return;
  workbookAction = "export";
  notice("excel-error", "");
  updateExportPicker();
  try {
    const result = await api("/api/excel/export", data);
    await loadRecords();
    if (result.message) {
      notice("excel-error", result.message + fullSheetNote(result.full));
      return;
    }
    byId("excel-dialog").close();
    const saved = result.exported ? `${plural(result.exported, "record")} sent to sheet ${result.sheet}.` : "Nothing new to send for that file and day.";
    const skipped = result.other_workbooks ? ` ${plural(result.other_workbooks, "record")} belong to a different Excel file.` : "";
    const changed = result.changed_records ? ` ${plural(result.changed_records, "changed record")} should be checked in Excel.` : "";
    showFeedback(saved + skipped + changed + fullSheetNote(result.full));
  } catch (error) {
    notice("excel-error", error.message);
  } finally {
    workbookAction = "";
    updateExportPicker();
  }
}

async function resetExport() {
  if (byId("reset-export").disabled) return;
  const data = { path: byId("excel-books").value, business_date: byId("export-date").value };
  const title = data.business_date === state.today ? "Undo today’s export?" : "Finish undoing this export?";
  if (!await confirmAction(title,
    `This clears the entries this app sent for ${businessDate(data.business_date)} from ${data.path}. Your records here are kept, and you can send them again.`,
    { label: "Undo export", destructive: true })) return;
  workbookAction = "reset";
  notice("excel-error", "");
  updateExportPicker();
  try {
    const { cleared, sheet } = await api("/api/excel/reset", data);
    await loadRecords();
    if (cleared) {
      showFeedback(`Cleared ${plural(cleared, "record")} from sheet ${sheet}. They are ready to send again.`);
      byId("excel-dialog").close();
    } else {
      notice("excel-message", "Nothing from this app was found for today in this Excel file.");
    }
  } catch (error) {
    notice("excel-error", error.message);
  } finally {
    workbookAction = "";
    updateExportPicker();
  }
}

for (const button of document.querySelectorAll("[data-insert]")) {
  button.addEventListener("click", () => {
    openEntry(button.dataset.insert);
    byId("entry-dialog").querySelector("input, select, textarea")?.focus();
  });
}
byId("clear-entry").addEventListener("click", () => {
  if (!byId("save-entry").disabled) openEntry(entryKind, null, true);
});
// Find the one open Excel file. With none or several open, say so on the page (no pop-up).
async function singleWorkbook() {
  const { books } = await api("/api/excel/workbooks");
  const usable = books.filter(book => book.writable);
  if (usable.length === 1) return usable[0];
  notice("report-error", usable.length
    ? "More than one Excel file is open. Close the others, leaving only this month’s file, then try again."
    : "No Excel file is open. Open this month’s file, then try again.");
  return null;
}

// One press: send every day of this month that still has entries waiting (today and any missed days),
// each to its own day sheet, and save the file. Unsaved changes in the file are saved first.
byId("quick-excel").addEventListener("click", async () => {
  const button = byId("quick-excel");
  if (button.disabled || !state.today || workbookAction) return;
  setLabel(button, "Sending…", true);
  notice("report-error", "");
  workbookAction = "export";
  try {
    await loadRecords(); // make sure today’s date and the newest entries are used
    const book = await singleWorkbook();
    if (!book) return;
    const month = state.today.slice(0, 7);
    const waiting = new Set([state.today]);
    for (const kind of ["sales", "cono", "expenses"]) {
      for (const record of state[kind]) {
        if (record.business_date.startsWith(month) && record.business_date <= state.today
          && exportAvailable(record) && (kind !== "cono" || record.invoice)) waiting.add(record.business_date);
      }
    }
    let sent = 0, skipped = 0, changed = 0, full = 0;
    const sheets = [];
    for (const day of [...waiting].sort()) {
      const result = await api("/api/excel/export", { path: book.path, business_date: day });
      sent += result.exported;
      skipped += result.other_workbooks;
      changed += result.changed_records;
      full += result.full;
      if (result.exported) sheets.push(result.sheet);
      if (result.message) {
        await loadRecords();
        notice("report-error", `Excel (sheet ${result.sheet}): ${result.message}` + fullSheetNote(full));
        return;
      }
    }
    await loadRecords();
    showFeedback((sent ? `${plural(sent, "record")} sent to ${book.name} (sheet ${sheets.join(", ")}) and saved.` : "Nothing new to send.")
      + (skipped ? ` ${plural(skipped, "record")} belong to a different Excel file.` : "")
      + (changed ? ` ${plural(changed, "changed record")} should be checked in Excel.` : "")
      + fullSheetNote(full));
  } catch (error) {
    notice("report-error", `Excel: ${error.message}`);
  } finally {
    workbookAction = "";
    setLabel(button, "Send to Excel", false);
  }
});

// Everything waiting today was typed into Excel by hand: mark it as sent, without writing to the file.
byId("mark-done").addEventListener("click", async () => {
  if (!state.today || workbookAction) return;
  notice("report-error", "");
  try {
    await loadRecords();
    const { marked } = await api("/api/excel/mark-done", { business_date: state.today });
    await loadRecords();
    showFeedback(marked ? `${plural(marked, "record")} from today marked as already in Excel. Nothing was written to the file. Press Undo save to change your mind.`
      : "Nothing is waiting for today.");
  } catch (error) {
    notice("report-error", error.message);
  }
});

// One press: take today's entries back out of the Excel file (your records here are kept).
byId("undo-save").addEventListener("click", async () => {
  const button = byId("undo-save");
  if (button.disabled || !state.today || workbookAction) return;
  notice("report-error", "");
  try {
    workbookAction = "reset";
    const { removed } = await api("/api/excel/unmark-done", { business_date: state.today });
    if (removed) {
      await loadRecords();
      showFeedback(`${plural(removed, "record")} are waiting to be sent again.`);
      return;
    }
    const book = await singleWorkbook();
    if (!book) return;
    setLabel(button, "Undoing…", true);
    const { cleared, sheet } = await api("/api/excel/reset", { path: book.path, business_date: state.today });
    await loadRecords();
    showFeedback(cleared ? `Took ${plural(cleared, "record")} back out of sheet ${sheet}. They are ready to send again.`
      : "Nothing from today was found in the Excel file.");
  } catch (error) {
    notice("report-error", `Excel: ${error.message}`);
  } finally {
    workbookAction = "";
    setLabel(button, "Undo save", false);
  }
});
function openExcelDialog(message = "") {
  dismissComment();
  byId("export-date").value = state.today;
  byId("excel-dialog").showModal();
  void loadWorkbooks().then(() => { if (message && !byId("excel-error").textContent) byId("excel-message").textContent = message; });
}
byId("open-excel-export").addEventListener("click", () => {
  dismissComment();
  byId("export-date").value = state.today;
  byId("excel-dialog").showModal();
  void loadWorkbooks();
});
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => {
    const dialog = button.closest("dialog");
    if (!byId("save-entry").disabled && !byId("remove-record").disabled && !workbookAction) dialog.close();
  });
}
byId("entry-dialog").addEventListener("cancel", (event) => {
  if (byId("save-entry").disabled) event.preventDefault();
});
byId("receipt-preview").addEventListener("cancel", event => {
  if (byId("print-save-service").disabled) event.preventDefault();
});
byId("excel-dialog").addEventListener("cancel", (event) => {
  if (workbookAction) event.preventDefault();
});
byId("remove-dialog").addEventListener("cancel", (event) => {
  if (byId("remove-record").disabled) event.preventDefault();
});
for (const control of document.querySelectorAll("[data-period]")) {
  control.addEventListener("change", control.dataset.period === "dashboard" ? renderDashboard : renderRegisters);
}
byId("dismiss-feedback").addEventListener("click", hideFeedback);
byId("entry-form").addEventListener("input", () => { entryDirty = true; });
byId("entry-form").addEventListener("submit", event => {
  event.preventDefault();
  void saveEntry();
});
byId("print-save-service").addEventListener("click", () => void saveEntry(true));
byId("excel-form").addEventListener("submit", exportToExcel);
byId("reset-export").addEventListener("click", resetExport);
byId("excel-books").addEventListener("change", updateExportPicker);
byId("export-date").addEventListener("change", updateExportPicker);
byId("refresh-workbooks").addEventListener("click", loadWorkbooks);
menuToggle.addEventListener("click", () => setNavigationOpen(!sidebar.classList.contains("menu-open")));
sidebar.addEventListener("click", (event) => {
  if (event.target.closest("a")?.hash === location.hash) showPage();
});
document.querySelector(".skip-link").addEventListener("click", (event) => {
  event.preventDefault();
  setNavigationOpen(false);
  byId("main-content").focus();
});
window.addEventListener("hashchange", showPage);
window.addEventListener("resize", dismissComment);
window.addEventListener("resize", () => closeActionMenu());
document.addEventListener("scroll", dismissComment, true);
document.addEventListener("scroll", event => {
  if (!(event.target instanceof Node && actionMenu.contains(event.target))) closeActionMenu();
}, true);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  dismissComment();
  if (menuToggle.offsetWidth && sidebar.classList.contains("menu-open") && !document.querySelector("dialog[open]:not(#entry-dialog)")) {
    setNavigationOpen(false);
    menuToggle.focus();
  }
});
document.addEventListener("pointerdown", (event) => {
  if (activeComment && !activeComment.parentElement.contains(event.target)) dismissComment();
});
// Clicking into a textbox selects what is in it, so typing replaces it.
const textBoxes = "input:not([type=checkbox],[type=radio],[type=date],[type=button],[type=submit],[type=file],[type=hidden]), textarea";
let clickedBox = null;
document.addEventListener("mousedown", (event) => { clickedBox = event.target; });
document.addEventListener("focusin", (event) => {
  const box = event.target;
  if (!box.matches?.(textBoxes)) return;
  box.select();
  // The click's mouseup would otherwise drop the selection again.
  if (box === clickedBox) box.addEventListener("mouseup", up => up.preventDefault(), { once: true });
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden &&!document.querySelector("dialog[open]:not(#entry-dialog)")) void loadRecords();
});
showPage();
document.addEventListener("DOMContentLoaded", loadRecords, { once: true });
