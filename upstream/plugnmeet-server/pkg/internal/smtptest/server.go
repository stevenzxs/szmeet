// Package smtptest provides a tiny local SMTP server for integration-style
// tests that exercise the real delivery path without external network access.
package smtptest

import (
	"bufio"
	"encoding/base64"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Message struct {
	From     string
	To       string
	Data     string
	AuthUser string
	AuthPass string
}

type Server struct {
	ln       net.Listener
	wantUser string
	wantPass string

	mu         sync.Mutex
	rejectRcpt bool
	dataReply  string
	messages   []Message
}

func New(wantUser, wantPass string) (*Server, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	s := &Server{ln: ln, wantUser: wantUser, wantPass: wantPass}
	go s.serve()
	return s, nil
}

func (s *Server) Addr() (string, int) {
	host, portStr, err := net.SplitHostPort(s.ln.Addr().String())
	if err != nil {
		return "127.0.0.1", 0
	}
	port, _ := strconv.Atoi(portStr)
	return host, port
}

func (s *Server) Close() error {
	return s.ln.Close()
}

func (s *Server) SetRejectRcpt(reject bool) {
	s.mu.Lock()
	s.rejectRcpt = reject
	s.mu.Unlock()
}

func (s *Server) SetDataReply(reply string) {
	s.mu.Lock()
	s.dataReply = reply
	s.mu.Unlock()
}

func (s *Server) Messages() []Message {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Message, len(s.messages))
	copy(out, s.messages)
	return out
}

func (s *Server) serve() {
	for {
		conn, err := s.ln.Accept()
		if err != nil {
			return
		}
		go s.handle(conn)
	}
}

func (s *Server) handle(conn net.Conn) {
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(10 * time.Second))
	r := bufio.NewReader(conn)
	w := bufio.NewWriter(conn)
	write := func(line string) bool {
		if _, err := w.WriteString(line + "\r\n"); err != nil {
			return false
		}
		return w.Flush() == nil
	}
	if !write("220 localhost ESMTP") {
		return
	}

	var msg Message
	var dataLines []string
	inData := false
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		if inData {
			if line == "." {
				inData = false
				msg.Data = strings.Join(dataLines, "\r\n")
				s.mu.Lock()
				reply := s.dataReply
				if reply == "" {
					s.messages = append(s.messages, msg)
					reply = "250 OK"
				}
				s.mu.Unlock()
				dataLines = nil
				if !write(reply) {
					return
				}
				continue
			}
			if strings.HasPrefix(line, "..") {
				line = line[1:]
			}
			dataLines = append(dataLines, line)
			continue
		}

		upper := strings.ToUpper(line)
		switch {
		case strings.HasPrefix(upper, "EHLO"), strings.HasPrefix(upper, "HELO"):
			if !write("250-localhost") || !write("250 AUTH PLAIN") {
				return
			}
		case strings.HasPrefix(upper, "AUTH PLAIN"):
			fields := strings.Fields(line)
			if len(fields) < 3 {
				if !write("535 Authentication failed") {
					return
				}
				continue
			}
			raw, err := base64.StdEncoding.DecodeString(fields[2])
			if err != nil {
				if !write("535 Authentication failed") {
					return
				}
				continue
			}
			parts := strings.Split(string(raw), "\x00")
			user, pass := "", ""
			if len(parts) >= 3 {
				user, pass = parts[1], parts[2]
			}
			if s.wantUser != "" && (user != s.wantUser || pass != s.wantPass) {
				if !write("535 Authentication failed") {
					return
				}
				continue
			}
			msg.AuthUser, msg.AuthPass = user, pass
			if !write("235 Authentication successful") {
				return
			}
		case strings.HasPrefix(upper, "MAIL FROM:"):
			msg.From = strings.TrimSpace(line[len("MAIL FROM:"):])
			if !write("250 OK") {
				return
			}
		case strings.HasPrefix(upper, "RCPT TO:"):
			msg.To = strings.TrimSpace(line[len("RCPT TO:"):])
			s.mu.Lock()
			reject := s.rejectRcpt
			s.mu.Unlock()
			if reject {
				if !write("550 mailbox unavailable") {
					return
				}
			} else if !write("250 OK") {
				return
			}
		case upper == "DATA":
			if !write("354 End data with <CR><LF>.<CR><LF>") {
				return
			}
			inData = true
		case upper == "QUIT":
			write("221 Bye")
			return
		case upper == "RSET", upper == "NOOP":
			write("250 OK")
		default:
			write("250 OK")
		}
	}
}
