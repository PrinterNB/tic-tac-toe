# Tic Tac Toe

A modern, self-contained browser Tic Tac Toe game with local multiplayer, single-player AI, and an online multiplayer mode backed by Cloudflare Workers and Durable Objects. The local modes remain lightweight and dependency-free, while the online flow runs through Wrangler.

## Key Features

- Clean main menu with a mobile-friendly responsive layout and a tic-tac-toe favicon
- Three play modes: local Human vs Human, Human vs AI, and Online Multiplayer
- Board sizes: 3x3, 4x4, 5x5, and 6x6, with adaptive winning lengths based on board size
- Three AI difficulty settings: Easy (random), Medium (mixed), and Hard (minimax)
- Online multiplayer with unique usernames, live lobby presence, invite-based matches, one-time room codes, live board-size syncing, and graceful "opponent left" handling
- Mobile invite banner in the lobby plus shareable invite links on online matches
- Controls for resetting the game and returning to the menu on every game screen
- Dark and light themes with a site-wide toggle (remembered across visits)
- Keyboard-accessible boards: cells can be focused and played with Enter or Space

## Quick Start

Local modes (Human vs Human, Human vs AI) work by opening `index.html` directly in a browser. Online Multiplayer needs the Worker backend, so run it through Wrangler:

```
npx wrangler dev
```

then open the printed local URL.

1. Choose a mode: Human vs Human, Human vs AI, or Online Multiplayer.
2. In Human vs Human, select a board size from the dropdown (3-6).
3. In Human vs AI, select a difficulty level (Easy, Medium, Hard) and play.
4. Use `Reset Game` to restart and `Back to Menu` to return.
5. Use the theme toggle (top-right, on every page) to switch between dark and light mode.
6. In Online Multiplayer, enter a unique username, invite a player from the live list, accept incoming invites from the mobile banner or invite list, or generate a code for a private room.
7. When a code room is open, use the copy invite link button on the match screen to share `?join=CODE` with someone else. Arriving with `?join=CODE` auto-fills and auto-joins once you are registered.

## Board Sizes & Winning Rules

- 3x3 -> 3 in a row to win
- 4x4 -> 4 in a row to win
- 5x5 -> 4 in a row to win
- 6x6 -> 5 in a row to win

Note: the Human vs AI HTML/UI does not include a board-size selector, and the AI script defaults to a 3x3 board (`ai-game-script.js` currently sets `boardSize = 3`). The AI logic includes safeguards to limit recursion depth on larger boards, but the default AI mode is best experienced on 3x3.

## AI Behaviour

- Easy: picks a random available move.
- Medium: mixes random and minimax choices, roughly 50/50, so it is challenging but not perfect.
- Hard: uses a minimax implementation with a depth cap to choose optimal moves; on small boards this is effectively unbeatable, but performance may be limited on larger boards.

## Files

- `index.html` - Main menu and navigation
- `human-vs-human.html` - Local two-player game UI
- `human-vs-ai.html` - Single-player UI with difficulty controls
- `online-multiplayer.html` - Online lobby for usernames, invites, and room codes
- `online-game.html` - Online match board view with invite-link copying for code rooms
- `styles.css` - Shared styling: design tokens, dark/light themes, menu, game screens, and the mobile invite banner
- `theme.js` - Theme toggle logic (dark/light, persisted in localStorage)
- `game-script.js` - Human vs Human game logic, including board rendering, win/draw logic, and the board-size selector
- `ai-game-script.js` - Human vs AI logic, including minimax, difficulty modes, and AI move handling
- `online-shared.js` - Helpers shared by the online lobby and match pages (API fetch wrapper, invite-link building)
- `online-multiplayer-script.js` - Lobby registration, live lobby polling, invite flow, and room-code creation/joining
- `online-game-script.js` - Online match rendering, turn submission, and invite-link copying
- `worker.js` - Cloudflare Worker and Durable Object lobby/game state handler
- `wrangler.jsonc` - Wrangler configuration for the Worker, assets binding, and Durable Object migration
- `favicon.svg` - Tic-tac-toe board favicon used in the browser tab

## Notes for Developers

- The win/draw logic supports variable board sizes and uses an adjustable `winningLength` derived from the selected `boardSize`.
- `ai-game-script.js` contains a `minimax` function with a depth guard that returns a neutral score when depth > 10 to prevent excessive recursion on larger boards.
- `ai-game-script.js` sets `boardSize = 3` by default. To enable AI on larger boards, add a selector to the AI UI and wire it to the script, using `game-script.js` as a reference implementation.

## Live Demo

The game is currently hosted at: http://tictactoe.parkerbrown.photos

## Browser Support

Works in modern browsers, including Chrome, Firefox, Safari, and Edge. No build tools are required; open `index.html` directly.

## Customization

- Visual tweaks: edit `styles.css`.
- Gameplay rules or board sizes: edit `game-script.js` and `ai-game-script.js`.
- Online multiplayer behavior lives in `online-multiplayer-script.js`, `online-game-script.js`, and `worker.js`.
- Wrangler serves the site through `worker.js`, with `wrangler.jsonc` defining the `ASSETS` binding and the `LOBBY` Durable Object.

## Online Multiplayer Notes

- Username values must be unique among currently connected players.
- Clicking a player in the live lobby creates a pending invite.
- Incoming invites appear in a mobile-friendly banner at the top of the lobby, along with the invite list.
- Generating a code creates a one-time private room. A room code is removed as soon as someone joins it.
- The lobby shows each player’s selected board size, and changing your size updates the lobby live for others without a refresh.
- The online match board uses the same board-size rules as the local Human vs Human mode (sizes 3-6).
- Code-room matches can generate a shareable invite link from the match screen.
- If an opponent leaves mid-match, the remaining player sees a "left the game" notice instead of an error; the room is cleaned up automatically once everyone is gone.
- Lobby and match screens refresh by polling (every 2.5s and 1.5s respectively); there is no persistent WebSocket connection.
- Security note: player identity is a client-generated ID stored in the browser, not an authenticated account. This is fine for casual play with friends, but a determined player could impersonate another ID. Treat room links and codes as the access control they are.
- For local development and deployment, use Wrangler so the Worker, assets binding, and Durable Object bindings are available.

## Contributing

Contributions are welcome. Please open issues or pull requests with clear descriptions of any changes.

---
_Minimal, dependency-free project intended for learning and quick demos._
