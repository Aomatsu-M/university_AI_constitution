// ローカルで配信中のサイトを検査。大学の外部ページにはアクセスしない。
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const data=require('../site/data.json');
const drafts=require('../site/review.json');
const topics=require('../site/topics.json');
const url='http://127.0.0.1:8000/';

async function checkDetails(p){
 await p.goto(url);
 await p.waitForSelector('#list .u');
 await p.evaluate(async schools=>{
   for(const u of schools){
     const changed=new Promise(resolve=>addEventListener('hashchange',resolve,{once:true}));
     location.hash='u-'+u.id.toLowerCase()+(u.points.length?'/refs':'');
     await changed;
     const view=document.querySelector('#v-uni');
     const links=[...view.querySelectorAll('#refs a')].map(a=>a.href);
     const texts=[...view.querySelectorAll('.points li span')].map(s=>s.textContent);
     const refs=u.reviewDocs.map(id=>new URL(u.docs.find(d=>d.id===id).l[0].u).href);
     if(view.hidden||view.querySelector('h1').textContent!==u.n||
        JSON.stringify(links)!==JSON.stringify(refs)||
        JSON.stringify(texts)!==JSON.stringify(u.points.map(p=>p.text))||
        (refs.length&&!view.querySelector('#refs.selected')))throw Error(u.id);
   }
 },data);
 console.log(data.length,'校の詳細、短文、大学単位の参考資料が一致');
}

async function checkLabels(p,selectors){
 for(const selector of selectors){
   const el=p.locator(selector);
   assert.equal(await el.locator('option[value=B2]').textContent(),'B2　学習のプロセスを重要視する');
   assert.equal(await el.locator('option[value=B9]').textContent(),'B9　学びの主体は学生である');
   assert.deepEqual(await el.locator('optgroup[label="教員による説明"] option').evaluateAll(os=>os.map(o=>o.value)),['C6','C7']);
 }
}
async function checkReview(p,width){
 await p.goto(url+'#about');
 await p.click('a[href="./review.html"]');
 await p.waitForSelector('article');
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'横にはみ出しています '+width);
 const count=async n=>assert.equal(await p.locator('article').count(),n);
 await fit();
 if(width<1081)await p.click('summary');
 await fit();
 const table=await p.locator('details:first-child tbody tr').evaluateAll(rows=>rows.map(r=>[r.querySelector('button').value,...[...r.cells].slice(1).map(c=>+c.textContent)]));
 assert.equal(table.length,22);
 await checkLabels(p,['#topic','#also']);
 for(const [code,...nums] of table){
   const records=Object.values(drafts).map(d=>d[code]).filter(Boolean);
   const held=records.filter(d=>d.state==='保留').length;
   const ref=records.filter(d=>d.state==='位置付けのみ').length;
   assert.deepEqual(nums,[records.length-held-ref,ref,held,483-records.length]);
   await p.selectOption('#topic',code);
   await count(records.length);
   await fit();
   const links=await p.locator('article p a').evaluateAll(as=>as.map(a=>[a.hash,a.parentElement.textContent.slice(a.textContent.length+1)]));
   const expected=data.flatMap(u=>(drafts[u.id]?.[code]?.refs||[]).map(n=>['#u-'+u.id.toLowerCase()+'/p'+n,u.points[n-1].text]));
   assert.deepEqual(links.sort(),expected.sort());
   for(const state of topics[code].states){
     await p.click('#filters button[value="'+state+'"]');
     await count(records.filter(d=>d.state===state).length);
   }
 }
 await p.click('details:first-child tbody button[value="B2"]');
 await p.selectOption('#also','B3');
 await p.click('#filters button[value="適用候補"]');
 await count(2);
 await p.selectOption('#pref','大阪府');
 await p.selectOption('#sector','私立');
 await p.fill('#q','試行錯誤');
 await count(1);
 await p.reload();
 await p.waitForSelector('article');
 await count(1);
 assert.equal(await p.locator('article h2').textContent(),'追手門学院大学');
 assert.equal(await p.locator('article b').count(),2);
 assert.equal(await p.locator('article strong').count(),1);
 const [tab]=await Promise.all([p.waitForEvent('popup'),p.locator('article p a').first().click()]);
 await tab.waitForSelector('#point-2.selected',{timeout:6000});
 await tab.close();
 await p.fill('#q','該当なしxxxxx');
 await count(0);
 await p.click('button[type=reset]');
 await count(Object.values(drafts).filter(r=>r.B2).length);
 await p.click('button[value=未判定]');
 await count(Object.values(drafts).filter(r=>!r.B2).length);
 await p.click('button[value=全校]');
 await count(483);
 await fit();
 await p.fill('#q','口頭試問');
 await count(18);
 assert.equal(await p.locator('article strong').count(),19);
 await p.fill('#q','os-u06');
 await count(1);
}

async function checkAnalysis(p){
 await p.goto(url+'#trend');
 await p.waitForSelector('#survey meter');
 for(const key of ['s','g','p']){
   await p.selectOption('#breakdown',key);
   const rows=await p.locator('#survey tbody tr').evaluateAll(rs=>rs.map(r=>[...r.cells].slice(3).map(c=>+c.textContent)));
   assert.deepEqual(rows.pop(),[483,310,793]);
   assert.deepEqual(rows.reduce((a,r)=>a.map((v,i)=>v+r[i]),[0,0,0]),[483,310,793]);
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await p.goto(url+'review.html?topic=B2&chart=1');
 await p.waitForSelector('#matrix button');
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 for(const key of ['g','p','first','s']){
   await p.selectOption('#by',key);
   const table=await p.locator('#matrix tbody tr').evaluateAll(rows=>rows.map(r=>[...r.cells].map(c=>c.textContent)));
   assert.equal(table.pop()[2],'483');
   assert.equal(table.reduce((sum,row)=>sum+Number(row[2]),0),483);
   for(const [name,,total,yes,hold,unknown] of table){
     const schools=data.filter(u=>u.points.length&&(key==='first'?drafts[u.id]['第1軸'].state:u[key])===name);
     assert.equal(schools.length,+total);
     assert.equal(schools.filter(u=>drafts[u.id].B2?.state==='適用候補').length,+yes);
     assert.equal(+total,+yes+ +hold+ +unknown);
   }
   await fit();
 }
 await p.click('#matrix button[aria-label^="私立 適用候補"]');
 await p.reload();
 await p.waitForSelector('article');
 assert.equal(await p.locator('article').count(),data.filter(u=>u.s==='私立'&&drafts[u.id]?.B2?.state==='適用候補').length);
 await p.selectOption('#topic','第1軸');
 await p.click('#filters button[value="保留"]');
 await p.selectOption('#issue','原文未確認');
 assert.equal(await p.locator('article').count(),13);
 await p.click('#preview');
 await p.waitForSelector('#list .draft');
 assert.equal(await p.locator('#list article').count(),13);
 await p.click('#clear');
 assert(!new URL(p.url()).searchParams.has('pool'));
 await p.goto(url+'?preview=1&code=B2&decision=適用候補');
 await p.waitForSelector('#list .draft');
 await checkLabels(p,['#code','#compareCode']);
 await p.click('#more');
 assert.equal(await p.locator('#list article').count(),Object.values(drafts).filter(r=>r.B2?.state==='適用候補').length);
 await fit();
 await p.fill('#q','試行錯誤');
 await p.click('#list .add');
 await p.click('nav a[href="#compare"]');
 await p.waitForSelector('#cmp .rh');
 assert.match(await p.locator('#cmp').innerText(),/学習のプロセスを重要視する/);
 await p.selectOption('#compareCode','第1軸');
 assert.match(await p.locator('#cmp').innerText(),/指示がないとき/);
 await fit();
 await p.click('nav a[href="#start"]');
 await p.click('#clear');
 assert.equal(await p.locator('#cnt b').first().textContent(),'793');
 await p.selectOption('#code','B3');
 await p.selectOption('#decision','適用候補');
 assert.equal(await p.locator('#list article').count(),3);
 await p.click('#list .draft a');
 await p.waitForSelector('#v-uni .selected');
}

async function checkIdeas(p){
 const {notes,options}=require('../site/ideas.json');
 await p.goto(url+'review.html');
 await p.click('a[href="./ideas.html"]');
 await p.waitForSelector('#bars button');
 await checkLabels(p,['#left','#right']);
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const rows=p.locator('article');
 const count=async n=>assert.equal(await rows.count(),n);
 for(const [code,{other}] of Object.entries(options)){
   if(await p.inputValue('#left')!==code)await p.selectOption('#left',code);
   assert.equal(await p.inputValue('#right'),other);
   const match=c=>Object.keys(drafts).filter(uid=>drafts[uid][c]?.state==='適用候補');
   const a=match(code),b=match(other);
   await count(new Set([...a,...b]).size);
   await fit();
   await p.click('#bars button[value=both]');
   await count(a.filter(uid=>b.includes(uid)).length);
 }
 await p.selectOption('#left','B2');
 await p.click('#bars button[value=trial]');
 await count(6);
 await p.reload();
 await p.waitForSelector('article');
 await count(6);
 await p.click('#bars button[value=process]');
 await count(32);
 await p.selectOption('#right','B5');
 await p.click('#bars button[value=left]');
 await fit();
 await p.click('#notes');
 await count(Object.keys(notes).length);
 await fit();
 const actual=await p.locator('article p a').evaluateAll(as=>as.map(a=>[a.hash,a.parentElement.textContent.slice(a.textContent.length+1)]));
 const expected=data.filter(u=>notes[u.id]).map(u=>{
   const n=notes[u.id].num;
   return ['#u-'+u.id.toLowerCase()+'/p'+n,u.points[n-1].text];
 });
 assert.deepEqual(actual,expected);
 await p.selectOption('#focus','原文未確認');
 await count(Object.values(notes).filter(n=>n.focus==='原文未確認').length);
 await p.click('#compare');
 await fit();
}

(async()=>{
 for(const engine of [chromium,webkit]){
   const browser=await engine.launch(engine===chromium?{channel:'chrome'}:{});
   try{
     for(const width of [1440,390,320]){
       const p=await browser.newPage({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500});
       p.setDefaultTimeout(6000);
       const errors=[];
       p.on('pageerror',e=>errors.push(e.message));
       if(width===1440)await checkDetails(p);
       await checkReview(p,width);
       await checkAnalysis(p);
       await checkIdeas(p);
       assert.deepEqual(errors,[]);
       console.log(engine.name(),width,'集計・絞り込み・根拠 OK');
       await p.close();
     }
   }finally{await browser.close()}
 }
})();
