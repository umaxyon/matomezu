// 作例のランドマーク: サンプルのフォルダで大きく出している作例（ExamplesView の ExampleLook）。
// 準備（hooks.tsx の useSampleLookPrepare）は、書庫にサンプルのフォルダを開き、最初の作例を選んで大きく出す

import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"

export const SAMPLE_LOOK_LANDMARK = kit.defineEnumValue({
  id: "sample-look",
  enum: LANDMARK.id,
  title: "Sample shown large",
  aiDescription:
    "A sample diagram shown large in the samples folder of the library (to point at it, the library opens the samples folder and shows the first sample).",
  data: {},
})
