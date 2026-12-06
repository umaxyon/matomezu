// メニューの行に添えるコマンドのアイコンの共通の絵 MENU_ICONS: 物のメニューの型（編集・設定 | 切り取り・コピー・貼り付け・複製 | 重なり順 | 削除）の行と、
// 物のメニューによく出る行の絵。コマンドの持ち主のプラグインが、自分のコマンドに当てる（commandIcons）
import { GEAR_ICON } from "./gear-icon"
import { icon } from "./icon"

export const MENU_ICONS = {
  // 設定（ダイアログを開く）
  settings: GEAR_ICON,
  // 書く・名前を変える・行を直す
  edit: icon(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />),
  cut: icon(
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </>,
  ),
  copy: icon(
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4V4h11v1" />
    </>,
  ),
  paste: icon(
    <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </>,
  ),
  duplicate: icon(
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M4 16V4h12M14 11v6M11 14h6" />
    </>,
  ),
  // スクラップ（ページの一部を切り抜く）: 角の切り取り線
  scrap: icon(<path d="M6 2v16h16M2 6h16v16" />),
  delete: icon(<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />),
  // 重なり順: 最前面へ・1 つ前へ・1 つ後ろへ・最背面へ
  toFront: icon(
    <>
      <rect x="8" y="8" width="12" height="12" rx="1" />
      <path d="M4 16V4h12" strokeDasharray="2 2" />
    </>,
  ),
  forward: icon(<path d="M12 19V5M6 11l6-6 6 6" />),
  backward: icon(<path d="M12 5v14M6 13l6 6 6-6" />),
  toBack: icon(
    <>
      <rect x="4" y="4" width="12" height="12" rx="1" />
      <path d="M20 8v12H8" strokeDasharray="2 2" />
    </>,
  ),
  color: icon(<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />),
  size: icon(<path d="M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7" />),
  sortAsc: icon(<path d="M7 4v16M3 8l4-4 4 4M14 8h7M14 13h5M14 18h3" />),
  sortDesc: icon(<path d="M7 20V4M3 16l4 4 4-4M14 6h3M14 11h5M14 16h7" />),
  // 開く・分割で開く
  open: icon(<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />),
  openSplit: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </>,
  ),
  // 作る（新しいブック・フォルダ・ページ・行）
  add: icon(<path d="M12 5v14M5 12h14" />),
  addAbove: icon(<path d="M4 15h16M4 20h16M12 3v8M8 7h8" />),
  addBelow: icon(<path d="M4 4h16M4 9h16M12 13v8M8 17h8" />),
  // 参照: 参照を置く・元を開く
  reference: icon(
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  ),
  source: icon(<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />),
  // 取り込む
  import: icon(<path d="M12 3v12M7 10l5 5 5-5M4 17v3h16v-3" />),
  // 背景
  background: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 16l5-5 4 4 3-3 6 6" />
      <circle cx="15.5" cy="8.5" r="1.5" />
    </>,
  ),
  // 見せ方を替える（ボード・マップ）
  board: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 4v16" />
    </>,
  ),
  map: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 13h3M13 13h3M8 16h3" />
    </>,
  ),
} as const
