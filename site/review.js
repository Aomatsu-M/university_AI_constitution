import {addTopicOption,attachDrafts,accepts,statesFor,totals,cross} from './drafts.js';
import {indexSchool,normalize,search} from './search.js';

const $=selector=>document.querySelector(selector);
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const attrs='target="_blank" rel="noopener"';

function row({u,hits},topic,also){
 const link='./#u-'+u.id.toLowerCase();
 const refs=new Set();
 const notes=[...new Set([topic,also].filter(Boolean))].map(code=>{
   const d=u.drafts[code];
   if(!d)return '<b>未判定</b><div>個別案なし</div>';
   d.refs.forEach(n=>refs.add(n));
   return `<p><b>${code}　${d.state}</b><br>${esc(d.reason)}<small>短文 ${d.refs.join('・')}</small></p>`;
 }).join('');
 const numbers=new Set([...refs,...hits.map(i=>i+1)]);
 const texts=[...numbers].sort((a,b)=>a-b).map(n=>
   `<p><a ${attrs} href="${link}/p${n}">短文${n}</a> ${hits.includes(n-1)?'<strong>検索一致</strong> ':''}${esc(u.points[n-1].text)}</p>`).join('');
 return `<article><div><h2><a ${attrs} href="${link}">${esc(u.n)}</a></h2>
 <small>${u.id}　${u.p}・${u.s}</small><small>読解範囲　${u.read==='要点のみ'?'要点のみ（原文未確認）':u.read}</small>
 <a ${attrs} href="${link}/refs">参考資料</a></div><div>${notes}</div><div>${texts}</div></article>`;
}

function matrix(rows,topic,t,by,group,state,pick){
 const groups=cross(rows,topic,by);
 const table=document.createElement('table');
 const columns=['全校',...t.states,'未判定'];
 const head=table.createTHead().insertRow();
 for(const label of ['区分','検討状況',...columns]){
   const th=document.createElement('th');
   th.textContent=label;
   head.append(th);
 }
 const body=table.createTBody();
 let chosen=rows;
 for(const {name,items,counts:c} of [...groups,{name:'',items:rows,counts:totals(rows,topic)}]){
   if(group===name)chosen=items;
   const tr=body.insertRow();
   tr.insertCell().textContent=name||'合計';
   const ref=c['位置付けのみ'],held=c['保留'];
   const bar=document.createElement('div');
   bar.className='track';
   for(const n of [c['記録あり']-ref-held,ref,held]){
     const i=document.createElement('i');
     i.style.width=100*n/(items.length||1)+'%';
     bar.append(i);
   }
   tr.insertCell().append(bar);
   for(const key of columns){
     const td=tr.insertCell();
     const n=c[key]||0;
     if(!n){td.textContent='0';continue}
     const b=document.createElement('button');
     b.textContent=n;
     b.setAttribute('aria-label',(name||'合計')+' '+key+' '+n+'校');
     b.setAttribute('aria-pressed',group===name&&key===state);
     b.onclick=()=>pick(name,key);
     td.append(b);
   }
 }
 $('#matrix').replaceChildren(table);
 return chosen;
}

async function start(){
 const data=await (await fetch('./data.json')).json();
 const topics=await attachDrafts(data);
 const schools=data.filter(u=>u.points.length);
 for(const u of schools){
   u.index=indexSchool(u);
   u.index.names.push({key:normalize(u.id)});
 }
 const url=new URL(location.href);
 const params=url.searchParams;
 const fields=['by','q','pref','sector','also','topic'];
 for(const [field,key] of [['pref','p'],['sector','s']]){
   for(const value of new Set(schools.map(u=>u[key])))$('#'+field).add(new Option(value,value));
 }
 for(const [code,t] of Object.entries(topics)){
   const title=code+'　'+t.title;
   addTopicOption($('#topic'),code,t);
   if(code!=='第1軸')addTopicOption($('#also'),code,t);
   const tr=$('tbody').insertRow();
   const b=document.createElement('button');
   b.value=code;
   b.textContent=title;
   b.onclick=()=>{
     $('#topic').value=code;
     if(mobile.matches)$('details').open=false;
     change();
     $('#topic').focus();
   };
   const cell=tr.insertCell();
   if(t.group&&t.group!==tr.previousElementSibling?.dataset.group){
     const head=document.createElement('b');
     head.textContent=t.group;
     cell.append(head);
   }
   tr.dataset.group=t.group;
   cell.append(b);
   for(let i=0;i<4;i++)tr.insertCell();
 }
 const mobile=matchMedia('(max-width:1080px)');
 $('details').open=!mobile.matches;
 for(const key of fields){
   const el=$('#'+key);
   const value=params.get(key);
   if(value && (!el.options||Array.from(el.options).some(opt=>opt.value===value)))el.value=value;
 }
 let state=params.get('state'),group=params.get('group')||'',issue=params.get('issue')||'';
 $('#stats').open=params.get('chart')==='1';
 $('#stats').ontoggle=()=>{params.set('chart',Number($('#stats').open));history.replaceState(null,'',url)};
 $('#by').onchange=()=>{group='';render()};
 $('#issue').onchange=()=>{issue=$('#issue').value;render()};
 function change(){group=issue='';state='記録あり';render()}
 function render(){
   const values=Object.fromEntries(fields.map(k=>[k,$('#'+k).value]));
   const {topic,also}=values;
   const t=topics[topic];
   const states=statesFor(t);
   if(!states.includes(state))state='記録あり';
   const {rows}=search(also?schools.filter(u=>u.drafts[also]?.state==='適用候補'):schools,
     {...values,dirs:[],fs:[]});
   $('#base').textContent=`集計対象 ${rows.length} 校 ／ 短文あり 483 校　調査対象793校のうち短文のない310校は対象外`;

   for(const tr of $('tbody').rows){
     const b=tr.querySelector('button');
     const c=totals(rows,b.value);
     b.setAttribute('aria-pressed',topic===b.value);

     const ref=c['位置付けのみ'],held=c['保留'];
     [c['記録あり']-ref-held,ref,held,c['未判定']].forEach((v,i)=>tr.cells[i+1].textContent=v);
   }
   const selected=matrix(rows,topic,t,values.by,group,state,(name,key)=>{
     group=name;state=key;issue='';render();
     $('#filters [aria-pressed=true]').focus();
   });
   if(group&&selected===rows)group='';
   const counts=totals(selected,topic);
   const issues=new Map();
   for(const {u} of selected){
     const d=u.drafts[topic];
     if(d?.state==='保留')issues.set(d.issue,(issues.get(d.issue)||0)+1);
   }
   if(state!=='保留'||!issues.has(issue))issue='';
   $('#issueBox').hidden=state!=='保留';
   $('#issue').replaceChildren(new Option('すべて',''),...[...issues].map(([k,n])=>new Option(k+' '+n+'校',k)));
   $('#issue').value=issue;
   for(const [key,value] of Object.entries({...values,state,group,issue})){
     if(value)params.set(key,value);else params.delete(key);
   }
   history.replaceState(null,'',url);

   $('#rule').textContent=(t.group?t.group+'　':'')+(t.agreed?'読み分け合意済み　':'読み分け案　')+t.rule;
   $('#filters').replaceChildren(...states.map(value=>{
     const b=document.createElement('button');
     b.value=value;
     b.textContent=value+' '+(counts[value]||0);
     b.setAttribute('aria-pressed',value===state);
     b.onclick=()=>{state=value;render();$('#filters [aria-pressed=true]').focus({preventScroll:true})};
     return b;
   }));
   const shown=selected.filter(({u})=>accepts(u,topic,state)&&(!issue||u.drafts[topic]?.issue===issue));
   const compare=new URLSearchParams({preview:'1',code:topic,decision:state});
   if(group||issue||also||values.q||values.pref||values.sector)compare.set('pool',shown.map(({u})=>u.id).join(','));
   $('#preview').href='./?'+compare;
   $('#preview').textContent='表示中の'+shown.length+'校から比較する';
   $('#preview').hidden=!shown.length;
   $('#count').textContent=(group?group+'　':'')+`表示 ${shown.length} 校 ／ ${selected.length} 校`+(shown.length?'':'　条件を変えてください');
   if(group){
     const b=document.createElement('button');
     b.textContent='行の絞り込みを解除';
     b.onclick=()=>{group='';render()};
     $('#count').append(b);
   }
   $('main').innerHTML=shown.map(r=>row(r,topic,also)).join('');
 }
 $('form').onsubmit=e=>e.preventDefault();
 $('form').onreset=e=>{
   e.preventDefault();
   for(const el of $('form').querySelectorAll('input,select'))el.value='';
   change();
 };
 $('#topic').onchange=change;
 $('form').oninput=e=>{if(!e.isComposing){group=issue='';render()}};
 $('#q').oncompositionend=()=>{group=issue='';render()};
 render();
}
start().catch(error=>{
 $('#count').textContent='確認用データを読み込めません。データを照合し、再読み込みしてください。';
 console.error(error);
});
