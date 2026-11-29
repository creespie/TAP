package main

import (
	"bufio"
	_ "embed"
	"flag"
	"fmt"
	"net/http"
	"os"
	"net"
	"strings"
)

//go:embed index.html
var indexHTML []byte
var gameServer string

func serveIndex(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(indexHTML)
}

func serveEvents(w http.ResponseWriter, r *http.Request){
	conn, err := net.Dial("tcp", gameServer)
	if err != nil {
		http.Error(w, "cannot reach game server", http.StatusBadGateway)
		return
	}
	defer conn.Close()
	go func() {
			<-r.Context().Done()
			conn.Close()
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}
	reader := bufio.NewReader(conn)
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			return // il server ha chiuso, o la connessione è stata chiusa
		}
		fmt.Fprintf(w, "data: %s\n\n", strings.TrimRight(line, "\r\n"))
		flusher.Flush()
	}
}

func main() {
	server := flag.String("server", "localhost:4242", "Server address")
	listen := flag.String("listen", "localhost:8080", "Local page to load the GUI")
	flag.Parse()

	gameServer = *server
	http.HandleFunc("/events", serveEvents)
	http.HandleFunc("/", serveIndex)
	fmt.Printf("game server: %s\nopen http://%s in your browser\n", *server, *listen)
	if err := http.ListenAndServe(*listen, nil); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}
