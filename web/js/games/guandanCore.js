// One rules implementation for the Node room authority and the offline browser/WebView.
(function (root) {
  "use strict";
  const faces = ["","","2","3","4","5","6","7","8","9","10","J","Q","K","A","","小王","大王"];
  const ranks = Array.from({length:13}, (_,i) => i + 2);
  const power = (r, level) => r === level ? 15 : r;
  const wild = (c, level) => c.s === 1 && c.r === level;
  const order = level => (a,b) => power(b.r,level)-power(a.r,level) || b.s-a.s || a.id-b.id;
  const kinds = {single:"单张", pair:"对子", triple:"三张", full:"三带对", straight:"顺子",
    pairs:"三连对", plane:"钢板", flush:"同花顺", bomb:"炸弹", four:"四大天王"};
  class RuleError extends Error {
    constructor(message) { super(message); this.code = "GUANDAN_RULE"; }
  }
  function deck() {
    return Array.from({length:108}, (_,id) => {
      const n = id % 54;
      return {id, s:n < 52 ? Math.floor(n/13) : 4, r:n < 52 ? n%13+2 : n-36};
    });
  }
  function shuffle(cards, random) {
    for (let i=cards.length-1;i>0;i--) {
      const j = Math.floor(random()*(i+1));
      [cards[i],cards[j]] = [cards[j],cards[i]];
    }
    return cards;
  }
  function beats(a,b) {
    if (!b) return true;
    if (a.tier !== b.tier) return a.tier > b.tier;
    return a.type === b.type && a.strength > b.strength;
  }
  // Match rank templates against buckets, reserving heart level cards for missing ranks.
  // Exact mode validates physical card IDs selected by a player, including ambiguous wilds.
  function plays(hand, level, previous = null, exact = false) {
    if (!hand.length || (exact && hand.length > 10)) return [];
    const groups = Array.from({length:18},()=>[]), jokers = [], result = [];
    for (const c of hand) {
      if (wild(c, level)) jokers.push(c);
      else groups[c.r].push(c);
    }
    const sizeOk = size => exact ? size === hand.length : size <= hand.length;
    function add(type, rank, cards, tier=0, suffix="") {
      const sequence = ["straight","pairs","plane","flush"].includes(type);
      const strength = sequence ? rank : power(rank,level);
      const code = [type,rank,cards.length,suffix].join("-");
      const label = type === "four" ? kinds.four :
        (type === "bomb" ? cards.length+"张" : "") + kinds[type] + " " + faces[rank] + suffix;
      const play = {type,rank,strength,tier,code,label,cardIds:cards.map(c=>c.id)};
      if (beats(play,previous)) result.push(play);
    }
    if (sizeOk(1)) for (const c of hand) add("single",c.r,[c]);
    if (sizeOk(4) && groups[16].length === 2 && groups[17].length === 2) {
      add("four",17,[...groups[16],...groups[17]],99);
    }
    const needed = (rank, n) => Math.max(0,n-groups[rank].length);
    for (const r of [...ranks,16,17]) {
      for (let n=2;n<=Math.min(10,groups[r].length+(r>14?0:jokers.length));n++) {
        if (!sizeOk(n) || (r > 14 && n > 2)) continue;
        const miss = needed(r,n);
        if (miss === n && r !== level) continue;
        const picked = groups[r].slice(0,n).concat(jokers.slice(0,miss));
        if (n < 4) add(n === 2 ? "pair" : "triple",r,picked);
        else add("bomb",r,picked,n * 2);
      }
      if (r>14 || !sizeOk(5) || needed(r,3)>jokers.length) continue;
      for (const pair of [...ranks,16,17]) {
        if (r === pair || (pair > 14 && needed(pair,2))) continue;
        const miss = needed(r,3)+needed(pair,2);
        if (miss > jokers.length || (needed(pair,2) === 2 && pair !== level)) continue;
        add("full",r,[...groups[r].slice(0,3),...groups[pair].slice(0,2),...jokers.slice(0,miss)],0," 带"+faces[pair]);
      }
    }
    for (const [type,len,count] of [["straight",5,1],["pairs",3,2],["plane",2,3]]) {
      if (!sizeOk(len*count)) continue;
      for (let hi=len; hi<=14; hi++) {
        const seq = Array.from({length:len},(_,i)=>hi-len+1+i).map(r=>r===1?14:r);
        const picked = seq.flatMap(r=>groups[r].slice(0,count));
        const missing = len*count-picked.length;
        if (missing>jokers.length) continue;
        if (type === "straight") {
          for (let suit=0;suit<4;suit++) {
            const natural = seq.map(r=>groups[r].find(c=>c.s===suit)).filter(Boolean);
            if (natural.length+jokers.length>=5) add("flush",hi,natural.concat(jokers.slice(0,5-natural.length)),11);
          }
          if (!missing && picked.every(c=>c.s===picked[0].s)) {
            const i = seq.findIndex(r=>groups[r].some(c=>c.s!==picked[0].s));
            if (i<0) continue;
            picked[i] = groups[seq[i]].find(c=>c.s!==picked[0].s);
          }
        }
        add(type,hi,picked.concat(jokers.slice(0,missing)));
      }
    }
    return result;
  }

  function suggest(s,p) {
    if (s.phase === "returning") return {action:"return",cardIds:[returns(p,s.level).at(-1).id]};
    const options = plays(p.cards,s.level,s.lastPlay);
    const win = options.find(a=>a.cardIds.length === p.cards.length);
    if (win) return {action:"play",...win};
    if (s.lastPlay && s.lastSeat%2 === p.seatIndex%2) return {action:"pass"};
    const count = new Map();
    for (const c of p.cards) count.set(c.r,(count.get(c.r)||0)+1);
    const danger = s.players.some(q=>q.seatIndex%2!==p.seatIndex%2 && q.cards.length && q.cards.length<=2);
    const score = a => {
      const used = p.cards.filter(c=>a.cardIds.includes(c.id));
      const split = a.tier ? 0 : used.some(c=>count.get(c.r)>=4);
      return a.tier*14 + a.strength - a.cardIds.length*4 + Number(split)*30 +
        used.filter(c=>wild(c,s.level)).length*6 + (danger && a.cardIds.length===1 ? 24-a.strength*2 : 0);
    };
    const best = options.sort((a,b)=>score(a)-score(b))[0];
    return !best || (s.lastPlay && best.tier && !danger && p.cards.length>9)
      ? {action:"pass"} : {action:"play",...best};
  }
  function returns(player, level) {
    const sorted = player.cards.slice().sort(order(level));
    const low = sorted.filter(c=>c.r<=10 && c.r!==level);
    return low.length ? low : sorted.filter(c=>c.r===sorted.at(-1).r);
  }
  function transfer(from,to,card) {
    from.cards.splice(from.cards.indexOf(card),1);
    to.cards.push(card);
  }
  function tribute(s) {
    const [first,second,third,last] = s.previous;
    const double = first%2 === second%2;
    const losers = (double ? [third,last] : [last]).map(i=>s.players[i]);
    if (losers.flatMap(p=>p.cards).filter(c=>c.r===17).length===2) {
      s.turnSeat=first;
      s.message="双大王抗贡 · 上游先出";
      return;
    }
    const offers = losers.map(p=>({from:p.seatIndex,card:p.cards.find(c=>!wild(c,s.level))}));
    offers.sort((a,b)=>power(b.card.r,s.level)-power(a.card.r,s.level) ||
      Number((b.from+3)%4===first)-Number((a.from+3)%4===first));
    s.exchanges = offers.map(({from,card},i)=>{
      const to = i===0 ? first : second;
      transfer(s.players[from],s.players[to],card);
      return {from,to,card};
    });
    s.phase="returning";
    s.turnSeat=first;
    s.message=(double?"双贡":"单贡")+" · 请选择一张还牌";
  }
  class GuandanEngine {
    constructor({players,baseBet=10,startingChips=1000,random=Math.random}={}) {
      this.random = random;
      this.startingChips=startingChips;
      this.state = {gameType:"guandan", phase:"idle", handNo:0, baseBet, teamLevels:[2,2], level:2,
        players:(players || ["你","牧马人","酒馆掌柜","巡林员"].map((nickname,i)=>({
          playerId:i?"ai"+i:"you",seatIndex:i,nickname,isAI:i!==0,
        }))).map(p=>({playerId:p.playerId,seatIndex:p.seatIndex,nickname:p.nickname,avatar:p.avatar || "♠",
          chips:p.chips ?? startingChips, isAI:!!p.isAI, cards:[]})).sort((a,b)=>a.seatIndex-b.seatIndex)};
    }
    getPlayerBySeat(i) { return this.state.players[i]; }
    startHand() {
      const s=this.state;
      if (!["idle","ended"].includes(s.phase)) throw new RuleError("请先打完本局");
      if (s.players.length!==4) throw new RuleError("掼蛋需要四人");
      const previous = s.matchWon ? null : s.out;
      if (s.matchWon) s.teamLevels=[2,2];
      const cards=shuffle(deck(),this.random);
      Object.assign(s,{level:previous ? s.teamLevels[previous[0]%2] : 2,previous,handNo:s.handNo+1,
        phase:"playing", turnSeat:Math.floor(this.random()*4), out:[], lastPlay:null, lastSeat:-1,
        played:[], moves:[null,null,null,null], passed:[], exchanges:[], matchWon:false, winners:[],
        message:"首家自由领出",lastEvent:{type:"hand_started"}});
      for (const p of s.players) {
        p.cards=cards.splice(0,27).sort(order(s.level));
        p.lastDelta=0; p.winner=false;
      }
      if (previous) tribute(s);
      for (const p of s.players) p.cards.sort(order(s.level));
    }
    getLegalActions(id) {
      const s=this.state,p=s.players[s.turnSeat];
      if (!p || p.playerId!==id || s.phase==="ended") return {isMyTurn:false};
      return {isMyTurn:true,phase:s.phase,canPass:!!s.lastPlay,returnIds:s.phase==="returning"?returns(p,s.level).map(c=>c.id):[]};
    }
    applyAction(id,action,payload) {
      const s=this.state,p=s.players[s.turnSeat];
      if (!p || p.playerId!==id || s.phase==="ended") throw new RuleError("还没轮到你");
      const seat=p.seatIndex;
      const ids=payload?.cardIds;
      const cards=Array.isArray(ids)&&ids.length<=10?p.cards.filter(c=>ids.includes(c.id)):[];
      if (s.phase==="returning") {
        const task=s.exchanges.find(e=>!e.done);
        if (action!=="return" || ids?.length!==1 || !returns(p,s.level).includes(cards[0])) throw new RuleError("还牌须选不超过 10 的非级牌，无可选时还最小牌");
        const recipient=s.players[task.from];
        transfer(p,recipient,cards[0]);
        recipient.cards.sort(order(s.level));
        task.done=true;
        const pending=s.exchanges.find(e=>!e.done);
        s.phase=pending?"returning":"playing";
        s.turnSeat=pending?pending.to:s.exchanges[0].from;
        s.message=pending?"请另一位搭档还牌":"还牌完成 · 进贡方领出";
        return;
      }
      if (action==="pass") {
        if (!s.lastPlay) throw new RuleError("领出时不能过牌");
        s.passed.push(seat);
        s.moves[seat]={label:"过",cards:[]};
        s.lastEvent={type:"pass",seatIndex:seat};
      } else if (action==="play") {
        if (!cards.length || ids.length!==cards.length) throw new RuleError("请选择自己的手牌，不能重复");
        const allowed=plays(cards,s.level,s.lastPlay,true);
        const choice=payload.code ? allowed.find(a=>a.code===payload.code) : allowed.sort((a,b)=>b.tier-a.tier||b.strength-a.strength)[0];
        if (!choice) throw new RuleError("牌型不合法或未压过上家");
        if (!s.lastPlay) s.moves=[null,null,null,null];
        p.cards=p.cards.filter(c=>!ids.includes(c.id));
        s.played.push(...cards);
        s.lastPlay={...choice,cards};
        s.moves[seat]={label:choice.label,cards};
        s.lastSeat=seat; s.passed=[];
        s.lastEvent={type:"play",seatIndex:seat};
        if (!p.cards.length) {
          s.out.push(seat);
          if (s.out.length===3 || (s.out.length===2 && s.out[0]%2===s.out[1]%2)) return this.finish();
        }
      } else throw new RuleError("未知操作");
      const responders=s.players.filter(q=>q.cards.length && q.seatIndex!==s.lastSeat && !s.passed.includes(q.seatIndex));
      if (!responders.length) {
        const wind=!s.players[s.lastSeat].cards.length;
        s.turnSeat=wind?(s.lastSeat+2)%4:s.lastSeat;
        s.message=wind?"搭档接风 · 任意领出":"本轮获胜 · 重新领出";
        s.lastPlay=null;s.passed=[];
      } else {
        for(let j=1;j<=4;j++) if(responders.some(q=>q.seatIndex===(seat+j)%4)) {s.turnSeat=(seat+j)%4;break;}
        s.message="请压牌或过牌";
      }
    }
    finish() {
      const s=this.state,team=s.out[0]%2;
      for(const p of s.players) if(!s.out.includes(p.seatIndex)) s.out.push(p.seatIndex);
      const gain=4-s.out.indexOf((s.out[0]+2)%4);
      s.matchWon=s.teamLevels[team]===14 && s.level===14 && s.previous?.[0]%2===team && gain>=2;
      s.teamLevels[team]=Math.min(14,s.teamLevels[team]+gain);
      const losers=s.players.filter(p=>p.seatIndex%2!==team);
      // Pay only covered points. Never draw chips from a cloud balance here.
      const stake=Math.max(0,Math.min(s.baseBet*gain,...losers.map(p=>p.chips)));
      for (const p of s.players) {
        p.winner=p.seatIndex%2===team;
        p.lastDelta=p.winner?stake:-stake;
        p.chips+=p.lastDelta;
        if (p.winner) s.winners.push({playerId:p.playerId,amount:stake});
      }
      s.phase="ended";s.turnSeat=-1;
      s.lastEvent={type:"hand_ended",winners:s.winners};
      s.message=(s.matchWon?"过 A，赢得整场！":(gain===3?"双上 · ":"")+"升至 "+faces[s.teamLevels[team]]);
    }
    markPlayerLeft(id) {
      const p=this.state.players.find(q=>q.playerId===id);
      if(p) {p.isAI=true;p.left=true;p.nickname="托管牌手";}
    }
    rebuyPlayer(id,amount=this.startingChips) {
      const p=this.state.players.find(q=>q.playerId===id);
      if(!p || this.state.phase!=="ended" || p.chips>=this.state.baseBet) throw new RuleError("仅可在本局结束且积分不足时补充");
      p.chips=amount;
    }
    getViewForPlayer(id) {
      const s=this.state,me=s.players.find(p=>p.playerId===id);
      return {gameType:"guandan",phase:s.phase,handNo:s.handNo,turnSeat:s.turnSeat,level:s.level,
        teamLevels:s.teamLevels,out:s.out,matchWon:s.matchWon,lastPlay:s.lastPlay,lastSeat:s.lastSeat,
        message:s.message,moves:s.moves,exchanges:s.exchanges,lastEvent:s.lastEvent,winners:s.winners,
        myPlayerId:id,mySeat:me?.seatIndex,myCards:me?.cards || [],legalActions:this.getLegalActions(id),
        seats:s.players.map(p=>({playerId:p.playerId,seatIndex:p.seatIndex,nickname:p.nickname,
          chips:p.chips,isAI:p.isAI,cardCount:p.cards.length,lastDelta:p.lastDelta,winner:p.winner}))};
    }
  }
  const api={GuandanEngine,RuleError,faces,plays,beats,deck,suggest,order,wild};
  if (typeof module!=="undefined" && module.exports) module.exports=api;
  else root.GuandanRules=api;
})(globalThis);
