package server

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/umaxyon/matomezu/internal/plugin"
)

// bundledRoot は、同梱プラグインを置くフォルダ（リポジトリの bundled-plugins）
const bundledRoot = "../../bundled-plugins"

// packMarkFile は、同梱プラグインのフォルダの中の、版と、pack でまとめた zip の印（sha256。pack は同じ中身なら同じ zip を書く）の記録。
// . で始まるので、zip に入らない
const packMarkFile = ".pack-mark"

// writePackMarks は、印を書き直す（版を上げたあと）
var writePackMarks = flag.Bool("write-pack-marks", false, "write the pack marks of the bundled plugins (after raising their versions)")

// writeMarksCommand は、印を書き直すコマンド（落ちたときの文に出す）
const writeMarksCommand = "go test ./internal/server -run TestBundledPluginVersions -write-pack-marks"

type packMark struct {
	Version string `json:"version"`
	Mark    string `json:"mark"`
}

// 同梱プラグインの zip に入る物を直したら、matomezu.json の version を上げる（同じ版のまま中身が変わると、更新しても新しい版が設定に出ない）。
// 版を上げずに印だけ書き直すことはできない
func TestBundledPluginVersions(t *testing.T) {
	t.Parallel()
	entries, err := os.ReadDir(bundledRoot)
	if err != nil {
		t.Fatal(err)
	}
	modules := testEngine(t).Modules()
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		dir := filepath.Join(bundledRoot, e.Name())
		t.Run(e.Name(), func(t *testing.T) {
			b, err := plugin.Build(dir, modules)
			if err != nil {
				t.Fatal(err)
			}
			version := b.Manifest.Version
			zipped, err := plugin.Pack(dir, filepath.Join(t.TempDir(), "pack.zip"), modules)
			if err != nil {
				t.Fatal(err)
			}
			body, err := os.ReadFile(zipped)
			if err != nil {
				t.Fatal(err)
			}
			sum := sha256.Sum256(body)
			mark := hex.EncodeToString(sum[:])
			at := filepath.Join(dir, packMarkFile)
			var kept packMark
			text, err := os.ReadFile(at)
			switch {
			case errors.Is(err, fs.ErrNotExist):
			case err != nil:
				t.Fatal(err)
			default:
				if err := json.Unmarshal(text, &kept); err != nil {
					t.Fatalf("%s: %v", at, err)
				}
			}
			if kept.Version == version && kept.Mark == mark {
				return
			}
			if kept.Version == version {
				t.Fatalf("bundled-plugins/%s changed, but its version is still %s: raise the version in matomezu.json, then run %s", e.Name(), version, writeMarksCommand)
			}
			if !*writePackMarks {
				t.Fatalf("bundled-plugins/%s/%s does not record version %s: run %s", e.Name(), packMarkFile, version, writeMarksCommand)
			}
			out, err := json.MarshalIndent(packMark{Version: version, Mark: mark}, "", "  ")
			if err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(at, append(out, '\n'), 0o644); err != nil {
				t.Fatal(err)
			}
		})
	}
}
