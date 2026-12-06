//go:build windows

package ptyhost

import (
	"errors"
	"os"
)

// Run は、Windows では起動せずに断る
func Run(args []string, dir string) (int, error) {
	return 1, errors.New("matomezu run is not available on Windows")
}

// ownedBySelf は、Windows では確かめない（Run が動かないので、ソケットは置かれない）
func ownedBySelf(os.FileInfo) bool { return false }
