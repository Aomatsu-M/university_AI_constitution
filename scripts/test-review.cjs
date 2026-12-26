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

async function checkReview(p,width){
 await p.goto(url+'#about');
 await p.click('a[href="./review.html"]');
 await p.waitForSelector('article');
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'横にはみ出しています '+width);
 const count=async n=>assert.equal(await p.locator('article').count(),n);
 await fit();
 if(width<1081)await p.click('summary');
 await fit();
 const table=await p.locator('tbody tr').evaluateAll(rows=>rows.map(r=>[r.querySelector('button').value,...[...r.cells].slice(1).map(c=>+c.textContent)]));
 assert.equal(table.length,21);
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
 await p.click('tbody button[value="B2"]');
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
 await count(5);
 await p.click('button[value=未判定]');
 await count(478);
 await p.click('button[value=全校]');
 await count(483);
 await fit();
 await p.fill('#q','口頭試問');
 await count(18);
 assert.equal(await p.locator('article strong').count(),19);
 await p.fill('#q','os-u06');
 await count(1);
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
       assert.deepEqual(errors,[]);
       console.log(engine.name(),width,'集計・絞り込み・根拠 OK');
       await p.close();
     }
   }finally{await browser.close()}
 }
})();
