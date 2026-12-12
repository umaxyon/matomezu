// ex15 type-only checks (not run; the typecheck reads them): a screen definition can name only library appearance ids that were defined and added
import { z } from "matomezu"
import { kit } from "../kit"

export const TYPE_CHECKS = [
  kit.defineScreen({
    id: "t1",
    title: "shelf",
    props: z.strictObject({}),
    // @ts-expect-error a library appearance with no definition
    libraryAppearances: ["ex15:no-such-appearance"],
  }),
]
