const $ = (id) => document.getElementById(id);
const state = {
  settings: {}, chats: [], models: [], history: [], chatId: null,
  attachments: [], taskId: null, generating: false, currentView: "chat",
  voiceStream: null, audioContext: null, processor: null, voiceChunks: [],
  lastAnswer: "", lastUserText: "",
  ttsAudio: null, ttsPlaying: false
};
const api = () => window.pywebview && window.pywebview.api;
let toastTimer;

/* ---------- icons ---------- */
const ICON_SEND='<svg class="ico ico-fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
const ICON_STOP='<svg class="ico ico-fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
const ICON_EDIT='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
const ICON_TRASH='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
const ICON_X='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const ICON_FILE='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2v6h6"/></svg>';
function setSendState(stop){
  const b=$("sendButton");b.classList.toggle("stop",stop);
  b.innerHTML=stop?ICON_STOP:ICON_SEND;b.title=stop?"Остановить":"Отправить";b.setAttribute("aria-label",b.title);
}

/* ---------- floating menus (custom dropdowns, chat menu) ---------- */
let floating=null;
function closeFloating(){
  if(!floating)return;
  const f=floating;floating=null;
  f.menu.remove();f.anchor.classList.remove("open");
  if(f.onClose)f.onClose();
}
function openFloating(anchor,menu,opts={}){
  closeFloating();
  document.body.append(menu);
  const r=anchor.getBoundingClientRect();
  if(opts.matchWidth)menu.style.minWidth=r.width+"px";
  menu.style.visibility="hidden";menu.style.left="0px";menu.style.top="0px";
  const mw=menu.offsetWidth,mh=menu.offsetHeight;
  let left=opts.align==="right"?r.right-mw:r.left;
  left=Math.max(8,Math.min(left,window.innerWidth-mw-8));
  let top=r.bottom+6;
  if(top+mh>window.innerHeight-8)top=Math.max(8,r.top-mh-6);
  menu.style.left=left+"px";menu.style.top=top+"px";menu.style.visibility="";
  anchor.classList.add("open");
  floating={menu,anchor,onClose:opts.onClose};
}
function menuKeys(menu){
  menu.addEventListener("keydown",e=>{
    if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
    e.preventDefault();
    const items=[...menu.querySelectorAll("button")];
    const i=items.indexOf(document.activeElement);
    const next=e.key==="ArrowDown"?(i+1)%items.length:(i<=0?items.length-1:i-1);
    items[next].focus();
  });
}
document.addEventListener("pointerdown",e=>{if(floating&&!floating.menu.contains(e.target)&&!floating.anchor.contains(e.target))closeFloating()});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&floating){const a=floating.anchor;closeFloating();a.focus()}});
window.addEventListener("resize",closeFloating);
document.addEventListener("scroll",e=>{if(floating&&!floating.menu.contains(e.target))closeFloating()},true);

/* ---------- custom select (replaces the native dropdown list) ---------- */
function enhanceSelect(sel){
  if(sel.dataset.enhanced)return;
  sel.dataset.enhanced="1";
  const wrap=document.createElement("div");wrap.className="cselect";
  const btn=document.createElement("button");btn.type="button";btn.className="set-select cs-btn";
  btn.setAttribute("aria-haspopup","listbox");btn.setAttribute("aria-expanded","false");
  const label=document.createElement("span");label.className="cs-label";btn.append(label);
  sel.classList.remove("set-select");sel.classList.add("cs-native");sel.tabIndex=-1;sel.setAttribute("aria-hidden","true");
  sel.parentNode.insertBefore(wrap,sel);wrap.append(btn,sel);
  const update=()=>{const o=sel.options[sel.selectedIndex];label.textContent=o?o.textContent:""};
  const desc=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value");
  Object.defineProperty(sel,"value",{configurable:true,get(){return desc.get.call(this)},set(v){desc.set.call(this,v);update()}});
  new MutationObserver(update).observe(sel,{childList:true,subtree:true,characterData:true});
  sel.addEventListener("change",update);
  update();
  const open=()=>{
    if(floating&&floating.anchor===btn){closeFloating();return}
    const menu=document.createElement("div");menu.className="float-menu";menu.setAttribute("role","listbox");
    [...sel.options].forEach((o,i)=>{
      const it=document.createElement("button");it.type="button";
      const chosen=i===sel.selectedIndex;
      it.className="float-item"+(chosen?" selected":"");it.setAttribute("role","option");it.setAttribute("aria-selected",String(chosen));
      const t=document.createElement("span");t.textContent=o.textContent;it.append(t);
      it.onclick=()=>{closeFloating();if(sel.selectedIndex!==i){sel.selectedIndex=i;update();sel.dispatchEvent(new Event("change"))}btn.focus()};
      menu.append(it);
    });
    menuKeys(menu);
    openFloating(btn,menu,{matchWidth:true,onClose:()=>btn.setAttribute("aria-expanded","false")});
    btn.setAttribute("aria-expanded","true");
    const cur=menu.querySelector(".selected")||menu.firstElementChild;
    if(cur){cur.focus({preventScroll:true});cur.scrollIntoView({block:"nearest"})}
  };
  btn.onclick=open;
  btn.addEventListener("keydown",e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();open()}});
}

/* ---------- dialogs (replace browser confirm / prompt) ---------- */
function openModal({title,message="",input=null,confirmText="Ок",cancelText="Отмена",danger=false}){
  closeFloating();
  return new Promise(resolve=>{
    const prev=document.activeElement;
    const back=document.createElement("div");back.className="modal-backdrop";
    const box=document.createElement("div");box.className="modal";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");
    const h=document.createElement("h3");h.textContent=title;box.append(h);
    if(message){const p=document.createElement("p");p.textContent=message;box.append(p)}
    let field=null;
    if(input){
      field=document.createElement("input");field.className="modal-input";field.value=input.value||"";
      field.placeholder=input.placeholder||"";field.maxLength=input.maxLength||120;field.setAttribute("aria-label",title);box.append(field);
    }
    const actions=document.createElement("div");actions.className="modal-actions";
    const cancel=document.createElement("button");cancel.type="button";cancel.className="set-button";cancel.textContent=cancelText;
    const ok=document.createElement("button");ok.type="button";ok.className="set-button "+(danger?"danger":"primary");ok.textContent=confirmText;
    actions.append(cancel,ok);box.append(actions);back.append(box);document.body.append(back);
    const finish=v=>{document.removeEventListener("keydown",onKey,true);back.remove();if(prev&&prev.focus)prev.focus();resolve(v)};
    const accept=()=>finish(field?field.value:true);
    const reject=()=>finish(field?null:false);
    function onKey(e){
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();reject();return}
      if(e.key==="Enter"&&field&&document.activeElement===field){e.preventDefault();accept();return}
      if(e.key==="Tab"){
        const f=[...box.querySelectorAll("input,button")];const i=f.indexOf(document.activeElement);
        e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus();
      }
    }
    document.addEventListener("keydown",onKey,true);
    back.addEventListener("pointerdown",e=>{if(e.target===back)reject()});
    cancel.onclick=reject;ok.onclick=accept;
    if(field){field.focus();field.select()}else (danger?cancel:ok).focus();
  });
}
const uiConfirm=opts=>openModal(opts);
async function uiPrompt(opts){const v=await openModal({...opts,input:{value:opts.value,placeholder:opts.placeholder}});return v===null?null:v.trim()}

/* ---------- chat actions (sidebar and history share them) ---------- */
async function renameChat(chat){
  const name=await uiPrompt({title:"Переименовать чат",value:chat.title||"",placeholder:"Название чата",confirmText:"Сохранить"});
  if(!name||name===chat.title)return;
  const r=await api().rename_chat(chat.id,name);
  if(r&&r.ok){state.chats=await api().get_chats();renderHistory();renderSidebarChats();toast("Название изменено")}
  else toast((r&&r.error)||"Не удалось переименовать чат");
}
async function deleteChat(chat){
  const ok=await uiConfirm({title:"Удалить чат?",message:`«${chat.title||"Новый чат"}» будет удалён без возможности восстановления.`,confirmText:"Удалить",danger:true});
  if(!ok)return;
  await api().delete_chat(chat.id);
  state.chats=await api().get_chats();renderHistory();renderSidebarChats();
  if(state.chatId===chat.id)newChat();
  toast("Чат удалён");
}
function openChatMenu(anchor,chat){
  if(floating&&floating.anchor===anchor){closeFloating();return}
  const menu=document.createElement("div");menu.className="float-menu";menu.setAttribute("role","menu");
  const item=(label,icon,cls,fn)=>{
    const b=document.createElement("button");b.type="button";b.className="float-item "+cls;b.setAttribute("role","menuitem");
    b.innerHTML=icon+"<span></span>";b.lastChild.textContent=label;b.onclick=()=>{closeFloating();fn()};return b;
  };
  menu.append(item("Переименовать",ICON_EDIT,"",()=>renameChat(chat)),item("Удалить",ICON_TRASH,"danger",()=>deleteChat(chat)));
  menuKeys(menu);
  openFloating(anchor,menu,{align:"right"});
  menu.firstElementChild.focus({preventScroll:true});
}

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

async function copyText(text) {
  text = String(text ?? "");
  try {
    if (api() && api().copy_text) {
      const r = await api().copy_text(text);
      if (r && r.ok) return true;
    }
  } catch (e) {}
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;left:-9999px;top:0";
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e2) {
      return false;
    }
  }
}

async function pasteIntoPrompt() {
  const ta = $("promptInput");
  if (!ta) return;
  let text = "";
  try {
    if (api() && api().get_clipboard) {
      const r = await api().get_clipboard();
      if (r && r.ok) text = r.text || "";
    }
  } catch (e) {}
  if (!text) {
    try { text = await navigator.clipboard.readText(); } catch (e) {}
  }
  if (!text) return;
  const start = ta.selectionStart || 0;
  const end = ta.selectionEnd || 0;
  const v = ta.value || "";
  ta.value = v.slice(0, start) + text + v.slice(end);
  const pos = start + text.length;
  ta.selectionStart = ta.selectionEnd = pos;
  autoGrow();
  ta.focus();
}

function stopTtsPlayback() {
  try {
    if (state.ttsAudio) {
      state.ttsAudio.pause();
      state.ttsAudio.src = "";
      state.ttsAudio = null;
    }
  } catch (e) {}
  state.ttsPlaying = false;
  try { if (api() && api().stop_speak) api().stop_speak(); } catch (e) {}
}

function safe(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function markdown(text) {
  let s = safe(text);
  const blocks = [];
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_,lang,code) => {
    blocks.push(`<pre><code>${code.trim()}</code></pre>`); return `@@BLOCK${blocks.length-1}@@`;
  });
  s = s.replace(/^### (.+)$/gm,'<h3>$1</h3>').replace(/^## (.+)$/gm,'<h2>$1</h2>').replace(/^# (.+)$/gm,'<h1>$1</h1>');
  s = s.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*(.+?)\*/g,'<em>$1</em>').replace(/`([^`]+)`/g,'<code>$1</code>');
  s = s.replace(/(?:^|\n)[-*] (.+)/g, (m,x)=>`\n<li>${x}</li>`).replace(/(?:^|\n)(\d+)\. (.+)/g,(m,n,x)=>`\n<li>${x}</li>`);
  s = s.split(/\n{2,}/).map(part => {
    if (/^@@BLOCK\d+@@$/.test(part)) return part;
    if (/^(<h[1-3]>|<li>)/.test(part)) return part;
    return `<p>${part.replace(/\n/g,'<br>')}</p>`;
  }).join('');
  s = s.replace(/(<li>[\s\S]*?<\/li>)+/g,m=>`<ul>${m}</ul>`);
  return s.replace(/@@BLOCK(\d+)@@/g,(_,i)=>blocks[Number(i)]);
}
function setView(name) {
  state.currentView = name;
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`view-${name}`));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  const titles = {chat:["Чат","Ваш локальный AI-помощник"],models:["Модели","Управление локальными моделями"],history:["История","Ваши разговоры"],settings:["Настройки","Параметры приложения"]};
  $("pageTitle").textContent=titles[name][0]; $("pageSubtitle").textContent=titles[name][1];
  if(name==="history") renderHistory();
  if(name==="models") renderModels();
  if(name==="settings") syncSegmented(true);
  document.querySelectorAll(".nav-menu .nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  closeNavMenu();
}
function renderWelcome() {
  const welcome = $("welcome");
  const messages = $("messages");
  if (messages) messages.innerHTML = "";
  if (state.history.length) {
    if (welcome) welcome.style.display = "none";
    state.history.forEach((m,i)=>appendMessage(m.role,m.content||"",m,i,false));
  } else if (welcome) {
    welcome.style.display = "block";
  }
  const sc = $("chatScroll");
  if (sc) sc.scrollTop = sc.scrollHeight;
}
function appendMessage(role, content, data={}, index=-1, live=true) {
  $("welcome").style.display="none";
  const wrap=document.createElement("div"); wrap.className=`message ${role}`;
  const avatar=document.createElement("div"); avatar.className="message-avatar"; avatar.textContent=role==="user"?"Я":"K";
  const main=document.createElement("div"); main.className="message-main";
  const body=document.createElement("div"); body.className="message-content"; body.innerHTML=role==="assistant"?markdown(content):safe(content).replace(/\n/g,"<br>");
  if(role==="user" && data.image_names?.length) data.image_names.forEach(n=>{const f=document.createElement("span");f.className="message-file";f.textContent="▧ "+n;body.append(f)});
  if(role==="user" && data.files?.length) data.files.forEach(n=>{const f=document.createElement("span");f.className="message-file";f.textContent="▤ "+n.name;body.append(f)});
  main.append(body);
  const actions=document.createElement("div"); actions.className="message-actions";
  if(role==="assistant"){
    const copy=document.createElement("button");copy.textContent="Копировать";copy.onclick=async()=>{if(await copyText(content||state.liveBody?.dataset?.raw||""))toast("Скопировано");else toast("Не удалось скопировать")};
    const speak=document.createElement("button");speak.textContent="Озвучить";speak.onclick=async()=>{if(state.ttsPlaying){stopTtsPlayback();speak.textContent="Озвучить";toast("Озвучка остановлена");return}speak.textContent="Стоп";await speakText(content);if(!state.ttsPlaying)speak.textContent="Озвучить";};
    const regen=document.createElement("button");regen.textContent="Повторить";regen.onclick=()=>regenerate(index);
    actions.append(copy,speak,regen);
  } else {
    const edit=document.createElement("button");edit.textContent="Изменить";edit.onclick=()=>editMessage(index);
    actions.append(edit);
  }
  main.append(actions); wrap.append(avatar,main); $("messages").append(wrap);
  if(live) $("chatScroll").scrollTop=$("chatScroll").scrollHeight;
  return {body,wrap};
}
function syncModelSelect() {
  const select=$("modelSelect"); const previous=state.settings.model||select.value;
  select.innerHTML="";
  const installed=state.models.filter(m=>m.installed);
  const choices=installed.length?installed:state.models;
  if(!choices.length){select.innerHTML='<option value="">Нет моделей — откройте «Модели»</option>';return;}
  choices.forEach(m=>{const o=document.createElement("option");o.value=m.id;o.textContent=m.name;select.append(o)});
  if(choices.some(m=>m.id===previous))select.value=previous;
  else select.value=choices[0].id;
  state.settings.model=select.value;
}
function renderModels() {
  const grid=$("modelGrid");grid.innerHTML="";
  if(!state.models.length){
    const info=state.bootstrap?.model_catalog||{};
    grid.innerHTML=`<div class="empty-state">Модели не найдены.<br><br>${safe(info.error||"Проверьте наличие models.json рядом с main.py.")}<br><small>Путь каталога: ${safe(info.path||"не определён")}</small></div>`;
    return;
  }
  state.models.forEach(m=>{
    const card=document.createElement("article");card.className="model-card";
    card.innerHTML=`<h3>${safe(m.name)} <span class="model-tag">${safe(m.category||"Ollama")}</span></h3><p>${safe(m.description||"Локальная языковая модель.")}</p><div class="model-meta">${safe(m.size||"—")} · ${safe(m.memory||"")}${m.vision?" · Vision":""}</div><div class="model-card-actions"><button class="${m.installed?'secondary-button':'primary-button'}" data-action="${m.installed?'delete':'pull'}">${m.installed?'Удалить':'Установить'}</button><span class="progress-label" id="status-${safe(m.id)}">${m.installed?'Установлена':''}</span></div><div class="progress"><i id="progress-${safe(m.id)}"></i></div>`;
    card.querySelector("button").onclick=async()=>{
      if(m.installed){if(!await uiConfirm({title:"Удалить модель?",message:`${m.name} будет удалена с компьютера.`,confirmText:"Удалить",danger:true}))return;const r=await api().delete_model(m.id);if(!r.ok)toast(r.error);else{state.models=r.models;syncModelSelect();renderModels();toast("Модель удалена")}}
      else {const r=await api().pull_model(m.id);if(r.ok)toast("Загрузка модели началась");}
    };
    grid.append(card);
  });
}
function renderSidebarChats() {
  const list=$("sidebarChatList");
  if(!list) return;
  const chats=[...state.chats].sort((a,b)=>(b.updated||0)-(a.updated||0));
  $("sidebarChatCount").textContent=String(chats.length);
  list.innerHTML="";
  if(!chats.length){list.innerHTML='<div class="sidebar-empty">Здесь появятся ваши разговоры</div>';return;}
  chats.forEach(chat=>{
    const row=document.createElement("div");row.className="sidebar-chat-row";
    const item=document.createElement("button");
    item.className="sidebar-chat"+(chat.id===state.chatId?" active":"");
    item.type="button";
    item.title=chat.title||"Новый чат";
    const title=document.createElement("span");title.className="sidebar-chat-title";title.textContent=chat.title||"Новый чат";
    const count=document.createElement("small");count.textContent=String((chat.messages||[]).length);
    item.append(title,count);
    item.onclick=()=>openChat(chat);
    const dots=document.createElement("button");dots.type="button";dots.className="chat-dots";
    dots.title="Действия";dots.setAttribute("aria-label","Действия с чатом «"+(chat.title||"Новый чат")+"»");dots.setAttribute("aria-haspopup","menu");
    dots.textContent="•••";
    dots.onclick=e=>{e.stopPropagation();openChatMenu(dots,chat)};
    row.append(item,dots);list.append(row);
  });
}
function closeNavMenu(){
  const menu=$("navMenu"),toggle=$("navMenuToggle");
  if(menu) menu.hidden=true;
  if(toggle) toggle.setAttribute("aria-expanded","false");
}
function toggleNavMenu(){
  const menu=$("navMenu"),toggle=$("navMenuToggle");
  if(!menu||!toggle)return;
  menu.hidden=!menu.hidden;
  toggle.setAttribute("aria-expanded",String(!menu.hidden));
}

function renderHistory() {
  const q=$("historySearch").value.toLowerCase();const list=$("historyList");list.innerHTML="";
  const chats=state.chats.filter(c=>!q||c.title.toLowerCase().includes(q)||(c.messages||[]).some(m=>(m.content||"").toLowerCase().includes(q)));
  if(!chats.length){list.innerHTML='<div class="empty-state">История пуста или ничего не найдено.</div>';return;}
  chats.forEach(chat=>{
    const item=document.createElement("div");item.className="history-item";
    const count=(chat.messages||[]).length;const date=chat.updated?new Date(chat.updated*1000).toLocaleString():"";
    item.innerHTML=`<div class="history-icon">◷</div><div class="history-info"><b>${safe(chat.title)}</b><small>${safe(date)} · ${count} сообщений</small></div><div class="history-actions"><button data-act="open">Открыть</button><button data-act="rename">Имя</button><button data-act="export">Экспорт</button><button data-act="delete">Удалить</button></div>`;
    item.querySelector('[data-act="open"]').onclick=()=>openChat(chat);
    item.querySelector('[data-act="rename"]').onclick=()=>renameChat(chat);
    item.querySelector('[data-act="export"]').onclick=async()=>{const r=await api().export_chat(chat.id);if(r.ok)downloadText(r.text,(r.filename||"chat")+".md")};
    item.querySelector('[data-act="delete"]').onclick=()=>deleteChat(chat);
    list.append(item);
  });
}
function downloadText(text,name){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));a.download=name;a.click();URL.revokeObjectURL(a.href)}
function openChat(chat){state.chatId=chat.id;state.history=JSON.parse(JSON.stringify(chat.messages||[]));$("modelSelect").value=chat.model||$("modelSelect").value;renderWelcome();renderSidebarChats();setView("chat")}
function newChat(){if(state.generating)return;state.chatId=null;state.history=[];state.attachments=[];renderAttachments();renderWelcome();renderSidebarChats();setView("chat")}
function renderAttachments(){
  const box=$("attachments");box.innerHTML="";
  state.attachments.forEach((a,i)=>{
    const chip=document.createElement("div");chip.className="attachment-chip "+(a.preview?"is-image":"is-file");chip.title=a.name;
    if(a.preview){const img=document.createElement("img");img.src=a.preview;img.alt=a.name;chip.append(img)}
    else{const ico=document.createElement("span");ico.className="attachment-ico";ico.innerHTML=ICON_FILE;const nm=document.createElement("span");nm.className="attachment-name";nm.textContent=a.name;chip.append(ico,nm)}
    const rm=document.createElement("button");rm.type="button";rm.className="attachment-remove";rm.setAttribute("aria-label","Убрать "+a.name);rm.innerHTML=ICON_X;
    rm.onclick=()=>{if(a.preview)URL.revokeObjectURL(a.preview);state.attachments.splice(i,1);renderAttachments()};
    chip.append(rm);box.append(chip);
  });
}
function readFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({name:file.name,kind:file.type.startsWith("image/")?"image":"text",data:String(reader.result).split(",")[1],preview:file.type.startsWith("image/")?URL.createObjectURL(file):null});reader.onerror=reject;reader.readAsDataURL(file)})}
async function send() {
  if(state.generating){if(state.taskId)await api().stop_generation(state.taskId);return;}
  const text=$("promptInput").value.trim();if(!text&&!state.attachments.length)return;
  const model=$("modelSelect").value;if(!model){toast("Сначала установите или выберите модель.");setView("models");return}
  const attach=state.attachments;state.attachments=[];renderAttachments();
  const r=await api().send_message({model,content:text,attachments:attach.map(({name,kind,data})=>({name,kind,data})),history:state.history,chat_id:state.chatId});
  if(!r.ok){toast(r.error);state.attachments=attach;renderAttachments();return}
  attach.forEach(a=>{if(a.preview)URL.revokeObjectURL(a.preview)});
  state.taskId=r.task_id;state.chatId=r.chat_id||state.chatId;state.generating=true;state.lastUserText=text;$("promptInput").value="";autoGrow();renderSidebarChats();
  state.history.push(r.user_message);appendMessage("user",r.user_message.content,r.user_message,state.history.length-1);
  const assistant=appendMessage("assistant","Думаю…",{},state.history.length,true);assistant.body.innerHTML='<span class="typing">Думаю…</span>';
  state.liveBody=assistant.body;state.liveWrap=assistant.wrap;setSendState(true);
}
async function regenerate(index) {
  if(state.generating)return;
  const assistant=state.history[index];if(!assistant||assistant.role!=="assistant")return;
  let history=state.history.slice(0,index);state.history=history;renderWelcome();
  const lastUser=[...history].reverse().find(m=>m.role==="user");if(!lastUser)return;
  const r=await api().send_message({model:$("modelSelect").value,content:lastUser.content||"",attachments:[],history:history.slice(0,-1),chat_id:state.chatId});
  if(r.ok){state.taskId=r.task_id;state.generating=true;const m=appendMessage("assistant","Думаю…");state.liveBody=m.body;setSendState(true)}
}
function editMessage(index){const m=state.history[index];if(!m||m.role!=="user")return;$("promptInput").value=m.content||"";autoGrow();state.history=state.history.slice(0,index);renderWelcome();$("promptInput").focus()}
function handleChatEvent(type,detail) {
  if(!detail||detail.task_id!==state.taskId)return;
  if(type==="chat_chunk"){const text=detail.text;state.liveBody.dataset.raw=(state.liveBody.dataset.raw||"")+text;state.liveBody.innerHTML=markdown(state.liveBody.dataset.raw);$("chatScroll").scrollTop=$("chatScroll").scrollHeight}
  if(type==="chat_stage"&&!state.liveBody.dataset.raw){state.liveBody.innerHTML=`<span class="typing">${safe(detail.stage)}…</span>`}
  if(type==="chat_done"){
    state.chatId=detail.chat_id||state.chatId;
    const answer=detail.answer||state.liveBody.dataset.raw||"";state.liveBody.innerHTML=markdown(answer);state.history.push({role:"assistant",content:answer});state.lastAnswer=answer;
    if(detail.speed)$("contextInfo").textContent=`${detail.speed.toFixed(1)} ток/с`;
    if(detail.context_tokens)$("contextInfo").textContent+=` · контекст ~${detail.context_tokens.toLocaleString("ru-RU")} токенов`;
    state.taskId=null;state.generating=false;setSendState(false);$("chatScroll").scrollTop=$("chatScroll").scrollHeight;renderSidebarChats();
  }
  if(type==="chat_error"){state.liveBody.innerHTML=`<p class="error-text">Ошибка: ${safe(detail.error)}</p>`;state.taskId=null;state.generating=false;setSendState(false);toast(detail.error)}
}
function autoGrow(){const t=$("promptInput");t.style.height="auto";t.style.height=Math.min(t.scrollHeight,160)+"px"}
async function refreshMetrics(){if(!monitoringOn())return;try{const m=await api().get_metrics();applyMetricsPayload(m)}catch(e){}}
function applyTheme(theme){document.body.classList.toggle("light",theme==="light");$("settingTheme").value=theme;syncSegmented()}
async function setSetting(key,value){state.settings[key]=value;await api().update_setting(key,value)}
function setupSettings(){
  const s=state.settings;applyTheme(s.theme||"dark");
  $("settingKeep").value=s.keep_alive||"5 минут (по умолчанию)";
  $("settingContext").value=s.num_ctx_label||"Авто (по умолчанию)";
  $("settingCreativity").value=s.creativity||"Сбалансированно";syncSegmented();
  $("settingVoiceQuality").value=s.voice_quality||"Точнее (small, около 470 МБ)";
  $("settingVoiceLang").value=s.voice_lang||"Русский";
  $("settingAutoUpdates").checked=s.check_updates!==false;
  $("settingTtsVoice").innerHTML="";(state.bootstrap.tts.voices||[]).forEach(v=>{const o=document.createElement("option");o.textContent=v;$("settingTtsVoice").append(o)});
  $("settingTtsVoice").value=state.bootstrap.tts.voice;
  document.querySelectorAll("[data-metric]").forEach(c=>c.checked=(s.metrics||["cpu_load","gpu_load","ram","model"]).includes(c.dataset.metric));
  $("appVersion").textContent=state.bootstrap.app.version;
  $("voiceReadyText").textContent=state.bootstrap.voice.ready?"Whisper готов к работе.":"При первом использовании компоненты будут скачаны.";
}
async function speakText(text){
  if(state.ttsPlaying){stopTtsPlayback();toast("Озвучка остановлена");return}
  stopTtsPlayback();
  toast("Готовлю озвучивание…");
  const r=await api().speak(text);
  if(!r||!r.ok){if(r&&r.stopped)return;toast((r&&r.error)||"Ошибка озвучки");return}
  const audio=new Audio("data:audio/wav;base64,"+r.audio);
  state.ttsAudio=audio;state.ttsPlaying=true;
  audio.onended=()=>{state.ttsPlaying=false;state.ttsAudio=null};
  audio.onerror=()=>{state.ttsPlaying=false;state.ttsAudio=null;toast("Не удалось воспроизвести звук.")};
  try{await audio.play()}catch(e){state.ttsPlaying=false;toast("Не удалось воспроизвести звук.")}
}
async function startMic(){
  if(state.voiceStream){stopMic();return}
  if(!state.bootstrap.voice.ready){
    $("voiceNote").textContent="Подготавливаю локальное распознавание речи…";
    const r=await api().prepare_voice();
    if(!r.ok)toast(r.error||"Не удалось подготовить Whisper.");
    return;
  }
  try{
    state.voiceStream=await navigator.mediaDevices.getUserMedia({audio:true});
    const AC=window.AudioContext||window.webkitAudioContext;state.audioContext=new AC({sampleRate:16000});
    const source=state.audioContext.createMediaStreamSource(state.voiceStream);
    const processor=state.audioContext.createScriptProcessor(4096,1,1);state.voiceChunks=[];
    processor.onaudioprocess=e=>state.voiceChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    source.connect(processor);processor.connect(state.audioContext.destination);state.processor=processor;
    $("micButton").classList.add("recording");$("voiceNote").textContent="Идёт запись… нажмите микрофон, чтобы закончить.";
  }catch(e){toast("Не удалось включить микрофон: "+e.message)}
}
async function stopMic(){
  if(!state.voiceStream)return;
  state.processor.disconnect();state.voiceStream.getTracks().forEach(t=>t.stop());state.voiceStream=null;
  const chunks=state.voiceChunks;state.voiceChunks=[];const length=chunks.reduce((a,c)=>a+c.length,0);const samples=new Float32Array(length);let off=0;chunks.forEach(c=>{samples.set(c,off);off+=c.length});
  state.audioContext.close();$("micButton").classList.remove("recording");$("voiceNote").textContent="Распознаю речь локально…";
  const wav=encodeWav(samples,16000);let binary="";const bytes=new Uint8Array(wav);for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
  const r=await api().transcribe_audio(btoa(binary));$("voiceNote").textContent="Enter — отправить · Shift + Enter — новая строка";
  if(r.ok){$("promptInput").value=[$("promptInput").value.trim(),r.text].filter(Boolean).join(" ");autoGrow();$("promptInput").focus()}else toast(r.error);
}
function encodeWav(samples,rate){const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i))};write(0,"RIFF");view.setUint32(4,36+samples.length*2,true);write(8,"WAVE");write(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++){let s=Math.max(-1,Math.min(1,samples[i]));view.setInt16(44+i*2,s<0?s*0x8000:s*0x7fff,true)}return buffer}
let metricsTimer=null;
function monitoringOn(){return state.settings.monitoring===true}
function applyMetricsPayload(m){
  if(!m||!monitoringOn())return;
  try{
    const map=[["cpu_load","metricCpu","barCpu"],["gpu_load","metricGpu","barGpu"],["ram","metricRam","barRam"]];
    map.forEach(([k,label,bar])=>{
      const val=m[k]||"—";
      const el=$(label); if(!el)return;
      el.textContent=val;
      const barEl=$(bar); if(barEl) barEl.style.width=`${parseFloat(val)||0}%`;
      const card=el.closest(".metric-card");
      if(card) card.style.display=(state.settings.metrics||["cpu_load","gpu_load","ram","model"]).includes(k)?"":"none";
    });
    const mm=$("metricModel");
    if(mm){
      mm.style.display=(state.settings.metrics||["cpu_load","gpu_load","ram","model"]).includes("model")?"":"none";
      mm.textContent=m.model||"Модель: не загружена";
    }
  }catch(e){}
}
function applyMonitoring(){
  const on=monitoringOn();
  $("monitorSection").hidden=!on;
  $("settingMonitoring").checked=on;
  $("metricOptions").classList.toggle("is-disabled",!on);
  document.querySelectorAll("[data-metric]").forEach(c=>c.disabled=!on);
  clearInterval(metricsTimer);metricsTimer=null;
  if(on){refreshMetrics();metricsTimer=setInterval(refreshMetrics,500)}
}
function syncSegmented(instant=false){
  document.querySelectorAll(".seg").forEach(seg=>{
    const sel=$(seg.dataset.for);
    let thumb=seg.querySelector(".seg-thumb");
    if(!thumb){thumb=document.createElement("span");thumb.className="seg-thumb";seg.prepend(thumb)}
    let active=null;
    seg.querySelectorAll("button").forEach(b=>{const on=b.dataset.value===sel.value;b.classList.toggle("active",on);if(on)active=b});
    if(!active||!active.offsetWidth)return;
    const animate=thumb.dataset.placed==="1"&&!instant;
    thumb.style.transition=animate?"":"none";
    thumb.style.width=active.offsetWidth+"px";thumb.style.height=active.offsetHeight+"px";
    thumb.style.transform=`translate(${active.offsetLeft}px,${active.offsetTop}px)`;
    thumb.dataset.placed="1";
    if(!animate){void thumb.offsetWidth;thumb.style.transition=""}
  });
}
function showSettingsTab(name){
  document.querySelectorAll(".settings-tab").forEach(t=>t.classList.toggle("active",t.dataset.tab===name));
  document.querySelectorAll(".settings-panel").forEach(p=>p.classList.toggle("active",p.id==="settings-"+name));
  syncSegmented(true);
}
async function init(){
  if(!api()){toast("Не найден Python bridge. Запускайте приложение через main.py.");return}
  state.bootstrap=await api().bootstrap();state.settings=state.bootstrap.settings||{};state.chats=state.bootstrap.chats||[];state.models=state.bootstrap.models||[];
  syncModelSelect();setupSettings();renderWelcome();renderModels();renderSidebarChats();
  if(!state.models.length && state.bootstrap.model_catalog?.error){
    toast("Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок.");
    console.error("Kernel AI model catalogue:", state.bootstrap.model_catalog);
  }
  $("connectionDot").classList.toggle("online",state.bootstrap.ollama.running);$("connectionText").textContent=state.bootstrap.ollama.running?"Ollama подключена":"Ollama не запущена";
  $("installOllama").hidden=state.bootstrap.ollama.installed;
  if(!state.bootstrap.ollama.installed){toast("Ollama не установлена. Её можно установить со страницы моделей.");}
  applyMonitoring();
}
window.addEventListener("chat_chunk",e=>handleChatEvent("chat_chunk",e.detail));
window.addEventListener("chat_stage",e=>handleChatEvent("chat_stage",e.detail));
window.addEventListener("chat_done",e=>handleChatEvent("chat_done",e.detail));
window.addEventListener("chat_error",e=>handleChatEvent("chat_error",e.detail));
window.addEventListener("history_changed",e=>{state.chats=e.detail||[];if(state.chatId&&!state.generating){const c=state.chats.find(x=>x.id===state.chatId);if(c)state.history=JSON.parse(JSON.stringify(c.messages||[]))}renderHistory();renderSidebarChats()});
window.addEventListener("model_progress",e=>{const d=e.detail;const p=$("progress-"+CSS.escape(d.id));const s=$("status-"+CSS.escape(d.id));if(p&&d.progress!==null)p.style.width=(d.progress*100)+"%";if(s)s.textContent=d.text||""});
window.addEventListener("model_operation_done",e=>{const d=e.detail;state.models=d.models||[];syncModelSelect();renderModels();toast(d.ok?"Операция с моделью завершена":d.error||"Ошибка модели")});
window.addEventListener("voice_install_status",e=>{$("voiceNote").textContent=e.detail.text||"Установка Whisper…"});
window.addEventListener("voice_install_done",e=>{
  if(e.detail.ok){state.bootstrap.voice.ready=true;$("voiceReadyText").textContent="Whisper готов к работе.";if(($("voiceNote").textContent||"").includes("Подготавливаю")||($("voiceNote").textContent||"").includes("Установка"))$("voiceNote").textContent="Whisper установлен. Нажмите микрофон ещё раз."}
  else if(e.detail.error){toast("Не удалось установить Whisper: "+e.detail.error);$("voiceNote").textContent="Голосовой ввод пока недоступен."}
});
window.addEventListener("setup_status",e=>toast(e.detail.text));
window.addEventListener("setup_progress",e=>{});
window.addEventListener("setup_done",e=>toast(e.detail.ok?"Ollama установлена":"Ошибка установки: "+e.detail.error));
document.querySelectorAll(".nav-menu .nav-item").forEach(b=>b.onclick=()=>setView(b.dataset.view));
$("navMenuToggle").onclick=toggleNavMenu;
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".profile-menu-wrap"))closeNavMenu()});
$("windowMinimize").onclick=()=>api().minimize_window();
$("windowMaximize").onclick=()=>api().toggle_maximize();
$("windowClose").onclick=()=>api().close_window();
$("windowDragRegion").ondblclick=()=>api().toggle_maximize();
$("newChat").onclick=newChat;
if($("sidebarCollapse")) $("sidebarCollapse").onclick=()=>{
  document.body.classList.toggle("sidebar-collapsed");
  const on=document.body.classList.contains("sidebar-collapsed");
  $("sidebarCollapse").title=on?"Показать список чатов":"Скрыть список чатов";
};

$("themeToggle").onclick=async()=>{const theme=document.body.classList.contains("light")?"dark":"light";applyTheme(theme);await setSetting("theme",theme)};
$("modelSelect").onchange=()=>setSetting("model",$("modelSelect").value);
$("sendButton").onclick=send;$("promptInput").addEventListener("input",autoGrow);
$("promptInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send()}});
$("attachButton").onclick=()=>$("fileInput").click();
$("fileInput").onchange=async e=>{for(const f of e.target.files){if(state.attachments.length>=4){toast("Можно прикрепить не более четырёх файлов.");break}if(f.size>25*1024*1024){toast(`${f.name}: файл больше 25 МБ.`);continue}state.attachments.push(await readFile(f))}renderAttachments();e.target.value=""};
document.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{$("promptInput").value=b.dataset.prompt;autoGrow();$("promptInput").focus()});
$("historySearch").oninput=renderHistory;$("refreshModels").onclick=async()=>{state.models=await api().get_models();syncModelSelect();renderModels()};
$("installOllama").onclick=async()=>{await api().install_ollama();toast("Установка Ollama запущена.")};
$("customPull").onclick=async()=>{const id=$("customModelName").value.trim();if(!id)return toast("Введите имя модели.");await api().pull_model(id);toast("Загрузка началась.")};
$("settingTheme").onchange=e=>{applyTheme(e.target.value);setSetting("theme",e.target.value)};
$("settingKeep").onchange=e=>setSetting("keep_alive",e.target.value);
$("settingContext").onchange=e=>setSetting("num_ctx_label",e.target.value);
$("settingCreativity").onchange=e=>setSetting("creativity",e.target.value);
$("settingVoiceQuality").onchange=e=>setSetting("voice_quality",e.target.value);
$("settingVoiceLang").onchange=e=>setSetting("voice_lang",e.target.value);
$("settingTtsVoice").onchange=e=>setSetting("tts_voice",e.target.value);
$("settingAutoUpdates").onchange=e=>setSetting("check_updates",e.target.checked);
document.querySelectorAll("[data-metric]").forEach(c=>c.onchange=()=>setSetting("metrics",[...document.querySelectorAll("[data-metric]:checked")].map(x=>x.dataset.metric)));
$("freeMemory").onclick=async()=>{const r=await api().free_memory();toast(`Выгружено моделей: ${r.count}`)};
$("checkUpdates").onclick=async()=>{const r=await api().check_updates();$("updateStatus").textContent=r.ok?(r.update?`Доступна версия ${r.update.version}. Установка обновления пока требует отдельной проверки.`:"У вас актуальная версия."):"Ошибка: "+r.error};
$("copyLog").onclick=async()=>{const r=await api().get_log();if(await copyText(r.text||""))toast("Журнал скопирован");else toast("Не удалось скопировать журнал")};
$("openLog").onclick=async()=>{const r=await api().open_log_folder();if(!r.ok)toast(r.error)};
$("testVoice").onclick=()=>speakText("Привет! Это проверка озвучивания Kernel AI.");
$("micButton").onclick=startMic;
$("settingMonitoring").onchange=e=>{setSetting("monitoring",e.target.checked);applyMonitoring()};
document.querySelectorAll(".seg button").forEach(b=>b.onclick=()=>{const sel=$(b.parentElement.dataset.for);sel.value=b.dataset.value;sel.dispatchEvent(new Event("change"));syncSegmented()});
document.querySelectorAll(".settings-tab").forEach(t=>t.onclick=()=>showSettingsTab(t.dataset.tab));
document.querySelectorAll("select.set-select").forEach(enhanceSelect);
window.addEventListener("metrics",e=>applyMetricsPayload(e.detail));
window.addEventListener("ollama_status",e=>{
  const d=e.detail||{};
  if(state.bootstrap) state.bootstrap.ollama=d;
  const dot=$("connectionDot"), txt=$("connectionText");
  if(dot) dot.classList.toggle("online", !!d.running);
  if(txt) txt.textContent=d.running?"Ollama подключена":(d.installed?"Ollama не запущена":"Ollama не установлена");
  const inst=$("installOllama"); if(inst) inst.hidden=!!d.installed;
});

window.addEventListener("tts_stopped",()=>stopTtsPlayback());

/* keydown-copy-paste */
document.addEventListener("keydown", async (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;
  const key = e.key.toLowerCase();
  if (key === "c" || key === "с") { // с — русская раскладка
    const sel = window.getSelection && String(window.getSelection());
    if (sel && sel.trim()) {
      e.preventDefault();
      if (await copyText(sel)) toast("Скопировано");
      return;
    }
  }
  if (key === "v" || key === "м") {
    const t = e.target;
    if (t && (t.id === "promptInput" || t.tagName === "TEXTAREA" || t.tagName === "INPUT")) {
      e.preventDefault();
      await pasteIntoPrompt();
    }
  }
  if (key === "a" || key === "ф") {
    /* native select-all is fine */
  }
});

document.addEventListener("copy", async (e) => {
  const sel = window.getSelection && String(window.getSelection());
  if (!sel) return;
  try {
    if (api() && api().copy_text) {
      e.preventDefault();
      await api().copy_text(sel);
      if (e.clipboardData) e.clipboardData.setData("text/plain", sel);
    }
  } catch (err) {}
});

async function boot() {
  // ждём мост Python до 15 с (http:// + onefile иногда стартует с задержкой)
  for (let i = 0; i < 60; i++) {
    if (api()) break;
    await new Promise(r => setTimeout(r, 250));
  }
  if (!api()) {
    toast("Не найден Python bridge. Запустите через Kernel_AI.exe / main.py.");
    return;
  }
  try { await init(); }
  catch (e) {
    console.error(e);
    toast("Ошибка запуска: " + (e && e.message ? e.message : e));
  }
}
window.addEventListener("pywebviewready", boot);
// запасной путь, если событие не пришло
setTimeout(() => { if (!state.bootstrap) boot(); }, 800);

