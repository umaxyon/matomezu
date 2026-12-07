// matomezu の印: 送り手が matomezu の郵便（待ち催促）の、送り手の鳥の代わりに出す絵。絵は favicon と同じファイル（matomezu-mark.svg。web/index.html も読む）
import mark from "./matomezu-mark.svg" with { type: "file" }

export function MatomezuMark({ size }: { size: number }) {
  return <img src={mark} width={size} height={size} alt="" aria-hidden draggable={false} />
}
