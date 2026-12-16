// プロジェクトごとのワークフローの画面と、作成直後にも開く Git の選択
import { z } from "zod"
import { kit } from "./kit"
import { PROJECT } from "./settings"
export const SCREEN = kit.defineScreen({
  id: "workflow",
  title: "Workflow",
  props: z.strictObject({ project: z.string().min(1) }),
  maxOpen: 1,
  content: p => ({ kind: PROJECT, id: p.project }),
  tools: "@matomezu/base:select-bird",
})
export const GIT_DIALOG = kit.defineDialogWith<{ project: string }>()({
  id: "git",
  title: "Git",
  content: a => ({ kind: PROJECT, id: a.project }),
})
