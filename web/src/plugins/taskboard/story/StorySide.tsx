// ストーリーの地図で選んだ物の枠（ストーリーの地図の右）。
// ストーリーなら: 上の帯に番号・期限・様子（開始前・進行中・終了）と［終了させる］か［再開］、その下に見出しの名前・本文・進捗（レーンごとの枚数の円グラフと、完了の数）・［ボード表示］・消す（ごみ箱のアイコン）。
// 未登録のストーリーカードなら: 上の帯に期限、その下に名前・本文・消す。
// 本文の見出しの右に、ストーリープロンプトのボタン（ダイアログで書く。利用者だけ。未登録のストーリーカードには出さない）。
// 期限は、「期限」の横のカレンダーで選び、選んだ日を右に出す（選んだときに直す。消すのはカレンダーの側で）。
// ほかの入力Formは、離れたときに変わっていれば、ストーリーならその入力Formだけを直すアクションを、未登録のストーリーカードならその値でストーリーを足すアクションを 1 回行う（名前を空にして離れたら、元の名前に戻す）。
// 入力している入力Formは、ほかで同じストーリーが直されても書き換えない（離れたときに、その入力Formの今の値を入れ直す）。断られたら枠の中に出す
// ストーリーなら、枠にアンカーを付ける（鳥ツールの伝言はストーリーに付く。カードとは別の id: storySideIdOf）
import { useEffect, useRef, useState } from "react"
import { useActions, useAllowedOn, useHoldUnfinished, useMessages } from "../../../plugin-api/ui"
import { ActionButton, IconButton, Problem, TrashIcon, useAnchorRef } from "../../base/ui"
import { CalendarIcon } from "../icons"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import type { Ticket } from "../ticket"
import { STORY_ADD, STORY_CLOSE, STORY_PROMPT, STORY_REMOVE, STORY_REOPEN, STORY_UPDATE } from "./actions"
import { STORY_PROMPT_DIALOG } from "./dialog"
import { StoryBody } from "./StoryBody"
import styles from "./StoryMap.module.css"
import { StoryNameField } from "./StoryNameField"
import { StoryProgress } from "./StoryProgress"
import { finishable, laneCountsOf, type StoryState, storyStateOf } from "./shown"
import { STORY, type Story, storyLabel, storySideIdOf } from "./story"
import type { Cell } from "./story-map"
import { useStoryRefusal } from "./useStoryRefusal"

type FieldKey = "name" | "due" | "body"
type Values = Record<FieldKey, string>
const FIELD_KEYS = ["name", "due", "body"] as const
const STATE_TEXT: Record<StoryState, "Not started" | "In progress" | "Finished"> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  closed: "Finished",
}
const valuesOf = (s: Story): Values => ({ name: s.name, due: s.due ?? "", body: s.body })
const NO_STORY = "-" // 未登録のストーリーカードのとき、ストーリーに行うアクションを問う宛先（どのストーリーでもない）

// 枠に出す物: ストーリー（そのチケットと）か、未登録のストーリーカード（置いた目）
export type SideShown =
  | { kind: "story"; story: Story; tickets: readonly Ticket[] }
  | { kind: "unregistered-card"; pos: Cell }

export function StorySide({
  project,
  shown,
  width,
  onShowBoard,
  onAdded,
  onDiscard,
}: {
  project: Project
  shown: SideShown
  width: number
  onShowBoard: () => void
  onAdded: (story: string) => void // 未登録のストーリーカードからストーリーを足した
  onDiscard: () => void // 未登録のストーリーカードを消した
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const story = shown.kind === "story" ? shown.story : undefined
  const tickets = shown.kind === "story" ? shown.tickets : []
  const values: Values = story ? valuesOf(story) : { name: t("New story"), due: "", body: "" }
  const [editing, setEditing] = useState<FieldKey | "none">("none")
  const [draft, setDraft] = useState<Values>(values)
  const { refused, check: done } = useStoryRefusal()
  const on = { record: story?.id ?? NO_STORY }
  const canUpdate = useAllowedOn(STORY_UPDATE.id, {}, on).ok
  const canAdd = useAllowedOn(STORY_ADD.id, { project: project.id, name: values.name }).ok
  const switching = useAllowedOn(story?.closed ? STORY_REOPEN.id : STORY_CLOSE.id, {}, on)
  const removing = useAllowedOn(STORY_REMOVE.id, {}, on)
  const canSwitch = switching.ok
  const canRemove = removing.ok
  const canEdit = story ? canUpdate : canAdd
  const canPrompt = useAllowedOn(STORY_PROMPT.id, { prompt: "" }, on).ok

  // 入力していない入力Formは、レコードの今の値にそろえる
  useEffect(() => {
    if (!story) return
    setDraft(d => {
      const next = { ...d }
      for (const k of FIELD_KEYS) if (k !== editing) next[k] = valuesOf(story)[k]
      return next
    })
  }, [story, editing])

  // 入力Form k を離れた（期限は選んだ）: 変わっていれば、ストーリーならその入力Formだけを直し、未登録のストーリーカードならその値で足す
  const leave = (k: FieldKey, v = draft[k]) => {
    setEditing("none")
    if (v === values[k]) return
    if (k === "name" && v.trim() === "") {
      setDraft(d => ({ ...d, name: values.name }))
      return
    }
    if (shown.kind === "story") {
      const args = k === "due" ? { due: v === "" ? "none" : v } : { [k]: v }
      done(actions.perform(STORY_UPDATE.id, args, on))
      return
    }
    const added = actions.perform(STORY_ADD.id, { project: project.id, name: values.name, pos: shown.pos, [k]: v })
    done(added)
    const id = added.ok ? (added.result as { story?: string } | undefined)?.story : undefined
    if (id) onAdded(id)
  }
  // 本文は書きかけ置き場にも預ける（読み直したあと、同じストーリーを開くと戻る）
  useHoldUnfinished(
    kit,
    story
      ? { on: { record: { kind: STORY.id, id: story.id } }, form: "body" }
      : {
          on: { record: { kind: PROJECT.id, id: project.id } },
          form: `new-story-body:${JSON.stringify(shown.kind === "unregistered-card" ? shown.pos : null)}`,
        },
    values.body,
    draft.body,
    body => setDraft(d => ({ ...d, body })),
  )
  // 詳細にアンカーを付ける（鳥ツールで押すか囲むと、伝言はストーリーに付き、スタンドは詳細のそばに出る）
  const anchor = useAnchorRef()
  const remove = () => {
    if (story) done(actions.perform(STORY_REMOVE.id, {}, on))
    else onDiscard()
  }

  return (
    <aside
      ref={story ? anchor(storySideIdOf(story.id), { subject: STORY.id, id: story.id }) : undefined}
      className={styles.side}
      style={{ width }}
      aria-label={t("Story")}
    >
      <div className={styles.sideHead}>
        <span className={styles.sideLabel}>{story ? storyLabel(project.storyPrefix, story.number) : null}</span>
        <span className={styles.sideHeadEnd}>
          <DueField
            value={draft.due}
            disabled={!canEdit}
            onPick={due => {
              setDraft(d => ({ ...d, due }))
              leave("due", due)
            }}
          />
          {story ? (
            <StoryStateHead
              project={project}
              story={story}
              tickets={tickets}
              canSwitch={canSwitch}
              switchHidden={!canSwitch && switching.hidden === true}
              check={done}
            />
          ) : null}
        </span>
      </div>
      <StoryNameField
        // 未登録のストーリーカードを移るたびに、初めから入力Form で出し直す
        key={shown.kind === "unregistered-card" ? JSON.stringify(shown.pos) : "story"}
        value={draft.name}
        fresh={shown.kind === "unregistered-card"}
        canEdit={canEdit}
        onFocus={() => setEditing("name")}
        onBlur={() => leave("name")}
        onChange={name => setDraft(d => ({ ...d, name }))}
      />
      <StoryBody
        of={story?.id ?? NO_STORY}
        value={draft.body}
        canEdit={canEdit}
        onFocus={() => setEditing("body")}
        onBlur={() => leave("body")}
        onChange={body => setDraft(d => ({ ...d, body }))}
        prompt={
          story && canPrompt
            ? {
                written: story.prompt.trim() !== "",
                onOpen: () => actions.openDialog(STORY_PROMPT_DIALOG.id, { story: story.id }),
              }
            : undefined
        }
      />
      {story ? <StoryProgress counts={laneCountsOf(tickets, project)} doneLane={project.doneLane} /> : null}
      {refused ? <Problem>{refused}</Problem> : null}
      <div className={styles.sideButtons}>
        {story ? <ActionButton onClick={onShowBoard}>{t("Show board")}</ActionButton> : <span />}
        {/* ビジターの窓では、終わらせる・再開・消すボタンを出さない */}
        {canRemove || !removing.hidden ? (
          <IconButton
            className={styles.removeButton}
            label={t("Remove the story")}
            disabled={story ? !canRemove : false}
            onClick={remove}
          >
            <TrashIcon size={20} />
          </IconButton>
        ) : null}
      </div>
    </aside>
  )
}

// 期限（枠の上の帯の、様子のラベルの左）: 名前の横のカレンダーのボタンで、ブラウザの日付の選びを開き、選んだ日を右に出す（日付の入力Formは見せない）
function DueField({ value, disabled, onPick }: { value: string; disabled: boolean; onPick: (due: string) => void }) {
  const t = useMessages(kit)
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={styles.due}>
      <span className={styles.dueName}>{t("Due date")}</span>
      <span className={styles.duePicker}>
        <IconButton
          small
          label={t("Pick the due date")}
          disabled={disabled}
          onClick={() => input.current?.showPicker()}
        >
          <CalendarIcon />
        </IconButton>
        <input
          ref={input}
          type="date"
          className={styles.dueInput}
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          disabled={disabled}
          onChange={e => onPick(e.target.value)}
        />
      </span>
      {value === "" ? null : (
        <span className={styles.dueDate} data-due>
          {value}
        </span>
      )}
    </div>
  )
}

// 枠の上の帯の右: 様子のラベルと、［終了させる］か［再開］
function StoryStateHead({
  project,
  story,
  tickets,
  canSwitch,
  switchHidden,
  check: done,
}: {
  project: Project
  story: Story
  tickets: readonly Ticket[]
  canSwitch: boolean
  switchHidden: boolean // 押せるかの答えが「出さない」（ビジターの窓）
  check: ReturnType<typeof useStoryRefusal>["check"] // 断られたら枠の中に出す
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const on = { record: story.id }
  const state = storyStateOf(story, tickets, project)
  return (
    <span className={styles.sideState}>
      <span className={styles.stateLabel} data-state={state}>
        {t(STATE_TEXT[state])}
      </span>
      {switchHidden ? null : story.closed ? (
        <ActionButton disabled={!canSwitch} onClick={() => done(actions.perform(STORY_REOPEN.id, {}, on))}>
          {t("Reopen")}
        </ActionButton>
      ) : finishable(story, tickets, project) ? (
        <ActionButton primary disabled={!canSwitch} onClick={() => done(actions.perform(STORY_CLOSE.id, {}, on))}>
          {t("Finish")}
        </ActionButton>
      ) : null}
    </span>
  )
}
