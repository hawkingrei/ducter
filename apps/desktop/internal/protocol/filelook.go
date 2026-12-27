package protocol

import "encoding/json"

// D1180: what a file is, before it is opened, worked out once by the home
// (packages/protocol/src/file-look.ts): a page is a picture of itself, a
// change the files it touches, an archive what's inside.

// FileLook is the home's answer; Kind "none" where it has none.
type FileLook struct {
	Kind  string     `json:"kind"`
	Pic   *MediaRef  `json:"pic,omitempty"`
	Title string     `json:"title,omitempty"`
	Lines []string   `json:"lines,omitempty"`
	Files []LookFile `json:"files,omitempty"`
	N     int        `json:"n,omitempty"`
	Add   int        `json:"add,omitempty"`
	Del   int        `json:"del,omitempty"`
}

// LookFile is one file of a change (Add, Del) or an archive (Bytes).
type LookFile struct {
	Path  string `json:"path"`
	Add   int    `json:"add,omitempty"`
	Del   int    `json:"del,omitempty"`
	Bytes int64  `json:"bytes,omitempty"`
}

// The kinds of look.
const (
	LookPage    = "page"
	LookChanges = "changes"
	LookArchive = "archive"
	LookNone    = "none"
)

// LookKind is which look the home works out for a file ("" for none).
func (m MediaRef) LookKind() string {
	ext := extOf(m.Name)
	switch {
	case m.Type == "text/html":
		return LookPage
	case m.Type == "text/plain" && (ext == "diff" || ext == "patch"):
		return LookChanges
	case m.Type == "application/zip" && (m.Name == "" || ext == "zip"):
		return LookArchive
	}
	return ""
}

// ReadLook is a home's answer, checked: anything else is no look.
func ReadLook(b []byte) FileLook {
	var l FileLook
	if json.Unmarshal(b, &l) == nil && (l.Kind == LookPage || ((l.Kind == LookChanges || l.Kind == LookArchive) && len(l.Files) > 0)) {
		return l
	}
	return FileLook{Kind: LookNone}
}
