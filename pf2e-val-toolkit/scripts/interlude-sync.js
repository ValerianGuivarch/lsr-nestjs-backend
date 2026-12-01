// Foundry V14: player clients ask an active GM to synchronize their PF2e rolls.
// The backend sync key is restricted to GMs and is never broadcast or given to players.
import { pf2MjApiUrl } from "./career-xp/index.js";

const MODULE = "pf2e-val-toolkit";
const CHANNEL = "module." + MODULE;
const PEPIN = "Actor.nfP4ECNY8uzXvtLD";
const CONTACTS = "/relations/foundry/pepin";
const pending = new Map();
const ALLOWED = new Set(["criticalSuccess", "success", "failure", "criticalFailure"]);
let initialized = false;

function firstActiveGM() {
  return game.users?.filter(user => user.active && user.isGM).sort((a,b) => a.id.localeCompare(b.id))[0] ?? null;
}
function requireKey() {
  const key = game.settings.get(MODULE, "discordCharacterChatKey");
  if (!key) throw Error("Clé de synchronisation Foundry non configurée pour le MJ.");
  return key;
}
async function callApi(path, options = {}) {
  const response = await fetch(pf2MjApiUrl() + path, {
    ...options,
    headers: { Accept: "application/json", "Content-Type": "application/json",
      "x-pf2-foundry-sync-key": requireKey(), ...(options.headers || {}) },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(Array.isArray(data.message) ? data.message.join(", ") :
      data.message || "HTTP " + response.status);
  }
  return response.json();
}
function actorForRequest(payload) {
  const actor = game.actors?.get(payload.actorId);
  const user = game.users?.get(payload.userId);
  if (!actor || !user || actor.uuid !== PEPIN || actor.type !== "character" ||
      (!user.isGM && !actor.testUserPermission(user, "OWNER"))) {
    throw Error("Pépin ou propriétaire du personnage invalide.");
  }
  return {actor, user};
}
// Foundry v14 exposes the author as message.author (User), while message.user
// is not consistently a User document. Both client capture and GM verification
// must use the same normalized author ID.
export function interludeAuthorId(message) {
  const author = message?.author ?? message?.user;
  return typeof author === "string" ? author : author?.id ?? null;
}
function checkedOutcome(message) {
  const context = message.flags?.pf2e?.context || {};
  const value = context.outcome ?? context.degreeOfSuccess ?? message.rolls?.[0]?.degreeOfSuccess;
  if (typeof value === "number") return ["criticalFailure","failure","success","criticalSuccess"][value] || null;
  return ALLOWED.has(value) ? value : null;
}
function checkedDC(message) {
  const context = message.flags?.pf2e?.context || {};
  const value = context.dc?.value ?? context.dc;
  return Number.isInteger(Number(value)) ? Number(value) : null;
}
async function handleAsGM(payload) {
  const {actor, user} = actorForRequest(payload);
  if (payload.operation === "catalog") {
    return callApi(CONTACTS);
  }
  if (payload.operation !== "apply") throw Error("Opération inconnue.");
  // A client can receive its chat message slightly before the GM receives it.
  let message;
  for (let tries=0; tries<12; tries++) {
    message = game.messages?.get(payload.messageId);
    if (message) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!message || !message.rolls?.length || interludeAuthorId(message) !== user.id ||
      message.speaker?.actor !== actor.id || !message.isRoll ||
      Math.abs(Date.now() - message.timestamp) > (
        payload.kind === "create" && payload.recovery === true ? 48 * 60 * 60 * 1000 : 15 * 60 * 1000)) {
    throw Error("Jet de Pépin introuvable ou non autorisé.");
  }
  const rollType = message.flags?.pf2e?.context?.type;
  if (rollType && rollType !== "skill-check") throw Error("Le jet doit être un test de compétence.");
  const context = message.flags?.pf2e?.context ?? {};
  if (!context.options?.includes("check:statistic:diplomacy") ||
      context.origin?.actor !== actor.uuid) {
    throw Error("Ce message ne correspond pas à un jet de Diplomatie de Pépin.");
  }
  if (payload.kind === "create" && context.dc?.label !== "Créer un contact") {
    throw Error("Ce jet ne concerne pas la création d'un contact.");
  }
  const outcome = checkedOutcome(message);
  if (!outcome) throw Error("Impossible de vérifier le résultat du jet PF2e.");
  if (payload.kind !== "create" && payload.kind !== "maintain") throw Error("Activité invalide.");
  const catalog = payload.kind === "maintain" ? await callApi(CONTACTS) : [];
  const contact = payload.kind === "maintain"
    ? catalog.find(row => row.id === Number(payload.contactId)) : null;
  const dc = payload.kind === "create" ? Number(payload.difficultyDc) : contact?.difficultyDc;
  if (payload.kind === "maintain" && context.dc?.label !== "Entretenir un contact — " + contact?.name) {
    throw Error("Ce jet ne correspond pas au contact choisi.");
  }
  if (![15,20,25,30].includes(dc) || checkedDC(message) !== dc) {
    throw Error("Le DD du jet ne correspond pas à la difficulté du contact.");
  }
  if (payload.kind === "create" && !["success","criticalSuccess"].includes(outcome)) {
    throw Error("Un contact ne peut être créé qu'après une réussite.");
  }
  return callApi(CONTACTS + "/apply", {
    method: "POST",
    body: JSON.stringify({
      operation: payload.kind, rollId: game.world.id + "." + message.id,
      outcome, difficultyDc: dc,
      contactId: contact?.id, name: payload.name, description: payload.description
    })
  });
}
export function initInterludeSync() {
  if (initialized) return;
  initialized = true;
  game.socket.on(CHANNEL, async payload => {
    if (!payload || payload.topic !== "pepin-interlude") return;
    if (payload.type === "reply") {
      if (payload.userId !== game.user.id) return;
      const operation = pending.get(payload.id);
      if (!operation) return;
      pending.delete(payload.id); clearTimeout(operation.timeout);
      if (payload.error) operation.reject(Error(payload.error));
      else operation.resolve(payload.result);
      return;
    }
    if (payload.type !== "request" || !game.user.isGM ||
        firstActiveGM()?.id !== game.user.id) return;
    let result, error;
    try { result = await handleAsGM(payload); }
    catch (e) { error = e.message || String(e); }
    game.socket.emit(CHANNEL, {
      topic: "pepin-interlude", type: "reply", id: payload.id,
      userId: payload.userId, result, error
    });
  });
}
export async function interludeRequest(actor, operation, extra = {}) {
  if (!actor || actor.uuid !== PEPIN || (!actor.isOwner && !game.user.isGM)) {
    throw Error("Activités réservées à Pépin.");
  }
  const payload = {
    topic: "pepin-interlude", type: "request",
    id: foundry.utils.randomID(), userId: game.user.id, actorId: actor.id, operation, ...extra
  };
  if (game.user.isGM) return handleAsGM(payload);
  if (!firstActiveGM()) throw Error("Le MJ doit être connecté dans Foundry pour synchroniser les contacts.");
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(payload.id);
      reject(Error("Le relais MJ n'a pas répondu. Vérifier le résultat sur le wiki avant de recommencer."));
    }, 20000);
    pending.set(payload.id, {resolve, reject, timeout});
    game.socket.emit(CHANNEL, payload);
  });
}
export function interludeOutcome(message) { return checkedOutcome(message); }
