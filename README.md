# Frosted Triggers

Laser tag through your phone camera. Play at https://frostedtriggers.vercel.app

Runs in the browser on Android phones, iPhones, foldables and tablets, and installs to the home screen.

- Aim with the phone and tap anywhere to shoot. Head, body and limb hits score differently.
- Six weapons, limited ammo, reloads, recoil, armor, med kits and timed power-ups, all bought with the points you score.
- Frag grenades, flashbangs and molotovs. Hold the button, tilt to move the landing spot, let go to throw. Everyone near it sees it coming.
- Incoming fire and grenades are drawn from where the other player really is.
- Solo or team matches for up to 8 players, and practice against AR drones on your own.

## How it works

- **Finding players:** MediaPipe's body detector runs on the phone. Camera pictures are never sent anywhere.
- **Telling players apart:** before a match, one phone scans each player's outfit. Shots at anyone who doesn't match count as misses.
- **Knowing where people are:** GPS, counted steps, the compass and camera sightings are combined (`src/field.ts`). Positions go only to phones in the match. GPS is good to a few metres outdoors and poor indoors.
- **Multiplayer:** the host's phone is the referee (`src/rules.ts`). Phones connect directly over WebRTC; PeerJS's public service only introduces them. Some mobile networks block direct connections, so use the same Wi-Fi or a hotspot.
- **Balance:** every damage, price and timing number is in `src/catalog.ts`.

## Run it

    npm install
    npm run dev      # http://localhost:5199
    npm test
    npm run build    # finished site in dist/

Phones only allow the camera on `https://` addresses (or `localhost`), so put `dist/` on any HTTPS host to play.

On a computer: move the mouse to look, click to shoot, right-click to aim, R reload, B shop, Q switch weapon, G throw, F next grenade type, WASD to walk.

## Weapon models

The repo's licence covers the game, not these models. The models are by NanouJune, Rotuma, AnDruXa-SnaJper, 8sianDude and DJMaesen on Sketchfab, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and were changed for this game. Titles and links are in `src/credits.ts` and on the Credits page. To rebuild `public/guns/`, put the originals in `models-original/`, run `tools/convert-pistol.py`, then `tools/prepare-guns.py` in Blender for each weapon.
