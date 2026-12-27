// The original mode IDs also identify network games and existing save slots.
// Aliases only affect discovery and presentation.
export const salons=[
  {id:"western",name:"西部酒馆",short:"西部",mark:"✪",modes:["gambler","bluff","knife","domino"],games:["gambler","bluffcard","bluffdice","knife","domino"]},
  {id:"club",name:"摩登牌室",short:"牌室",mark:"♠",modes:["holdem","blackjack","bridge"],games:["holdem","blackjack","bridge"]},
  {id:"chinese",name:"中式茶楼",short:"茶楼",mark:"茶",modes:["doudizhu","guandan","niuniu","zhajinhua","tuolaji","tractor"],games:["doudizhu","guandan","niuniu","zhajinhua","tuolaji","tractor"]},
  {id:"jade",name:"竹影麻将",short:"麻将",mark:"竹",modes:["mahjong"],games:["mahclassic","mahblood","mahred","mahstar"]}
];
export const salonFor=mode=>salons.find(x=>x.modes.includes(mode)||x.games.includes(mode))||salons[0];
export function applySalon(mode,sound){
  const salon=salonFor(mode);
  if(document.body.dataset.salon!==salon.id) document.body.dataset.salon=salon.id;
  sound?.setBgmTheme(salon.id);
  const next=document.getElementById("bgm-next-btn");
  if(next)next.title=salon.name+" · 下一首";
}
const starterIds={blackjack:"bj",doudizhu:"ddz",niuniu:"nn",zhajinhua:"zjh"};
function buildSection(group,buttons,count,local){
  const section=document.createElement("section");
  section.dataset.salon=group.id;
  section.className="salon-shelf";
  const head=document.createElement("h3"),total=document.createElement("small");
  head.textContent=group.name;
  total.textContent=count+" 种";
  head.append(total);
  const grid=document.createElement("div");
  grid.className=local?"trail-games":"salon-options";
  grid.append(...buttons);
  section.append(head,grid);
  return section;
}
export function groupCatalog(root,local=false){
  const items=salons.map(g=>{
    const buttons=(local?g.modes:g.games).map(m=>root.querySelector(local?"#start-"+(starterIds[m]||m)+"-btn":'[data-game="'+m+'"]')).filter(Boolean);
    return buttons.length?buildSection(g,buttons,local?g.games.length:buttons.length,local):null;
  }).filter(Boolean);
  if(local){
    root.querySelectorAll(":scope > h3,:scope > .trail-games").forEach(x=>x.remove());
    const nav=document.createElement("div");
    nav.className="salon-nav";
    for(const s of [{id:"all",short:"全部"},...salons]){
      const b=document.createElement("button");
      b.type="button";b.textContent=s.short;b.dataset.filter=s.id;
      b.setAttribute("aria-pressed",String(s.id==="all"));
      b.onclick=()=>{
        for(const x of nav.children)x.setAttribute("aria-pressed",String(x===b));
        for(const shelf of items)shelf.hidden=s.id!=="all"&&shelf.dataset.salon!==s.id;
      };
      nav.append(b);
    }
    root.append(nav);
  }else root.classList.add("salon-picker");
  root.append(...items);
}
// Keep the original mode buttons and their leave-confirmation handlers.
export function groupSwitcher(){
  const switcher=document.querySelector(".mode-switch");
  const list=document.createElement("dialog");
  list.className="salon-switch";
  list.setAttribute("aria-label","切换玩法");
  const open=document.createElement("button"),close=document.createElement("button");
  open.type=close.type="button";
  open.className="salon-open";
  const verb=document.createElement("span");
  verb.textContent="切换";
  open.append(verb,"玩法 ▾");
  open.setAttribute("aria-label","切换玩法");
  close.textContent="返回牌桌";
  open.setAttribute("aria-haspopup","dialog");
  const tab=m=>switcher.querySelector('[data-mode="'+m+'"]');
  const lobby=tab("lan-holdem");
  list.append(lobby,close);
  for(const g of salons){
    const buttons=g.modes.map(tab).filter(Boolean);
    list.append(buildSection(g,buttons,g.games.length,false));
  }
  for(const b of list.querySelectorAll(".mode-btn")){
    b.removeAttribute("role");
    b.removeAttribute("aria-selected");
  }
  document.body.append(list);
  switcher.setAttribute("role","group");switcher.append(open);
  open.onclick=()=>{list.showModal();list.scrollTop=0};
  list.addEventListener("click",e=>{
    if(e.target===list||e.target.closest("button"))list.close();
  },true);
  list.addEventListener("keydown",e=>{if(e.key==="Escape")e.stopPropagation()});
}
