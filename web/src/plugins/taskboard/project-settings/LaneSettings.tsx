// プロジェクト設定の「レーン」: 上に「未分類を表示する」と「件数を表示する」（レーンのタイトル帯にチケットの数を出す）のスイッチ、左にレーンの一覧（つまみ・名前、「レーン追加」、つまみのドラッグで並べ替え）、右に選んだレーンの「レーンプロンプト」。
// プロンプトの上に「完了レーンにする」のスイッチ（名前のあるレーンだけ）。ほかのレーンが完了のレーンなら、入れる前に確かめる。切ると完了のレーンは無し。
// その下に「作業中レーンにする」のスイッチ（これもプロジェクトに 1 つまでで、確かめ方も同じ）。同じレーンを完了と作業中の両方にはできず、片方が入っている間はもう片方を押せない。
// 未分類の行は、スイッチが入っている間だけ並びに出る（「未分類」の字とつまみ。プロンプトは書けない）。切っても並びの位置は残る。
// 名前の入力Formを離れたとき、空か、ほかのレーンと重なっていれば片付ける（rows.ts）
import { useId, useState } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { Confirm, EmojiText, Grip, Switch, useGripDrag, useRowSlide } from "../../base/ui"
import { kit } from "../kit"
import { LANE_NAME_MAX, NO_LANE } from "../project"
import { LaneCardSizeChoices } from "./CardSizeChoices"
import settings from "./ProjectSettingsDialog.module.css"
import { PromptSplit, RowNameField, rowProps } from "./PromptSplit"
import styles from "./PromptSplit.module.css"
import { type LaneRow, roleChoices, roleElsewhereOf, sizedAsDone } from "./rows"
import type { EditableRows } from "./useEditableRows"

export function LaneSettings({
  lanes,
  repeated,
  hides,
  done,
  onDone,
  working,
  onWorking,
  doneBlocked,
  count,
  onCount,
  preset,
}: {
  lanes: EditableRows<LaneRow>
  repeated: ReadonlySet<string>
  hides: boolean // 保存すると、消したレーンのチケットがボードに出なくなる
  done: string // 完了のレーンに選んだ行の鍵（無ければ none）
  onDone: (key: string) => void
  working: string // 作業中のレーンに選んだ行の鍵（無ければ none）
  onWorking: (key: string) => void
  doneBlocked: boolean // 完了のレーンを変えようとしていて、前か後の完了のレーンにチケットがある（保存できない）
  count: boolean // レーンのタイトル帯にチケットの数を出す
  onCount: (on: boolean) => void
  preset?: string | undefined // 行を押すまで選んでおく行の鍵（使い方のツアーが見せる行）
}) {
  const t = useMessages(kit)
  const { rows, change, add, leave, move, nameRef } = lanes
  const [picked, setSelected] = useState<string | null>(null)
  const selected = picked ?? preset ?? null
  const unsorted = rows.find(r => r.kind === "unsorted")
  const shown = unsorted?.kind === "unsorted" && unsorted.shown
  const visible = rows.filter(r => r.kind === "lane" || shown)
  const { register, snapshot } = useRowSlide(
    visible.map(r => r.key),
    { from: "snapshot" },
  )
  const { dragRowProps, gripProps, ghost, markClass } = useGripDrag(
    (dragging, over) => {
      snapshot()
      move(dragging, over)
    },
    visible.map(r => r.key),
    key => {
      const row = visible.find(r => r.key === key)
      return row?.kind === "lane" ? <EmojiText text={row.name} /> : t("Unsorted")
    },
  )
  const chosen = rows.find(r => r.key === selected)
  const switchId = useId()
  const countId = useId()
  const doneId = useId()
  const workingId = useId()
  // 完了のレーンか作業中のレーンにしようとして、確かめている役・行の鍵と、今そのレーンの名前
  const [asking, setAsking] = useState<{ role: "done" | "working"; key: string; now: string } | null>(null)
  const roleChoice = roleChoices(rows).find(r => r.key === chosen?.key)
  // 完了のレーンにする（その行のチケットサイズを small にする）
  const makeDone = (key: string) => {
    onDone(key)
    lanes.apply(list => sizedAsDone(list, key) as LaneRow[])
  }
  const roles = {
    done: { now: done, set: onDone, make: makeDone },
    working: { now: working, set: onWorking, make: onWorking },
  }
  const toggleRole = (role: "done" | "working", key: string, on: boolean) => {
    if (!on) return roles[role].set(NO_LANE)
    const now = roleElsewhereOf(rows, roles[role].now, key)
    if (now === null) roles[role].make(key)
    else setAsking({ role, key, now })
  }
  return (
    <>
      <div className={settings.switchRow}>
        <Switch
          id={switchId}
          label={t("Show unsorted")}
          checked={shown}
          onChange={on => unsorted && change(unsorted.key, { shown: on })}
        />
        <label htmlFor={switchId}>{t("Show unsorted")}</label>
      </div>
      <div className={settings.switchRow}>
        <Switch id={countId} label={t("Show ticket counts")} checked={count} onChange={onCount} />
        <label htmlFor={countId}>{t("Show ticket counts")}</label>
      </div>
      <PromptSplit
        region={kit.name("project-settings-lane-rows")}
        notes={[
          ...(repeated.size > 0 ? [t("The names repeat")] : []),
          ...(hides ? [t("Tickets moved to unsorted are not shown on the board")] : []),
          ...(doneBlocked ? [t("The done lane has tickets: move them to another lane first")] : []),
        ]}
        addLabel={t("Add a lane")}
        onAdd={() => setSelected(add())}
        promptTitle={t("Lane prompt")}
        promptHelp={t("What the lane prompt does")}
        promptHead={
          chosen?.kind === "lane" ? (
            <div className={settings.promptHeadRows}>
              {roleChoice ? (
                <div className={settings.switchRow}>
                  <Switch
                    id={doneId}
                    label={t("Make it the done lane")}
                    checked={done === roleChoice.key}
                    disabled={working === roleChoice.key}
                    onChange={on => toggleRole("done", roleChoice.key, on)}
                  />
                  <label htmlFor={doneId}>{t("Make it the done lane")}</label>
                </div>
              ) : null}
              {roleChoice ? (
                <div className={settings.switchRow}>
                  <Switch
                    id={workingId}
                    label={t("Make it the working lane")}
                    checked={working === roleChoice.key}
                    disabled={done === roleChoice.key}
                    onChange={on => toggleRole("working", roleChoice.key, on)}
                  />
                  <label htmlFor={workingId}>{t("Make it the working lane")}</label>
                </div>
              ) : null}
              <div className={settings.switchRow}>
                <span>{t("Ticket size")}</span>
                <LaneCardSizeChoices value={chosen.cardSize} onChange={cardSize => change(chosen.key, { cardSize })} />
              </div>
            </div>
          ) : null
        }
        prompt={chosen?.kind === "lane" ? chosen.prompt : undefined}
        onPromptChange={prompt => chosen && change(chosen.key, { prompt })}
      >
        {visible.map(lane => (
          <div
            key={lane.key}
            ref={register(lane.key)}
            {...rowProps(lane.key, selected, setSelected, markClass)}
            {...dragRowProps(lane.key)}
          >
            <Grip {...gripProps(lane.key)} />
            {lane.kind === "lane" ? (
              <RowNameField
                label={t("Lane name")}
                editLabel={t("Edit the name")}
                value={lane.name}
                max={LANE_NAME_MAX}
                repeated={repeated.has(lane.key)}
                inputRef={nameRef(lane.key)}
                onFocus={() => setSelected(lane.key)}
                onChange={name => change(lane.key, { name })}
                onLeave={() => leave(lane.key)}
              />
            ) : (
              <span className={styles.label}>{t("Unsorted")}</span>
            )}
          </div>
        ))}
      </PromptSplit>
      {ghost}
      {asking ? (
        <Confirm
          message={
            asking.role === "done"
              ? t("{name} is the done lane now. Change it?", { name: asking.now })
              : t("{name} is the working lane now. Change it?", { name: asking.now })
          }
          ok={t("Change it")}
          cancel={t("Keep it")}
          onOk={() => {
            roles[asking.role].make(asking.key)
            setAsking(null)
          }}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </>
  )
}
