package handlers

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"strconv"
	"strings"
	"tap/internal/log"
	"tap/internal/world"
)

type lookRoom struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Description string            `json:"description"`
	Exits       map[string]string `json:"exits"` // direzione -> id stanza
}

type lookResponse struct {
	Room       lookRoom       `json:"room"`
	Players    []string       `json:"players"`
	Items      []string       `json:"items"`
	ItemCounts map[string]int `json:"item_counts"`
	Npcs       []string       `json:"npcs"`
}

var equippable = map[world.Category]bool{
	world.Weapon: true, world.Helmet: true, world.Chestplate: true,
	world.Boots: true, world.Ring: true,
}

func HandleLook(w *world.World, player *world.Player) {
	room := player.CurrentRoom
	lRoom := lookRoom{
		ID:          room.Id,
		Name:        room.Name,
		Description: room.Description,
		Exits:       make(map[string]string),
	}
	for dir, nextRoom := range room.AccessibleRooms {
		lRoom.Exits[dir] = nextRoom.Id
	}

	players := make([]string, 0, len(room.Players))
	for name := range room.Players {
		players = append(players, name)
	}
	sort.Strings(players)
	npcs := make([]string, 0, len(room.Npc))
	for _, npc := range room.Npc {
		if npc.IsAlive {
			npcs = append(npcs, npc.Id)
		}
	}
	sort.Strings(npcs)
	counts := make(map[string]int)
	for _, obj := range room.Objects {
		counts[obj.Id]++
	}

	items := make([]string, 0, len(counts))
	for item := range counts {
		items = append(items, item)
	}
	sort.Strings(items)
	completeRoom := lookResponse{
		Room:       lRoom,
		Players:    players,
		Items:      items,
		ItemCounts: counts,
		Npcs:       npcs,
	}
	data, err := json.Marshal(completeRoom)
	if err != nil {
		fmt.Fprintln(os.Stderr, "ERR 500 INTERNAL_ERROR", err)
		Send(player, "ERR 500 INTERNAL_ERROR")
		return
	}
	Send(player, "OK "+string(data))
}

// missing flag in combat
// and missing respawn mechanic
func HandleMove(w *world.World, dir string, player *world.Player) {
	if player.Target != nil {
		Send(player, "ERR 407 IN_COMBAT")
		return
	}
	next, ok := player.CurrentRoom.AccessibleRooms[strings.ToLower(dir)]
	if !ok {
		Send(player, "ERR 301 NO_EXIT")
		return
	}
	MovePlayer(player, next)
	trySpawn(w, next)
	Send(player, "OK room="+next.Id)
}

func HandleWho(w *world.World, player *world.Player) {
	count := len(w.Players)
	Send(player, "OK players="+strconv.Itoa(count))
}

func HandleTake(w *world.World, player *world.Player, item string) {

	room := player.CurrentRoom
	foundItem := FindItem(room.Objects, item)
	if foundItem == nil {
		Send(player, "ERR 404 ITEM_NOT_FOUND")
		return
	}
	player.Inventory[foundItem.ItemNumber] = foundItem
	delete(room.Objects, foundItem.ItemNumber)
	logger.World("item_taken", "player", player.Name, "item", foundItem.Id, "room", room.Id)
	Send(player, "OK taken="+foundItem.Id)
}

func HandleDrop(w *world.World, player *world.Player, item string) {
	room := player.CurrentRoom
	foundItem := FindItem(player.Inventory, item)
	if foundItem == nil {
		Send(player, "ERR 404 ITEM_NOT_IN_INVENTORY")
		return
	}
	room.Objects[foundItem.ItemNumber] = foundItem
	delete(player.Inventory, foundItem.ItemNumber)
	logger.World("item_dropped", "player", player.Name, "item", foundItem.Id, "room", room.Id)
	Send(player, "OK dropped="+foundItem.Id)
}

func HandleTalk(w *world.World, player *world.Player, npcName string) {
	npc := FindNpc(player.CurrentRoom, npcName)
	if npc == nil {
		Send(player, "ERR 404 NPC_NOT_FOUND")
		return
	}
	if len(npc.Dialogs) == 0 {
		Send(player, "OK "+npc.Name+" has nothing to say")
		return
	}
	i := player.TalkIndex[npc.Id]
	logger.World("npc_talk", "player", player.Name, "npc", npc.Id)
	Send(player, "OK "+npc.Dialogs[i])
	player.TalkIndex[npc.Id] = (i + 1) % len(npc.Dialogs)
}

// statusResponse is the reply to STATUS. hp, max_hp and status come from
// RFC 42TAP 5.4.6; the other fields are our extension.
type statusResponse struct {
	Hp        int                       `json:"hp"`
	MaxHp     int                       `json:"max_hp"`
	Status    string                    `json:"status"` // "healthy" or "combat"
	Attack    int                       `json:"attack"`
	Defense   int                       `json:"defense"`
	Speed     int                       `json:"speed"`
	Luck      int                       `json:"luck"`
	Equipment map[world.Category]string `json:"equipment"`        // slot -> item id
	Target    string                    `json:"target,omitempty"` // npc being fought
}

func HandleStatus(w *world.World, player *world.Player) {
	s := PlayerStats(player) // base stats + equipment bonuses
	resp := statusResponse{
		Hp:        player.Stats.Health,
		MaxHp:     player.Stats.MaxHealth,
		Status:    "healthy",
		Attack:    s.Attack,
		Defense:   s.Defense,
		Speed:     s.Speed,
		Luck:      s.Luck,
		Equipment: make(map[world.Category]string),
	}
	if player.Target != nil {
		resp.Status = "combat"
		resp.Target = player.Target.Id
	}
	for slot, item := range player.Equipment {
		resp.Equipment[slot] = item.Id
	}

	data, err := json.Marshal(resp)
	if err != nil {
		fmt.Fprintln(os.Stderr, "status: marshal:", err)
		Send(player, "ERR 500 INTERNAL_ERROR")
		return
	}
	Send(player, "OK "+string(data))
}
