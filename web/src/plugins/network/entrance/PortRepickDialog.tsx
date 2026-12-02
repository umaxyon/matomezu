// 別のポートにするかの確かめ: 変えると効かなくなる物と、キャンセル・別のポートにする。入口 entrance は、ホストどうしの入口（hosts）か LAN の画面の入口（lan）。
// 覚えたポートがこのホストで使われているときと、WSLプロキシの待つ Windows で使われているとき（WSLプロキシもその番号で待ち直す）に開く。
// 設定のダイアログから開くので（ダイアログは 1 つだけ）、どちらで閉じても設定の「ネットワーク」に戻る。入口がもう使われていない様子なら、すぐ戻る
import { useEffect, useState } from "react"
import { type DialogProps, useMessages } from "../../../plugin-api/ui"
import {
  ActionButton,
  Dialog,
  type HostEntrance,
  NO_HOST_STATUS,
  NO_PORT,
  useAskHosts,
  useHostStatus,
  useOpenSettings,
} from "../../base/ui"
import { kit } from "../kit"
import styles from "./NetworkCategory.module.css"

type RepickedEntrance = "hosts" | "lan"

// 入口ごとの、ポートの様子（ポートが使われているか・覚えたポート）
const portOf = (status: HostEntrance, entrance: RepickedEntrance) => {
  const s = entrance === "hosts" ? status : status.lan
  return { taken: s.failed === "port-in-use" || s.wslProxy === "port-in-use", port: s.port === NO_PORT ? "" : s.port }
}

export function PortRepickDialog({ args }: DialogProps<{ entrance: RepickedEntrance }>) {
  const t = useMessages(kit)
  const status = useHostStatus()
  const ask = useAskHosts()
  const back = useOpenSettings(kit.name("settings"))
  const [failed, setFailed] = useState(false)
  const { taken, port } = status === NO_HOST_STATUS ? { taken: false, port: "" } : portOf(status, args.entrance)
  useEffect(() => {
    if (!taken) back()
  }, [taken, back])
  if (!taken) return null
  const hosts = args.entrance === "hosts"
  const repick = () =>
    void ask({ kind: hosts ? "repick-port" : "repick-screen-port" }).then(
      () => back(),
      () => setFailed(true),
    )
  return (
    <Dialog title={t("Use another port")} width={460} onClose={back}>
      <p className={styles.confirm}>{t("Port {port} is used by another program", { port })}</p>
      <p className={styles.confirmNote}>
        {hosts
          ? t("With another port, firewall rules for port {port} and addresses typed in on other hosts stop working", {
              port,
            })
          : t("With another port, the screen address opened on other machines stops working")}
      </p>
      {failed && (
        <p className={styles.confirmNote}>
          {hosts
            ? t("Could not open the entrance for other hosts")
            : t("Could not open the entrance for browsers on other machines")}
        </p>
      )}
      <div className={styles.buttons}>
        <ActionButton onClick={back}>{t("Cancel")}</ActionButton>
        <ActionButton onClick={repick}>{t("Use another port")}</ActionButton>
      </div>
    </Dialog>
  )
}
