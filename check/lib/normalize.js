// Khmer text normalization with offset tracking.
// The reordering is a port of SIL International's khnormal (MIT, (c) 2021-2022 SIL International).
// Mirrors python/src/samdei_check/normalize.py exactly.
export const OTHER = 0, BASE = 1, ROBAT = 2, COENG = 3, ZFCOENG = 4, SHIFT = 5, Z = 6, VPRE = 7, VB = 8, VA = 9, VPOST = 10, MS = 11, MF = 12;
const CATS = [
    ...Array(35).fill(BASE), ...Array(2).fill(OTHER), ...Array(15).fill(BASE), ...Array(2).fill(OTHER),
    VPOST, ...Array(4).fill(VA), ...Array(3).fill(VB), ...Array(8).fill(VPRE), MS, ...Array(2).fill(MF),
    ...Array(2).fill(SHIFT), MS, ROBAT, ...Array(5).fill(MS), COENG, MS, ...Array(9).fill(OTHER), MS,
];
export function charcat(ch) {
    const o = ch.charCodeAt(0);
    if (o >= 0x1780 && o <= 0x17dd)
        return CATS[o - 0x1780];
    if (o === 0x200c)
        return Z;
    if (o === 0x200d)
        return ZFCOENG;
    return OTHER;
}
const STRONG = '[\u1780-\u1783\u1785-\u1788\u178A-\u178D\u178F-\u1792\u1795-\u1797\u179E-\u17A0\u17A2]\u17CC?' +
    '(?:\u17D2[\u1780-\u1793\u1795-\u17A2\u17A5-\u17B3](?:\u17D2[\u1780-\u1793\u1795-\u17A2\u17A5-\u17B3])?)?|' +
    '[\u1780-\u1793\u1795-\u17A2\u17A5-\u17B3]\u17CC?(?:\u17D2[\u1780-\u1783\u1785-\u1788\u178A-\u178D\u178F-\u1792' +
    '\u1795-\u1797\u179E-\u17A0\u17A2](?:\u17D2[\u1780-\u1793\u1795-\u17A2\u17A5-\u17B3])?|' +
    '\u17D2[\u1780-\u1793\u1795-\u17A2\u17A5-\u17B3]\u17D2[\u1780-\u1783\u1785-\u1788\u178A-\u178D\u178F-\u1792' +
    '\u1795-\u1797\u179E-\u17A0\u17A2])';
const NSTRONG = '(?:[\u1784\u1780\u178E\u1793\u1794\u1798-\u179D\u17A1\u17A3-\u17B3]\u17CC?(?:\u17D2[\u1784\u1780\u178E' +
    '\u1793\u1794\u1798-\u179D\u17A1\u17A3-\u17B3](?:\u17D2[\u1784\u1780\u178E\u1793\u1794\u1798-\u179D\u17A1' +
    '\u17A3-\u17B3])?)?|\u1794\u17CC?(?:(?:\u17D2[\u1780-\u1799\u179B-\u17A2\u17A5-\u17B3])?\u17D2[\u1780-\u17A2' +
    '\u17A5-\u17B3\u25CC])?|[\u1780-\u17A2\u17A5-\u17B3\u25CC]\u17CC?(?:\u17D2[\u1780-\u1799\u179B-\u17A2\u17A5-\u17B3]' +
    '\u17D2\u1794|\u17D2\u1794(?:\u17D2[\u1780-\u17A2\u17A5-\u17B3\u25CC]))?)';
const FCOENG = '(?:\u17D2\u200D[\u1780-\u1799\u179B-\u17A2\u17A5-\u17B3])';
const VAA = '(?:[\u17B7-\u17BA\u17BE\u17BF\u17DD]|\u17B6\u17C6)';
const PATTERNS = [
    [new RegExp('([\u200C\u200D]\u17D2?|\u17D2\u200D)[\u17D2\u200C\u200D]+', 'g'), '$1'],
    [new RegExp('\u17C1([\u17BB-\u17BD]?)\u17B8', 'g'), '\u17BE$1'],
    [new RegExp('\u17C1([\u17BB-\u17BD]?)\u17B6', 'g'), '\u17C4$1'],
    [new RegExp('(\u17BE)(\u17BB)', 'g'), '$2$1'],
    [new RegExp('(' + STRONG + FCOENG + '?[\u17C1-\u17C5]?)\u17BB(?=' + VAA + '|\u17D0)', 'g'), '$1\u17CA'],
    [new RegExp('(' + NSTRONG + FCOENG + '?[\u17C1-\u17C5]?)\u17BB(?=' + VAA + '|\u17D0)', 'g'), '$1\u17C9'],
    [new RegExp('(\u17D2\u179A)(\u17D2[\u1780-\u17B3])', 'g'), '$2$1'],
];
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff\u00ad]/g;
const DUP = /([\u17b6-\u17d1\u17d3\u17dd])\1+/g;
export const TRANSPARENT = '\u200c\u200d\u2060\ufeff\u00ad';
/** Syllable units [start, end) of the original string (same ranges as khnormal after dropping invisibles). */
export function splitUnits(text) {
    const n = text.length;
    const cats = new Array(n);
    let prev = OTHER;
    for (let i = 0; i < n; i++) {
        const ch = text[i];
        if (TRANSPARENT.includes(ch)) {
            cats[i] = Z;
            continue;
        }
        let c = charcat(ch);
        if (prev === COENG && c === BASE)
            c = COENG;
        cats[i] = c;
        prev = charcat(ch); // only a real coeng sign makes the next base a subscript (no cascade)
    }
    const units = [];
    let i = 0;
    while (i < n) {
        if (cats[i] < BASE) {
            units.push([i, i + 1]);
            i += 1;
            continue;
        }
        let j = i + 1;
        while (j < n && cats[j] > BASE)
            j++;
        units.push([i, j]);
        i = j;
    }
    return units;
}
/** Cluster boundaries [0, ..., s.length] of normalized Khmer text (decoding units). */
export function clusters(s) {
    const b = [0];
    let i = 0;
    const n = s.length;
    while (i < n) {
        const c = charcat(s[i]);
        let j = i + 1;
        if (c === BASE || c > BASE) {
            while (j < n) {
                const cj = charcat(s[j]);
                if (cj === COENG && j + 1 < n && charcat(s[j + 1]) === BASE) {
                    if (c !== BASE)
                        break;
                    j += 2;
                }
                else if (cj > BASE) {
                    j += 1;
                }
                else
                    break;
            }
        }
        b.push(j);
        i = j;
    }
    return b;
}
/** Normalize one syllable unit. */
export function normalizeUnit(u, foldDa = true) {
    let s = u.replace(INVISIBLE, '');
    if (!s)
        return s;
    const cats = Array.from(s, charcat);
    for (let i = 1; i < s.length; i++)
        if (s[i - 1] === '\u17d2' && cats[i] === BASE)
            cats[i] = COENG;
    if (cats[0] === BASE) {
        const idx = Array.from({ length: s.length }, (_, k) => k);
        idx.sort((a, b) => cats[a] - cats[b] || a - b);
        s = idx.map((k) => s[k]).join('');
        for (const [rx, rep] of PATTERNS)
            s = s.replace(rx, rep);
    }
    s = s.split('\u17c1\u17b8').join('\u17be').split('\u17c1\u17b6').join('\u17c4');
    s = s.replace(DUP, '$1');
    if (foldDa)
        s = s.split('\u17d2\u178a').join('\u17d2\u178f');
    return s;
}
export function normalizeWord(w) {
    return splitUnits(w).map(([a, b]) => normalizeUnit(w.slice(a, b))).join('');
}
export function isKhmerLetter(ch) {
    const o = ch.charCodeAt(0);
    return (o >= 0x1780 && o <= 0x17d3) || o === 0x17dd;
}
const C = '[\u1780-\u17a2\u17a5-\u17b3]';
const CLUSTER = new RegExp('^' + C + '\u17cc?(?:\u17d2' + C + '){0,2}[\u17c9\u17ca]?(?:[\u17b6-\u17c5])?' +
    '[\u17cb\u17cd-\u17d1\u17dd]?\u17c6?[\u17c7\u17c8\u17cb\u17cd-\u17d1]?$');
export function validCluster(u) {
    return CLUSTER.test(u);
}
