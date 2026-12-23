"use strict";

// Guided tours: the screen dims, a ring circles one part at a time, and a card explains it.
// Started from Help ("Show me how"). A tour only points and opens the More menu; it never saves or removes anything.
(() => {
  const get = (id) => document.getElementById(id);
  const menu = get("record-overflow");
  const field = (...names) => () => names.map((name) => get(`entry-${name}`)?.closest(".field")).filter(Boolean);
  const inForm = (selector) => () => get("entry-form")?.querySelector(selector);
  // One row's More menu: the ring circles the named item inside it (Edit, Remove, Receipt...).
  const more = (list, item, title, text, what = "row") => ({ more: list, item, title, text,
    empty: `Nothing is in the list for these dates yet. Once there is, press More on its ${what}, then ${item}.` });
  const pickRow = (list, what) => ({ target: `#${list}`, title: `Find the ${what}`,
    text: `Find it in the list. If it is not there, use the date buttons above the list (Today, This week, Pick a date…).` });
  const save = (item) => ({ target: "#save-entry", title: "Save", text: `Press Save, then Confirm. The ${item} is added to the list. Clear empties the form if you want to start over.` });
  const editForm = (item) => ({ target: () => get("entry-dialog"), title: "Change it and save",
    text: `The form fills in with that ${item}. Change what is wrong, then press Save changes and Confirm.` });
  const removeConfirm = (item) => ({ target: () => null, title: "Confirm",
    text: `A box asks if you are sure. Press Remove to delete the ${item}, or Keep it to change your mind.` });
  const receiptOpens = { target: () => null, title: "Print",
    text: "The receipt opens in a new tab. Press Print and choose the 80 mm thermal printer." };

  // Every page, and the tasks you can be shown on it. Help lists them in this order.
  const pagesWithTasks = [
    { page: "dashboard", name: "Home", tasks: [
      { name: "Use the shortcuts", steps: [
        { target: ".task-tiles", title: "Shortcuts", text: "Press one to jump straight to its form: record a sale, add a milling job, add an expense, or close the day." },
      ] },
      { name: "See totals for other days", steps: [
        { target: ".dashboard-period", title: "Pick the dates", text: "Choose Today, This week, This month, This year or Pick a date." },
        { target: "#dashboard-activity .metrics", title: "Totals", text: "Money from sales, money paid out, and milling fees for the dates you picked." },
      ] },
    ] },
    { page: "sales", name: "Sales", tasks: [
      { name: "Add a sale", steps: [
        { target: field("product_selection"), title: "1. Choose the product", text: "Pick the rice. Its price fills in by itself." },
        { target: () => get("entry-form")?.querySelector(".radio-row")?.parentElement, title: "2. What is this for?", text: "Sales: the customer pays now. Reserve: the rice is theirs and they pay the rest later. Others: rice that is not sold; say what it is for in the note." },
        { target: field("qty"), title: "3. How many", text: "Type how many sacks or packs, or kilos for loose rice." },
        { target: field("discount_cents"), optional: true, title: "4. Discount", text: "If you gave a discount, type it per item. Leave it empty if there is none." },
        { target: inForm(".sale-total"), optional: true, title: "5. Check the total", text: "The total updates as you type. Check it with the customer." },
        save("sale"),
      ] },
      { name: "Delete a sale", steps: [pickRow("sale-register", "sale"),
        more("sale-register", "Remove", "Press More, then Remove", "On the sale’s row press More, then Remove. (On a reservation, cancel it first with Cancel reservation.)"),
        removeConfirm("sale")] },
      { name: "Edit a sale", steps: [pickRow("sale-register", "sale"),
        more("sale-register", "Edit", "Press More, then Edit", "On the sale’s row press More, then Edit."), editForm("sale")] },
      { name: "Print a receipt", steps: [pickRow("sale-register", "sale"),
        more("sale-register", "Open Receipt", "Press More, then Open Receipt", "On the sale’s row press More, then Open Receipt."), receiptOpens] },
      { name: "Create a refund", steps: [
        { target: "#open-refund", title: "1. Refund or exchange", text: "When a customer brings rice back, press this button." },
        { target: () => null, title: "2. Fill it in", text: "Choose the product and how much came back. The amount to give back is worked out from the price; type a discount if there was one. Press Check the amounts, then Save." },
        { target: "#refund-register", optional: true, title: "3. Saved refunds", text: "Refunds show here. Press More on a row to edit, remove, or open its receipt." },
      ] },
    ] },
    { page: "cono", name: "Milling (cono)", tasks: [
      { name: "Add a milling job", steps: [
        { target: field("reference_no"), title: "1. Reference number", text: "Type the job’s reference number." },
        { target: field("business_date"), title: "2. Date", text: "It starts at today. Change it only if the job was on another day." },
        { target: field("bags_50", "bags_25", "loose"), title: "3. What was milled", text: "Type the 50 kg bags, 25 kg bags and loose kilos. Leave a box empty if there were none." },
        { target: () => get("new-sack")?.closest(".wide") || get("new-sack"), optional: true, title: "4. Sacks", text: "If the customer bought sacks, add them here with the kind and how many." },
        { target: () => get("new-deduction")?.closest(".wide") || get("new-deduction"), optional: true, title: "5. Less by", text: "Items taken off the bill, like Darak. Add one and type the kilos." },
        { target: () => get("milling-total")?.closest(".sale-total"), optional: true, title: "6. Check the total", text: "The charge updates as you type." },
        { target: "#quote-milling", optional: true, title: "7. Print and save", text: "Preview receipt shows the receipt first. Press Print and save there to save the job and print it. Or press Save to keep it without printing." },
      ] },
      { name: "Delete a milling job", steps: [pickRow("cono-register", "job"),
        more("cono-register", "Remove", "Press More, then Remove", "On the job’s row press More, then Remove."), removeConfirm("milling job")] },
      { name: "Edit a milling job", steps: [pickRow("cono-register", "job"),
        more("cono-register", "Edit", "Press More, then Edit", "On the job’s row press More, then Edit."), editForm("milling job")] },
      { name: "Print a receipt again", steps: [pickRow("cono-register", "job"),
        more("cono-register", "Open Receipt", "Press More, then Open Receipt", "On the job’s row press More, then Open Receipt."), receiptOpens] },
    ] },
    { page: "expenses", name: "Expenses", tasks: [
      { name: "Add an expense", steps: [
        { target: field("description"), title: "1. What was it for?", text: "Type what the money was spent on." },
        { target: field("business_date"), title: "2. Date", text: "It starts at today. Change it only if it was paid on another day." },
        { target: field("amount_cents"), title: "3. Amount", text: "Type how much was paid." },
        save("expense"),
      ] },
      { name: "Delete an expense", steps: [pickRow("expense-register", "expense"),
        more("expense-register", "Remove", "Press More, then Remove", "On the expense’s row press More, then Remove."), removeConfirm("expense")] },
      { name: "Edit an expense", steps: [pickRow("expense-register", "expense"),
        more("expense-register", "Edit", "Press More, then Edit", "On the expense’s row press More, then Edit."), editForm("expense")] },
    ] },
    { page: "money", name: "Count cash", tasks: [
      { name: "Count the cash", steps: [
        { target: "#cash-fields", title: "1. Count the bills and coins", text: "Type how many of each bill and coin. Each line’s amount is worked out for you." },
        { target: ".money-total", title: "2. Cash counted", text: "The total of everything you typed." },
        { target: "#cash-difference-row", title: "3. Cash check", text: "Short means the cash is less than earned, Over means more. Recount first, then look for missing or double records." },
        { target: "#clear-cash-counts", title: "Start over", text: "Empties every count so you can count again." },
      ] },
      { name: "Remit the cash", steps: [
        { target: "#remit-cash", title: "Remit this cash", text: "After counting, press this and confirm. It records the cash you hand over and saves a remit you can print." },
      ] },
      { name: "Print a remit or report again", steps: [pickRow("print-register", "remit or report"),
        more("print-register", "Open", "Press More, then Open", "On its row press More, then Open remit receipt or Open daily report."), receiptOpens] },
    ] },
    { page: "report", name: "Daily report", tasks: [
      { name: "Print the daily report", steps: [
        { target: ".report-preview", title: "1. Check the preview", text: "How the report will look on the 80 mm roll. Press Refresh if something changed." },
        { target: "#save-report", title: "2. Print", text: "Saves the report and opens the print window. Choose the 80 mm thermal printer." },
      ] },
      { name: "Send to Excel", steps: [
        { target: "#quick-excel", title: "Send to Excel", text: "Open the DAILY CASH FLOW workbook first, then press this. Today’s records are written into empty rows and the file is saved. Records already sent are skipped." },
      ] },
      { name: "Undo a report save", steps: [
        { target: "#undo-save", title: "Undo save", text: "Takes back the last report save if you need to change something and print again." },
      ] },
    ] },
    { page: "services", name: "Prices and rates", tasks: [
      { name: "Change the milling fee", steps: [
        { target: () => get("milling-rate")?.closest(".panel"), title: "Milling fee", text: "Type the new charge per kilo. It saves by itself when you leave this page, and every minute while you stay." },
      ] },
      { name: "Add or change a sack price", steps: [
        { target: () => get("add-sack-rate")?.closest(".panel"), title: "Sack prices", text: "Press Add a sack price for a new kind, or type over a price to change it. It saves by itself." },
      ] },
      { name: "Add a Less by item", steps: [
        { target: () => get("add-less-rate")?.closest(".panel"), title: "Less by", text: "Press Add an item, then type its name and price per kilo. It saves by itself." },
      ] },
    ] },
    { page: "products", name: "Products and stock", tasks: [
      { name: "Add a product", steps: [
        { target: field("name"), title: "1. Product name", text: "Type the rice name." },
        { target: field("weight_class"), title: "2. Size", text: "50, 25, 10 or 5 kg, or KLS for rice sold loose by the kilo." },
        { target: field("price_cents", "stock"), title: "3. Price and stock", text: "The price of one, and how many you have now." },
        save("product"),
      ] },
      { name: "Edit a product", steps: [pickRow("product-register", "product"),
        more("product-register", "Edit product", "Press More, then Edit product", "On the product’s row press More, then Edit product."), editForm("product")] },
      { name: "Add or deduct stock", steps: [pickRow("product-register", "product"),
        more("product-register", "Add stock", "Press More, then Add stock", "On the product’s row press More, then Add stock (or Deduct stock to take some away). Type how many and save."),
      ] },
      { name: "Delete a product", steps: [pickRow("product-register", "product"),
        more("product-register", "Remove product", "Press More, then Remove product", "On the product’s row press More, then Remove product."), removeConfirm("product")] },
      { name: "Print the rice count", steps: [
        { target: "#products .panel-heading a[href^='/print/rice-count']", title: "Print rice count", text: "Opens only the rice count and the print window. Choose the 80 mm thermal printer. 25 kg sacks count as halves of 50." },
      ] },
    ] },
    { page: "history", name: "History", tasks: [
      { name: "See what changed", steps: [pickRow("history-register", "change"),
        more("history-register", "More details", "Press More, then More details", "On the row press More, then More details to see exactly what changed.")] },
      { name: "Delete a history line", steps: [pickRow("history-register", "change"),
        more("history-register", "Remove entry", "Press More, then Remove entry", "This removes the line from the History log only; the record itself stays."), removeConfirm("history line")] },
    ] },
  ];
  const tours = {};
  for (const group of pagesWithTasks) {
    for (const [number, task] of group.tasks.entries()) {
      task.page = group.page;
      task.pageName = group.name;
      task.id = `${group.page}-${number}`;
      tours[task.id] = task;
    }
  }

  let tour = null;
  let index = 0;
  let target = null;
  let shown = 0; // counts steps shown, so a slower earlier step cannot draw over a newer one
  let nudged = false;
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const root = document.createElement("div");
  root.className = "tour";
  root.hidden = true;
  root.innerHTML = `<div class="tour-ring" aria-hidden="true"></div>
    <section class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      <p class="tour-count" id="tour-count"></p>
      <h2 id="tour-title"></h2>
      <p id="tour-text"></p>
      <footer><button type="button" class="text-button" data-tour-end>End tour</button>
        <span><button type="button" class="button outline" data-tour-back>Back</button>
        <button type="button" class="button primary" data-tour-next>Next</button></span></footer>
    </section>`;
  document.body.append(root);
  const ring = root.querySelector(".tour-ring");
  const card = root.querySelector(".tour-card");
  const next = root.querySelector("[data-tour-next]");
  const back = root.querySelector("[data-tour-back]");

  async function find(step) {
    if (step.more) {
      const more = get(step.more)?.querySelector(".record-actions button");
      if (!more?.getClientRects().length) return null;
      more.scrollIntoView({ block: "center" });
      await frame(); // the app closes the menu on scroll, so let the scroll finish before opening it
      more.click();
      menu.inert = true; // shown, but its buttons cannot be pressed during the tour
      if (!menu.matches(":popover-open")) return null;
      // Ring the named item; if this row has no such item, ring the whole menu.
      const item = [...menu.children].find((control) => control.textContent.trim().toLowerCase().startsWith(step.item.toLowerCase()));
      return [item || menu];
    }
    const found = typeof step.target === "function" ? step.target() : document.querySelector(step.target);
    const list = [found].flat().filter((element) => element && element.getClientRects().length);
    return list.length ? list : null;
  }

  function closeMenu() {
    menu.inert = false;
    if (menu.matches(":popover-open")) menu.hidePopover();
  }

  async function show(direction = 1) {
    const ticket = ++shown;
    closeMenu();
    let elements = null;
    // Steps for parts that are not on screen right now (for example, a total that only some forms have) are skipped.
    while (index >= 0 && index < tour.steps.length) {
      elements = await find(tour.steps[index]);
      if (ticket !== shown || !tour) return;
      if (elements || !tour.steps[index].optional) break;
      index += direction;
    }
    if (index < 0) { index = 0; return show(1); }
    if (index >= tour.steps.length) return end();
    const step = tour.steps[index];
    target = elements;
    nudged = Boolean(step.more);
    if (target && !step.more) {
      const tall = target[0].getBoundingClientRect().height > innerHeight * 0.6;
      target[0].scrollIntoView({ block: tall ? "start" : "center", inline: "nearest" });
    }
    get("tour-count").textContent = `${tour.pageName} · ${tour.name} · step ${index + 1} of ${tour.steps.length}`;
    get("tour-title").textContent = step.title;
    get("tour-text").textContent = !target && step.empty ? step.empty : step.text;
    back.disabled = index === 0;
    next.textContent = index === tour.steps.length - 1 ? "Done" : "Next";
    requestAnimationFrame(place);
    next.focus({ preventScroll: true });
  }

  function place() {
    if (!tour) return;
    const pad = 6;
    const gap = 14;
    let box;
    if (target) {
      const rects = target.map((element) => element.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left)) - pad;
      const top = Math.min(...rects.map((r) => r.top)) - pad;
      box = { left, top, right: Math.max(...rects.map((r) => r.right)) + pad, bottom: Math.max(...rects.map((r) => r.bottom)) + pad };
    } else {
      box = { left: innerWidth / 2, top: innerHeight / 2, right: innerWidth / 2, bottom: innerHeight / 2 };
    }
    Object.assign(ring.style, { left: `${box.left}px`, top: `${box.top}px`,
      width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` });
    ring.classList.toggle("tour-no-target", !target);
    if (menu.matches(":popover-open")) {
      // The open More menu draws above everything, so keep the card clear of all of it, not just the ringed item.
      const m = menu.getBoundingClientRect();
      box = { left: Math.min(box.left, m.left), top: Math.min(box.top, m.top), right: Math.max(box.right, m.right), bottom: Math.max(box.bottom, m.bottom) };
    }
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const fitsX = (x) => x >= 8 && x + w <= innerWidth - 8;
    const fitsY = (y) => y >= 8 && y + h <= innerHeight - 8;
    const midX = Math.max(8, Math.min((box.left + box.right) / 2 - w / 2, innerWidth - w - 8));
    const midY = Math.max(8, Math.min((box.top + box.bottom) / 2 - h / 2, innerHeight - h - 8));
    // Below, above, right, left of the ring; otherwise the bottom of the screen.
    const spots = target ? [[midX, box.bottom + gap], [midX, box.top - gap - h], [box.right + gap, midY], [box.left - gap - w, midY]] : [];
    const spot = spots.find(([sx, sy]) => fitsX(sx) && fitsY(sy));
    if (!spot && target && !nudged && box.bottom - box.top + h + gap + 24 <= innerHeight) {
      // No room around the ring: scroll the part up to make room for the card below it (once per step).
      nudged = true;
      scrollBy(0, box.top - 12);
      return requestAnimationFrame(place);
    }
    const [x, y] = spot || [innerWidth / 2 - w / 2, target ? innerHeight - h - 12 : innerHeight / 2 - h / 2];
    card.style.left = `${Math.max(8, x)}px`;
    card.style.top = `${Math.max(8, y)}px`;
  }

  function start(name) {
    tour = tours[name];
    if (!tour) return;
    get("help-dialog").close();
    index = 0;
    root.hidden = false;
    document.body.classList.add("touring");
    if (location.hash.slice(1) !== tour.page) {
      location.hash = tour.page;
      setTimeout(show, 120); // let the page switch and its form appear first
    } else {
      show();
    }
  }

  function end() {
    shown += 1;
    closeMenu();
    tour = null;
    target = null;
    root.hidden = true;
    document.body.classList.remove("touring");
  }

  next.addEventListener("click", () => { index += 1; show(1); });
  back.addEventListener("click", () => { index -= 1; show(-1); });
  root.querySelector("[data-tour-end]").addEventListener("click", end);
  document.addEventListener("keydown", (event) => {
    if (!tour) return;
    if (event.key === "Escape") { event.preventDefault(); end(); }
    else if (event.key === "ArrowRight") next.click();
    else if (event.key === "ArrowLeft" && !back.disabled) back.click();
  });
  addEventListener("resize", () => requestAnimationFrame(place));
  addEventListener("scroll", () => requestAnimationFrame(place), true);
  addEventListener("hashchange", () => { if (tour && location.hash.slice(1) !== tour.page) end(); });

  // Help lists every page with a button for each of its tasks.
  const listing = get("tour-list");
  for (const group of pagesWithTasks) {
    const section = document.createElement("div");
    section.className = "tour-group";
    const title = document.createElement("h4");
    title.textContent = group.name;
    const buttons = document.createElement("div");
    buttons.className = "tour-buttons";
    for (const task of group.tasks) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button outline";
      button.textContent = task.name;
      button.addEventListener("click", () => start(task.id));
      buttons.append(button);
    }
    section.append(title, buttons);
    listing.append(section);
  }
})();
