// Vérifie que la rotation du « critère de la semaine » de Compass est identique à celle du site.
//   node scripts/check-rotation.mjs            : compare assets/compass-rotation.json à celui de vesperlab-website
//   node scripts/check-rotation.mjs --sync     : recopie celui du site (jamais à la main)
// Le calcul de la semaine (app.js) est une copie de assets/js/critere-calcul.js du site : le test
// du site (scripts/lib/critere.test.mjs) vérifie la rotation, celui-ci vérifie la copie.
import { readFileSync, writeFileSync } from 'node:fs';
const site = new URL('../../vesperlab-website/src/compass-rotation.json', import.meta.url);
const copy = new URL('../assets/compass-rotation.json', import.meta.url);
const siteTxt = readFileSync(site, 'utf8');
if (process.argv.includes('--sync')) { writeFileSync(copy, siteTxt); console.log('Rotation recopiée depuis le site.'); process.exit(0); }
const same = JSON.stringify(JSON.parse(siteTxt)) === JSON.stringify(JSON.parse(readFileSync(copy, 'utf8')));
console.log(same ? 'Rotation identique à celle du site.' : 'DIFFÉRENTE de celle du site : lancer avec --sync.');
process.exit(same ? 0 : 1);
