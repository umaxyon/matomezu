// ツアーの絵を描く物: 明るいスキンの絵 light と暗いスキンの絵 dark（どちらも絵の URL）のうち、画面のスキンの明暗に合う方を描く。alt は絵の代わりの文。
// 列挙 tour-picture の値を足したプラグインが、見た目の側で値に結ぶ（ui の enumValueIcons）。絵は縮めずに描く（吹き出しより広ければ吹き出しの幅に）
import { useSkinScheme } from "../../../ui/skins/scheme"
import styles from "./UsageTours.module.css"

export function TourPicture({ light, dark, alt }: { light: string; dark: string; alt: string }) {
  const scheme = useSkinScheme()
  return <img className={styles.picture} src={scheme === "dark" ? dark : light} alt={alt} />
}
