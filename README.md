# Mythvale Online — Pass 01

This project adds the first real online layer to the existing Mythvale game.
It keeps the game client in **one HTML file** (`public/index.html`) and adds a small Node.js WebSocket server.

## What works in this pass

- Players can join the same named world room (default: `havenfall`).
- Players in the same room see one another in the 3D world, minimap, and Canvas fallback.
- Remote player characters use their selected race, class, outfit color, hair color, build, and appearance.
- Player positions are sent at 10 updates per second and smoothly interpolated locally.
- Room chat is shared with everyone in the room.
- Players are removed from the world when they disconnect.
- `GET /health` reports the server and room/player counts.
- The existing single-player game and local saves remain available.

## Important scope note

This is **Online Co-op Foundation Pass 01**, not yet the finished persistent MMORPG. Movement snapshots are bounded and validated, but the client still runs the existing local simulation. Enemy health, NPC/world state, quest completion, loot, trading, accounts, guilds, and persistent shared world state are not yet server-authoritative or shared in this pass. Those should be migrated to server-side room state in later iterations before competitive or public progression is enabled.

## Run locally

You need Node.js 22 or newer and an internet connection for the first dependency install.

1. Open a terminal in this project folder.
2. Run `npm install`.
3. Run `npm start`.
4. Open `http://localhost:2567` in Chrome.
5. Open a second browser window (or another device on the same deployed site) and join the same room code.

To test with a friend over the internet, deploy the project first; `localhost` only refers to your own device.

## Deploy on Render

The included `render.yaml` is a Render Blueprint for a Node.js Web Service. You can also create the service manually:

- Build command: `npm install`
- Start command: `npm start`
- Node runtime: 26.15.1 (also pinned in `.node-version`)

Connect the repository to a Render **Web Service**, not a static site. The same service serves the HTML game and the `/ws` WebSocket endpoint. On HTTPS hosting the client automatically uses secure `wss://`. After deployment, share the service URL and the room code with your friends.

## Files

- `public/index.html` — complete Mythvale game client (single HTML file)
- `server.js` — shared-world room and chat server
- `package.json` — start script and WebSocket dependency
- `render.yaml` — deployment blueprint
- `.node-version` — pinned Node runtime version

## Next multiplayer milestones

1. Move enemy/creature health and respawns into room state.
2. Make combat requests server-validated and broadcast damage/death/loot.
3. Share interactive world flags, puzzle states, dungeon doors, and gathering nodes.
4. Add server-side character saves and account identity.
5. Add trade, party, guild, and persistent world systems.

## Safety / abuse protections in this prototype

- Server generates player IDs.
- Room codes and names are sanitized.
- Message size, room size, and chat rate are limited.
- WebSocket heartbeat detects stale connections.
- There is no authentication and client-originated movement is not a full anti-cheat authority. Do not use this pass for valuable purchases or competitive progression.
