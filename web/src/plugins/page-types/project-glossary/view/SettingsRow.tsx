// プロジェクトの設定の全般のタブの、用語集の On/Off の行「プロジェクト用語集を使う」と、On で起きる事の注記（taskboard のスロット project-settings-general に置く）。
// プロジェクト情報のブックに見える用語集のページが在れば On。切り替えるとすぐ書く（設定のダイアログのキャンセルでは戻らない）。切り替えられなければ押せない。
// Off は用語集を空にして（glossary-clear）隠す（glossary-switch）のを同じアクションバルクで行う。用語か使わない言葉が在れば、その前に上に重ねたモーダルで確かめ、
// そこからエクスポートもできる（エクスポートでは閉じない）
import { useState } from "react"
import { useActions, useAllowedOn, useMessages } from "../../../../plugin-api/ui"
import { Confirm, Field, Switch } from "../../../base/ui"
import { GLOSSARY_CLEAR, GLOSSARY_SWITCH } from "../actions"
import { bannedOf, termsOf } from "../glossary"
import { kit } from "../kit"
import styles from "./GlossaryView.module.css"
import { useExportGlossary, useGlossaryPageOf } from "./use-glossary"

export function SettingsRow({ project }: { project: string }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const { page } = useGlossaryPageOf(project)
  const on = page !== undefined
  const state = on ? "off" : "on"
  const switchable = useAllowedOn(GLOSSARY_SWITCH.id, { project, state }).ok
  const clearable = useAllowedOn(GLOSSARY_CLEAR.id, { project }).ok
  const allowed = switchable && (!on || clearable)
  const exportGlossary = useExportGlossary(project, page)
  const [confirming, setConfirming] = useState(false)
  // await を挟まずに続けて行うので、同じアクションバルクに入る（どちらかが断られれば、どちらも残らない）
  const turnOff = () => {
    perform(GLOSSARY_CLEAR.id, { project })
    perform(GLOSSARY_SWITCH.id, { project, state: "off" })
  }
  const change = () => {
    if (!on) perform(GLOSSARY_SWITCH.id, { project, state: "on" })
    else if (termsOf(page ?? {}).length > 0 || bannedOf(page ?? {}).length > 0) setConfirming(true)
    else turnOff()
  }
  return (
    <Field label={t("Use the project glossary")}>
      {id => (
        <>
          <Switch id={id} label={t("Use the project glossary")} checked={on} disabled={!allowed} onChange={change} />
          <p className={styles.note}>{t("AI proposes new terms")}</p>
          {confirming && (
            <Confirm
              message={t("Turn the project glossary off?")}
              detail={[t("Turning off deletes the glossary")]}
              ok={t("Turn off")}
              cancel={t("Cancel")}
              others={[{ label: t("Export the glossary"), onClick: exportGlossary }]}
              width={480}
              onOk={() => {
                setConfirming(false)
                turnOff()
              }}
              onCancel={() => setConfirming(false)}
            />
          )}
        </>
      )}
    </Field>
  )
}
