// The weapon models are used under CC BY 4.0, which asks for the artist, the source, the licence and what was changed.
const BY = 'https://creativecommons.org/licenses/by/4.0/';
const MODELS: [name: string, title: string, artist: string, page: string][] = [
  ['M9 Sidearm', 'Sig Sauer P229 LEGION', 'NanouJune', 'https://sketchfab.com/3d-models/sig-sauer-p229-legion-d95901bd4dbf466cae5261f513dd6b56'],
  ['V9 Compact', 'MP5 Submachine Gun', 'Rotuma', 'https://sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24'],
  ['C4 Carbine', 'Q Honey Badger [remake!] [Ver 1.4]', 'AnDruXa-SnaJper', 'https://sketchfab.com/3d-models/q-honey-badger-remake-ver-14-f9e76a3ea1e54ed49d4a7343925906ad'],
  ['P12 Pump', 'Remington 870 Police Magnum 12 Gauge Shotgun', '8sianDude', 'https://sketchfab.com/3d-models/remington-870-police-magnum-12-gauge-shotgun-eea11de7e9d24b6683962b8388c319eb'],
  ['L96 Longbow', 'Sniper', 'DJMaesen', 'https://sketchfab.com/3d-models/sniper-cdefd833b4b5407ba32c53c9e7f50cae'],
  ['M60 Bulldog', 'LMG', 'DJMaesen', 'https://sketchfab.com/3d-models/lmg-8c24d7374ea64bdab1c30f49c69d5ed8'],
  ['Frag grenade', 'M67', 'Firewarden', 'https://sketchfab.com/3d-models/m67-52dc34ff97984927b0322326e3171467'],
  ['Flashbang', 'Flashbang grenade', 'Nikolay Kudrin', 'https://sketchfab.com/3d-models/flashbang-grenade-2799b0b859c74db6ae8752fdc6bb4c04'],
  ['Molotov', 'Molotov Cocktail', 'LiliumLetifer', 'https://sketchfab.com/3d-models/molotov-cocktail-e57a0fd669974a3dab7d3919bda9032c'],
  ['Walker drone', 'Buster Drone', 'LaVADraGoN', 'https://sketchfab.com/3d-models/buster-drone-294e79652f494130ad2ab00a13fdbafd'],
  ['Fighter drone', 'Sci Fi fighter Drone 3D model', 'keshavV20', 'https://sketchfab.com/3d-models/sci-fi-fighter-drone-3d-model-1819a6fda4044d7f986c2afe48abf061'],
];
// The recordings are public domain (CC0). Nobody has to be named, but they earned it.
const fs = 'https://freesound.org/s/';
const SOUNDS: [what: string, who: string, page: string][] = [
  ['Gunshots', 'The Free Firearm Sound Library', 'https://opengameart.org/content/the-free-firearm-sound-library'],
  ['Pistol handling', 'AnthonyChan0', fs + '427505/'], ['Rifle reload', 'serøutōnin--deprivəd', fs + '725397/'], ['Magazine swap', 'serøutōnin--deprivəd', fs + '674742/'],
  ['Pump action', 'Zott820', fs + '370344/'], ['Bolt action', 'AugustSandberg', fs + '508747/'], ['Shells on tile', 'GryffDavid', fs + '318964/'], ['Shells on concrete', 'GrayJoy', fs + '210102/'],
  ['Shotgun shells', 'rammbostein', fs + '436070/'], ['Passing bullets', 'GO_s0unds123', fs + '730351/'], ['Grenade pin', 'loganzsound', fs + '876008/'], ['Explosion', 'qubodup', fs + '840508/'],
  ['Breaking bottle', 'MegaPenguin13', fs + '118198/'], ['Fireball', 'craigsmith', fs + '483288/'], ['Burning', 'florianreichelt', fs + '563766/'],
];
const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
export const credits = () => `<h2>Credits</h2>
  <p>The weapons, grenades and drones were modelled by these artists and shared under ${link(BY, 'CC BY 4.0')}. For this game they were made smaller, split into moving parts, and had brand names removed.</p>
  <ul class="list">${MODELS.map(([name, title, artist, page]) => `<li><span>${name}<small>${link(page, title)} by ${artist}</small></span></li>`).join('')}</ul>
  <p>The sounds are real recordings, shared under ${link('https://creativecommons.org/publicdomain/zero/1.0/', 'CC0')}. Bullets on metal, rotors and the extra weight under each bang were made for this game.</p>
  <ul class="list">${SOUNDS.map(([what, who, page]) => `<li><span>${what}<small>${link(page, who)}</small></span></li>`).join('')}</ul>
  <p>Title music: <a href="https://opengameart.org/content/determined-pursuit-epic-orchestra-loop" target="_blank" rel="noopener">Determined Pursuit</a> by Emma_MA. Lobby and match music: <a href="https://opengameart.org/content/electric-city" target="_blank" rel="noopener">Electric City</a> by Tsorthan Grove. Both are CC0. The win and lose pieces were written for this game.</p>
  <div class="actions"><button class="big" data-act="credits">Back</button></div>`;
