// 常駐が渡した行を、行の鍵（常駐が本文のバイト列から作る指紋）で使い回す: 前に受けた行と鍵が同じなら、前に読んだ同じ物に替える。
// 書庫を組む所（rawBooksOf）とブックの確かめ（judgeBook）は同じ物で前の答えを持つので、変わらない行から組んだブックは確かめ直さない。
// 常駐は行の並びを空にして鍵だけを渡し、エンジンが、覚えに無い鍵の本文だけを常駐の口（matomezuHostRows）から引く。何が足りないかはエンジンだけが決める。
// 鍵の無い行（鍵の並びが行の並びと長さの合わないときも）は替えない。同じ id の行が別の鍵で来たら、前の物を捨てる。
// 消えた行の物は、ホストのエンジンを作り直すまで残る

// 鍵 → 読んだ行と、行の id → その鍵
export interface KeptRows {
  byKey: Map<string, unknown>
  keyOf: Map<string, string>
}

export const keptRows = (): KeptRows => ({ byKey: new Map(), keyOf: new Map() })

// 常駐から受けた行の覚え（ページとフォルダ）。アクションを行うときもブックを確かめるときも、これ 1 つを使う
export const KEPT = { pages: keptRows(), folders: keptRows() }

// 行の並び rows を、同じ順の鍵の並び keys で、kept に覚えた物に替えた並び（覚えに無い行は、覚えてからそのまま使う）
export function withKeptRows(kept: KeptRows, rows: readonly unknown[], keys: readonly string[] | undefined): unknown[] {
  if (!keys || keys.length !== rows.length) return [...rows]
  return rows.map((row, i) => {
    const key = keys[i] as string
    const hit = kept.byKey.get(key)
    if (hit !== undefined) return hit
    const id = (row as { id?: unknown } | null)?.id
    if (typeof id === "string") {
      const before = kept.keyOf.get(id)
      if (before !== undefined) kept.byKey.delete(before)
      kept.keyOf.set(id, key)
    }
    kept.byKey.set(key, row)
    return row
  })
}

// 1 回に渡す鍵の数の上限
const ASK_AT_ONCE = 1000

// 常駐が置いた、行の鍵の並び（JSON）から、同じ順の行の本文の並び（JSON）を引く口。答えるのは、その回に鍵を渡した行だけ。
// 本文が大きければ、鍵の並びの頭から入る分だけを答える
const hostRowsOf = globalThis as { matomezuHostRows?: (keys: string) => string }

// 常駐が鍵 keys だけを渡した行を、覚えに無い物は常駐から引いて並べる。行の並び rows があるか、鍵が無いか、口が無ければ withKeptRows と同じ
export function rowsOfKeys(kept: KeptRows, rows: readonly unknown[], keys: readonly string[] | undefined): unknown[] {
  const ask = hostRowsOf.matomezuHostRows
  if (rows.length > 0 || !keys || keys.length === 0 || !ask) return withKeptRows(kept, rows, keys)
  const missing = [...new Set(keys.filter(k => !kept.byKey.has(k)))]
  const bodies: unknown[] = []
  while (bodies.length < missing.length) {
    const got = JSON.parse(ask(JSON.stringify(missing.slice(bodies.length, bodies.length + ASK_AT_ONCE)))) as unknown[]
    if (got.length === 0) break
    for (const body of got) bodies.push(body)
  }
  const asked = new Map(missing.map((k, i) => [k, bodies[i]]))
  return withKeptRows(
    kept,
    keys.map(k => (asked.has(k) ? asked.get(k) : kept.byKey.get(k))),
    keys,
  )
}
