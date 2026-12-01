// 郵便の行き先がレコードのときの、行き先のボタン（「種類の題「名前」へ」。例: チケット「M-0034 …」へ）。押すと、その種類のレコードの開き方で開く
// （開き方を選ばせるなら、押した所の下に吹き出しで出す）。開いたら行き先を見たと残す（選ばせたときは、見えているスクリーンが見せたときに見張りが残す）。
// その種類の開き方が置かれていなければ、何も描かない
import { useCallback, useState } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useActions, useCoreCatalog } from "../../../ui/view-hooks"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { openerOrigin } from "../record-open/hooks"
import { NO_RECORD_PARENT, type RecordOpener, type RecordRef, useRecordOpener } from "../record-open/ui"
import { EmojiText } from "../text/EmojiText"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import { MAIL_VISITED } from "./actions"
import type { Mail, RecordPlace } from "./mail"

export function RecordPlaceButton(props: { mail: Mail; to: RecordPlace; primary: boolean; onOpened?: () => void }) {
  const opener = useRecordOpener(props.to.kind)
  if (!opener) return null
  // 種類の開き方のフックが投げたら、ボタンを出さない
  return (
    <PluginViewBoundary origin={openerOrigin(props.to.kind)} fallback={null}>
      <Button {...props} opener={opener} />
    </PluginViewBoundary>
  )
}

function Button({
  mail,
  to,
  primary,
  onOpened,
  opener,
}: {
  mail: Mail
  to: RecordPlace
  primary: boolean
  onOpened?: () => void
  opener: RecordOpener
}) {
  const t = useMessages(kit)
  const tt = useT()
  const kind = useCoreCatalog().subjects.get(to.kind)
  const { perform } = useActions()
  const open = opener.useOpen()
  const labelOf = opener.useLabel?.()
  const ref: RecordRef = { kind: to.kind, id: to.id, of: NO_RECORD_PARENT }
  const name = labelOf?.(ref)
  const [asked, setAsked] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setAsked(null), [])
  return (
    <>
      <ActionButton
        primary={primary}
        onClick={e => {
          const opened = open(ref)
          if (opened !== "opened") {
            setAsked({
              choices: opened,
              at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY },
            })
            return
          }
          if (!mail.visitedAt) perform(MAIL_VISITED.id, {}, { record: mail.id })
          onOpened?.()
        }}
      >
        <EmojiText
          text={name === undefined ? t("Open") : t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name })}
        />
      </ActionButton>
      {asked ? <ChoiceBubble at={asked.at} choices={asked.choices} onClose={close} /> : null}
    </>
  )
}
