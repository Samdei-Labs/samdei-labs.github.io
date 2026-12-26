// Data pack loading: dictionary trie, rewrite-rule index, costs and tables.
// Mirrors python/src/samdei_check/lexicon.py.
export class Lexicon {
    constructor(core, context) {
        this.topk = new Map();
        this.version = core.version;
        this.params = { ...core.params };
        this.classes = core.classes;
        this.words = core.words.split('\n');
        this.cost = core.cost;
        this.cls = core.cls;
        this.display = core.display;
        this.variants = core.variants;
        this.known = core.known;
        this.trans = core.trans;
        this.pairs = context ? context.pairs : {};
        this.licenses = [...(core.licenses ?? []), ...((context && context.licenses) ?? [])];
        this.index = new Map();
        this.words.forEach((w, i) => this.index.set(w, i));
        this.children = [new Map()];
        this.term = [-1];
        for (let i = 0; i < this.words.length; i++) {
            let node = 0;
            for (const ch of this.words[i]) {
                let nxt = this.children[node].get(ch);
                if (nxt === undefined) {
                    nxt = this.children.length;
                    this.children[node].set(ch, nxt);
                    this.children.push(new Map());
                    this.term.push(-1);
                }
                node = nxt;
            }
            this.term[node] = i;
        }
        this.rulesFrom = new Map();
        this.rulesIns = new Map();
        for (const r of core.rules) {
            if (r[0] === '') {
                const k = r[1][0];
                const e = [r[1].slice(1), r[2], r[3]];
                const list = this.rulesIns.get(k);
                if (list)
                    list.push(e);
                else
                    this.rulesIns.set(k, [e]);
            }
            else {
                const k = r[0][0];
                const list = this.rulesFrom.get(k);
                if (list)
                    list.push(r);
                else
                    this.rulesFrom.set(k, [r]);
            }
        }
        this.transW = [];
        this.xw = 0;
        this.setWeights();
    }
    /** Recompute weighted tables after changing params.class_weight or params.context_weight. */
    setWeights() {
        const cw = this.params.class_weight;
        this.transW = this.trans.map((row) => row.map((x) => Math.floor((x * cw) / 100)));
        this.xw = this.params.context_weight;
    }
    pairW(a, b) {
        const v = this.pairs[a + ' ' + b];
        return v ? Math.floor((v * this.xw) / 100) : 0;
    }
    walk(node, s) {
        let n = node;
        for (let i = 0; i < s.length; i++) {
            n = this.children[n].get(s[i]);
            if (n === undefined)
                return -1;
        }
        return n;
    }
    show(w) {
        return Object.prototype.hasOwnProperty.call(this.display, w) ? this.display[w] : w;
    }
    classList(i) {
        const m = i >= 0 ? this.cls[i] : 0;
        if (m === 0)
            return [this.classes.length - 1];
        const out = [];
        for (let k = 0; k < this.classes.length; k++)
            if ((m >> k) & 1)
                out.push(k);
        return out;
    }
    topCompletions(node, k = 8) {
        const r = this.topk.get(node);
        if (r)
            return r;
        const best = [];
        const stack = [node];
        while (stack.length) {
            const n = stack.pop();
            if (this.term[n] >= 0)
                best.push(this.term[n]);
            const cached = n !== node ? this.topk.get(n) : undefined;
            if (cached) {
                best.push(...cached);
                continue;
            }
            for (const c of this.children[n].values())
                stack.push(c);
        }
        const uniq = Array.from(new Set(best));
        uniq.sort((a, b) => this.cost[a] - this.cost[b] || cmp(this.words[a], this.words[b]));
        const out = uniq.slice(0, k);
        this.topk.set(node, out);
        return out;
    }
}
/** Code-unit string comparison (matches Python's for BMP text). */
export function cmp(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}
