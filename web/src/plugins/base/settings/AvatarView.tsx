// アバターの絵: asset（アセットの id か NO_AVATAR。自分のアバターは useAvatar、ペアリングしたホストのアバターは usePairedHosts が答える）の画像を丸く描く。
// 無いか、読む URL が無い（ホストの無い窓）か、読めなければ、人の絵（線画）。大きさは size（px）
import { useState } from "react"
import { NO_ASSET_URL } from "../../../core/assets"
import { useAssetUrl } from "../assets/hooks"
import { LineIcon } from "../utils/icon"
import styles from "./AvatarView.module.css"
import { NO_AVATAR } from "./user-settings"

export function AvatarView({ asset: id, size = 32 }: { asset: string | typeof NO_AVATAR; size?: number }) {
  const url = useAssetUrl()
  const [broken, setBroken] = useState<string | typeof NO_AVATAR>(NO_AVATAR) // 読めなかったアセットの id
  const src = id === NO_AVATAR ? NO_ASSET_URL : url(id)
  if (id === NO_AVATAR || src === NO_ASSET_URL || broken === id) return <PersonIcon size={size} />
  return (
    <img
      className={styles.avatar}
      src={src}
      width={size}
      height={size}
      alt=""
      draggable={false}
      onError={() => setBroken(id)}
    />
  )
}

// 人の絵（丸の中に頭と肩）
const PersonIcon = ({ size }: { size: number }) => (
  <LineIcon size={size} stroke={1.5}>
    <circle cx="12" cy="12" r="10.5" />
    <circle cx="12" cy="9.5" r="3.4" />
    <path d="M5.8 19.2c1.2-3.2 3.6-4.7 6.2-4.7s5 1.5 6.2 4.7" />
  </LineIcon>
)
