package handlers

import (
	"fmt"
	"net"
	"strings"
	"tap/internal/log"
	"tap/internal/world"
	"unicode"
	"unicode/utf8"
)

func HandleConnect(conn net.Conn, name string, w *world.World) {

	//validazione username
	if !utf8.ValidString(name) ||
		name == "" ||
		len(strings.Fields(name)) != 1 ||
		strings.IndexFunc(name, unicode.IsControl) >= 0 {
		logger.Warn(name  + "name already in use for :" + conn.RemoteAddr().String())
		fmt.Fprintln(conn, "ERR 400 BAD_REQUEST")
		return
	}

	//check se lo username siste gia
	if _, exists := w.Players[name]; exists {
		logger.Warn(name  + "already exist for:" + conn.RemoteAddr().String())
		fmt.Fprintln(conn, "ERR 201 NAME_IN_USE")
		return
	}

	//creamo il plauyer
	player := &world.Player{
		Connection: conn,
		Name:       name,

		Stats: world.Stats{
			Health:    world.PlayerStartingHealth,
			MaxHealth: world.PlayerStartingHealth,
			Attack:    world.BaseAttackDamage,
			Speed:     world.PlayerStartingSpeed,
			Defense:   world.PlayerStartingDefense,
			Luck:      world.PlayerStartingLuck,
		},

		Inventory: make(map[int]*world.Object),
		Quests:    make(map[string]world.Quest),
		Invites:   make(map[string]*world.Group),
		Equipment: make(map[world.Category]*world.Object),
		Target:    nil,

		CurrentRoom: w.StartRoom,
		Outbox:      make(chan string, world.OutboxSize),
		TalkIndex:   make(map[string]int),
	}
	go func(p *world.Player) {
		for line := range p.Outbox {
			if _, err := fmt.Fprintln(p.Connection, line); err != nil {
				p.Connection.Close()
			}
		}
		p.Connection.Close()
	}(player)

	//risposta al client
	Send(player, "OK connected")
	SendToAll(w.StartRoom.Players, "EVT ROOM PRESENCE ENTER "+name)
	//registmo il player nel modno
	w.Players[name] = player
	w.StartRoom.Players[name] = player
	logger.Logged(name, conn.RemoteAddr().String())
	broadcastStats(w)
}
