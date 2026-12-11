// Apply the saved theme before the first paint so the wrong theme never flashes (see src/theme/theme.ts).
(function () {
  var pref = "system";
  try { pref = localStorage.getItem("english-coach.theme") || "system"; } catch (e) {}
  var dark = pref === "dark" || (pref !== "light" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
