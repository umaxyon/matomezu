package program

// プラグインのフォルダの中身の印: Codex がフックの承認に覚える trusted_content_hash と同じ数え方（openai/codex の codex-rs/hooks/src/engine/plugin_fingerprint.rs、Codex 0.177.3）。
// 入れた包みのフォルダを数えて、Codex が今見ているプラグインの中身と同じかを確かめる（同じときだけ、matomezu が代わりにフックを承認する）

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// BundleHash は、フォルダ root の中身の印（"sha256:" に続く 16 進）。
// 名前の長さ（8 バイトの little endian）と名前（root からの相対で、区切りは OS のまま。root は空）を足し、フォルダは "directory"、ファイルは "file" と長さと中身を足す。
// 並びは、名前の順に深さ優先。Python の __pycache__・.venv・*.pyc・*.egg-info は数えない
func BundleHash(root string) (string, error) {
	h := sha256.New()
	h.Write([]byte("codex-plugin-bundle-v1"))
	pending := []string{root}
	for len(pending) > 0 {
		path := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return "", err
		}
		if rel == "." {
			rel = ""
		}
		if name := filepath.Base(rel); rel != "" && (name == "__pycache__" || name == ".venv" || strings.HasSuffix(name, ".pyc") || strings.HasSuffix(name, ".egg-info")) {
			continue
		}
		name := []byte(rel)
		binary.Write(h, binary.LittleEndian, uint64(len(name)))
		h.Write(name)
		info, err := os.Lstat(path)
		if err != nil {
			return "", err
		}
		switch {
		case info.IsDir():
			h.Write([]byte("directory"))
			entries, err := os.ReadDir(path)
			if err != nil {
				return "", err
			}
			names := make([]string, len(entries))
			for i, e := range entries {
				names[i] = e.Name()
			}
			slices.Sort(names)
			for i := len(names) - 1; i >= 0; i-- {
				pending = append(pending, filepath.Join(path, names[i]))
			}
		case info.Mode().IsRegular():
			data, err := os.ReadFile(path)
			if err != nil {
				return "", err
			}
			h.Write([]byte("file"))
			binary.Write(h, binary.LittleEndian, uint64(len(data)))
			h.Write(data)
		default:
			return "", fmt.Errorf("unsupported plugin entry type: %s", path)
		}
	}
	return fmt.Sprintf("sha256:%x", h.Sum(nil)), nil
}
