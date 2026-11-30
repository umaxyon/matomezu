// 書庫のエントリに結び付くレコードの種類（対象の定義の boundEntry）: 名前は宣言した索引キーでなければ E135
import { expect, test } from "bun:test"
import { checkCoreCatalog } from "../../web/src/core/core-catalog-check"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { BUILTIN_PARTS } from "../support"

test("boundEntry は、その種類の索引キーの名前でなければ E135", () => {
  const bound = BUILTIN_PARTS.subjects.find(s => s.boundEntry !== undefined)
  if (!bound) throw new Error("no subject with boundEntry")
  const codesWith = (changed: SubjectDef) =>
    checkCoreCatalog({
      ...BUILTIN_PARTS,
      subjects: BUILTIN_PARTS.subjects.map(s => (s === bound ? changed : s)),
    } as never).map(p => p.code)
  expect(codesWith(bound)).toEqual([])
  expect(codesWith({ ...bound, boundEntry: "nothing" } as unknown as SubjectDef)).toEqual(["E135"])
})
