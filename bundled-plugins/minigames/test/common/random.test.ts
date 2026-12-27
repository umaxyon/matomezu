// The sequence a seed gives does not change (games saved with a seed are dealt again from it)
import { expect, test } from "bun:test"
import { random } from "../../common/random"

test("a seed always gives the same sequence", () => {
  const next = random(1)
  expect([next(), next(), next()]).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522])
})
