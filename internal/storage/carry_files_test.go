package storage

import (
	"path/filepath"
	"slices"
	"testing"
)

// 在るかと、中の物が指すアセットは、中身を読まずに id 1 つで引ける。無い id は、無い・空と答える
func TestACarryFileIsFoundByItsID(t *testing.T) {
	s := open(t, filepath.Join(t.TempDir(), "carry.db"))
	if err := s.PutCarryFile(CarryFile{ID: "c1", Assets: []string{"a1", "a2"}, Bytes: []byte("{}"), CreatedAt: "2026-12-24T00:00:00.000Z"}); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string][]string{"c1": {"a1", "a2"}, "c2": nil} {
		if has, err := s.HasCarryFile(id); err != nil || has != (want != nil) {
			t.Errorf("HasCarryFile(%s) = %v, %v", id, has, err)
		}
		if got, err := s.AssetsOfCarryFile(id); err != nil || !slices.Equal(got, want) {
			t.Errorf("AssetsOfCarryFile(%s) = %v, %v", id, got, err)
		}
	}
}
