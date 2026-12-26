// Streaming use: feed characters as they are typed. Mirrors python/src/samdei_check/session.py.
import { scan } from './checker.js';
import { search, KIND_EXACT, KIND_UNKNOWN } from './decoder.js';
import { isKhmerLetter, clusters } from './normalize.js';
import { cmp } from './lexicon.js';
export class Session {
    constructor(checker, mode, k = 5) {
        this.text = '';
        this.checker = checker;
        this.mode = mode ?? checker.mode;
        this.k = k;
    }
    feed(s) { this.text += s; return this.state(); }
    backspace(n = 1) { this.text = this.text.slice(0, Math.max(0, this.text.length - n)); return this.state(); }
    setText(t) { this.text = t; return this.state(); }
    state() {
        const text = this.text;
        const suggestions = this.checker.check(text, this.mode);
        const { runs } = scan(text);
        let current = null;
        let committed = text.length;
        if (runs.length && runs[runs.length - 1].end === text.length && text && isKhmerLetter(text[text.length - 1])) {
            const r = runs[runs.length - 1];
            const d = this.checker.decodeRun(r.norm, r.right, this.mode);
            const b = d.b, path = d.path;
            const last = path.length ? path[path.length - 1] : null;
            if (last) {
                const lo = b[last.u];
                const start = r.src[lo][0];
                current = { start, end: text.length, typed: text.slice(start), candidates: this.candidates(r.norm, lo, last) };
            }
            committed = this.committedOffset(r, d);
        }
        return { text, suggestions, current, committed };
    }
    /** Candidates for the word being typed. */
    candidates(s, lo, last) {
        const lex = this.checker.lex;
        const isb = new Array(s.length + 1).fill(false);
        for (const off of clusters(s))
            isb[off] = true;
        const { out: found, comp, W } = search(lex, s, lo, isb, s.length, true);
        const cands = new Map();
        const put = (w, cost, tag) => {
            const old = cands.get(w);
            if (old === undefined || cost < old[0])
                cands.set(w, [cost, tag]);
        };
        for (const [w, [cost, tag]] of comp)
            put(w, cost + lex.cost[w], tag === 'prefix' ? 'complete' : tag);
        for (const [key, [cost, tag]] of found) {
            const end = Math.floor(key / W), w = key % W;
            if (end === s.length)
                put(w, cost + lex.cost[w], tag);
        }
        if (last.kind !== KIND_EXACT && last.kind !== KIND_UNKNOWN && last.w >= 0)
            put(last.w, -1, last.kind);
        const ranked = Array.from(cands.entries()).sort((x, y) => x[1][0] - y[1][0] || cmp(lex.words[x[0]], lex.words[y[0]]));
        const out = [];
        const seen = new Set();
        for (const [w, [, tag]] of ranked) {
            const sh = lex.show(lex.words[w]);
            if (seen.has(sh))
                continue;
            seen.add(sh);
            out.push({ text: sh, tag });
            if (out.length >= this.k)
                break;
        }
        return out;
    }
    committedOffset(r, d) {
        const b = d.b;
        const paths = d.final.map((h0) => {
            const arcs = [];
            let h = h0;
            while (h) {
                if (h.arc)
                    arcs.push([h.arc.u, h.arc.v, h.arc.key]);
                h = h.back;
            }
            return arcs.reverse();
        });
        if (!paths.length)
            return r.start;
        let q = 0;
        for (let i = 0; i < paths[0].length; i++) {
            const a = paths[0][i];
            if (paths.slice(1).every((p) => p.length > i && p[i][0] === a[0] && p[i][1] === a[1] && p[i][2] === a[2]))
                q = a[1];
            else
                break;
        }
        const n = b.length - 1;
        if (q >= n)
            return r.end;
        return q > 0 ? r.src[b[q]][0] : r.start;
    }
}
