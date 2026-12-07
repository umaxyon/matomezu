//go:build !windows

package main

import "errors"

// changeUserPath は、Windows でだけ利用者の PATH を変える（install.ps1 で入れるのは Windows だけ）
func changeUserPath(func(string) string) error {
	return errors.New("only on Windows")
}
