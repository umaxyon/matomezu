// Relation line view and circle marks: draws the relation line dotted and asks (ShapeMarks) to dim all shapes except the hovered shape and those related to it.
// The mark is a small dot at the top right of each shape (it has no drag operation; relation lines are drawn from the connect handles). The mark of a shape at the end of a relation line has data-ex4-related
// (it selects and reads only whether its own shape is the end of a relation line from the shape's state; it does not redraw when the hovered shape changes)
import { connectorsOf } from "matomezu"
import {
  KEEP_ALL,
  NO_HOVER,
  NO_SCENE,
  NO_TARGET,
  ShapeMarksProvider,
  type ShapeScene,
  useShapeScene,
} from "matomezu/ui"
import type { ReactNode } from "react"
import { RELATION } from "./relation"

export const RELATION_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 18 20 6" strokeDasharray="1 4" />
  </svg>
)

const relationsIn = (scene: ShapeScene) => connectorsOf(scene.page).filter(c => c.item === RELATION.id)

export function RelationView({ scene, children }: { scene: ShapeScene; children: ReactNode }) {
  const relations = relationsIn(scene)
  const { hover } = scene
  const keep =
    hover !== NO_HOVER
      ? new Set([hover, ...relations.flatMap(r => (r.from === hover ? [r.to] : r.to === hover ? [r.from] : []))])
      : KEEP_ALL
  const center = (id: string) => {
    const r = scene.rects.get(id)
    return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : null
  }
  return (
    <ShapeMarksProvider value={{ keep, target: NO_TARGET }}>
      {children}
      <svg
        aria-hidden="true"
        data-ex4-relations
        style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}
      >
        {relations.map(r => {
          const a = center(r.from)
          const b = center(r.to)
          return a && b ? (
            <line
              key={r.id}
              data-ex4-relation={r.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="var(--relation-stroke)"
              strokeDasharray="2 4"
            />
          ) : null
        })}
      </svg>
    </ShapeMarksProvider>
  )
}

export function RelationPort({ id }: { id: string }) {
  const related = useShapeScene(
    scene => scene !== NO_SCENE && relationsIn(scene).some(r => r.from === id || r.to === id),
  )
  return (
    <span
      data-ex4-port={id}
      data-ex4-related={related || undefined}
      style={{ position: "absolute", right: -3, top: -3, width: 6, height: 6 }}
    />
  )
}
