// The weapon models are used under CC BY 4.0, which asks for the artist, the source, the licence and what was changed.
const BY = 'https://creativecommons.org/licenses/by/4.0/';
const MODELS: [name: string, title: string, artist: string, page: string][] = [
  ['M9 Sidearm', 'Sig Sauer P229 LEGION', 'NanouJune', 'https://sketchfab.com/3d-models/sig-sauer-p229-legion-d95901bd4dbf466cae5261f513dd6b56'],
  ['V9 Compact', 'MP5 Submachine Gun', 'Rotuma', 'https://sketchfab.com/3d-models/mp5-submachine-gun-a73b61932a0e4eecb5db5c63c158aa24'],
  ['C4 Carbine', 'Q Honey Badger [remake!] [Ver 1.4]', 'AnDruXa-SnaJper', 'https://sketchfab.com/3d-models/q-honey-badger-remake-ver-14-f9e76a3ea1e54ed49d4a7343925906ad'],
  ['P12 Pump', 'Remington 870 Police Magnum 12 Gauge Shotgun', '8sianDude', 'https://sketchfab.com/3d-models/remington-870-police-magnum-12-gauge-shotgun-eea11de7e9d24b6683962b8388c319eb'],
  ['L96 Longbow', 'Sniper', 'DJMaesen', 'https://sketchfab.com/3d-models/sniper-cdefd833b4b5407ba32c53c9e7f50cae'],
  ['M60 Bulldog', 'LMG', 'DJMaesen', 'https://sketchfab.com/3d-models/lmg-8c24d7374ea64bdab1c30f49c69d5ed8'],
];
const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
export const credits = () => `<h2>Credits</h2>
  <p>The weapons were modelled by these artists and shared under ${link(BY, 'CC BY 4.0')}. For this game they were made smaller, split into moving parts, and had brand names removed.</p>
  <ul class="list">${MODELS.map(([name, title, artist, page]) => `<li><span>${name}<small>${link(page, title)} by ${artist}</small></span></li>`).join('')}</ul>
  <div class="actions"><button class="big" data-act="credits">Back</button></div>`;
