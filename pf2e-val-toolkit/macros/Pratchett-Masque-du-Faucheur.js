// Macro Script native Foundry V14 — à copier dans une macro réservée au MJ.
// Sélectionner uniquement le jeton de Pratchett dans la scène active.
if (!game.user.isGM) return;
const controlled = canvas.tokens?.controlled ?? [];
if (controlled.length !== 1 || !/pratchett/i.test(controlled[0].actor?.name ?? "")) {
  ui.notifications.warn("Sélectionne uniquement le jeton de Hendrid Pratchett.");
  return;
}
const token = controlled[0].document;
const ns = "pf2e-val-toolkit";
const key = "pratchettOriginalTexture";
const base = "assets/l7r/portraits/pnj/";
const choices = {
  renard: base + "npc-renard.webp",
  elira: base + "npc-elira-valeska.webp",
  sali: base + "npc-sali.webp",
  grandmere: base + "npc-grand-mere-astrologue-eryn.webp"
};
const opts = await foundry.applications.api.DialogV2.wait({
  window: {title: "Pratchett — Faucheur de Réputation"},
  content: '<label>Visage <select name="visage"><option value="renard">Éos — vieux renard (à confirmer)</option><option value="elira">Sashka — Elira Valeska</option><option value="sali">Vaga — Sali</option><option value="grandmere">Eryn — grand-mère astrologue</option><option value="custom">Autre portrait (chemin ci-dessous)</option><option value="restore">Restaurer Pratchett</option></select></label><label>Autre image <input name="custom" placeholder="assets/l7r/portraits/pnj/…"></label><p>Seul le jeton sélectionné change. L’effet mécanique ne concerne que le PJ désigné. Restaurer à la fin de son prochain tour.</p>',
  buttons: [{action:"apply",label:"Appliquer",callback:(_e,b)=>Object.fromEntries(new FormData(b.form))},{action:"cancel",label:"Annuler",callback:()=>null}],
  close:()=>null
});
if (!opts) return;
const original = token.getFlag(ns,key);
if (opts.visage === "restore") {
  if (!original) { ui.notifications.info("Aucun déguisement enregistré."); return; }
  await token.update({"texture.src":original,[`flags.${ns}.${key}`]:null});
  ui.notifications.info("Apparence de Pratchett restaurée.");
  return;
}
const src = opts.visage === "custom" ? String(opts.custom ?? "").trim() : choices[opts.visage];
if (!src || /^(?:https?:|data:|javascript:|\/)/i.test(src) || src.includes("..")) {
  ui.notifications.warn("Indique un chemin d’image local Foundry valide.");
  return;
}
if (!/\.(webp|png|jpe?g|svg|avif)$/i.test(src)) {
  ui.notifications.warn("Choisis une image locale.");
  return;
}
if (!original && !token.texture?.src) {
  ui.notifications.warn("Texture initiale introuvable ; changement annulé.");
  return;
}
await token.update({"texture.src":src,[`flags.${ns}.${key}`]:original ?? token.texture.src});
ui.notifications.info("Apparence modifiée. Restaurer à la fin du tour du PJ concerné.");

