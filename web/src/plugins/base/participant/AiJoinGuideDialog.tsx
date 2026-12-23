// AI を参加させる手順のダイアログ: AI のプログラムをタブで選び、部品を入れるコマンド・開くコマンド（決まった開き方がある物だけ）・AI に頼む言葉・画面で受け入れることを順に見せる。
// 並びとコマンドは常駐が渡す（端末の短い使い方と同じ表）。開いている間に新しい参加要求が届いたら閉じる（要求のしおりは後ろにあり、開いたままでは押せない）
import { useEffect, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { ScreenRegion } from "../stand/ScreenRegion"
import { SideTabs } from "../utils/SideTabs"
import { CopyButton } from "../window-io/CopyButton"
import styles from "./AiJoinGuideDialog.module.css"
import { useParticipants } from "./hooks"

export function AiJoinGuideDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const programs = useMatomezuState(s => s.aiPrograms)
  const [selected, setSelected] = useState("")
  const shown = programs.find(p => p.id === selected) ?? programs[0]
  const requested = useParticipants().filter(p => p.state === "requested")
  const [before] = useState(() => new Set(requested.map(p => p.id)))
  const arrived = requested.some(p => !before.has(p.id))
  useEffect(() => {
    if (arrived) onClose()
  }, [arrived, onClose])
  return (
    <Dialog
      title={t("Add an AI")}
      width={520}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      {shown ? (
        <SideTabs tabs={programs} selected={shown.id} onSelect={setSelected} place="top">
          {/* 画面区画の名前は AI のプログラムの id から（データに残るので変えない） */}
          <ScreenRegion name={kit.name(`ai-join-guide-tab-${shown.id}`)}>
            <ol className={styles.steps}>
              <li>
                {t("In the terminal where you installed matomezu, run this command")}
                <CopyLine text={shown.command} />
                {shown.asksHookTrust ? (
                  <p className={styles.note}>
                    {t("If {name} asks you to trust hooks in the first conversation, allow it", { name: shown.title })}
                  </p>
                ) : null}
              </li>
              {shown.open?.here ? (
                <li>
                  {t("In a terminal in the folder you work in, open {name} with this command", { name: shown.title })}
                  <CopyLine text={shown.open.command} />
                </li>
              ) : null}
              <li>
                {shown.open?.here
                  ? t("Ask the {name} you opened this", { name: shown.title })
                  : t("Open a new session in the AI program and ask it this")}
                {shown.open && !shown.open.here ? (
                  <p className={styles.note}>
                    {t("Open {name} in WSL with {command}", { name: shown.title, command: shown.open.command })}
                  </p>
                ) : null}
                <CopyLine text={t("Join matomezu")} />
              </li>
              <li>{t("Accept the join request that arrives on this screen")}</li>
            </ol>
          </ScreenRegion>
        </SideTabs>
      ) : null}
    </Dialog>
  )
}

function CopyLine({ text }: { text: string }) {
  return (
    <div className={styles.line}>
      <code className={styles.code}>{text}</code>
      <CopyButton text={text} />
    </div>
  )
}
