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

// 逆行の範囲に完了以外の道具の記録しかなく、同じ呼び出しの前後も保たれた場合は、常駐との前後も区間も変わらない。
export function uncertain(
  jumps: Jump[],
  cli: { at: number; kind: string; id?: string; action?: string }[],
  other: { at: number }[],
) {
  return jumps.some(j => {
    const overlaps = (e: { at: number }) => j.from <= e.at && e.at <= j.to
    if (other.some(overlaps)) return true
    const rows = cli.filter(overlaps)
    return rows.some(
      (e, i) =>
        !e.id ||
        e.action === "ticket-complete" ||
        !["call", "success", "reject", "read", "desk"].includes(e.kind) ||
        rows.slice(0, i).some(prior => prior.id === e.id && prior.at > e.at),
    )
  })
}
