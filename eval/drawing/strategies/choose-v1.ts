// ページのタイプを選ぶ指針 v1: 目次のページのタイプごとに、何に向くかの 1 行を添える（図面の全文の指針は置かない）
import type { Injection, Strategy } from "../tool/strategy"

const WHEN: Record<string, string> = {
  "@matomezu/drawing:drawing":
    "Use for a picture of parts and how they connect (a system's structure, who sends what to whom), with boxes inside boxes.",
  "@matomezu/flowchart:flowchart": "Use for steps in order with branches and loops (a procedure, a decision flow).",
  "@matomezu/tree:tree": "Use for one hierarchy where each item has one parent (an organization, a breakdown).",
  "@matomezu/dir:dir": "Use for folders and files.",
  "@matomezu/markdown:markdown": "Use for text read from top to bottom (minutes, a procedure written as prose, notes).",
  "@matomezu/html:html": "Use for a laid-out document that needs its own look (a status report, a screen mock-up).",
  "@matomezu/data:dataset": "Use for numbers or attributes compared across rows (prices of plans, counts by month).",
}

// WHEN の日本語の版（比べる画面で見る人のため）
const JA: Record<string, string> = {
  "@matomezu/drawing:drawing": "部品とそのつながり（システムの構成、誰が誰に何を送るか）を、箱の中の箱で描く絵に",
  "@matomezu/flowchart:flowchart": "分かれと繰り返しのある順の手順（手順、判断の流れ）に",
  "@matomezu/tree:tree": "親が 1 つずつの 1 つの階層（組織、内訳）に",
  "@matomezu/dir:dir": "フォルダとファイルに",
  "@matomezu/markdown:markdown": "上から読む文（議事録、文で書いた手順、メモ）に",
  "@matomezu/html:html": "独自の見た目の要る文書（状況の報告、画面の下書き）に",
  "@matomezu/data:dataset": "行をまたいで比べる数や属性（プランの値段、月ごとの件数）に",
}

const strategy: Strategy = {
  id: "choose-v1",
  description: "目次のページのタイプごとに、何に向くかの 1 行を添える",
  inject: () =>
    Object.entries(WHEN).map(
      ([pageType, text]): Injection => ({ point: "page-type-index", pageType, text, ja: JA[pageType] }),
    ),
}

export default strategy
