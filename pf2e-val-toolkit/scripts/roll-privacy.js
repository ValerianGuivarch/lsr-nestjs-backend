const MODULE_ID = "pf2e-val-toolkit";
const SETTING = "rollPrivacy";
export const ROLL_LABELS = Object.freeze({
  public: "Public",
  gm: "Joueur + MJ",
  blind: "MJ uniquement",
  self: "Moi uniquement",
  ic: "Public (personnage)"
});
export const DEFAULT_PRIVACY = Object.freeze({
  general: "native", perception: "public", recall: "public", deception: "public"
});
const CATEGORIES = {
  perception: "Perception générale — chercher, deviner les intentions, etc.",
  recall: "Se souvenir — toutes les compétences et connaissances",
  deception: "Duperie — mentir, se faire passer pour, diversion, feinte, etc."
};
const MODES = { native: "Défaut PF2e", ...ROLL_LABELS };

export function normalizePrivacy(value) {
  const result = { ...DEFAULT_PRIVACY };
  if (value?.general === "public") result.general = "public";
  for (const key of Object.keys(CATEGORIES)) {
    if (Object.hasOwn(MODES, value?.[key])) result[key] = value[key];
  }
  return result;
}

export function rollCategory(context, check) {
  const options = new Set(context?.options ?? []);
  const hasAction = (...slugs) => [...options].some(option =>
    typeof option === "string" && slugs.some(slug =>
      option === "action:" + slug || option.startsWith("action:" + slug + ":")
      || option === "self:action:slug:" + slug));
  const statistics = new Set([
    context?.origin?.statistic?.slug, check?.slug,
    ...Array.from(context?.domains ?? []),
    ...[...options].filter(o => typeof o === "string" && o.startsWith("check:statistic:")).map(o => o.split(":").at(-1))
  ]);
  if (hasAction("recall-knowledge")) return "recall";
  if (context?.type === "perception-check" || statistics.has("perception") ||
      hasAction("seek", "search", "sense-motive")) return "perception";
  if (statistics.has("deception") ||
      hasAction("lie", "impersonate", "create-a-diversion", "feint")) return "deception";
  return null;
}

export function preferredMode(context, check, value) {
  const settings = normalizePrivacy(value);
  // Only skill and perception checks: no attack, damage, initiative, saves,
  // flat checks, rerolls or hidden GM-only creature rolls.
  if (settings.general !== "public" || context?.isReroll ||
      !["skill-check", "perception-check"].includes(context?.type)) return null;
  const actor = context.origin?.actor ?? context.actor;
  if (actor?.type !== "character") return null;
  if (context.origin?.token?.hidden || context.token?.hidden) return null;
  const category = rollCategory(context, check);
  const mode = category ? settings[category] : "public";
  return mode === "native" ? null : mode;
}

/** One-time default on the native PF2e dialog, after the system has applied
 * its Secret trait. Do not remove the trait, alter mechanics, or reapply the
 * default when a modifier is toggled or a manual choice has been made. */
export function createRollDialogHandler(readSettings) {
  const seen = new WeakSet();
  return (app, html) => {
    if (!app?.context || seen.has(app)) return;
    const root = html?.[0] ?? html;
    const select = root?.querySelector?.('select[name="messageMode"]');
    if (!select) return;
    seen.add(app);
    const mode = preferredMode(app.context, app.check, readSettings());
    if (!mode || !Array.from(select.options).some(option => option.value === mode)) return;
    app.context.messageMode = mode;
    select.value = mode;
  };
}

export function registerRollPrivacySettings() {
  game.settings.register(MODULE_ID, SETTING, {
    name: "Gestion des jets privés",
    scope: "world", config: false, type: Object,
    default: { ...DEFAULT_PRIVACY }
  });
  const FormApplication = foundry.appv1.api.FormApplication;
  class RollPrivacyConfig extends FormApplication {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, {
        id: "pf2e-val-roll-privacy", title: "Gestion des jets privés",
        template: "modules/pf2e-val-toolkit/templates/roll-privacy.hbs",
        width: 560, height: "auto", closeOnSubmit: true
      });
    }
    getData() {
      const current = normalizePrivacy(game.settings.get(MODULE_ID, SETTING));
      return {
        general: current.general,
        generalChoices: { native: "Défaut PF2e", public: "Public" },
        modes: MODES,
        categories: Object.entries(CATEGORIES).map(([key, label]) => ({
          key, label, value: current[key]
        }))
      };
    }
    activateListeners(html) {
      super.activateListeners(html);
      const root = html[0] ?? html;
      const general = root.querySelector('[name="general"]');
      const update = () => {
        for (const select of root.querySelectorAll("[data-privacy-exception]")) {
          select.disabled = general.value !== "public";
        }
      };
      general.addEventListener("change", update);
      update();
    }
    async _updateObject(_event, formData) {
      if (!game.user.isGM) return;
      const current = normalizePrivacy(game.settings.get(MODULE_ID, SETTING));
      const next = normalizePrivacy({ ...current, general: formData.general,
        ...(formData.general === "public" ? formData : {}) });
      await game.settings.set(MODULE_ID, SETTING, next);
    }
  }
  // Registered during init, before the existing MJ toolbar collects tools.
  // Keep the world setting and the same form; no second settings menu.
  let config;
  Hooks.on("getSceneControlButtons", controls => {
    if (!game.user?.isGM || !controls.tokens?.tools) return;
    controls.tokens.tools.pf2eValRollPrivacy = {
      name: "pf2eValRollPrivacy",
      title: "Gestion des jets privés",
      icon: "fa-solid fa-eye-slash",
      order: Object.keys(controls.tokens.tools).length,
      button: true,
      visible: true,
      onChange: () => {
        if (!game.user?.isGM) return;
        config ??= new RollPrivacyConfig();
        config.render(true);
      }
    };
  });
}

export function initRollPrivacy() {
  Hooks.on("renderCheckModifiersDialog", createRollDialogHandler(
    () => game.settings.get(MODULE_ID, SETTING)
  ));
}
