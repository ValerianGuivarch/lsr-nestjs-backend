const LEVELER_ID = "pf2e-leveler";
const SUPPORTED_VERSION = "3.7.9";

// PF2e stores "skill" and "archetype" as stable trait slugs. In the 3.7.9
// Leveler category filter, however, archetype skill feats are recognized by
// looking for the literal English word "Dedication" in their prerequisites.
// French translation modules replace it with "Dévouement" (e.g. Solo Dancer).
const FRENCH_DEDICATION = /\bd[eé]vouement\b/iu;

function identity(feat) {
  return String(feat?.uuid ?? feat?.sourceId ?? feat?.flags?.core?.sourceId
    ?? (feat?.sourcePack && feat?.id ? `Compendium.${feat.sourcePack}.Item.${feat.id}` : "")
    ?? "");
}

/**
 * Return a temporary, plain candidate for Leveler's *own* category selector.
 * Only archetype+skill feats having a French dedication prerequisite qualify.
 * We keep the original document unchanged for prerequisite checks and display.
 */
export function translatedDedicationCategoryCandidate(feat) {
  const traits = (feat?.system?.traits?.value ?? []).map((trait) => String(trait).toLowerCase());
  if (!traits.includes("skill") || !traits.includes("archetype")) return null;
  const entries = feat?.system?.prerequisites?.value;
  if (!Array.isArray(entries)) return null;
  let changed = false;
  const translated = entries.map((entry) => {
    if (typeof entry?.value !== "string" || !FRENCH_DEDICATION.test(entry.value)) return entry;
    changed = true;
    return { ...entry, value: entry.value.replace(FRENCH_DEDICATION, "Dedication") };
  });
  if (!changed) return null;
  const rawSystem = feat.system?.toObject?.() ?? feat.system;
  return {
    ...feat,
    id: feat.id,
    uuid: feat.uuid,
    name: feat.name,
    slug: feat.slug ?? feat.system?.slug ?? null,
    system: {
      ...rawSystem,
      prerequisites: { ...rawSystem.prerequisites, value: translated },
    },
    __pf2ValOriginal: feat,
  };
}

/**
 * Restore only candidates excluded by Leveler's English-only classification.
 * All other Leveler category/level/dedication filters run unchanged. Its normal
 * post-selection filters (rarity, player access, feat types, prerequisites, etc.)
 * also run on the original documents, not on our category-only candidates.
 */
export function patchLevelerFrenchDedication(FeatPicker, { loadFeats, getFeatsForSelection, annotateGuidance }) {
  const prototype = FeatPicker?.prototype;
  if (!prototype || typeof prototype._initializeFeats !== "function"
    || typeof loadFeats !== "function" || typeof getFeatsForSelection !== "function"
    || typeof annotateGuidance !== "function") return false;
  if (prototype._initializeFeats.__pf2ValFrenchDedicationPatch) return true;

  const originalInitialize = prototype._initializeFeats;
  async function patchedInitialize(...args) {
    const originalResult = await originalInitialize.apply(this, args);
    if (!["skill", "archetype"].includes(this.category)) return originalResult;

    try {
      const documents = await loadFeats();
      const candidates = documents.map(translatedDedicationCategoryCandidate).filter(Boolean);
      if (candidates.length === 0) return originalResult;

      const accepted = getFeatsForSelection(candidates, this.category, this.actor, this.targetLevel, {
        sortMethod: this.sortMethod,
        buildState: this.buildState,
        additionalArchetypeFeatLevels: this.additionalArchetypeFeatLevels,
        ignoreDedicationLock: this._ignoreDedicationLock,
        standardizedAncestryFeatUuids: this.standardizedAncestryFeatUuids,
        accessibleStandardizedAncestryFeatUuids: this.accessibleStandardizedAncestryFeatUuids,
      });
      const existing = new Set((this.allFeats ?? []).map((feat) => identity(feat) || `name:${feat.name}`));
      const recovered = [];
      for (const candidate of accepted) {
        const feat = candidate.__pf2ValOriginal;
        if (!feat) continue;
        const key = identity(feat) || `name:${feat.name}`;
        if (existing.has(key)) continue;
        existing.add(key);
        recovered.push(feat);
      }
      if (recovered.length === 0) return originalResult;

      // Preserve Leveler's normal GM content guidance and disallowed policy.
      annotateGuidance(recovered, {
        freeArchetype: this.freeArchetypeSlot,
        ignoreCategoryDefaultDisallowed: false,
      });
      this.allFeats.push(...recovered);
      if (typeof this._featsHaveSkillRelevance === "function") {
        this._showSkillFilter = this._featsHaveSkillRelevance();
      }
    } catch (error) {
      // The unpatched Leveler picker must continue working if the bridge fails.
      console.warn("PF2e Val Toolkit | Catégorie de don de compétence d'archétype non restaurée :", error);
    }
    return originalResult;
  }
  patchedInitialize.__pf2ValFrenchDedicationPatch = true;
  prototype._initializeFeats = patchedInitialize;
  return true;
}

async function installPatch() {
  const leveler = game.modules.get(LEVELER_ID);
  if (!leveler?.active) return { installed: false, reason: "inactive" };
  if (leveler.version !== SUPPORTED_VERSION) {
    console.info(`PF2e Val Toolkit | Correctif « Dévouement » non appliqué à Leveler ${leveler.version} (version non vérifiée).`);
    return { installed: false, reason: "unsupported-version" };
  }

  const root = new URL("../../../pf2e-leveler/scripts/", import.meta.url);
  const [{ FeatPicker }, { loadFeats }, { getFeatsForSelection }, { annotateGuidance }] = await Promise.all([
    import(new URL("ui/feat-picker.js", root).href),
    import(new URL("feats/feat-cache.js", root).href),
    import(new URL("feats/feat-filter.js", root).href),
    import(new URL("access/content-guidance.js", root).href),
  ]);
  if (!patchLevelerFrenchDedication(FeatPicker, { loadFeats, getFeatsForSelection, annotateGuidance })) {
    throw new Error("PF2e Leveler : API du sélecteur incompatible.");
  }
  return { installed: true };
}

export const levelerFrenchDedicationPatch = {
  id: "leveler-french-dedication-skill-feats",
  label: "PF2e Leveler 3.7.9 : dons d'archétype-compétence traduits",
  enabled: true,
  init() {
    const ready = installPatch()
      .then((result) => {
        if (result.installed) console.info("PF2e Val Toolkit | Dons d'archétype-compétence français accessibles dans Leveler.");
        return result;
      })
      .catch((error) => {
        console.error("PF2e Val Toolkit | Correctif « Dévouement » indisponible :", error);
        return { installed: false, reason: "error" };
      });
    return { ready };
  },
};
