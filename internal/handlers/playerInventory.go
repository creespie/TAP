package handlers

import (
	"encoding/json"
	"fmt"
	"os"
	"sort"
	"tap/internal/log"
	"tap/internal/world"
	"strconv"
)

func HandleInventory(w *world.World, player *world.Player) {
	itemz := make([]string, 0, len(player.Inventory))
	for _, item := range player.Inventory {
		itemz = append(itemz, item.Id)
	}
	sort.Strings(itemz)

	data, err := json.Marshal(itemz)
	if err != nil {
		fmt.Fprintln(os.Stderr, "inventory: marshal:", err)
		Send(player, "ERR 500 INTERNAL_ERROR")
		return
	}
	Send(player, "OK "+string(data))
}

func HandleEquipment(w *world.World, player *world.Player) {
	itemz := make([]string, 0, len(player.Equipment))
	for _, item := range player.Equipment {
		itemz = append(itemz, item.Id)
	}
	sort.Strings(itemz)

	data, err := json.Marshal(itemz)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Equipment: marshal:", err)
		Send(player, "ERR 500 INTERNAL_ERROR")
		return
	}
	Send(player, "OK "+string(data))
}

func HandleEquip(w *world.World, player *world.Player, itemId string) {
	item := FindItem(player.Inventory, itemId)
	if item == nil {
		Send(player, "ERR 404 ITEM_NOT_FOUND")
		return
	}
	if !equippable[item.Category] {
		Send(player, "ERR 408 ITEM_NOT_EQUIPPABLE")
		return
	}
	old := player.Equipment[item.Category] // cosa c'era prima (o nil)
	player.Equipment[item.Category] = item // metti il nuovo
	delete(player.Inventory, item.ItemNumber)
	if old != nil {
		player.Inventory[old.ItemNumber] = old // il vecchio torna nell'inventario
	}
	logger.World("item_equipped", "player", player.Name, "item", item.Id)
	Send(player, "OK equipped="+item.Id)
}

func HandleUnequip(w *world.World, player *world.Player, arg string) {
	item := FindItem(EquippedItems(player), arg)
	if item == nil {
		Send(player, "ERR 404 ITEM_NOT_EQUIPPED")
		return
	}
	delete(player.Equipment, item.Category)
	player.Inventory[item.ItemNumber] = item
	logger.World("item_unequipped", "player", player.Name, "item", item.Id)
	Send(player, "OK unequipped="+item.Id)
}

func HandleUse(w *world.World, player *world.Player, itemId string) {
	item := FindItem(player.Inventory, itemId)
	if item == nil {
		Send(player, "ERR 404 ITEM_NOT_FOUND")
		return
	}
	if item.Category != world.Consumable {
		Send(player, "ERR 411 ITEM_NOT_CONSUMABLE")
		return
	}
	if player.Stats.Health == player.Stats.MaxHealth {
		Send(player, "ERR 412 HEALTH_ALREADY_AT_MAX")
		return
	}
	delete(player.Inventory, item.ItemNumber)
	player.Stats.Health += item.Stat
	if player.Stats.Health > player.Stats.MaxHealth {
		player.Stats.Health = player.Stats.MaxHealth
	}
	logger.World("item_consumed", "player", player.Name, "item", item.Id)
	Send(player, "OK hp="+strconv.Itoa(player.Stats.Health))
}
