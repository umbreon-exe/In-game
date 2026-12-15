# RIFT.IO

A browser-based, real-time multiplayer arena game. Control a gravitational rift, absorb the city, grow in mass and outscore the other players before the three-minute round ends.

## Play locally

Requirements: Node.js 20 or newer.

Run:

    npm install
    npm start

Open http://localhost:10000 in one or more browser tabs. Each tab creates a real Socket.IO client connected to the same authoritative game server. To test with friends, expose the server on a reachable host or deploy it to Render.

For development with automatic Node restarts:

    npm run dev

## Gameplay

- Three arenas: **Neon City**, **Harbor District**, and **Verdant Grove**.
- Three-minute rounds with a short intermission before the next round.
- Up to 12 players in each live arena instance.
- Server-authoritative movement, object absorption, score, portal growth, player absorption, respawns and round results.
- Objects have size requirements. Small litter is available immediately; vehicles and buildings require a larger rift.
- Rift Surge temporarily increases movement speed and consumes energy. Energy recharges automatically.
- Keyboard, mouse-direction and touch joystick controls.
- Live ranking, minimap, player count, round summary and responsive HUD.
- Local XP, levels, wins, best score and portal skin unlocks.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | W A S D / Arrow keys | Drag the left joystick |
| Rift Surge | Hold Shift or Space | Hold SURGE |
| Pause overlay | Escape | Pause button |

## Technical architecture

- server.js — Express HTTP server and authoritative Socket.IO simulation.
- public/index.html — menu, game HUD, overlays and dialogs.
- public/styles.css — responsive visual system.
- public/game.js — canvas renderer, input handling, UI, local progression and multiplayer client.
- GET /health — lightweight health endpoint.

The server is the source of truth for game state. Clients send movement input; the server decides movement, absorption, scoring, player interactions and round timing. Players on the same selected map are matched into a shared live arena. There are no simulated bots.

## Progress and hosting notes

Player profile, XP, wins, best score, selected skin and preferences are stored in the browser's localStorage. This works across browser restarts on the same browser profile, but is not an account system and does not sync progress between devices.

The application can run as one Node web service. For a public Render deployment, use:
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Health check path: /health
- Region: Frankfurt (for central Europe)

Render's free web services can spin down when idle, so the first connection after inactivity may need a little time to wake the server. A single service instance is intentional: all players in one arena need to share the same in-memory simulation.

## Project status

The game includes playable maps, live server-backed multiplayer, round progression and local player progression. It does not currently include accounts, cross-device cloud saves, chat, a moderation system or a globally persistent leaderboard.
