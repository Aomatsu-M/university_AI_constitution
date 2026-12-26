# 補助担当の作業手順

1. `/home/claude/university_ai_constitution/docs/review-guide.md` を読む（書式と守ること）。良い例は `/home/claude/work/site/r1.txt`。
2. `cd /home/claude/university_ai_constitution && python3 scripts/review.py todo <担当の大学ID…>` で、担当校の文書とURL、登録済みの要点を見る。
3. 原文をユーザーのMacのChromeで開いて読む。道具は ToolSearch で一度に読み込む：
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__get_page_text,mcp__claude-in-chrome__tabs_close_mcp`
   - `tabs_context_mcp`（createIfEmpty: true）のあと、必ず `tabs_create_mcp` で自分専用のタブを1つ作り、そのtabIdだけを使う。ほかのタブは触らない。最後に自分のタブを閉じる。
   - 1校ごとに `browser_batch` で navigate → javascript_tool を続けて行う（別のサイトへの移動は別のbatchにする）。複数のbatchを1つの返答にまとめてよい。
   - **WebFetchは使わない**（承認待ちで止まる）。curlも外部サイトには届かない。ファイルのダウンロード、ログイン、フォーム送信、CAPTCHAの操作はしない。
4. HTMLページのJavaScript（1文字列は1,000字で切れるので配列で返す）：
```js
var t=([...document.querySelectorAll('main,article,#content,#main,#contents,.content')].map(e=>e.innerText).sort((a,b)=>b.length-a.length)[0]||document.body.innerText).normalize('NFKC').replace(/\s*\n\s*/g,'\n');if(!/生成|ChatGPT/.test(t))t=document.body.innerText;t.slice(Math.max(0,t.search(/生成|ChatGPT/)-60)).slice(0,4400).match(/[\s\S]{1,980}/g)
```
5. PDFのJavaScript（先に同じサイトの通常のページ（トップページなど）を開き、そこで実行する。`PATH` はPDFのURL、`1,99` は読む頁の範囲。便覧などは該当頁だけにする）：
```js
window.rd=async(u,a=1,z=99)=>{const v='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';const P=await import(v+'build/pdf.min.mjs');P.GlobalWorkerOptions.workerSrc=v+'build/pdf.worker.min.mjs';const b=await (await fetch(u)).arrayBuffer();const d=await P.getDocument({data:b,cMapUrl:v+'cmaps/',cMapPacked:true}).promise;let o='';for(let i=a;i<=Math.min(z,d.numPages);i++){const c=await (await d.getPage(i)).getTextContent();o+='['+i+']'+c.items.map(x=>x.str).join('')}return o.normalize('NFKC')};(await rd('PATH',1,99)).slice(0,5800).match(/[\s\S]{1,980}/g)
```
   - `#page=` の番号がURLにあれば、その頁の前後だけを読む。長い便覧で頁が分からなければ、`t.indexOf('生成AI')` などで位置を探して前後2,000字を読む。
   - 画像だけのPDFや、2回試して開けない文書は、登録済みの要点から書き「要点のみ」とする。1校に時間をかけすぎない。
   - Google Drive のPDFは、`mcp__Google_Drive__read_file_content`（ToolSearchで読み込む）で読める。
5. 4〜6校読むごとに、担当の下書きファイル（指示されたパス）に書き足す。原文を読んだ直後に書き、記憶で書かない。
6. 全部書いたら `python3 scripts/review.py check <下書き>` がOKになるまで直す。**`add` は実行しない。リポジトリのほかのファイルも変えない。git も使わない。**
   - 原文に、登録されていない別のガイドラインの名前が出てきたら、Dに「未登録の文書：題名、URL」と書く。
7. 返答は短く：書いた校数、原文が開けなかった大学、登録済みの要点に事実の誤りがあった大学、気になった点だけ。
