// Compila ed esegue il confronto agente contro BOT (src/game-v3/ai/eval.ts).
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const outfile = join(mkdtempSync(join(tmpdir(), 'linea-rossa-ai-')), 'eval.cjs');
await build({ entryPoints: ['src/game-v3/ai/eval.ts'], outfile, platform: 'node', format: 'cjs', bundle: true, logLevel: 'error' });
process.exit(spawnSync(process.execPath, [outfile], { stdio: 'inherit' }).status ?? 1);
