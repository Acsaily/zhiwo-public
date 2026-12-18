const fs = require('node:fs');
const path = require('node:path');
const project = path.resolve(__dirname, '../..');
const dist = path.join(project, 'desktop-lab', 'dist');
const html = fs.readFileSync(path.join(project, 'index.html'), 'utf8');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist);
for (const [, file] of html.matchAll(/(?:href|src)="(src\/[\w/-]+\.(?:js|css))"/g)) {
  const target = path.join(dist, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(project, file), target);
}
fs.writeFileSync(path.join(dist, 'index.html'), html);
