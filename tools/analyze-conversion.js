import { pathToFileURL } from 'node:url';
import { predictDsiLibraryFilename } from '../src/conversion.js';
import { ppmFilenameToNintendoTimestamp } from '../src/ppm.js';
import { decodeKwzFilename, dateToNintendoTimestamp, nintendoTimestampToDate } from '../src/kwz.js';

/** Compare a proposed conversion with an independently supplied filename. No downloads.
 * @param {string} fsid @param {string} ppm @param {string} kwz
 */
export function analyzeConversion(fsid, ppm, kwz) {
  const observed = decodeKwzFilename(kwz);
  const created = ppmFilenameToNintendoTimestamp(ppm);
  const revision = Number(ppm.slice(-3));
  // Observing a prefix for comparison does not establish a general prefix rule.
  const prefix = observed.fsid.slice(0, 2);
  const predicted = predictDsiLibraryFilename(fsid, ppm, prefix);
  return { ticks: BigInt('0x' + ppm.slice(7, 20)).toString(), prefix,
    predictedCreated: nintendoTimestampToDate(created).toISOString(),
    predictedEdited: nintendoTimestampToDate(created + revision).toISOString(),
    observedCreated: observed.created.toISOString(), observedEdited: observed.edited.toISOString(),
    observedRevisionSeconds: dateToNintendoTimestamp(observed.edited) - dateToNintendoTimestamp(observed.created),
    predicted, observed: kwz, matches: predicted === kwz };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [fsid, ppm, kwz] = process.argv.slice(2);
  if (!fsid || !ppm || !kwz) {
    console.error('Usage: node tools/analyze-conversion.js FSID PPM_FILENAME KWZ_FILENAME');
    process.exitCode = 1;
  } else console.log(JSON.stringify(analyzeConversion(fsid, ppm, kwz), null, 2));
}
