// ページのタイプを選ぶ指針 v2: v1 の 1 行を、データセットはデータセットのフォルダにしか置けない事に合わせて直し、例えを確かめのお題から離す
import type { Injection, Strategy } from "../tool/strategy"

const WHEN: Record<string, string> = {
  "@matomezu/drawing:drawing":
    "Use for parts and how they connect, with boxes inside boxes; also for numbers: put the numbers in a dataset and show them here with a data shape (a chart or a table).",
  "@matomezu/flowchart:flowchart": "Use for steps in order with branches and loops.",
  "@matomezu/tree:tree": "Use for one hierarchy where each item has one parent.",
  "@matomezu/dir:dir": "Use for folders and files.",
  "@matomezu/markdown:markdown": "Use for text read from top to bottom (minutes, notes).",
  "@matomezu/html:html": "Use for a laid-out document that needs its own look (a status report, a screen mock-up).",
  "@matomezu/data:dataset":
    "Not a page for a book: a dataset goes only in the datasets folder. For numbers, make one there and show it on a drawing with a data shape.",
}

// WHEN の日本語の版（比べる画面で見る人のため）
const JA: Record<string, string> = {
  "@matomezu/drawing:drawing":
    "部品とつながりを、箱の中の箱で。数もここ: 数はデータセットに入れ、データの図形（グラフか表）でここに見せる",
  "@matomezu/flowchart:flowchart": "分かれと繰り返しのある順の手順に",
  "@matomezu/tree:tree": "親が 1 つずつの 1 つの階層に",
  "@matomezu/dir:dir": "フォルダとファイルに",
  "@matomezu/markdown:markdown": "上から読む文（議事録、メモ）に",
  "@matomezu/html:html": "独自の見た目の要る文書（状況の報告、画面の下書き）に",
  "@matomezu/data:dataset":
    "ブックのページではない: データセットはデータセットのフォルダにしか置けない。数はそこに作り、図面にデータの図形で出す",
}

const strategy: Strategy = {
  id: "choose-v2",
  description: "目次のページのタイプごとに、何に向くかの 1 行を添える（数はデータセットと図面のデータの図形で）",
  inject: () =>
    Object.entries(WHEN).map(
      ([pageType, text]): Injection => ({ point: "page-type-index", pageType, text, ja: JA[pageType] }),
    ),
}

export default strategy
