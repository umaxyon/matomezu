import { AvatarView, BirdFaceView } from "matomezu/ui"
import type { Side } from "./game/rules"
import type { Look } from "./look"
import styles from "./ui.module.css"

// One disc: the player's bird or avatar at the center of a black (1P) or white (2P) circle. last is the last disc put (ringed in yellow)
export function StoneView({
  side,
  look,
  size,
  last = false,
}: {
  side: Side
  look: Look
  size: number
  last?: boolean
}) {
  return (
    <span className={styles.stone} data-side={side} data-last={last} style={{ width: size, height: size }}>
      {look.avatar !== undefined ? (
        <AvatarView asset={look.avatar} size={size * 0.6} />
      ) : (
        look.bird && <BirdFaceView bird={look.bird.bird} palette={look.bird.palette} size={size * 0.6} />
      )}
    </span>
  )
}
