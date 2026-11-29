// ============================================
// NAVY HANDS — the men who sail the realms' fleets, and the men they take
// ============================================
// A realm's fleet (world/kingdomNavy.js) is a number of strength; here it is
// men too. Each day, for every realm with a fleet:
//
//   • strength sunk in battle (navy.sunk: fleet battles, a beaten blockade
//     squadron or patrol) takes its men: survivorShare of them come home
//     into the realm's ports' pools of sailors, the rest are dead;
//   • the fleet wants sailorsPerStrength men a point (less the convicts at
//     the crown's oars, systems/penalLabour.js navy.convictOars): short, it
//     signs them on out of its ports' pools (Ships._takeSailors), as far as
//     they hold; over (laid up, rotted, sold off), the men are paid off into
//     them (Ships._returnSailors);
//   • what strength has no men is navy.unmanned: it stays in harbour
//     (KingdomNavy.effectiveStrength leaves it out).
//
// A ship of the player's carried by a realm's boarders: her hull joins its
// fleet (takeHull) and her hands are its prisoners (takePrisoners), held
// prisonerDays and then let go into the realm's nearest port's pool.
//
// State: kingdom.navy.hands / unmanned / sunk / drowned (saved with the
// kingdom); world.seaPrisoners = [{ kid, n, q, r, from, until }] (saved,
// systems/saveLoad.js). Tuning: KingdomNavy.CONFIG.hands (data/military.json
// → kingdomNavy.hands). Explicit params; no globals; no RNG.

import { Hex } from '../core/hex.js';
import { KingdomNavy } from '../world/kingdomNavy.js';
import { Ships } from './ships.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function _kingdom(world, id) {
    if (!world || id == null) return null;
    if (typeof world.getKingdom === 'function') return world.getKingdom(id) || null;
    return (world.kingdoms || []).find(k => k && String(k.id) === String(id)) || null;
}

export const NavyHands = {
    config() {
        return { sailorsPerStrength: 1, survivorShare: 0.35, prisonerDays: 40, hullShare: 1, ...(KingdomNavy.CONFIG.hands || {}) };
    },

    serialize(world) { return world && Array.isArray(world.seaPrisoners) && world.seaPrisoners.length ? world.seaPrisoners : null; },
    restore(saved, world) { if (world) world.seaPrisoners = Array.isArray(saved) ? saved : []; },

    /** The realm's ports, nearest (q, r) first when given. → [{ q, r }] */
    _ports(world, k, q = null, r = null) {
        const sites = ((k && k.navy && k.navy.portSites) || []).filter(p => p && Number.isFinite(p.q) && Ships.isPortTile(world, p.q, p.r));
        if (Number.isFinite(q) && Number.isFinite(r)) {
            const W = world.width || 0;
            const d = p => (W ? Hex.wrappingDistance(p.q, p.r, q, r, W) : Hex.distance(p.q, p.r, q, r));
            sites.sort((a, b) => d(a) - d(b));
        }
        return sites;
    },

    /** `n` men into the realm's ports' pools (nearest first, else the nearest port to (q, r)). → how many went. */
    _ashore(world, k, n, q = null, r = null) {
        let left = Math.max(0, Math.floor(_num(n)));
        if (!left) return 0;
        const ports = NavyHands._ports(world, k, q, r);
        if (ports.length) {
            // (spread over its ports, a share each)
            const each = Math.max(1, Math.ceil(left / ports.length));
            for (const p of ports) {
                if (left <= 0) break;
                left -= Ships._returnSailors(world, p.q, p.r, Math.min(each, left));
            }
        }
        if (left > 0 && Number.isFinite(q)) left -= Ships._returnSailors(world, q, r, left);
        return Math.max(0, Math.floor(_num(n))) - left;
    },

    /** Sign on up to `n` men out of the realm's ports' pools. → how many. */
    _signOn(world, k, n) {
        let left = Math.max(0, Math.floor(_num(n)));
        let got = 0;
        for (const p of NavyHands._ports(world, k)) {
            if (left <= 0) break;
            const at = Ships.sailorsAt(world, p.q, p.r);
            const k2 = at ? Ships._takeSailors(world, p.q, p.r, Math.min(left, at.n)) : 0;
            got += k2;
            left -= k2;
        }
        return got;
    },

    /** One realm's fleet's men for the day. */
    manFleet(world, k) {
        if (!k || !k.navy) return;
        const n = k.navy;
        if (k.isAlive === false) {
            // (a fallen realm's fleet is paid off: its men go ashore into the ports it kept, else the nearest)
            const h = Math.max(0, Math.floor(_num(n.hands)));
            if (h > 0) {
                const site = (n.portSites || [])[0];
                const went = NavyHands._ashore(world, k, h, site ? site.q : null, site ? site.r : null);
                n.hands = h - went;
            }
            return;
        }
        const C = NavyHands.config();
        const per = Math.max(0, _num(C.sailorsPerStrength, 1));
        n.hands = Math.max(0, Math.floor(_num(n.hands)));
        // The ships sunk: their men, some home, the rest dead
        if (_num(n.sunk) > 0) {
            const lost = Math.min(n.hands, Math.round(_num(n.sunk) * per));
            const home = Math.floor(lost * _num(C.survivorShare, 0.35));
            n.hands -= lost;
            NavyHands._ashore(world, k, home);
            n.drowned = _num(n.drowned) + (lost - home);
            n.sunk = 0;
        }
        const oars = Math.max(0, _num(n.convictOars));
        const want = Math.max(0, Math.round(_num(n.strength) * per) - oars);
        if (n.hands > want) {
            NavyHands._ashore(world, k, n.hands - want);
            n.hands = want;
        } else if (n.hands < want) {
            n.hands += NavyHands._signOn(world, k, want - n.hands);
        }
        n.unmanned = per > 0 ? Math.max(0, Math.round(_num(n.strength) - (n.hands + oars) / per)) : 0;
    },

    /** The day: every realm's fleet manned; prisoners whose time is up let go. */
    processDay(world) {
        if (!world) return;
        for (const k of world.kingdoms || []) if (k && k.navy && k.navy._init) NavyHands.manFleet(world, k);
        NavyHands._releasePrisoners(world);
    },

    /** A captured ship's hull joins the realm's fleet. → strength added. */
    takeHull(world, kid, ship) {
        const k = _kingdom(world, kid);
        if (!k || k.isAlive === false || !ship) return 0;
        KingdomNavy.ensure(k);
        const add = Math.max(1, Math.round(Ships._getShipCombatStrength(ship) * _num(NavyHands.config().hullShare, 1)));
        k.navy.strength = _num(k.navy.strength) + add;
        return add;
    },

    /** `n` men taken prisoner by the realm at (q, r). → how many. */
    takePrisoners(world, kid, q, r, n, from = '') {
        const k = Math.max(0, Math.floor(_num(n)));
        if (!world || !k) return 0;
        if (!Array.isArray(world.seaPrisoners)) world.seaPrisoners = [];
        world.seaPrisoners.push({ kid, n: k, q, r, from: String(from || ''), until: _num(world.day) + Math.round(_num(NavyHands.config().prisonerDays, 40)) });
        return k;
    },

    /** Prisoners held by realms now (all, or of one realm). */
    prisoners(world, kid = null) {
        return (Array.isArray(world && world.seaPrisoners) ? world.seaPrisoners : []).filter(p => kid == null || String(p.kid) === String(kid));
    },

    _releasePrisoners(world) {
        const list = Array.isArray(world.seaPrisoners) ? world.seaPrisoners : [];
        if (!list.length) return;
        const day = _num(world.day);
        world.seaPrisoners = list.filter(p => {
            if (day < _num(p.until)) return true;
            const k = _kingdom(world, p.kid);
            const went = NavyHands._ashore(world, k, p.n, p.q, p.r);
            // (no port anywhere to put them ashore: they are held on)
            if (went < p.n) { p.n -= went; return true; }
            return false;
        });
    },
};
