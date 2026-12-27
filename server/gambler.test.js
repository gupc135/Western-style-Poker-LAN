"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const G=require("../web/js/games/gamblerCore");
const poker=require("../engine/evaluator");
const {ResumeStore,MAX_SLOT}=require("./resumeStore");

async function main(){
  const file=path.join(__dirname,"../web/js/shared/saveSlots.js");
  globalThis.GamblerCore=G;
  const {SaveSlots,validSlot}=await import("data:text/javascript;base64,"+fs.readFileSync(file).toString("base64"));
  const sample=G.fresh(99178);
  G.advance(sample,"role0");
  for(let i=0;i<5000;i++){
    const rand=G.fresh(i+371);
    G.advance(rand,"role0");
    const ids=rand.cards.slice(0,5);
    const ref=poker.evaluate5(ids.map(id=>({suit:G.suit(id),value:G.rank(id)})));
    assert.equal(G.hand(ids).kind,ref.category);
  }
  assert.equal(G.hand([0,1,2,3,12]).kind,8);
  assert.equal(G.hand([8,9,10,11,12]).kind,9);
  assert.deepEqual(G.hand([0,13,2,15,12]).counted,[0,13,2,15]);
  assert.deepEqual(G.hand([0,13,26,39,12]).counted,[0,13,26,39]);
  assert.equal(G.hand([0,13,26,39,12]).kind,7);
  const test={...sample,cards:[5,18,31,6,19,9,22],carry:[9,22]};
  assert.equal(G.preview(test,[6,19]).link,2);
  assert.equal(G.preview({...test,carry:[9,22],cards:[5,18,31,6,19,9,23]},[6,19]).link,0);
  let peak=0,wins=0,fails=0;
  for(let i=0;i<360;i++){
    let s=G.fresh(Math.imul(i,7723));
    G.advance(s,"role"+(i%3));
    while(!["won","lost"].includes(s.phase)){
      if(s.phase==="playing"){
        if(i%7===0 && s.spins && s.turn===2)G.advance(s,"spin");
        s.marks=G.suggest(s);
        const keep=s.marks.slice(),p=G.preview(s,keep),prior=s.score,shown=s.deck.slice(0,2);
        const snap=G.snapshot(s);
        if(i<30)assert.deepEqual(G.restore(snap),s);
        G.advance(s,G.shot(s));
        assert.equal(s.score,prior+p.sum);
        if(s.phase==="playing"){
          assert([...shown,...keep].every(id=>s.cards.includes(id)));
          assert.equal(new Set([...s.cards,...s.deck]).size,s.cards.length+s.deck.length);
        }
      }else if(s.phase==="shop"){
        if(i%11===0 && s.cash>=2)G.advance(s,"refresh");
        const j=s.offers.findIndex(id=>G.gear[id][2]<=s.cash);
        G.advance(s,j<0?"skip":"buy"+j);
      }else G.advance(s,i%5===0?"risk":"safe");
      if(i<30)assert.deepEqual(G.restore(G.snapshot(s)),s);
    }
    if(s.phase==="won")wins++;else fails++;
    const snap=G.snapshot(s);
    assert.deepEqual(G.restore(snap),s);
    peak=Math.max(peak,Buffer.byteLength(JSON.stringify(snap)));
    assert.throws(()=>G.restore({...snap,score:s.score+1}));
    assert.throws(()=>G.advance(s,"spin"));
  }
  assert(peak<MAX_SLOT && wins>0 && fails>0);
  assert.throws(()=>G.restore({...G.snapshot(sample),log:["role2","p00"]}));
  assert.throws(()=>G.restore({...G.snapshot(sample),marks:[99]}));
  assert.throws(()=>G.restore({...G.snapshot(sample),log:Array(100).fill("spin")}));
  const data=new Map();
  const local={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const slots=new SaveSlots({isLoggedIn:()=>false},local);
  const slot=slots.checkpoint("gambler",G.snapshot(sample),null);
  assert(validSlot(slot,"gambler"));
  assert(!validSlot({...slot,state:{...slot.state,seed:-8}},"gambler"));
  assert(!slots.read("guandan"));
  const mocked=new ResumeStore({getByToken:()=>({username:"mock"}),filePath:"unused"});
  const cloud=new Map();
  mocked.read=(_,mode)=>cloud.get(mode);
  assert.throws(()=>mocked.save("mock","gambler",{base:null,slot:{...slot,state:{...slot.state,log:["spin"]}}}),e=>e.code==="INVALID_SAVE");
  cloud.set("gambler",slot);
  assert.throws(()=>mocked.save("mock","gambler",{base:null,slot:{...slot,id:"fresh-slot-23456"}}),e=>e.code==="SAVE_CONFLICT");
  console.log("PASS: gambler poker parity, relay, resume, shop, conflict and 360 runs",{wins,fails,peak});
}
main().catch(e=>{console.error(e.message.slice(0,350),e.stack.split("\n")[1]);process.exitCode=1});
