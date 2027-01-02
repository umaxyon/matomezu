import { expect, test } from "bun:test"
import { codexStoreVersion } from "../../eval/environments/updates/targets"

const sku = (...names: string[]) => ({
  Sku: { Properties: { Packages: names.map(PackageFullName => ({ PackageFullName })) } },
})
const current = "OpenAI.Codex_26.1218.14179.0_x64__2p2nqsd0c76g0"

test("Store で複数の売り方に同じ Codex があっても Windows の版を読む", () => {
  expect(codexStoreVersion([sku("Other_1.0.0.0_x64__2p2nqsd0c76g0", current), sku(current)])).toBe("26.1218.14179.0")
})

test("Store の版が無い、形が違う、または一つに決まらないときは読み取り失敗", () => {
  expect(() => codexStoreVersion([])).toThrow()
  expect(() => codexStoreVersion([sku(current.replace("14179.0", "151242"))])).toThrow()
  expect(() => codexStoreVersion([sku(current, current.replace("14179", "20922"))])).toThrow()
})
