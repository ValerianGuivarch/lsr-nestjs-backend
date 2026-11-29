import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const syncText = (await readFile(new URL("../scripts/interlude-sync.js", import.meta.url), "utf8"))
  .replace('import { pf2MjApiUrl } from "./career-xp/index.js";',
    'const pf2MjApiUrl = () => "https://example.test/api/pf2-mj";');
const syncURL = "data:text/javascript;charset=utf-8," + encodeURIComponent(syncText);
const sync = await import(syncURL);
const actionsText = (await readFile(new URL("../scripts/interlude-actions.js", import.meta.url), "utf8"))
  .replace('from "./interlude-sync.js";', 'from "' + syncURL + '";');
const actions = await import("data:text/javascript;charset=utf-8," + encodeURIComponent(actionsText));

const messages = [];
// Avoid dumping entire data-URL module source for expected negative cases.
const oldConsoleError=console.error;console.error=()=>{};
const notifications = {info:[],warn:[],error:[]};
const formResults = [];
const outcomeQueue = [];
const recordedRolls = [];
const requests = [];
const records = [];
const usedRolls = new Map();
const actor = {
  id:"nfP4ECNY8uzXvtLD",uuid:"Actor.nfP4ECNY8uzXvtLD",name:"Pépin",type:"character",
  isOwner:true,items:[{slug:"hobnobber"}],
  testUserPermission:()=>true,
  getStatistic: id => ["diplomacy","nature","occultism"].includes(id) ? {
    label:id,
    roll:async config => {
      recordedRolls.push({id,config});
      if (id==="occultism") return {};
      const outcome=outcomeQueue.shift() || "success";
      const message={
        id:"msg" + String(recordedRolls.length).padStart(6,"0"),
        speaker:{actor:actor.id},user:{id:"gm"},timestamp:Date.now(),
        rolls:[{total:23}],isRoll:true,
        flags:{pf2e:{context:{dc:config.dc,outcome}}}
      };
      messages.push(message);
      return message;
    }
  }:null
};
globalThis.game={
  user:{id:"gm",isGM:true,character:actor},
  world:{id:"testpf2"},
  users:{
    get:id=>id==="gm"?{id:"gm",active:true,isGM:true}:null,
    filter:fn=>[{id:"gm",active:true,isGM:true}].filter(fn)
  },
  actors:{get:id=>id===actor.id?actor:null},
  messages:{contents:messages,get:id=>messages.find(m=>m.id===id)},
  socket:{on:()=>{},emit:()=>{}},
  settings:{get:()=> "testsecret"}
};
globalThis.ui={notifications:{
  info:m=>notifications.info.push(m),
  warn:m=>notifications.warn.push(m),
  error:m=>notifications.error.push(m)
}};
globalThis.foundry={
  utils:{randomID:()=> "req" + recordedRolls.length,escapeHTML:s=>String(s)
    .replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;")},
  applications:{api:{DialogV2:{wait:async cfg=>{
    assert.ok(!cfg.content.includes("<form"), "V14: no nested <form>");
    if (cfg.buttons.some(b=>b.action==="create")) return true;
    return formResults.shift();
  }}}}
};
globalThis.ChatMessage={getSpeaker:()=>({actor:actor.id}),create:async m=>{requests.push(m);return m;}};
globalThis.fetch=async (url,options={})=>{
  if (url.includes("reputations/visible"))
    return {ok:true,json:async()=>[{id:3,name:"Club du Bunyip",group:"Pointesable",difficultyDc:20}]};
  if (url.endsWith("/relations/foundry/pepin"))
    return {ok:true,json:async()=>records.map(r=>({...r}))};
  if (url.endsWith("/relations/foundry/pepin/apply")) {
    const payload=JSON.parse(options.body);
    if (usedRolls.has(payload.rollId)) return {ok:true,json:async()=>({applied:false,...usedRolls.get(payload.rollId)})};
    let contactId,score;
    if(payload.operation==="create"){
      const entry={id:records.length+1,name:payload.name,description:payload.description,
        difficultyDc:payload.difficultyDc,score:1};
      records.push(entry);contactId=entry.id;score=1;
    } else {
      const entry=records.find(r=>r.id===payload.contactId);
      const delta={criticalSuccess:2,success:1,failure:0,criticalFailure:-1}[payload.outcome];
      entry.score+=delta;contactId=entry.id;score=entry.score;
    }
    usedRolls.set(payload.rollId,{contactId,score});
    return {ok:true,json:async()=>({applied:true,contactId,score})};
  }
  throw Error("unexpected URL: " + url);
};
sync.initInterludeSync();

// A successful contact check offers the confirmation button and persists only once.
formResults.push({name:"Capitaine Bob",description:"Marchand côtier",dc:20});
outcomeQueue.push("success");
await actions.openInterludeActivity(actor,"create");
assert.equal(records.length,1);
assert.deepEqual(records[0],{id:1,name:"Capitaine Bob",description:"Marchand côtier",difficultyDc:20,score:1});
assert.equal(recordedRolls[0].config.dc.value,20);
assert.equal(recordedRolls[0].config.rollMode,"publicroll");
assert.equal(notifications.error.length,0);

// Failed create: no second contact.
formResults.push({name:"Faux contact",description:"",dc:25});
outcomeQueue.push("failure");
await actions.openInterludeActivity(actor,"create");
assert.equal(records.length,1);
assert.ok(notifications.warn.some(m=>m.includes("aucun contact")));

// A successful + a critical + a critical failure, three independent rolls.
formResults.push({contactId:1,count:3});
outcomeQueue.push("success","criticalSuccess","criticalFailure");
await actions.openInterludeActivity(actor,"maintain");
assert.equal(records[0].score,3);
assert.deepEqual(recordedRolls.slice(2,5).map(r=>r.config.dc.value),[20,20,20]);

// Replay of an existing roll is idempotent.
const replay=await sync.interludeRequest(actor,"apply",{
  kind:"maintain",messageId:"msg000003",contactId:1,difficultyDc:20
});
assert.equal(replay.applied,false);
assert.equal(records[0].score,3);

// Community rolls use the faction difficulty and never auto-award reputation.
formResults.push({factionId:3,service:"Aider l'auberge",skill:"nature",count:2});
outcomeQueue.push("success","success");
await actions.openInterludeActivity(actor,"community");
assert.deepEqual(recordedRolls.slice(5,7).map(r=>r.config.dc.value),[20,20]);
assert.ok(requests[0].content.includes("valide") || requests[0].content.includes("attribuée"));

// Other characters cannot use the contacts action, even with the feat.
await actions.openInterludeActivity({...actor,uuid:"Actor.other"},"create");
assert.equal(records.length,1);
const withoutFeat={...actor,items:[]};
await actions.openInterludeActivity(withoutFeat,"maintain");
assert.ok(notifications.warn.some(m=>m.includes("Animal social")));

// Eryn's horoscope remains available and independent of contacts.
const eryn={...withoutFeat,name:"Eryn",uuid:"Actor.eryn"};
await actions.openInterludeActivity(eryn,"horoscope");
assert.equal(recordedRolls.at(-1).id,"occultism");

console.error=oldConsoleError;
console.log("OK — create success-only, confirmation, maintenance deltas, DD, replay, community, access");
