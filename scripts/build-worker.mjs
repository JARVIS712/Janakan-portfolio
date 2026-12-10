// Packs dist/ into worker/site.generated.js so the whole site deploys as one Cloudflare Worker.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = 'dist';
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files['/' + relative(root, p).split('\\').join('/')] = readFileSync(p).toString('base64');
  }
};
walk(root);
writeFileSync('worker/site.generated.js', `export default ${JSON.stringify(files)};\n`);
console.log(`packed ${Object.keys(files).length} files into worker/site.generated.js`);
