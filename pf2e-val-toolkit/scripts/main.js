import {registerCooperativeTrials,initCooperativeTrials} from "./cooperative-trials/index.js";
import { initDiscordCharacterChat, registerDiscordCharacterChatSettings } from "./discord-character-chat.js";
import { initScenarioImporter } from "./scenario-importer/index.js";
import { initReferenceIndexExporter } from "./reference-index/index.js";
import { initCombatMovement } from "./combat-movement/index.js";
import { initQuickCombatScene } from "./quick-combat-scene/index.js";
import { initActiveParty, registerActivePartySettings } from "./active-party.js";
import { initCreatureIndex } from "./improvisation/creature-index.js";
import { initEncounterBuilder } from "./improvisation/encounter-builder.js";
import { initQuickNpc } from "./improvisation/quick-npc.js";
import { initPatches } from "./patches/index.js";
import { initGeneralActionsBrowser } from "./actions-browser/index.js";
import { registerRollPrivacySettings, initRollPrivacy } from "./roll-privacy.js";
import { applyTranslationOverrides } from "./translation-overrides.js";
import {
  initPortraitTokenSync,
  registerPortraitTokenSyncSettings
} from "./portrait-token-sync.js";
import {
  registerGuidedActionSettings
} from "./actions-browser/action-settings.js";
import {
  initCareerXp,
  registerCareerXpSettings
} from "./career-xp/index.js";
import {
  initTokenNaming,
  registerTokenNamingSettings
} from "./token-naming.js";
import {
  initPf2eHudIntegration,
  registerPf2eHudIntegrationSettings
} from "./pf2e-hud-integration.js";
import { openInterludeActivity } from "./interlude-actions.js";
import { initInterludeSync } from "./interlude-sync.js";
import { initQuickEffects } from "./quick-effects/index.js";
import { initTargetContext } from "./target-context/index.js";
import { initPrivateRollCharacterNames } from "./private-roll-names.js";
import { initPortraitChatShare } from "./portrait-chat-share.js";
import { initPortraitRemoveBackground } from "./portrait-remove-background.js";
import { registerLodgeStashSettings, initLodgeStashes } from "./lodge-stashes.js";
import { initEarnIncomeCoins } from "./earn-income/index.js";
import { initPlayerLevelSync } from "./player-level-sync.js";
import { initSessionCoinAwards, syncSessionCoins } from "./session-coin-awards.js";
import { initFoundryItemEdits, syncFoundryItemEdits } from "./foundry-item-edits.js";
import { initOutcomeEffects } from "./outcome-effects/index.js";

import { initFamiliarSelector } from "./familiar-selector.js";
import { initMJSceneControls } from "./mj-scene-controls.js";
import { registerAVControlSettings, initAVControl } from "./livekit-mj-controls.js";
import { migrateSashkaFamiliarFeat } from "./familiar-sashka-migration.js";
import { registerOneTimeMapCleanup, startOneTimeMapCleanup } from "./map-maintenance-once.js";

Hooks.once("init", () => {
  console.log("PF2e Val Toolkit | Initialisation");
  applyTranslationOverrides();
  registerGuidedActionSettings();
  registerRollPrivacySettings();
  registerCareerXpSettings();
  registerActivePartySettings();
  registerTokenNamingSettings();
  registerPf2eHudIntegrationSettings();
  registerPortraitTokenSyncSettings();
  registerDiscordCharacterChatSettings();
  registerAVControlSettings();
  registerOneTimeMapCleanup();
  registerLodgeStashSettings();

  // Scene-control hooks must be registered during init, before Foundry builds
  // the left-hand scene controls for the first time.
  initActiveParty();
  initCreatureIndex();
  initEncounterBuilder();
  initQuickNpc();
  // Register last: collect the four toolkit buttons into a separate MJ category.
  registerCooperativeTrials();
  initMJSceneControls();
});

Hooks.once("ready", () => {
  console.log("PF2e Val Toolkit | Ready");

  // PF2e rebuilds part of CONFIG after init. Reapply the terminology override
  // here so native character-sheet pages (including Maîtrises) also use Larcin.
  applyTranslationOverrides();

  initCooperativeTrials();
  initFamiliarSelector();
  initAVControl();
  initCombatMovement();
  initQuickCombatScene();
  initPatches();
  initQuickEffects();
  initOutcomeEffects();
  initEarnIncomeCoins();
  initPrivateRollCharacterNames();
  initRollPrivacy();
  initPortraitChatShare();
  initPortraitRemoveBackground();
  initLodgeStashes();
  initInterludeSync();
  initTargetContext();
  initGeneralActionsBrowser();
  const startupXpReconciliation = initCareerXp();
  initTokenNaming();
  // Supported integration: a world macro may call this function. We no
  // longer append action buttons inside PF2e HUD's own ApplicationV2 DOM.
  const toolkit = game.modules.get("pf2e-val-toolkit");
  if (toolkit) toolkit.api = { ...(toolkit.api ?? {}), openInterludeActivity };
  initPf2eHudIntegration();
  initPortraitTokenSync();

  if (!game.user.isGM) return;

  // Mémoriser les deux niveaux dans l'API après recalcul de l'XPC,
  // sans nécessiter une session Foundry active au moment de /recap-pjs.
  initPlayerLevelSync(startupXpReconciliation);
  initSessionCoinAwards();
  initFoundryItemEdits();
  if (toolkit) toolkit.api = { ...toolkit.api, syncSessionCoins, syncFoundryItemEdits };

  void migrateSashkaFamiliarFeat();
  initDiscordCharacterChat();
  initScenarioImporter();
  initReferenceIndexExporter();
  startOneTimeMapCleanup(); // temporary maintenance scoped to test-pf2

  ui.notifications.info("PF2e Val Toolkit chargé.");
});
