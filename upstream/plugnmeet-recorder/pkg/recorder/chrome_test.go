package recorder

import "testing"

func TestRedactJoinURL(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{
			name: "access_token value is masked but URL stays navigable-shaped",
			raw:  "https://meet.example.com/?access_token=eyJhbGciOiJIUzI1NiJ9.payload.signature",
			want: "https://meet.example.com/?access_token=REDACTED",
		},
		{
			name: "extra client params appended to the token value are preserved as query values",
			raw:  "https://meet.example.com/?access_token=eyJhbGciOiJIUzI1NiJ9.payload.signature&room_av_only=1",
			want: "https://meet.example.com/?access_token=REDACTED&room_av_only=1",
		},
		{
			name: "no query is left untouched",
			raw:  "https://meet.example.com/",
			want: "https://meet.example.com/",
		},
		{
			name: "other query values are kept",
			raw:  "https://meet.example.com/?foo=bar&access_token=abc.def.ghi&baz=qux",
			want: "https://meet.example.com/?access_token=REDACTED&baz=qux&foo=bar",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := redactJoinURL(tt.raw); got != tt.want {
				t.Errorf("redactJoinURL(%q) = %q, want %q", tt.raw, got, tt.want)
			}
		})
	}
}
