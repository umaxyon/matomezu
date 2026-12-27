// 画面で使う線画のアイコン（SVG。色は currentColor、大きさは各アイコンが決める）
import { LineIcon } from "../base/ui"

export const MailIcon = () => (
  <LineIcon size={15}>
    <rect x="3" y="5.5" width="18" height="13" rx="2" />
    <path d="M3.5 7l8.5 6.5L20.5 7" />
  </LineIcon>
)

export const LibraryIcon = () => (
  <LineIcon size={15}>
    <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" />
    <path d="M12 6.5v13" />
  </LineIcon>
)

// 行の並んだ記録（実行ログ）
export const DeveloperLogIcon = () => (
  <LineIcon size={15}>
    <path d="M9 6h12M9 12h12M9 18h12M3.5 6h1.5M3.5 12h1.5M3.5 18h1.5" />
  </LineIcon>
)

export const ProjectIcon = () => (
  <LineIcon size={15}>
    <rect x="2.5" y="7" width="19" height="13" rx="2" />
    <path d="M8 7V4h8v3M3 12q9 4 18 0M11 14v2h2v-2" />
  </LineIcon>
)

// 会話に付ける名前（タグ）
export const SessionNameIcon = () => (
  <LineIcon size={16} stroke={1.7}>
    <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3H12l9 9-9 9-9-9Z" />
    <circle cx="7.7" cy="7.7" r="1.3" />
  </LineIcon>
)

// 退室（ドアから外へ出る矢印）
export const LeaveIcon = () => (
  <LineIcon size={16} stroke={1.7}>
    <path d="M10 4H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 20h4" />
    <path d="M14 8l4 4-4 4M18 12H9.5" />
  </LineIcon>
)

// 丸い矢印（ノートを直して会話を空にするよう AI に頼む）
export const ClearIcon = () => (
  <LineIcon size={16} stroke={1.7}>
    <path d="M5 12a7 7 0 1 0 2.05-4.95" />
    <path d="M5 4v4h4" />
  </LineIcon>
)

export const SearchIcon = () => (
  <LineIcon size={15}>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5.5 5.5" />
  </LineIcon>
)
