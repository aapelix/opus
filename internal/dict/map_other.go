//go:build !unix

package dict

import "os"

func Map(path string) ([]byte, error) { return os.ReadFile(path) }
