// ============================================
// INN GUESTS — lodgers with rooms, luggage and routines
// ============================================
// The houses of hospitality (systems/hospitality.js) let rooms behind locked
// doors (systems/roomLocks.js). The travellers, merchants and pilgrims who
// lodge there were bodies in a bed with no room of their own. Here each
// house keeps a REGISTER:
//
//   BOOKING   a guest who pays for the night (Hospitality.npcPays, called from
//             world/innerMap/hospitality.js _townEntered) is entered with a room
//             SLOT planned at booking (a hash of the seed, the night, the house
//             and the guest, the first slot free that night); the player's own
//             booking takes a slot the same way (Hospitality.book), so nobody
//             is given the room another holds. The slot meets a numbered door
//             once the house's floors are read (`layout`: the let rooms in order,
//             floor then number, a clash probing to the next free door).
//   STAY      a guest keeps the room the nights of their stay (cfg.stay) and
//             comes back to the same room and the same chest each night.
//   SLEEP     between sleepHours a guest is abed behind their door: knocking
//             wakes no one, the lock-picker finds them asleep (RoomLocks takes
//             `occupants` from here when no body is in the room).
//   LUGGAGE   a chest per guest, its goods stocked from the town's own market
//             (Containers.larder with ctx.guest: data/innGuests.json chests by
//             kind), so what the player takes is gone from the town's goods.
//   HUE       a guest whose chest was robbed (noteRobbed) cries thief at
//             dawn: the keeper bars the player from the house if they were
//             lodging there or about the town (player.innBans, the bar
//             Hospitality.quote and the door already honour).
//   KEEPER    the register remembers troublemakers (RoomLocks._caught);
//             `isBarred` is what the keeper reads.
//
// Real economy: the guest's bed is paid by Hospitality.npcPays (their purse
// into the keeper's, a traveller's out of the town's common purse); their chest
// is stocked out of the town's market; nothing is made from nowhere. Saved on
// world.innGuests. No randomness is drawn from the shared RNG: every choice is
// a hash. The daily tick is called from Hospitality.processDay.

import { DataLoader } from '../core/dataLoader.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const _day = world => Math.floor(_num(world && world.day));
const _seed = world => (world && world.generationParams && world.generationParams.seed) || 0;
function _hash(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return h >>> 0;
}
const _u = str => _hash(str) / 4294967296;
const _range = (rng, [lo, hi]) => lo + Math.round((hi - lo) * rng);

const DEFAULTS = {
    enabled: true,
    kinds: { traveler: { weight: 6, label: 'a traveller' }, merchant: { weight: 2, label: 'a merchant' }, pilgrim: { weight: 1, label: 'a pilgrim' } },
    pilgrimNearHolySite: { radius: 6, weightMult: 4 },
    sleepHours: [22, 6],
    stay: [1, 3],
    keepDays: 24,
    registerMax: 40,
    chests: {},
    hue: { banDays: [8, 20], suspectIfLodging: 0.9, suspectIfInTown: 0.45, standing: -6, dispositionHit: -15 },
    trouble: { banDays: [6, 20] },
    texts: {},
};

export const InnGuests = {
    data() {
        return (DataLoader.get && DataLoader.get('innGuests')) || (DataLoader._gamedata && DataLoader._gamedata.innGuests) || {};
    },

    cfg() {
        const d = InnGuests.data();
        return {
            ...DEFAULTS, ...d,
            kinds: { ...DEFAULTS.kinds, ...(d.kinds || {}) },
            hue: { ...DEFAULTS.hue, ...(d.hue || {}) },
            trouble: { ...DEFAULTS.trouble, ...(d.trouble || {}) },
        };
    },

    enabled() {
        return InnGuests.cfg().enabled !== false;
    },

    // ──────────── STATE ────────────

    state(world) {
        if (!world) return { v: 1, houses: {} };
        if (!world.innGuests || typeof world.innGuests !== 'object') world.innGuests = { v: 1, houses: {} };
        if (!world.innGuests.houses || typeof world.innGuests.houses !== 'object') world.innGuests.houses = {};
        return world.innGuests;
    },

    serialize(world) {
        return world && world.innGuests ? JSON.parse(JSON.stringify(world.innGuests)) : null;
    },

    restore(saved, world) {
        if (!world) return;
        world.innGuests = saved && typeof saved === 'object' ? JSON.parse(JSON.stringify(saved)) : { v: 1, houses: {} };
        InnGuests.state(world);
    },

    /** One house's register: { reg: { key: entry }, slots: { night: { slot: key } }, trouble: [], q, r } */
    house(world, houseId, create = true) {
        const st = InnGuests.state(world);
        let h = st.houses[houseId];
        if (!h && create) h = st.houses[houseId] = { reg: {}, slots: {}, trouble: [], q: null, r: null };
        if (h) {
            if (!h.reg) h.reg = {};
            if (!h.slots) h.slots = {};
            if (!Array.isArray(h.trouble)) h.trouble = [];
        }
        return h || null;
    },

    // ──────────── BOOKING ────────────

    /** What a lodger is: a traveller, a merchant, a pilgrim (a hash; pilgrims thick near a holy site). */
    kindOf(world, key, nearHoly = false) {
        const C = InnGuests.cfg();
        const entries = Object.entries(C.kinds);
        const mult = nearHoly ? _num((C.pilgrimNearHolySite || {}).weightMult, 4) : 1;
        const w = entries.map(([id, k]) => Math.max(0, _num(k.weight, 1)) * (id === 'pilgrim' ? mult : 1));
        const total = w.reduce((a, b) => a + b, 0) || 1;
        let x = _u(`${_seed(world)}|gkind|${key}`) * total;
        for (let i = 0; i < entries.length; i++) { x -= w[i]; if (x < 0) return entries[i][0]; }
        return entries[0][0];
    },

    /** The slot a booking takes that night: a hash start, the first free from there; null when the house is full. */
    _freeSlot(world, houseId, key, night, rooms, taken) {
        const n = Math.max(1, Math.floor(rooms));
        const start = Math.floor(_u(`${_seed(world)}|${night}|${houseId}|${key}|slot`) * n);
        for (let i = 0; i < n; i++) {
            const s = (start + i) % n;
            if (!taken[s]) return s;
        }
        return null;
    },

    /**
     * Book a room for the night: the player ('player') or a guest. Keeps the
     * slot a guest held last night while it is free; else plans a new one.
     * guest: { key, name, nearHoly? }. → the entry (slot null = a bunk in the common room)
     */
    book(world, houseId, guest, night, rooms, opts = {}) {
        if (!InnGuests.enabled() || !world || !houseId || !guest || !guest.key) return null;
        const h = InnGuests.house(world, houseId);
        const C = InnGuests.cfg();
        const key = String(guest.key);
        const taken = h.slots[night] || (h.slots[night] = {});
        let e = h.reg[key];
        if (!e) {
            const kind = key === 'player' ? 'player' : InnGuests.kindOf(world, key, !!guest.nearHoly);
            const stay = key === 'player' ? 1 : _range(_u(`${_seed(world)}|${houseId}|${key}|stay`), C.stay);
            e = h.reg[key] = { key, name: guest.name || key, kind, slot: null, first: night, last: night, nights: 0, until: night + Math.max(1, stay) - 1, robbed: null, cried: false, chests: [] };
            if (Object.keys(h.reg).length > _num(C.registerMax, 40)) InnGuests._evict(world, h, night);
        }
        if (guest.name) e.name = guest.name;
        // The same room as last night while it is free; else the first free slot
        let slot = e.slot;
        if (slot == null || (taken[slot] != null && taken[slot] !== key) || slot >= Math.max(1, rooms)) slot = InnGuests._freeSlot(world, houseId, key, night, rooms, taken);
        if (slot != null) taken[slot] = key;
        e.slot = slot;
        if (e.last !== night || e.nights === 0) e.nights += 1;
        e.last = night;
        if (opts.until != null) e.until = opts.until;
        if (opts.q != null) { h.q = opts.q; h.r = opts.r; }
        if (opts.name) h.name = opts.name;
        for (const d of Object.keys(h.slots)) if (Number(d) < night - 3) delete h.slots[d];
        return e;
    },

    /** A guest is booked tonight (checked in this night, still in their stay)? */
    here(world, houseId, key, night) {
        const h = InnGuests.house(world, houseId, false);
        const e = h && h.reg[String(key)];
        return !!e && e.last === night;
    },

    entry(world, houseId, key) {
        const h = InnGuests.house(world, houseId, false);
        return (h && h.reg[String(key)]) || null;
    },

    /** Tonight's lodgers: [entry] (the player's included). */
    tonight(world, houseId, night) {
        const h = InnGuests.house(world, houseId, false);
        return h ? Object.values(h.reg).filter(e => e.last === night) : [];
    },

    /**
     * The numbered doors the slots meet. doors: the house's let-room doors
     * ({ floor, no, key, roomId, kind }). Entries sorted by slot; a clash
     * probes to the next free door. → Map: guest key → door
     */
    layout(world, houseId, night, doors) {
        const out = new Map();
        const guest = (doors || []).filter(d => d.kind === 'guest').sort((a, b) => _num(a.floor) - _num(b.floor) || _num(a.no) - _num(b.no));
        if (!guest.length) return out;
        const used = new Set();
        const list = InnGuests.tonight(world, houseId, night).filter(e => e.slot != null).sort((a, b) => a.slot - b.slot);
        for (const e of list) {
            for (let i = 0; i < guest.length; i++) {
                const d = guest[(e.slot + i) % guest.length];
                if (used.has(d.key)) continue;
                used.add(d.key);
                out.set(e.key, d);
                break;
            }
        }
        return out;
    },

    /** Who lies behind this door tonight: [{ key, name, kind, asleep }] — not the player (they have the key). */
    occupants(world, houseId, night, hour, doors, door) {
        if (!door) return [];
        const lay = InnGuests.layout(world, houseId, night, doors);
        const out = [];
        for (const [key, d] of lay) {
            if (d.key !== door.key || key === 'player') continue;
            const e = InnGuests.entry(world, houseId, key);
            if (e) out.push({ key, name: e.name, kind: e.kind, asleep: InnGuests.isAsleepAt(hour) });
        }
        return out;
    },

    /** Is a guest abed at this hour of the day (sleepHours: late evening till dawn)? */
    isAsleepAt(hour) {
        const [a, b] = InnGuests.cfg().sleepHours || [22, 6];
        const h = ((_num(hour, 12) % 24) + 24) % 24;
        return a > b ? (h >= a || h < b) : (h >= a && h < b);
    },

    /** The room's number to speak of: 'No. 4'. */
    roomName(door) {
        return door && door.no != null ? `No. ${door.no}` : (door && door.name) || 'the room';
    },

    // ──────────── LUGGAGE ────────────

    /** The extra context for the chest of a guest's room, so Containers keys and stocks it apart. */
    chestGuest(entry, houseId) {
        return entry ? { key: entry.key, name: entry.name, kind: entry.kind, houseId } : null;
    },

    /** The loot table of a guest's chest by their kind (data chests). */
    chestTable(kind) {
        return (InnGuests.cfg().chests || {})[kind] || [];
    },

    /** Remember a container key so the chest's record goes when the guest does. */
    rememberChest(world, houseId, guestKey, containerKey) {
        const e = InnGuests.entry(world, houseId, guestKey);
        if (!e || !containerKey) return;
        if (!Array.isArray(e.chests)) e.chests = [];
        if (!e.chests.includes(containerKey)) e.chests.push(containerKey);
    },

    // ──────────── ROBBERY, TROUBLE, THE KEEPER ────────────

    /** A guest's chest was robbed (by the player). The cry goes up at dawn. */
    noteRobbed(world, houseId, guestKey, day, by = 'player') {
        const e = InnGuests.entry(world, houseId, guestKey);
        if (!e) return false;
        e.robbed = { day: _num(day, _day(world)), by };
        e.cried = false;
        return true;
    },

    /** The keeper writes a name in the register of troublemakers (and may bar them: days > 0). */
    troublemaker(world, houseId, name, why, days = 0) {
        const h = InnGuests.house(world, houseId);
        if (!h) return null;
        const day = _day(world);
        const rec = { name: String(name || 'someone'), why: String(why || 'trouble'), day, until: days > 0 ? day + days : null };
        h.trouble.push(rec);
        if (h.trouble.length > 20) h.trouble.shift();
        return rec;
    },

    /** Is this name barred at the house by the keeper's register (until a day)? → the day or null */
    isBarred(world, houseId, name, day = null) {
        const h = InnGuests.house(world, houseId, false);
        if (!h) return null;
        const d = day == null ? _day(world) : day;
        const rec = h.trouble.filter(t => t.name === name && t.until != null && t.until > d).sort((a, b) => b.until - a.until)[0];
        return rec ? rec.until : null;
    },

    /** The dawn cry: robbed guests raise the house; the keeper bars the player. → [notice] */
    _hue(world, player, houseId, e, day, out) {
        const C = InnGuests.cfg();
        e.cried = true;
        const H = C.hue;
        const [lo, hi] = Array.isArray(H.banDays) ? H.banDays : [8, 20];
        const days = Math.round(lo + (hi - lo) * _u(`${_seed(world)}|${day}|${houseId}|${e.key}|hue`));
        let suspect = false;
        if (player && e.robbed && e.robbed.by === 'player') {
            const h = InnGuests.house(world, houseId, false);
            const L = player.lodging;
            const lodging = !!(L && L.id === houseId);
            const inTown = !!(h && h.q != null && player.q === h.q && player.r === h.r);
            const odds = lodging ? _num(H.suspectIfLodging, 0.9) : inTown ? _num(H.suspectIfInTown, 0.45) : 0;
            suspect = odds > 0 && _u(`${_seed(world)}|${day}|${houseId}|${e.key}|suspect`) < odds;
        }
        const vars = { guest: e.name, room: e.roomNo != null ? `No. ${e.roomNo}` : 'their room', days, house: (InnGuests.house(world, houseId, false) || {}).name || 'the house', keeper: 'The keeper' };
        const fill = (t) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
        const T = C.texts || {};
        if (suspect) {
            if (!player.innBans || typeof player.innBans !== 'object') player.innBans = {};
            player.innBans[houseId] = Math.max(_num(player.innBans[houseId]), day + days);
            InnGuests.troublemaker(world, houseId, 'player', 'a guest\'s chest robbed', days);
            const k = player.kingdom != null ? player.kingdom : null;
            if (k != null && player.reputation) player.reputation[k] = _num(player.reputation[k]) + _num(H.standing, -6);
            out.push({ icon: '🚨', title: 'Hue and Cry', text: fill(T.hue || '"Thief!" {guest} raises the house, and {keeper} bars the door against you for {days} days.'), type: 'error' });
        } else if (player && e.robbed && e.robbed.by === 'player' && e.robbed.noticed !== false) {
            out.push({ icon: '🔔', title: 'A Robbed Guest', text: fill(T.hueNone || '{guest} has found the chest in {room} rifled. {keeper} swears to know the thief.'), type: 'warning' });
        }
        return suspect;
    },

    /** Drop expired guests (and the chests they left in the town's record). */
    _evict(world, h, night) {
        const C = InnGuests.cfg();
        const keep = _num(C.keepDays, 24);
        for (const [k, e] of Object.entries(h.reg)) {
            if (night - _num(e.last) <= keep && !(e.robbed && !e.cried)) continue;
            InnGuests._dropChests(world, h, e);
            delete h.reg[k];
        }
        // Still too many: the oldest go
        const rest = Object.values(h.reg).filter(e => e.key !== 'player').sort((a, b) => a.last - b.last);
        while (rest.length > _num(C.registerMax, 40)) {
            const e = rest.shift();
            InnGuests._dropChests(world, h, e);
            delete h.reg[e.key];
        }
    },

    _dropChests(world, h, e) {
        if (!e || !Array.isArray(e.chests) || !e.chests.length || h.q == null || typeof world.getTile !== 'function') return;
        const t = world.getTile(h.q, h.r);
        const s = t && t.settlement;
        if (s && s.larders) for (const ck of e.chests) delete s.larders[ck];
        e.chests = [];
    },

    // ──────────── THE REGISTER, FOR THE PANELS ────────────

    view(world, houseId, night = null) {
        const h = InnGuests.house(world, houseId, false);
        const n = night == null ? _day(world) : night;
        if (!h) return { tonight: [], past: [], trouble: [] };
        const all = Object.values(h.reg).filter(e => e.key !== 'player');
        return {
            tonight: all.filter(e => e.last === n).map(e => ({ key: e.key, name: e.name, kind: e.kind, nights: e.nights, slot: e.slot })),
            past: all.filter(e => e.last < n).sort((a, b) => b.last - a.last).slice(0, 8).map(e => ({ name: e.name, kind: e.kind, nights: e.nights, last: e.last })),
            trouble: h.trouble.slice(-6),
        };
    },

    // ──────────── THE DAY ────────────

    /** Each day (from Hospitality.processDay): the hue and cry for robbed guests; the old register cleared. → { notices } */
    processDay(world, player) {
        const notices = [];
        if (!InnGuests.enabled() || !world || !world.innGuests) return { notices };
        const day = _day(world);
        for (const [houseId, h] of Object.entries(world.innGuests.houses || {})) {
            for (const e of Object.values(h.reg || {})) {
                if (e.robbed && !e.cried && day > _num(e.robbed.day)) InnGuests._hue(world, player, houseId, e, day, notices);
            }
            if (day % 7 === 0) InnGuests._evict(world, h, day);
            if (!Object.keys(h.reg).length && !h.trouble.length) delete world.innGuests.houses[houseId];
        }
        return { notices };
    },
};
