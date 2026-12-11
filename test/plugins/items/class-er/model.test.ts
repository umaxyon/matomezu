// クラスの箱とテーブルの箱の行の文字（items/class-er/model.ts）
import { expect, test } from "bun:test"
import {
  AttrPropsSchema,
  attrText,
  ColumnPropsSchema,
  columnTexts,
  OpPropsSchema,
  opText,
  paramNames,
  splitParams,
  stereotypeText,
} from "../../../../web/src/plugins/items/class-er/model"

test("引数は括弧の外の , で分け、名前は : の前（: が無ければそのまま）", () => {
  expect(splitParams("m: Map<String, int>, f: (a, b) => void")).toEqual(["m: Map<String, int>", "f: (a, b) => void"])
  expect(paramNames("email: String, n")).toBe("email, n")
  expect(paramNames("")).toBe("")
})

test("操作の行は、フルなら可視性・引数・戻りの型、簡略なら名前と引数名だけ", () => {
  const op = OpPropsSchema.parse({ name: "findByEmail", params: "email: String", type: "User" })
  expect(opText(op, "full")).toBe("+ findByEmail(email: String): User")
  expect(opText(op, "brief")).toBe("findByEmail(email)")
})

test("属性の行は、フルなら可視性と型、簡略なら名前だけ", () => {
  const a = AttrPropsSchema.parse({ name: "id", type: "int" })
  expect(attrText(a, "full")).toBe("- id: int")
  expect(attrText(a, "brief")).toBe("id")
})

test("列は、フルならキー・名前・型と NOT NULL、簡略ならキーと名前", () => {
  const c = ColumnPropsSchema.parse({ name: "user_id", type: "bigint", key: "fk", nullable: false })
  expect(columnTexts(c, "full")).toEqual({ key: "FK", name: "user_id", type: "bigint NOT NULL" })
  expect(columnTexts(c, "brief")).toEqual({ key: "FK", name: "user_id", type: "" })
})

test("ステレオタイプは «» で囲んで出す（書いた << >> は付け直す）", () => {
  expect(stereotypeText("<< abstract >>")).toBe("«abstract»")
  expect(stereotypeText("interface")).toBe("«interface»")
  expect(stereotypeText(" ")).toBe("")
})
