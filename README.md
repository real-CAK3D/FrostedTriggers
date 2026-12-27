# Frosted Triggers

Laser tag through your phone camera. Play at https://frostedtriggers.vercel.app

Runs in the browser on Android phones, iPhones, foldables and tablets, and installs to the home screen.

- Aim with the phone and tap anywhere to shoot. Head, body and limb hits score differently.
- Six weapons, limited ammo, reloads, recoil, armor, med kits and timed power-ups, all bought with the points you score.
- Smoke grenades: a 7 m cloud for 15 seconds that hides people from your crosshair and from drones. Bullets go through, and Thermal sees through it.
- Attachments: red dot, silencer, foregrip, laser and big magazine, from crates or the shop, seen on the gun and fitted from your bag.
- Pings: one tap marks the enemy, crate or place you are aiming at for your team.
- Music for the title, the lobby, the match, winning and losing.
- Every match opens with a fall from the sky: through the clouds, over the real streets and houses around you if the map is loaded, down to where you are standing, and into the phone's camera on a 3, 2, 1. Everyone lands at the same moment.
- Frag grenades, flashbangs and molotovs. Hold the button, tilt to move the landing spot, let go to throw. Everyone near it sees it coming.
- Practice drones you can hear coming: rounds ring off the metal, damaged ones trail smoke, and a kill blows up and leaves a burning wreck. In full AR they stay on your side of real walls.
- Phones line up by pointing at each other for a second or two, so everyone sees the same crates and walls. In a one against one they keep correcting themselves during the match.
- Incoming fire and grenades are drawn from where the other player really is.
- Solo or team matches for up to 8 players, and practice against AR drones on your own.
- Full AR on Android phones with Google Play Services for AR: the phone tracks its real position, sees distances, finds the floor and walls, and lets drones and players hide behind real things. Other phones use a simpler mode.
- Crates to open and share, supply drops, a compass, a live map in four looks, and a last one standing mode with a closing circle.
- A world leaderboard you only join by tapping Post.

## How it works

- **Finding players:** MediaPipe's body detector runs on the phone. Pictures used for this never leave the phone.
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

On a computer: move the mouse to look, click to shoot, right-click to aim, R reload, B shop, Q switch weapon, G throw, F grab the next grenade, WASD to walk, I bag, H bandage, C duck, E revive.

## Rules

- Shots pay by where they land: head 50, chest 25, gut 20, arm or leg 15, hand or foot 10. Each hit in a row pays 10% more, up to 50%. A tag pays 100, a headshot tag 50 on top.
- The Bag button opens your gear while the match carries on: the belt holds two frags or flashbangs in any mix, the pouch holds spare rounds, and the bag holds bandages and molotov supplies. Grab something to throw it.
- Duck cuts blast damage by 60% and halves a flashbang. You can stay down four seconds, can't shoot or throw while down, and it does nothing against fire.
- A round left in the chamber makes a reload worth one extra, except for the shotgun and machine gun.
- Realistic rules (the host picks them in the lobby, or Settings for practice): no crosshair or hit markers, 50% more damage, friendly fire, and rounds left in a dropped magazine are lost.
- In team matches, zero health puts you down for 15 seconds. A teammate within 4 m can hold Revive for 4 seconds to get you up with 40 health and no life lost.
- Hold the zone: everyone marks the same real spot before the match, and each phone measures from there. Stand in it alone for 4 seconds to take it, then stay to run up time.
- Kill cam and watching (`src/film.ts`): each phone keeps the last 2.3 seconds of small pictures in memory. They go through the host only to the player just knocked out, or to someone out of lives who is watching. Teams can only watch their own side. The host can turn it off, and each player can stop sharing in Settings. Nothing is saved.
- Fair play: walking 7 m (by footsteps) while down costs the life; three trigger pulls while out costs 30 points. Both are announced.
- The room (`src/setup.ts`): the host marks a spot while aiming at something fixed, then points the crosshair at each corner where a wall meets the floor. Distance comes from the phone's height and tilt. Everyone else stands on the same spot and aims at the same thing, which corrects their compass as well as their position. After that, phones place each other by steps from that spot, so it works indoors without GPS.
- Throws (`src/flight.ts`): the host works out the whole path once, with bounces off the floor, marked walls and the ceiling, then rolling, and sends it. Every phone replays the same path. Bottles break on the first thing they hit. A marked wall stops blasts; low cover stops them only for someone ducking. GPS drift can't carry a player through a wall: steps that would are slid along it.
- Effects (`src/effects.ts`): explosions and fire are Blender gas simulations played back as frames (`tools/render-effects.py`, then `tools/pack-effects.py`). Debris, sparks and shot-down drones fall and bounce on the floor and marked walls. Marked walls are drawn invisibly, so they hide what is behind them.
- Hits leave marks on the glass (`src/wounds.ts`): bullet holes with cracks, and blood that runs while you bleed. A bandage wipes most of the blood off; the holes stay until you lose the life or are revived. Blood stops spreading at about a third of the screen, stays thin around the crosshair, and never covers the buttons. Settings has Full, Light and Off.
- Molotovs are made, not bought: one bottle, one rag and one lighter fluid each.
- Wounds bleed until bandaged. Lost health only comes back with a new life. Bleeding out counts as a tag for whoever caused it.
- Three come-backs. The fourth time is final, and the last player or team standing gets a bonus.
- Score raises your level during the match. Levels unlock weapons and let you carry a little more.
- Guns, rounds, armor and grenades all weigh something. Over the limit you can't buy; close to it you reload slower and shake more. Packs from the shop raise the limit.
- Moving and arm or leg wounds spoil your aim. Vests cover the chest and gut only, and heavy rounds get through more.
- Crates (`src/loot.ts`, `src/crate3d.ts`): an open crate shows on everyone's map, and what you leave behind stays for the next player. Found guns need no level but still weigh the same.
- Swapping: when something in a crate is too heavy or the belt is full, the button offers what you would leave in its place. From the bag you can put down guns, throwables and bandages for anyone to pick up. Guns keep the rounds they had.
- Music (`src/music.ts`): the title is Determined Pursuit by Emma_MA, the lobby and the match are parts 1 and 2 of Electric City by Tsorthan Grove, all CC0 from OpenGameArt. `python tools/add-music.py` turns the downloads in `music-original/` (not in git) into loops without a gap at the same loudness. `tools/make-music.py` writes the win and lose pieces.
- The start (`src/dropin.ts`): `start()` takes a lead, and the host refuses everything until `match.goAt`, so the film is only a picture and nobody gains by skipping it. It draws on its own canvas over the camera or AR. The clouds are marched through a small 3D noise texture. Where the map knows nothing, the land is made up from a fixed seed. Slow phones get a softer picture.
- Attachments: `MODS` and `tuned()` in `src/catalog.ts` hold the numbers, `buildKit()` in `src/guns3d.ts` builds the parts and finds where each gun's top and underside are.
- Pings go through the host, which works out where the place is for each teammate and sends nothing to the other team.
- Team radio (`src/radio.ts`, `src/voice.ts`): hold to talk in team matches. Speech is cut to 8 kHz packets that pass through the host's phone to teammates only and are never stored. Static, filters and squelch are added on the listener's phone, with more static further away. The microphone closes eight seconds after you let go.
- Last one standing: one life, no shop, and a circle that closes in stages. Anyone out for good leaves their gear in a crate.
- Map (`src/map.ts`, `src/land.ts`): indoors it is drawn from the marked walls. Outdoors the host can load real streets and buildings from OpenStreetMap, which sends the location rounded to about 10 m to its Overpass service. Map data © OpenStreetMap contributors, ODbL.
- Map maker (`src/maker.ts`, `src/plan.ts`): the host sets the play area (10 to 150 ft), places crates, supply drops, walls and low cover on the map or through the camera, and can save up to 12 maps on the phone. A saved map turns to match when the host stands on the same spot and aims at the same thing. The layout stays on the host's phone until the match starts. Random crates keep off mapped roads, buildings and water; placing one there by hand gives a warning.
- Leaderboard (`src/board.ts`): posting sends the player name and that match's numbers to a Supabase function, which keeps one best score per phone and match type. Points and totals stay on the phone. Scores come from the phone, so a determined cheat could post a false one within the limits.

The numbers are in `src/catalog.ts` and `src/field.ts`.

## Pages

The home page is a frosted window painted in `src/frost.ts`. Settings, how to play and the player's record are in `src/pages.ts`; choices and totals stay on the phone (`src/settings.ts`). `public/share.jpg` is the picture shown when somebody shares the link.

## Drone models

`tools/prepare-drones.py` shrinks the two practice drones, keeps the fans as moving parts and writes `public/guns/walker.glb` and `fighter.glb`.

## Weapon models

The repo's licence covers the game, not these models. The models are by NanouJune, Rotuma, AnDruXa-SnaJper, 8sianDude, DJMaesen, Firewarden, Nikolay Kudrin, LiliumLetifer, LaVADraGoN and keshavV20 on Sketchfab, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and were changed for this game. Titles and links are in `src/credits.ts` and on the Credits page. To rebuild `public/guns/`, put the originals in `models-original/`, run `tools/convert-pistol.py`, then `tools/prepare-guns.py` in Blender for each weapon and `tools/prepare-grenades.py` for each grenade.

## Sounds

`public/sounds.mp3` is cut from public domain (CC0) recordings by `tools/prepare-sounds.py`. Each one is linked in `src/credits.ts` and on the Credits page.
