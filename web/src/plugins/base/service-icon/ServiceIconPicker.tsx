// サービスアイコンを選ぶ所: 名前で探す入力Form と、分類ごとの絵の格子
import { useMemo, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { useSkinScheme } from "../../../ui/skins/scheme"
import { useCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useScreenRegionRef } from "../stand/anchor-context"
import { TextField } from "../text/TextField"
import styles from "./ServiceIconPicker.module.css"
import { ServiceIconPicture } from "./ServiceIconView"
import {
  foundServiceIcons,
  type NO_SERVICE_ICON,
  SERVICE_ICON_GROUPS,
  type ServiceIcon,
  serviceIconsOf,
} from "./service-icon"

const SIDE = 36

export function ServiceIconPicker({
  value,
  onPick,
}: {
  value: string | typeof NO_SERVICE_ICON // 選んでいる絵の id
  onPick: (icon: ServiceIcon) => void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const dark = useSkinScheme() === "dark"
  const [search, setSearch] = useState("")
  const icons = useMemo(() => serviceIconsOf(catalog), [catalog])
  const sections = useMemo(() => foundServiceIcons(icons, search), [icons, search])
  return (
    <div className={styles.picker}>
      <TextField
        type="search"
        assists={false}
        className={styles.search}
        placeholder={t("Find an icon by name")}
        aria-label={t("Find an icon by name")}
        value={search}
        onChange={e => setSearch(e.target.value)}
      />
      <div ref={useScreenRegionRef(kit.name("service-icons"))} className={styles.list}>
        {sections.length === 0 && <p className={styles.none}>{t("No icons found")}</p>}
        {sections.map(s => (
          <fieldset key={s.group} className={styles.section}>
            <legend>{t(SERVICE_ICON_GROUPS[s.group])}</legend>
            <div className={styles.grid}>
              {s.icons.map(i => (
                <button
                  key={i.id}
                  type="button"
                  className={styles.cell}
                  title={i.fullName}
                  aria-pressed={i.id === value}
                  onClick={() => onPick(i)}
                >
                  <ServiceIconPicture icon={i} side={SIDE} dark={dark} />
                  <span>{i.name}</span>
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </div>
  )
}
