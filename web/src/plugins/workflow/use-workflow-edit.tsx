// 選んだ場面の下書きを持ち、保存と、書きかけのままほかへ移るときの確かめを行うフック
import { useLayoutEffect, useState } from "react"
import {
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useHoldUnfinished,
  useMessages,
  usePluginState,
  useUpdatePluginState,
} from "../../plugin-api/ui"
import { refusalMessage } from "../base"
import { kit } from "./kit"
import { SAVE } from "./save"
import { sceneEdit } from "./scene-edit"
import { EDITS, type Edit } from "./screen"
import { COMMON, type Guard, PROJECT, type Target } from "./settings"
import { useWorkflow } from "./use-workflow"

type Leave = (go?: () => void) => void

export function useWorkflowEdit(
  project: string,
  registerLeave: (leave: (go: () => void) => void) => () => void,
  onSaving: (saving: boolean) => void,
) {
  const t = useMessages(kit)
  const actions = useActions()
  const catalog = useCoreCatalog()
  const local = useWorkflow(project)
  const shared = useWorkflow(COMMON)
  const edit = usePluginState(kit, EDITS)[project]
  const update = useUpdatePluginState(kit, EDITS)
  const put = (next: Edit | undefined) =>
    update(now => {
      const edits = { ...now }
      if (next) edits[project] = next
      else delete edits[project]
      return edits
    })
  const now = sceneEdit(edit, local, shared)
  const { scene, target, draft, git, saved, change } = now
  const setDraft = (next: Edit["draft"]) => put({ scene, target, after: edit?.after, draft: next })
  const setTarget = (next: Target | undefined) => put({ scene, target: next, after: edit?.after, draft: {} })
  const [problem, setProblem] = useState("")
  const [guardProblem, setGuardProblem] = useState<{ project: string; scene: Edit["scene"]; text: string }>()
  const [saving, setSaving] = useState(false)
  const [guarding, setGuarding] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState<{ go?: (() => void) | undefined }>()
  const allowed = useAllowedOn(SAVE.id, { project, change }).ok
  const settle = useHoldUnfinished(
    kit,
    {
      on: { record: { kind: PROJECT, id: project } },
      form: edit ? JSON.stringify([scene, git, target?.program, target?.model]) : "closed",
    },
    saved,
    draft.text ?? saved,
    restored => {
      if (edit && allowed) setDraft({ ...draft, git, text: restored })
    },
  )
  const reset = () => {
    settle()
    put(undefined)
    setPending(undefined)
    setProblem("")
    setAdding(false)
  }
  const leave: Leave = go => {
    if (saving) return
    if (now.dirty) setPending({ go })
    else {
      reset()
      go?.()
    }
  }
  const discard = () => {
    reset()
    pending?.go?.()
  }
  // 守りの入り切りは、文の下書きと別に、押したときに保存する
  async function switchGuard(guard: Guard, on: boolean) {
    setGuardProblem(undefined)
    setGuarding(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change: { kind: "guard", guard, on } })
    setGuarding(false)
    if (!result.ok) {
      setGuardProblem({ project, scene, text: t(refusalMessage(catalog, result, kit.message("Failed"))) })
    }
  }
  async function save() {
    if (!allowed || now.stale || now.length.over > 0) return
    // 答えが届くとシートを閉じるので、待つ間はほかへ移るボタンを押せない見た目にする（ボードの切り替えは onSaving で頼む）
    setSaving(true)
    onSaving(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change })
    setSaving(false)
    onSaving(false)
    if (!result.ok) {
      setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
      return
    }

    reset()
  }
  useLayoutEffect(() => registerLeave(leave))
  return {
    local,
    shared,
    edit,
    now,
    allowed,
    saving,
    guarding,
    problem: guardProblem?.project === project && guardProblem.scene === scene ? guardProblem.text : problem,
    adding,
    setAdding,
    pending,
    stay: () => setPending(undefined),
    discard,
    put,
    setDraft,
    setTarget,
    leave,
    save,
    switchGuard,
  }
}
export type WorkflowEdit = ReturnType<typeof useWorkflowEdit>
