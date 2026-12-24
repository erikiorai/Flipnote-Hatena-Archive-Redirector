import { encodeNintendoBase32, decodeNintendoBase32 } from './base32.js';
import { normalizeKwzFsid } from './fsid.js';
const EPOCH = Date.UTC(2000, 0, 1);

/** @param {Date} date @returns {number} Whole seconds only; no silent truncation. */
export function dateToNintendoTimestamp(date) {
  const seconds = date instanceof Date ? (date.getTime() - EPOCH) / 1000 : NaN;
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 0xFFFFFFFF)
    throw new RangeError('Date is outside the uint32 Nintendo epoch or contains fractional seconds');
  return seconds;
}

/** @param {number} timestamp @returns {Date} */
export function nintendoTimestampToDate(timestamp) {
  if (!Number.isInteger(timestamp) || timestamp < 0 || timestamp > 0xFFFFFFFF)
    throw new RangeError('Invalid Nintendo timestamp');
  return new Date(EPOCH + timestamp * 1000);
}

/** @param {string} fsid @param {Date} created @param {Date} edited @returns {string} */
export function encodeKwzFilename(fsid, created, edited) {
  const bytes = new Uint8Array(17);
  const hex = normalizeKwzFsid(fsid);
  bytes.set(hex.match(/../g).map(byte => parseInt(byte, 16)));
  const view = new DataView(bytes.buffer);
  view.setUint32(9, dateToNintendoTimestamp(created), true);
  view.setUint32(13, dateToNintendoTimestamp(edited), true);
  return encodeNintendoBase32(bytes);
}

/** @param {string} filename @returns {{fsid:string,created:Date,edited:Date,bytes:Uint8Array}} */
export function decodeKwzFilename(filename) {
  if (typeof filename !== 'string' || filename.length !== 28) throw new TypeError('KWZ filename must contain 28 characters');
  const bytes = decodeNintendoBase32(filename);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { fsid: Array.from(bytes.subarray(0, 9), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase(),
    created: nintendoTimestampToDate(view.getUint32(9, true)),
    edited: nintendoTimestampToDate(view.getUint32(13, true)), bytes };
}
