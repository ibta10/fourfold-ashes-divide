import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';

const result = await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  minify: !process.argv.includes('--dev'),
  format: 'iife',
  target: 'es2020',
  write: false,
  legalComments: 'inline',
});
// "</script" inside the bundle would end the inline tag early.
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync('src/ui/style.css', 'utf8');
const body = readFileSync('src/ui/shell.html', 'utf8');

// The fonts are embedded so that the game is one file that works offline. All are SIL OFL 1.1 (see licenses/).
const FACES = [
  ['Marcellus SC', 'marcellus-sc', 400, 'normal'],
  ['Alegreya', 'alegreya', 400, 'normal'],
  ['Alegreya', 'alegreya', 700, 'normal'],
  ['Alegreya', 'alegreya', 400, 'italic'],
  ['Barlow Semi Condensed', 'barlow-semi-condensed', 500, 'normal'],
  ['Barlow Semi Condensed', 'barlow-semi-condensed', 600, 'normal'],
  ['Barlow Semi Condensed', 'barlow-semi-condensed', 700, 'normal'],
];
const fonts = [
  '/* Fonts under the SIL Open Font License 1.1 (https://openfontlicense.org): Marcellus SC (c) 2012 Brian J. Bonislawsky DBA Astigmatic;',
  '   Alegreya (c) 2011 The Alegreya Project Authors; Barlow (c) 2017 The Barlow Project Authors. */',
  ...FACES.map(([family, pkg, weight, style]) => {
    const data = readFileSync(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${weight}-${style}.woff2`).toString('base64');
    return `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2')}`;
  }),
].join('\n');

const head = [
  '<title>Ashes of the Divide</title>',
  '<meta name="claude:search" content="Ashes of the Divide is an industrial fantasy action RPG played in the browser. You explore a winter city, fight rogue machines, talk to rival factions and decide which district keeps its heat. 3D with a three-quarter camera; keyboard and mouse, gamepad or touch.">',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  `<style>\n${fonts}\n${css}</style>`,
].join('\n');
const page = `${body}\n<script>\n${js}</script>\n`;

mkdirSync('dist', { recursive: true });
// A full document for local play and itch.io, and a bare fragment for hosts that add their own skeleton.
writeFileSync('dist/index.html', `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n${head}\n</head>\n<body>\n${page}</body>\n</html>\n`);
writeFileSync('dist/artifact.html', `${head}\n${page}`);
console.log(`dist/index.html ${(statSync('dist/index.html').size / 1024).toFixed(0)} KB`);
