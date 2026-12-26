/**
 * Samdei Check: a lightweight Khmer spell checker (v0 prototype).
 *
 * Browser:
 *   import { Lexicon, Checker } from 'samdei-check';
 *   const core = await (await fetch('/km-core.json')).json();
 *   const checker = new Checker(new Lexicon(core), 'standard');
 *   checker.check('ខ្ញុំទិញសៀវភៅសំរាប់ប្អូន។');
 *
 * Node: import { loadDefault } from 'samdei-check/node';
 */
export { Lexicon, cmp } from './lexicon.js';
export { Checker, MODES, scan } from './checker.js';
export { Session } from './session.js';
export { normalizeWord, normalizeUnit, splitUnits, clusters } from './normalize.js';
export { decode } from './decoder.js';
export const VERSION = '0.1.0';
