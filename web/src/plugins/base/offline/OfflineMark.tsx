// 常駐とつながらないときの札: 窓の上の中央に、切れたコンセントの印と「？」を出す（つながりがしばらく切れたままの間だけ。つながり直したら消す）。
// 「？」の文は、利用者の窓とビジターの窓で分ける（ビジターは変更を送らず、相手の matomezu を起動し直せない）
import { isVisitor } from "../../../core/actor"
import { useMessages } from "../../../ui/i18n"
import { useActor, useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { HelpButton } from "../utils/HelpButton"
import styles from "./OfflineMark.module.css"

const USER_HELP =
  "Your edits stay in this window and are sent when it connects. If you close this window, edits not sent yet are lost. Changes by AI do not arrive until it connects either. If it stays disconnected, start matomezu again."
const VISITOR_HELP = "Not connected to the other matomezu. It reads the latest contents again when it connects."

function UnpluggedIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true" className={styles.icon}>
      <path d="M8 3v5M16 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />
      <path d="M3 21L21 3" />
    </svg>
  )
}

export function OfflineMark() {
  const offline = useMatomezuState(s => s.offline)
  const visitor = isVisitor(useActor())
  const t = useMessages(kit)
  if (!offline) return null
  const title = t("Not connected to matomezu")
  return (
    <div className={styles.mark} role="status" aria-label={title} title={title}>
      <UnpluggedIcon />
      <HelpButton text={t(visitor ? VISITOR_HELP : USER_HELP)} label={title} />
    </div>
  )
}
