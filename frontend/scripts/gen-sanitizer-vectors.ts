/**
 * 產生前後端消毒器共用向量 fixture（`docs/sanitizer-vectors.json`）。
 *
 *     npm run vectors:update
 *
 * ## 什麼時候要跑
 * 改動 `src/lib/sanitizeNotes.ts` 的白名單、hook 或任何會影響輸出的設定之後。
 * `src/lib/sanitizeVectors.test.ts` 會在 fixture 過期時變紅並指向這支腳本。
 *
 * ## 為什麼這支腳本要留在 repo 裡
 * 這份 fixture 最初是用一支「產完就刪」的臨時產生器做出來的。那個決定製造了一個
 * 更大的問題：fixture 過期時，修復的第一步是**先把產生器重寫回來**，而沒有人會在
 * 改白名單時想到這一步。偵測與修復必須是同一條路，否則就會變成「知道壞了但不知道怎麼修」。
 *
 * ## 為什麼用 vite-node
 * 需要同時吃 TypeScript、`@/` 路徑別名，以及 DOMPurify 依賴的 DOM。
 * vite-node 隨 vitest 一起安裝，不必額外加依賴。
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

// DOMPurify 在模組載入時就會綁定 globalThis.window，所以 DOM 必須在 import 之前備妥；
// sanitizeNotes 因此改用動態 import，順序不能對調。
const dom = new JSDOM('');
(globalThis as unknown as { window: unknown }).window = dom.window;
(globalThis as unknown as { document: unknown }).document = dom.window.document;
const { sanitizeNotes } = await import('../src/lib/sanitizeNotes');

const OUT = fileURLToPath(new URL('../../docs/sanitizer-vectors.json', import.meta.url));
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';

/** 兩邊都該一致的主向量。 */
const CASES: [string, string, string][] = [
  ['01', '既有截圖（帶 styleImages 寫的 inline style）——最重要，src 不見＝使用者截圖消失', `<img src="${JPEG}" style="max-width:100%;border-radius:8px;display:block;margin:10px 0">`],
  ['02', 'SVG data URI——SVG 可夾腳本，放行等於白名單破功', '<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+">'],
  ['03', 'img on* 事件屬性', '<img src="x" onerror="alert(1)">'],
  ['04', 'script 標籤（內容也不得保留）', '<script>alert(1)<\/script>'],
  ['05', 'javascript: 連結（文字要保留）', '<a href="javascript:alert(1)">x</a>'],
  ['06', 'toolbar 產生的粗體／斜體／底線', '<b>bold</b><i>it</i><u>u</u>'],
  ['07', 'contentEditable 打字產生的 div／br', '<div>a<br>b</div>'],
  ['08', 'style 元素（內容也不得保留）', '<style>body{display:none}</style>'],
  ['09', 'span 的 style 含 url() 資料外送寫法', '<span style="background:url(https://evil/x)">t</span>'],
  ['10', '貼上富文字帶進來的清單', '<ul><li>a</li></ul>'],
  ['11', '遠端 img（tracking pixel）', '<img src="https://evil.example/px.gif">'],
  ['12', 'mXSS——兩套 parser 最容易分歧的一條，務必實測不要推導', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>'],
  ['13', '外連必須被強制補上 rel', '<a href="https://example.com" target="_blank">link</a>'],
  ['14', '來源自帶的 rel 必須被丟棄', '<a href="https://example.com" rel="evil">x</a>'],
  ['15', '表格 caption／colspan／align——覆寫全域 URI 正則會靜默吃掉這些', '<table><caption>c</caption><tbody><tr><td colspan="2" align="left">x</td></tr></tbody></table>'],
  ['16', 'img 的尺寸與替代文字屬性', `<img src="${JPEG}" width="300" height="200" alt="chart">`],
  ['17', '偽裝成圖片的 data:text/html', '<img src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">'],
  ['18', '大小寫／前置空白繞過', '<img src="  DaTa:image/SVG+xml;base64,PHN2Zz4=">'],
  ['19', 'iframe', '<iframe src="https://evil"></iframe>'],
  ['20', '空字串', ''],
  ['22', '走勢標記只隨合規內嵌截圖保留', `<img src="${JPEG}" data-review="v1.abc"><span data-review="bad">text</span><img src="x" data-review="bad">`],
  ['21', 'hr／標題／引用', '<h2>t</h2><hr><blockquote>q</blockquote>'],
];

/** 結果由 HTML parser 決定、不是白名單決定的向量。 */
const PARSER_CASES: [string, string, string, string][] = [
  ['P1', 'head 內的 p 被 parser 推進 body', '<head><p>h</p></head>',
    '兩邊一致。AngleSharp 與瀏覽器都照 HTML5 spec 做同樣的搬移。'],
  ['P2', 'p 中斷 svg 的 foreign content', '<svg><p>s</p></svg>',
    '兩邊一致。理由同 P1。注意 svg 同時在 FORBID_TAGS 與 FORBID_CONTENTS 裡，內容卻活著——差別出在 parser 搬移。'],
  ['P3', 'video 的子節點沒被搬走（P1/P2 的對照組）', '<video><p>v</p></video>',
    '兩邊一致，且照 FORBID_CONTENTS 連內容一起丟。這條的存在是為了證明 P1/P2 的差別出在 parser 而非白名單。'],
  ['P4', 'template 內容位於獨立 fragment', '<template><p>t</p></template>', '兩邊一致。'],
  ['P5', 'title', '<title>x</title>', '兩邊一致。'],
  ['P6', 'selectedcontent（DOMPurify 3.x 新增的 DoS 緩解）', '<selectedcontent><p>x</p></selectedcontent>',
    '兩邊一致。後端原本漏列此標籤，2026-07 補上。'],
];

/** 已知且刻意接受的前後端差異。 */
const NOSCRIPT_CASES: [string, string][] = [
  ['D1', '<noscript>plain text</noscript>'],
  ['D2', '<noscript><b>bold</b></noscript>'],
  ['D3', '<noscript><p>n</p></noscript>'],
  ['D4', '<noscript><div>d</div></noscript>'],
  ['D5', '<noscript><img src="https://evil/x.gif"></noscript>'],
  ['D6', '<noscript><script>alert(1)<\/script></noscript>'],
  ['D7', '<noscript></noscript>'],
];

const fixture = {
  $schema: 'chi-tradelog sanitizer cross-stack vectors v2',
  $comment: [
    '前後端日記 notes 消毒器的共用測試向量。權威白名單清單見 docs/ENGINEERING_SYSTEM.md 2.5。',
    'vectors[].expected 是前端出貨的 lib/sanitizeNotes.ts（DOMPurify 3.4.18 + afterSanitizeAttributes hook）實跑輸出，非手打。',
    '本檔由 frontend/scripts/gen-sanitizer-vectors.ts 產生：npm run vectors:update。',
    '不要手改 expected／frontend 欄位——frontend/src/lib/sanitizeVectors.test.ts 會比對實際輸出，手改只會讓它變紅。',
    '後端（C#／AngleSharp）跑同一份 input。語意必須一致：拔屬性 vs 拔節點這類差異是真 bug。',
    '屬性順序、<br> vs <br />、實體編碼這類純序列化差異兩邊各自 golden，但必須滿足',
    '各自冪等 f(f(x))==f(x) 與跨邊收斂 be(fe(x))==be(x)、fe(be(x))==fe(x)。',
    '任一邊要改白名單，兩邊同一個 commit 一起改（比照前後端計算鏡射的規矩）。',
  ],
  generatedBy: 'frontend/scripts/gen-sanitizer-vectors.ts',

  vectors: CASES.map(([id, name, input]) => ({
    id,
    name,
    input,
    expected: sanitizeNotes(input),
    idempotent: sanitizeNotes(sanitizeNotes(input)) === sanitizeNotes(input),
  })),

  parserVectors: {
    $comment: [
      '這幾條的結果由 HTML parser 決定，不是白名單決定——看白名單清單會得到錯誤結論。',
      '例如 head／svg／noscript 都在 DOMPurify 的 FORBID_CONTENTS 裡，內容卻活著，',
      '因為 parser 在消毒器走訪之前就把子節點搬出去了。P3（video）是對照組：子節點沒被搬走，就照清單丟。',
      '**請勿「照清單修正」**——那會把兩邊改成不一致。要改先量。',
    ],
    agreed: PARSER_CASES.map(([id, name, input, note]) => ({
      id,
      name,
      input,
      expected: sanitizeNotes(input),
      note,
    })),
  },

  divergent: {
    $comment: [
      'noscript：已知且刻意接受的前後端差異，**不要寫成單一 golden**。',
      '根因：兩邊 parser 的 scripting flag 不同。前端經 DOMParser 建立 inert document（scripting disabled），',
      '子節點被當標記解析並搬到 noscript 外，實測 noscript.innerHTML === "" —— 消毒器看到時子樹已經不在，',
      '因此前端**無法**用 hook 收斂。後端 AngleSharp 是 scripting enabled，子節點是單一原始文字節點。',
      '為何不把 noscript 從後端的「連內容一起丟」清單拿掉：實測過，拿掉之後除純文字與空標籤外，',
      '其餘全部變成跳脫文字（例如 &lt;script&gt;alert(1)&lt;/script&gt; 會顯示在使用者畫面上），',
      '是比現狀更難看的新分歧。兩邊都只能靠字串預處理硬收，代價大於效益。',
      '接受的前提：方向是後端較嚴（後端丟、前端留），且正常 UI 路徑 fe() 先跑，noscript 不會抵達後端。',
      '前提失效的偵測點：fe(be(x)) 收斂測試。那條紅了就代表本決議失效，必須重新評估。',
      '安全性不受影響：noscript 內的 script 在前端仍為 ""，遠端 img 仍被拔成 <img>，內層照樣逐一過白名單。',
    ],
    scope: 'noscript 內的所有內容型別（純文字／inline／區塊級），不限於區塊級標記',
    cases: NOSCRIPT_CASES.map(([id, input]) => ({
      id,
      input,
      frontend: sanitizeNotes(input),
      backend: '',
      agreed: sanitizeNotes(input) === '',
    })),
  },

  largeVector: {
    id: 'L1',
    name: '長 base64 round-trip——真實截圖是數十萬字元，短假字串測不出序列化問題',
    $comment: [
      '刻意不把 base64 內嵌進本 JSON（會讓檔案膨脹到數百 KB、每次 diff 都無法閱讀）。',
      '兩邊測試各自讀 sourceFile、base64 編碼後代入 template 組出 input。',
      'sourceFile 是 repo 內既有的真實截圖（PNG）；repo 內沒有 JPEG 素材，而 jpeg/png',
      '走的是白名單裡同一條分支。要換成真正的 compressImageFile() JPEG 產物時，',
      '只要改 sourceFile 與 mime，兩邊測試程式碼都不必動。',
    ],
    sourceFile: 'docs/screenshots/journal.png',
    mime: 'image/png',
    inputTemplate: '<img src="data:{mime};base64,{base64}" style="max-width:100%">',
    expectedTemplate: '<img src="data:{mime};base64,{base64}">',
  },
};

writeFileSync(OUT, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
// eslint-disable-next-line no-console
console.log(`已寫出 ${OUT}`);
