// WSL の時計が戻ったとき、同じ時刻が二度現れる範囲を保守的に残す。
export interface Jump {
  from: number
  to: number
  correction: number
}

export function watchClock() {
  const jumps: Jump[] = []
  const start = Date.now()
  const tick = performance.now()
  let last = start
  let correction = 0
  function sample() {
    const now = Date.now()
    const offset = Math.round(start + (performance.now() - tick) - now)
    const change = offset - correction
    if (Math.abs(change) > 50) {
      jumps.push({ from: Math.min(last, last - change), to: Math.max(now, now + change), correction: change })
      correction = offset
    }
    last = now
  }
  const timer = setInterval(sample, 50)
  return () => {
    clearInterval(timer)
    sample()
    return jumps
  }
}

export function elapsedAt(time: number, jumps: Jump[]) {
  let result = time
  for (const jump of jumps) {
    if (time >= jump.from && time <= jump.to) return null
    if (time > jump.to) result += jump.correction
  }
  return result
}

// 採点に使う前後関係だけを調べる。区間の実時間は elapsedAt で別に判定する。
export function uncertain(
  jumps: Jump[],
  cli: { at: number; kind: string; id?: string; action?: string }[],
  other: { at: number }[],
) {
  return jumps.some(j => {
    const overlaps = (e: { at: number }) => j.from <= e.at && e.at <= j.to
    const rows = cli.filter(overlaps)
    const count = other.filter(overlaps).length
    // 1件だけなら区間内で順序は入れ替わらない。割当通知だけの重複も採点に影響しない。
    if (rows.length + count <= 1) return false
    if (count) return true
    if (rows.every(e => e.kind === "notice")) return false
    // 作業机の訂正は、拒否を受けてから別の呼び出しをしたことが必要。
    if (cli.some(e => e.kind === "probe") && rows.some(e => e.kind === "reject") && rows.some(e => e.kind === "call")) return true
    return rows.some(
      (e, i) =>
        !e.id ||
        e.action === "ticket-complete" ||
        !["call", "success", "reject", "read", "desk"].includes(e.kind) ||
        rows.slice(0, i).some(prior => prior.id === e.id && prior.at > e.at),
    )
  })
}
