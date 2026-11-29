// ============================================
// FAR CALLS — the day's arrivals of people sent for from afar
// ============================================
// player.farCalls (systems/farHire.js add) holds every coming record but the
// temple keeper's (player/templeKeeping.js keeps its own). Each day the ones
// due arrive: moved with their household (FarHire.arrive), then handed to the
// system that sent for them by `purpose`:
//
//   purpose → Module.onFarArrive(player, world, rec, arrived)
//             arrived = { p, folk, s, home? } (their new roster record), or
//             null (they died or left before setting out). The handler puts
//             them to work and returns a notice { title, text } or null.
//   Module.farArriveOpts(rec) (optional) → opts for FarHire.arrive
//             ({ alone: true } to move only the person).
//
// A handler that is missing still lets them arrive (they simply settle).

import { FarHire } from '../systems/farHire.js';
import { TownSchool } from '../systems/townSchool.js';
import { TownJobs } from '../systems/townJobs.js';
import { Raising } from '../systems/raising.js';
import { Stewards } from '../systems/stewards.js';
import { Household } from './household.js';
import { FaithClergy } from './faithClergy.js';

const HANDLERS = {
    school: () => TownSchool,
    trade: () => TownJobs,
    tutor: () => Raising,
    steward: () => Stewards,
    servant: () => Household,
    mission: () => FaithClergy,
};

export const FarCalls = {
    /** The module that handles a purpose, or null. */
    handler(purpose) {
        const f = HANDLERS[purpose];
        return f ? f() : null;
    },

    /** The day's arrivals → { arrived: [{ title, text, purpose }], failed: [{ name, purpose, text }] } */
    processDay(player, world) {
        const out = { arrived: [], failed: [] };
        if (!player || !world || !Array.isArray(player.farCalls) || !player.farCalls.length) return out;
        for (const rec of player.farCalls.slice()) {
            if (!FarHire.due(world, rec)) continue;
            FarHire.remove(player, rec);
            const H = FarCalls.handler(rec.purpose);
            const opts = { player, ...(H && typeof H.farArriveOpts === 'function' ? H.farArriveOpts(rec) || {} : {}) };
            let arrived = null;
            try { arrived = FarHire.arrive(world, rec, opts); } catch (e) { arrived = null; }
            let note = null;
            if (H && typeof H.onFarArrive === 'function') {
                try { note = H.onFarArrive(player, world, rec, arrived); } catch (e) { note = null; }
            }
            if (!arrived) out.failed.push({ name: rec.name, purpose: rec.purpose, text: (note && note.text) || `${rec.name} never came.` });
            else out.arrived.push({ purpose: rec.purpose, title: (note && note.title) || '🧳 Arrived', text: (note && note.text) || `${rec.name} has come from ${rec.from.town}.` });
        }
        return out;
    },
};
