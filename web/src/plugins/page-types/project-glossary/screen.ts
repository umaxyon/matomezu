// スクリーン「用語提案」: 渡す値 project のプロジェクトの、確認待ちの用語提案を 1 語ずつ採用・修正・断る。ビジターの窓には出さない
import { z } from "zod"
import { PROJECT_SUBJECT } from "./glossary"
import { kit } from "./kit"

export const TERM_PROPOSALS_SCREEN = kit.defineScreen({
  id: "term-proposals",
  title: "Term proposals",
  aiDescription:
    "The terms AIs proposed for the glossary of a project (project: its id) that the user has not decided yet, where the user adopts, changes or declines them.",
  props: z.strictObject({ project: z.string().min(1) }),
  maxOpen: 1,
  // 鳥の道具で囲んだ所の、見せている物: そのプロジェクト
  content: p => ({ kind: PROJECT_SUBJECT, id: p.project }),
  // 選ぶ道具と鳥の道具（語のカードに付けた伝言は、その提案のレコードに付く。使えるかはコントロールセンターで問う）
  tools: "@matomezu/base:select-bird",
})
