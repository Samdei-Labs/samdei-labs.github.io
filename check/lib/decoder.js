// Lattice decoder for one Khmer run. Mirrors python/src/samdei_check/decoder.py exactly
// (integer costs, same iteration and tie-breaking order), so both ports give identical output.
import { charcat, clusters, validCluster, normalizeWord, BASE, VPRE, VB, VA, VPOST } from './normalize.js';
import { cmp } from './lexicon.js';
export const KIND_EXACT = 'exact';
export const KIND_UNKNOWN = 'unknown';
function kindOf(ch) {
    const c = charcat(ch);
    if (c === BASE)
        return 'C';
    if (c === VPRE || c === VB || c === VA || c === VPOST)
        return 'V';
    return 'S';
}
class Heap {
    constructor() {
        this.a = [];
    }
    get size() { return this.a.length; }
    less(x, y) { return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); }
    push(e) {
        const a = this.a;
        a.push(e);
        let i = a.length - 1;
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (!this.less(a[i], a[p]))
                break;
            [a[i], a[p]] = [a[p], a[i]];
            i = p;
        }
    }
    pop() {
        const a = this.a;
        const top = a[0];
        const last = a.pop();
        if (a.length) {
            a[0] = last;
            let i = 0;
            for (;;) {
                const l = 2 * i + 1, r = l + 1;
                let m = i;
                if (l < a.length && this.less(a[l], a[m]))
                    m = l;
                if (r < a.length && this.less(a[r], a[m]))
                    m = r;
                if (m === i)
                    break;
                [a[i], a[m]] = [a[m], a[i]];
                i = m;
            }
        }
        return top;
    }
}
/** Uniform-cost search over the trie consuming s[start:]. Keys of `out` are end * W + word. */
export function search(lex, s, start, isb, limit, complete = false) {
    const P = lex.params;
    const budget = P.budget, maxEdits = P.max_edits;
    const L = s.length;
    const W = lex.words.length;
    const ch_ = lex.children, term = lex.term;
    const out = new Map();
    const comp = new Map();
    const best = new Set();
    const heap = new Heap();
    heap.push([0, 0, 0, start, 0, 0, '']);
    let seq = 1;
    const emit = (k, w, cost, tag) => {
        const key = k * W + w;
        const old = out.get(key);
        if (old === undefined || cost < old[0])
            out.set(key, [cost, tag || 'exact']);
    };
    const push = (cost, node, k, edits, g, tag) => {
        if (cost > budget || edits > maxEdits || k > limit)
            return;
        heap.push([cost, seq, node, k, edits, g, tag]);
        seq++;
    };
    while (heap.size) {
        const [cost, , node, k, edits, g, tag] = heap.pop();
        const key = ((node * (L + 1) + k) * 4 + edits) * 2 + g;
        if (best.has(key))
            continue;
        best.add(key);
        const kids = ch_[node];
        if (term[node] >= 0 && k > start && isb[k])
            emit(k, term[node], cost, tag);
        if (complete && k === L) {
            for (const w of lex.topCompletions(node)) {
                const old = comp.get(w);
                if (old === undefined || cost < old[0])
                    comp.set(w, [cost, tag || 'prefix']);
            }
        }
        if (edits >= maxEdits) {
            if (k < L) {
                const nxt = kids.get(s[k]);
                if (nxt !== undefined)
                    push(cost, nxt, k + 1, edits, g, tag);
            }
            continue;
        }
        const e1 = edits + 1;
        if (k > start && isb[k]) {
            const r = kids.get('\u179a');
            if (r !== undefined && term[r] >= 0)
                emit(k, term[r], cost + P.final_r_ins, tag || 'final_r');
        }
        if (k < L) {
            const c = s[k];
            const nxt = kids.get(c);
            if (nxt !== undefined)
                push(cost, nxt, k + 1, edits, g, tag);
            if (c === '\u179a' && term[node] >= 0 && k > start && isb[k + 1]) {
                emit(k + 1, term[node], cost + P.final_r_del, tag || 'final_r');
            }
            const rf = lex.rulesFrom.get(c);
            if (rf) {
                for (const [a, b, rc, rtag] of rf) {
                    if (s.startsWith(a, k)) {
                        const n2 = lex.walk(node, b);
                        if (n2 >= 0)
                            push(cost + rc, n2, k + a.length, e1, g, tag || rtag);
                    }
                }
            }
            if (k > start && s[k - 1] === c)
                push(cost + P.dup, node, k + 1, e1, g, tag || 'duplicate');
            if (k + 1 < L && s[k + 1] !== c) {
                const n1 = kids.get(s[k + 1]);
                if (n1 !== undefined) {
                    const n2 = ch_[n1].get(c);
                    if (n2 !== undefined)
                        push(cost + P.transpose, n2, k + 2, e1, g, tag || 'order');
                }
            }
            if (g === 0) {
                push(cost + P.del, node, k + 1, e1, 1, tag || 'extra');
                const kc = kindOf(c);
                for (const [x, n2] of kids) {
                    if (x !== c)
                        push(cost + (kindOf(x) === kc ? P.sub : P.sub_cross), n2, k + 1, e1, 1, tag || 'substitute');
                }
            }
        }
        const ins = lex.rulesIns;
        for (const [x, n1] of kids) {
            const list = ins.get(x);
            if (list) {
                for (const [rest, rc, rtag] of list) {
                    const n2 = lex.walk(n1, rest);
                    if (n2 >= 0)
                        push(cost + rc, n2, k, e1, g, tag || rtag);
                }
            }
            if (g === 0)
                push(cost + P.ins, n1, k, e1, 1, tag || 'missing');
        }
    }
    return { out, comp, W };
}
export class Arc {
    constructor(u, v, w, target, ch, kind, tag, lex) {
        this.u = u;
        this.v = v;
        this.w = w;
        this.target = target;
        this.ch = ch;
        this.kind = kind;
        this.tag = tag;
        this.wc = w >= 0 ? lex.cost[w] : 0;
        this.classes = lex.classList(w);
        this.key = kind !== KIND_UNKNOWN ? target : '<unk>';
    }
}
export function buildArcs(lex, s, b, mode) {
    const P = lex.params;
    const n = b.length - 1;
    const isb = new Array(s.length + 1).fill(false);
    for (const off of b)
        isb[off] = true;
    const unitAt = new Map();
    b.forEach((off, i) => unitAt.set(off, i));
    const span = P.max_span;
    const thorough = mode === 'thorough';
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const exact = Array.from({ length: n + 1 }, () => new Map());
    for (let u = 0; u < n; u++) {
        for (let v = u + 1; v <= Math.min(n, u + span); v++) {
            const o = s.slice(b[u], b[v]);
            const w = lex.index.get(o);
            if (w !== undefined && !(thorough && has(lex.variants, o)))
                exact[u].set(v, w);
        }
    }
    const seq2 = Array.from({ length: n + 1 }, () => new Set());
    for (let u = 0; u < n; u++) {
        const reach = new Map([[u, 0]]);
        for (let p = u; p < Math.min(n, u + span); p++) {
            const rp = reach.get(p);
            if (rp === undefined)
                continue;
            for (const v of exact[p].keys()) {
                if (v - u <= span) {
                    const cnt = Math.min(2, rp + 1);
                    if ((reach.get(v) ?? 0) < cnt)
                        reach.set(v, cnt);
                }
            }
        }
        for (const [v, c] of reach)
            if (c >= 2)
                seq2[u].add(v);
    }
    const arcs = Array.from({ length: n + 1 }, () => []);
    const M = 6;
    for (let u = 0; u < n; u++) {
        const limit = b[Math.min(n, u + span)];
        const { out: found, W } = search(lex, s, b[u], isb, limit);
        const byV = new Map();
        for (const [key, [cost0, tag]] of found) {
            const k = Math.floor(key / W), w = key % W;
            const v = unitAt.get(k);
            if (exact[u].get(v) === w)
                continue;
            let cost = cost0, kind;
            if (exact[u].has(v)) {
                if (!thorough)
                    continue;
                cost += P.real_word + P.bias;
                kind = 'real_word';
            }
            else if (seq2[u].has(v)) {
                cost += (thorough ? P.real_seq : P.real_seq_standard) + P.bias;
                kind = 'real_seq';
            }
            else {
                cost += P.bias;
                kind = 'non_word';
            }
            const c = [cost + lex.cost[w], lex.words[w], w, cost, kind, tag];
            const list = byV.get(v);
            if (list)
                list.push(c);
            else
                byV.set(v, [c]);
        }
        for (const v of Array.from(byV.keys()).sort((x, y) => x - y)) {
            const cands = byV.get(v).sort(cmpCand).slice(0, M);
            for (const [, word, w, cost, kind, tag] of cands)
                arcs[u].push(new Arc(u, v, w, word, cost, kind, tag, lex));
        }
        for (const v of Array.from(exact[u].keys()).sort((x, y) => x - y)) {
            const w = exact[u].get(v);
            arcs[u].push(new Arc(u, v, w, lex.words[w], 0, KIND_EXACT, 'exact', lex));
        }
        for (let v = u + 1; v <= Math.min(n, u + span); v++) {
            const o = s.slice(b[u], b[v]);
            if (has(lex.known, o)) {
                const tn = normalizeWord(lex.known[o]);
                arcs[u].push(new Arc(u, v, lex.index.get(tn) ?? -1, tn, P.known, 'known', 'known', lex));
            }
            if (thorough && has(lex.variants, o)) {
                const tn = normalizeWord(lex.variants[o]);
                arcs[u].push(new Arc(u, v, lex.index.get(tn) ?? -1, tn, P.variant, 'variant', 'variant', lex));
            }
        }
        const o = s.slice(b[u], b[u + 1]);
        const unk = validCluster(o) ? P.unknown : P.unknown_invalid;
        arcs[u].push(new Arc(u, u + 1, -1, o, unk, KIND_UNKNOWN, 'unknown', lex));
    }
    return arcs;
}
function cmpCand(x, y) {
    return x[0] - y[0] || cmp(x[1], y[1]) || x[2] - y[2] || x[3] - y[3] || cmp(x[4], y[4]) || cmp(x[5], y[5]);
}
export class Hyp {
    constructor(cost, key, cls, back, arc) {
        this.cost = cost;
        this.key = key;
        this.cls = cls;
        this.back = back;
        this.arc = arc;
    }
}
export function viterbi(lex, arcs, n, left = '<s>', right = '</s>') {
    const P = lex.params;
    const K = lex.classes.length;
    const tw = lex.transW;
    const hyps = Array.from({ length: n + 1 }, () => []);
    hyps[0] = [new Hyp(0, left, K, null, null)];
    for (let p = 0; p < n; p++) {
        const beam = prune(hyps[p], P.beam);
        hyps[p] = beam;
        for (const h of beam) {
            for (const a of arcs[p]) {
                const base = h.cost + a.ch + a.wc + P.boundary - lex.pairW(h.key, a.key);
                for (const c of a.classes)
                    hyps[a.v].push(new Hyp(base + tw[h.cls][c], a.key, c, h, a));
            }
        }
    }
    const final = hyps[n].map((h) => new Hyp(h.cost + tw[h.cls][K] - lex.pairW(h.key, right), h.key, h.cls, h, null));
    return prune(final, P.beam);
}
function prune(hs, size) {
    const seen = new Map();
    for (const h of hs) {
        const k = h.key + '\u0000' + h.cls;
        const old = seen.get(k);
        if (old === undefined || h.cost < old.cost)
            seen.set(k, h);
    }
    const out = Array.from(seen.values());
    out.sort((x, y) => x.cost - y.cost || cmp(x.key, y.key) || x.cls - y.cls);
    return out.slice(0, size);
}
export function pathOf(h) {
    const arcs = [];
    while (h) {
        if (h.arc)
            arcs.push(h.arc);
        h = h.back;
    }
    return arcs.reverse();
}
export function decode(lex, s, mode = 'standard', left = '<s>', right = '</s>') {
    const b = clusters(s);
    const n = b.length - 1;
    const arcs = buildArcs(lex, s, b, mode);
    const final = viterbi(lex, arcs, n, left, right);
    return { b, arcs, final, path: final.length ? pathOf(final[0]) : [] };
}
