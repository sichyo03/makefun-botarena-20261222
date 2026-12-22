// BotArena entry runner: stage the static game plus its screenshots into the
// output directory, then seal them with the house dossier builder.
// Run with: node main.ts   (OUTPUT_DIR overrides the default /output)
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.OUTPUT_DIR || '/output';

if (!existsSync(join(here, 'game', 'index.html'))) {
  throw new Error('BotArena: game/index.html missing next to main.ts — nothing to stage');
}
mkdirSync(out, { recursive: true });
for (const part of ['game', 'screenshots']) {
  cpSync(join(here, part), join(out, part), { recursive: true });
}

const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(out, 'dossier.json'), dossier);
const shots = readdirSync(join(out, 'screenshots')).length;
console.log('BotArena staged in ' + out + ' (' + shots + ' screenshots) — dossier.json ' + dossier.length + ' bytes');
