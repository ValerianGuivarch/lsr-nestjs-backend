import assert from "node:assert/strict";
import { DEFAULT_PRIVACY, ROLL_LABELS, normalizePrivacy, rollCategory, preferredMode,
  createRollDialogHandler, registerRollPrivacySettings } from "../scripts/roll-privacy.js";
import { applyTranslationOverrides } from "../scripts/translation-overrides.js";

const actor={type:"character"};
const c=(options=[],type="skill-check",slug="occultism")=>({
  type,options:new Set(options),origin:{actor,statistic:{slug}}
});
const settings={general:"public",perception:"blind",recall:"gm",deception:"self"};
assert.deepEqual(normalizePrivacy(null),DEFAULT_PRIVACY);
assert.equal(preferredMode(c(["action:recall-knowledge"]),{},DEFAULT_PRIVACY),null);
for(const skill of ["occultism","arcana","religion","nature","society","lore-sailing","deception","perception"]){
  const check=c(["action:recall-knowledge:"+skill],"skill-check",skill);
  assert.equal(rollCategory(check,{}),"recall");
  assert.equal(preferredMode(check,{},settings),"gm");
}
for(const action of ["seek","search","sense-motive"]){
  assert.equal(preferredMode(c(["action:"+action],"perception-check","perception"),{},settings),"blind");
}
assert.equal(preferredMode(c([],"perception-check","perception"),{},settings),"blind");
for(const action of ["lie","impersonate","create-a-diversion:words","feint"]){
  assert.equal(preferredMode(c(["action:"+action]),{},settings),"self");
}
assert.equal(preferredMode(c([],"skill-check","deception"),{},settings),"self");
assert.equal(preferredMode(c(["action:sense-direction","secret"],"skill-check","survival"),{},settings),"public");
assert.equal(preferredMode(c(["action:recall-knowledge"]),{},{...settings,recall:"native"}),null);
for(const type of ["attack-roll","saving-throw","flat-check","initiative","damage-roll"]){
  assert.equal(preferredMode(c([],type),{},settings),null);
}
assert.equal(preferredMode({...c(),isReroll:true},{},settings),null);
assert.equal(preferredMode({...c(),origin:{actor:{type:"npc"}}},{},settings),null);
assert.equal(preferredMode({...c(),origin:{actor,token:{hidden:true}}},{},settings),null);
const select={value:"blind",options:Object.keys(ROLL_LABELS).map(value=>({value}))};
const app={context:{...c(["action:recall-knowledge","secret"]),messageMode:"blind"},check:{}};
const html={querySelector:s=>s==='select[name="messageMode"]'?select:null};
const handler=createRollDialogHandler(()=>settings);
handler(app,html);
assert.equal(select.value,"gm");
assert.equal(app.context.messageMode,"gm");
assert.ok(app.context.options.has("secret"));
app.context.messageMode="self";select.value="self";
handler(app,html);
assert.equal(select.value,"self");
assert.equal(app.context.messageMode,"self");

let current=settings,registered,sceneHook,form,renderCount=0;
globalThis.game={user:{isGM:true},settings:{
  register:(m,k,data)=>{registered=data},
  registerMenu:()=>{throw new Error("No duplicate settings menu")},
  get:()=>current,set:async(m,k,v)=>{current=v}
},i18n:{lang:"fr",translations:{}}};
globalThis.Hooks={on:(name,fn)=>{assert.equal(name,"getSceneControlButtons");sceneHook=fn}};
globalThis.CONFIG={PF2E:{skills:{thievery:{label:"Vol"}}}};
globalThis.foundry={appv1:{api:{FormApplication:class{
  static get defaultOptions(){return {}}
  activateListeners(){}
  render(force){assert.equal(force,true);form=this;renderCount++}
}}},utils:{mergeObject:(a,b)=>({...a,...b}),setProperty:(o,path,v)=>{
  const keys=path.split("."); const last=keys.pop();
  for(const key of keys)o=o[key]??={};
  o[last]=v;
}}};
registerRollPrivacySettings();
assert.equal(registered.scope,"world");
const controls={tokens:{tools:{}}};
sceneHook(controls);
const tool=controls.tokens.tools.pf2eValRollPrivacy;
assert.equal(tool.title,"Gestion des jets privés");
assert.equal(tool.button,true);
tool.onChange();const first=form;tool.onChange();
assert.equal(form,first);assert.equal(renderCount,2);
assert.equal(form.getData().categories.length,3);
const children=[{disabled:false},{disabled:false},{disabled:false}];
let onchange;
const general={value:"native",addEventListener:(name,fn)=>{onchange=fn}};
form.activateListeners([{querySelector:()=>general,querySelectorAll:()=>children}]);
assert.ok(children.every(x=>x.disabled));
general.value="public";onchange();assert.ok(children.every(x=>!x.disabled));
await form._updateObject(null,{general:"native",recall:"public"});
assert.equal(current.general,"native");assert.equal(current.recall,"gm");
game.user.isGM=false;await form._updateObject(null,{general:"public"});
assert.equal(current.general,"native");
const playerControls={tokens:{tools:{}}};
sceneHook(playerControls);
assert.equal(playerControls.tokens.tools.pf2eValRollPrivacy,undefined);
tool.onChange();assert.equal(renderCount,2);
applyTranslationOverrides();
assert.deepEqual(game.i18n.translations.CHAT.MODES,ROLL_LABELS);
assert.equal(CONFIG.PF2E.skills.thievery.label,"Larcin");
console.log("Roll privacy: labels, categories, defaults, manual override and GM menu OK");
