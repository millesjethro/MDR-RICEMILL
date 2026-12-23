"use strict";

// Small, self-contained helpers that make the screens easier to use.
// They only add controls on top of the existing ones (the original <select>
// elements keep working and stay in sync), so app.js logic is unchanged.
(() => {
  const get = (id) => document.getElementById(id);

  // 1. Show the "Today / This week / ..." choices as buttons instead of a drop-down.
  for (const select of document.querySelectorAll(".dashboard-filter select")) {
    const wrapper = select.closest(".dashboard-filter");
    const group = document.createElement("div");
    group.className = "segmented";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Show records for");
    const buttons = Array.from(select.options, (option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = option.textContent;
      button.dataset.value = option.value;
      if (option.title) button.title = option.title;
      button.addEventListener("click", () => {
        // Only the chosen filter shows. Clicking it opens the other choices sideways; picking one closes them.
        if (select.value === option.value) {
          setOpen(!group.classList.contains("expanded"));
          return;
        }
        select.value = option.value;
        setOpen(false);
        sync();
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      group.append(button);
      return button;
    });
    function sync() {
      for (const button of buttons) {
        const chosen = button.dataset.value === select.value;
        button.setAttribute("aria-pressed", String(chosen));
        if (chosen) button.setAttribute("aria-expanded", String(group.classList.contains("expanded")));
        else button.removeAttribute("aria-expanded");
      }
    }
    function setOpen(open) {
      group.classList.toggle("expanded", open);
      sync();
    }
    group.classList.add("collapsible");
    document.addEventListener("pointerdown", (event) => {
      if (group.classList.contains("expanded") && !group.contains(event.target)) setOpen(false);
    });
    group.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && group.classList.contains("expanded")) {
        setOpen(false);
        group.querySelector('[aria-pressed="true"]')?.focus();
      }
    });
    select.addEventListener("change", sync);
    sync();
    wrapper.classList.add("is-segmented");
    wrapper.append(group);
  }

  // 2. Tell the Home summary what period it is showing.
  const summaryTitle = get("dashboard-summary-title");
  const summaryNames = {
    today: "Today so far", week: "This week so far", month: "This month so far",
    year: "This year so far", custom: "For the dates you picked",
  };
  const dashboardPeriod = get("dashboard-period");
  const updateSummary = () => { summaryTitle.textContent = summaryNames[dashboardPeriod.value] || "Summary"; };
  dashboardPeriod.addEventListener("change", updateSummary);
  updateSummary();

  // 3. Help window.
  const help = get("help-dialog");
  get("open-help").addEventListener("click", () => {
    const toggle = document.querySelector(".nav-toggle");
    if (toggle && toggle.offsetWidth) toggle.click();
    help.showModal();
  });
  help.addEventListener("click", (event) => {
    if (event.target === help) help.close();
  });
})();
