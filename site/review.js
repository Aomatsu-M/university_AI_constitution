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

function totals(rows,code){
 const counts={'記録あり':0,'全校':rows.length,'未判定':0,'保留':0,'位置付けのみ':0};
 for(const {u} of rows){
   const state=u.drafts[code]?.state??'未判定';
   counts[state]=(counts[state]||0)+1;
   if(state!=='未判定')counts['記録あり']++;
 }
 return counts;
}

async function start(){
 const [data,drafts,topics]=await Promise.all(['data','review','topics'].map(async name=>(await fetch('./'+name+'.json')).json()));
 const schools=data.filter(u=>u.points.length);
 if(schools.length!==483 || Object.keys(drafts).length!==483 || Object.keys(topics).length!==21 ||
    schools.reduce((n,u)=>n+u.points.length,0)!==3032)throw Error('件数不一致');
 for(const u of schools){
   u.index=indexSchool(u);
   u.index.names.push({key:normalize(u.id)});
   u.drafts=drafts[u.id];
   for(const [code,d] of Object.entries(u.drafts)){
     if(!topics[code].states.includes(d.state)||!d.refs.length||d.refs.some(n=>!u.points[n-1]))throw Error('適用案の不一致');
   }
 }
 const url=new URL(location.href);
 const params=url.searchParams;
 const fields=['q','pref','sector','also','topic'];
 for(const [field,key] of [['pref','p'],['sector','s']]){
   for(const value of new Set(schools.map(u=>u[key])))$('#'+field).add(new Option(value,value));
 }
 for(const [code,t] of Object.entries(topics)){
   const title=code+'　'+t.title;
   $('#topic').add(new Option(title,code));
   if(code!=='第1軸')$('#also').add(new Option(title,code));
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
   tr.insertCell().append(b);
   for(let i=0;i<4;i++)tr.insertCell();
 }
 const mobile=matchMedia('(max-width:1080px)');
 $('details').open=!mobile.matches;
 for(const key of fields){
   const el=$('#'+key);
   const value=params.get(key);
   if(value && (!el.options||Array.from(el.options).some(opt=>opt.value===value)))el.value=value;
 }
 let state=params.get('state');
 function change(){state='記録あり';render()}
 function render(){
   const values=Object.fromEntries(fields.map(k=>[k,$('#'+k).value]));
   const {topic,also}=values;
   const t=topics[topic];
   const states=['記録あり',...t.states,'未判定','全校'];
   if(!states.includes(state))state='記録あり';
   for(const [key,value] of Object.entries({...values,state})){
     if(value)params.set(key,value);else params.delete(key);
   }
   history.replaceState(null,'',url);
   const {rows}=search(also?schools.filter(u=>u.drafts[also]?.state==='適用候補'):schools,
     {...values,dirs:[],fs:[]});
   $('#base').textContent=`集計対象 ${rows.length} 校 ／ 短文あり 483 校　調査対象793校のうち短文のない310校は対象外`;
   let counts;
   for(const tr of $('tbody').rows){
     const b=tr.querySelector('button');
     const c=totals(rows,b.value);
     b.setAttribute('aria-pressed',topic===b.value);
     if(topic===b.value)counts=c;
     const ref=c['位置付けのみ'],held=c['保留'];
     [c['記録あり']-ref-held,ref,held,c['未判定']].forEach((v,i)=>tr.cells[i+1].textContent=v);
   }
   $('#rule').textContent=(t.agreed?'読み分け合意済み　':'読み分け案　')+t.rule;
   $('#filters').replaceChildren(...states.map(value=>{
     const b=document.createElement('button');
     b.value=value;
     b.textContent=value+' '+(counts[value]||0);
     b.setAttribute('aria-pressed',value===state);
     b.onclick=()=>{state=value;render();$('#filters [aria-pressed=true]').focus({preventScroll:true})};
     return b;
   }));
   const shown=rows.filter(({u})=>state==='全校'||(state==='記録あり'?!!u.drafts[topic]:(u.drafts[topic]?.state??'未判定')===state));
   $('#count').textContent=`表示 ${shown.length} 校 ／ ${rows.length} 校`+(shown.length?'':'　条件を変えてください');
   $('main').innerHTML=shown.map(r=>row(r,topic,also)).join('');
 }
 $('form').onsubmit=e=>e.preventDefault();
 $('form').onreset=e=>{
   e.preventDefault();
   for(const el of $('form').querySelectorAll('input,select'))el.value='';
   change();
 };
 $('#topic').onchange=change;
 $('form').oninput=e=>{if(!e.isComposing)render()};
 $('#q').oncompositionend=render;
 render();
}
start().catch(error=>{
 $('#count').textContent='確認用データを読み込めません。データを照合し、再読み込みしてください。';
 console.error(error);
});
