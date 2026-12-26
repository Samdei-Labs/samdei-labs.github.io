// Public API. Mirrors python/src/samdei_check/checker.py.
import { splitUnits, normalizeUnit, normalizeWord, isKhmerLetter, clusters, TRANSPARENT } from './normalize.js';
import { decode, search, KIND_EXACT, KIND_UNKNOWN } from './decoder.js';
import { cmp } from './lexicon.js';
export const MODES = ['standard', 'thorough'];
const SENTENCE_END = '\u17d4\u17d5';
const NO_SPACE_BEFORE = '\u17d4\u17d5\u17d6?!';
const DEPRECATED = {
    '\u17a3': '\u17a2', '\u17a4': '\u17a2\u17b6', '\u17b4': '', '\u17b5': '', '\u17d8': '\u17d4\u179b\u17d4',
};
function sug(start, end, original, type, kind, replacements, message) {
    return { start, end, original, type, kind, replacements, message };
}
export class Run {
    constructor() {
        this.start = 0;
        this.end = 0;
        this.norm = '';
        this.src = [];
        this.right = '</s>';
    }
}
const stripTransparent = (u) => Array.from(u).filter((c) => !TRANSPARENT.includes(c)).join('');
export function scan(text) {
    const runs = [];
    const issues = [];
    let cur = null;
    for (const [a, b] of splitUnits(text)) {
        const u = text.slice(a, b);
        const first = u[0];
        if (Object.prototype.hasOwnProperty.call(DEPRECATED, first)) {
            issues.push(sug(a, b, u, 'text_form', 'deprecated', [DEPRECATED[first]], 'Deprecated character'));
            cur = null;
            continue;
        }
        if (isKhmerLetter(first) || (stripTransparent(u) === '' && cur !== null)) {
            const norm = normalizeUnit(u);
            if (norm === '') {
                if (cur !== null)
                    cur.end = b;
                continue;
            }
            if (cur === null) {
                cur = new Run();
                cur.start = a;
                runs.push(cur);
            }
            const shown = normalizeUnit(u, false);
            if (shown !== u) {
                issues.push(sug(a, b, u, 'text_form', shown === stripTransparent(u) ? 'invisible' : 'order', [shown], 'Character order or invisible characters'));
            }
            if (norm === u || (norm.length === u.length && normalizeUnit(u, false) === u)) {
                for (let i = 0; i < norm.length; i++)
                    cur.src.push([a + i, a + i + 1]);
            }
            else {
                for (let i = 0; i < norm.length; i++)
                    cur.src.push([a, b]);
            }
            cur.norm += norm;
            cur.end = b;
        }
        else {
            cur = null;
        }
    }
    for (const r of runs) {
        let j = r.end;
        while (j < text.length && ' \u00a0\u200b'.includes(text[j]))
            j++;
        r.right = j < text.length && SENTENCE_END.includes(text[j]) ? '\u17d4' : '</s>';
    }
    let i = 0;
    const n = text.length;
    while (i < n) {
        if (text[i] === ' ') {
            let j = i;
            while (j < n && text[j] === ' ')
                j++;
            if (j < n && NO_SPACE_BEFORE.includes(text[j]) && i > 0 && !' \n'.includes(text[i - 1])) {
                issues.push(sug(i, j, text.slice(i, j), 'spacing', 'space_before_punct', [''], 'No space before this punctuation'));
            }
            else if (j - i >= 2 && i > 0 && text[i - 1] !== '\n' && j < n && text[j] !== '\n') {
                issues.push(sug(i, j, text.slice(i, j), 'spacing', 'double_space', [' '], 'Extra space'));
            }
            i = j;
        }
        else
            i++;
    }
    return { runs, issues };
}
const MESSAGES = {
    non_word: 'Not in the dictionary', real_word: 'Possible wrong word', real_seq: 'Possible misspelling',
    known: 'Common misspelling', variant: 'Non-standard spelling',
};
function boundarySet(s) {
    const isb = new Array(s.length + 1).fill(false);
    for (const off of clusters(s))
        isb[off] = true;
    return isb;
}
const cmpRanked = (x, y) => x[0] - y[0] || cmp(x[1], y[1]) || cmp(x[2], y[2]);
export class Checker {
    constructor(lexicon, mode = 'standard') {
        this.cache = new Map();
        if (!MODES.includes(mode))
            throw new Error(`mode must be one of ${MODES.join(', ')}`);
        this.lex = lexicon;
        this.mode = mode;
    }
    decodeRun(norm, right, mode) {
        const m = mode ?? this.mode;
        const key = m + '\u0000' + right + '\u0000' + norm;
        let r = this.cache.get(key);
        if (!r) {
            r = decode(this.lex, norm, m, '<s>', right);
            if (this.cache.size > 512)
                this.cache.clear();
            this.cache.set(key, r);
        }
        return r;
    }
    /** Suggestions sorted by position; spans index the original string. */
    check(text, mode) {
        const m = mode ?? this.mode;
        const { runs, issues } = scan(text);
        const out = [];
        for (const r of runs) {
            const d = this.decodeRun(r.norm, r.right, m);
            const b = d.b;
            for (const a of d.path) {
                if (a.kind === KIND_EXACT || a.kind === KIND_UNKNOWN)
                    continue;
                const lo = b[a.u], hi = b[a.v];
                let start = Infinity, end = -Infinity;
                for (let i = lo; i < hi; i++) {
                    start = Math.min(start, r.src[i][0]);
                    end = Math.max(end, r.src[i][1]);
                }
                const reps = this.alternatives(d, a);
                if (!reps.length || reps[0] === text.slice(start, end))
                    continue;
                out.push(sug(start, end, text.slice(start, end), 'spelling', a.kind, reps, MESSAGES[a.kind] ?? 'Spelling'));
            }
        }
        const taken = out.map((s) => [s.start, s.end]);
        for (const s of issues) {
            if (!taken.some(([st, e]) => s.start < e && st < s.end))
                out.push(s);
        }
        out.sort((x, y) => x.start - y.start || x.end - y.end);
        return out;
    }
    alternatives(d, a) {
        const lex = this.lex;
        const cands = [];
        for (const x of d.arcs[a.u]) {
            if (x.v === a.v && x.kind !== KIND_EXACT && x.kind !== KIND_UNKNOWN)
                cands.push([x.ch + x.wc, x.target]);
        }
        cands.sort((x, y) => x[0] - y[0] || cmp(x[1], y[1]));
        const reps = [lex.show(a.target)];
        for (const [, t] of cands) {
            const sh = lex.show(t);
            if (!reps.includes(sh))
                reps.push(sh);
            if (reps.length >= 4)
                break;
        }
        return reps;
    }
    /** Apply the first replacement of every suggestion. */
    corrected(text, mode) {
        const out = [];
        let last = 0;
        for (const s of this.check(text, mode)) {
            if (s.start < last)
                continue;
            out.push(text.slice(last, s.start), s.replacements[0]);
            last = s.end;
        }
        out.push(text.slice(last));
        return out.join('');
    }
    /** Ranked corrections for one word (the word itself first when valid). */
    suggest(word, k = 5) {
        const lex = this.lex;
        const s = normalizeWord(word);
        if (!s)
            return [];
        const { out: found, W } = search(lex, s, 0, boundarySet(s), s.length);
        const cands = [];
        for (const [key, [cost, tag]] of found) {
            const end = Math.floor(key / W), w = key % W;
            if (end === s.length)
                cands.push([cost + lex.cost[w], lex.words[w], tag]);
        }
        if (Object.prototype.hasOwnProperty.call(lex.known, s)) {
            const tn = normalizeWord(lex.known[s]);
            const wi = lex.index.get(tn);
            cands.push([lex.params.known + (wi !== undefined ? lex.cost[wi] : 0), tn, 'known']);
        }
        return this.rank(cands, k);
    }
    /** Completions for a word being typed (tolerant of one or two slips). */
    complete(prefix, k = 5) {
        const lex = this.lex;
        const s = normalizeWord(prefix);
        if (!s)
            return [];
        const { out: found, comp, W } = search(lex, s, 0, boundarySet(s), s.length, true);
        const cands = [];
        for (const [w, [cost, tag]] of comp)
            cands.push([cost + lex.cost[w], lex.words[w], tag === 'prefix' ? 'complete' : tag]);
        for (const [key, [cost, tag]] of found) {
            const end = Math.floor(key / W), w = key % W;
            if (end === s.length)
                cands.push([cost + lex.cost[w], lex.words[w], tag]);
        }
        return this.rank(cands, k);
    }
    rank(cands, k) {
        cands.sort(cmpRanked);
        const out = [];
        const seen = new Set();
        for (const [cost, w, tag] of cands) {
            const sh = this.lex.show(w);
            if (seen.has(sh))
                continue;
            seen.add(sh);
            out.push({ text: sh, cost, tag });
            if (out.length >= k)
                break;
        }
        return out;
    }
}
