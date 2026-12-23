document.getElementById("print-invoice").addEventListener("click", () => window.print());
if (document.body.hasAttribute("data-auto-print")) {
  window.addEventListener("load", () => window.print(), { once: true });
}
