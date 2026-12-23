// この窓で開いた場面。ボードを一時的に切り替えても下書きを残す。履歴には書かない。
import { kit } from "./kit"
import { type Git, PROJECT, type Scene, type Target, type TIMES } from "./settings"

export interface Edit {
  scene: Scene
  after?: boolean | undefined
  target?: Target | undefined
  draft: {
    prOnly?: boolean
    git?: Git | undefined
    text?: string | null
    on?: boolean
    review?: (typeof TIMES)[number]
  }
}
export const EDITS = kit.definePluginStateOf<Readonly<Record<string, Edit>>>()({
  id: "edits",
  scope: "window",
  default: {},
})
export type GitArgs = { project: string; creating?: boolean }
export const GIT_DIALOG = kit.defineDialogWith<GitArgs>()({
  id: "git",
  title: "Git",
  content: a => ({ kind: PROJECT, id: a.project }),
})
export type TransferArgs = { project: string; mode: "export" | "import"; mail?: string; sender?: string }
export const TRANSFER_DIALOG = kit.defineDialogWith<TransferArgs>()({
  id: "transfer",
  title: "Workflow",
  content: a => (a.mail ? { kind: "@matomezu/base:mail", id: a.mail } : { kind: PROJECT, id: a.project }),
})

// 見出しの行に、ほかのプラグインがボタンを足すスロット
export const WORKFLOW_TOOLS = kit.name("workflow-tools")
