// matomezu の印: 送り手が matomezu の郵便（待ち催促）の、送り手の鳥の代わりに出す絵。絵は favicon と同じファイル（web/favicon.svg）を読む
import favicon from "../../../../favicon.svg" with { type: "file" }

export function MatomezuMark({ size }: { size: number }) {
  return <img src={favicon} width={size} height={size} alt="" aria-hidden draggable={false} />
}
