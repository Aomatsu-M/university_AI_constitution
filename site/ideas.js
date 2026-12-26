import {attachDrafts,addTopicOption} from './drafts.js';
const $=id=>document.getElementById(id);
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const attrs='target="_blank" rel="noopener"';

async function start(){
 const [data,{notes,options}]=await Promise.all(['data','ideas'].map(async name=>(await fetch('./'+name+'.json')).json()));
 const topics=await attachDrafts(data);
 const schools=data.filter(u=>u.points.length);
 const codes=Object.keys(options);
 const unassigned=schools.filter(u=>notes[u.id]);
 if(unassigned.length!==Object.keys(notes).length||schools.some(u=>(Object.keys(u.drafts).length===1)!==!!notes[u.id]))throw Error('確認メモの不一致');
 $('summary').textContent=`短文のある${schools.length}校のうち候補別の記録が${schools.length-unassigned.length}校、適用を見送った確認メモが${unassigned.length}校です。未判定は非該当とは限りません。`;
 const params=new URLSearchParams(location.search);
 const valid=c=>codes.includes(c);
 const initial=valid(params.get('left'))?params.get('left'):'B2';
 for(const side of ['left','right']){
   for(const code of codes)addTopicOption($(side),code,topics[code]);
 }
 $('left').value=initial;
 $('right').value=valid(params.get('right'))?params.get('right'):options[initial].other;
 const groups=new Map();
 for(const {focus} of Object.values(notes))groups.set(focus,(groups.get(focus)||0)+1);
 $('focus').add(new Option('すべて　'+unassigned.length+'校',''));
 for(const [key,n] of [...groups].sort((a,b)=>b[1]-a[1]))$('focus').add(new Option(key+'　'+n+'校',key));
 if(groups.has(params.get('focus')))$('focus').value=params.get('focus');
 let memo=params.get('mode')==='notes',filter=params.get('filter')||'union';
 function render(){
   $('pair').hidden=memo;
   $('memo').hidden=!memo;
   $('notes').setAttribute('aria-pressed',memo);
   $('compare').setAttribute('aria-pressed',!memo);
   const a=$('left').value;
   if($('right').value===a)$('right').value=options[a].other;
   const b=$('right').value;
   for(const opt of $('right').options)opt.disabled=opt.value===a;
   const focus=$('focus').value;
   let rows;
   if(memo){
     rows=unassigned.filter(u=>!focus||notes[u.id].focus===focus);
   }else{
     for(const side of ['left','right']){
       const c=$(side).value,o=options[c];
       $(side+'Note').innerHTML=`<p><b>${c==='B2'?'合意した名称':c==='B9'?'独立候補':o.title===topics[c].title?'維持案':'改称案'}　${esc(o.title)}</b></p><p>${esc(o.note)}</p><a href="./review.html?topic=${c}">根拠と保留例を見る</a>`;
     }
     const yes=(u,c)=>u.drafts[c]?.state==='適用候補';
     const sets={
       union:['統合した場合',schools.filter(u=>yes(u,a)||yes(u,b))],
       left:['①のみ',schools.filter(u=>yes(u,a)&&!yes(u,b))],
       both:['両方',schools.filter(u=>yes(u,a)&&yes(u,b))],
       right:['②のみ',schools.filter(u=>!yes(u,a)&&yes(u,b))]
     };
     $('split').textContent='';
     if([a,b].includes('B2')){
       const all=schools.filter(u=>yes(u,'B2'));
       const explicit=u=>u.drafts.B2.refs.some(n=>u.points[n-1].text.includes('試行錯誤'));
       sets.trial=['B2「試行錯誤」の語あり',all.filter(explicit)];
       sets.process=['B2 その他の過程',all.filter(u=>!explicit(u))];
       $('split').textContent='参考として、B2の適用候補全校を根拠文に「試行錯誤」の語があるかで読み比べます。語の有無だけで教育思想を判定しません。';
     }
     if(!Object.hasOwn(sets,filter))filter='union';
     $('bars').replaceChildren(...Object.entries(sets).map(([key,[name,items]])=>{
       const el=document.createElement('button');
       el.value=key;
       el.textContent=name+' '+items.length+'校';
       el.setAttribute('aria-pressed',filter===key);
       el.onclick=()=>{filter=key;render();$('bars').querySelector('[aria-pressed=true]').focus({preventScroll:true})};
       return el;
     }));
     rows=sets[filter][1];
   }
   const query=new URLSearchParams({left:a,right:b,filter,mode:memo?'notes':'compare',focus});
   history.replaceState(null,'','?'+query);
   $('count').textContent='表示 '+rows.length+' 校'+(rows.length?'':'　両方に適用候補を記録した大学はありません。');
   document.querySelector('main').innerHTML=rows.map(u=>{
     const url='./#u-'+u.id.toLowerCase(),refs=new Set();
     const m=notes[u.id];
     let reason;
     if(memo){
       refs.add(m.num);
       reason=`<b>${esc(m.focus)}</b><p>${esc(m.reason)}</p>`;
     }else{
       reason=[a,b].map(c=>{
         const d=u.drafts[c];
         if(!d)return `<small>${c}　未判定</small>`;
         d.refs.forEach(n=>refs.add(n));
         return `<p><b>${c}　${d.state}</b>　短文${d.refs.join('・')}<br>${esc(d.reason)}</p>`;
       }).join('');
     }
     const points=[...refs].sort((x,y)=>x-y).map(n=>`<p><a ${attrs} href="${url}/p${n}">短文${n}</a>　${esc(u.points[n-1].text)}</p>`).join('');
     return `<article><div><h2><a ${attrs} href="${url}">${esc(u.n)}</a></h2><small>${u.p}・${u.s}　${u.read==='要点のみ'?'原文未確認':u.read}</small></div><div>${reason}</div><div>${points}</div></article>`;
   }).join('');
 }
 $('left').onchange=()=>{$('right').value=options[$('left').value].other;filter='union';render()};
 $('right').onchange=()=>{filter='union';render()};
 $('compare').onclick=()=>{memo=false;render()};
 $('notes').onclick=()=>{memo=true;render()};
 $('focus').onchange=render;
 render();
}
start().catch(e=>{$('count').textContent='候補データを確認できません。再読み込みしてください。';console.error(e)});
