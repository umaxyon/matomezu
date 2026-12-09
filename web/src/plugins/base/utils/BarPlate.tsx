// バーの板: ボタンを横に並べる、枠と角丸と色つきの地の小さな板。文字のバー（RichBar）とスタンドに立つバー（StandBar）が使う。
// plate が false なら板を描かず並べるだけ（ほかのバーの中に入れるとき）
import type { ComponentProps } from "react"
import styles from "./BarPlate.module.css"

export function BarPlate({ plate = true, className, ...rest }: ComponentProps<"div"> & { plate?: boolean }) {
  const classes = [styles.row, plate ? styles.plate : "", className ?? ""].filter(Boolean).join(" ")
  return <div className={classes} {...rest} />
}
