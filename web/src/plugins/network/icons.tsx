// network の絵: 未配達のメッセージ（封筒）、ペアリングを解く（切れた鎖）、AI 用ホストリストに載せる（開いた目）・隠す（斜線の入った目）
import { LineIcon } from "../base/ui"

// 封筒（未配達のメッセージ）
export const EnvelopeIcon = ({ size = 14 }: { size?: number }) => (
  <LineIcon size={size}>
    <rect x="3" y="6" width="18" height="12" rx="1.5" />
    <path d="M3.5 7l8.5 6.5 8.5-6.5" />
  </LineIcon>
)

// 郵便を書く: 封筒の右下にペン
export const WriteMailIcon = ({ size = 14 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M14 18H4.5A1.5 1.5 0 0 1 3 16.5v-9A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V12" />
    <path d="M3.5 7l8.5 6.5 8.5-6.5" />
    <path d="M17.5 21l4-4-1.5-1.5-4 4V21z" />
  </LineIcon>
)

export const UnpairIcon = ({ size = 16 }: { size?: number }) => (
  <LineIcon size={size} stroke={1.7}>
    <path d="M9.5 14.5l-2 2a3 3 0 0 1-4.2-4.2l2.6-2.6a3 3 0 0 1 3.6-.5" />
    <path d="M14.5 9.5l2-2a3 3 0 0 1 4.2 4.2l-2.6 2.6a3 3 0 0 1-3.6.5" />
    <path d="M5 5l2 2M19 19l-2-2M8 3v2M16 21v-2" />
  </LineIcon>
)

const EYE = (
  <>
    <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </>
)

export const EyeIcon = ({ size = 16 }: { size?: number }) => <LineIcon size={size}>{EYE}</LineIcon>

export const EyeHiddenIcon = ({ size = 16 }: { size?: number }) => (
  <LineIcon size={size}>
    {EYE}
    <path d="M4 20L20 4" />
  </LineIcon>
)
