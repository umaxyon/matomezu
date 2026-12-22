// サービスアイコンの絵 1 つを、一辺 side の四角の中に、縦横の比を保って描く。暗い所では、値に暗い紙用の絵があればそれを描く
import { useMessages } from "../../../ui/i18n"
import { PluginImage } from "../assets/PluginImage"
import { usePageDark } from "../book-look/use-dark-scheme"
import { kit } from "../kit"
import styles from "./ServiceIconView.module.css"
import { NO_SERVICE_ICON, type ServiceIcon } from "./service-icon"

interface ServiceIconViewProps {
  icon: ServiceIcon | typeof NO_SERVICE_ICON
  side: number
}

// 紙の上の絵（ページの明暗で描く）
export function ServiceIconView(props: ServiceIconViewProps) {
  return <ServiceIconPicture {...props} dark={usePageDark()} />
}

// 明暗を渡して描く絵（ダイアログの中など）
export function ServiceIconPicture({ icon, side, dark }: ServiceIconViewProps & { dark: boolean }) {
  const t = useMessages(kit)
  const box = { width: side, height: side }
  const missing = (
    <span className={styles.missing} style={box} data-icon-missing="">
      {t("No icon")}
    </span>
  )
  if (icon === NO_SERVICE_ICON) return missing
  return (
    <span className={styles.icon} style={box}>
      <PluginImage
        plugin={icon.plugin}
        file={(dark && icon.darkFile) || icon.file}
        missing={missing}
        className={styles.image}
      />
    </span>
  )
}
