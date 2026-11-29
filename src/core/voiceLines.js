// ============================================
// VOICE LINES — picking a spoken line from data, by hash
// ============================================
// The audiences (systems/rivalAudience.js, systems/lordVoice.js) keep their
// words in data/*.json as "voice nodes". A node is:
//   - a string: the one line;
//   - a list of strings: one of them;
//   - an object whose keys name the speaker's situation: "any" (always in
//     the pool) plus any of the context keys the caller passes (a manner, a
//     trait, a stance, a mood, a fame stage, …). The pool is "any" plus every
//     matching key's lines (a matching key may hold a node of its own). A key
//     written "!name" is exclusive: when "name" is in the context, only its
//     lines are used (a hostile speaker does not say the friendly "any" lines).
// The line is picked by an FNV hash of a seed the caller gives (who, the day,
// what for), so the same meeting reads the same and no shared RNG is drawn.
// Pure: no game state.

function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

export const VoiceLines = {
    hash: _hash,

    /** Every line a node offers for these context keys. */
    pool(node, keys = [], depth = 0) {
        if (node == null || depth > 6) return [];
        if (typeof node === 'string') return [node];
        if (Array.isArray(node)) return node.filter(x => typeof x === 'string' && x);
        if (typeof node !== 'object') return [];
        const ks = keys.filter(k => k != null && k !== '');
        for (const k of ks) {
            if (node[`!${k}`] != null) return this.pool(node[`!${k}`], keys, depth + 1);
        }
        const out = this.pool(node.any, keys, depth + 1);
        const seen = new Set(['any']);
        for (const k of ks) {
            if (seen.has(k) || node[k] == null) continue;
            seen.add(k);
            out.push(...this.pool(node[k], keys, depth + 1));
        }
        return out;
    },

    /** One line of the node, by hash of `seed`; '' when the node is empty. */
    pick(node, keys, seed) {
        const list = this.pool(node, keys);
        if (!list.length) return '';
        return list[_hash(seed) % list.length];
    },

    /** "{you} …" → the vars; unknown placeholders stay as written. */
    fill(text, vars = {}) {
        return String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
    },

    /** pick + fill. */
    say(node, keys, seed, vars) {
        return this.fill(this.pick(node, keys, seed), vars);
    },
};
