// 大学サイトのページをたどり、便覧・要項・シラバスなどのPDFを全ページ検索する。
// 大学サイトを開いたブラウザ上で import し、scan({seeds:["/"]}) を実行する。
// 進み具合と結果は window.__s に入る。ログインが必要なページやパスワード付きPDFは読まない。
const CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/";
const LINK = /便覧|履修|要項|要覧|ハンドブック|ガイド|手引|在学|在校|学生の|生成|AI|ChatGPT|シラバス|入試|選抜|入学|規程|規則|レポート|図書館|授業|受験|教育情報|情報公開|情報の公/;
const FILE = /便覧|履修|要項|要覧|ハンドブック|ガイド|手引|しおり|AI|ChatGPT|シラバス|学則|懲戒|レポート|選抜|入試|試験|課題|risyu|rishu|youkou|yoko|binran|guide|syllabus|handbook|gpt|boshu|bosyu|genai/i;
const OLD = /20(1\d|2[0-4])年|令和[元1-6]年|平成|評価書|報告書|決算/;
const HIT = "(?:生成[系型]?A[Il]|ChatGPT|(?<![A-Za-z])AI(?![A-Za-z]))";
const norm = (s) => s.normalize("NFKC").replace(/\s+/g, "").replace(/[?&=]/g, "_");
const name = (u) => decodeURI(u.split("/").pop()).slice(-50);

let lib;
async function pdfjs() {
  if (lib) return lib;
  lib = await import(CDN + "build/pdf.min.mjs");
  const code = await fetch(CDN + "build/pdf.worker.min.mjs").then((r) => r.text());
  lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  return lib;
}

export async function readPdf(url, { full = false, pages = null } = {}) {
  const L = await pdfjs();
  const data = await (await fetch(url)).arrayBuffer();
  const pdf = await L.getDocument({ data, cMapUrl: CDN + "cmaps/", cMapPacked: true }).promise;
  const short = [], out = [];
  let head = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const text = norm((await page.getTextContent()).items.map((x) => x.str).join(""));
    page.cleanup();
    if (i === 1) head = text.slice(0, 40);
    if (text.length < 40) short.push(i); // 画像だけのページは目で読む
    if (full || pages?.includes(i)) for (let k = 0; k < text.length; k += 900) out.push(`  [p${i}] ` + text.slice(k, k + 900));
    else if (!pages) for (const m of text.matchAll(new RegExp(`.{0,220}${HIT}.{0,330}`, "g"))) out.push(`  [p${i}] ` + m[0]);
  }
  const n = pdf.numPages;
  await pdf.destroy();
  return [`${name(url)} 全${n}頁 文字なし=${short.length > 12 ? short.length + "頁" : short.join(",") || "0"} ${head}`, ...out];
}

export async function scan({ seeds = ["/"], max = 80, extra = [], under = "/", only = null, limit = 60 } = {}) {
  const S = (window.__s = { state: "開始", html: [], pdf: [], skip: [] });
  const host = location.hostname.replace(/^www\./, "");
  const seen = new Set(), files = new Map();
  let queue = seeds.map((s) => [new URL(s, location.origin).href, 0]), n = 0, err = 0;
  while (queue.length && n < max) {
    const batch = queue.splice(0, 8).filter(([u]) => !seen.has(u) && seen.add(u));
    n += batch.length;
    await Promise.all(batch.map(async ([u, depth]) => {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
        if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) return void err++;
        const doc = new DOMParser().parseFromString(await r.text(), "text/html");
        doc.querySelectorAll("script,style").forEach((e) => e.remove());
        for (const m of norm(doc.body.textContent).matchAll(/.{0,120}(?:生成[系型]?AI|ChatGPT).{0,200}/g)) S.html.push(`[${new URL(u).pathname}] ` + m[0]);
        for (const a of doc.querySelectorAll("a[href]")) {
          let h;
          try { h = new URL(a.getAttribute("href"), u); } catch { continue; }
          h.hash = "";
          if (!/^http/.test(h.protocol) || !h.hostname.endsWith(host)) continue;
          const label = norm(a.textContent).slice(0, 40);
          if (/\.pdf$/i.test(h.pathname)) { if (!files.has(h.href)) files.set(h.href, label); }
          else if (depth < 2 && LINK.test(label) && h.pathname.startsWith(under) && !/\.(jpe?g|png|zip|docx?|xlsx?)$/i.test(h.pathname) && !seen.has(h.href)) queue.push([h.href, depth + 1]);
        }
      } catch { err++; }
    }));
    S.state = `ページ${n} 残り${queue.length} PDF${files.size}`;
  }
  const want = (u, l) => (only ? only.test(l + name(u)) : FILE.test(l + name(u)) && !OLD.test(l));
  const list = [...new Set([...extra.map((e) => new URL(e, location.origin).href), ...[...files].filter(([u, l]) => want(u, l)).map(([u]) => u)])];
  const run = list.slice(0, limit);
  S.skip = [...files].filter(([u]) => !run.includes(u)).map(([u, l]) => `${l} ${name(u)}`);
  const top = `ページ${n} 未巡回${queue.length} 失敗${err} PDF${files.size} 対象${list.length}`;
  let k = 0;
  for (const u of run) {
    S.state = `${top} 読了${k}`;
    try { S.pdf.push(...(await readPdf(u)).map((t, i) => (i ? t : (files.get(u) || "") + " " + t))); }
    catch (e) { S.pdf.push(`${name(u)} 読めない ${String(e).slice(0, 60)}`); }
    k++;
  }
  S.state = `${top} 読了${k} 完了`;
}

export const show = (skip = 0) => [window.__s.state, ...window.__s.html.slice(0, 25), "--PDF", ...window.__s.pdf, "--未読のPDF", ...window.__s.skip.slice(0, skip)];
