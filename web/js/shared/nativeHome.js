// Local-only helper for the Compose menu. Never return account IDs, keys or game state.
import "../games/bluffCore.js";
import "../games/mahjongCore.js";
import "../games/gamblerCore.js";
import { cachedSlotClient } from "./profileClient.js";
import { modes, SaveSlots } from "./saveSlots.js";

let owner, lastId;
window.readNativeShelf = (base, operation, mode) => {
  try {
    const client = cachedSlotClient(base);
    const slots = new SaveSlots(client, window.localStorage);
    const sameOwner = owner === slots.owner();
    if (operation === "pin" && sameOwner && modes.includes(mode)) slots.toggleFavorite(mode);
    const { latest, skipped, entries, favorites } = slots.shelf();
    const changed = operation !== "read" && (!sameOwner || (operation === "resume" &&
      (!latest || latest.mode !== mode || latest.id !== lastId)));
    owner = slots.owner();
    lastId = latest?.id;
    return {
      latest: latest && { mode: latest.mode, info: latest.info.slice(0,100), at: latest.at, status: latest.status },
      recent: entries.slice(0,3).map(entry => entry.mode), favorites, skipped, changed
    };
  } catch {
    return { unavailable: true };
  }
};
