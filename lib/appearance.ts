export const appearanceKey = "campus-appearance.v1.";
export const appearanceOptions = {
  theme: { system: "System", light: "Light", dark: "Dark" },
  textSize: { default: "Default", small: "Small", large: "Large" },
  motion: { system: "Follow device", reduce: "Reduce motion" },
};
export type Preference = keyof typeof appearanceOptions;

// This static script runs before first paint, including on direct links.
export const appearanceBootstrap = `(() => {
  const options = ${JSON.stringify(appearanceOptions)};
  const prefix = ${JSON.stringify(appearanceKey)};
  function apply() {
    try {
      for (const name of Object.keys(options)) {
        const value = localStorage.getItem(prefix + name);
        if (Object.hasOwn(options[name], value)) document.documentElement.dataset[name] = value;
        else delete document.documentElement.dataset[name];
      }
    } catch {}
  }
  apply();
  window.addEventListener("storage", event => {
    if (event.key === null || event.key.startsWith(prefix)) {
      apply();
      window.dispatchEvent(new Event("appearance-change"));
    }
  });
})();`;
