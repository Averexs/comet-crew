# Cosmic Crew

A peaceful space exploration game for the browser that you play together. Fly between eight little worlds and the Sun, land, walk around, make friends with the animals, and find 67 star crystals to relight the lighthouse in space.

![The start screen](docs/start.jpg)

- **Nobody can lose.** There are no enemies, no damage and no timer. Ships bounce softly off anything they touch.
- **Play together.** Everyone who opens the plain address starts in the same home crew (up to 8 players). For a private crew, pick four other pictures and share the invite link. Crystals and animal friends are shared, and the server remembers them.
- **Safe to put online.** There is no chat and no typing. Names come from a built-in list, and there is no list of crews to browse.
- **Easy for young players.** Press a number to fly to a world by itself, press E to do the thing on the button, and messages can be read out loud.

| | |
|---|---|
| ![Meeting a Hopplet on Clover](docs/clover.jpg) | ![Two explorers on Button](docs/crew.jpg) |

## Try it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Open <http://localhost:8080>. To play with someone in the same house, they open `http://<your-computer's-ip>:8080` and pick the same four pictures.

## Run it on a server with Docker

You don't need to clone this repo. Save this as `docker-compose.yml` in an empty folder:

```yaml
services:
  cosmic-crew:
    image: ghcr.io/averexs/cosmic-crew:latest
    container_name: cosmic-crew
    restart: unless-stopped
    ports:
      - "8090:8080"      # 8090, so it can sit next to Prisma Sky on 8080
    volumes:
      - comet-data:/data # saved progress (keep this name, or progress starts over)
volumes:
  comet-data:
```

Then start it:

```bash
docker compose up -d
```

It runs on port **8090**, on regular PCs and on a Raspberry Pi. Progress is kept in the `comet-data` volume. To update, run `docker compose pull && docker compose up -d`.

To build the image yourself from a clone, run `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.

### Behind a web address

It works behind any normal proxy. Movement is smoothest over a WebSocket (at `ws`, next to the page), and if the proxy blocks that, the game switches to ordinary web requests (at `live`) by itself. Caddy, Traefik and Cloudflare Tunnel pass WebSockets on their own. In Nginx Proxy Manager, turn on **Websockets Support**. For plain nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:8090;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
}
```

It also works in a subfolder such as `example.com/cosmic/` if the proxy strips the folder name.

## Controls

| Key | In the ship | On foot |
|---|---|---|
| Mouse | Steer | Hold the button to walk, and steer |
| Drag with the right mouse button, or hold C and move the mouse | Look around | Look around |
| W, or hold the mouse button | Go | Walk |
| A / D | Turn | Turn |
| Arrow keys | Steer | Walk and turn |
| S | Back up | Walk backward |
| Space | Go super fast | Jump, hold to fly with the jetpack |
| Shift | | Run |
| E | Land, say hi, ring the bell | Say hi, fly, call your ship |
| 0 to 9 | Fly to a place by itself | Take off and fly there |
| Q / F | Wave / fireworks | Wave / fireworks |
| B, H, Esc | Friends book, show the keys, menu | Same |

On a phone or tablet, the left thumb steers with the joystick, the buttons on the right go, go fast and jump, dragging on the right side looks around, and the yellow planet button picks a place to fly to. Add the page to your home screen to play it full screen.

### Game controllers

Xbox, PlayStation, Switch and Steam Deck controls work as soon as you press something. The hints on screen switch to match.

| Control | In the ship | On foot |
|---|---|---|
| Left stick | Steer | Walk and turn, all the way forward to run |
| Right stick | Look around | Look around |
| A or right trigger | Go | Jump, hold to fly with the jetpack |
| RB | Go super fast | |
| Left trigger | Back up | |
| X | Land, say hi, ring the bell | Say hi, fly, call your ship |
| Y / B | Wave / fireworks | Wave / fireworks |
| D-pad left and right, then A | Pick a world or a friend and fly there | Same |
| D-pad up, View, Menu | Show the buttons, friends book, menu | Same |

To swap up and down on the left stick while flying, tick **Flip up and down when flying** in the menu. It is remembered on each device and works for the on-screen joystick too.

In the menus, move with the stick or d-pad, choose with A and go back with B.

On a Steam Deck, open the game in a browser and set its controller layout in Steam to **Gamepad with Mouse Trackpad**. If something doesn't respond, choose **Test controller** in the menu to see what the game receives. If Chrome from the Discover app doesn't notice the controls, run this once in Desktop Mode and restart Chrome: `flatpak --user override --filesystem=/run/udev:ro com.google.Chrome`

Click a friend's name at the top right to fly to them.

## If friends can't see each other

- Both players need the same four pictures. They show at the top right while you're alone, and in the menu. If they differ, open the same invite link on both computers.
- If it says "Can't reach the game server", the proxy or server is blocking the connection. Open `/health` on your site: it should show the version and how many players are connected.
- After an update, reload the page on every computer.

If the log says "Could not save crews", the game can't write to its data folder. Current images fix the folder's owner by themselves when they start. If you set `user:` in your compose file, that user needs to own the folder.

## Keeping it safe

- **Decide who can open it.** The game has no passwords, so anybody with the address can join. To keep it to family and friends, put a login in front, for example Cloudflare Access.
- **Only publish the port where it's needed.** With Cloudflare Tunnel on the same computer, use `"127.0.0.1:8090:8080"`.
- One visitor can have up to 24 connections at a time (a home usually counts as one visitor), other websites can't connect to the game, and browsers are told to run only the game's own files.

### Bringing back lost progress

The game makes a copy of everyone's progress once a day when something has changed (the last 14 are kept), and another whenever a crew starts over. They are in the `backups` folder next to `crews.json`. To see them:

```
docker exec cosmic-crew node server/restore.js
```

Then add the number of the one you want, for example `docker exec cosmic-crew node server/restore.js 3`. Nobody has to stop playing, and anything found since then is kept.

These copies are on the same disk as the game, so also copy the save folder somewhere else now and then.

## Settings for the server

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8080` | Port to listen on |
| `DATA_DIR` | `./data` | Where `crews.json` is saved |

## How it's built

- `public/` is the whole game: plain JavaScript modules and [three.js](https://threejs.org), with no build step. Planets, plants, animals, ships, music and sound effects are all made by code, so there are no audio files. The ships and the astronaut are the exception. The four ships come from the [Ultimate Space Kit](https://quaternius.com/packs/ultimatespacekit.html) by Quaternius (CC0, public domain), packed into `ship-data.js`. Thank you, Quaternius! The astronaut, with its bones and moves, was modeled by Averexs and is packed into `astronaut-data.js`.
- `public/js/world.js` is the map: worlds, animals, names and colors. The server uses it too.
- `public/js/planets.js` shapes the worlds and holds the ground, water and sky shaders. `materials.js` and `models.js` hold the rest of the shaders and models.
- `server/index.js` serves the files, passes messages between players and saves progress.
- `npm test` tests the server. `npm run vendor` rebuilds the bundled three.js after an upgrade. `npm run solo` packs a one-player version into a single HTML file.

The font is [Grandstander](https://github.com/tyfromtheinternet/Grandstander) (SIL Open Font License).
