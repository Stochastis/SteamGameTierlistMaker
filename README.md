# Game Tier List Maker

A small tier list maker for your Steam library plus any other games. It runs on your own computer and has no dependencies to install.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer.

Double-click **`Start Tier List.cmd`**, or run this in a terminal in this folder:

```powershell
node server.js
```

Then open <http://localhost:3000>. Press Ctrl+C in the terminal (or close its window) to stop.

## Import your Steam library

1. Get a Steam Web API key at <https://steamcommunity.com/dev/apikey>. You can enter anything for the domain, e.g. `localhost`. Steam only gives keys to accounts that have spent at least $5.
2. In Steam, set **Profile → Edit Profile → Privacy Settings → Game details** to **Public**.
3. Click **Import Steam library** and enter your SteamID64 (or your profile URL or custom URL name) and the key.

Importing again later adds games you bought since and updates playtime. Games you've already ranked stay where they are.

### What happens to the API key

The page sends the key to the local server, which uses it for that one request to Steam over HTTPS. The key isn't written to disk, logged or kept in the browser, and the field is emptied after a successful import. Steam keeps the key valid until you revoke it on the same Steam page, so you can revoke it after importing and register a new one next time.

The server only accepts connections from this computer.

## Use it

- **Rank:** drag games from **Unranked** into tiers, and drag within a tier to reorder.
- **Remove a game:** hover it and click ×, or drag it onto the trash bin that appears while dragging. Removed Steam games come back on the next import.
- **Tiers:** click a tier name to rename it. Hover a tier to change its color, move it or delete it. **+ Add tier** adds one at the bottom.
- **Non-Steam games:** click **Add game**, type a name and choose an image. You can also paste an image (Ctrl+V) or drag an image file onto the page. Without an image, the name is shown on the tile. Double-click a custom game to edit it.
- **Find games:** search Unranked, hide games you've barely played, and sort by name, playtime or date added.
- **Title:** click it to rename the list.

Your list saves automatically in the browser. Clearing your browser data for `localhost` deletes it, so export a JSON copy if you care about it.

- **Export PNG:** an image of the ranked tiers to share.
- **Export JSON / Import JSON:** a full backup, including custom images, that you can load again later or on another computer.
- **Reset** moves everything back to Unranked. **Clear all** deletes everything. Both can be undone right afterwards.

To use a different port: `$env:PORT=3001; node server.js`
