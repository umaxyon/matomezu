import { expect, test } from "bun:test"
import { projectsFrom } from "../../scripts/typecheck"

test("typecheck は -p ごとの tsconfig を順に読む", () => {
  expect(projectsFrom(["-p", ".", "-p", "test/added-plugins/ex1"])).toEqual([".", "test/added-plugins/ex1"])
})

test("typecheck は -p の並びでない引数を断る", () => {
  expect(() => projectsFrom(["."])).toThrow()
  expect(() => projectsFrom(["-p"])).toThrow()
})
