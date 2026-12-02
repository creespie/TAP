package handlers

import (
	"fmt"
	"tap/internal/log"
	"tap/internal/world"
)

func HandleQuest(w *world.World, player *world.Player, npcName string) {
	npc := FindNpc(player.CurrentRoom, npcName)
	if npc == nil {
		Send(player, "ERR 404 NPC_NOT_FOUND")
		return
	}
	if npc.Quest == nil {
		Send(player, "ERR 406 NO_QUEST_AVAILABLE")
		return
	}
	def := npc.Quest
	q, has := player.Quests[def.Id]

	// first time: accept automatically
	if !has {
		for _, req := range def.Requires {
			done, ok := player.Quests[req]
			if !ok || !done.Completed {
				Send(player, "ERR 412 QUEST_LOCKED")
				return
			}
		}
		q = *def
		player.Quests[def.Id] = q
		logger.Quest(player.Name, q.Id, "accepted")
		sendQuest(player, q, "active", fmt.Sprintf("%d/%d", questProgress(player, q), q.Count))
		return
	}

	if q.Completed {
		Send(player, "ERR 406 NO_QUEST_AVAILABLE")
		return
	}

	have := questProgress(player, q)
	if have < q.Count {
		logger.Quest(player.Name, q.Id, "checked", q.Reward)
		sendQuest(player, q, "active", fmt.Sprintf("%d/%d", have, q.Count))
		return
	}

	// objective reached: deliver and reward
	if q.Type == world.Fetch {
		removeItems(player.Inventory, q.Target, q.Count)
	}
	if q.Reward != "" {
		inst := w.NewItem(q.Reward)
		player.Inventory[inst.ItemNumber] = inst
	}
	q.Completed = true
	player.Quests[def.Id] = q
	logger.Quest(player.Name, q.Id, "completed", "reward", q.Reward)
	sendQuest(player, q, "completed", "")
}

func HandleQuests(w *world.World, player *world.Player) {
	sendQuestList(player)
}

func HandleAbandonQuest(w *world.World, player *world.Player, questId string) {
	if len(player.Quests) == 0 {
		Send(player, "ERR 404 YOU DON'T HAVE ANY QUESTS")
		return
	}
	q, ok := FindQuest(player.Quests, questId)
	if !ok {
		Send(player, "ERR 404 NO_MATCHING_QUEST_ID_IN_QUESTS")
		return
	}
	if q.Completed {
		Send(player, "ERR 412 QUEST_ALREADY_COMPLETED")
		return
	}
	delete(player.Quests, q.Id)
	logger.Quest(player.Name, q.Id, "abandoned")
	Send(player, "OK")
}
