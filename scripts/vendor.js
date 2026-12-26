// Bundles three.js (plus the few add-ons the game uses) into public/vendor/three.js,
// so the game needs no build step and never loads anything from another website.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
await build({
  stdin: {
    contents: `export * from 'three';
export { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
export { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
export { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
export { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
export { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';`,
    resolveDir: process.cwd(),
  },
  bundle: true, minify: true, format: 'esm', legalComments: 'none',
  banner: { js: '/* three.js (c) 2010-2026 three.js authors, MIT license, https://threejs.org */' },
  outfile: 'public/vendor/three.js',
});
mkdirSync('public/fonts', { recursive: true });
for (const w of [500, 800])
  copyFileSync(`node_modules/@fontsource/grandstander/files/grandstander-latin-${w}-normal.woff2`, `public/fonts/grandstander-${w}.woff2`);
copyFileSync('node_modules/@fontsource/grandstander/LICENSE', 'public/fonts/OFL-LICENSE.txt');
