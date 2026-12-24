import { readFile, writeFile, mkdir, readdir, rm, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeZip } from './zip.js';
import { staticRedirectRules } from '../src/redirect.js';
import { validateMappingDatabase } from '../src/mappings.js';
const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** @param {'chromium'|'firefox'} target @param {object} manifest */
export function browserManifest(target, manifest) {
  const result = structuredClone(manifest);
  if (target === 'firefox') {
    result.background = { scripts: ['background.js'], type: 'module' };
    delete result.minimum_chrome_version;
    result.browser_specific_settings = { gecko: { id: 'flipnote-hatena-redirector@erikiorai.github.io',
      strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } } };
  }
  return result;
}

export async function build() {
  const sourceManifest = JSON.parse(await readFile(path.join(ROOT, 'manifest.json'), 'utf8'));
  validateMappingDatabase(JSON.parse(await readFile(path.join(ROOT, 'data/mappings.json'), 'utf8')));
  const rules = JSON.stringify(staticRedirectRules(), null, 2) + '\n';
  await mkdir(path.join(ROOT, 'rules'), { recursive: true });
  await writeFile(path.join(ROOT, 'rules/profiles.json'), rules);
  const names = ['background.js', 'frog.png', 'resolver.html', 'options.html', 'THIRD_PARTY_NOTICES.md', 'data/mappings.json', 'rules/profiles.json'];
  for (const directory of ['src', 'ui']) {
    for (const entry of await readdir(path.join(ROOT, directory), { withFileTypes: true }))
      if (entry.isFile()) names.push(`${directory}/${entry.name}`);
  }
  const common = await Promise.all(names.sort().map(async name => ({ name, data: await readFile(path.join(ROOT, name)) })));
  const artifacts = [];
  for (const target of ['chromium', 'firefox']) {
    const directory = path.resolve(ROOT, 'dist', target);
    const expected = path.join(path.resolve(ROOT), 'dist') + path.sep;
    if (!directory.startsWith(expected)) throw new Error('Build directory escaped workspace dist');
    await rm(directory, { recursive: true, force: true });
    const files = [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(browserManifest(target, sourceManifest), null, 2) + '\n') }, ...common];
    for (const file of files) {
      const destination = path.join(directory, file.name);
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, file.data);
    }
    const zip = path.join(ROOT, 'dist', `flipnote-hatena-redirector-${sourceManifest.version}-${target}.zip`);
    const bytes = makeZip(files);
    const existing = await readFile(zip).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!existing?.equals(bytes)) {
      // Avoid truncating a valid artifact, and tolerate readers of unchanged ZIPs.
      const temporary = `${zip}.tmp-${process.pid}`;
      try { await writeFile(temporary, bytes); await rename(temporary, zip); }
      finally { await rm(temporary, { force: true }); }
    }
    artifacts.push(zip);
  }
  return artifacts;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  for (const artifact of await build()) console.log(artifact);
