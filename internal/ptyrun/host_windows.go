//go:build windows

package ptyrun

import (
	"errors"
	"os"
)

// Runs は、matomezu run がこの OS で動くか
const Runs = false

// Run は、Windows では起動せずに断る
func Run(args []string, dir string, opts Options) (int, error) {
	return 1, errors.New("matomezu run is not available on Windows")
}

// ownedBySelf は、Windows では確かめない（Run が動かないので、ソケットは置かれない）
func ownedBySelf(os.FileInfo) bool { return false }
