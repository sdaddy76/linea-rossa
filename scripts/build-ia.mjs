// Genera api/ia.js, la funzione Vercel che calcola le mosse dei posti IA, da src/game-v3/ai/ia-endpoint.ts.
// Un unico file con motore, catalogo e libreria agente-giochi: Vercel non deve risolvere import.
// Uso: node scripts/build-ia.mjs (dopo modifiche al motore, alle regole o all'agente) e commit di api/ia.js.
import { build } from 'esbuild';
await build({
  entryPoints: ['src/game-v3/ai/ia-endpoint.ts'], outfile: 'api/ia.js',
  bundle: true, format: 'esm', platform: 'node', target: 'node20', loader: { '.json': 'json' }, minify: true,
  banner: { js: '// Linea Rossa · funzione /api/ia. File generato da scripts/build-ia.mjs: non modificare a mano.' }, legalComments: 'none',
});
console.log('api/ia.js generato');
