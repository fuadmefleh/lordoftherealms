// ============================================
// LOST HOARDS — the world's ledger of buried and lost goods
// ============================================
// Treasure is not made: it is what someone lost. This is the book of what
// lies lost in the land, and the one place a treasure map, a lucky find in
// the wilds or a dead man's purse by the road is drawn from.
//
// Fed by real losses:
//   • a hoard at a place (hoards[]) — goods and coin lost at a hex: the
//     durable goods left lying in the wilds until the earth took them
//     (systems/groundGoods.js, earthDays), what a sacked town's people hid
//     outside the walls before the soldiers came (systems/sieges.js →
//     fromSack), the coin a trap scattered out of a cache, …
//   • loose coin (loose) — coin lost with no place to it worth a map: the
//     scattered coin of a ruined cache, a stray finder's coin with no town
//     to spend it in. The wilds' finds of coin come out of it.
//   • and, by reference (never copied, so never doubled), the caches the
//     dead buried on the street maps (world.caches, world/burials.js) and the
//     grave goods of the player's burials (world.burials), once they have
//     lain forgottenDays: the player who buried them dead or gone, the ones
//     who watched long since moved on.
// What it holds is laid on the map as a cache (tile.buried) when a treasure
// map of it turns up (systems/cartography/creation.js → generateTreasureMap),
// and dug up by systems/treasureDigs.js.
//
// The old world's seeding — the only stock not from a loss in play, and
// finite: the hoards its long past laid down (one for every `hoardLand` open
// hexes of land, data/cartography.json → treasureDigs.hoardLand: a pirate
// hoard, a bandit stash, a noble's cache, a tomb), each laid once when the
// first map of it turns up, and a purse of the old world's loose coin (the
// long dead's lost purses and old offerings: `oldWorld.coinPerHoard` × the
// hoards), set once and never refilled. Once spent, the land gives up only
// what is lost in it.
//
// Coin: a hoard's coin is out of every purse, so the coin census counts it
// nowhere; it is booked lost (MoneySupply.leak, 'lostHoards') when it goes
// in (unless already booked by the caller: `booked`) and found again under
// the same name when it comes out. The old world's coin, never in any purse
// since the books began, is booked found as 'treasure' (its hoards) or
// 'oldWorld' (its loose coin).
//
// State: world.lostHoards (saved with the world, systems/saveLoad.js).
// No import-time effects; no RNG of its own (map picks use the caller's).

import { DataLoader } from '../core/dataLoader.js';
import { MoneySupply } from './moneySupply.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const _r2 = (v) => Math.round(_num(v) * 100) / 100;
const _add = (o, k, n) => { o[k] = _r2(_num(o[k]) + n); };

const DEFAULTS = {
    hoardLand: 400,
    // Caches and grave goods the dead left: forgotten (a map of them can turn up) after this many days
    forgottenDays: 360,
    // A hoard with less in it than this is not worth a map: its coin goes to the loose coin
    minWorth: 15,
    // Durable goods hidden by a sacked town's people before the soldiers came (fromSack)
    sack: { hidden: 0.25, minGoods: 3 },
    oldWorld: { coinPerHoard: 150 },
    // The origin (systems/treasureDigs.js origins) of a cache laid from a loss, by where it came from
    origins: { earth: 'forgotten_cache', cache: 'forgotten_cache', sack: 'fled_hoard', grave: 'lone_grave', ruined: 'forgotten_cache' },
};

let _cfg = null;
let _cfgSrc;

export const LostHoards = {
    config() {
        const gd = DataLoader._gamedata;
        const c = (gd && gd.cartography) || null;
        if (!_cfg || c !== _cfgSrc) {
            _cfgSrc = c;
            const o = (c && _obj(c.lostHoards)) || {};
            const td = c && c.treasureDigs;
            _cfg = {
                ...DEFAULTS, ...o,
                hoardLand: Math.max(1, _num(o.hoardLand, _num(td && td.hoardLand, DEFAULTS.hoardLand))),
                sack: { ...DEFAULTS.sack, ...(_obj(o.sack) || {}) },
                oldWorld: { ...DEFAULTS.oldWorld, ...(_obj(o.oldWorld) || {}) },
                origins: { ...DEFAULTS.origins, ...(_obj(o.origins) || {}) },
            };
        }
        return _cfg;
    },

    /** The ledger (made when asked). */
    state(world) {
        if (!world) return null;
        let st = world.lostHoards;
        if (!_obj(st)) st = world.lostHoards = {};
        if (!(st.seq > 0)) st.seq = 1;
        if (!Array.isArray(st.hoards)) st.hoards = [];
        st.loose = _r2(Math.max(0, _num(st.loose)));
        const b = _obj(st.books) || (st.books = {});
        for (const k of ['coinIn', 'coinOut', 'goodsIn', 'goodsOut', 'burned']) if (!_obj(b[k])) b[k] = {};
        return st;
    },

    serialize(world) {
        return world && _obj(world.lostHoards) ? JSON.parse(JSON.stringify(world.lostHoards)) : null;
    },

    restore(saved, world) {
        if (!world) return;
        world.lostHoards = _obj(saved) ? JSON.parse(JSON.stringify(saved)) : null;
    },

    _passable(t) {
        return !!(t && t.terrain && t.terrain.passable && !t.settlement);
    },

    /** The hex a hoard lost at (q, r) lies on: there, else the nearest open land within two hexes (outside a town's walls). */
    spotNear(world, q, r) {
        if (!world || typeof world.getTile !== 'function') return null;
        const free = (t) => LostHoards._passable(t) && !(t.buried && !t.buried.discovered) && !(t.buried && (!t.buried.from || t.buried.from === 'old'));
        const here = world.getTile(q, r);
        if (free(here)) return { q, r };
        for (let d = 1; d <= 2; d++) {
            for (let dr = -d; dr <= d; dr++) {
                for (let dq = -d; dq <= d; dq++) {
                    if (Math.max(Math.abs(dq), Math.abs(dr)) !== d) continue;
                    const t = world.getTile(q + dq, r + dr);
                    if (free(t)) return { q: Number.isFinite(t.q) ? t.q : q + dq, r: Number.isFinite(t.r) ? t.r : r + dr };
                }
            }
        }
        return null;
    },

    /**
     * Goods (and coin) lost at (q, r) from `from` ('earth' | 'sack' | 'ruined' | …):
     * a hoard in the ledger, merged with one not yet mapped on the same hex. The
     * caller has taken it out of wherever it was. opts: { booked (the coin is already
     * off the books), name, day }. A hoard with no open land near, or too little in it
     * for a map, gives its coin to the loose coin (its goods kept on the hoard anyway).
     * → the hoard, or null
     */
    lose(world, q, r, contents, from = 'lost', opts = {}) {
        const st = LostHoards.state(world);
        if (!st) return null;
        const gold = Math.max(0, Math.floor(_num(contents && contents.gold)));
        const items = {};
        for (const [id, n] of Object.entries((contents && _obj(contents.items)) || {})) if (_num(n) > 0) items[id] = _r2(n);
        if (!gold && !Object.keys(items).length) return null;
        if (gold > 0 && !opts.booked) MoneySupply.leak(world, -gold, 'lostHoards');
        if (gold > 0) _add(st.books.coinIn, from, gold);
        for (const n of Object.values(items)) _add(st.books.goodsIn, from, n);
        const at = LostHoards.spotNear(world, q, r);
        if (!at) {
            // (no open land: the coin is loose in the land; the goods stay where they were lost, on the book)
            if (gold > 0) st.loose = _r2(st.loose + gold);
            if (!Object.keys(items).length) return null;
        }
        const spot = at || { q, r };
        let h = st.hoards.find(x => x && x.q === spot.q && x.r === spot.r && x.from === from);
        if (!h) {
            h = { id: st.seq++, q: spot.q, r: spot.r, gold: 0, items: {}, from, day: _num(opts.day, _num(world.day)), name: opts.name || null };
            st.hoards.push(h);
        }
        if (at) h.gold = _r2(_num(h.gold) + gold);
        for (const [id, n] of Object.entries(items)) _add(h.items, id, n);
        if (!at) h.unreachable = true;
        return h;
    },

    /** Coin lost loose in the land (scattered, no place to map). opts.booked: already off the books. → amount */
    dropLoose(world, gold, from = 'lost', opts = {}) {
        const st = LostHoards.state(world);
        const a = _r2(Math.max(0, _num(gold)));
        if (!st || !(a > 0)) return 0;
        if (!opts.booked) MoneySupply.leak(world, -a, 'lostHoards');
        st.loose = _r2(st.loose + a);
        _add(st.books.coinIn, from, a);
        return a;
    },

    /**
     * A sacked town's stores carried off its stalls (SettlementMarket.loot's
     * return): its people hid a share of the durable goods outside the walls
     * before the soldiers came (sack.hidden) — a hoard to find; the rest went
     * up in the burning (booked). isDurable(id) → does it keep in the ground
     * (no spoil). → the hoard, or null
     */
    fromSack(world, q, r, taken, isDurable = () => true, name = null) {
        if (!world || !taken) return null;
        const S = LostHoards.config().sack;
        const hid = {};
        const burnt = {};
        let n = 0;
        for (const [id, units] of Object.entries(taken)) {
            const u = _num(units);
            if (!(u > 0)) continue;
            const h = isDurable(id) ? Math.floor(u * _num(S.hidden, 0.25)) : 0;
            if (h > 0) { hid[id] = h; n += h; }
            if (u - h > 0) burnt[id] = _r2(u - h);
        }
        LostHoards.burned(world, burnt, 'sack');
        if (n < _num(S.minGoods, 3)) {
            LostHoards.burned(world, hid, 'sack');
            return null;
        }
        return LostHoards.lose(world, q, r, { items: hid }, 'sack', { name });
    },

    /** Goods destroyed for good (burnt in a sack, broken by a trap): on the book, so no ledger thinks they leaked. */
    burned(world, goods, why = 'burned') {
        const st = LostHoards.state(world);
        if (!st) return;
        for (const [id, n] of Object.entries(goods || {})) if (_num(n) > 0) _add(st.books.burned, `${why}:${id}`, _num(n));
    },

    // ── The old world's seeding ─────────────────

    /** Open land hexes (passable, no town) of the world's grid, or null (no grid: no limit). */
    _land(world) {
        const rows = world && Array.isArray(world.tiles) ? world.tiles : null;
        if (!rows) return null;
        let land = 0;
        for (const row of rows) {
            if (!Array.isArray(row)) continue;
            for (const t of row) if (t && t.terrain && t.terrain.passable && !t.settlement) land++;
        }
        return land;
    },

    /**
     * The old world's finite seeding: { max (hoards its past laid down), coin
     * (its loose coin left) }, set once (from the land's size) and never refilled.
     */
    oldWorld(world) {
        const st = LostHoards.state(world);
        if (!st) return { max: 0, coin: 0 };
        if (!_obj(st.old)) {
            const land = LostHoards._land(world);
            // (a world with no tile grid to count — a headless test's — sets no limit)
            if (land == null) return { max: 0, coin: Infinity, unbounded: true };
            const max = Math.max(1, Math.floor(land / LostHoards.config().hoardLand));
            st.old = { max, coin: _r2(max * _num(LostHoards.config().oldWorld.coinPerHoard, 150)), set: _num(world.day) };
        }
        return st.old;
    },

    /**
     * Coin found loose in the land (a dead man's purse in the heather, old
     * offerings in a spring): out of the loose coin lost in play, then the old
     * world's — never more than they hold. → the coin given (booked found)
     */
    takeLoose(world, want) {
        const st = LostHoards.state(world);
        const a = _r2(Math.max(0, _num(want)));
        if (!st || !(a > 0)) return 0;
        const fromLoose = Math.min(a, st.loose);
        if (fromLoose > 0) {
            st.loose = _r2(st.loose - fromLoose);
            MoneySupply.leak(world, fromLoose, 'lostHoards');
            _add(st.books.coinOut, 'loose', fromLoose);
        }
        const old = LostHoards.oldWorld(world);
        const fromOld = Math.min(_r2(a - fromLoose), (old.unbounded ? Infinity : Math.max(0, _num(old.coin))));
        if (fromOld > 0) {
            if (!old.unbounded) old.coin = _r2(old.coin - fromOld);
            MoneySupply.leak(world, fromOld, 'oldWorld');
            _add(st.books.coinOut, 'oldWorld', fromOld);
        }
        return _r2(fromLoose + fromOld);
    },

    /** Coin out of the old world's loose purse alone (no lost coin of play: a reef wreck older than the books). → given */
    takeOld(world, want) {
        const st = LostHoards.state(world);
        const old = LostHoards.oldWorld(world);
        const got = Math.min(_r2(Math.max(0, _num(want))), (old.unbounded ? Infinity : Math.max(0, _num(old.coin))));
        if (!(got > 0)) return 0;
        if (!old.unbounded) old.coin = _r2(old.coin - got);
        MoneySupply.leak(world, got, 'oldWorld');
        _add(st.books.coinOut, 'oldWorld', got);
        return got;
    },

    // ── Maps: what a treasure map can point to ─────────────────

    /** Is a world.caches / world.burials record already pointed to by a cache on the map? */
    _referenced(world, kind, hex, q, r) {
        const [hq, hr] = String(hex).split(',').map(Number);
        const t = world && typeof world.getTile === 'function' ? world.getTile(hq, hr) : null;
        const b = t && t.buried;
        return !!(b && !b.discovered && b.ref && b.ref.kind === kind && b.ref.hex === hex && b.ref.q === q && b.ref.r === r);
    },

    /**
     * The real losses a treasure map can lead to today: [{ kind: 'hoard'|'cache'|'grave', q, r, … }]
     * — the ledger's hoards not yet laid, and the dead's caches and grave goods
     * forgotten long enough, on open land not already holding a cache.
     */
    mapTargets(world, day = _num(world && world.day)) {
        const out = [];
        if (!world || typeof world.getTile !== 'function') return out;
        const C = LostHoards.config();
        const st = LostHoards.state(world);
        const open = (q, r) => {
            const t = world.getTile(q, r);
            return LostHoards._passable(t) && !(t.buried && !t.buried.discovered) && !(t.buried && (!t.buried.from || t.buried.from === 'old')) ? t : null;
        };
        for (const h of st.hoards) {
            if (!h || h.unreachable) continue;
            const worth = _num(h.gold) + Object.values(h.items || {}).reduce((s, n) => s + _num(n) * 5, 0);
            if (worth < _num(C.minWorth, 15)) continue;
            if (open(h.q, h.r)) out.push({ kind: 'hoard', q: h.q, r: h.r, hoard: h });
        }
        const old = _num(C.forgottenDays, 360);
        const each = (rec, fn) => {
            for (const [hex, list] of Object.entries(_obj(rec) || {})) {
                for (const [k, c] of Object.entries(_obj(list) || {})) {
                    const [q, r] = k.split(',').map(Number);
                    fn(hex, q, r, c);
                }
            }
        };
        each(world.caches, (hex, q, r, c) => {
            if (!c || c.open || c.taken || day - _num(c.day) < old) return;
            if (!(_num(c.gold) > 0) && !Object.values(c.items || {}).some(n => _num(n) > 0)) return;
            const [hq, hr] = String(hex).split(',').map(Number);
            if (!open(hq, hr) || LostHoards._referenced(world, 'cache', hex, q, r)) return;
            out.push({ kind: 'cache', q: hq, r: hr, ref: { kind: 'cache', hex, q, r } });
        });
        each(world.burials, (hex, q, r, g) => {
            if (!g || g.open != null || !g.goods || day - _num(g.day) < old) return;
            if (!(_num(g.goods.gold) > 0) && !Object.values(g.goods.items || {}).some(n => _num(n) > 0)) return;
            const [hq, hr] = String(hex).split(',').map(Number);
            if (!open(hq, hr) || LostHoards._referenced(world, 'grave', hex, q, r)) return;
            out.push({ kind: 'grave', q: hq, r: hr, ref: { kind: 'grave', hex, q, r }, name: g.name || null });
        });
        return out;
    },

    /**
     * Lay a map target as a cache on its hex (tile.buried). A ledger hoard's
     * goods and coin move onto the tile (out of the ledger: the coin is still off
     * the books until dug); a cache's or a grave's stay where they are, the
     * tile pointing to them (ref), taken when dug. → the tile, or null
     */
    lay(world, target) {
        if (!world || !target) return null;
        const t = world.getTile(target.q, target.r);
        if (!t) return null;
        const C = LostHoards.config();
        if (target.kind === 'hoard') {
            const st = LostHoards.state(world);
            const h = target.hoard;
            const i = st.hoards.indexOf(h);
            if (i < 0) return null;
            st.hoards.splice(i, 1);
            t.buried = {
                gold: Math.floor(_num(h.gold)), items: [], loot: { ...(h.items || {}) }, discovered: false,
                origin: C.origins[h.from] || C.origins.earth, from: h.from, book: 'lostHoards', laid: true, lostDay: _num(h.day),
            };
            // (the odd cent of a hoard is loose coin: a cache holds whole coin)
            const cents = _r2(_num(h.gold) - Math.floor(_num(h.gold)));
            if (cents > 0) st.loose = _r2(st.loose + cents);
            return t;
        }
        t.buried = {
            gold: 0, items: [], loot: {}, discovered: false, ref: { ...target.ref },
            origin: C.origins[target.kind] || C.origins.cache, from: target.kind, book: 'buried', laid: true, name: target.name || null,
        };
        return t;
    },

    // ── The old world's relics: one of each, ever ─────────────────

    /** Has this relic been found whole in the world (by any life, any House)? */
    relicFound(world, artifactId) {
        const st = world && _obj(world.lostHoards);
        return !!(st && _obj(st.relics) && st.relics[artifactId] != null);
    },

    /** A relic found whole: no one else will dig it (or its buried coin) out of a ruin again. */
    markRelic(world, artifactId, day = _num(world && world.day)) {
        const st = LostHoards.state(world);
        if (!st || !artifactId) return;
        if (!_obj(st.relics)) st.relics = {};
        if (st.relics[artifactId] == null) st.relics[artifactId] = day;
    },

    /** The totals (the cheats panel, tests): { hoards, gold, goods, loose, oldCoin, oldMax } */
    summary(world) {
        const st = LostHoards.state(world);
        const old = LostHoards.oldWorld(world);
        let gold = 0, goods = 0;
        for (const h of st.hoards) {
            gold += _num(h.gold);
            for (const n of Object.values(h.items || {})) goods += _num(n);
        }
        return { hoards: st.hoards.length, gold: _r2(gold), goods: _r2(goods), loose: st.loose, oldCoin: _num(old.coin), oldMax: _num(old.max) };
    },
};
