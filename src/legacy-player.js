import { isValidPpmFsid } from './fsid.js';
import { isPpmFilename } from './ppm.js';
import { HATENA_HOSTS, ARCHIVE_ORIGIN } from './urls.js';

/** Ordinary web frames only; never modify the archive's own players.
 * @param {string} input @returns {boolean}
 */
export function isLegacyEmbedPage(input) {
  try {
    const url = new URL(input);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      && url.origin !== ARCHIVE_ORIGIN && url.hostname !== 'archive.sudomemo.net';
  } catch { return false; }
}

/** Parse declarative object/embed/Ruffle settings. Never fetch or execute the SWF.
 * @param {{sources:string[],flashvars:string[]}} player @param {string} baseUrl
 * @returns {{fsid:string,filename:string}|null}
 */
export function parseLegacyPlayer(player, baseUrl) {
  try {
    if (!isLegacyEmbedPage(baseUrl) || !Array.isArray(player?.sources) || !player.sources.length
        || player.sources.length > 8 || !Array.isArray(player.flashvars) || player.flashvars.length > 8) return null;
    const values = { did: new Set(), file: new Set() };
    const collect = input => {
      if (typeof input !== 'string' || input.length > 4096) throw new TypeError('Oversized player settings');
      for (const [key, value] of new URLSearchParams(input.replace(/&amp;/gi, '&'))) {
        const field = key.toLowerCase();
        if (field === 'did' || field === 'file') values[field].add(value.toUpperCase());
      }
    };
    for (const source of player.sources) {
      if (typeof source !== 'string' || !source.trim() || source.length > 4096) return null;
      const url = new URL(source, baseUrl);
      if (!['http:', 'https:'].includes(url.protocol) || !HATENA_HOSTS.includes(url.hostname)
          || url.username || url.password || url.port
          || !/^\/js\/flipplayer(?:_[a-z0-9]+)?\.swf$/i.test(url.pathname)) return null;
      collect(url.search.slice(1));
    }
    player.flashvars.forEach(collect);
    if (values.did.size !== 1 || values.file.size !== 1) return null;
    const fsid = [...values.did][0], filename = [...values.file][0];
    return isValidPpmFsid(fsid) && isPpmFilename(filename) ? { fsid, filename } : null;
  } catch { return null; }
}

/** Read only a flat literal UFO configuration followed by UFO.create(variable, "id").
 * No eval, script execution, external scripts or dynamic expressions.
 * @param {string} script @param {string} baseUrl @returns {object[]}
 */
export function parseLegacyUfoScript(script, baseUrl) {
  if (typeof script !== 'string' || script.length > 65536 || script.includes('`')) return [];
  const found = [];
  const definitions = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*\{/g;
  const key = /\s*([A-Za-z_$][\w$]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*')\s*:\s*/y;
  const value = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\d+(?:\.\d+)?|true|false|null/y;
  const call = /^\s*;?\s*UFO\s*\.\s*create\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*')\s*\)\s*;?/;
  function string(token) {
    return token.slice(1, -1).replace(/\\(u[0-9a-f]{4}|x[0-9a-f]{2}|.)/gi, (_, escape) => {
      if (/^[ux]/i.test(escape) && escape.length > 1) return String.fromCharCode(parseInt(escape.slice(1),16));
      const escapes = {n:'\n',r:'\r',t:'\t',b:'\b',f:'\f',v:'\v',"'":"'",'"':'"','\\':'\\','/':'/'};
      if (!Object.hasOwn(escapes,escape)) throw new TypeError('Unsupported literal escape');
      return escapes[escape];
    });
  }
  // Search for definitions only outside string literals and comments, preserving offsets.
  const search = script.replace(/"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    token => ' '.repeat(token.length));
  for (const definition of search.matchAll(definitions)) {
    if (found.length >= 8) break;
    try {
      let offset = definition.index + definition[0].length;
      const fields = new Map();
      while (true) {
        key.lastIndex = offset;
        const property = key.exec(script);
        if (!property) throw new TypeError('Not a flat literal object');
        value.lastIndex = key.lastIndex;
        const literal = value.exec(script);
        if (!literal) throw new TypeError('Dynamic configuration');
        const name = (/^["']/.test(property[1]) ? string(property[1]) : property[1]).toLowerCase();
        if (fields.has(name)) throw new TypeError('Duplicate configuration key');
        fields.set(name, /^["']/.test(literal[0]) ? string(literal[0]) : literal[0]);
        offset = value.lastIndex;
        while (/\s/.test(script[offset] ?? '') && offset < script.length) offset++;
        if (script[offset] === '}') { offset++; break; }
        if (script[offset] !== ',') throw new TypeError('Not a literal property boundary');
        offset++;
        while (/\s/.test(script[offset] ?? '') && offset < script.length) offset++;
        if (script[offset] === '}') { offset++; break; }
      }
      const created = call.exec(script.slice(offset));
      if (!created || created[1] !== definition[1]) continue;
      const targetId = string(created[2]);
      if (!targetId || targetId.length > 128) continue;
      const player = {sources:[fields.get('movie')],flashvars:[fields.get('flashvars')]};
      const identifiers = parseLegacyPlayer(player,baseUrl);
      if (identifiers) found.push({...identifiers,targetId,player});
    } catch { /* Leave nonliteral or ambiguous scripts alone. */ }
  }
  return found;
}
