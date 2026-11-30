import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  translatedDedicationCategoryCandidate,
  patchLevelerFrenchDedication,
} from "../scripts/patches/leveler-french-dedication.js";

const root = "/home/valou/services/foundry/data/Data/modules/pf2e-leveler/scripts";
let selectFeats;
if (existsSync(root + "/feats/feat-filter.js")) {
  ({ getFeatsForSelection: selectFeats } = await import("file://" + root + "/feats/feat-filter.js"));
} else {
  selectFeats = (items, category, _actor, level) => items.filter((feat) => {
    const traits = feat.system.traits.value;
    const dedication = feat.system.prerequisites.value.some((entry) => /\bdedication\b/iu.test(entry.value));
    return feat.system.level.value <= level && ((category === "skill"
      && traits.includes("skill") && (!traits.includes("archetype") || dedication))
      || (category === "archetype" && dedication));
  });
}

function feat(id, name, traits, level, prereqs = [], rarity = "common") {
  return {
    id, uuid: `Compendium.pf2e.feats-srd.Item.${id}`, name,
    slug: name.toLowerCase().replace(/\W+/g, "-"),
    type: "feat",
    system: {
      category: traits.includes("skill") ? "skill" : "class",
      traits: { rarity, value: traits },
      level: { value: level },
      prerequisites: { value: prereqs.map((value) => ({ value })) },
    },
  };
}

const solo = feat("solo", "Danseur soliste (Solo Dancer)", ["archetype", "skill"], 4,
  ["Dévouement : Danseur de l'éventail", "expert en Représentation"]);
const twirl = feat("twirl", "Tourbillon (Twirl Through)", ["archetype", "skill"], 4,
  ["dévouement de Danseur de l'éventail"]);
const later = feat("later", "Détournement (Fluttering Misdirection)", ["archetype", "skill"], 6,
  ["Dévouement : Danseur de l'éventail"]);
const english = feat("english", "English archetype feat", ["archetype", "skill"], 4,
  ["Fan Dancer Dedication"]);
const ordinary = feat("regular", "Ordinary skill feat", ["skill"], 2, ["trained in Performance"]);
const unrelated = feat("not-dedication", "Other archetype feat", ["archetype", "skill"], 4,
  ["Expert in Performance"]);
const noSkill = feat("not-skill", "Archetype class feat", ["archetype"], 4,
  ["Dévouement : Danseur de l'éventail"]);
const candidates = [solo, twirl, later, english, ordinary, unrelated, noSkill];

const normalized = translatedDedicationCategoryCandidate(solo);
assert.ok(normalized);
assert.equal(normalized.system.prerequisites.value[0].value, "Dedication : Danseur de l'éventail");
assert.equal(solo.system.prerequisites.value[0].value, "Dévouement : Danseur de l'éventail");
assert.equal(normalized.uuid, solo.uuid);
assert.equal(translatedDedicationCategoryCandidate(english), null);
assert.equal(translatedDedicationCategoryCandidate(unrelated), null);
assert.equal(translatedDedicationCategoryCandidate(noSkill), null);

const stats = { guidance: [], initialized: 0 };
class FakePicker {
  constructor(category = "skill", level = 4) {
    this.category = category;
    this.targetLevel = level;
    this.sortMethod = "LEVEL_DESC";
    this.buildState = {
      feats: new Set(["fan-dancer-dedication"]),
      skills: { performance: 2 },
      class: { slug: "swashbuckler" },
      classSlug: "swashbuckler",
    };
    this.allFeats = [];
    this.freeArchetypeSlot = category === "archetype";
    this.additionalArchetypeFeatLevels = new Map();
    this.standardizedAncestryFeatUuids = new Set();
    this.accessibleStandardizedAncestryFeatUuids = new Set();
  }
  async _initializeFeats() {
    stats.initialized++;
    this.allFeats = selectFeats(candidates, this.category, null, this.targetLevel, {
      buildState: this.buildState,
      additionalArchetypeFeatLevels: this.additionalArchetypeFeatLevels,
    });
    return "native";
  }
  _featsHaveSkillRelevance() { return this.allFeats.some((entry) => entry.system.traits.value.includes("skill")); }
}

const dependencies = {
  loadFeats: async () => candidates,
  getFeatsForSelection: selectFeats,
  annotateGuidance(feats, options) {
    stats.guidance.push({ names: feats.map((f) => f.name), ...options });
    for (const f of feats) f.isDisallowed = f.id === "twirl";
  },
};
assert.equal(patchLevelerFrenchDedication(FakePicker, dependencies), true);
assert.equal(patchLevelerFrenchDedication(FakePicker, dependencies), true);

const skill = new FakePicker("skill", 4);
assert.equal(await skill._initializeFeats(), "native");
const ids = skill.allFeats.map((f) => f.id);
assert.ok(ids.includes("solo"), "French Solo Dancer must appear in skill slot");
assert.ok(ids.includes("twirl"), "other French archetype skill feats must appear");
assert.ok(ids.includes("english"), "native English archetype skill feat must remain");
assert.ok(ids.includes("regular"), "ordinary skill feat must remain");
assert.ok(!ids.includes("later"), "level 6 must not appear at level 4");
assert.ok(!ids.includes("not-dedication"), "an unrelated archetype feat must stay excluded");
assert.ok(!ids.includes("not-skill"), "an archetype class feat must stay excluded");
assert.equal(ids.length, new Set(ids).size, "no duplicates");
assert.ok(stats.guidance.some((entry) => entry.names.some((name) => name.includes("Solo Dancer"))), "restored feats pass through GM guidance");
assert.equal(twirl.isDisallowed, true, "GM content guidance marker must persist");
assert.equal(skill._showSkillFilter, true);

const freeArchetype = new FakePicker("archetype", 4);
await freeArchetype._initializeFeats();
assert.ok(freeArchetype.allFeats.some((entry) => entry.id === "solo"));

const early = new FakePicker("skill", 3);
await early._initializeFeats();
assert.ok(!early.allFeats.some((entry) => entry.id === "solo"));

const classSlot = new FakePicker("class", 4);
await classSlot._initializeFeats();
assert.ok(!classSlot.allFeats.some((entry) => entry.id === "solo"));

assert.equal(solo.system.prerequisites.value[0].value, "Dévouement : Danseur de l'éventail", "no persistent mutation");
console.log("OK — French dedication archetype+skill feats recovered without changing Foundry data or bypassing native filters.");

// Check the independent prerequisite engine (a separate step, never bypassed).
if (existsSync(root + "/prerequisites/prerequisite-checker.js")) {
  globalThis.game = { system: { id: "pf2e" }, i18n: { has: () => false }, settings: { get: () => true } };
  const { checkPrerequisites } = await import("file://" + root + "/prerequisites/prerequisite-checker.js");
  const sourceFeat = {
    ...solo,
    _source: { system: { prerequisites: { value: solo.system.prerequisites.value } } },
  };
  const withOwned = {
    feats: new Set(["fan-dancer-dedication", "d-vouement-danseur-de-l-ventail"]),
    classFeatures: new Set(),
    skills: { performance: 2 },
    classes: [{ slug: "swashbuckler" }],
    class: { slug: "swashbuckler" },
  };
  const result = checkPrerequisites(sourceFeat, withOwned);
  console.log("Translated original prerequisite check =", result.met, result.results);
  const withoutOwned = checkPrerequisites(sourceFeat, { ...withOwned, feats: new Set() });
  assert.equal(withoutOwned.met, false, "no dedication must remain ineligible");
  const withoutRank = checkPrerequisites(sourceFeat, { ...withOwned, skills: { performance: 1 } });
  assert.equal(withoutRank.met, false, "trained Performance must not qualify as expert");
  // A failure here means the separate translated prerequisite parser also
  // needs a narrowly-scoped fix; do not make an invalid feat selectable.
  assert.equal(result.met, true, "owned French dedication should match");
}
