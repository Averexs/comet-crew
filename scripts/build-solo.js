// Packs the whole game into one file, dist/cosmic-crew-solo.html, for a quick look without a server.
// It plays alone: flying with a crew needs the real server (npm start).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const js = (await build({ entryPoints: ['public/js/main.js'], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, legalComments: 'none' })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const font = (w) => 'data:font/woff2;base64,' + readFileSync(`public/fonts/grandstander-${w}.woff2`).toString('base64');
const css = readFileSync('public/style.css', 'utf8').replace(/url\(fonts\/grandstander-(\d+)\.woff2\)/g, (_, w) => `url(${font(w)})`);
const icon = 'data:image/svg+xml,' + encodeURIComponent(readFileSync('public/icon.svg', 'utf8'));
const html = readFileSync('public/index.html', 'utf8').replace(/<link rel="preload".*\n/, '').replace(/<link rel="(apple-touch-icon|manifest)".*\n/g, '').replace('href="icon.svg"', () => `href="${icon}"`)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`).replace('<body class="loading">', '<body class="loading" data-solo>')
  .replace('<script type="module" src="js/main.js"></script>', () => `<script type="module">${js}</script>`);
mkdirSync('dist', { recursive: true }); writeFileSync('dist/cosmic-crew-solo.html', html); console.log('dist/cosmic-crew-solo.html', Math.round(html.length / 1024) + ' KB');
