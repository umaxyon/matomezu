// ツリーの根の編集のダイアログ（RootEditDialog.tsx）に、base の PagePaneHost で描くペイン: 根のキャプション・本文・本文を紙に描くか（ページのフィールド root）。
// 変えたらすぐ、変えた物だけをアクション page-update の fields.root に書く（キャプションは Enter か焦点が外れたとき、本文は本文の入力Formから焦点が外れたときとダイアログを閉じるとき）。
// 木が紙に入らないなどで断られたら、キャプションと本文は打った文字を残して理由を下に出し、本文を描くかは、切り替えたら書けないなら押せなくして理由を下に出す（ほかの断りはトーストで知らせる）。disabled なら本文も書けなくする。
// 書くまでの本文は書きかけ置き場に預ける（窓を読み直しても戻る）
import { useId, useState } from "react"
import {
  NO_REFUSAL,
  type PageSettingsPaneProps,
  useHoldUnfinished,
  useMessages,
  usePerform,
} from "../../../plugin-api/ui"
import { BODY_MAX } from "../../base"
import {
  CommitTextField,
  fillClass,
  Line,
  Problem,
  RichBody,
  Switch,
  useOnUnmount,
  useRefusalText,
  useToastRefused,
} from "../../base/ui"
import { kit } from "./kit"
import { treeRootOf } from "./node"
import { PAGE_UPDATE } from "./write"

export function TreeRootFields({ page, disabled, refused }: PageSettingsPaneProps) {
  const t = useMessages(kit)
  const bodyId = useId()
  const perform = usePerform()
  const toastRefused = useToastRefused()
  const refusalText = useRefusalText()
  const root = treeRootOf(page)
  const saved = root?.body ?? ""
  const [body, setBody] = useState<string | null>(null) // 打っている本文（打っていなければ null）
  const [bodyRefused, setBodyRefused] = useState<string | typeof NO_REFUSAL>(NO_REFUSAL)
  const held = useHoldUnfinished(kit, { on: { page: page.id }, form: "root-body" }, saved, body ?? saved, setBody)
  // 根に patch を書く
  const write = (patch: { caption?: string; body?: string | null; showBody?: boolean }) =>
    perform(PAGE_UPDATE, { fields: { root: patch } }, { page: page.id })
  // 本文を書く（閉じるときに断られたら、理由をトーストで知らせる）
  const commitBody = (closing: boolean) => {
    if (body === null) return
    const done = body === saved ? { ok: true } : write({ body: body === "" ? null : body })
    if (closing) {
      toastRefused(done)
      return
    }
    const why = refusalText(done)
    setBodyRefused(why)
    if (why !== NO_REFUSAL) return
    held()
    setBody(null)
  }
  useOnUnmount(() => commitBody(true))
  if (!root) return null
  const showBodyRefused = refused({ root: { showBody: root.showBody !== true } }) // 本文を描くかを切り替えたら書けないか
  return (
    <>
      <CommitTextField label={t("Caption row")} value={root.caption} line onCommit={caption => write({ caption })} />
      <Line label={t("Body row")}>
        <div className={fillClass}>
          <RichBody
            id={bodyId}
            label={t("Body row")}
            rows={4}
            maxLength={BODY_MAX}
            value={body ?? saved}
            onChange={setBody}
            onBlur={() => commitBody(false)}
            disabled={disabled}
          />
        </div>
      </Line>
      {bodyRefused !== NO_REFUSAL && <Problem>{bodyRefused}</Problem>}
      <Line label={t("Draw on paper row")}>
        <Switch
          label={t("Draw on paper row")}
          checked={root.showBody === true}
          disabled={showBodyRefused !== NO_REFUSAL}
          onChange={showBody => toastRefused(write({ showBody }))}
        />
      </Line>
      {showBodyRefused !== NO_REFUSAL && <Problem>{showBodyRefused}</Problem>}
    </>
  )
}
