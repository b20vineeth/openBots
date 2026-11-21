;(function () {
  var scheme =
    localStorage.getItem("openbots-color-scheme") ||
    localStorage.getItem("opencode-color-scheme") ||
    "system"
  var isDark = scheme === "dark" || (scheme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  var mode = isDark ? "dark" : "light"

  document.documentElement.dataset.theme = "openbots"
  document.documentElement.dataset.colorScheme = mode
  document.documentElement.style.colorScheme = mode
  document.documentElement.style.backgroundColor = isDark ? "#101118" : "#f7f8fc"

  // Update theme-color meta tag to match app color scheme
  var metas = document.querySelectorAll("meta[name='theme-color']")
  if (metas.length > 0) metas[0].setAttribute("content", isDark ? "#101118" : "#f7f8fc")
})()
