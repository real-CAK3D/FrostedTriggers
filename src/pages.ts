// The pages that slide over the game: settings, how to play and your record.
import { LEVELS, RULES, ZONE_ORDER, ZONES } from './catalog';
import { DUCK } from './catalog';
import { record, settings, type Settings } from './settings';

const row = (name: string, info: string, control: string) => `<div class="set"><div><strong>${name}</strong>${info ? `<small>${info}</small>` : ''}</div>${control}</div>`;
const pick = <K extends keyof Settings>(k: K, options: [string, string][]) => `<div class="pick" role="group">${options.map(([v, label]) => `<button data-act="set:${k}:${v}" aria-pressed="${String(settings[k]) === v}">${label}</button>`).join('')}</div>`;
const onOff = (k: keyof Settings) => pick(k, [['true', 'On'], ['false', 'Off']]);

const settingsPage = () => `
  <h3>Sound and touch</h3>
  ${row('Volume', '', `<input type="range" id="volume" min="0" max="100" step="5" value="${settings.volume}" aria-label="Volume">`)}
  ${row('Vibration', 'iPhones do not allow it in the browser', onOff('buzz'))}
  <h3>Controls</h3>
  ${row('Duck button', 'Hold it down, or tap to go down and tap to get up', pick('duck', [['hold', 'Hold'], ['tap', 'Tap']]))}
  ${row('Reload hand', 'Which side the reload and aim buttons are on', pick('hand', [['left', 'Left'], ['right', 'Right']]))}
  ${row('Button size', '', pick('buttons', [['normal', 'Normal'], ['large', 'Large']]))}
  <h3>Crosshair</h3>
  ${row('Colour', '', pick('sight', [['white', 'White'], ['green', 'Green'], ['cyan', 'Cyan'], ['orange', 'Orange']]))}
  ${row('Size', '', pick('sightSize', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]))}
  <h3>Comfort</h3>
  ${row('Softer flashes', 'Flashbangs dim the screen instead of turning it white, and the picture shakes less', onOff('soft'))}
  ${row('Battery saver', 'Draws at a lower resolution. Helps if the phone gets hot or slow', onOff('battery'))}
  <h3>Practice</h3>
  ${row('Drones', 'How often they fire and hit', pick('drones', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]))}
  ${row('Rules', REAL, pick('rules', [['standard', 'Standard'], ['realistic', 'Realistic']]))}
  <p class="note">Changes save by themselves. For a match with other people, the host picks the rules in the lobby.</p>`;
export const REAL = 'Realistic: no crosshair or hit markers, harder hits, you can hit your own team, and rounds left in a dropped magazine are lost';

const guide = () => `
  <h3>Start a match</h3>
  <p>One person hosts. Everyone else scans the code on that screen or types it in. With three or more players, the host's lobby asks you to scan each outfit, so the game can tell people apart.</p>
  <h3>Shoot</h3>
  <p>Point the phone at someone and tap anywhere. Aim uses the sights and steadies your shot. Walking, wounds and close misses make you shake.</p>
  <ul class="stats">${ZONE_ORDER.map((z) => `<li>${ZONES[z].name}<b>${ZONES[z].points}</b></li>`).join('')}</ul>
  <p>Those are the points for each hit. A tag adds ${RULES.tagPoints}. Hits in a row pay more.</p>
  <h3>Stay in</h3>
  <p>A wound bleeds until you bandage it from your bag. Lost health stays lost. You can come back ${RULES.lives} times.</p>
  <p>If a grenade lands near you, run. If you can't, duck: it cuts blast damage by ${Math.round((1 - DUCK.blast) * 100)}% and softens a flashbang. You can stay down for ${DUCK.maxMs / 1000} seconds and can't shoot while you do. It does nothing against fire.</p>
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
  return `<h3>Matches</h3>${li([['Played', r.matches], ['Won', r.wins], ['Practice rounds', r.practice], ['Best score', r.best]])}
  <h3>Shooting</h3>${li([['Tags', r.tags], ['Times out', r.outs], ['Shots', r.shots], ['Accuracy', `${r.shots ? Math.round((r.hits / r.shots) * 100) : 0}%`], ['Headshot tags', r.headshots], ['Most in a row', r.streak], ['Longest hit', `${r.longest.toFixed(0)} m`]])}
  <p class="note">Kept only on this phone.</p><button class="plain" data-act="forget">Clear my record</button>`;
}
export const PAGES = { settings: { title: 'Settings', html: settingsPage }, guide: { title: 'How to play', html: guide }, record: { title: 'Your record', html: recordPage } };
export type PageId = keyof typeof PAGES;
