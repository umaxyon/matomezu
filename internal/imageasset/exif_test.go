package imageasset

import (
	"image"
	"image/color"
	"testing"
)

// 向きを当てる: 左上の画素が、向きごとに決まった角へ行く
func TestOriented(t *testing.T) {
	t.Parallel()
	src := image.NewRGBA(image.Rect(0, 0, 3, 2))
	red := color.RGBA{255, 0, 0, 255}
	src.Set(0, 0, red)
	for o, at := range map[int]image.Point{1: {0, 0}, 2: {2, 0}, 3: {2, 1}, 4: {0, 1}, 5: {0, 0}, 6: {1, 0}, 7: {1, 2}, 8: {0, 2}} {
		got := Oriented(src, o)
		if SwapsDimensions(o) != (got.Bounds().Dx() == 2) {
			t.Errorf("orientation %d: size %v", o, got.Bounds())
		}
		if got.At(at.X, at.Y) != red {
			t.Errorf("orientation %d: the top-left is not at %v", o, at)
		}
	}
}
