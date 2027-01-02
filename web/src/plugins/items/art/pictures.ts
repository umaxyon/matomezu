// シェイプの絵: 絵ごとの大きさと SVG の部品の並び（形は base の Picture）
import type { Picture } from "../../base"

const SKIN = "#ffb37e" // 人の肌
const HAIR =
  "M9.8 25.2C3 21.8 1 12.5 5.1 6.3Q8.5 1.3 15.3 1.4C20.9 1.4 25.4 5 30.7 2.8Q31.1 9.3 21.1 10.9L19.2 16.1C16 12.7 12.6 17.2 16.4 20.3L15.1 25.3Z"
const SLEEVE = "M9.8 40.6L13 47.7Q14.3 50.6 17.5 50.6H26.9V43.8H19.4L16.6 36.6"

export const PICTURES = {
  person: {
    size: { w: 36, h: 52 },
    parts: [
      ["figure", "circle", { cx: "18", cy: "8", r: "6.5" }],
      ["figure", "path", { d: "M18 14.5V33M5 21.5H31M18 33 7 50M18 33 29 50" }],
    ],
  },
  // 紹介スライドの人。髪と線と肌の色は変わらず、形の色は服に付く
  human: {
    size: { w: 36, h: 52 },
    colors: { fill: "#428afa", line: "#162e4a" },
    lineWidth: 1.7,
    facings: ["right", "left"],
    parts: [
      [
        "fixed",
        "path",
        {
          fill: SKIN,
          d: "M9.6 29.3V20.3L7.7 10.1 25.8 6.3Q28.3 7.8 28.4 13.9L30.7 17.4Q31.3 18.6 28.6 18.9Q28.4 24.4 23.7 24.4H20.5V30.6Z",
        },
      ],
      ["dot", "path", { d: HAIR }],
      ["line", "path", { d: HAIR }],
      ["dot", "circle", { cx: "25.2", cy: "14.4", r: "1.1" }],
      ["body", "path", { d: "M1.9 50.6V40.6C1.9 30.4 6.6 25.7 13.6 25.7Q22.4 25.7 23.9 38.7L24.9 50.6Z" }],
      ["fixed", "path", { fill: SKIN, d: "M25.2 44.5H30Q34.1 44.5 34.1 48.5Q34.1 50.6 31.8 50.6H25.2Z" }],
      ["body", "path", { d: SLEEVE }],
      ["line", "path", { d: SLEEVE }],
    ],
  },
  db: {
    size: { w: 40, h: 52 },
    parts: [
      ["body", "path", { d: "M3 9V43A17 6 0 0 0 37 43V9" }],
      ["light", "ellipse", { cx: "20", cy: "9", rx: "17", ry: "6" }],
    ],
  },
  server: {
    size: { w: 40, h: 52 },
    parts: [
      ["light", "path", { d: "M3 10 11 3H37L29 10Z" }],
      ["dark", "path", { d: "M29 10 37 3V43L29 50Z" }],
      ["body", "path", { d: "M3 10H29V50H3Z" }],
      ["line", "path", { d: "M7 16H25M7 21H25" }],
      ["dot", "circle", { cx: "23", cy: "28", r: "2" }],
    ],
  },
  pc: {
    size: { w: 52, h: 46 },
    parts: [
      ["dark", "path", { d: "M21 35H31L33 42H19Z" }],
      ["body", "rect", { x: "13", y: "41", width: "26", height: "4", rx: "1.5" }],
      ["body", "rect", { x: "2", y: "2", width: "48", height: "34", rx: "3" }],
      ["light", "rect", { x: "6", y: "6", width: "40", height: "25", rx: "1" }],
    ],
  },
  factory: {
    size: { w: 52, h: 46 },
    parts: [
      ["dark", "rect", { x: "38", y: "3", width: "8", height: "24" }],
      ["body", "path", { d: "M2 44V22L14 13V22L26 13V22L38 13V44Z" }],
      ["light", "rect", { x: "7", y: "29", width: "7", height: "6" }],
      ["light", "rect", { x: "19", y: "29", width: "7", height: "6" }],
      ["light", "rect", { x: "31", y: "29", width: "7", height: "6" }],
    ],
  },
  document: {
    size: { w: 40, h: 52 },
    parts: [
      ["body", "path", { d: "M4 2H27L36 11V50H4Z" }],
      ["light", "path", { d: "M27 2V11H36Z" }],
      ["line", "path", { d: "M10 20H30M10 27H30M10 34H30M10 41H22" }],
    ],
  },
  trash: {
    size: { w: 40, h: 52 },
    parts: [
      ["line", "path", { d: "M15 8V4H25V8" }],
      ["body", "path", { d: "M6 13H34L31 49H9Z" }],
      ["dark", "rect", { x: "3", y: "8", width: "34", height: "5", rx: "1.5" }],
      ["line", "path", { d: "M14 19 15 43M20 19V43M26 19 25 43" }],
    ],
  },
  robot: {
    size: { w: 44, h: 52 },
    parts: [
      ["line", "path", { d: "M22 4V9" }],
      ["dot", "circle", { cx: "22", cy: "3.5", r: "2.5" }],
      ["dark", "rect", { x: "2", y: "16", width: "5", height: "10", rx: "1.5" }],
      ["dark", "rect", { x: "37", y: "16", width: "5", height: "10", rx: "1.5" }],
      ["light", "rect", { x: "12", y: "35", width: "20", height: "15", rx: "3" }],
      ["body", "rect", { x: "7", y: "9", width: "30", height: "24", rx: "5" }],
      ["dot", "circle", { cx: "16", cy: "19", r: "3.5" }],
      ["dot", "circle", { cx: "28", cy: "19", r: "3.5" }],
      ["line", "path", { d: "M16 27H28" }],
    ],
  },
  cat: {
    size: { w: 48, h: 46 },
    parts: [
      ["body", "path", { d: "M7 22 8 2 21 13ZM41 22 40 2 27 13Z" }],
      ["light", "path", { d: "M10.5 16 11 7 17 12.5ZM37.5 16 37 7 31 12.5Z" }],
      ["body", "ellipse", { cx: "24", cy: "28", rx: "20", ry: "16" }],
      ["dot", "ellipse", { cx: "16.5", cy: "25", rx: "2.5", ry: "3.5" }],
      ["dot", "ellipse", { cx: "31.5", cy: "25", rx: "2.5", ry: "3.5" }],
      ["dot", "path", { d: "M21.5 31H26.5L24 34Z" }],
      ["line", "path", { d: "M24 34V36.5M24 36.5C22.5 38.5 20 38.5 19 37M24 36.5C25.5 38.5 28 38.5 29 37" }],
      ["line", "path", { d: "M2 30H12M3 36 12 34M46 30H36M45 36 36 34" }],
    ],
  },
  heart: {
    size: { w: 48, h: 44 },
    parts: [
      [
        "body",
        "path",
        { d: "M24 42C8 30 2 22 2 13 2 6 7 2 13 2 18 2 22 5 24 9 26 5 30 2 35 2 41 2 46 6 46 13 46 22 40 30 24 42Z" },
      ],
      ["light", "ellipse", { cx: "12", cy: "12", rx: "4", ry: "3", transform: "rotate(-35 12 12)" }],
    ],
  },
  bulb: {
    size: { w: 48, h: 52 },
    parts: [
      ["line", "path", { d: "M2 18H7M41 18H46M7 4 11 8M41 4 37 8" }],
      ["light", "path", { d: "M24 2C33 2 40 9 40 18 40 25 35 29 33 34H15C13 29 8 25 8 18 8 9 15 2 24 2Z" }],
      ["line", "path", { d: "M19 34V27L21 23 24 28 27 23 29 27V34" }],
      ["dark", "rect", { x: "15", y: "34", width: "18", height: "10", rx: "2" }],
      ["line", "path", { d: "M15 39H33" }],
      ["dark", "path", { d: "M19 44H29L27 49H21Z" }],
    ],
  },
  dog: {
    size: { w: 48, h: 46 },
    parts: [
      ["body", "ellipse", { cx: "24", cy: "25", rx: "16", ry: "17" }],
      ["dark", "path", { d: "M12 8C4 9 1 20 4 31 6 34 10 32 12 27ZM36 8C44 9 47 20 44 31 42 34 38 32 36 27Z" }],
      ["light", "ellipse", { cx: "24", cy: "34", rx: "8.5", ry: "6.5" }],
      ["dot", "circle", { cx: "17.5", cy: "22", r: "2.3" }],
      ["dot", "circle", { cx: "30.5", cy: "22", r: "2.3" }],
      ["dot", "ellipse", { cx: "24", cy: "30.5", rx: "3", ry: "2.2" }],
      ["line", "path", { d: "M24 32.7V35M24 35C22.5 37 20 37 19 35.5M24 35C25.5 37 28 37 29 35.5" }],
    ],
  },
  forest: {
    size: { w: 52, h: 46 },
    parts: [
      ["dark", "rect", { x: "11", y: "34", width: "4", height: "10" }],
      ["dark", "rect", { x: "37", y: "34", width: "4", height: "10" }],
      ["dark", "rect", { x: "24", y: "32", width: "4", height: "12" }],
      ["body", "path", { d: "M13 8 23 36H3Z" }],
      ["body", "path", { d: "M39 8 49 36H29Z" }],
      ["light", "path", { d: "M26 2 38 34H14Z" }],
    ],
  },
  house: {
    size: { w: 48, h: 46 },
    parts: [
      ["dark", "rect", { x: "33", y: "6", width: "6", height: "12" }],
      ["body", "path", { d: "M7 22V44H41V22" }],
      ["dark", "path", { d: "M2 24 24 4 46 24Z" }],
      ["light", "rect", { x: "11", y: "27", width: "9", height: "8" }],
      ["light", "rect", { x: "27", y: "29", width: "9", height: "15" }],
    ],
  },
  family: {
    size: { w: 52, h: 46 },
    parts: [
      ["body", "circle", { cx: "12", cy: "8", r: "6" }],
      ["body", "path", { d: "M3 44V24C3 18 7 16 12 16S21 18 21 24V44Z" }],
      ["body", "circle", { cx: "40", cy: "8", r: "6" }],
      ["body", "path", { d: "M31 44V24C31 18 35 16 40 16S49 18 49 24V44Z" }],
      ["light", "circle", { cx: "26", cy: "22", r: "4.5" }],
      ["light", "path", { d: "M19 44V33C19 29 22 28 26 28S33 29 33 33V44Z" }],
    ],
  },
  key: {
    size: { w: 52, h: 30 },
    parts: [
      ["body", "path", { d: "M20 12H50V18H46V25H41V18H37V23H32V18H20Z" }],
      ["body", "circle", { cx: "13", cy: "15", r: "11" }],
      ["light", "circle", { cx: "10", cy: "15", r: "3.5" }],
    ],
  },
  lock: {
    size: { w: 40, h: 52 },
    parts: [
      ["dark", "path", { d: "M8 25V15A12 12 0 0 1 32 15V25H27V15A7 7 0 0 0 13 15V25Z" }],
      ["body", "rect", { x: "3", y: "23", width: "34", height: "27", rx: "3" }],
      ["dot", "circle", { cx: "20", cy: "33", r: "3.5" }],
      ["dot", "path", { d: "M18.3 35 16.8 43H23.2L21.7 35Z" }],
    ],
  },
  magnifier: {
    size: { w: 48, h: 48 },
    parts: [
      ["dark", "path", { d: "M28.5 33.5 33.5 28.5 46 41A3.5 3.5 0 0 1 41 46Z" }],
      ["body", "circle", { cx: "19", cy: "19", r: "17" }],
      ["light", "circle", { cx: "19", cy: "19", r: "12" }],
      ["line", "path", { d: "M12 16A8 8 0 0 1 17 11" }],
    ],
  },
  check: {
    size: { w: 48, h: 48 },
    parts: [
      ["body", "circle", { cx: "24", cy: "24", r: "22" }],
      ["light", "path", { d: "M11 24.5 15 20.5 21 26.5 33.5 14 37.5 18 21 34.5Z" }],
    ],
  },
  clock: {
    size: { w: 48, h: 48 },
    parts: [
      ["body", "circle", { cx: "24", cy: "24", r: "22" }],
      ["light", "circle", { cx: "24", cy: "24", r: "17.5" }],
      ["line", "path", { d: "M24 9.5V12.5M24 35.5V38.5M9.5 24H12.5M35.5 24H38.5" }],
      ["line", "path", { d: "M24 24V13.5M24 24 31.5 28.5" }],
      ["dot", "circle", { cx: "24", cy: "24", r: "2" }],
    ],
  },
  gear: {
    size: { w: 48, h: 48 },
    parts: [
      [
        "body",
        "path",
        {
          d: "M17.7 8.8L21.2 7.7L21.4 2.2L26.6 2.2L26.8 7.7L30.3 8.8L33.5 10.5L37.6 6.7L41.3 10.4L37.5 14.5L39.2 17.7L40.3 21.2L45.8 21.4L45.8 26.6L40.3 26.8L39.2 30.3L37.5 33.5L41.3 37.6L37.6 41.3L33.5 37.5L30.3 39.2L26.8 40.3L26.6 45.8L21.4 45.8L21.2 40.3L17.7 39.2L14.5 37.5L10.4 41.3L6.7 37.6L10.5 33.5L8.8 30.3L7.7 26.8L2.2 26.6L2.2 21.4L7.7 21.2L8.8 17.7L10.5 14.5L6.7 10.4L10.4 6.7L14.5 10.5Z",
        },
      ],
      ["light", "circle", { cx: "24", cy: "24", r: "7" }],
    ],
  },
  star: {
    size: { w: 48, h: 46 },
    parts: [
      [
        "body",
        "path",
        { d: "M24 2L29.6 17.3L45.9 17.9L33 27.9L37.5 43.6L24 34.5L10.5 43.6L15 27.9L2.1 17.9L18.4 17.3Z" },
      ],
    ],
  },
  caution: {
    size: { w: 52, h: 46 },
    parts: [
      ["body", "path", { d: "M23 4.5A3.5 3.5 0 0 1 29 4.5L49.5 40A3.5 3.5 0 0 1 46.5 45H5.5A3.5 3.5 0 0 1 2.5 40Z" }],
      ["dot", "path", { d: "M23.5 15H28.5L27.5 32H24.5Z" }],
      ["dot", "circle", { cx: "26", cy: "38", r: "2.5" }],
    ],
  },
  mail: {
    size: { w: 52, h: 38 },
    parts: [
      ["body", "rect", { x: "2", y: "2", width: "48", height: "34", rx: "2.5" }],
      ["line", "path", { d: "M3 35 20 19M49 35 32 19" }],
      ["light", "path", { d: "M3 3H49L26 23Z" }],
    ],
  },
  calendar: {
    size: { w: 44, h: 48 },
    parts: [
      ["body", "rect", { x: "2", y: "7", width: "40", height: "39", rx: "3" }],
      ["dark", "path", { d: "M2 17V10A3 3 0 0 1 5 7H39A3 3 0 0 1 42 10V17Z" }],
      ["line", "path", { d: "M13 3V11M31 3V11" }],
      ["light", "rect", { x: "8", y: "22", width: "7", height: "6" }],
      ["light", "rect", { x: "18.5", y: "22", width: "7", height: "6" }],
      ["light", "rect", { x: "29", y: "22", width: "7", height: "6" }],
      ["light", "rect", { x: "8", y: "33", width: "7", height: "6" }],
      ["light", "rect", { x: "18.5", y: "33", width: "7", height: "6" }],
      ["dot", "rect", { x: "29", y: "33", width: "7", height: "6" }],
    ],
  },
  flag: {
    size: { w: 44, h: 52 },
    parts: [
      ["dark", "rect", { x: "4", y: "2", width: "4", height: "48", rx: "1.5" }],
      ["body", "path", { d: "M8 5C16 1 24 9 32 5S40 3 42 4V26C36 24 32 30 24 28S14 24 8 27Z" }],
    ],
  },
  dynamite: {
    size: { w: 48, h: 52 },
    parts: [
      ["line", "path", { d: "M24 15C24 9 28 7 32 6" }],
      [
        "dot",
        "path",
        { d: "M35 1 36.3 4.2 39.7 3.6 37.6 6.3 40 8.8 36.6 8.6 35.6 11.8 34.2 8.7 30.9 9.2 33.2 6.6 31 4 34.3 4.4Z" },
      ],
      ["body", "rect", { x: "7", y: "15", width: "11", height: "35", rx: "2" }],
      ["body", "rect", { x: "29", y: "15", width: "11", height: "35", rx: "2" }],
      ["body", "rect", { x: "18", y: "15", width: "11", height: "35", rx: "2" }],
      ["dark", "rect", { x: "5", y: "27", width: "37", height: "6", rx: "1" }],
    ],
  },
  trumpet: {
    size: { w: 52, h: 40 },
    parts: [
      ["line", "path", { d: "M12 24C12 33 30 33 30 24" }],
      ["light", "rect", { x: "14", y: "8", width: "4", height: "9" }],
      ["light", "rect", { x: "20", y: "8", width: "4", height: "9" }],
      ["light", "rect", { x: "26", y: "8", width: "4", height: "9" }],
      ["body", "rect", { x: "6", y: "16", width: "28", height: "8" }],
      ["dark", "path", { d: "M1.5 14H6V26H1.5Z" }],
      ["body", "path", { d: "M33 16 47 4V36L33 24Z" }],
      ["light", "ellipse", { cx: "47", cy: "20", rx: "3.5", ry: "16" }],
    ],
  },
  footprints: {
    size: { w: 44, h: 52 },
    parts: [
      ["body", "ellipse", { cx: "12", cy: "38", rx: "6.5", ry: "10", transform: "rotate(-12 12 38)" }],
      ["body", "circle", { cx: "6.5", cy: "25.5", r: "2.3" }],
      ["body", "circle", { cx: "11", cy: "23.5", r: "2.1" }],
      ["body", "circle", { cx: "15", cy: "23.8", r: "1.9" }],
      ["body", "circle", { cx: "18.3", cy: "25.8", r: "1.7" }],
      ["body", "ellipse", { cx: "31", cy: "18", rx: "6.5", ry: "10", transform: "rotate(12 31 18)" }],
      ["body", "circle", { cx: "25.2", cy: "5.6", r: "1.7" }],
      ["body", "circle", { cx: "28.5", cy: "3.6", r: "1.9" }],
      ["body", "circle", { cx: "32.5", cy: "3.4", r: "2.1" }],
      ["body", "circle", { cx: "37", cy: "5.3", r: "2.3" }],
    ],
  },
} as const satisfies Record<string, Picture>

export type PictureName = keyof typeof PICTURES
