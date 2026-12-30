// 処理中の表示（ウィジェット busy-host）: 行った事の結果がまだ画面に出ていない間（store の busy）、窓を薄く覆って回る輪を出す。
// 覆いは透明で置き、しばらくたってから CSS の遅れで現れる（短い操作では見えず、計算で画面が固まっている間でも現れる）。
// 開いているダイアログも覆うよう、ブラウザのいちばん上の層（popover）に出す。押す・書くのは妨げない。常駐とのつながりが切れたままの間は、いつ終わるか分からないので出さない（切れた知らせは別に出る）
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { Spinner } from "../utils/Spinner"
import styles from "./BusyHost.module.css"

// popover を持たないブラウザでは、窓の上にそのまま重ねる
const toTopLayer = (el: HTMLElement | null) => el?.showPopover?.()

export function BusyHost() {
  const shown = useMatomezuState(s => s.busy && !s.offline)
  const t = useMessages(kit)
  if (!shown) return null
  return (
    <div className={styles.veil} popover="manual" ref={toTopLayer}>
      <Spinner label={t("Processing")} />
    </div>
  )
}
