// 2 つのデータの値が同じか: 文字列にせずにたどって比べる（長い本文でも、比べるたびに文字列を作らない）。undefined のフィールドは無いのと同じ
type Fields = Readonly<Record<string, unknown>>

export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((x, i) => sameData(x, b[i]))
  }
  const x = a as Fields
  const y = b as Fields
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => sameData(x[k], y[k]))
}

// 並びの中の物の id（id を持つ物の並びは、id で前の物と組ませる。並びの途中に足す・消すと、後ろの物の位置がずれるため）
const idOf = (v: unknown): string | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof (v as Fields).id === "string"
    ? ((v as Fields).id as string)
    : undefined

// データ next を、前のデータ old に寄せる: 値の同じ所は old の物をそのまま使う（どの深さでも。描き直しを、値の変わった所だけにする）。
// 全部同じなら old を返す。並びの中の id を持つ物は id で、ほかは位置で組ませる。undefined のフィールドは無いのと同じ
export function dataSettledOn<T>(next: T, old: unknown): T {
  if (old === next || typeof old !== "object" || typeof next !== "object" || old === null || next === null) return next
  if (Array.isArray(next) || Array.isArray(old)) {
    if (!Array.isArray(next) || !Array.isArray(old)) return next
    const byId = new Map<string, unknown>()
    for (const o of old) {
      const id = idOf(o)
      if (id !== undefined) byId.set(id, o)
    }
    const out = next.map((v, i) => {
      const id = idOf(v)
      return dataSettledOn(v, id !== undefined ? byId.get(id) : old[i])
    })
    return (out.length === old.length && out.every((v, i) => v === old[i]) ? old : out) as T
  }
  const o = old as Fields
  const n = next as Fields
  const out: Record<string, unknown> = {}
  let same = true
  for (const k of Object.keys(n)) {
    const v = dataSettledOn(n[k], o[k])
    out[k] = v
    if (v !== o[k]) same = false
  }
  if (same && Object.keys(o).some(k => !(k in n) && o[k] !== undefined)) same = false
  return (same ? old : out) as T
}
