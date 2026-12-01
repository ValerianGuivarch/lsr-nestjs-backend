// Activities in Foundry. Existing wiki content remains the source of truth.
import { interludeRequest, interludeOutcome, interludeAuthorId } from "./interlude-sync.js";

const MODULE = "pf2e-val-toolkit";
const RECOVERY_MAX_AGE_MS = 48 * 60 * 60 * 1000;
const LABELS = {
  create: "Créer un contact",
  maintain: "Entretenir un contact",
  community: "Rendre service à une communauté"
};
const DIFFICULTIES = {15:"Courant",20:"Spécialisé",25:"Difficile",30:"Très fermé"};
const DESCRIPTION = {
  create: "Diplomatie — Recueillir des informations. Réussite : contact à +1. Réussite critique : également la possibilité de l'entretenir immédiatement.",
  maintain: "Diplomatie. Réussite critique +2 ; réussite +1 ; échec 0 ; échec critique −1.",
  community: "Service à une faction. Le MJ valide la nature du service et les points de réputation personnelle attribués."
};
function escape(v) { return foundry.utils.escapeHTML(String(v ?? "")); }
function isHobnobber(actor) {
  return actor?.type === "character" && actor.items?.some(item =>
    item.slug === "hobnobber" || item.system?.slug === "hobnobber" ||
    /^(animal social|hobnobber)$/i.test(item.name || "")
  );
}
function optionsForDc(selected=15) {
  return Object.entries(DIFFICULTIES).map(([value,name]) =>
    '<option value="' + value + '"' + (Number(value) === selected ? " selected" : "") +
    '>' + name + " (DD " + value + ")</option>"
  ).join("");
}
function countField() {
  return '<label>Nombre de jets <select name="count">' +
    [1,2,3,4].map(value => '<option value="' + value + '">' + value + "</option>").join("") +
    '</select></label><p class="hint">Chaque jet représente une activité d’intermède. Respecter le nombre convenu avec le MJ.</p>';
}
async function dialog(title, content, collect) {
  return foundry.applications.api.DialogV2.wait({
    window: {title},
    content: '<div class="pf2e-val-interlude-form">' + content + "</div>",
    rejectClose: false,
    buttons: [
      {action:"cancel",label:"Annuler"},
      {action:"roll",label:"Lancer le test",default:true,
        callback:(_event,button) => collect(button.form.elements)}
    ]
  });
}
async function rollAndCapture(actor, skill, dc, title) {
  const statistic = actor.getStatistic?.(skill);
  if (!statistic?.roll) throw Error("Compétence introuvable : " + skill);
  const before = new Set((game.messages?.contents || []).map(m => m.id));
  await statistic.roll({dc:{value:dc,label:title},skipDialog:true,rollMode:"publicroll"});
  for (let attempt=0; attempt<50; attempt++) {
    const message = [...(game.messages?.contents || [])].reverse().find(m =>
      !before.has(m.id) && m.speaker?.actor === actor.id && interludeAuthorId(m) === game.user.id &&
      m.rolls?.length > 0);
    if (message) return message;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error("Jet effectué, mais son message n'a pas été retrouvé. Vérifier le chat avant de recommencer.");
}
async function showCreateConfirmation(actor, message, choices, outcome) {
  const label = outcome === "criticalSuccess" ?
    "Réussite critique — créer le contact à +1. Vous pourrez ensuite l'entretenir immédiatement." :
    "Réussite — créer le contact à +1.";
  const confirmation = await foundry.applications.api.DialogV2.wait({
    window:{title:"Contact trouvé — " + choices.name},
    content:'<p>' + escape(label) + '</p><p>Le contact sera inscrit dans le carnet wiki de Pépin.</p>',
    rejectClose:false,
    buttons:[
      {action:"cancel",label:"Ne pas créer"},
      {action:"create",label:"Créer le contact",default:true,callback:()=>true}
    ]
  });
  if (!confirmation) return;
  const result = await interludeRequest(actor,"apply",{
    kind:"create", recovery:choices.recovery === true,
    messageId:message.id, name:choices.name,
    description:choices.description, difficultyDc:choices.dc
  });
  if (result.applied || result.contactId) {
    try { await message.setFlag?.(MODULE, "pepinContactApplied", true); }
    catch (error) { console.warn("PF2e Val Toolkit | contact synchronisé, marqueur du chat non enregistré", error); }
  }
  ui.notifications.info(result.applied ? choices.name + " ajouté au carnet (+1)." :
    "Ce jet a déjà été enregistré dans le carnet.");
}
function recoverableContactRoll(actor) {
  return [...(game.messages?.contents ?? [])].reverse().find(message => {
    const context = message.flags?.pf2e?.context ?? {};
    return message.isRoll && message.rolls?.length > 0 &&
      message.speaker?.actor === actor.id &&
      interludeAuthorId(message) === game.user.id &&
      context.type === "skill-check" &&
      context.dc?.label === "Créer un contact" &&
      context.origin?.actor === actor.uuid &&
      context.options?.includes("check:statistic:diplomacy") &&
      DIFFICULTIES[Number(context.dc.value)] &&
      ["success", "criticalSuccess"].includes(interludeOutcome(message)) &&
      !message.flags?.[MODULE]?.pepinContactApplied &&
      Number.isFinite(message.timestamp) &&
      Date.now() >= message.timestamp && Date.now() - message.timestamp < RECOVERY_MAX_AGE_MS;
  }) ?? null;
}
async function chooseRecovery(message) {
  const dc = message.flags.pf2e.context.dc.value;
  return foundry.applications.api.DialogV2.wait({
    window:{title:"Reprendre la création de contact"},
    content:'<p>Un précédent test de création a réussi (DD ' + escape(dc) +
      '). Aucun contact n’a été confirmé depuis cet écran. Voulez-vous réutiliser ce jet sans relancer les dés ?</p>',
    rejectClose:false,
    buttons:[
      {action:"cancel",label:"Annuler"},
      {action:"new",label:"Nouveau jet",callback:()=>"new"},
      {action:"recover",label:"Reprendre ce jet",default:true,callback:()=>"recover"}
    ]
  });
}
async function createContact(actor) {
  // Check the GM relay before making a roll that cannot be recorded.
  await interludeRequest(actor,"catalog");
  const previous = recoverableContactRoll(actor);
  const recoveryChoice = previous ? await chooseRecovery(previous) : "new";
  if (!recoveryChoice || recoveryChoice === "cancel") return;
  const recovering = recoveryChoice === "recover";
  const existingDc = recovering ? Number(previous.flags.pf2e.context.dc.value) : null;
  const form = '<p>' + escape(DESCRIPTION.create) + '</p>' +
    '<label>Nom du contact <input name="name" maxlength="120" required placeholder="Capitaine Bob"></label>' +
    '<label>Description courte <textarea name="description" maxlength="500" rows="3"></textarea></label>' +
    (recovering
      ? '<label>Difficulté du jet conservé <select name="dc"><option value="' + existingDc +
        '">' + DIFFICULTIES[existingDc] + ' (DD ' + existingDc + ')</option></select></label>'
      : '<label>Difficulté du milieu <select name="dc">' + optionsForDc() + '</select></label>');
  const choices = await dialog(LABELS.create + " — " + actor.name,form,els=>({
    name:els.namedItem("name")?.value?.trim() || "",
    description:els.namedItem("description")?.value?.trim() || "",
    dc:Number(els.namedItem("dc")?.value),
    recovery:recovering
  }));
  if (!choices) return;
  if (!choices.name || choices.name.length > 120 || choices.description.length > 500 ||
      !DIFFICULTIES[choices.dc]) throw Error("Nom, description ou difficulté invalide.");
  const message = recovering ? previous : await rollAndCapture(actor,"diplomacy",choices.dc,LABELS.create);
  const outcome = interludeOutcome(message);
  if (!outcome) throw Error("Résultat PF2e non disponible. Contact non créé.");
  if (!["success","criticalSuccess"].includes(outcome)) {
    ui.notifications.warn("Le test n'a pas réussi : aucun contact créé."); return;
  }
  await showCreateConfirmation(actor,message,choices,outcome);
}
async function maintainContact(actor) {
  const contacts = await interludeRequest(actor,"catalog");
  const usable = contacts.filter(c => DIFFICULTIES[c.difficultyDc]);
  if (!usable.length) throw Error("Aucun contact avec DD renseigné. Le MJ peut compléter les anciens contacts depuis le wiki.");
  const options = usable.map(c => '<option value="' + c.id + '">' +
    escape(c.name) + " — " + DIFFICULTIES[c.difficultyDc] + " (DD " +
    c.difficultyDc + ")</option>").join("");
  const form = '<p>' + escape(DESCRIPTION.maintain) + '</p>' +
    '<label>Contact <select name="contact">' + options + '</select></label>' + countField();
  const choice = await dialog(LABELS.maintain + " — " + actor.name,form,els=>({
    contactId:Number(els.namedItem("contact")?.value),
    count:Number(els.namedItem("count")?.value)
  }));
  if (!choice) return;
  const contact = usable.find(c => c.id === choice.contactId);
  if (!contact || !Number.isInteger(choice.count) || choice.count<1 || choice.count>4) throw Error("Contact ou nombre de jets invalide.");
  for (let i=0;i<choice.count;i++) {
    const message = await rollAndCapture(actor,"diplomacy",contact.difficultyDc,
      LABELS.maintain + " — " + contact.name);
    const result = await interludeRequest(actor,"apply",{
      kind:"maintain", messageId:message.id, contactId:contact.id,
      difficultyDc:contact.difficultyDc
    });
    ui.notifications.info(contact.name + " : score " + (result.score>0?"+":"") + result.score +
      " (" + (i+1) + "/" + choice.count + ").");
  }
}
async function communityService(actor) {
  const response = await fetch("https://l7r.fr/apil7r/pf2-mj/reputations/visible",{
    signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw Error("Référentiel de factions indisponible.");
  const factions = await response.json();
  const choices = factions.filter(f=>DIFFICULTIES[f.difficultyDc]);
  if (!choices.length) throw Error("Aucune faction publique disponible.");
  const options = choices.map(c => '<option value="' + c.id + '">' +
    escape(c.group + " — " + c.name) + " — " + DIFFICULTIES[c.difficultyDc] +
    " (DD " + c.difficultyDc + ")</option>").join("");
  const skills = ["diplomacy","nature","survival","society","medicine","athletics",
    "crafting","religion","occultism","arcana"].filter(id=>actor.getStatistic?.(id));
  const skillOptions = skills.map(id=>'<option value="' + escape(id) + '">' +
    escape(actor.getStatistic(id).label) + "</option>").join("");
  const form = '<p>' + escape(DESCRIPTION.community) + '</p>' +
    '<label>Faction <select name="faction">' + options + '</select></label>' +
    '<label>Service rendu <textarea name="service" maxlength="500" required rows="2"></textarea></label>' +
    '<label>Compétence employée <select name="skill">' + skillOptions + '</select></label>' + countField();
  const chosen = await dialog(LABELS.community + " — " + actor.name,form,els=>({
    factionId:Number(els.namedItem("faction")?.value),
    service:els.namedItem("service")?.value?.trim() || "",
    skill:els.namedItem("skill")?.value,
    count:Number(els.namedItem("count")?.value)
  }));
  if (!chosen) return;
  const faction = choices.find(f=>f.id===chosen.factionId);
  if (!faction || !chosen.service || chosen.service.length>500 ||
      !skills.includes(chosen.skill) || !Number.isInteger(chosen.count) ||
      chosen.count<1 || chosen.count>4) throw Error("Service ou faction invalide.");
  await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor}),content:
    "<p><strong>Intermède — " + escape(LABELS.community) + "</strong></p>" +
    "<p>Faction : " + escape(faction.name) + " (" + DIFFICULTIES[faction.difficultyDc] +
    " — DD " + faction.difficultyDc + ")</p><p>Service : " + escape(chosen.service) +
    "</p><p>La réputation personnelle sera attribuée par le MJ selon le service réellement rendu.</p>"});
  for (let i=0;i<chosen.count;i++) {
    await rollAndCapture(actor,chosen.skill,faction.difficultyDc,LABELS.community + " — " + faction.name);
  }
}
export async function openInterludeActivity(actor,kind) {
  if (!actor || (!actor.isOwner && !game.user.isGM)) {
    ui.notifications.warn("Vous ne pouvez pas lancer cette activité avec ce personnage.");
    return;
  }
  if (kind === "horoscope") {
    if (actor.type !== "character") return;
    return actor.getStatistic?.("occultism")?.roll({skipDialog:true});
  }
  if (!LABELS[kind]) return;
  if (kind !== "community" && !isHobnobber(actor)) {
    ui.notifications.warn("Le don Animal social est nécessaire pour cette activité.");
    return;
  }
  try {
    if (kind==="create") return await createContact(actor);
    if (kind==="maintain") return await maintainContact(actor);
    return await communityService(actor);
  } catch (error) {
    console.error("PF2e Val Toolkit | Intermède",error);
    ui.notifications.error("Intermède : " + error.message);
  }
}
// Old HUD customization is intentionally disabled: use native Extras macros.
export function decorateInterludeExtras() {}
