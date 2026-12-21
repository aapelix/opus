package web

import (
	"encoding/json/v2"
	"strings"

	"sana/internal/stats"
)

// wordFile is the words of one first letter, served as a static file so
// that the word list costs the site no requests to its workers.
type wordFile struct {
	Letter, Path string
	Body         []byte
}

var fileNames = strings.NewReplacer("å", "aa", "ä", "ae", "ö", "oe")

func wordFiles(list []byte) []wordFile {
	var out []wordFile
	for _, p := range stats.Split(list) {
		name := "sanat-" + fileNames.Replace(p.Letter) + ".txt"
		out = append(out, wordFile{p.Letter, "/a/" + hash(p.Lines) + "/" + name, p.Lines})
	}
	return out
}

// filesJSON gives the page's script each letter and its file, in order.
func filesJSON(fs []wordFile) string {
	pairs := make([][2]string, len(fs))
	for i, f := range fs {
		pairs[i] = [2]string{f.Letter, f.Path}
	}
	b, _ := json.Marshal(pairs)
	return string(b)
}

func wordCount(fs []wordFile) int {
	n := 0
	for _, f := range fs {
		n += strings.Count(string(f.Body), "\n")
	}
	return n
}
