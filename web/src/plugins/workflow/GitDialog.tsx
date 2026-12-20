// プロジェクト作成とワークフローの画面で共用する Git の選択。決めるまでは候補を保存しない。
import { useId, useState } from "react"
import { NO_RECORD } from "../../plugin-api"
import {
  type DialogProps,
  useActions,
  useAllowedOn,
  useCommand,
  useCoreCatalog,
  useMessages,
  useRecord,
  useRecords,
  useSetPluginStateById,
} from "../../plugin-api/ui"
import { NO_BRANCH, refusalMessage } from "../base"
import { ActionButton, Confirm, Dialog, HelpButton, Problem, useWorkroomRows } from "../base/ui"
import { kit } from "./kit"
import { GIT, type Git, SAVE, WORKFLOW } from "./settings"
import styles from "./Workflow.module.css"

export function GitDialog({ args, onClose }: DialogProps<{ project: string }>) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("Git")} width={620} onClose={onClose}>
      <GitChoices project={args.project} finish={onClose} />
    </Dialog>
  )
}

export function GitStep({ project, next }: { project: string; next: (done: string) => void }) {
  const t = useMessages(kit)
  return <GitChoices project={project} finish={git => next(`${t("Git")} · ${t(git ?? "Not set")}`)} />
}

function GitChoices({ project, finish }: { project: string; finish: (git?: Git) => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const open = useCommand("@matomezu/taskboard:workflow-show")
  const setArea = useSetPluginStateById()
  const close = useCommand("@matomezu/base:dialog-close")
  const name = useId()
  const current = useRecord(WORKFLOW.id, project)
  const [git, setGit] = useState<Git>((current === NO_RECORD ? undefined : current.git) ?? "merge")
  const allowed = useAllowedOn(SAVE.id, { project, change: { kind: "git", git } }).ok
  const [problem, setProblem] = useState("")
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const tickets = useRecords("@matomezu/taskboard:ticket", { where: [{ key: "project", eq: project }] })
  const ids = new Set(tickets.map(t => t.id))
  const branches = new Set(
    useWorkroomRows().flatMap(({ room, branch }) =>
      room.work?.subject === "@matomezu/taskboard:ticket" && ids.has(room.work.id) && branch !== NO_BRANCH
        ? [branch]
        : [],
    ),
  )
  async function save() {
    if (!allowed) return
    setSaving(true)
    const result = await actions.performConfirmed(SAVE.id, { project, change: { kind: "git", git } })
    setSaving(false)
    if (result.ok) finish(git)
    else setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
  }
  return (
    <div className={styles.choices}>
      {branches.size > 0 && (
        <small>
          {t("Branches")} · {[...branches].join(", ")}
        </small>
      )}
      {GIT.map(g => (
        <div key={g}>
          <label>
            <input
              type="radio"
              name={name}
              checked={git === g}
              disabled={!allowed || saving}
              onChange={() => setGit(g)}
            />{" "}
            {t(g)}
          </label>
          {g === "pr" && <HelpButton text={t("PR help")} label={t("About PRs")} />}
        </div>
      ))}
      <small>{t("Next")}</small>
      {confirming && (
        <Confirm
          message={t(git)}
          detail={[t("Next")]}
          ok={t("Apply")}
          cancel={t("Cancel")}
          onCancel={() => setConfirming(false)}
          onOk={() => {
            setConfirming(false)
            void save()
          }}
        />
      )}
      {problem && <Problem>{problem}</Problem>}
      <div className={styles.row}>
        <ActionButton
          disabled={saving}
          onClick={() => {
            close.run()
            setArea("@matomezu/control-center:content-area", "@matomezu/control-center:projects-area", {
              screenDef: "@matomezu/control-center:screen",
            })
            open.run({ project, reveal: true })
          }}
        >
          {t("View")}
        </ActionButton>
        <span className={styles.space} />
        <ActionButton disabled={saving} onClick={() => finish()}>
          {t("Cancel")}
        </ActionButton>
        <ActionButton disabled={!allowed || saving} primary onClick={() => setConfirming(true)}>
          {t("Apply")}
        </ActionButton>
      </div>
    </div>
  )
}
