// 注意書きの編集のダイアログ: 種類（色なしか文字の色）・題・本文（装飾できる）を決め、開いた側が渡した書き方（ShapeEditArgs の update）で書く。
// 種類の文字の色は、台帳の文字の色（base とプラグインが足した物）を並べる。紙に収まらないなど断られたら、閉じずに理由を出す
import { useId, useState } from "react"
import type { MessageKey, ShapeEditArgs } from "../../../plugin-api"
import { NO_ITEM, WRITTEN } from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useItem, useMessages } from "../../../plugin-api/ui"
import { BODY_MAX, textColorId, textColorRef } from "../../base"
import { ActionButton, controlClass, Dialog, Field, Form, Problem, RichBody, RichLineInput } from "../../base/ui"
import { kit } from "./kit"
import { NOTICE, type NoticeProps } from "./notice"

// 種類の「色なし」の選択肢の値
const PLAIN = ""

export function EditNoticeDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const placed = useItem(args.page, args.item, NOTICE.id)
  const start: NoticeProps | undefined = placed === NO_ITEM ? undefined : placed.props
  return start ? <Editor args={args} start={start} onClose={onClose} /> : null
}

function Editor({ args, start, onClose }: { args: ShapeEditArgs; start: NoticeProps; onClose: () => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const form = useId()
  const [value, setValue] = useState(start)
  const [refused, setRefused] = useState<MessageKey | null>(null)
  const colors = [...catalog.textColors.values()]
  return (
    <Dialog
      title={t("Edit notice")}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary>
            {t("OK")}
          </ActionButton>
        </>
      }
    >
      <Form
        id={form}
        ready
        onSubmit={() => {
          // 色なしに戻したら、文字の色の項目を消す
          const no = args.update({ ...value, textColor: value.textColor ?? null })
          if (no === WRITTEN) onClose()
          else setRefused(no)
        }}
      >
        <Field label={t("Kind")}>
          {id => (
            <select
              id={id}
              className={controlClass}
              value={value.textColor === undefined ? PLAIN : textColorId(value.textColor)}
              onChange={e => {
                const { textColor: _, ...rest } = value
                setValue(e.target.value === PLAIN ? rest : { ...rest, textColor: textColorRef(e.target.value) })
              }}
            >
              <option value={PLAIN}>{t("No color")}</option>
              {colors.map(c => (
                <option key={c.id} value={c.id}>
                  {t(c.title)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t("Title")}>
          {id => (
            <RichLineInput
              id={id}
              label={t("Title")}
              value={value.caption}
              onChange={caption => setValue({ ...value, caption })}
            />
          )}
        </Field>
        <Field label={t("Body")}>
          {id => (
            <RichBody
              id={id}
              label={t("Body")}
              rows={4}
              maxLength={BODY_MAX}
              value={value.body}
              onChange={body => setValue({ ...value, body })}
            />
          )}
        </Field>
        {refused && <Problem>{t(refused)}</Problem>}
      </Form>
    </Dialog>
  )
}
