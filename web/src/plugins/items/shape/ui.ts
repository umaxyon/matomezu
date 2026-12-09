// 形の見た目: 形ごとのビューとアイコン、追加のダイアログ（形ごと）と編集のダイアログ（共通）
import { definePluginUi } from "../../../plugin-api/ui"
import { SHAPE_PLUGIN } from "."
import { shapeIcon } from "./icons"
import type { ShapeKind } from "./outline"
import { addShapeDialog, EditShapeDialog } from "./ShapeDialog"
import { shapeView } from "./ShapeView"
import {
  CIRCLE,
  DIAMOND,
  HEXAGON,
  NUMBER_CIRCLE,
  PARALLELOGRAM,
  PARALLELOGRAM_REVERSED,
  ROUNDED,
  SHAPE_EDIT_DIALOG,
  STAR,
  TRAPEZOID,
  TRAPEZOID_REVERSED,
} from "./shapes"

const ui = (shape: { kind: ShapeKind }) => ({ view: shapeView(shape.kind), icon: shapeIcon(shape.kind) })

export const SHAPE_UI = definePluginUi(SHAPE_PLUGIN, {
  items: {
    [ROUNDED.item.id]: ui(ROUNDED),
    [DIAMOND.item.id]: ui(DIAMOND),
    [PARALLELOGRAM.item.id]: ui(PARALLELOGRAM),
    [PARALLELOGRAM_REVERSED.item.id]: ui(PARALLELOGRAM_REVERSED),
    [TRAPEZOID.item.id]: ui(TRAPEZOID),
    [TRAPEZOID_REVERSED.item.id]: ui(TRAPEZOID_REVERSED),
    [HEXAGON.item.id]: ui(HEXAGON),
    [CIRCLE.item.id]: ui(CIRCLE),
    [STAR.item.id]: ui(STAR),
    [NUMBER_CIRCLE.item.id]: ui(NUMBER_CIRCLE),
  },
  dialogViews: {
    [ROUNDED.add.id]: addShapeDialog(ROUNDED.item.id),
    [DIAMOND.add.id]: addShapeDialog(DIAMOND.item.id),
    [PARALLELOGRAM.add.id]: addShapeDialog(PARALLELOGRAM.item.id),
    [PARALLELOGRAM_REVERSED.add.id]: addShapeDialog(PARALLELOGRAM_REVERSED.item.id),
    [TRAPEZOID.add.id]: addShapeDialog(TRAPEZOID.item.id, true),
    [TRAPEZOID_REVERSED.add.id]: addShapeDialog(TRAPEZOID_REVERSED.item.id, true),
    [HEXAGON.add.id]: addShapeDialog(HEXAGON.item.id),
    [CIRCLE.add.id]: addShapeDialog(CIRCLE.item.id),
    [STAR.add.id]: addShapeDialog(STAR.item.id),
    [NUMBER_CIRCLE.add.id]: addShapeDialog(NUMBER_CIRCLE.item.id),
    [SHAPE_EDIT_DIALOG.id]: EditShapeDialog,
  },
})
