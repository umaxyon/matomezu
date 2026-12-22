// 「matomezu紹介スライド」の原稿。日本語版と英語版を、ホストの言語によらず 1 冊に並べる。画像は files/ に置く
import { kit } from "./kit"

type Frame = [x: number, y: number, w: number, h: number]
const text = (id: string, [x, y, w, h]: Frame, text: string, props: object = {}) => ({
  id,
  x,
  y,
  w,
  h,
  item: "@matomezu/slide:slide-text",
  props: { text, ...props },
})
const pattern = (id: string, [x, y, w, h]: Frame, props: object) => ({
  id,
  x,
  y,
  w,
  h,
  item: "@matomezu/slide:slide-pattern",
  props,
})
const picture = (
  id: string,
  [x, y]: [x: number, y: number],
  image: IntroImage,
  [ax, ay, w, h]: Frame,
  scale: number,
  props: object = {},
) => ({
  id,
  x,
  y,
  item: "@matomezu/bundled-image:shape-bundled-image",
  props: { image: kit.name(image), area: { x: ax, y: ay, w, h }, scale, ...props },
})
const slide = (id: string, title: string, slide: object[]) => ({
  id,
  title,
  type: "@matomezu/slide-page:slide",
  fields: { paper: "@matomezu/base:ratio-16x9", orientation: "landscape", slide },
})
const binder = (id: string, title: string, pages: ReturnType<typeof slide>[]) => ({
  id,
  title,
  pageType: "@matomezu/slide-page:slide",
  pages,
})

// files/ に置いた画像の名前（拡張子なし。列挙の値の id も同じ名前）と、AI に見せる説明
export const INTRO_IMAGES = {
  "intro-about":
    "matomezu intro slides, for both languages: matomezu on two machines in a LAN, linked with each other and with AI services.",
  "intro-ask-en": "matomezu intro slides, in English: an AI asks with a diagram, and adds the answer to it.",
  "intro-ask-ja": "matomezu intro slides, in Japanese: an AI asks with a diagram, and adds the answer to it.",
  "intro-assign-en": "matomezu intro slides, in English: the administrator assigns tickets to agents.",
  "intro-assign-ja": "matomezu intro slides, in Japanese: the administrator assigns tickets to agents.",
  "intro-cover": "matomezu intro slides, for both languages: birds joining diagrams, with the matomezu logo.",
  "intro-diagrams": "matomezu intro slides, for both languages: a person and AIs around matomezu, exchanging diagrams.",
  "intro-fix-en": "matomezu intro slides, in English: a person edits a diagram and tells the AI with a note.",
  "intro-fix-ja": "matomezu intro slides, in Japanese: a person edits a diagram and tells the AI with a note.",
  "intro-library-en": "matomezu intro slides, in English: pages kept in the library.",
  "intro-library-ja": "matomezu intro slides, in Japanese: pages kept in the library.",
  "intro-links":
    "matomezu intro slides, for both languages: birds joining diagrams in a night sky, with the matomezu logo.",
  "intro-loop-en": "matomezu intro slides, in English: AI sums up, a person leaves a note, AI fixes it.",
  "intro-loop-ja": "matomezu intro slides, in Japanese: AI sums up, a person leaves a note, AI fixes it.",
  "intro-page-types-en": "matomezu intro slides, in English: six types of pages.",
  "intro-page-types-ja": "matomezu intro slides, in Japanese: six types of pages.",
  "intro-plugins-en": "matomezu intro slides, in English: the core and the plugins on it.",
  "intro-plugins-ja": "matomezu intro slides, in Japanese: the core and the plugins on it.",
  "intro-stories-en": "matomezu intro slides, in English: tickets sorted into stories on the story map.",
  "intro-stories-ja": "matomezu intro slides, in Japanese: tickets sorted into stories on the story map.",
  "intro-ticket-en": "matomezu intro slides, in English: a request becomes a ticket.",
  "intro-ticket-ja": "matomezu intro slides, in Japanese: a request becomes a ticket.",
  "intro-workflow-en": "matomezu intro slides, in English: the steps of a project's workflow and what can be set.",
  "intro-workflow-ja": "matomezu intro slides, in Japanese: the steps of a project's workflow and what can be set.",
  "intro-workroom-en": "matomezu intro slides, in English: an AI takes over a workroom from another.",
  "intro-workroom-ja": "matomezu intro slides, in Japanese: an AI takes over a workroom from another.",
  "intro-workspace-en": "matomezu intro slides, in English: a ticket and its own book.",
  "intro-workspace-ja": "matomezu intro slides, in Japanese: a ticket and its own book.",
} as const
export type IntroImage = keyof typeof INTRO_IMAGES

const JA = binder("ja", "紹介スライド（日本語）", [
  slide("ja-cover", "表紙", [
    pattern("5a0f84c158", [0, 0, 1280, 720], {
      pattern: "@matomezu/slide:pattern-gradient",
      color: "#dcefe3",
      from: { x: 0, y: 0 },
      to: { x: 0.6, y: 0.6 },
    }),
    pattern("e6c301f07b", [0, 0, 1280, 720], {
      pattern: "@matomezu/slide:pattern-gradient",
      color: "#ece2f0",
      from: { x: 0.938, y: 0.92 },
      to: { x: 0.4, y: 0.4 },
    }),
    text("e5b984575c", [60, 40, 1160, 76], "**AI と、図を指さして話そう。**", { fontSize: 58, align: "center" }),
    text("03b789cfad", [60, 126, 1160, 34], "あなたと AI が同じ図を見て、いっしょに直せるエディタ", {
      fontSize: 26,
      align: "center",
      color: "muted",
    }),
    picture("dc2be81fc8", [174, 180], "intro-cover", [0, 0, 1672, 941], 0.5579, { line: "none" }),
  ]),
  slide("ja-diagrams", "図でやり取りする（アイコンの円）", [
    text("8b3438b58a", [60, 28, 1160, 50], "**人とAIが、図を見ながらやり取りする**", { fontSize: 38, align: "center" }),
    picture("a17196c654", [112, 100], "intro-diagrams", [0, 0, 1920, 1080], 0.55),
  ]),
  slide("ja-about", "matomezu とは（アイキャッチ）", [
    text("13f4077746", [60, 28, 1160, 50], "**ローカルで自由に情報連携する**", { fontSize: 38, align: "center" }),
    picture("3bb6c1ecaf", [40, 173], "intro-about", [0, 0, 1920, 1080], 0.42),
    text("f8402016bb", [880, 200, 360, 120], "人は **Web 画面**、AI は **MCP** から、同じ情報を編集しながら会話する", {
      fontSize: 26,
    }),
    text("5fe546e197", [880, 350, 360, 100], "**AI どうし**がメッセージで連携できる", { fontSize: 26 }),
    text("784ac5ae08", [880, 480, 360, 120], "LAN の中の**別のマシンの matomezu** とも連携できる", { fontSize: 26 }),
  ]),
  slide("ja-loop", "答え", [
    text("1d41ecd695", [60, 44, 1160, 60], "**まとめる → 見て直す → 直して返す**", { fontSize: 46 }),
    text("ad0363abb6", [60, 116, 1160, 34], "見るのはいつも、同じ 1 枚。", { fontSize: 26, color: "muted" }),
    picture("1f6c7344aa", [58, 232], "intro-loop-ja", [0, 0, 2240, 780], 0.52),
  ]),
  slide("ja-page-types", "図で話す", [
    text("72b7fbd0c0", [60, 44, 1160, 60], "**色んなタイプのページで図にまとめる**", { fontSize: 46 }),
    text(
      "37494f7605",
      [60, 116, 1160, 34],
      "ひとつのテーマ、一回の会話は「1 枚の紙」に収まる程度で。図で簡単に認識を合わせる。",
      { fontSize: 26, color: "muted" },
    ),
    picture("1f7be62920", [80, 192], "intro-page-types-ja", [0, 0, 2240, 980], 0.5),
  ]),
  slide("ja-fix", "一緒に直す", [
    text("899c9a696c", [60, 44, 1160, 60], "**人が図を直し、AI に伝える**", { fontSize: 46 }),
    text("46e969447c", [60, 116, 1160, 34], "画面でじかに直しても、AI に直すよう頼んでも、AI に伝わる。", {
      fontSize: 26,
      color: "muted",
    }),
    picture("61dbdbf313", [58, 268], "intro-fix-ja", [0, 0, 2240, 640], 0.52),
  ]),
  slide("ja-ask", "AI から図で問う", [
    text("7abbba2d4c", [60, 44, 1160, 60], "**AI からも、図を添えて聞き返せる。**", { fontSize: 46 }),
    text("995ef97b3d", [60, 116, 1160, 34], "図と選択肢を見比べて、選んで返すだけ。", { fontSize: 26, color: "muted" }),
    picture("400a286e97", [58, 185], "intro-ask-ja", [0, 0, 2240, 940], 0.52),
  ]),
  slide("ja-library", "書庫で管理", [
    text("43f7fc0a1e", [60, 44, 1160, 60], "**作ったページは書庫で管理**", { fontSize: 46 }),
    text("f1d29d3118", [60, 116, 1160, 34], "ページはブックに出し入れして整理できる。", {
      fontSize: 26,
      color: "muted",
    }),
    picture("76869294cd", [40, 185], "intro-library-ja", [0, 0, 2047, 851], 0.586),
  ]),
  slide("ja-assign", "エージェントに割り当てる", [
    text("aa424b7312", [60, 44, 1160, 60], "**タスクを管理し、複数のエージェントに割り当てる**", { fontSize: 46 }),
    text("76fac506fa", [60, 116, 1160, 34], "やりたい事をチケットに。管理者が作業者に割り当て、全体の様子を見る。", {
      fontSize: 26,
      color: "muted",
    }),
    picture("add46b8f27", [40, 196], "intro-assign-ja", [0, 0, 2458, 979], 0.488),
  ]),
  slide("ja-ticket", "チケットの作り方", [
    text("05c82bd3ad", [60, 44, 1160, 60], "**やりたい事を言えば、チケットになる**", { fontSize: 46 }),
    text(
      "16a5064cc6",
      [60, 116, 1160, 34],
      "管理者に言うと、プロジェクトボードにチケットが出来る。文は自由に書き換えてよい。",
      { fontSize: 26, color: "muted" },
    ),
    picture("8aa0d4dafa", [40, 206], "intro-ticket-ja", [0, 0, 2552, 973], 0.47),
  ]),
  slide("ja-workspace", "専用の作業場", [
    picture("391e0ae3cb", [80, 230], "intro-workspace-ja", [0, 0, 2240, 820], 0.5),
    text("eafa05373b", [60, 44, 1136, 55], "**チケットを受け取り、専用の作業場で履歴を残しながら作業**", {
      fontSize: 42,
    }),
    text(
      "67ce322169",
      [60, 116, 1072, 34],
      "チケットには専用のブックが付く。AI は作ったページをそこに保存し、履歴を残していく。",
      { fontSize: 26, color: "muted" },
    ),
  ]),
  slide("ja-stories", "ストーリーで整頓", [
    text("192dbcad03", [60, 44, 738, 60], "**チケットはストーリーに分けて整頓**", { fontSize: 46 }),
    text("57b9f5b812", [60, 116, 860, 34], "ストーリーマップの各ストーリーに、それを形にするチケットをつなぐ。", {
      fontSize: 26,
      color: "muted",
    }),
    picture("2ee85cc768", [40, 230], "intro-stories-ja", [0, 0, 2024, 690], 0.5929),
  ]),
  slide("ja-workflow", "ワークフロー", [
    text("2c334c1a16", [60, 44, 1160, 60], "**チケットの進め方をワークフロー指定する**", { fontSize: 46 }),
    text("e07dabd90d", [60, 116, 1160, 34], "場面ごとに AI に渡す指示を、プロジェクトに合わせて変えられる。", {
      fontSize: 26,
      color: "muted",
    }),
    picture("a832606077", [40, 200], "intro-workflow-ja", [0, 0, 2264, 866], 0.53),
  ]),
  slide("ja-workroom", "ワークルームで引継ぎ", [
    text("a418cf6c8a", [60, 44, 600, 60], "**ワークルームで情報の引継ぎ**", { fontSize: 46 }),
    text(
      "acab38c180",
      [60, 116, 964, 34],
      "ルールや状況を部屋に残して退室できる。別のエージェントがそのまま引き継ぐ。",
      { fontSize: 26, color: "muted" },
    ),
    picture("a9d2d6f806", [219, 165], "intro-workroom-ja", [0, 0, 2144, 1374], 0.393),
  ]),
  slide("ja-plugins", "プラグインの構造", [
    text("624a364cfe", [60, 44, 692, 60], "**プラグインでアプリの土台になる**", { fontSize: 46 }),
    text(
      "fb78cf75aa",
      [60, 116, 1186, 34],
      "機能を持たない core とプラグインの集まり。差し替え・足して、独自のアプリを作れる。",
      { fontSize: 26, color: "muted" },
    ),
    picture("11374f7015", [40, 229], "intro-plugins-ja", [0, 0, 2244, 769], 0.5348),
  ]),
  slide("ja-links", "リンク", [
    pattern("649a50a5dc", [0, 0, 1280, 720], { pattern: "@matomezu/slide:pattern-solid", color: "#2f2339" }),
    picture("72debe26d2", [140, 16], "intro-links", [0, 0, 1672, 941], 0.5981),
    text("ca3a01cc45", [60, 596, 1160, 45], "**GitHub　https://github.com/umaxyon/matomezu**", {
      fontSize: 34,
      align: "center",
      color: "#f3ead8",
    }),
    text("97d4f9c7e4", [60, 652, 1160, 34], "公式サイト（準備中）", {
      fontSize: 26,
      align: "center",
      color: "#b9a9d0",
    }),
  ]),
])

const EN = binder("en", "Intro slides (English)", [
  slide("en-cover", "Cover", [
    pattern("02ec66bb7d", [0, 0, 1280, 720], {
      pattern: "@matomezu/slide:pattern-gradient",
      color: "#dcefe3",
      from: { x: 0, y: 0 },
      to: { x: 0.6, y: 0.6 },
    }),
    pattern("02d3bed823", [0, 0, 1280, 720], {
      pattern: "@matomezu/slide:pattern-gradient",
      color: "#ece2f0",
      from: { x: 0.938, y: 0.92 },
      to: { x: 0.4, y: 0.4 },
    }),
    text("c45a36eaba", [60, 40, 1160, 76], "**Point at a diagram and talk with AI.**", {
      fontSize: 58,
      align: "center",
    }),
    text("d60d02fbdb", [60, 126, 1160, 34], "An editor where you and AI look at the same diagram and fix it together", {
      fontSize: 26,
      align: "center",
      color: "muted",
    }),
    picture("fe86f70564", [174, 180], "intro-cover", [0, 0, 1672, 941], 0.5579, { line: "none" }),
  ]),
  slide("en-diagrams", "Talk over diagrams", [
    text("efa2967d74", [60, 28, 1160, 50], "**People and AI talk over a diagram**", { fontSize: 38, align: "center" }),
    picture("01f3f42f75", [112, 100], "intro-diagrams", [0, 0, 1920, 1080], 0.55),
  ]),
  slide("en-about", "What matomezu is", [
    text("9020671213", [60, 28, 1160, 50], "**Share information freely, on your own machines**", {
      fontSize: 38,
      align: "center",
    }),
    picture("f1f4ca2c40", [40, 173], "intro-about", [0, 0, 1920, 1080], 0.42),
    text(
      "2f2a8c5844",
      [880, 200, 360, 120],
      "People on the **web screen**, AI through **MCP**: both edit the same information as they talk",
      { fontSize: 26 },
    ),
    text("b1dbdb776e", [880, 350, 360, 100], "**AIs** work together through messages", { fontSize: 26 }),
    text("1d281c3194", [880, 480, 360, 120], "Works with **matomezu on other machines** in your LAN", { fontSize: 26 }),
  ]),
  slide("en-loop", "The loop", [
    text("6d66e2af3c", [60, 44, 1160, 60], "**Sum up → look and fix → fix and return**", { fontSize: 46 }),
    text("dea0e30cdd", [60, 116, 1160, 34], "You always look at the same single sheet.", {
      fontSize: 26,
      color: "muted",
    }),
    picture("f066c3c352", [58, 232], "intro-loop-en", [0, 0, 2240, 780], 0.52),
  ]),
  slide("en-page-types", "Page types", [
    text("db14d3c089", [60, 44, 1160, 60], "**Sum things up in many types of pages**", { fontSize: 46 }),
    text(
      "b4ba1c6042",
      [60, 116, 1160, 34],
      "Keep one topic, one talk to about “one sheet of paper”. A diagram lines up what you both mean.",
      { fontSize: 26, color: "muted" },
    ),
    picture("f324983076", [80, 192], "intro-page-types-en", [0, 0, 2240, 980], 0.5),
  ]),
  slide("en-fix", "Fix together", [
    text("a275ba265a", [60, 44, 1160, 60], "**You fix the diagram, and the AI hears of it**", { fontSize: 46 }),
    text(
      "3920d7b68a",
      [60, 116, 1160, 34],
      "Edit it on the screen yourself, or ask the AI to: either way, the AI knows.",
      { fontSize: 26, color: "muted" },
    ),
    picture("7ab7189fcb", [58, 268], "intro-fix-en", [0, 0, 2240, 640], 0.52),
  ]),
  slide("en-ask", "AI asks with a diagram", [
    text("a9681ac81a", [60, 44, 1160, 60], "**The AI can ask back, with a diagram too.**", { fontSize: 46 }),
    text("b2ee7a2df2", [60, 116, 1160, 34], "Compare the diagram with the choices, then just pick one.", {
      fontSize: 26,
      color: "muted",
    }),
    picture("8d934dd993", [58, 185], "intro-ask-en", [0, 0, 2240, 940], 0.52),
  ]),
  slide("en-library", "Library", [
    text("6a685e7f58", [60, 44, 1160, 60], "**The pages you make are kept in the library**", { fontSize: 46 }),
    text("3c2d2800ff", [60, 116, 1160, 34], "Sort pages by putting them into books and taking them out.", {
      fontSize: 26,
      color: "muted",
    }),
    picture("d1eebd6d5c", [40, 185], "intro-library-en", [0, 0, 2047, 851], 0.586),
  ]),
  slide("en-assign", "Assign to agents", [
    text("22f2505d99", [60, 44, 1160, 60], "**Manage tasks and assign them to several agents**", { fontSize: 46 }),
    text(
      "8ddb401f55",
      [60, 116, 1160, 34],
      "Turn what you want done into tickets. The administrator assigns them and watches the whole.",
      { fontSize: 26, color: "muted" },
    ),
    picture("bdb26bbaa5", [40, 204], "intro-assign-en", [0, 0, 2577, 995], 0.4657),
  ]),
  slide("en-ticket", "Making a ticket", [
    text("d5d2f33f5f", [60, 44, 1160, 60], "**Say what you want, and it becomes a ticket**", { fontSize: 46 }),
    text(
      "86da50793c",
      [60, 116, 1160, 34],
      "Tell the administrator, and a ticket appears on the project board. Edit its text freely.",
      { fontSize: 26, color: "muted" },
    ),
    picture("9dca8e2141", [40, 217], "intro-ticket-en", [0, 0, 2552, 927], 0.4702),
  ]),
  slide("en-workspace", "A place of its own", [
    text("6ea2aaa05a", [60, 44, 1160, 55], "**Work on a ticket in its own place, keeping a history**", {
      fontSize: 42,
    }),
    text(
      "94e5a6dec9",
      [60, 116, 1160, 34],
      "Each ticket gets a book of its own. The AI keeps the pages it makes there, building up a history.",
      { fontSize: 26, color: "muted" },
    ),
    picture("d606b67299", [122, 223], "intro-workspace-en", [0, 0, 1884, 771], 0.55),
  ]),
  slide("en-stories", "Stories", [
    text("dcc42f80eb", [60, 44, 738, 60], "**Sort tickets into stories**", { fontSize: 46 }),
    text("51cda44dac", [60, 116, 860, 34], "Link each story on the story map to the tickets that build it.", {
      fontSize: 26,
      color: "muted",
    }),
    picture("9352c20826", [40, 230], "intro-stories-en", [0, 0, 2024, 690], 0.5929),
  ]),
  slide("en-workflow", "Workflow", [
    text("c90d4a21fc", [60, 44, 1160, 60], "**Set how tickets proceed with a workflow**", { fontSize: 46 }),
    text("a636c21887", [60, 116, 1160, 34], "Adjust the instructions AI gets at each step to fit your project.", {
      fontSize: 26,
      color: "muted",
    }),
    picture("4cf1411a04", [40, 200], "intro-workflow-en", [0, 0, 2264, 866], 0.53),
  ]),
  slide("en-workroom", "Hand over in workrooms", [
    text("df208b83fc", [60, 44, 1160, 60], "**Hand over through workrooms**", { fontSize: 46 }),
    text(
      "7ca3d9975e",
      [60, 116, 964, 34],
      "Leave rules and status in the room, then leave. Another agent takes it over as is.",
      { fontSize: 26, color: "muted" },
    ),
    picture("697f1a5d15", [228, 165], "intro-workroom-en", [0, 0, 2176, 1427], 0.3784),
  ]),
  slide("en-plugins", "Plugin structure", [
    text("df5cfd1a13", [60, 44, 1160, 60], "**Plugins make it a base for apps**", { fontSize: 46 }),
    text(
      "633fbc03ce",
      [60, 116, 1186, 34],
      "A core with no features, plus plugins. Swap or add them to build your own app.",
      { fontSize: 26, color: "muted" },
    ),
    picture("aef2ea193e", [40, 229], "intro-plugins-en", [0, 0, 2244, 769], 0.5348),
  ]),
  slide("en-links", "Links", [
    pattern("071a07046f", [0, 0, 1280, 720], { pattern: "@matomezu/slide:pattern-solid", color: "#2f2339" }),
    picture("30e29833a6", [140, 16], "intro-links", [0, 0, 1672, 941], 0.5981),
    text("cfbc61ff23", [60, 596, 1160, 45], "**GitHub　https://github.com/umaxyon/matomezu**", {
      fontSize: 34,
      align: "center",
      color: "#f3ead8",
    }),
    text("fa7a94cfba", [60, 652, 1160, 34], "Official site (coming soon)", {
      fontSize: 26,
      align: "center",
      color: "#b9a9d0",
    }),
  ]),
])

export const INTRO_EDITIONS = {
  en: { title: "matomezu intro slides", pages: [EN, JA] },
  ja: { title: "matomezu紹介スライド", pages: [JA, EN] },
}
