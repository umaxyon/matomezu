// ページのタイプのアイコン: タイプが名乗る物（ui 台帳の pageTypeIcons）、名乗らなければ通常のファイルの絵
import type { ReactNode } from "react"
import { FileIcon } from "./FileIcon"

export const pageTypeIconOf = (ui: { pageTypeIcons: ReadonlyMap<string, ReactNode> }, type: string): ReactNode =>
  ui.pageTypeIcons.get(type) ?? <FileIcon />
