"use strict";
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const KEY = "reviewSummariser.v1";
let CFG, S, busy = false, stop = false;
let ui = {q:"", sent:"", theme:"", status:"pending", sel:null, ver:"v3", n:20};

const fresh = () => ({reviews:[], an:{}, drafts:{}, runs:[], log:[], prompts:null, mode:"demo", theme:"light"});
function save(){ try{localStorage.setItem(KEY, JSON.stringify(S))}catch(e){} }
function load(){ try{return JSON.parse(localStorage.getItem(KEY))}catch(e){return null} }
function toast(m, err){const d=document.createElement("div");d.textContent=m;if(err)d.className="err";$("#toast").append(d);setTimeout(()=>d.remove(),err?9000:3000)}
function log(action, id){S.log.unshift({t:new Date().toISOString(), action, id}); S.log=S.log.slice(0,500)}
async function api(path, body){
  const r = await fetch(path, body ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)} : undefined);
  const j = await r.json().catch(()=>({error:"Server error "+r.status}));
  if(!r.ok) throw new Error(j.error || "Request failed"); return j;
}

/* ---------- AI jobs ---------- */
async function job(task, list, ver, label, onResult, extra={}){
  if(busy){toast("Please wait for the current task to finish",true);return false}
  if(S.mode==="ai" && !CFG.hasKey){toast("Add your Gemini API key in Settings, or switch to Demo",true);location.hash="settings";return false}
  busy=true; stop=false; let done=0, model="", missed=0;
  const size = 10, mode=S.mode; $("#busy").hidden=false;
  try{
    for(let i=0;i<list.length && !stop;i+=size){
      const chunk=list.slice(i,i+size);
      $("#busyText").textContent=`${label}: ${done} / ${list.length}`; $("#busyBar").style.width=(100*done/list.length)+"%";
      const reviews=chunk.map(r=>({id:r.id,type:r.type,business:r.business,review:r.review,...(task==="draft"?pick(S.an[r.id]):{})}));
      const res=await api("/api/"+task,{reviews,instructions:S.prompts[ver][task],mode,...extra});
      model=res.model; res.results.forEach(x=>onResult(x,model)); missed+=chunk.length-res.results.length;
      done+=chunk.length; save(); render();
    }
    if(missed) toast(`${missed} review(s) got no answer from the model. Run again to retry them.`,true);
    return {model,mode,complete:done>=list.length&&!missed};
  }catch(e){toast(e.message,true);return false}
  finally{busy=false;$("#busy").hidden=true;save();render()}
}
const pick = a => a ? {sentiment:a.sentiment,themes:a.themes,urgent:a.urgent} : {};
async function analyzeAll(redo){
  if(!S.reviews.length) return toast("Load reviews first",true);
  const list=S.reviews.filter(r=>redo||!S.an[r.id]);
  if(!list.length) return toast("Everything is already analysed");
  const ok=await job("analyze",list,ui.ver,"Grouping reviews into themes",(x,m)=>{S.an[x.id]={...x,ver:ui.ver,model:m}});
  if(ok){log(`Analysed ${list.length} reviews (${ui.ver}, ${ok.model})`,"-");if(ok.complete){addRun(ui.ver,list,S.an,ok);toast("Analysis complete")}save();render()}
}
function newDraft(x,model){S.drafts[x.id]={text:x.reply,original:x.reply,status:"pending",ver:ui.ver,model,rating:0,reason:""};log("Draft generated",x.id)}
async function draftAll(){
  const list=S.reviews.filter(r=>S.an[r.id]&&!S.drafts[r.id]);
  if(!list.length) return toast(Object.keys(S.an).length?"All analysed reviews already have drafts":"Analyse the reviews first",true);
  if(await job("draft",list,ui.ver,"Drafting replies",newDraft)) location.hash="queue";
}

/* ---------- Checks and metrics ---------- */
function checks(text, a){
  const words=text.trim().split(/\s+/).filter(Boolean).length, c=[];
  const add=(name,ok,hard)=>c.push({name,ok,hard});
  add(`Length ${words} words (40-90)`, words>=40&&words<=90);
  add("No promise of refund / freebie", !/refund|discount|free of|free (meal|dinner|night|stay)|complimentary|compensat|voucher|on the house/i.test(text), true);
  add("No unfilled placeholder", !/\[[^\]]*\]|\{[^}]*\}|<[^>]*>/.test(text), true);
  add("No contact detail to verify", !/\S+@\S+\.\w+|\d[\d\s-]{7,}\d/.test(text), true);
  add("Apology when needed", !a||a.sentiment==="positive"||/sorry|apolog|regret/i.test(text));
  add("Sign-off present", /Guest Relations Team\s*$/i.test(text.trim()));
  return c;
}
const gold = r => r.gold_sentiment ? {s:r.gold_sentiment, t:String(r.gold_themes||"").split("|").filter(Boolean)} : null;
function score(list, an){
  let n=0,s=0,tp=0,fp=0,fn=0,exact=0; const per={}, errors=[];
  list.forEach(r=>{const g=gold(r),a=an[r.id]; if(!g||!a) return; n++; if(a.sentiment===g.s)s++;
    let bad=a.sentiment!==g.s;
    CFG.themes.forEach(t=>{const G=g.t.includes(t),P=a.themes.includes(t);per[t]??={tp:0,fp:0,fn:0};
      if(G&&P){tp++;per[t].tp++} else if(P){fp++;per[t].fp++;bad=true} else if(G){fn++;per[t].fn++;bad=true}});
    if(!bad)exact++; else errors.push({r,a,g});
  });
  const f=(tp,fp,fn)=>tp?2*tp/(2*tp+fp+fn):0;
  return {n,sent:n?s/n:0,p:tp+fp?tp/(tp+fp):0,r:tp+fn?tp/(tp+fn):0,f1:f(tp,fp,fn),exact:n?exact/n:0,
    per:Object.entries(per).filter(([,v])=>v.tp+v.fp+v.fn).map(([t,v])=>[t,f(v.tp,v.fp,v.fn)]),errors};
}
function addRun(ver,list,an,info){
  const m=score(list,an); if(!m.n) return;
  S.runs.unshift({t:new Date().toLocaleString(),ver,model:info.model,n:m.n,sent:m.sent,p:m.p,r:m.r,f1:m.f1,exact:m.exact});
}
async function experiment(){
  const labelled=S.reviews.filter(gold); if(!labelled.length) return toast("No labelled reviews. Load the sample or label some in the Reviews page.",true);
  const step=Math.max(1,labelled.length/ui.n), list=[]; for(let i=0;i<labelled.length&&list.length<ui.n;i+=step) list.push(labelled[Math.floor(i)]);
  const out={}, ok=await job("analyze",list,ui.ver,"Testing "+ui.ver,x=>out[x.id]=x);
  if(ok&&ok.complete){addRun(ui.ver,list,out,ok);ui.last={ver:ui.ver,m:score(list,out)};save();render();toast("Experiment recorded")}
}

/* ---------- Data ---------- */
async function loadSample(){
  if(S.reviews.length&&!confirm("Replace the current reviews, analysis and drafts?")) return;
  S.reviews=await api("/api/sample"); S.an={};S.drafts={};S.runs=[];ui.sel=ui.last=null;log("Loaded 100 sample reviews","-");save();render();toast("100 sample reviews loaded")
}
function parseCSV(t){
  const rows=[];let row=[],v="",q=false;
  for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){v+='"';i++}else q=false}else v+=c}
    else if(c==='"')q=true; else if(c===","){row.push(v);v=""}
    else if(c==="\n"){row.push(v.replace(/\r$/,""));rows.push(row);row=[];v=""} else v+=c}
  if(v||row.length){row.push(v);rows.push(row)} return rows.filter(r=>r.some(x=>x.trim()));
}
$("#file").onchange=async e=>{
  const f=e.target.files[0]; if(!f)return; const [h,...rows]=parseCSV((await f.text()).replace(/^﻿/,"")); e.target.value="";
  const head=(h||[]).map(x=>x.trim().toLowerCase()), col=(...n)=>head.findIndex(x=>n.includes(x));
  const ti=col("review","text","review_text","reviews.text","content"); if(ti<0) return toast('CSV needs a column named "review" or "text"',true);
  const get=(r,...n)=>{const i=col(...n);return i<0?"":(r[i]||"").trim()};
  const list=rows.filter(r=>(r[ti]||"").trim()).slice(0,100).map((r,i)=>({id:"U"+String(i+1).padStart(3,"0"),review:r[ti].trim().slice(0,3000),rating:get(r,"rating","stars","reviews.rating"),business:get(r,"business","name","hotel_name","restaurant")||"Imported",type:get(r,"type")||"hospitality",gold_sentiment:get(r,"gold_sentiment").toLowerCase(),gold_themes:get(r,"gold_themes")}));
  if(S.reviews.length&&!confirm(`Replace current data with ${list.length} imported reviews?`))return;
  S.reviews=list;S.an={};S.drafts={};S.runs=[];ui.sel=ui.last=null;log(`Imported ${list.length} reviews`,"-");save();render();toast(`${list.length} reviews imported (limit 100)`);
};
function download(name,rows){
  const cell=v=>{v=String(v??"");if(/^[=+\-@]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'};
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob(["﻿"+rows.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv"}));a.download=name;a.click();
}
function exportApproved(){
  const rows=S.reviews.filter(r=>S.drafts[r.id]?.status==="approved").map(r=>[r.id,r.business,r.review,S.drafts[r.id].text]);
  if(!rows.length)return toast("Nothing approved yet",true); download("approved_replies.csv",[["id","business","review","approved_reply"],...rows]);
}

/* ---------- Views ---------- */
const head=(t,s,actions="")=>`<div class="head"><div><h1>${t}</h1><div class="sub">${s}</div></div><div class="row">${actions}</div></div>`;
const btn=(label,act,cls="",arg="")=>`<button class="btn ${cls}" data-act="${act}" data-arg="${esc(arg)}">${label}</button>`;
const stat=(v,l)=>`<div class="card stat"><b>${v}</b><span>${l}</span></div>`;
const pct=v=>Math.round(v*100)+"%";
const stars=n=>+n?`<span class="stars">${"★".repeat(Math.min(5,Math.round(n)))}${"☆".repeat(Math.max(0,5-Math.round(n)))}</span>`:"";
const tags=a=>a?`<span class="tag ${esc(a.sentiment)}">${esc(a.sentiment)}</span>${a.urgent?'<span class="tag urgent">⚠ urgent</span>':""}${a.themes.map(t=>`<span class="tag">${esc(t)}</span>`).join("")}`:'<span class="tag pending">not analysed</span>';
const empty=()=>`<div class="card empty"><h2>No reviews yet</h2><p>Load the 100 sample reviews or import your own CSV.</p><br><div class="row" style="justify-content:center">${btn("Load 100 sample reviews","sample")}${btn("Import CSV","import","ghost")}</div></div>`;
const counts=()=>{const d=Object.values(S.drafts),c=s=>d.filter(x=>x.status===s).length;return {all:d.length,pending:c("pending"),approved:c("approved"),rejected:c("rejected")}};
function groups(){return CFG.themes.map(t=>{const l=S.reviews.filter(r=>S.an[r.id]?.themes.includes(t)),c=s=>l.filter(r=>S.an[r.id].sentiment===s).length;return {t,l,pos:c("positive"),neg:c("negative"),mix:c("mixed")}}).filter(g=>g.l.length).sort((a,b)=>b.l.length-a.l.length)}

const V={
dashboard(){
  const a=Object.values(S.an),c=counts(),n=s=>a.filter(x=>x.sentiment===s).length,G=groups(),max=G[0]?.l.length||1;
  const P=a.length?100*n("positive")/a.length:0,N=a.length?100*n("negative")/a.length:0;
  const steps=[["1. Load",`${S.reviews.length} reviews`,S.reviews.length],["2. Analyse",`${a.length} grouped`,a.length&&a.length>=S.reviews.length],["3. Draft",`${c.all} replies`,c.all&&c.all>=S.reviews.length],["4. Approve",`${c.approved} approved`,c.all&&!c.pending],["5. Evaluate",`${S.runs.length} runs`,S.runs.length]];
  return `<div class="card hero"><h1>Turn guest reviews into insight and thoughtful replies</h1><p>AI groups reviews into themes and drafts polite responses. Nothing is final until a person approves it.</p><div class="row">${btn("Load 100 sample reviews","sample")}${btn("Import CSV","import","ghost")}${btn("Analyse themes","analyze","ghost")}${btn("Draft replies","draft","ghost")}</div></div>
  <div class="steps">${steps.map(s=>`<div class="step ${s[2]?"done":""}"><b>${s[0]}</b><small>${s[1]}</small></div>`).join("")}</div>
  <div class="grid">${stat(S.reviews.length,"Reviews")}${stat(a.length?pct(n("positive")/a.length):"–","Positive")}${stat(a.filter(x=>x.urgent).length,"Urgent flags")}${stat(c.pending,"Awaiting human approval")}</div>
  ${a.length?`<div class="two"><div class="card"><h2>Top themes</h2>${G.map(g=>`<div class="hbar" data-act="theme" data-arg="${esc(g.t)}"><span>${esc(g.t)}</span><div class="track"><i class="pp" style="width:${100*g.l.length/max}%"></i></div><b>${g.l.length}</b></div>`).join("")}</div>
  <div class="card"><h2>Sentiment</h2><div class="donut" style="background:conic-gradient(var(--good) 0 ${P}%,var(--bad) 0 ${P+N}%,var(--mix) 0)"><div>${a.length}<br><small class="sub" style="font-size:11px">analysed</small></div></div><div class="legend">${[["g","Positive","positive"],["b","Negative","negative"],["m","Mixed","mixed"]].map(x=>`<span><i class="dot ${x[0]}"></i>${x[1]} ${n(x[2])}</span>`).join("")}</div></div></div>`:""}`;
},
themes(){
  const G=groups(); if(!G.length) return head("Themes","Reviews grouped by topic",btn("Analyse themes","analyze"))+(S.reviews.length?'<div class="card empty">Run the analysis to see theme groups.</div>':empty());
  return head("Themes","Click a card to read the reviews in that group",btn("Re-analyse all","reanalyze","ghost"))+`<div class="two">${G.map(g=>{const q=g.l.find(r=>S.an[r.id].sentiment==="negative")||g.l[0],w=k=>100*g[k]/g.l.length;return `<div class="card rev" data-act="theme" data-arg="${esc(g.t)}"><div class="meta"><h2>${esc(g.t)}</h2><b>${g.l.length} reviews</b></div><div class="track"><i class="g" style="width:${w("pos")}%"></i><i class="m" style="width:${w("mix")}%"></i><i class="b" style="width:${w("neg")}%"></i></div><div class="sub" style="margin:8px 0">${g.pos} positive · ${g.mix} mixed · ${g.neg} negative</div><blockquote>${esc(q.review)}</blockquote></div>`}).join("")}</div>`;
},
reviews(){
  if(!S.reviews.length) return head("Reviews","All guest feedback")+empty();
  const opt=(list,sel,all)=>`<option value="">${all}</option>`+list.map(x=>`<option ${x===sel?"selected":""}>${esc(x)}</option>`).join("");
  return head("Reviews","Search, filter, and click any review to label or check it",btn("Import CSV","import","ghost")+btn("Analyse themes","analyze"))+
  `<div class="row card"><input id="q" placeholder="Search reviews…" value="${esc(ui.q)}" style="flex:1;min-width:180px"><select id="fs">${opt(["positive","negative","mixed"],ui.sent,"All sentiments")}</select><select id="ft">${opt(CFG.themes,ui.theme,"All themes")}</select></div><div id="list">${reviewList()}</div>`;
},
queue(){
  const c=counts(); const actions=btn("Draft replies","draft")+btn("Export approved CSV","export","ghost");
  if(!c.all) return head("Approval queue","Human-in-the-loop review of every AI reply",actions)+'<div class="card empty">No drafts yet. Analyse the reviews, then click “Draft replies”.</div>';
  const list=S.reviews.filter(r=>S.drafts[r.id]&&(ui.status==="all"||S.drafts[r.id].status===ui.status)).sort((a,b)=>!!S.an[b.id]?.urgent-!!S.an[a.id]?.urgent);
  if(!list.some(r=>r.id===ui.sel)) ui.sel=list[0]?.id||null;
  const r=list.find(x=>x.id===ui.sel),d=r&&S.drafts[r.id];
  return head("Approval queue",`${c.approved} approved · ${c.rejected} rejected · ${c.pending} pending. Shortcut: Ctrl+Enter approves.`,actions)+
  `<div class="row" style="margin-bottom:12px">${["pending","approved","rejected","all"].map(s=>btn(`${s} (${c[s]})`,"status",ui.status===s?"sm":"ghost sm",s)).join("")}</div>`+
  (!r?'<div class="card empty">Nothing in this list. 🎉</div>':`<div class="queue"><div class="qlist">${list.map(x=>`<div class="qi ${x.id===ui.sel?"on":""}" data-act="sel" data-arg="${esc(x.id)}"><b>${esc(x.id)}</b> ${S.an[x.id]?.urgent?'<span class="tag urgent">urgent</span>':""}<span class="tag ${S.drafts[x.id].status}">${S.drafts[x.id].status}</span><p>${esc(x.review)}</p></div>`).join("")}</div>
  <div class="card"><div class="meta"><span>${esc(r.business)} · ${esc(r.id)} · ${esc(d.ver)} · ${esc(d.model)}</span>${stars(r.rating)}</div><blockquote>${esc(r.review)}</blockquote><div>${tags(S.an[r.id])}</div>
  ${S.an[r.id]?.urgent?'<div class="note" style="margin:10px 0">⚠ Possible health, safety or billing issue. A manager should look at this personally.</div>':""}
  <h2 style="margin-top:14px">Draft reply (editable)</h2><textarea id="draftText">${esc(d.text)}</textarea><div class="checks" id="checks">${checkHTML(d.text,r.id)}</div>
  <div class="row"><input id="fb" placeholder="Ask AI to change it, e.g. shorter, mention the staff" style="flex:1;min-width:200px"><select id="tone"><option>Warm and professional</option><option>Formal</option><option>Friendly and casual</option><option>Brief</option></select>${btn("↻ Regenerate","regen","ghost")}</div>
  <div class="row" style="margin-top:12px"><label>Your quality rating</label><select id="rating">${["Not rated","1 - poor","2","3 - okay","4","5 - excellent"].map((x,i)=>`<option value="${i}" ${d.rating===i?"selected":""}>${x}</option>`).join("")}</select></div>
  <div class="row" style="margin-top:14px">${btn("✓ Approve","approve","good")}${btn("✕ Reject","reject","bad")}${d.status!=="pending"?btn("Move back to pending","reopen","ghost"):""}${d.status==="approved"?btn("Copy reply","copy","ghost"):""}</div>
  ${d.reason?`<p class="sub" style="margin-top:8px">Rejection reason: ${esc(d.reason)}</p>`:""}</div></div>`);
},
lab(){
  const p=S.prompts[ui.ver];
  return head("Prompt lab","Edit prompts, test them on the same labelled reviews, and compare scores")+
  (S.mode==="demo"?'<div class="note"><b>Demo mode ignores prompts.</b> It uses fixed keyword rules, so every version scores the same. Switch to Gemini AI to run a real prompt experiment.</div>':"")+
  `<div class="row" style="margin-bottom:12px">${Object.keys(S.prompts).map(k=>btn(esc(S.prompts[k].name),"ver",k===ui.ver?"":"ghost",k)).join("")}</div><p class="sub" style="margin-bottom:12px">${esc(p.note)} The selected version is also used by Analyse and Draft.</p>
  <div class="two"><div class="card"><h2>Analysis prompt</h2><textarea data-prompt="analyze" style="min-height:300px">${esc(p.analyze)}</textarea></div><div class="card"><h2>Reply drafting prompt</h2><textarea data-prompt="draft" style="min-height:300px">${esc(p.draft)}</textarea></div></div>
  <div class="card row"><b>Experiment</b><select id="size">${[10,20,50,100].map(n=>`<option value="${n}" ${n===ui.n?"selected":""}>${n} reviews</option>`).join("")}</select>${btn("▶ Run on "+esc(ui.ver),"experiment")}${btn("Reset prompts","resetPrompts","ghost")}<span class="sub">The server appends the JSON output format automatically. Gold labels are never sent.</span></div>
  ${ui.last?`<div class="grid">${stat(pct(ui.last.m.sent),"Sentiment accuracy ("+ui.last.ver+")")}${stat(pct(ui.last.m.f1),"Theme F1")}${stat(pct(ui.last.m.exact),"Fully correct")}</div>`:""}`;
},
evaluation(){
  const m=score(S.reviews,S.an),c=counts(),D=Object.entries(S.drafts),dec=D.filter(([,d])=>d.status!=="pending");
  const unchanged=dec.filter(([,d])=>d.status==="approved"&&d.text===d.original).length,rated=D.filter(([,d])=>d.rating);
  const passed=D.filter(([id,d])=>checks(d.original,S.an[id]).every(x=>x.ok)).length;
  const demo=Object.values(S.an).some(a=>a.model==="demo-rules");
  return head("Evaluation","Measured against hand-set labels, automatic rules and your approval decisions",btn("Export report CSV","report","ghost"))+
  (demo?'<div class="note"><b>These results include Demo mode.</b> The keyword rules were written alongside the synthetic sample, so their scores are inflated and are not evidence of AI quality. Report Gemini AI runs in your submission.</div>':"")+
  `<h2>Theme and sentiment quality (current analysis, ${m.n} labelled)</h2><div class="grid">${m.n?stat(pct(m.sent),"Sentiment accuracy")+stat(pct(m.p),"Theme precision")+stat(pct(m.r),"Theme recall")+stat(pct(m.f1),"Theme F1"):stat("–","Run an analysis first")}</div>
  <h2>Draft quality and human review</h2><div class="grid">${stat(D.length?pct(passed/D.length):"–","AI drafts passing all checks")}${stat(dec.length?pct(unchanged/dec.length):"–","Approved without edits")}${stat(dec.length?pct((c.approved-unchanged)/dec.length):"–","Approved after edits")}${stat(dec.length?pct(c.rejected/dec.length):"–","Rejected")}${stat(rated.length?(rated.reduce((s,[,d])=>s+d.rating,0)/rated.length).toFixed(1)+"/5":"–","Average human rating")}</div>
  <div class="card scroll"><h2>Prompt version comparison</h2>${S.runs.length?`<table><tr><th>When</th><th>Prompt</th><th>Engine</th><th>N</th><th>Sentiment</th><th>Precision</th><th>Recall</th><th>F1</th><th>Fully correct</th></tr>${S.runs.map(x=>`<tr><td>${esc(x.t)}</td><td><b>${esc(x.ver)}</b></td><td>${esc(x.model)}</td><td>${x.n}</td><td>${pct(x.sent)}</td><td>${pct(x.p)}</td><td>${pct(x.r)}</td><td><b>${pct(x.f1)}</b></td><td>${pct(x.exact)}</td></tr>`).join("")}</table>`:'<p class="sub">Run experiments in the Prompt lab to fill this table.</p>'}</div>
  ${m.n?`<div class="two"><div class="card"><h2>F1 by theme</h2>${m.per.map(([t,v])=>`<div class="hbar" data-act="theme" data-arg="${esc(t)}"><span>${esc(t)}</span><div class="track"><i class="pp" style="width:${v*100}%"></i></div><b>${pct(v)}</b></div>`).join("")}</div>
  <div class="card" style="max-height:480px;overflow:auto"><h2>Error analysis (${m.errors.length})</h2>${m.errors.map(e=>`<div class="qi" data-act="open" data-arg="${esc(e.r.id)}"><b>${esc(e.r.id)}</b> ${esc(e.r.review)}<div class="sub">Expected: ${esc(e.g.s)} · ${esc(e.g.t.join(", "))}<br>Got: ${esc(e.a.sentiment)} · ${esc(e.a.themes.join(", "))}</div></div>`).join("")||'<p class="sub">No mismatches.</p>'}</div></div>`:""}
  <div class="card scroll"><h2>Audit trail</h2><table>${S.log.slice(0,15).map(l=>`<tr><td>${new Date(l.t).toLocaleString()}</td><td>${esc(l.id)}</td><td>${esc(l.action)}</td></tr>`).join("")}</table></div>`;
},
settings(){
  return head("Settings","Connect AI and manage data")+`<div class="card"><h2>Gemini API key ${CFG.hasKey?'<span class="tag approved">connected</span>':'<span class="tag pending">not set</span>'}</h2><p class="sub">Create a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--p)">aistudio.google.com/apikey</a>. A key entered here stays in server memory until you stop the server. To keep it, put it in a <code>.env</code> file. Model: ${esc(CFG.model)}</p><br><div class="row"><input type="password" id="key" placeholder="Paste API key" style="flex:1" autocomplete="off">${btn("Save key","key")}</div></div>
  <div class="note">Free-tier text may be used by Google to improve its products. Use only public reviews, with no private guest data.</div>
  <div class="card"><h2>Data</h2><div class="row">${btn("Load sample reviews","sample")}${btn("Import CSV","import","ghost")}${btn("Erase everything","erase","bad")}</div><p class="sub" style="margin-top:10px">CSV needs a <b>review</b> or <b>text</b> column. Optional: rating, business, type, gold_sentiment, gold_themes (separated by |).</p></div>`;
}};
function reviewList(){
  const l=S.reviews.filter(r=>{const a=S.an[r.id];return (!ui.q||(r.review+r.business+r.id).toLowerCase().includes(ui.q.toLowerCase()))&&(!ui.sent||a?.sentiment===ui.sent)&&(!ui.theme||a?.themes.includes(ui.theme))});
  return `<p class="sub" style="margin-bottom:10px">${l.length} shown</p>`+l.map(r=>`<div class="card rev" data-act="open" data-arg="${esc(r.id)}"><div class="meta"><span>${esc(r.id)} · ${esc(r.business)}</span>${stars(r.rating)}</div><p style="margin-bottom:8px">${esc(r.review)}</p>${tags(S.an[r.id])}</div>`).join("");
}
const checkHTML=(t,id)=>checks(t,S.an[id]).map(c=>`<span class="chk ${c.ok?"":c.hard?"no":"warn"}">${c.ok?"✓":c.hard?"✕":"!"} ${esc(c.name)}</span>`).join("");

function openReview(id){
  const r=S.reviews.find(x=>x.id===id),g=gold(r),m=$("#modal");
  m.innerHTML=`<div class="meta"><b>${esc(r.id)} · ${esc(r.business)}</b>${stars(r.rating)}</div><blockquote>${esc(r.review)}</blockquote><p>AI result: ${tags(S.an[id])}</p><h2 style="margin-top:14px">Correct (gold) labels, set by a human</h2><select id="gs"><option value="">Unlabelled</option>${["positive","negative","mixed"].map(s=>`<option ${g?.s===s?"selected":""}>${s}</option>`).join("")}</select><div class="checks">${CFG.themes.map(t=>`<label><input type="checkbox" value="${esc(t)}" ${g?.t.includes(t)?"checked":""}> ${esc(t)}</label>`).join("")}</div><div class="row">${btn("Save labels","label","",id)}${btn("Close","close","ghost")}</div>`;
  m.showModal();
}

const PAGES=[["dashboard","◈","Dashboard"],["reviews","☰","Reviews"],["themes","❖","Themes"],["queue","✓","Approval queue"],["lab","⚗","Prompt lab"],["evaluation","◔","Evaluation"],["settings","⚙","Settings"]];
function page(){const h=location.hash.slice(1);return V[h]?h:"dashboard"}
function render(){
  const p=page(),c=counts(),y=scrollY;
  $("#nav").innerHTML=PAGES.map(([k,i,l])=>`<a href="#${k}" class="${k===p?"on":""}"><span>${i}</span>${l}${k==="queue"&&c.pending?`<em>${c.pending}</em>`:""}</a>`).join("");
  document.querySelectorAll("#mode button").forEach(b=>b.className=b.dataset.mode===S.mode?"on":"");
  $("#modeNote").textContent=S.mode==="demo"?"Offline keyword rules. Not real AI.":CFG.hasKey?"Using "+CFG.model:"API key needed (Settings)";
  document.documentElement.dataset.theme=S.theme; $("#view").innerHTML=V[p](); scrollTo(0,y);
}

/* ---------- Actions ---------- */
function decide(status){
  const id=ui.sel,d=S.drafts[id]; if(!d)return;
  if(status==="approved"){const bad=checks(d.text,S.an[id]).filter(c=>c.hard&&!c.ok); if(bad.length||!d.text.trim())return toast("Fix before approving: "+(bad.map(b=>b.name).join(", ")||"empty reply"),true)}
  if(status==="rejected"){const why=prompt("Why are you rejecting this draft?");if(why===null)return;d.reason=why}else d.reason="";
  d.status=status;log(status==="approved"?(d.text===d.original?"Approved unchanged":"Approved after edit"):status==="rejected"?"Rejected: "+d.reason:"Reopened",id);
  if(ui.status==="pending"&&status!=="pending")ui.sel=null;save();render();toast(id+" "+status);
}
const A={
  sample:loadSample, import:()=>$("#file").click(), analyze:()=>analyzeAll(false),
  reanalyze:()=>confirm("Analyse all reviews again?")&&analyzeAll(true), draft:draftAll, export:exportApproved, experiment,
  theme:t=>{ui.theme=t;ui.q=ui.sent="";if(page()==="reviews")render();else location.hash="reviews"},
  open:openReview, close:()=>$("#modal").close(),
  label:id=>{const r=S.reviews.find(x=>x.id===id);r.gold_sentiment=$("#gs").value;r.gold_themes=[...document.querySelectorAll("#modal input:checked")].map(x=>x.value).join("|");log("Gold labels updated",id);save();$("#modal").close();render();toast("Labels saved")},
  status:s=>{ui.status=s;ui.sel=null;render()}, sel:id=>{ui.sel=id;render()},
  approve:()=>decide("approved"), reject:()=>decide("rejected"), reopen:()=>decide("pending"),
  regen:async()=>{const r=S.reviews.find(x=>x.id===ui.sel),fb=$("#fb").value,tone=$("#tone").value;if(S.mode==="demo")toast("Demo mode returns a fixed template. Use Gemini AI to apply your feedback.");const id=r.id;if(await job("draft",[r],ui.ver,"Rewriting",newDraft,{feedback:fb,tone})){ui.status="pending";ui.sel=id;render()}},
  copy:()=>navigator.clipboard.writeText(S.drafts[ui.sel].text).then(()=>toast("Copied"),()=>toast("Copy failed",true)),
  ver:v=>{ui.ver=v;render()},
  resetPrompts:()=>{if(confirm("Restore the original prompts?")){S.prompts=structuredClone(CFG.prompts);save();render()}},
  report:()=>download("evaluation_report.csv",[["when","prompt","engine","n","sentiment_accuracy","precision","recall","f1","fully_correct"],...S.runs.map(x=>[x.t,x.ver,x.model,x.n,x.sent.toFixed(3),x.p.toFixed(3),x.r.toFixed(3),x.f1.toFixed(3),x.exact.toFixed(3)]),[],["id","draft_status","edited","human_rating","rejection_reason"],...Object.entries(S.drafts).map(([id,d])=>[id,d.status,d.text!==d.original,d.rating||"",d.reason])]),
  key:async()=>{const k=$("#key").value.trim();if(!k)return toast("Paste a key first",true);CFG.hasKey=(await api("/api/key",{key:k})).hasKey;S.mode="ai";save();render();toast("Key saved. Gemini AI mode is on.")},
  erase:()=>{if(confirm("Erase all reviews, drafts and results?")){S={...fresh(),prompts:structuredClone(CFG.prompts),theme:S.theme};ui.sel=ui.last=null;save();render()}}
};
document.addEventListener("click",e=>{
  const m=e.target.closest("[data-mode]"); if(m){S.mode=m.dataset.mode;save();render();return}
  const b=e.target.closest("[data-act]"); if(!b)return;
  if(busy&&["sample","import","erase","regen","label"].includes(b.dataset.act))return toast("Please wait for the current task to finish",true);
  Promise.resolve(A[b.dataset.act](b.dataset.arg)).catch(x=>toast(x.message,true));
});
document.addEventListener("input",e=>{
  const t=e.target;
  if(t.id==="q"){ui.q=t.value;$("#list").innerHTML=reviewList()}
  if(t.id==="fs"){ui.sent=t.value;$("#list").innerHTML=reviewList()}
  if(t.id==="ft"){ui.theme=t.value;$("#list").innerHTML=reviewList()}
  if(t.id==="size")ui.n=+t.value;
  if(t.id==="rating"){S.drafts[ui.sel].rating=+t.value;save()}
  if(t.dataset.prompt){S.prompts[ui.ver][t.dataset.prompt]=t.value;save()}
  if(t.id==="draftText"){const d=S.drafts[ui.sel];d.text=t.value;if(d.status!=="pending"){d.status="pending";ui.status="pending";log("Edited, approval withdrawn",ui.sel);save();render();$("#draftText").focus();return}$("#checks").innerHTML=checkHTML(d.text,ui.sel);save()}
});
document.addEventListener("keydown",e=>{if(e.ctrlKey&&e.key==="Enter"&&page()==="queue"&&!busy)decide("approved")});
$("#cancel").onclick=()=>{stop=true;$("#busyText").textContent="Stopping after this batch…"};
$("#themeBtn").onclick=()=>{S.theme=S.theme==="dark"?"light":"dark";save();render()};
addEventListener("hashchange",()=>{render();scrollTo(0,0)});
(async()=>{
  try{CFG=await api("/api/config")}catch(e){$("#view").innerHTML='<div class="card">Cannot reach the server. Start it with <b>python server.py</b> and open http://localhost:8000</div>';return}
  S={...fresh(),...load()}; S.prompts=S.prompts||structuredClone(CFG.prompts); render();
})();
