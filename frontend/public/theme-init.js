(function () {
  try {
    var theme = localStorage.getItem("forest-client-theme");
    document.documentElement.setAttribute(
      "data-carbon-theme",
      theme === "dark" ? "g100" : "g10"
    );
  } catch (e) {
    // Ignore storage access errors in restricted contexts
  }
})();
