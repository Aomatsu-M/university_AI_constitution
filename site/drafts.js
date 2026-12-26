// 検討用画面からだけ呼び出す。通常の検索データには仮判定を含めない。
export async function attachDrafts(data){
 const [drafts,topics]=await Promise.all(['review','topics'].map(async name=>(await fetch('./'+name+'.json')).json()));
 const schools=data.filter(u=>u.points.length);
 if(schools.length!==483 || Object.keys(drafts).length!==483 || Object.keys(topics).length!==22 ||
    schools.reduce((n,u)=>n+u.points.length,0)!==3032)throw Error('件数不一致');
 for(const u of schools){
   const records=drafts[u.id];
   if(!records?.['第1軸'])throw Error('大学ID不一致');
   for(const [code,d] of Object.entries(records)){
     if(!topics[code].states.includes(d.state)||!d.refs.length||d.refs.some(n=>!u.points[n-1]))throw Error('適用案の不一致');
   }
   u.drafts=records;
 }
 return topics;
}

export const statusOf=(u,code)=>u.drafts?.[code]?.state??(u.points.length?'未判定':'対象外');
export const accepts=(u,code,state)=>state==='全校'||(state==='記録あり'?!!u.drafts?.[code]:statusOf(u,code)===state);
export const statesFor=t=>['記録あり',...t.states,'未判定','全校'];

export function totals(rows,code){
 const counts={'記録あり':0,'全校':rows.length,'未判定':0,'保留':0,'位置付けのみ':0};
 for(const {u} of rows){
   const state=statusOf(u,code);
   counts[state]=(counts[state]||0)+1;
   if(u.drafts[code])counts['記録あり']++;
 }
 return counts;
}

export function cross(rows,code,by){
 const groups=new Map();
 for(const r of rows){
   const key=by==='first'?statusOf(r.u,'第1軸'):r.u[by];
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(r);
 }
 return [...groups].map(([name,items])=>({name,items,counts:totals(items,code)}));
}

// 共通の見出しにまとめても、選択値と集計は候補ごとに保つ。
export function addTopicOption(select,code,topic){
 let target=select;
 if(topic.group){
   target=Array.from(select.children).find(el=>el.tagName==='OPTGROUP'&&el.label===topic.group);
   if(!target){
     target=document.createElement('optgroup');
     target.label=topic.group;
     select.append(target);
   }
 }
 target.append(new Option(code+'　'+topic.title,code));
}
