// 描いている場所のステージで、置こうとしている物を離したときに置く間か（印は release.ts）
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { kit } from "../kit"
import { PLACES_ON_RELEASE } from "./release"

export const usePlacesOnRelease = (): boolean => usePluginState(kit, PLACES_ON_RELEASE)
