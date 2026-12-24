// 大学サイトのページをたどり、便覧・要項・シラバスなどのPDFを全ページ検索する。
// 大学サイトを開いたブラウザ上で import し、scan({seeds:["/"]}) を実行する。
// 進み具合と結果は window.__s に入る。ログインが必要なページやパスワード付きPDFは読まない。
// 「文字なし」の頁と「文字化け」のPDFは検索できていないので、ocrPdf() か目視で確かめる。
const CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/";
const LINK = /便覧|履修|要項|要覧|ハンドブック|ガイド|手引|在学|在校|学生の|生成|AI|ChatGPT|シラバス|入試|選抜|入学|規程|規則|レポート|図書館|授業|受験|教育情報|情報公開|情報の公/;
const FILE = /便覧|履修|要項|要覧|ハンドブック|ガイド|手引|しおり|AI|ChatGPT|シラバス|学則|懲戒|レポート|選抜|入試|試験|課題|risyu|rishu|youkou|yoko|binran|guide|syllabus|handbook|gpt|boshu|bosyu|genai/i;
const OLD = /20(1\d|2[0-4])年|令和[元1-6]年|平成|評価書|報告書|決算/;
// 検索の前に空白を除くので、英文の「use of AI tools」は「useofAItools」になる。前後が小文字や記号の AI も拾う（OpenAI は除く）
const EN = "(?<=[a-z.,:;()])(?<![Oo]pen)AI(?=[a-z.,:;()-]|$)";
const HIT = "(?:生成[系型]?A[Il]|ChatGPT|(?<![A-Za-z])AI(?![A-Za-z])|" + EN + ")";
// URLの ? 以降には利用者ごとの情報が入りうるので、結果に出さない
// 英数字だけが29文字ずれて化けるPDFがある（AI が「$,」、ChatGPT が「&KDW*37」になる）ので、元に戻して検索する
const fix = (s) => s.replace(/&?KDW\*37/g, "ChatGPT").replace(/(生成(?:系|型)?|人工知能\(?|等の|各種)\$,/g, "$1AI").replace(/\$,(?=[をがはにのでも、。やによ技ツ利活])/g, "AI");
const norm = (s) => fix(s.normalize("NFKC").replace(/\?[\w%.-]+=[^\s<>"]*/g, "").replace(/\s+/g, ""));
// Shift_JIS などで % 表記したURLは decodeURI で読めないので、そのまま使う
const dec = (u) => { try { return decodeURI(u); } catch { return u; } };
// 拡張子のないPDF（/download_file/view/7318/227 など）は、末尾だけでは区別できないので前の部分も使う
// abm.php?f=…pdf のようにどれも同じ名前になるものは、? のあとで区別する
const name = (u) => { const a = u.split("?")[0].split("/"), l = a.pop(); if (/\.(php|cgi|aspx?|jsp|do)$/i.test(l) && u.includes("?")) return u.split("?")[1].replace(/%[0-9A-F]{2}/gi, "").replace(/[^\w.]+/g, "_").slice(0, 50); return dec(/\.\w{2,5}$/.test(l) ? l : a.slice(-2).concat(l).join("_")).slice(-50); };

// 古いページは Shift_JIS や EUC-JP のことがある。ヘッダーに文字コードがなければ、HTMLの meta から判断する
async function body(r) {
  const b = await r.arrayBuffer();
  let cs = (r.headers.get("content-type") || "").match(/charset=["']?([\w-]+)/i)?.[1];
  cs ||= new TextDecoder("latin1").decode(b.slice(0, 3000)).match(/charset=["']?\s*([\w-]+)/i)?.[1] || "utf-8";
  if (!/utf-?8/i.test(cs)) (window.__cs = window.__cs || new Set()).add(cs);
  try { return new TextDecoder(cs).decode(b); } catch { return new TextDecoder().decode(b); }
}

// 裏のタブでは setTimeout が1分に1回しか動かないので、Worker の時計で待つ。Worker を作れないサイトでは setTimeout を使う
let clock, ticket = 0;
const waiting = new Map();
export function sleep(ms) {
  try {
    if (!clock) {
      clock = new Worker(URL.createObjectURL(new Blob(["onmessage=(e)=>setTimeout(()=>postMessage(e.data[0]),e.data[1])"], { type: "text/javascript" })));
      clock.onmessage = (e) => { waiting.get(e.data)?.(); waiting.delete(e.data); };
      clock.onerror = () => { clock = null; for (const f of waiting.values()) f(); waiting.clear(); };
    }
    return new Promise((r) => { const i = ++ticket; waiting.set(i, r); clock.postMessage([i, ms]); });
  } catch { return new Promise((r) => setTimeout(r, ms)); }
}

// 応答が止まりやすいサイトでは、go({ pace: 1500 }) のようにして、読み込みの間隔を空ける
let gap = 0, next = 0;
async function get(u, ms) {
  if (gap) { const now = Date.now(); next = Math.max(now, next) + gap; await sleep(next - now); }
  return fetch(u, { signal: AbortSignal.timeout(ms) });
}

// リンクの基準になるURL。転送された先のURLと、<base href> の指定に合わせる
const root = (doc, r, u) => { const at = r.url || u; try { return new URL(doc.querySelector("base[href]")?.getAttribute("href") || at, at).href; } catch { return at; } };

let lib;
async function pdfjs() {
  if (lib) return lib;
  lib = await import(CDN + "build/pdf.min.mjs");
  const code = await fetch(CDN + "build/pdf.worker.min.mjs").then((r) => r.text());
  lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  return lib;
}

export async function readPdf(url, { full = false, pages = null } = {}) {
  // https のページから http のPDFは読めないので、https に直す。別のサイトのPDFは、許可がなければ読めないので待たずにあきらめる
  if (location.protocol === "https:") url = url.replace(/^http:/, "https:");
  const same = new URL(url, location.href).origin === location.origin;
  const L = await pdfjs();
  // 混雑すると、PDFの代わりに短いエラーページを返すサイトがある。間隔を空けて取り直す。
  let data;
  for (let k = 0; ; k++) {
    try {
      const r = same ? await get(url, 90000) : await fetch(url, { signal: AbortSignal.timeout(10000) });
      data = await r.arrayBuffer();
      if (same) window.__deny = r.status === 403 ? (window.__deny || 0) + 1 : 0; // 403 が続いたら rest() を止める
      if (r.status === 404 || r.status === 403 || new TextDecoder("latin1").decode(data.slice(0, 1024)).includes("%PDF")) break;
    } catch (e) { if (k >= 3 || !same) throw e; }
    if (k >= 3) break;
    await sleep(4000 * 2 ** k);
  }
  const pdf = await L.getDocument({ data, cMapUrl: CDN + "cmaps/", cMapPacked: true }).promise;
  const short = [], out = [];
  let head = "", all = 0, odd = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const text = norm((await page.getTextContent()).items.map((x) => x.str).join(""));
    page.cleanup();
    all += text.length;
    odd += (text.match(/[\u0000-\u0008\u000e-\u001f\u0b80-\u10ff\u1200-\u1dff\ue000-\uf8ff\u3200-\u32ff\u3400-\u4dbf]/g) || []).length;
    if (i === 1) head = text.slice(0, 40);
    if (text.length < 40) short.push(i); // 画像だけのページは目で読む
    if (full || pages?.includes(i)) for (let k = 0; k < text.length; k += 900) out.push(`  [p${i}] ` + text.slice(k, k + 900));
    else if (!pages) for (const m of text.matchAll(new RegExp(`.{0,220}${HIT}.{0,330}`, "g"))) out.push(`  [p${i}] ` + m[0]);
  }
  const n = pdf.numPages;
  await pdf.destroy();
  const garbled = all > 300 && odd / all > 0.05 ? " 【文字化け】" : "";
  return [`${name(url)} 全${n}頁 文字なし=${short.length > 12 ? short.length + "頁" : short.join(",") || "0"}${garbled} ${head}`, ...out];
}

// 画像だけのPDFや文字化けしたPDFを文字認識で検索する。1頁に5〜10秒かかる。結果は window.__ocr に入る。
export async function ocrPdf(url, { pages = null, width = 1500, workers = 2 } = {}) {
  const S = (window.__ocr = { state: "準備", text: {}, hits: [] });
  const L = await pdfjs();
  const pdf = await L.getDocument({ data: await (await fetch(url)).arrayBuffer(), cMapUrl: CDN + "cmaps/", cMapPacked: true }).promise;
  const T = (await import("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js")).default;
  let list = Array.isArray(pages) ? pages : Array.from({ length: pdf.numPages }, (_, i) => i + 1);
  // pages: "blank" のときは、文字の入っていない頁だけを読む
  if (pages === "blank") { const none = []; for (const i of list) { const g = await pdf.getPage(i), t = norm((await g.getTextContent()).items.map((x) => x.str).join("")); if (t.length < 30) none.push(i); g.cleanup(); } list = none; }
  const rest = [...list];
  await Promise.all(Array.from({ length: workers }, async () => {
    const w = await T.createWorker("jpn");
    while (rest.length) {
      const i = rest.shift();
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const c = document.createElement("canvas");
      c.width = viewport.width; c.height = viewport.height;
      // intent が print でないと、裏のタブでは描画が進まない
      await page.render({ canvasContext: c.getContext("2d"), viewport, intent: "print" }).promise;
      const text = norm((await w.recognize(c)).data.text);
      S.text[i] = text;
      for (const m of text.matchAll(/.{0,120}(?:(?<![A-Za-z])A[Il1](?![A-Za-z])|生成|Chat|人工知能).{0,200}/g)) S.hits.push(`[p${i}] ` + m[0]);
      S.state = `${Object.keys(S.text).length}/${list.length}頁`;
      page.cleanup();
    }
    await w.terminate();
  }));
  S.state += " 完了";
}

// サイト内のPDFのうち、名前が re に合うものの画像だけのページをまとめて文字認識で検索する。
// urls を渡せば、そのPDFだけを読む。待たずに呼び、経過と結果は window.__oi を見る。
export async function ocrImages({ re = null, urls = [], seeds = ["/"], under = "/", max = 80, limit = 400, workers = 4 } = {}) {
  const S = (window.__oi = { state: "巡回", done: [], hits: [] });
  if (re) {
    await scan({ seeds, under, max, limit: 0 });
    for (const [u, l] of window.__s.links) if (re.test(l + " " + dec(u)) && !urls.includes(u)) urls.push(u);
  }
  let used = 0;
  for (const u of urls) {
    try {
      const r = await readPdf(u, { full: true });
      const n = +r[0].match(/全(\d+)頁/)[1], len = {};
      for (const x of r.slice(1)) { const m = x.match(/\[p(\d+)\] ([\s\S]*)/); len[m[1]] = (len[m[1]] || 0) + m[2].length; }
      const all = Array.from({ length: n }, (_, i) => i + 1);
      const pages = (/文字化け/.test(r[0]) ? all : all.filter((i) => !(len[i] >= 40))).slice(0, limit - used);
      S.state = `${S.done.length + 1}/${urls.length}件目 ${name(u)} 画像${pages.length}/${n}頁`;
      if (pages.length) { await ocrPdf(u, { pages, workers }); S.hits.push(...window.__ocr.hits.map((h) => name(u) + " " + h)); }
      used += pages.length;
      S.done.push(`${name(u)} 画像${pages.length}/${n}頁`);
    } catch (e) { S.done.push(`${name(u)} 読めない ${e.message}`.slice(0, 90)); }
  }
  S.state = `完了 ${urls.length}件 画像${used}頁`;
}

export async function scan({ seeds = ["/"], max = 80, extra = [], under = "/", only = null, limit = 60, until = Infinity } = {}) {
  const S = (window.__s = { state: "開始", html: [], outside: [], pdf: [], skip: [] });
  const host = location.hostname.replace(/^www\./, "");
  const seen = new Set(), files = new Map(), labels = new Map();
  let queue = seeds.map((s) => [new URL(s, location.origin).href, 0]), n = 0, err = 0;
  while (queue.length && n < max && Date.now() < until) {
    const batch = queue.splice(0, 8).filter(([u]) => !seen.has(u) && seen.add(u));
    n += batch.length;
    await Promise.all(batch.map(async ([u, depth]) => {
      try {
        const r = await get(u, 12000);
        const type = r.headers.get("content-type") || "";
        if (r.ok && /pdf/.test(type)) { files.set(u, labels.get(u) || ""); return; }
        if (!r.ok || !/html/.test(type)) return void err++;
        const doc = new DOMParser().parseFromString(await body(r), "text/html");
        doc.querySelectorAll("script,style").forEach((e) => e.remove());
        for (const m of norm(doc.body.textContent).matchAll(/.{0,120}(?:生成[系型]?AI|ChatGPT).{0,200}/g)) S.html.push(`[${new URL(u).pathname}] ` + m[0]);
        for (const m of norm(doc.body.textContent).matchAll(new RegExp(`.{0,60}(?:${PLAIN}).{0,150}`, "g"))) if (!/生成/.test(m[0])) S.html.push(`[${new URL(u).pathname}] ` + m[0]);
        const from = root(doc, r, u);
        for (const a of doc.querySelectorAll("a[href]")) {
          let h;
          try { h = new URL(a.getAttribute("href"), from); } catch { continue; }
          h.hash = "";
          if (!/^http/.test(h.protocol)) continue;
          const label = norm(a.textContent).slice(0, 40);
          if (!h.hostname.endsWith(host)) {
            // 指針をGoogleドライブなど外部に置く大学がある
            const line = `${label} ${h.origin}${h.pathname}`;
            if (/生成|AI|ChatGPT|便覧|手引|要項/.test(label) && !S.outside.includes(line)) S.outside.push(line);
            continue;
          }
          labels.set(h.href, label);
          // download.php?f=xxx.pdf のように、? 以降にファイル名を持つPDFもある
          if (/\.pdf$/i.test(h.pathname) || /\.pdf(&|$)/i.test(h.search)) { if (!files.has(h.href)) files.set(h.href, label); }
          else if (depth < 2 && LINK.test(label) && h.pathname.startsWith(under) && !/\.(jpe?g|png|zip|docx?|xlsx?)$/i.test(h.pathname) && !seen.has(h.href)) queue.push([h.href, depth + 1]);
        }
      } catch { err++; }
    }));
    S.state = `ページ${n} 残り${queue.length} PDF${files.size}`;
  }
  const want = (u, l) => (only ? only.test(l + name(u)) : FILE.test(l + name(u)) && !OLD.test(l));
  const list = [...new Set([...extra.map((e) => new URL(e, location.origin).href), ...[...files].filter(([u, l]) => want(u, l)).map(([u]) => u)])];
  const run = list.slice(0, limit);
  S.read = new Set(run); // 名前が同じで中身の違うPDFを読み飛ばさないように、URLで覚える
  S.links = [...files];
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

export const show = (skip = 0) => [window.__s.state, ...window.__s.html.slice(0, 25), "--外部", ...window.__s.outside.slice(0, 25), "--PDF", ...window.__s.pdf, "--未読のPDF", ...window.__s.skip.slice(0, skip)];

// 利用条件らしい箇所だけを短く返す。該当のないPDFは名前だけを並べる。検索できなかった頁も示す。
export function brief(len = 330) {
  const S = window.__s, out = [S.state], none = [], check = [];
  const RULE = /利用|使用|活用|認め|禁止|不正|剽窃|転記|作成|指示/;
  const cut = (x) => {
    const m = x.match(/^\s*(\[[^\]]*\])?\s*([\s\S]*)$/), t = m[2];
    const at = Math.max(0, t.search(new RegExp(HIT)) - 40);
    return `  ${m[1] || ""} ` + t.slice(at, at + len);
  };
  const seen = new Set();
  for (const h of S.html) { const c = cut(h); if (RULE.test(c) && !seen.has(c) && seen.add(c) && seen.size < 14) out.push(c); }
  out.push("--外部", ...S.outside.filter((x) => /生成|AI|ChatGPT|便覧|手引|要項|履修/.test(x)).slice(0, 12).map((x) => x.slice(0, 150)), "--PDF");
  let head = "", hits = [];
  const flush = () => {
    if (!head) return;
    const m = head.match(/全\d+頁 文字なし=(\S+)( 【文字化け】)?/);
    if (!m || m[1] !== "0" || m[2]) check.push(head.slice(0, 90));
    if (hits.length) out.push(head.slice(0, 110), ...hits.slice(0, 4)); else none.push(head.split(" 全")[0].slice(-60));
  };
  for (const x of S.pdf) {
    if (x.startsWith("  [")) { const c = cut(x); if (/生成|ChatGPT/.test(c) && RULE.test(c) && !/\.{8}|·{8}/.test(c)) hits.push(c); }
    else { flush(); head = x; hits = []; }
  }
  flush();
  return [...out, "--該当なし " + none.join(" / "), "--文字を読めない頁あり", ...check];
}

// 名前に word を含むPDFのURLを返す。
export const urls = (word) => (window.__s.links || []).filter(([u, l]) => (l + dec(u)).includes(word)).map(([u, l]) => `${l} ${new URL(u).pathname}`);

// 登録済みの大学の見落とし点検。data/master.json にないものだけを短く返す。
// 対象は、? 付きURLのPDF、外部サイトに置かれた方針、生成AIの条件を書いたページ。
export async function audit({ seeds = ["/"], max = 90, seconds = 40 } = {}) {
  const end = Date.now() + seconds * 1000;
  const key = (u) => { const h = new URL(u, location.origin); return (h.hostname.replace(/^www\./, "") + dec(h.pathname)).replace(/(\/index\.\w+|\/)$/, ""); };
  const master = await fetch(new URL("../data/master.json", import.meta.url)).then((r) => r.json());
  const known = new Set([...master.sources.map((x) => x.url), ...master.previousVersions.map((x) => x.url), ...master.unverifiedDocuments.map((x) => x.evidenceUrl)].filter(Boolean).map((u) => { try { return key(u); } catch { return ""; } }));
  await scan({ seeds, max, limit: 0, until: end - seconds * 400 });
  const S = window.__s, AIWORD = /生成[系型]?A[Il]|ChatGPT/;
  const RULE = /(?:生成[系型]?A[Il]|ChatGPT)[^。]{0,120}(?:禁止|認め|不正|剽窃|そのまま|指示に従|明記|明示|留意|ガイドライン|指針|方針|注意)/;
  const query = S.links.filter(([u]) => !/\.pdf$/i.test(new URL(u).pathname));
  const out = [document.title.slice(0, 24) + " " + S.state.replace(/ 対象.*/, "") + ` ?付き${query.length}`];
  const pages = new Map();
  for (const h of S.html) {
    const m = h.match(/^\[([^\]]*)\] ([\s\S]*)/), hit = m && m[2].match(RULE);
    const text = hit && m[2].slice(hit.index, hit.index + 130);
    // 共通メニューの文は、どのページにも出るので1回だけ示す
    if (hit && !known.has(key(m[1])) && ![...pages.values()].some((t) => t.slice(0, 30) === text.slice(0, 30))) pages.set(m[1], text);
  }
  for (const [p, t] of [...pages].slice(0, 6)) out.push(`頁 ${p} ${t}`);
  for (const x of S.outside.filter((x) => (AIWORD.test(x) || /便覧|手引|履修|要項/.test(x)) && !/mext\.go|cao\.go|prtimes/.test(x)).slice(0, 6)) out.push("外 " + x.slice(0, 130));
  for (const [u, l] of S.links) if (!known.has(key(u)) && (AIWORD.test(l) || /gpt|genai|(?<!gaku)seisei|ai[_-]?guid/i.test(dec(u).split("/").pop()))) out.push(`AI文書 ${l} ${new URL(u).pathname}`);
  const want = query.filter(([u, l]) => FILE.test(l + dec(new URL(u).search)) && !OLD.test(l) && !/過去問|結果|解答/.test(l));
  let k = 0;
  for (const [u, l] of want) {
    if (Date.now() > end) break;
    k++;
    try {
      const t = await readPdf(u), hits = t.slice(1).filter((x) => RULE.test(x));
      if (hits.length) out.push(`?付きPDF ${l} ${hits.map((x) => { const i = x.search(RULE); return x.slice(2, 8) + x.slice(i, i + 160); }).slice(0, 2).join(" ／ ")}`);
      if (/【文字化け】|文字なし=\d+頁/.test(t[0])) out.push(`読めない ${l} ${t[0].slice(0, 60)}`);
    } catch { /* 読めないPDFは件数に出る */ }
  }
  if (want.length) out.push(`?付きPDF ${want.length}件中${k}件を確認`);
  return out;
}

// 学生便覧・要項・シラバスのPDFまで読み、利用条件らしい箇所だけを短く返す。
// start() で始めて最大 seconds 秒待ち、終わらなければ report() を続けて呼ぶ。
const STRICT = /禁止|認め|不正|剽窃|そのまま|指示|明記|明示|同様|控え|ては[ない]|ないこと|可否|留意|注意|可能性があ|慎重|ルール|守[るりっ]|責任|適切|依存|頼[らりっ]|自分の言葉|自らの言葉|許可|相談|引用|推奨|対象と|対象外|使用した|利用した|用いた/;
// 「AI等が作成したレポート」のように、「生成」の付かない書き方も拾う
const PLAIN = "(?<![A-Za-z])A[Il](?![A-Za-z])[^。]{0,60}(?:レポート|課題|作成し|作成さ|使用|利用|禁止|提出|許可|不正|剽窃|代筆|頼)|(?:レポート|提出|不正|禁止|剽窃|代筆)[^。]{0,50}(?<![A-Za-z])A[Il](?![A-Za-z])|" + EN + "|人工知能[^。]{0,40}(?:レポート|作成し|作成さ|使用|利用|禁止|提出)";
const ANY = "生成[系型]?A[Il]|ChatGPT|チャットGPT|" + PLAIN;
const wait = async (seconds) => { const end = Date.now() + seconds * 1000; while (Date.now() < end && !/完了/.test(window.__s.state)) await sleep(500); };
export async function start(options = {}, seconds = 38) {
  scan({ max: 70, limit: 34, ...options });
  await wait(seconds);
  return window.__s.state;
}
export async function report(seconds = 38) {
  await wait(seconds);
  const S = window.__s, out = [S.state], unread = [], done = [], rest = [];
  const cut = (x) => { const i = x.search(new RegExp(ANY)); return i < 0 ? "" : x.slice(0, 8) + x.slice(Math.max(8, i - 70), i + 170); };
  const seen = new Set();
  for (const x of S.html) { const c = cut(x); if (RULEX.test(c) && !seen.has(c.slice(-60)) && seen.add(c.slice(-60)) && seen.size < 8) out.push(`頁 ${x.slice(0, x.indexOf("]") + 1)} ${c.slice(8)}`); }
  for (const x of S.outside.filter((x) => /生成|ChatGPT|便覧|手引|要項|履修/.test(x)).slice(0, 6)) out.push("外 " + x.slice(0, 120));
  let head = "", k = 0;
  for (const x of S.pdf) {
    if (!x.startsWith("  [")) {
      head = x; k = 0;
      const m = x.match(/文字なし=(\S+)/);
      if (!m || /頁/.test(m[1]) || m[1].split(",").length > 5 || /文字化け/.test(x)) unread.push(x.slice(0, 80));
      done.push(x.split(" 全")[0].slice(0, 22));
      continue;
    }
    const c = cut(x);
    if (!c) continue;
    // 上限を超えた分と、条件に合わなかった言及も、件数か短い抜粋で必ず知らせる
    if (RULEX.test(c) && k < 8) { if (!k++) out.push("■" + head.slice(0, 90)); out.push(c); }
    else rest.push(`${head.slice(0, 14)}${c.slice(0, 8).trim()} ${c.slice(58, 118)}`);
  }
  return [...out, `--ほかの言及 ${rest.length}件`, ...rest.slice(0, 14), "--読めない頁が多い", ...unread.slice(0, 14), "--読んだPDF " + done.join("/").slice(0, 700)];
}

const AI = new RegExp(ANY, "g");
const near = (t, before = 90, after = 230) => [...t.matchAll(AI)].map((m) => t.slice(Math.max(0, m.index - before), m.index + after)).filter((x, i, a) => !i || !a[i - 1].includes(x.slice(before, before + 40)));

// page.php?id=7 や ?p=123 のような、番号で頁を分けるURLかどうか
function isNumbered(u) {
  const q = [...u.searchParams];
  if (!q.length || q.length > 2 || u.search.length > 45 || !q.every(([k, v]) => /^(id|p|page_id|post|content|contents?_?id|no|num|nid|cid|aid|eid|pid|tid|sid|gid|entry|entry_?id|item_?id|article|article_?id|news|news_?id|topics?|topics?_?id|detail|info|info_?id|seq|code|key|bid|did|uid|kiji|m|c|cat|type|page|act|action|mode|cmd)$/i.test(k) && /^[\w-]{1,24}$/.test(v))) return false;
  if (!q.some(([k, v]) => /\d/.test(v) || /^(content|page|key|code|detail|p|id)$/i.test(k)) || q.some(([k, v]) => /^(m|cat|c)$/i.test(k) && q.length === 1 && /^\d{6,8}$/.test(v)) || /search|calendar|login|print|cart|rss|feed/i.test(u.href)) return false;
  return true;
}

// 番号で頁を分けるサイトかどうかを、入口から少しだけたどって調べる。以前の版はそうした頁を読んでいなかったので、やり直しが必要かの判断に使う
export async function numberedLinks({ max = 60, seconds = 18 } = {}) {
  const end = Date.now() + seconds * 1000, seen = new Set(), found = new Map(), queue = [location.origin + "/", location.href.split("#")[0]];
  let n = 0;
  await Promise.all([0, 1, 2, 3, 4, 5].map(async (k) => {
    if (k) await sleep(1500);
    while (queue.length && n < max && Date.now() < end) {
      const u = queue.shift();
      if (seen.has(u)) continue; seen.add(u); n++;
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
        if (!r.ok || !/html/.test(r.headers.get("content-type") || "")) continue;
        const doc = new DOMParser().parseFromString(await body(r), "text/html"), from = root(doc, r, u), next = [];
        for (const a of doc.querySelectorAll("a[href]")) {
          let x; try { x = new URL(a.getAttribute("href"), from); } catch { continue; }
          if (x.hostname.replace(/^www\./, "") !== location.hostname.replace(/^www\./, "")) continue;
          x.hash = "";
          if (x.search) { if (isNumbered(x)) { const p = x.pathname + " " + [...x.searchParams.keys()].join("+"); if (!found.has(p)) found.set(p, new Set()); found.get(p).add(x.search); } continue; }
          if (!/\.\w{2,4}$/.test(x.pathname) || /\.(html?|php|aspx?)$/i.test(x.pathname)) next.push([/在学|学生|知らせ|ニュース|新着|一覧|入試|受験|教育|お問|news|topics/i.test(a.textContent) ? 0 : 1, location.origin + x.pathname]);
        }
        next.sort((a, b) => a[0] - b[0]).slice(0, 40).forEach(([w, x]) => { if (!seen.has(x)) w ? queue.push(x) : queue.unshift(x); });
      } catch { /* 読めない頁は飛ばす */ }
    }
  }));
  const rows = [...found].map(([p, s]) => [p, s.size]).sort((a, b) => b[1] - a[1]);
  return `${location.hostname} ${n}頁を確認 番号付き${rows.reduce((a, b) => a + b[1], 0)} ` + rows.slice(0, 5).map((x) => x.join(":")).join(" ／ ");
}

// リンクの名前で絞らず、サイト内のHTMLページをすべて読む。sitemap.xml があれば使う。
// 生成AIに触れるページだけを、利用条件らしいものから順に返す。
const RULEX = /(?:生成|A[Il]|GPT|人工知能)[^。]{0,110}(?:禁止|認め(?:ない|ませ|られ)|不正|剽窃|そのまま|指示に|指示を|明記|明示|対象と(?:は|し|なら)|対象外|許可|不可|控え|言葉で|自ら|責任|ルール|慎重|ガイドライン|指針|方針|取扱|取り扱|(?:利用|使用|活用)に(?:つい|関す|あた|当た)|留意|注意|依存|頼[らりっ]|ないこと|ないで|せず|避け|不適切|望ましくない|提出[しをは])|(?:禁止|不正|剽窃|代筆|許可|自身の力|自分の力)[^。]{0,60}(?:生成|A[Il]|GPT|人工知能)/;
export async function pages({ seeds = ["/"], under = "/", max = 400, seconds = 40, skip = /\/(tag|category|author|page)\// } = {}) {
  const P = (window.__p = window.__p || { seen: new Set(), queue: seeds.map((s) => new URL(s, location.origin).href), hit: new Map(), files: new Map(), n: 0, map: false });
  const end = Date.now() + seconds * 1000, host = location.hostname.replace(/^www\./, "");
  // about/about/about のように、相対リンクの誤りで無限に増えるURLをたどらない
  const loop = (p) => { const a = p.split("/").filter(Boolean); return a.length - new Set(a).size > 1; };
  // page.php?id=7 や ?p=123 のように、? のあとの番号で頁を分けるサイトがある。番号らしいものだけをたどり、検索や並べ替え、カレンダーのURLは除く
  P.query ??= new Map();
  const numbered = (u) => {
    if (!isNumbered(u)) return false;
    const n = P.query.get(u.pathname) || 0, all = [...P.query.values()].reduce((a, b) => a + b, 0);
    return n < 1500 && all < 4000;
  };
  const add = (h) => { h = h.split("#")[0]; if (location.protocol === "https:") h = h.replace(/^http:/, "https:"); /* http のままだとブラウザが読み込みを断る */ const u = new URL(h); if (u.hostname !== location.hostname && u.hostname.replace(/^www\./, "") === host) { u.hostname = location.hostname; h = u.href; } /* www の有無だけが違うURLは、今のサイトにそろえないと読めない */ if (u.hostname.replace(/^www\./, "") === host && u.pathname.startsWith(under) && (!u.search || (!P.seen.has(h) && numbered(u))) && !loop(u.pathname) && !P.seen.has(h) && !skip.test(u.pathname) && !/\.(jpe?g|png|gif|svg|zip|docx?|xlsx?|pptx?|mp4|css|js|xml|ics)$/i.test(u.pathname)) { if (u.search) P.query.set(u.pathname, (P.query.get(u.pathname) || 0) + 1); P.seen.add(h); P.queue.push(h); } };
  if (!P.map) {
    P.map = true;
    const maps = ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"].map((x) => location.origin + x), read = new Set();
    while (maps.length && read.size < 25) {
      const m = location.protocol === "https:" ? maps.shift().replace(/^http:/, "https:") : maps.shift();
      if (read.has(m)) continue;
      read.add(m);
      try { const r = await fetch(m); if (r.ok) for (const [, l] of (await r.text()).matchAll(/<loc>\s*(?:<!\[CDATA\[)?([^<\]]+)/g)) /\.xml$/.test(l.trim()) ? maps.push(l.trim()) : add(l.trim()); } catch { /* なければリンクをたどる */ }
    }
  }
  // 読めた頁（ok）と読めなかった頁（bad）を分けて数える。混雑（429・5xx・時間切れ）のときは間隔を空けて2回まで読み直す
  P.ok ??= 0; P.bad ??= []; P.named ??= new Map(); P.hosts ??= new Map();
  const base = location.hostname.split(".").slice(/\.(ac|or|ed|co|lg)\.jp$/.test(location.hostname) ? -3 : -2).join("."); P.again ??= new Map(); P.width ??= 6;
  while (P.queue.length && P.n < max && Date.now() < end) {
    let busy = 0;
    const retry = (u, why) => { const k = (P.again.get(u) || 0) + 1; P.again.set(u, k); busy++; if (k < (P.ok ? 3 : 6)) { P.n--; Array.prototype.push.call(P.queue, u); } else P.bad.push(`${why} ${u}`); };
    const lot = P.queue.splice(0, P.width);
    // まれに応答が返らないまま止まる頁があるので、90秒で次へ進む
    await Promise.race([sleep(90000), Promise.all(lot.map(async (u) => {
      P.n++;
      try {
        if (/\.pdf$/i.test(u)) { P.files.set(u, P.files.get(u) || ""); P.ok++; return; }
        const r = await get(u, 20000);
        if (r.status === 429 || r.status >= 500) return void retry(u, r.status);
        // 403 が20回続いたら、サイトが自動の読み込みを断っているとみて止める
        if (r.status === 403) { P.bad.push(`403 ${u}`); if ((P.deny = (P.deny || 0) + 1) >= 20 && !P.refused) { P.refused = P.queue.length + 1; P.queue.length = 0; } return; }
        if (!r.ok) return void P.bad.push(`${r.status} ${u}`);
        P.ok++; P.deny = 0;
        if (/pdf/.test(r.headers.get("content-type") || "")) return void P.files.set(u, P.label?.get(u) || "");
        if (!/html/.test(r.headers.get("content-type") || "")) return;
        const doc = new DOMParser().parseFromString(await body(r), "text/html");
        doc.querySelectorAll("script,style").forEach((e) => e.remove());
        const h = near(norm(doc.body.textContent));
        if (h.length) P.hit.set(new URL(u).pathname + new URL(u).search, h);
        const from = root(doc, r, u);
        for (const a of doc.querySelectorAll("a[href]")) {
          let x; try { x = new URL(a.getAttribute("href"), from); } catch { continue; }
          if (/^http/.test(x.protocol) && x.pathname.includes("//") && !/https?:/i.test(x.pathname)) x.pathname = x.pathname.replace(/\/{2,}/g, "/"); // 相対リンクの書き方のせいで // が増え続け、同じ頁を何度も読むのを防ぐ
          // 開いたあとに本文が出るページは検索できないので、リンクの名前に AI とあるものを控える。同じ大学の別のサイトも数える
          const t = norm(a.textContent).slice(0, 80);
          if (/生成|ChatGPT|(?<![A-Za-z])AI(?![A-Za-z])/.test(t) && !P.named.has(x.href)) P.named.set(x.href, t);
          if (/^http/.test(x.protocol) && x.hostname.replace(/^www\./, "") !== host && x.hostname.endsWith(base)) P.hosts.set(x.hostname, (P.hosts.get(x.hostname) || 0) + 1);
          if (/\.pdf$/i.test(x.pathname)) P.files.set(x.origin + x.pathname, norm(a.textContent).slice(0, 40));
          else if (/^http/.test(x.protocol) && /\.pdf(&|$)/i.test(x.search)) P.files.set(x.href.split("#")[0], norm(a.textContent).slice(0, 40)); // download.php?f=xxx.pdf の形
          else if (/^http/.test(x.protocol)) { if (/download|file|attach/i.test(x.pathname)) (P.label ??= new Map()).set(x.href, t.slice(0, 40)); add(x.href); }
        }
      } catch (e) { retry(u, e.name); }
    }))]);
    if (busy) { P.width = Math.max(2, Math.floor(P.width / 2)); await sleep(Math.min(15000, 1500 * busy)); }
    else if (P.width < 6) P.width++;
  }
  const out = [`${P.n}頁を読んだ 残り${P.queue.length} 該当${P.hit.size} PDF${P.files.size}`];
  let weak = 0;
  const used = new Set();
  const rows = [...P.hit].map(([p, h]) => { const best = h.find((x) => RULEX.test(x)) || h[0]; return [RULEX.test(best) ? 0 : 1, p, best]; }).sort((a, b) => a[0] - b[0]);
  for (const [k, p, t] of rows) { if (used.has(t.slice(60, 120))) continue; used.add(t.slice(60, 120)); if (k ? weak++ < 6 : out.length < 22) out.push(`${k ? "・" : "■"}${dec(p)} ${k ? t.slice(70, 140) : t.slice(40, 270)}`); }
  for (const [u, l] of P.files) if (/生成|(?<![A-Za-z])AI|GPT/i.test(l + dec(u).split("/").pop())) out.push(`AI文書 ${l} ${dec(u)}`);
  return out;
}

// 電子ブックの本文を検索する。対応するのは、Wisebook（頁ごとの text.json）と、data/txtsearch.txt か pdf/ を持つもの。
export async function readBook(url = location.href) {
  const base = new URL(url, location.href), dir = base.origin + base.pathname.replace(/[^/]*$/, "");
  const html = await (await fetch(dir + (base.pathname.split("/").pop() || ""))).text();
  const got = async (u) => { try { const r = await fetch(u); return r.ok && !/html/.test(r.headers.get("content-type") || "") ? r : null; } catch { return null; } };
  const txt = await got(dir + "data/txtsearch.txt");
  if (txt) { const t = (await txt.text()).split("\n"); return [`txtsearch ${t.length}行 ${t.join("").length}字`, ...t.flatMap((x, i) => near(norm(x), 200, 500).map((h) => `  [${i + 1}行] ${h}`))]; }
  for (const id of new Set([...html.matchAll(/data\/(\d+)\//g)].map((m) => m[1]).concat(dir.split("/").filter((x) => /^\d+$/.test(x)))))
    for (const b of [`${dir}data/${id}/`, base.origin + `/vars/v2store/${dir.split("/").slice(-3, -2)[0]}/${id}/stream/`]) {
      const r = await got(b + "book.json");
      if (!r) continue;
      const book = await r.json(), out = [], image = [];
      let all = 0;
      for (let s = 1; s <= book.pages; s += 8) await Promise.all(Array.from({ length: 8 }, async (_, k) => {
        const p = s + k;
        if (p > book.pages) return;
        const f = await got(`${b}${p}/text.json`), v = [];
        if (f) (function walk(x) { if (typeof x === "string") v.push(x); else if (x && typeof x === "object") Object.values(x).forEach(walk); })(await f.json());
        const t = norm(v.join(""));
        all += t.length;
        if (t.length < 40) image.push(p); // 画像だけの頁は文字認識が必要
        for (const h of near(t, 200, 500)) out.push(`  [p${p}] ${h}`);
      }));
      return [`${book.title} 全${book.pages}頁 ${all}字 文字なし=${image.length > 12 ? image.length + "頁" : image.join(",") || "0"}`, ...out];
    }
  const tail = dir.split("/").slice(-2, -1)[0].replace(/-?20\d\d$/, "");
  for (const n of new Set([tail, tail.replace(/-admission$/, ""), "guideline", "youkou", "binran", "book"])) { const u = `${dir}pdf/${n}.pdf`; if ((await fetch(u, { method: "HEAD" })).ok) return readPdf(u); }
  return ["対応していない形式"];
}

// WordPressのサイトは、サイト側の検索機能で全ページを調べられる。巡回が終わらない大きいサイトで使う。
export async function wp() {
  const out = [];
  let api = "";
  for (const u of [location.href, location.origin + "/"]) {
    try { const m = (await (await fetch(u)).text()).match(/https?:\/\/[^"'<>\s]+?\/wp-json\//); if (m) { api = m[0].replace(/^https?:\/\/[^/]+/, location.origin); break; } } catch { /* 次を試す */ }
  }
  if (!api) return ["サイト内検索なし"];
  for (const q of ["生成AI", "生成系AI", "ChatGPT"]) {
    try {
      const r = await fetch(`${api}wp/v2/search?per_page=50&search=${encodeURIComponent(q)}`);
      const j = r.ok ? await r.json() : [];
      out.push(`サイト内検索「${q}」${r.ok ? j.length + "件" : r.status}`);
      for (const x of j) { const line = `  ${x.title.slice(0, 60)} ${dec(x.url.split("?")[0])}`; if (!out.includes(line) && out.length < 40) out.push(line); }
    } catch (e) { out.push(q + " " + e.name); }
  }
  return out;
}

// 未発見の大学の再検索。便覧などのPDFとサイト内の全ページを並行して調べ、利用条件らしい箇所だけを短く返す。
// 1回目の呼び出しで始まり、「完了」と出るまで同じ引数で呼び続ける。
const NOISE = /教育プログラム|認定制度|研究室|研究テーマ|研究課題|入門講座|公開講座|オープンキャンパス|採択|共同研究|データサイエンス|設立|受賞|学会|講演/;
const HARD = /禁止|剽窃|不正|レポート|出願書類|志望理由|自己推薦|小論文|卒業論文|学位論文|成績評価|ガイドライン|指針|方針|取扱|取り扱/;
export async function recheck({ seeds = ["/"], under = "/", max = 1500, limit = 80, seconds = 40, skip, partial = false } = {}) {
  const end = Date.now() + seconds * 1000;
  const R = (window.__r = window.__r || { done: false, extra: [], tried: new Set() });
  if (!R.job) {
    R.limit = limit;
    R.job = (async () => {
      const a = scan({ seeds, max: 90, limit, under });
      while (Date.now() < R.stop || !R.stop) { await pages({ seeds, under, max, seconds: 8, ...(skip ? { skip } : {}) }); if (!window.__p.queue.length || window.__p.n >= max) break; }
      await a;
      // 全ページの巡回で新しく見つかった便覧・要項なども読む
      const read = new Set((window.__s.links || []).map(([u]) => u.split("?")[0]));
      const rest = [...window.__p.files];
      await Promise.all([0, 1, 2, 3].map(async () => { while (rest.length) {
        const [u, l] = rest.shift();
        if (R.tried.size >= limit) break;
        if (read.has(u) || R.tried.has(u) || !FILE.test(l + name(u)) || OLD.test(l) || /過去問|解答|結果|報告|広報|だより/.test(l + name(u))) continue;
        R.tried.add(u);
        try { R.extra.push(...(await readPdf(u)).map((t, i) => (i ? t : l + " " + t))); } catch (e) { R.extra.push(`${name(u)} 読めない ${e.name}`); }
      } }));
      R.left = rest.filter(([u, l]) => !read.has(u) && !R.tried.has(u) && FILE.test(l + name(u)) && !OLD.test(l)).length;
      R.wp = await Promise.race([wp(), sleep(40000).then(() => [])]); // 応答のないサイトで止まらないようにする
      R.done = true;
    })().catch((e) => { R.done = true; R.error = String(e); });
  }
  while (!R.done && Date.now() < end) await sleep(400);
  const S = window.__s, P = window.__p;
  const out = [`${R.done ? "完了" : "途中"} ${S.state} ／ 全頁${P?.n}（読めた${P?.ok} 読めない${P?.bad?.length}） 残り${P?.queue.length} 追加PDF${R.tried.size}${R.error || ""}`];
  if (!R.done && !partial) return out;
  out.push(...(R.wp || (await wp())).slice(0, 14));
  const cut = (x) => { const i = x.search(new RegExp(ANY)); return i < 0 ? "" : x.slice(Math.max(0, i - 60), i + 150); };
  const good = (c) => RULEX.test(c) && (!NOISE.test(c) || HARD.test(c));
  let head = "", k = 0, weak = 0; const bad = [], seen = new Set();
  for (const x of [...S.pdf, ...R.extra]) {
    if (!x.startsWith("  [")) { head = x; k = 0; if (/読めない|文字化け|文字なし=\d+頁/.test(x)) bad.push(x.replace(/ 全(\d+)頁 文字なし=(\S+).*/, " $1頁中$2").slice(0, 70)); continue; }
    const c = cut(x); if (!c) continue;
    if (!good(c)) { weak++; continue; }
    if (seen.has(c.slice(40, 90))) continue; seen.add(c.slice(40, 90));
    if (k++ < 4) out.push(`■${head.split(" 全")[0].slice(-60)} ${x.slice(2, 9)} ${c}`);
  }
  let m = 0;
  for (const [p, h] of P.hit) { const c = h.map(cut).find(good); if (c && !seen.has(c.slice(40, 90)) && m++ < 9) { seen.add(c.slice(40, 90)); out.push(`●${dec(p)} ${c}`); } }
  for (const [u, l] of P.files) if (/生成|(?<![A-Za-z])AI|GPT/i.test(l + dec(u).split("/").pop()) && !/数理|データサイエンス|認定/.test(l)) out.push(`文書 ${l} ${dec(u)}`.slice(0, 160));
  for (const x of S.outside.filter((x) => /生成|ChatGPT|便覧|手引|要項|履修/.test(x)).slice(0, 5)) out.push("外 " + x.slice(0, 110));
  return [...out, `弱い言及${weak} 読めない: ${bad.slice(0, 12).join(" / ")}`];
}

// recheck() が「弱い言及」として件数だけを出した箇所を、すべて短い抜粋で返す。読まずに済ませないために使う。
// 科目名や学科名の並びなど、同じ文は1回だけ示す。
export function weak({ before = 45, after = 90 } = {}) {
  const S = window.__s || { pdf: [] }, R = window.__r || { extra: [] }, P = window.__p || { hit: new Map() };
  const cut = (x) => { const i = x.search(new RegExp(ANY)); return i < 0 ? "" : x.slice(Math.max(0, i - before), i + after); };
  const seen = new Set(), out = [];
  const put = (at, c) => { const k = c.slice(before, before + 40); if (c && !seen.has(k)) { seen.add(k); out.push(`${at} ${c}`); } };
  let head = "";
  for (const x of [...S.pdf, ...(R.extra || [])]) { if (!x.startsWith("  [")) head = x.split(" 全")[0].slice(-24); else put(head + x.slice(2, 8), cut(x.slice(8))); }
  for (const [p, h] of P.hit) for (const t of h) put(dec(p).slice(-34), cut(t));
  return out;
}

// 裏のタブは、しばらくすると Chrome に止められる。使っている印（Web Locks）を付けて、止まりにくくする
export const awake = () => { if (!window.__awake && navigator.locks) { window.__awake = true; navigator.locks.request("scan", () => new Promise(() => {})); } };

// 大きなサイトを最後まで検索するときに使う。複数のタブで go() を始めておき、タブの題名で進み具合を見る。
// 題名が DONE になったら tell() で結果を読む。no に合うURL（病院や診療科など）は読まない。
export async function go({ max = 9000, limit = 200, seconds = 15, no = null, pace = 0, ...others } = {}) {
  awake();
  gap = pace;
  others.seeds = [...new Set([...(others.seeds || ["/"]), location.pathname])]; // 「/」が別の頁へ移るだけの場合があるので、今開いている頁からもたどる
  // タブが勝手に再読み込みされることがあるので、2分ごとに途中の結果を預ける。消えたときは load() で続きから読む
  setInterval(() => { try { if (window.__s?.links && window.__p) save(); } catch { /* 大きすぎて預けられないときは、そのまま続ける */ } }, 120000);
  if (no) {
    const P = (window.__p = { seen: new Set(), queue: (others.seeds || ["/"]).map((s) => new URL(s, location.origin).href), hit: new Map(), files: new Map(), n: 0, map: false });
    P.queue.push = function (...a) { return Array.prototype.push.apply(this, a.filter((u) => !no.test(u))); };
  }
  setInterval(() => { document.title = window.__r?.more ? `追加 残り${window.__r.more}` : (window.__r?.more === 0 ? "ALLDONE " : window.__r?.done ? "DONE " : "") + (window.__p ? `${window.__p.n}/${window.__p.queue.length}` : ""); }, 3000);
  const first = (await recheck({ max, limit, seconds, ...others }))[0];
  // 件数の上限や名前の判断で読まなかったPDFも、続けて読む
  window.__r.job.then(() => { if (window.__r.more === undefined) rest(); });
  return first;
}
export async function tell(max = 5400, per = 2) {
  const o = await recheck({ seconds: 25, partial: true }), n = {};
  const w = weak({ before: 25, after: 65 }).filter((x) => { const k = x.split("[")[0].slice(0, 40); n[k] = (n[k] || 0) + 1; return n[k] <= per && !/申請書|shinsei/.test(x); });
  return [location.host, ...[o[0], ...o.slice(1).filter((x) => /^[■●]/.test(x)).map((x) => x.slice(0, 260)), o.at(-1).slice(0, 420), `--条件らしくない箇所 ${w.length}`, ...w].join("\n").replace(/[?=&]/g, " ").slice(0, max).match(/[\s\S]{1,900}/g)];
}

// 状態と、利用条件らしい箇所だけを短く返す。読み直しで、前回と違う点だけを確かめるときに使う。
export async function line(seconds = 5) {
  const o = await recheck({ seconds, partial: true });
  return [location.host, o[0], "読めない頁の例 " + (window.__p?.bad || []).slice(0, 3).join(" "), "弱い" + weak().length, ...o.slice(1).filter((x) => /^[■●]/.test(x)).map((x) => x.slice(0, 200))].join("\n").replace(/[?=&]/g, " ").slice(0, 2700).match(/[\s\S]{1,900}/g);
}

// 確認済みの大学の検索し直しで使う。data/master.json に登録済みの資料は名前だけにし、ほかの該当箇所を返す。
// 別のサイト（入試用など）と、名前に AI とあるリンクも示す。条件らしくない箇所は more 件まで示し、残りは件数を出す。
// go() が名前から便覧・要項などと判断できずに読まなかったPDFを、続けて読む。古い年度のものと、申請書や広報などは除く。
// 裏で動くので、題名の「追加」の残りが0になってから fresh() で読む。戻り値は、これから読む件数と、除いた件数。
const UNLIKELY = /サークル|履歴書|申請書|申込|届|様式|アンケート|過去問|問題|解答|合格|受験番号|入札|調達|財務|決算|貸借|損益|チラシ|ポスター|時間割|日程|地図|紀要|論文集|就任|人事|名簿|一覧表|シフト|クリニック|外来|診療|circle|rireki|form\d|shinsei|moushikomi|question|poster|flyer|kakomon|gokaku|(?<!\d)(?:20(?:0\d|1\d|2[0-2])|[HhSs]\d{1,2}(?!\d)|[Rr][1-4](?!\d))|平成|昭和|令和(?:元|[1-4１-４])/;
export function rest({ no = UNLIKELY, only = null, workers = 3 } = {}) {
  const R = window.__r, done = new Set(window.__s.pdf.concat(R.extra).filter((x) => !x.startsWith("  [")).map((x) => x.split(" 全")[0].split(" ").pop())), read = window.__s.read;
  const all = [...new Map([...window.__s.links, ...window.__p.files]).entries()].filter(([u]) => !R.tried.has(u) && !(read ? read.has(u) : done.has(name(u))));
  const list = all.filter(([u, l]) => { const t = l + " " + dec(u.replace(/%(?![0-9A-F]{2})/gi, "%25")).split("/").slice(-2).join("/"); return only ? only.test(t) : !no.test(t); }), n = list.length;
  R.more = n;
  for (let i = 0; i < workers; i++) (async () => { while (list.length) {
    if (window.__deny >= 10) { R.refused ??= list.length; list.length = 0; R.more = 0; break; }
    const [u, l] = list.shift();
    R.tried.add(u);
    try { R.extra.push(...(await readPdf(u)).map((t, i) => (i ? t : l + " " + t))); } catch (e) { R.extra.push(`${name(u)} 読めない ${e.name}`); }
    R.more--; 
  } })();
  return [`これから読む${n} 除いた${all.length - n}`];
}

// シラバスのように多くの科目が並ぶPDFで、AIの条件が書かれた科目名・頁・前後の文を返す。re はファイル名に合う正規表現。
export async function courses(re, { before = 110, len = 260, mark = /科目名(.{2,40}?)配当/ } = {}) {
  const out = [];
  for (const u of new Map([...(window.__s?.links || []), ...(window.__p?.files || [])]).keys()) {
    let nm; try { nm = dec(u); } catch { nm = u; }
    if (!re.test(nm)) continue;
    let r; try { r = await readPdf(u, { full: true }); } catch (e) { out.push(nm + " " + e.name); continue; }
    const m = {};
    for (const x of r) { const k = /^\s*\[p(\d+)\] ([\s\S]*)/.exec(x); if (k) m[k[1]] = (m[k[1]] || "") + k[2]; }
    out.push(`#${nm.split("/").pop()} ${Object.keys(m).length}頁`);
    let c = "";
    for (const p in m) {
      const h = m[p].match(mark); if (h) c = h[1];
      for (const q of m[p].matchAll(new RegExp("生成(?:系|型)?A[Il]|(?<![A-Za-z])A[Il](?![A-Za-z])|ChatGPT|翻訳ツール|機械翻訳|" + EN, "g"))) {
        const a = m[p].slice(Math.max(0, q.index - before), q.index - before + len);
        if (!/禁止|不可|対象外|不正|剽窃|疑|使用|利用し|用い|許可|正しい|明記|認め/.test(a) || out.at(-1).includes(a.slice(before + 5, before + 45))) continue;
        out.push(`p${p}<${c}> ${a}`);
      }
    }
  }
  return out.join("\n").replace(/[?=&]/g, " ").match(/[\s\S]{1,900}/g);
}

// 「読めない」と出たPDFを、時間を置いて1つずつ読み直す。サーバーの混雑などで一時的に失敗したものが多い。
export async function retry({ seconds = 35 } = {}) {
  const S = window.__s, R = window.__r, end = Date.now() + seconds * 1000, bad = (x) => /読めない/.test(x) && !/Password/.test(x) && !x.startsWith("  [");
  const at = new Map([...S.links, ...window.__p.files].map(([u]) => [name(u), u]));
  R.again ??= [...new Set([...S.pdf, ...R.extra].filter(bad).map((x) => x.replace(/ 読めない.*/, "").split(" ").pop()))];
  while (R.again.length && Date.now() < end) {
    const n = R.again.shift(), u = at.get(n) || [...at].find(([k]) => k.endsWith(n))?.[1];
    if (!u) continue;
    let t; try { t = await readPdf(u); } catch { continue; }
    for (const L of [S.pdf, R.extra]) for (let i = L.length - 1; i >= 0; i--) if (bad(L[i]) && L[i].includes(n)) L.splice(i, 1);
    R.extra.push(...t);
  }
  return `読み直しの残り${R.again.length} まだ読めない${[...S.pdf, ...R.extra].filter(bad).length}`;
}

// 該当箇所が多すぎるときに、利用条件を述べた文だけを返す。まずこれを読み、必要なら fresh() で周りも見る。
const RULE = new RegExp("(?:" + ANY + "|A[Il]ツール|言語モデル|翻訳ツール|機械翻訳|翻訳アプリ)[^。]{0,90}(?:禁止|禁じ|不可|認め(?:ない|ませ)|不正|剽窃|そのまま|丸写し|明記|明示|ないこと|ないで|せず|許可|頼ら|鵜呑|避け|不合格|減点|失格|対象外|自分の言葉|自ら|指示に|取扱|取り扱|ガイドライン|指針|方針)|(?:禁止|不正|剽窃|丸写し)[^。]{0,60}(?:" + ANY + ")|" + EN + "[^。]{0,140}(?:[Nn]ot|NOT|[Pp]rohibit|[Ff]orbid|[Pp]lagiari|[Pp]ermi|[Aa]llowed|[Cc]heat|[Aa]cknowledg|[Dd]isclos)|(?:[Nn]ot|NOT|[Pp]rohibit|[Ff]orbid|[Pp]lagiari)[^。]{0,80}" + EN, "g");
export async function strict({ max = 9000, no = /tsecchi|nsecchi|設置の趣旨|認定制度/, before = 90, len = 330 } = {}) {
  const m = (window.__master ??= await fetch(new URL("../data/master.json", import.meta.url)).then((r) => r.json()));
  const key = (u) => { try { const h = new URL(u, location.origin); return h.hostname.replace(/^www\./, "") + decodeURIComponent(h.pathname + h.search); } catch { return ""; } };
  const known = new Set([...m.sources, ...m.previousVersions].map((x) => key(x.url)));
  const S = window.__s, R = window.__r, P = window.__p, out = [], seen = new Set();
  const at = new Map([...S.links, ...P.files].map(([u]) => [name(u), u]));
  const put = (label, u, x) => { for (const q of x.matchAll(RULE)) {
    const k = q[0].slice(0, 45); if (seen.has(k) || known.has(key(u))) continue; seen.add(k);
    out.push(`${label} | ${x.slice(Math.max(0, q.index - before), q.index - before + len)}`);
  } };
  let h = "", u = "";
  for (const x of [...S.pdf, ...(R.extra || [])]) {
    if (!x.startsWith("  [")) { h = x.split(" 全")[0].slice(-60); u = at.get(h.split(" ").pop()) || ""; continue; }
    if (!no.test(h)) put("■" + h + " " + x.slice(2, 8).trim(), u, x.replace(/^\s*\[p\d+\] /, ""));
  }
  for (const [p, a] of P.hit) if (!no.test(p)) for (const x of a) put("●" + dec(p).slice(-60), p, x);
  const top = `${R.refused ? `★PDFの403が続き、残り約${R.refused}件を読まずに中止 ` : ""}${P.refused ? `★403が続き、残り約${P.refused}頁を読まずに中止 ` : ""}${R.done ? "" : "★まだ途中 "}${location.host} 全頁${P.n}（読めた${P.ok}） PDF${R.tried.size + S.pdf.filter((x) => !x.startsWith("  [")).length} 残りPDF${R.more ?? "未"} 条件${out.length}${R.error || ""}`;
  return [top, ...out].join("\n").replace(/[?=&]/g, " ").slice(0, max).match(/[\s\S]{1,900}/g);
}

// 検索の途中でスクリプトを新しくしたいとき、読んだ結果を同じタブに預けて（save）、開き直したあとに引き継ぐ（load）。
// load のあとは、読めなかったPDFと残りのPDFを rest() で読む。
export function save() {
  const S = window.__s, P = window.__p, R = window.__r, bad = new Set([...S.pdf, ...R.extra].filter((x) => /読めない/.test(x) && !x.startsWith("  [")).map((x) => x.split(" 読めない")[0].split(" ").pop()));
  const keep = (L) => L.filter((x) => x.startsWith("  [") ? /生成|A[Il]|GPT|翻訳/.test(x) : !/読めない/.test(x));
  sessionStorage.setItem("scan", JSON.stringify({ state: S.state, links: S.links, pdf: keep(S.pdf), extra: keep(R.extra), tried: [...R.tried].filter((u) => !bad.has(name(u))), read: [...(S.read || [])], files: [...P.files], hit: [...P.hit], named: [...P.named], hosts: [...P.hosts], n: P.n, ok: P.ok, queue: P.queue.slice(0, 20000), seen: [...P.seen] }));
  return `${R.tried.size}件を預けた（読めなかった${bad.size}件は読み直す）`;
}
export function load({ max = 9000, pace = 0, ...others } = {}) {
  gap = pace; awake();
  const d = JSON.parse(sessionStorage.getItem("scan"));
  window.__s = { state: d.state, html: [], outside: [], skip: [], links: d.links, pdf: d.pdf, read: d.read ? new Set(d.read) : undefined };
  window.__p = { seen: new Set(d.seen || []), queue: d.queue || [], map: true, n: d.n, ok: d.ok, bad: [], files: new Map(d.files), hit: new Map(d.hit), named: new Map(d.named), hosts: new Map(d.hosts) };
  const R = (window.__r = { done: !d.queue?.length, wp: [], extra: d.extra, tried: new Set(d.tried), limit: 1e9, job: null }), P = window.__p;
  setInterval(() => { document.title = R.more ? `追加 残り${R.more}` : `${R.more === 0 ? "ALLDONE " : ""}${P.n}/${P.queue.length}`; }, 3000);
  R.job = (async () => { while (P.queue.length && P.n < max) await pages({ max, seconds: 8, ...others }); R.done = true; rest(); })();
  return [`${d.n}頁から続ける 残り${P.queue.length} 読んだPDF${R.tried.size}`];
}

const limitOf = (R) => R.limit || 200;
export async function fresh({ seconds = 5, max = 7200, more = 22, len = 230 } = {}) {
  const o = await recheck({ seconds, partial: true });
  const key = (u) => { try { const h = new URL(u, location.origin); return (h.hostname.replace(/^www\./, "") + decodeURIComponent(h.pathname)).replace(/(\/index\.\w+|\/)$/, "").normalize("NFC"); } catch { return ""; } };
  const m = (window.__master ??= await fetch(new URL("../data/master.json", import.meta.url)).then((r) => r.json()));
  const known = new Set([...m.sources.map((x) => x.url), ...m.previousVersions.map((x) => x.url)].map(key));
  const S = window.__s, R = window.__r, P = window.__p, out = [], soft = [], old = new Set(), seen = new Set(), per = new Map();
  const at = new Map([...S.links, ...P.files].map(([u]) => [name(u), u]));
  const cut = (x, b, n) => { const i = x.search(new RegExp(ANY)); return i < 0 ? "" : x.slice(Math.max(0, i - b), i - b + n); };
  const put = (label, url, x) => {
    const c = cut(x, 50, len), k = c.slice(50, 90);
    if (!c || seen.has(k)) return;
    seen.add(k);
    if (known.has(key(url))) return void old.add(name(url));
    const f = label.replace(/ \[p\d+\]$/, "");
    if (RULEX.test(c) && (!NOISE.test(c) || HARD.test(c))) { const n = (per.get(f) || 0) + 1; per.set(f, n); if (n <= 4) out.push(`${label} ${c}`); } else soft.push(`${label.slice(0, 40)} ${cut(x, 20, 85)}`);
  };
  let head = "", url = "", bad = [];
  for (const x of [...S.pdf, ...(R.extra || [])]) {
    if (x.startsWith("  [")) { put(`■${head} ${x.slice(2, 8).trim()}`, url, x.slice(8)); continue; }
    head = x.split(" 全")[0].slice(-46); url = at.get(head.split(" ").pop()) || [...at].find(([n]) => head.endsWith(n))?.[1] || "";
    if (/読めない|文字化け|文字なし=\d+頁/.test(x) && !/受験番号|合格|結果/.test(x)) bad.push(x.replace(/ 全(\d+)頁 文字なし=(\S+).*/, " $1頁中$2").slice(0, 60));
  }
  for (const [p, h] of P.hit) for (const x of h) put("●" + dec(p).slice(-60), p, x);
  const named = [...P.named].filter(([u, t]) => !known.has(key(u)) && !/数理|データサイエンス|認定|講座|受賞|研究室|採択|学会/.test(t)).map(([u, t]) => `☆${t.slice(0, 50)} ${dec(u.split("?")[0]).slice(-90)}`);
  const text = [(R.done ? "" : "★まだ途中。DONEになってから読み直す ") + location.host, o[0] + (R.left || S.skip.length > 0 && S.pdf.length && /対象(\d+)/.exec(S.state)?.[1] > limitOf(R) ? ` ★件数の上限で読んでいないPDF${R.left || ""}` : ""), "別サイト " + [...P.hosts].sort((a, b) => b[1] - a[1]).slice(0, 14).map((x) => x.join(":")).join(" "), "登録済み " + [...old].join(" "), "5箇所以上 " + [...per].filter((x) => x[1] > 4).map((x) => `${x[0].slice(-40)}:${x[1]}`).join(" "), ...named.slice(0, 14), ...out, `--弱い${soft.length}`, ...soft.slice(0, more), "--読めない" + bad.length, ...bad.slice(0, 10)];
  return text.join("\n").replace(/[?=&]/g, " ").slice(0, max).match(/[\s\S]{1,900}/g);
}

// 多くの大学を続けて調べるときの短い報告。1つの資料につき2箇所まで示し、件数、別サイト、読めなかった便覧・要項なども添える。
export async function digest({ max = 2800, per = 2, no = /設置の趣旨|認定制度|認定プログラム|研究紀要|科研費|科学研究費|業績|自己点検|事業報告|事業計画|中期計画|中期目標|議事|数理・データ|データサイエンス|opt-?out|MDASH/i, before = 45, len = 180 } = {}) {
  const S = window.__s, R = window.__r, P = window.__p, rows = (await strict({ max: 200000, before, len, no })).join("").split("\n"), top = rows.shift(), count = new Map();
  const keep = rows.filter((x) => { const k = x.split(" [p")[0].split(" | ")[0], n = (count.get(k) || 0) + 1; count.set(k, n); return n <= per; });
  const gap = [...new Set([...S.pdf, ...R.extra].filter((x) => !x.startsWith("  ") && /読めない|文字化け|文字なし=\d+頁/.test(x) && /便覧|要項|手引|シラバス|ガイドブック|ハンドブック|binran|youk|yoko|syllab|handbook/i.test(x) && !UNLIKELY.test(x)).map((x) => x.slice(0, 90)))].slice(0, 10);
  const bad = new Map(); for (const b of P.bad) { const k = b.split(" ")[0]; bad.set(k, (bad.get(k) || 0) + 1); }
  const text = [`${document.title} ${top}`, `読めない頁 ${[...bad].map((x) => x.join(":")).join(" ") || 0} ／ 別サイト ${[...P.hosts].sort((a, b) => b[1] - a[1]).slice(0, 7).map((x) => x.join(":")).join(" ")}`, ...keep, gap.length ? "読めないPDF" : "", ...gap].join("\n");
  return text.replace(/[?=&]/g, " ").slice(0, max).match(/[\s\S]{1,900}/g);
}
