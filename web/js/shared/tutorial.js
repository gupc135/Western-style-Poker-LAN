import { courses } from "./lessons.js";
import { salons, salonFor } from "./salons.js";

const progress = new Map();
function completed(mode) {
  if (!progress.has(mode)) {
    let values = [];
    try {
      const raw = JSON.parse(localStorage.getItem("wsp_lessons_1_" + mode));
      if (Array.isArray(raw)) values = raw.filter(i => Number.isInteger(i) && courses[mode].steps[i]);
    } catch {}
    progress.set(mode, new Set(values));
  }
  return progress.get(mode);
}
function mark(mode, index) {
  const set = completed(mode);
  set.add(index);
  try { localStorage.setItem("wsp_lessons_1_" + mode, JSON.stringify([...set])); } catch {}
}

function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function btn(cls, label, click) {
  const el = node("button", cls, label);
  el.type = "button";
  el.onclick = click;
  return el;
}
function card(token) {
  const suit = token[0];
  if (!"♠♣♦♥".includes(suit)) return node("span", "lr-tag", token);
  const tile = node("span", "lr-card" + ("♥♦".includes(suit) ? " lr-red" : ""));
  tile.append(node("b","",token.slice(1)),node("i","",suit));
  return tile;
}

let openGuide = null;
export function backFromTutorial() {
  if (!openGuide?.open) return false;
  openGuide.close();
  return true;
}

export function showTutorial({ mode, onStart, onClose, online = false } = {}) {
  if (openGuide?.open) return;
  const dialog = node("dialog","lr-dialog");
  dialog.id = "tutorial";
  dialog.setAttribute("aria-label","新手教程");
  openGuide = dialog;
  let launching = false;
  const close = () => dialog.close();
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("close", () => {
    if (dialog === openGuide) openGuide = null;
    dialog.remove();
    if (!launching) onClose?.();
  },{once:true});
  document.body.append(dialog);
  let page;
  const done = key => completed(key).size === courses[key].steps.length;
  function layout(name, sub, id) {
    dialog.dataset.salon = id;
    const top=node("header","lr-head");
    top.append(name ? btn("lr-text","‹ 目录",catalog) : node("strong","","荒野手册"),
      node("span","",sub), btn("lr-close",onStart?"关闭":"回牌桌",close));
    page = node("div","lr-body");
    dialog.replaceChildren(top,page);
    if (dialog.open) top.querySelector("button").focus({preventScroll:true});
    if (!onStart) page.append(node("p","lr-warning",online ?
      "联机教学不会暂停倒计时。请留意出牌时间。" : "练习使用示例牌，当前牌桌仍在运行。"));
    dialog.scrollTop = 0;
  }
  function catalog() {
    layout(false,"新手教程","western");
    delete dialog.dataset.course;
    delete dialog.dataset.step;
    const total = Object.keys(courses).filter(done).length;
    page.append(node("h2","","从哪一桌开始？"),node("p","lr-note",
      "已学完 "+total+" / 18 种 · 练习不花金币，进度保存在本机。"));
    const featured = node("div","lr-featured");
    for (const key of ["bridge","tractor","guandan"]) {
      const data = courses[key], group = salonFor(key);
      const b = btn("lr-course","",()=>lesson(key));
      b.dataset.salon=group.id;
      b.dataset.course=key;
      b.append(node("i","",key==="bridge"?"♠":key==="tractor"?"80":"♥"),
        node("strong","",data.name),node("small","",data.line),
        node("span","",done(key)?"重温 ›":completed(key).size+" / "+data.steps.length+"  ›"));
      featured.append(b);
    }
    page.append(featured);
    for (const group of salons) {
      const section = node("section","lr-group");
      section.dataset.salon=group.id;
      section.append(node("h3","",group.name+" · 快速入门"));
      for (const key of group.games.filter(key=>courses[key].steps.length===1)) {
        const b = btn("lr-link","",()=>lesson(key));
        b.dataset.course=key;
        b.append(node("span","",courses[key].name),node("b","",done(key)?"✓":"›"));
        section.append(b);
      }
      page.append(section);
    }
  }
  function lesson(key, index) {
    const data=courses[key], steps=data.steps, finished=completed(key);
    if (index == null) index = Math.max(0,steps.findIndex((_,i)=>!finished.has(i)));
    const q = steps[index], total=steps.length;
    layout(true,data.name+"　"+(index+1)+" / "+total,salonFor(key).id);
    dialog.dataset.course=key;
    dialog.dataset.step=index;
    const nav = node("div","lr-track");
    const prompt = node("h2","",q.title);
    if (total>1) {
      steps.forEach((step,i)=>{
        const tab=btn("lr-step",String(i+1),()=>lesson(key,i));
        tab.title=step.title;
        tab.setAttribute("aria-label","第 "+(i+1)+" 课 "+step.title);
        if (i===index) tab.setAttribute("aria-current","step");
        tab.classList.toggle("is-done",finished.has(i));
        nav.append(tab);
      });
      page.append(nav);
    }
    const notes=node("div","lr-notes"), challenge=node("div","lr-challenge");
    page.append(notes,challenge);
    notes.append(prompt,node("p","lr-desc",q.note));
    if (q.scene.length) {
      const desk=node("div","lr-desk");
      for (const [text,tokens] of q.scene) {
        const row=node("div","lr-row");
        row.append(node("small","",text),...tokens.split(" ").map(card));
        desk.append(row);
      }
      notes.append(desk);
    }
    const result=node("div","lr-result");
    result.setAttribute("role","status");
    const actions=node("div","lr-nav");
    const selected=new Set();
    let solved=false;
    const practice=()=> {
      launching=true;
      close();
      onStart(key);
    };
    const previous=btn("lr-prev",index?"上一节":"目录",()=>index?lesson(key,index-1):catalog());
    function advance() {
      const next=steps.findIndex((_,i)=>i>index && !finished.has(i));
      const missing=steps.findIndex((_,i)=>!finished.has(i));
      const target=next>=0 ? next : missing;
      const last=index===total-1;
      if (target>=0) return btn("lr-go",target===index+1?"下一节 ›":"继续第 "+(target+1)+" 节 ›",()=>lesson(key,target));
      if (!last) return btn("lr-go","下一节 ›",()=>lesson(key,index+1));
      return btn("lr-go",onStart?"去本地游玩 · "+data.name:"回到牌桌",onStart?practice:close);
    }
    const area=node("div",q.cards?"lr-hand":"lr-options");
    function feedback(ok,text) {
      solved=ok;
      result.classList.toggle("is-right",ok);
      result.replaceChildren(node("strong","",ok?"答对了　":"再试一次　"),document.createTextNode(text));
      if (ok) {
        mark(key,index);
        if (nav.children[index]) nav.children[index].classList.add("is-done");
        for (const b of area.children) b.disabled=true;
        if (done(key)) result.append(node("div","lr-finish","✓ 已学完「"+data.name+"」"));
        actions.replaceChildren(previous,advance());
      }
      requestAnimationFrame(()=>actions.scrollIntoView({block:"nearest"}));
    }
    challenge.append(node("h3","lr-question",q.question),area,result,actions);
    actions.append(previous);
    if (q.cards) {
      const size=q.answer.length;
      const submit=btn("lr-go lr-submit","",()=>{
        const ok=q.answer.every(i=>selected.has(i));
        feedback(ok,ok?q.why:q.retry);
      });
      function sync() {
        submit.textContent=selected.size===size?"确认选牌":"选 "+size+" 张 · "+selected.size+"/"+size;
        submit.disabled=selected.size!==size;
        for (const [i,b] of [...area.children].entries()) b.setAttribute("aria-pressed",String(selected.has(i)));
      }
      q.cards.forEach((text,i)=>{
        const b=btn("lr-pick","",()=>{
          if (solved) return;
          result.replaceChildren();
          if (selected.has(i)) selected.delete(i);
          else {
            if (selected.size===size) selected.delete(selected.values().next().value);
            selected.add(i);
          }
          sync();
        });
        b.append(card(text));
        b.setAttribute("aria-label",text+" 第 "+(i+1)+" 张");
        area.append(b);
      });
      actions.append(submit);
      sync();
    } else {
      q.options.forEach((text,i)=>{
        const b=btn("lr-answer",text,()=>{
          const ok=i===q.correct;
          for (const other of area.children) other.classList.remove("wrong");
          b.classList.add(ok?"right":"wrong");
          feedback(ok,q.why);
        });
        area.append(b);
      });
    }
  }
  if (Object.hasOwn(courses,mode)) lesson(mode);
  else catalog();
  dialog.showModal();
}
