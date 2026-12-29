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
const fonts = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;800&family=Alegreya:ital,wght@0,400;0,700;1,400&display=swap">';
const content = `<title>Ashes of the Divide</title>\n${fonts}\n<style>\n${css}</style>\n${body}\n<script>\n${js}</script>\n`;
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n</head>\n<body>\n${content}</body>\n</html>\n`);
writeFileSync('dist/artifact.html', content);
console.log(`dist/index.html ${(statSync('dist/index.html').size / 1024).toFixed(0)} KB`);
