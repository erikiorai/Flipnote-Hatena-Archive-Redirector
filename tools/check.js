import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { staticRedirectRules } from '../src/redirect.js';
import { validateMappingDatabase } from '../src/mappings.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['background.js'];
for (const directory of ['src', 'ui', 'tools', 'test'])
  for (const entry of await readdir(path.join(root, directory)))
    if (entry.endsWith('.js')) files.push(`${directory}/${entry}`);
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', path.join(root, file)], { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${file}: ${result.stderr}`);
}
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
assert.equal(manifest.manifest_version, 3);
validateMappingDatabase(JSON.parse(await readFile(path.join(root, 'data/mappings.json'), 'utf8')));
assert.deepEqual(JSON.parse(await readFile(path.join(root, 'rules/profiles.json'), 'utf8')), staticRedirectRules());
for (const file of ['frog.png', manifest.background.service_worker, manifest.options_ui.page,
  ...(manifest.content_scripts ?? []).flatMap(entry => [...(entry.js ?? []), ...(entry.css ?? [])]),
  ...manifest.web_accessible_resources.flatMap(entry => entry.resources)]) await readFile(path.join(root, file));
console.log(`Checked ${files.length} JavaScript files, manifest resources, mapping schema and generated profile rules.`);
