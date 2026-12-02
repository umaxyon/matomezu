// ストーリーのダイアログ: 左にプロジェクトのストーリーの一覧（番号の順。閉じたストーリーは色を変えて ✓）と「ストーリーを足す」、右に選んだストーリーの名前・期限・本文・ストーリープロンプト。
// 保存は、足すか直すアクション 1 回で、常駐の答えを待つ（断られたらダイアログの中に出す）。画面の「完了にする」「完了を戻す」（ストーリーを閉じる・開け直す）と「消す」は、押したときにそのアクションを 1 回行う。
// 選び直すと、入れていた値は捨てて、選んだストーリーの値を入れ直す。プロジェクトが無いか閉じていれば、すぐ閉じる。
import { useEffect, useId, useState } from "react"
import { NO_RECORD } from "../../../plugin-api"
import {
  type DialogProps,
  useActions,
  useAllowedOn,
  useCoreCatalog,
  useMessages,
  useRecord,
  useRecords,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, controlClass, Dialog, Field, Form, Problem } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import { STORY_ADD, STORY_CLOSE, STORY_REMOVE, STORY_REOPEN, STORY_UPDATE } from "./actions"
import styles from "./StoryDialog.module.css"
import { storiesOf } from "./shown"
import { DUE_PATTERN, STORY, STORY_NAME_MAX, type Story, storyLabel } from "./story"

const NEW = "new" // 足す途中のストーリーを選んでいるときの鍵
const PROBE_NAME = "-" // 足せるかを問うときの名前（名前の中身は、行えるかに関わらない）

export function StoryDialog({ args, onClose }: DialogProps<{ project: string; story?: string }>) {
  const project = useRecord(PROJECT.id, args.project)
  const gone = project === NO_RECORD || project.closed
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  return gone ? null : <Stories project={project} first={args.story} onClose={onClose} />
}

interface Draft {
  name: string
  due: string // 空は期限なし
  body: string
  prompt: string
}
const draftOf = (s: Story | undefined): Draft => ({
  name: s?.name ?? "",
  due: s?.due ?? "",
  body: s?.body ?? "",
  prompt: s?.prompt ?? "",
})

function Stories({ project, first, onClose }: { project: Project; first?: string | undefined; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const form = useId()
  const stories = storiesOf(useRecords(STORY.id, { where: [{ key: "project", eq: project.id }] }), project.id)
  const [selected, setSelected] = useState<string>(first ?? stories[0]?.id ?? NEW)
  const story = stories.find(s => s.id === selected)
  const [draft, setDraft] = useState<Draft>(() => draftOf(story))
  const [refused, setRefused] = useState<string | null>(null)
  const choose = (key: string) => {
    setSelected(key)
    setDraft(draftOf(stories.find(s => s.id === key)))
    setRefused(null)
  }
  // 選んでいたストーリーがほかで消されたら、足す途中に戻す
  useEffect(() => {
    if (selected !== NEW && story === undefined) choose(NEW)
  })

  // 行えるか（認可ステップにも聞く）: 足す・直す・閉じるか開け直す・消す。行えなければ入力とボタンを押せなくする
  const on = { record: story?.id ?? NEW }
  const canAdd = useAllowedOn(STORY_ADD.id, { project: project.id, name: PROBE_NAME }).ok
  const canUpdate = useAllowedOn(STORY_UPDATE.id, {}, on).ok
  const canSwitch = useAllowedOn(story?.closed ? STORY_REOPEN.id : STORY_CLOSE.id, {}, on).ok
  const canRemove = useAllowedOn(STORY_REMOVE.id, {}, on).ok
  const editable = story ? canUpdate : canAdd
  const nameMissing = draft.name.trim() === ""
  const ready = editable && !nameMissing && (draft.due === "" || DUE_PATTERN.test(draft.due))
  const refuse = (done: Parameters<typeof refusalMessage>[1]) =>
    setRefused(t(refusalMessage(catalog, done, kit.message("Changed elsewhere: open the settings again"))))

  const save = async () => {
    if (story === undefined) {
      const done = await actions.performConfirmed(STORY_ADD.id, {
        project: project.id,
        name: draft.name,
        body: draft.body,
        prompt: draft.prompt,
        ...(draft.due === "" ? {} : { due: draft.due }),
      })
      if (!done.ok) return refuse(done)
      const made = (done.result as { story?: string } | undefined)?.story
      if (made) setSelected(made)
      setRefused(null)
      return
    }
    const done = await actions.performConfirmed(
      STORY_UPDATE.id,
      { name: draft.name, body: draft.body, prompt: draft.prompt, due: draft.due === "" ? "none" : draft.due },
      { record: story.id },
    )
    if (done.ok) setRefused(null)
    else refuse(done)
  }
  const act = async (id: typeof STORY_CLOSE.id | typeof STORY_REOPEN.id | typeof STORY_REMOVE.id) => {
    if (!story) return
    const done = await actions.performConfirmed(id, {}, { record: story.id })
    if (done.ok) setRefused(null)
    else refuse(done)
  }

  return (
    <Dialog
      title={t("Stories")}
      width={760}
      height={540}
      onClose={onClose}
      actions={
        <>
          {story ? (
            <>
              <ActionButton danger disabled={!canRemove} onClick={() => void act(STORY_REMOVE.id)}>
                {t("Remove the story")}
              </ActionButton>
              <ActionButton
                disabled={!canSwitch}
                onClick={() => void act(story.closed ? STORY_REOPEN.id : STORY_CLOSE.id)}
              >
                {story.closed ? t("Mark as not done") : t("Mark as done")}
              </ActionButton>
            </>
          ) : null}
          <ActionButton onClick={onClose}>{t("Close")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {story ? t("Save") : t("Add")}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={() => void save()}>
        <div className={styles.body}>
          <div className={styles.listColumn}>
            <div>
              <ActionButton onClick={() => choose(NEW)} pressed={selected === NEW} disabled={!canAdd}>
                {t("Add a story")}
              </ActionButton>
            </div>
            <div className={styles.list}>
              {stories.map(s => (
                <button
                  key={s.id}
                  type="button"
                  className={styles.row}
                  data-selected={s.id === selected}
                  data-closed={s.closed}
                  onClick={() => choose(s.id)}
                >
                  <span className={styles.label}>{storyLabel(project.storyPrefix, s.number)}</span>
                  <span className={styles.name}>{s.name}</span>
                  {s.closed ? <span title={t("Done")}>✓</span> : null}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.fields}>
            <Field
              label={t("Story name")}
              aside={nameMissing && <span className={styles.required}>{t("Required")}</span>}
            >
              {id => (
                <input
                  id={id}
                  disabled={!editable}
                  type="text"
                  className={controlClass}
                  aria-invalid={nameMissing}
                  maxLength={STORY_NAME_MAX}
                  value={draft.name}
                  onChange={e => setDraft({ ...draft, name: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Due date")}>
              {id => (
                <input
                  id={id}
                  disabled={!editable}
                  type="date"
                  className={`${controlClass} ${styles.due}`}
                  value={draft.due}
                  onChange={e => setDraft({ ...draft, due: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Story body")}>
              {id => (
                <textarea
                  id={id}
                  disabled={!editable}
                  className={`${controlClass} ${styles.text}`}
                  value={draft.body}
                  onChange={e => setDraft({ ...draft, body: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Story prompt")}>
              {id => (
                <textarea
                  id={id}
                  disabled={!editable}
                  className={`${controlClass} ${styles.text}`}
                  value={draft.prompt}
                  onChange={e => setDraft({ ...draft, prompt: e.target.value })}
                />
              )}
            </Field>
          </div>
        </div>
        {refused && <Problem>{refused}</Problem>}
      </Form>
    </Dialog>
  )
}
