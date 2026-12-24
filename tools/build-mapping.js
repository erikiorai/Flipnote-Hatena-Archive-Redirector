import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { validateMappingDatabase, isMappingEntry, mappingKey } from '../src/mappings.js';
import { isPpmFilename } from '../src/ppm.js';
import { decodeKwzFilename } from '../src/kwz.js';
import { readKwzMetadata, readPpmMetadata } from './metadata.js';

/** Recurses only real directories, without following symlinks. @param {string} directory */
async function filesIn(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(filename));
    else if (entry.isFile()) files.push(filename);
  }
  return files.sort();
}

/** Offline only. JSON evidence must be explicitly curated; binary headers produce review candidates.
 * @param {{input:string,output:string,merge?:string}} options
 */
export async function buildMapping({ input, output, merge }) {
  const entries = [];
  const observations = [];
  const warnings = [];
  if (merge) entries.push(...validateMappingDatabase(JSON.parse(await readFile(merge, 'utf8'))).entries);
  for (const filename of await filesIn(input)) {
    const extension = path.extname(filename).toLowerCase();
    if (!['.json', '.ppm', '.kwz'].includes(extension)) continue;
    try {
      const bytes = await readFile(filename);
      if (bytes.length > 32 * 1024 * 1024) throw new Error('Input exceeds 32 MiB limit');
      if (extension === '.json') {
        const data = JSON.parse(bytes.toString('utf8'));
        // Require an explicit database envelope, never interpret unrelated JSON as verified evidence.
        entries.push(...validateMappingDatabase(data).entries);
      } else if (extension === '.ppm') {
        observations.push({ source: path.relative(input, filename), format: 'ppm', ...readPpmMetadata(bytes) });
      } else {
        const metadata = readKwzMetadata(bytes);
        const kwzFilename = path.basename(filename, path.extname(filename));
        decodeKwzFilename(kwzFilename);
        observations.push({ source: path.relative(input, filename), format: 'kwz', kwzFilename, ...metadata });
        if (metadata.current.fsid && isPpmFilename(metadata.current.filename)) {
          const entry = { originalFsid: metadata.current.fsid, originalFilename: metadata.current.filename,
            kwzFilename, created: metadata.created, edited: metadata.edited, verificationStatus: 'needs-review',
            evidence: { role: 'current', currentFsid: metadata.current.fsid, currentFilename: metadata.current.filename,
              source: path.relative(input, filename) } };
          if (isMappingEntry(entry, { verifiedOnly: false })) entries.push(entry);
          else warnings.push(`${path.basename(filename)}: filename timestamps/creator disagree with KFH; no mapping emitted`);
        }
      }
    } catch (error) { warnings.push(`${path.relative(input, filename)}: ${error.message}`); }
  }
  const unique = [...new Map(entries.map(entry => [JSON.stringify(entry), entry])).values()];
  const groups = new Map();
  for (const entry of unique) {
    const key = mappingKey(entry.originalFsid, entry.originalFilename);
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(entry.kwzFilename);
  }
  const collisions = [...groups].filter(([, values]) => values.size > 1)
    .map(([key, values]) => ({ key, kwzFilenames: [...values].sort() }));
  const database = validateMappingDatabase({ schemaVersion: 1, revision: randomUUID(), entries: unique });
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, 'mappings.json'), JSON.stringify(database, null, 2) + '\n');
  const pairedComparisons = [];
  const ppmObservations = observations.filter(item => item.format === 'ppm');
  for (const kwz of observations.filter(item => item.format === 'kwz')) {
    for (const ppm of ppmObservations) {
      if (ppm.current.fsid !== kwz.current.fsid || ppm.current.filename !== kwz.current.filename) continue;
      pairedComparisons.push({ ppmSource: ppm.source, kwzSource: kwz.source,
        originalFsid: ppm.current.fsid, originalFilename: ppm.current.filename,
        ppmEdited: ppm.edited, kwzCreated: kwz.created, kwzEdited: kwz.edited,
        ppmEditedEqualsKwzCreated: ppm.edited === kwz.created,
        ppmEditedEqualsKwzEdited: ppm.edited === kwz.edited,
        // Numeric observations for hypothesis testing, without inventing a conversion formula.
        random1: parseInt(ppm.current.filename.slice(7, 12), 16),
        random2: parseInt(ppm.current.filename.slice(12, 20), 16) });
    }
  }
  const report = { records: unique.length, verified: unique.filter(entry => isMappingEntry(entry)).length,
    collisions, warnings, observations, pairedComparisons };
  await writeFile(path.join(output, 'mapping-report.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const allowed = new Set(['--input', '--output', '--merge']);
  if (args.length % 2 || args.some((arg, i) => i % 2 === 0 && !allowed.has(arg)))
    throw new Error('Usage: node tools/build-mapping.js --input ./samples --output ./data [--merge ./old/mappings.json]');
  const values = Object.fromEntries(Array.from({ length: args.length / 2 }, (_, i) => [args[i * 2].slice(2), args[i * 2 + 1]]));
  if (!values.input || !values.output || path.resolve(values.input) === path.resolve(values.output))
    throw new Error('Supply different --input and --output directories');
  const report = await buildMapping(values);
  console.log(JSON.stringify({ records: report.records, verified: report.verified,
    collisions: report.collisions.length, warnings: report.warnings }, null, 2));
  if (report.warnings.length) process.exitCode = 1;
}
