// 大学としての生成AIの方針を探す。大学サイトを開いたブラウザで import し、go() で始めて tell() で読む。
// scan_site.mjs と違い、すべてのPDFは読まない。関係の深いページから順に読み、
// PDFは「名前に生成AIなどとあるもの」と「最新の学生便覧・履修要項など」だけを開く。
// robots.txt が断っている場所は読まない。
import { readPdf, sleep, awake } from "./scan_site.mjs";

const AI = /生成[系型]?\s?A[IＩ]|生成的?人工知能|ChatGPT|チャットGPT|対話型A[IＩ]|文章生成|[Gg]enerative\s?AI/;
const RULE = /禁止|認め(?:ない|ませ|られ)|不正|剽窃|そのまま|指示|明記|明示|許可|可否|ガイドライン|指針|方針|ポリシー|取扱|取り扱|留意|注意|(?:利用|使用|活用)に(?:つい|関す|あた|当た)/;
const NEAR = new RegExp(`(?:${AI.source})[^。]{0,120}(?:${RULE.source})|(?:禁止|不正|剽窃)[^。]{0,60}(?:${AI.source})`);
const NOISE = /公開講座|オープンキャンパス|受賞|講演|セミナー|シンポジウム|研究室|採択|コンテスト|共同研究|登壇|出版|寄稿|高校生|模擬授業/;
const BOOK = /便覧|履修(?:要項|要覧|の手引|ガイド|案内|の手びき)|学生(?:生活|の手引|ハンドブック|手帳)|キャンパスライフ|キャンパスガイド|STUDENT\s?(?:HAND|GUIDE)|学修(?:の手引|ガイド|要覧)|授業概要|binran|risyu|rishu|student_?(?:hand|guide)|handbook/i;
const PAST = /20(?:0\d|1\d|2[0-4])|平成|令和(?:元|[1-6１-６])(?!\d)|(?<![A-Za-z])[Rr][1-6](?!\d)/;
const dec = (u) => { try { return decodeURI(u); } catch { return u; } };
const flat = (s) => s.normalize("NFKC").replace(/\s+/g, "");

// 数字が小さいものから読む
function rank(label, path) {
  const t = label + " " + path;
  if (AI.test(t) || /gpt|genai|gen-ai|generative|seisei-?ai/i.test(path)) return 0;
  if (/ガイドライン|ポリシー|方針|規程|規則|便覧|履修|教務|学修|レポート|剽窃|不正行為|guideline|policy|kyomu|risyu|rishu|binran|regulation|kitei/i.test(t)) return 1;
  if (/在学生|在校生|学生生活|学生の(?:皆|方)|授業|試験|情報(?:センター|基盤|セキュリティ|システム|教育)|図書館|教育(?:推進|開発|支援|改革|の)|大学(?:概要|案内|について)|学長|DX|お知らせ|student|campus|current|library|media|about|president/i.test(t)) return 2;
  if (/news|topics|info|ニュース|トピックス|新着|\?p=|\/\d+\/?$/i.test(t)) return 3;
  if (/入試|受験|オープン|高校生|卒業生|同窓|採用|病院|診療|研究者|業績|イベント|クラブ|サークル|ブログ|就職|admission|nyushi|exam|event|blog|hospital|alumni|staff|teacher|profile|research|english|\/en\/|\/zh|\/ko/i.test(t)) return 5;
  return 4;
}

async function robots() {
  try {
    const r = await fetch("/robots.txt", { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return () => true;
    let names = [], open = false; const rules = [];
    for (const raw of (await r.text()).split(/\r?\n/)) {
      const m = raw.replace(/#.*/, "").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
      const k = m[1].toLowerCase();
      if (k === "user-agent") { if (open) { names = []; open = false; } names.push(m[2].toLowerCase()); continue; }
      open = true;
      if ((k === "disallow" || k === "allow") && m[2] && names.some((n) => n === "*" || /claude|anthropic/.test(n))) rules.push([k === "allow", m[2]]);
    }
    const list = rules.map(([ok, p]) => [ok, p.length, new RegExp("^" + p.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$|\$$/, "$"))]);
    return (path) => { let best = [true, -1]; for (const [ok, n, re] of list) if (n > best[1] && re.test(path)) best = [ok, n]; return best[0]; };
  } catch { return () => true; }
}

export async function go({ max = 1500, minutes = 9, books = 6, workers = 6, seconds = 3, seeds = [], no = null } = {}) {
  if (window.__f) return tell();
  awake();
  const F = (window.__f = { n: 0, bad: 0, hits: [], links: new Map(), pdf: new Map(), hosts: new Map(), read: [], state: "頁" });
  const host = location.hostname.replace(/^www\./, ""), base = location.hostname.split(".").slice(/\.(ac|or|ed|co|lg)\.jp$/.test(location.hostname) ? -3 : -2).join(".");
  const Q = [[], [], [], [], [], []], seen = new Set(), end = Date.now() + minutes * 60000;
  const allowed = await robots();
  if (!allowed("/")) { F.state = "robots.txt が読み込みを断っている"; return tell(); }
  const add = (href, label = "") => {
    let u; try { u = new URL(href, location.origin); } catch { return; }
    if (!/^http/.test(u.protocol)) return;
    if (location.protocol === "https:") u.protocol = "https:";
    u.hash = "";
    const h = u.hostname.replace(/^www\./, ""), l = flat(label).slice(0, 80);
    if (h !== host) {
      if (AI.test(l)) F.links.set(u.href, l);
      if (u.hostname.endsWith("." + base) || u.hostname === base) F.hosts.set(u.hostname, (F.hosts.get(u.hostname) || 0) + 1);
      return;
    }
    u.hostname = location.hostname;
    if (seen.has(u.href)) { if (l && F.pdf.has(u.href) && !F.pdf.get(u.href)) F.pdf.set(u.href, l); return; }
    if (!allowed(u.pathname + u.search) || (no && no.test(u.href))) return;
    seen.add(u.href);
    if (AI.test(l)) F.links.set(u.href, l);
    if (/\.pdf(?:$|&)/i.test(u.pathname) || /\.pdf(?:&|$)/i.test(u.search)) return void F.pdf.set(u.href, l);
    if (/\.(jpe?g|png|gif|svg|webp|zip|docx?|xlsx?|pptx?|mp[34]|css|js|xml|ics|json|woff2?)$/i.test(u.pathname) || u.search.length > 60 || /\/(?:tag|author|feed|wp-json|calendar)\/|search|login|print|replytocom/i.test(u.href)) return;
    const a = u.pathname.split("/").filter(Boolean); if (a.length - new Set(a).size > 1) return;
    Q[rank(l, dec(u.pathname + u.search))].push(u.href);
  };
  add(location.href); add("/"); seeds.forEach((s) => add(s));
  (async () => {
    const maps = ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]; let k = 0;
    while (maps.length && k++ < 14) try { const r = await fetch(maps.shift().replace(/^http:/, location.protocol), { signal: AbortSignal.timeout(10000) }); if (r.ok) for (const [, x] of (await r.text()).matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)/g)) /\.xml/.test(x) ? maps.push(x.trim()) : add(x.trim()); } catch { /* なければリンクをたどる */ }
  })();
  let busy = 0, deny = 0;
  const next = () => { for (const q of Q) if (q.length) return q.shift(); };
  F.job = (async () => {
    await Promise.all(Array.from({ length: workers }, async () => {
      while (F.n < max && Date.now() < end && deny < 15) {
        const u = next();
        if (!u) { if (!busy) break; await sleep(300); continue; }
        busy++; F.n++;
        try {
          const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
          if (r.status === 429 || r.status >= 500) { F.bad++; await sleep(5000); continue; }
          if (r.status === 403) { F.bad++; deny++; continue; }
          if (!r.ok) { F.bad++; continue; }
          deny = 0;
          const type = r.headers.get("content-type") || "";
          if (/pdf/.test(type)) { F.pdf.set(u, F.pdf.get(u) || ""); continue; }
          if (!/html/.test(type)) continue;
          const b = await r.arrayBuffer(), cs = (type.match(/charset=["']?([\w-]+)/i) || new TextDecoder("latin1").decode(b.slice(0, 3000)).match(/charset=["']?\s*([\w-]+)/i) || [])[1] || "utf-8";
          let s; try { s = new TextDecoder(cs).decode(b); } catch { s = new TextDecoder().decode(b); }
          const doc = new DOMParser().parseFromString(s, "text/html");
          let from = r.url || u; try { from = new URL(doc.querySelector("base[href]")?.getAttribute("href") || from, from).href; } catch { /* そのまま */ }
          for (const a of doc.querySelectorAll("a[href]")) { try { add(new URL(a.getAttribute("href"), from).href, a.textContent); } catch { /* 読めないURL */ } }
          doc.querySelectorAll("script,style,nav,header,footer").forEach((e) => e.remove());
          const text = flat(doc.body?.textContent || ""), title = flat(doc.querySelector("h1")?.textContent || "").slice(0, 40) + "|" + flat(doc.title).slice(0, 50);
          const m = text.match(NEAR);
          if (m) F.hits.push([new URL(u).pathname + new URL(u).search, title, (text.match(new RegExp(AI.source, "g")) || []).length, text.slice(Math.max(0, m.index - 40), m.index + 200)]);
          else if (AI.test(title)) F.hits.push([new URL(u).pathname, title, 1, text.slice(0, 160)]);
        } catch { F.bad++; } finally { busy--; }
      }
    }));
    F.left = Q.map((q) => q.length).join("/"); F.deny = deny;
    const all = [...F.pdf].map(([u, l]) => [u, l, l + " " + dec(u).split("/").slice(-2).join("/")]);
    const named = all.filter(([, , t]) => (AI.test(t) || /gpt|genai|generative|(?<!gaku)seisei[-_]?ai|(?<![a-z])ai[-_]?(?:guid|poli|use|riyo|tool)|(?<![A-Za-z])AI(?![A-Za-z]).*(?:利用|ガイド|指針|方針|注意)/i.test(t)) && !/数理|データサイエンス|認定|MDASH/.test(t));
    const book = all.filter(([, , t]) => BOOK.test(t) && !PAST.test(t) && !/科目等履修|入試|募集|志願|過去|時間割|登録|様式|申請|補助|奨学/.test(t)).sort((a, b) => /202[67]|令和[89]|[Rr][89]/.test(b[2]) - /202[67]|令和[89]|[Rr][89]/.test(a[2]));
    F.books = book.length;
    for (const [u, l] of [...named.slice(0, 25), ...book.slice(0, books)]) {
      F.state = `PDF ${F.read.length}`;
      try { const t = await readPdf(u); const h = t.slice(1).filter((x) => AI.test(x)); F.read.push([u, l, t[0], h.filter((x) => NEAR.test(x)).concat(h.filter((x) => !NEAR.test(x))).slice(0, 3)]); } catch (e) { F.read.push([u, l, "読めない " + e.name, []]); }
    }
    F.state = "完了"; save();
  })().catch((e) => { F.state = "完了 エラー" + e; });
  setInterval(() => { document.title = `${F.state} ${F.n}`; }, 2000);
  await Promise.race([F.job, sleep(seconds * 1000)]);
  return tell();
}

// タブが読み込み直されても結果を読めるように、終わったら同じタブに預ける
function save() { const F = window.__f; try { sessionStorage.setItem("fp", JSON.stringify({ ...F, job: 0, links: [...F.links], pdf: [...F.pdf].slice(0, 3000), hosts: [...F.hosts] })); } catch { /* 大きすぎるときは預けない */ } }
function back() { if (window.__f) return true; const d = JSON.parse(sessionStorage.getItem("fp") || "null"); if (d) window.__f = { ...d, links: new Map(d.links), pdf: new Map(d.pdf), hosts: new Map(d.hosts) }; return !!d; }

export function tell(max = 2600) {
  if (!back()) return ["結果が残っていない"];
  const F = window.__f, short = (u) => dec(u).replace(location.origin, "").slice(-110);
  const score = ([p, t, n]) => (AI.test(t) ? 20 : 0) + (RULE.test(t) ? 6 : 0) + Math.min(n, 12) - (NOISE.test(t) ? 14 : 0);
  const hits = [...new Map(F.hits.filter(([p, t]) => AI.test(t) || !/ニュース一覧|NEWS一覧|お知らせ一覧|メディア掲載|\/page\//i.test(t + p)).map((h) => [h[3].slice(40, 90), h])).values()].sort((a, b) => score(b) - score(a));
  const out = [`${location.hostname} ${F.state} 頁${F.n} 失敗${F.bad}${F.deny >= 15 ? "（403が続き中止）" : ""} 残り${F.left ?? "?"} PDF${F.pdf.size} 便覧など${F.books ?? "?"} 該当${hits.length} 別サイト ${[...F.hosts].sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]).join(" ")}`];
  for (const [u, l] of [...F.links].filter(([, l]) => !NOISE.test(l) && !/数理|データサイエンス/.test(l)).filter(([u, l]) => !/yomiuri|asahi|mainichi|nikkei|nhk|news\.yahoo|prtimes|\.jpg/.test(u)).slice(0, 10)) out.push(`☆${l.slice(0, 50)} ${short(u)}`);
  for (const [p, t, n, x] of hits.slice(0, 7)) out.push(`●${score([p, t, n]).toFixed(0)} ${dec(p).slice(0, 90)} ${t.slice(0, 45)} ${x.slice(0, 170)}`);
  for (const [u, l, s, h] of F.read) out.push(`${h.length ? "■" : "－"}${l.slice(0, 26)} ${short(u).slice(-70)} ${s.replace(/^\S+ /, "").slice(0, 40)}${h.map((x) => { const i = Math.max(0, x.search(AI) - 30); return "\n   " + x.slice(2, 8) + x.slice(i, i + 190); }).join("")}`);
  return out.join("\n").replace(/[?=&]/g, "_").slice(0, max).match(/[\s\S]{1,900}/g);
}

// 資料の本文を返す。ページは見出しから、PDFは先頭から読む。from で続きの位置を指定する。
export async function doc(url, max = 2700, from = 0) {
  let t;
  if (/\.pdf(?:$|&)/i.test(url)) t = (await readPdf(url, { full: true })).join("\n");
  else {
    const r = await fetch(url), b = await r.arrayBuffer(), cs = (new TextDecoder("latin1").decode(b.slice(0, 3000)).match(/charset=["']?\s*([\w-]+)/i) || [])[1] || "utf-8";
    const d = new DOMParser().parseFromString(new TextDecoder(cs).decode(b), "text/html");
    d.querySelectorAll("script,style,nav,header,footer,noscript").forEach((e) => e.remove());
    t = flat(d.body.textContent); const h = flat(d.querySelector("h1")?.textContent || ""), i = t.search(NEAR), j = h ? t.indexOf(h) : -1;
    t = t.slice(j >= 0 && j <= i ? j : Math.max(0, i - 250));
  }
  return `【${t.length}字】` + t.slice(from, from + max).replace(/[?=&]/g, "_");
}

// tell() の短い版と、いちばん方針らしいページの本文を一度に返す。
export async function top({ list = 1500, text = 2400, url = null } = {}) {
  const a = tell(list).join(""), best = url || (window.__f.hits.filter(([, t]) => AI.test(t) && RULE.test(t) && !NOISE.test(t)).sort((x, y) => y[2] - x[2])[0] || [])[0];
  let b = ""; if (best && window.__f.state !== "頁") try { b = "\n▼" + best + " " + (await doc(best, text)); } catch (e) { b = "\n▼" + best + " " + e.name; }
  return (a + b).match(/[\s\S]{1,900}/g);
}
