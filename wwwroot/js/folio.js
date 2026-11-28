// Loaded in <head>, before first paint, so the saved theme is applied without a flash.
(function () {
  const KEY = "folio.prefs";

  function apply(p) {
    if (!p) return;
    const root = document.documentElement;
    if (p.preset) root.dataset.theme = p.preset;
    if (p.accent) {
      root.style.setProperty("--accent", p.accent);
      root.style.setProperty("--accent-ink", p.accentInk || "#000000");
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-ink");
    }
  }

  function load() {
    try { return localStorage.getItem(KEY); } catch { return null; }
  }

  function save(json) {
    try { localStorage.setItem(KEY, json); } catch { /* storage blocked: the theme just won't persist */ }
    try { apply(JSON.parse(json)); } catch { /* ignore malformed input */ }
  }

  window.folio = {
    prefs: { load, save },
    dom: {
      focusSelect(el) {
        if (!el) return;
        el.focus();
        el.select();
      },
    },
  };

  try {
    const raw = load();
    if (raw) apply(JSON.parse(raw));
  } catch { /* ignore */ }
})();
