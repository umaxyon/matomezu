// 設定のダイアログのページのタブに、ツリーが足す根の項目: 根のキャプション・本文・本文を紙に描くか（ページのフィールド root）。
// 変えたらすぐ、変えた物だけをアクション page-update の fields.root に書く（キャプションは Enter か焦点が外れたとき、本文は本文の入力Formから焦点が外れたときとダイアログを閉じるとき）。
// 木が紙に入らないなどで断られたら、キャプションは打った文字を残して理由を下に出し、ほかはトーストで知らせる
import { useEffect, useRef, useState } from "react"
import {
  NO_REFUSAL,
  type PageSettingsPaneProps,
  useActions,
  useMessages,
  usePerform,
  useT,
} from "../../../plugin-api/ui"
import { BODY_MAX } from "../../base"
import { CommitTextField, Field, RichBody, rowClass, Switch, useRefusalMessage } from "../../base/ui"
import { kit } from "./kit"
import { treeRootOf } from "./node"
import { PAGE_UPDATE } from "./write"

export function TreeRootSettings({ page }: PageSettingsPaneProps) {
  const t = useMessages(kit)
  const perform = usePerform()
  const { showToast } = useActions()
  const translate = useT()
  const refusal = useRefusalMessage()
  const root = treeRootOf(page)
  const saved = root?.body ?? ""
  const [body, setBody] = useState<string | null>(null) // 打っている本文（打っていなければ null）
  // 根に patch を書く（断られたら理由の文言を返す）
  const write = (patch: { caption?: string; body?: string | null; showBody?: boolean }) => {
    const done = perform(PAGE_UPDATE, { fields: { root: patch } }, { page: page.id })
    return done.ok ? NO_REFUSAL : refusal(done)
  }
  const toastIfRefused = (why: ReturnType<typeof write>) => {
    if (why !== NO_REFUSAL) showToast({ kind: "warn", message: why })
  }
  const commitBody = () => {
    if (body === null) return
    setBody(null)
    if (body !== saved) toastIfRefused(write({ body: body === "" ? null : body }))
  }
  // 閉じるときに打ちかけの本文を書く
  const latest = useRef(commitBody)
  latest.current = commitBody
  useEffect(() => () => latest.current(), [])
  if (!root) return null
  return (
    <>
      <CommitTextField
        label={t("Root caption")}
        value={root.caption}
        onCommit={caption => {
          const why = write({ caption })
          return why === NO_REFUSAL ? why : translate(why)
        }}
      />
      <Field label={t("Root body")}>
        {fid => (
          <RichBody
            id={fid}
            label={t("Root body")}
            rows={4}
            maxLength={BODY_MAX}
            value={body ?? saved}
            onChange={setBody}
            onBlur={commitBody}
          />
        )}
      </Field>
      <div className={rowClass}>
        <span>{t("Show the body on the paper")}</span>
        <Switch
          label={t("Show the body on the paper")}
          checked={root.showBody === true}
          onChange={showBody => toastIfRefused(write({ showBody }))}
        />
      </div>
    </>
  )
}
