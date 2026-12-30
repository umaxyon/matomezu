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
} from "../../plugin-api/ui"
import { NO_BRANCH, NO_OCCUPANT, refusalMessage } from "../base"
import { ActionButton, Confirm, Dialog, DialogStep, HelpButton, Problem, useWorkroomRows } from "../base/ui"
import { kit } from "./kit"
import { SAVE } from "./save"
import type { GitArgs } from "./screen"
import { GIT, type Git, WORKFLOW } from "./settings"
import styles from "./Workflow.module.css"

export function GitDialog({ args: { project, creating }, onClose }: DialogProps<GitArgs>) {
  const t = useMessages(kit)
  const open = useCommand("@matomezu/taskboard:workflow-show")
  const projects = useCommand("@matomezu/control-center:projects-area-go")
  const close = useCommand("@matomezu/base:dialog-close")
  const { git, allowed, saving, save, view } = useGitChoice(project, onClose)
  const [confirming, setConfirming] = useState(false)
  return (
    <Dialog title={t("Git")} width={620} onClose={onClose}>
      {view}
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
      <div className={styles.row}>
        <ActionButton
          disabled={saving}
          onClick={() => {
            close.run()
            projects.run()
            open.run({ project, reveal: true })
          }}
        >
          {t("View")}
        </ActionButton>
        <span className={styles.space} />
        <ActionButton disabled={saving} onClick={onClose}>
          {t("Cancel")}
        </ActionButton>
        <ActionButton
          disabled={!allowed || saving}
          primary
          onClick={() => (creating ? void save() : setConfirming(true))}
        >
          {t("Apply")}
        </ActionButton>
      </div>
    </Dialog>
  )
}

type StepProps = { project: string; next: (done: string) => void }

// taskboard のプロジェクト作成ステッパーの段「Git の使い方」: どれかに決めて次の段へ。保存できないときだけ、未設定のまま進む［次へ］を出す。
// 参加を受け入れたときのダイアログでは、受け入れた参加者 participant の作業フォルダに Git のリポジトリが無いと分かっていれば、初めの選択を「Git を使わない」にする
export function GitStep(props: StepProps | (StepProps & { participant: string })) {
  const { project, next } = props
  const t = useMessages(kit)
  const rows = useWorkroomRows()
  const noRepository =
    "participant" in props &&
    rows.some(r => r.repository === "none" && r.participant !== NO_OCCUPANT && r.participant.id === props.participant)
  const done = (git: Git | "Not set") => next(`${t("Git")} · ${t(git)}`)
  const { allowed, problem, saving, save, view } = useGitChoice(project, done, noRepository ? "none" : "merge")
  return (
    <DialogStep
      title={t("Choose Git")}
      hold
      buttons={
        <>
          {(!allowed || problem) && (
            <ActionButton disabled={saving} onClick={() => done("Not set")}>
              {t("Go on")}
            </ActionButton>
          )}
          <ActionButton disabled={!allowed || saving} primary onClick={() => void save()}>
            {t("Apply")}
          </ActionButton>
        </>
      }
    >
      {view}
    </DialogStep>
  )
}

// Git の選択肢 view と、選んでいる値 git・保存してよいか allowed・保存 save（できたら onSaved）・保存を断られたか problem。
// まだ決めていないプロジェクトの初めの選択は first
function useGitChoice(project: string, onSaved: (git: Git) => void, first: Git = "merge") {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const name = useId()
  const current = useRecord(WORKFLOW.id, project)
  const [git, setGit] = useState<Git>((current === NO_RECORD ? undefined : current.git) ?? first)
  const allowed = useAllowedOn(SAVE.id, { project, change: { kind: "git", git } }).ok
  const [problem, setProblem] = useState("")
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
    if (result.ok) onSaved(git)
    else setProblem(t(refusalMessage(catalog, result, kit.message("Failed"))))
  }
  const view = (
    <div className={styles.choices}>
      {branches.size > 0 && (
        <small>
          {t("Branches")} · {[...branches].join(", ")}
        </small>
      )}
      {GIT.map(g => (
        <div key={g} className={styles.gitChoice}>
          <label>
            <input
              type="radio"
              name={name}
              checked={git === g}
              disabled={!allowed || saving}
              onChange={() => setGit(g)}
            />
            {t(g)}
          </label>
          {g === "pr" && <HelpButton text={t("PR help")} label={t("About PRs")} />}
        </div>
      ))}
      <small>{t("Next")}</small>
      {problem && <Problem>{problem}</Problem>}
    </div>
  )
  return { git, allowed, problem: problem !== "", saving, save, view }
}
