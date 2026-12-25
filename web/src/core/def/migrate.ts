// 版の移し替え: 定義の版が上がったとき、古い版のデータを今の版の形にする関数の組（アイテム・ページのタイプ・対象の定義が migrate に書く）。
// キーは移す元の版で、関数はその版のデータを受けて、次の版の形のデータを返す。版が 2 以上の定義は、1 から一つ前の版までを全部持つ（E166・E167）。
// アイテムの関数はアイテム 1 つ（置いたアイテムのデータ）を、ページのタイプの関数はページ 1 枚（中のアイテムを先に今の版にした物）を、
// レコードの種類の関数はレコード 1 件を受ける。返した物は、今の定義の形で確かめ直す（合わなければ読めない物になる）
import { fail } from "../errors"

export type Migrations = Readonly<Record<number, (data: unknown) => unknown>>

// 版を持つ定義（版の移し替えを書ける物）
export interface Versioned {
  readonly id: string
  readonly version?: number // 書かなければ 1
  readonly migrate?: Migrations
}

// migrate の関数と、種類の pageCopies.with に渡す、データ data の写し（関数が受けた物を書き換えても、元のデータが変わらないように）。
// 残すデータは JSON なので JSON を通して写す（常駐のエンジン（goja）に structuredClone は無い）
export const copyToMigrate = (data: unknown): unknown =>
  data === undefined ? undefined : JSON.parse(JSON.stringify(data))

// 版 from のデータ data を、定義 def の今の版の形にした物（from は今の版より古い。関数は E166 で揃っている）。今の版なら、写さずにそのまま返す
export function migrated(def: Versioned, from: number, data: unknown): unknown {
  const version = def.version ?? 1
  if (from >= version) return data
  let moved = copyToMigrate(data)
  for (let v = from; v < version; v++) {
    const step = def.migrate?.[v]
    if (step === undefined) fail("E166", { kind: "definition", id: def.id, version: `${version}`, from: `${v}` })
    moved = step(moved)
  }
  return moved
}
