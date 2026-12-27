// The pages that slide over the game: settings, how to play and your record.
import { FAIR, LEVELS, REVIVE, RULES, ZONE, ZONE_ORDER, ZONES } from './catalog';
import { DUCK, SPARE_MODS } from './catalog';
import { THROWN } from './field';
import type { Tune } from './tunes';
import { record, settings, type Settings } from './settings';

const row = (name: string, info: string, control: string) => `<div class="set"><div><strong>${name}</strong>${info ? `<small>${info}</small>` : ''}</div>${control}</div>`;
const pick = <K extends keyof Settings>(k: K, options: [string, string][]) => `<div class="pick" role="group">${options.map(([v, label]) => `<button data-act="set:${k}:${v}" aria-pressed="${String(settings[k]) === v}">${label}</button>`).join('')}</div>`;
const onOff = (k: keyof Settings) => pick(k, [['true', 'On'], ['false', 'Off']]);

const TRACKS: [Tune, string][] = [['title', 'Title'], ['lobby', 'Lobby'], ['match', 'Match'], ['win', 'Win'], ['lose', 'Lose']];
const settingsPage = () => `
  <h3>Sound and touch</h3>
  ${row('Volume', '', `<input type="range" id="volume" min="0" max="100" step="5" value="${settings.volume}" aria-label="Volume">`)}
  ${row('Music', 'Quieter during a match. All the way down turns it off', `<input type="range" id="music" min="0" max="100" step="5" value="${settings.music}" aria-label="Music volume">`)}
  <div class="set tunes"><div><strong>Listen to the music</strong><small>Tap again to stop</small></div><div class="pick" role="group">${TRACKS.map(([id, name]) => `<button data-act="hear:${id}" aria-pressed="false">${name}</button>`).join('')}</div></div>
  ${row('Team radio', 'Hear teammates, and hold Radio to talk to them. The microphone is only on while you talk', onOff('radio'))}
  ${row('Try the radio', 'Hold, say something, let go and hear how you sound. Nothing is sent', '<button id="radiotest">Hold to talk</button>')}
  ${row('Vibration', 'iPhones do not allow it in the browser', onOff('buzz'))}
  <h3>Controls</h3>
  ${row('Duck button', 'Hold it down, or tap to go down and tap to get up', pick('duck', [['hold', 'Hold'], ['tap', 'Tap']]))}
  ${row('Reload hand', 'Which side the reload and aim buttons are on', pick('hand', [['left', 'Left'], ['right', 'Right']]))}
  ${row('Button size', '', pick('buttons', [['normal', 'Normal'], ['large', 'Large']]))}
  <h3>Crosshair</h3>
  ${row('Colour', '', pick('sight', [['white', 'White'], ['green', 'Green'], ['cyan', 'Cyan'], ['orange', 'Orange']]))}
  ${row('Size', '', pick('sightSize', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]))}
  <h3>Comfort</h3>
  ${row('Blood and bullet holes', 'They stay on your screen until you are back on your feet', pick('blood', [['full', 'Full'], ['light', 'Light'], ['off', 'Off']]))}
  ${row('Softer flashes', 'Flashbangs dim the screen instead of turning it white, and the picture shakes less', onOff('soft'))}
  ${row('Share my camera in matches', 'For the kill cam and for eliminated players who are watching. Small pictures go only to players in your match and are never saved', onOff('film'))}
  ${row('Drop in from the sky', 'Fall through the clouds to where you are standing before each match. Off shows only the countdown', onOff('drop'))}
  ${row('Battery saver', 'Draws at a lower resolution. Helps if the phone gets hot or slow', onOff('battery'))}
  ${row('Full AR', 'On Android phones that support it, the phone tracks where it really is, so things stay put as you walk around. iPhones use the simpler mode', onOff('ar'))}
  ${row('Weather', 'Snow, sand, rain or ash in the air, to suit the match’s map', onOff('weather'))}
  <h3>Practice</h3>
  ${row('Drones', 'How often they fire and hit', pick('drones', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]))}
  ${row('Game', 'Shoot all the drones, or hold a zone while they drift through it', pick('game', [['tags', 'Shoot drones'], ['zone', 'Hold the zone'], ['last', 'Last one standing']]))}
  ${row('Look', 'How the map and the weather look in practice', pick('theme', [['frost', 'Whiteout'], ['dust', 'Dust Bowl'], ['neon', 'Night Shift'], ['toxic', 'Fallout']]))}
  ${row('Rules', REAL, pick('rules', [['standard', 'Standard'], ['realistic', 'Realistic']]))}
  <p class="note">Changes save by themselves. For a match with other people, the host picks the rules in the lobby.</p>`;
export const REAL = 'Realistic: no crosshair or hit markers, harder hits, you can hit your own team, and rounds left in a dropped magazine are lost';

const guide = () => `
  <h3>Start a match</h3>
  <p>One person hosts. Everyone else scans the code on that screen or types it in. With three or more players, the host's lobby asks you to scan each outfit, so the game can tell people apart.</p>
  <p>Every match opens with a fall from the sky to the spot where you stand. Stay still while you watch. Nobody can move on or shoot until the count reaches zero, and it ends for everyone at the same moment.</p>
  <h3>Shoot</h3>
  <p>Point the phone at someone and tap anywhere. Aim uses the sights and steadies your shot. Walking, wounds and close misses make you shake.</p>
  <ul class="stats">${ZONE_ORDER.map((z) => `<li>${ZONES[z].name}<b>${ZONES[z].points}</b></li>`).join('')}</ul>
  <p>Those are the points for each hit. A tag adds ${RULES.tagPoints}. Hits in a row pay more.</p>
  <h3>Stay in</h3>
  <p>A wound bleeds until you bandage it from your bag. Lost health stays lost. You can come back ${RULES.lives} times.</p>
  <p>If a grenade lands near you, run. If you can't, duck: it cuts blast damage by ${Math.round((1 - DUCK.blast) * 100)}% and softens a flashbang. You can stay down for ${DUCK.maxMs / 1000} seconds and can't shoot while you do. It does nothing against fire.</p>
  <h3>Smoke</h3>
  <p>A smoke grenade fills about ${Math.round(THROWN.smoke.radius * 2)} m with thick smoke for ${THROWN.smoke.burnMs / 1000} seconds. Your crosshair stops picking people out through it, and drones lose sight of you. Bullets still go through. Thermal sees through smoke.</p>
  <h3>Attachments</h3>
  <p>Red dots, silencers, foregrips, lasers and big magazines come from crates and the shop. They go on the gun in your hands if they fit. Open your bag to fit or remove them. You can carry ${SPARE_MODS} spares. A silencer also keeps you off enemy maps when you fire.</p>
  <h3>Point things out</h3>
  <p>In team matches, aim at an enemy, a crate or a place and tap Ping. Your team sees a marker there with the distance, and it shows on their maps. Enemies stay marked for 5 seconds, places for 12.</p>
  <h3>Get a teammate up</h3>
  <p>In a team match, zero health puts you down instead of out. Stay where you are. A teammate has ${REVIVE.waitMs / 1000} seconds to come within ${REVIVE.reach} m, point their camera at you and hold Revive for ${REVIVE.ms / 1000} seconds. You get up with ${REVIVE.health} health and keep the life. If nobody comes, it costs you one.</p>
  <h3>Fair play</h3>
  <p>Stay put while you are down. Walk off and you lose the life, and everyone is told. Keep pulling the trigger while you are out and you are called out and fined ${FAIR.fine} points.</p>
  <h3>Kill cam and watching</h3>
  <p>When somebody knocks you out, you see the last two seconds through their camera. Out of lives, you can watch whoever is still playing. In team matches you can only watch your own team.</p>
  <h3>Hold the zone</h3>
  <p>The host marks a real spot in Set up the room, and everyone lines up their phone there. Leave a jacket or a cone on it.</p>
  <p>Stand in the zone with no enemies for ${ZONE.takeMs / 1000} seconds to take it, then stay to run up time. If both sides are inside, nobody scores. When you are out, walk out of the zone to come back.</p>
  <h3>Getting hit</h3>
  <p>Bullets leave holes and cracks in your screen, and blood runs down it for as long as you bleed. A bandage stops the bleeding and wipes most of the blood away. The holes stay until you lose the life or a teammate gets you up.</p>
  <h3>Set up the room</h3>
  <p>The host opens Set up the room in the lobby. Stand on a spot, aim at something that won't move and tap. Then point at the bottom corners of each wall and tap those. The walls appear in the camera as you go.</p>
  <p>Every other player taps Line up my phone, and you point your phones at each other for a second or two. Do it with one player at a time. The last step throws a test grenade so you can check it bounces where the wall really is.</p>
  <p>Grenades then bounce off your walls, and a wall between you and a blast keeps you safe. Low cover, like a sofa, only helps if you duck. Phones lose track slowly as you walk around, so line up again between matches. With two players they also correct themselves when you see each other.</p>
  <h3>Full AR on Android</h3>
  <p>Your browser asks before it starts. The phone then knows where it is in the room, how far away real things are and where the floor is. Drones hide behind your furniture, and you can hide behind it too. Crouch for real to duck. In a match, Set up the room can find the walls by itself, and lined-up phones know who is who by where they stand.</p>
  <p>It needs Chrome and Google Play Services for AR. Give it light, and point it at things with some detail. Blank walls and dark rooms make it lose track.</p>
  <h3>Crates</h3>
  <p>Walk up to a crate and open it. Everyone hears the lid and sees it open on their map. Anything you can’t carry stays inside for the next player, so choose fast. Found guns need no level, but they still weigh the same. Now and then a better crate comes down by parachute.</p>
  <p>If it’s too heavy or your belt is full, you can swap: the button says what you would leave behind. To hand something to a teammate, open your bag and put it down. Guns keep the rounds they had.</p>
  <h3>Team radio</h3>
  <p>In team matches, hold Radio and talk. Only your team hears you, and there is more static the further away you are. Players who are out for good can listen but not talk. If phones close together squeal, use earphones.</p>
  <h3>Last one standing</h3>
  <p>One life, no shop. Everything comes from crates. A red circle closes in, and standing outside it costs health. White dashes on the map show where it stops next. Anyone knocked out for good leaves their gear behind.</p>
  <h3>Map and compass</h3>
  <p>The strip at the top is your compass and the round map turns with you. Tap it for the whole map. The host picks how the place looks, and outdoors can load the real streets and houses. Crates are boxes, teammates are green, and enemies show in red for a moment when they fire.</p>
  <h3>Make a map</h3>
  <p>The host can tap Make a map in the lobby. Set how far the play area reaches, from 10 to 150 ft, tap to place crates and supply drops, and drag to move them. You can also place them through the camera, right where you point. Indoors, draw your rooms or mark the walls first. Save a map and it is there next time: stand on the same spot, aim at the same thing, and it turns to fit.</p>
  <h3>Get better gear</h3>
  <p>Points buy ammo, armor, bandages and guns. Your score also raises your level, up to ${LEVELS.length}, which unlocks heavier weapons. Everything has a weight, so you can't carry it all.</p>
  <h3>Keep it on your phone</h3>
  <p>Android: use Install on the home page, or your browser's menu. iPhone: open this page in Safari, tap Share, then Add to Home Screen.</p>
  <h3>Play safe</h3>
  <p>Pick open ground away from roads, water and stairs. Look up from the screen when you move, and tell people nearby what you are doing.</p>`;

function recordPage() {
  const r = record(), games = r.matches + r.practice;
  if (!games) return `<p class="lead">Nothing here yet. Play a match or a practice round and your totals show up.</p><div class="actions"><button class="big" data-act="practice">Practice against drones</button></div>`;
  const li = (rows: [string, string | number][]) => `<ul class="stats">${rows.map(([k, v]) => `<li>${k}<b>${v}</b></li>`).join('')}</ul>`;
  return `<h3>Matches</h3>${li([['Played', r.matches], ['Won', r.wins], ['Practice rounds', r.practice], ['Best score', r.best], ['Points earned', r.points]])}
  <h3>Shooting</h3>${li([['Tags', r.tags], ['Times out', r.outs], ['Shots', r.shots], ['Accuracy', `${r.shots ? Math.round((r.hits / r.shots) * 100) : 0}%`], ['Headshot tags', r.headshots], ['Most in a row', r.streak], ['Longest hit', `${r.longest.toFixed(0)} m`]])}
  <p class="note">Kept only on this phone.</p><button class="plain" data-act="forget">Clear my record</button>`;
}
export const PAGES = { settings: { title: 'Settings', html: settingsPage }, guide: { title: 'How to play', html: guide }, record: { title: 'Your record', html: recordPage }, board: { title: 'Leaderboard', html: () => '' } };
export type PageId = keyof typeof PAGES;
