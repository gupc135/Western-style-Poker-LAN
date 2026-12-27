"use strict";
const assert=require("node:assert/strict");
const M=require("../web/js/games/mahjongCore");
const fs=require("node:fs");
const path=require("node:path");
const {ResumeStore,MAX_SLOT}=require("./resumeStore");
const tag=(result,name)=>result?.some(([key])=>key===name);
function scenarios(){
  const h=[0,1,2,9,10,11,18,19,20,23,24,25,4,4];
  assert(M.judge("mahclassic",h));
  assert(!M.judge("mahblood",h,[],0));
  assert(tag(M.judge("mahclassic",[0,8,9,17,18,26,27,28,29,30,31,32,33,33]),"十三幺"));
  assert(tag(M.judge("mahclassic",[0,0,2,2,4,4,6,6,8,8,9,9,18,18]),"七对"));
  assert(!M.judge("mahclassic",[27,28,29,...h.slice(3)]));
  assert(M.judge("mahred",[31,7,8,...h.slice(3)]));
  assert(M.judge("mahred",[31,31,8,...h.slice(3)]));
  assert(!M.judge("mahred",[0,4,8,...h.slice(3)]));
  assert(!M.judge("mahclassic",[31,7,8,...h.slice(3)]));
  assert(tag(M.judge("mahred",h),"无赖子"));
  const five=[12,13,14,18,19,20,24,25,26,32,32,32,31,31];
  assert(tag(M.judge("mahstar",five,[],-1,13),"卡五星"));
  assert(!tag(M.judge("mahstar",five,[],-1,31),"卡五星"));
  assert(!tag(M.judge("mahstar",[13,13,13,...five.slice(3)],[],-1,13),"卡五星"));
  let s=M.fresh("mahstar",87);
  s.players[0].hand=five.slice();s.drawn=13;
  const fish=s.wall.at(-1);
  M.play(s,"hu");assert.equal(s.fish,fish);assert.equal(s.phase,"ended");
  assert.equal(s.records[0].gain,2*(2+(fish>=31?10:M.num(fish))));
  s=M.fresh("mahstar",11);
  s.players[0].hand=[...five.filter(x=>x!==13),10];s.drawn=10;
  M.play(s,"show",10);assert(s.players[0].shown&&s.players[0].locked);
  s=M.fresh("mahred",71);
  s.pos=1;s.players[1].melds=[{type:"pong",tiles:[4,4,4],from:3}];
  s.players[1].hand=[0,3,5,7,9,10,12,13,16,26,4];s.drawn=4;
  s.players[0].hand=[3,5,...h.slice(3,12),6,6];
  for(const i of [2,3])s.players[i].hand=[0,1,3,5,8,9,11,13,15,18,20,22,23];
  M.play(s,"added4");assert.deepEqual(s.pending.ops,["hu"]);
  M.play(s,"hu");assert.equal(s.records[0].type,"抢杠");assert.equal(s.players[1].melds[0].type,"pong");
  s=M.fresh("mahclassic",72);
  s.players[0].hand=[0,1,...h.slice(3)];
  assert(M.choices(s,0,2,3,false).includes("chi0"));
  assert(!M.choices(s,0,2,1,false).includes("chi0"));
  s=M.fresh("mahblood",73);
  assert.throws(()=>M.play(s,"exchange",[0,9,18]));
  M.bot(s);M.play(s,"lack",0);
  s.players[0].hand=h.slice();
  assert(M.allowed(s).every(t=>t<9));assert.throws(()=>M.play(s,"discard",12));
  // Multiple ron on one physical tile. Both winners must remain seated.
  s=M.fresh("mahblood",7);
  s.phase="playing";s.pos=3;
  for(const p of s.players)p.lack=2;
  for(const i of [0,1])s.players[i].hand=[0,1,2,3,4,5,9,10,11,15,15,15,8];
  s.players[2].hand=[0,1,2,3,4,5,9,10,11,15,15,15,18];
  s.players[3].hand=[...s.players[2].hand.slice(0,12),8,9];
  M.play(s,"discard",8);M.play(s,"hu");
  assert.equal(s.phase,"playing");assert.equal(s.discardedWins.length,1);
  assert(s.players[0].locked&&s.players[1].locked);
  assert.deepEqual(s.players.map(p=>p.wins),[1,1,0,0]);
}
async function test(){
  scenarios();
  globalThis.MahjongCore=M;
  const {SaveSlots,validSlot}=await import("data:text/javascript;base64,"+
    fs.readFileSync(path.join(__dirname,"../web/js/shared/saveSlots.js")).toString("base64"));
  const local=new Map();
  const slots=new SaveSlots({isLoggedIn:()=>false},{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)});
  let peak=0;
  for(const m of M.modes){
    let multi=0,wins=0,claims=0;
    for(let i=1;i<=100;i++){
      const s=M.fresh(m,i*7111);
      while(s.phase!=="ended"){
        M.bot(s);
        const all=s.wall.concat(s.discardedWins,s.players.flatMap(p=>
          [...p.hand,...p.river,...p.melds.flatMap(x=>x.tiles)]),s.fish!==null?[s.fish]:[],s.pending?.rob?[s.pending.t]:[]);
        assert.equal(all.length,M.configs[m].size);
        const c=M.counts(all);assert(M.types[m].every(t=>c[t]===4));
        assert.equal(s.players.reduce((n,p)=>n+p.score,0),0);
        if(s.phase==="claim")claims++;
        assert(s.log.length<320);
        if(i<3)assert.deepEqual(s,M.restore(M.snapshot(s),m));
      }
      const snap=M.snapshot(s);
      peak=Math.max(peak,Buffer.byteLength(JSON.stringify(snap)));
      assert.deepEqual(s,M.restore(snap,m));
      assert.throws(()=>M.restore({...snap,log:[["invalid"]]},m));
      const slot=slots.checkpoint(m,snap,null);
      assert(validSlot(slot,m));
      const bad={...slot,state:{...snap,phase:"bogus"}};
      assert(!validSlot(bad,m));
      const db=new ResumeStore({});db.read=()=>null;
      assert.throws(()=>db.save("guest",m,{slot:bad,base:null}),e=>e.code==="INVALID_SAVE");
      const next=M.fresh(m,i,s);
      assert.deepEqual(s.players.map(p=>p.score),next.players.map(p=>p.start));
      wins+=s.players.reduce((n,p)=>n+p.wins,0);
      if(s.players.some(p=>p.wins>1))multi++;
      if(m==="mahblood")assert.equal(s.wall.length,0);
    }
    assert(wins&&claims);if(m==="mahblood")assert(multi);
    console.log("PASS: "+m+" 100 hands",{wins,claims,multi});
  }
  assert.equal(local.size,4);assert(peak<MAX_SLOT);
  console.log("PASS: mahjong slots, scoring and replay, largest snapshot bytes",peak);
}
test().catch(e=>{console.error(e.message.slice(0,300),e.stack.split("\n").slice(1,4));process.exitCode=1});
