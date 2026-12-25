package mcp

import (
	"errors"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

const imageOpenFlags = 0

// 共有先にファイルの情報を問い合わせる前に断る。作業フォルダ自体が共有にあることもある
func imageFilePath(path string) (string, error) {
	full, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	volume := filepath.VolumeName(full)
	if len(volume) == 2 && volume[1] == ':' {
		root, err := windows.UTF16PtrFromString(volume + "\\")
		if err != nil {
			return "", err
		}
		switch windows.GetDriveType(root) {
		case windows.DRIVE_FIXED, windows.DRIVE_REMOVABLE, windows.DRIVE_CDROM, windows.DRIVE_RAMDISK:
			return full, nil
		}
	}
	if host, ok := strings.CutPrefix(volume, "\\\\"); ok {
		server, _, _ := strings.Cut(host, "\\")
		switch strings.ToLower(server) {
		case "wsl.localhost", "wsl$":
			return full, nil
		}
	}
	return "", errors.New("only local drives and local WSL paths are allowed")
}
