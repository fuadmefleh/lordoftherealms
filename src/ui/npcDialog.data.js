// NPC dialog line tables — read from data/npcDialog.json (through DataLoader),
// so the content lives in the data and not in code. The old names stay: each
// is a live view of its table there (byType.<key>), so a mod or an edited
// gamedata.json is seen without a reload. Before the data is loaded a table
// holds only a word or two for the villager, never nothing.
//
// Job-keyed lines (byJob: an occupation from systems/townJobs.js) are read
// through dialogData() / jobTable(); the dialog's helpers prefer them to the
// type's (ui/npcDialog/helpers.js _linesFor).

import { DataLoader } from '../core/dataLoader.js';

const FALLBACK = {
    greetings: { villager: ['Oh, hello there!'] },
    returning: { villager: ['Oh, it\'s you again!'] },
    respectful: { villager: ['Everyone talks about you! Welcome!'] },
    hostile: { villager: ['Oh no, not you again...'] },
    rumours: { villager: ['Prices at market have been climbing.'] },
    farewells: { villager: ['Take care, stranger.'] },
    threatResponses: { villager: ['*stammers* W-what did I do?!'] },
    threatSuccess: { villager: ['I\'ll tell you everything!', 'Take it, just go!'] },
    flatterResponses: { villager: ['You\'re too kind, really!'] },
    flatterSuccess: { villager: ['Here, take this — I insist!', 'Let me tell you something.'] },
    questHooks: {},
    locationInfo: { villager: ['Everything\'s fairly close together here.'] },
};

/** The whole of data/npcDialog.json ({} before the data is loaded). */
export function dialogData() {
    const d = DataLoader._gamedata && DataLoader._gamedata.npcDialog;
    return d && typeof d === 'object' ? d : {};
}

function _byType(key) {
    const t = dialogData().byType;
    const v = t && t[key];
    return v && typeof v === 'object' ? v : (FALLBACK[key] || {});
}

/** A live, read-only view of byType[key] that iterates like the plain object it replaced. */
function _table(key) {
    return new Proxy({}, {
        get: (_, k) => _byType(key)[k],
        has: (_, k) => k in _byType(key),
        ownKeys: () => Reflect.ownKeys(_byType(key)),
        getOwnPropertyDescriptor: (_, k) => {
            const t = _byType(key);
            return Object.prototype.hasOwnProperty.call(t, k) ? { value: t[k], enumerable: true, configurable: true, writable: false } : undefined;
        },
    });
}

/** byJob[job][kind] — an occupation's own lines, or null. */
export function jobTable(job, kind) {
    const J = dialogData().byJob;
    const t = job && J && J[job];
    const v = t && t[kind];
    return Array.isArray(v) && v.length ? v : null;
}

export const GREETINGS = _table('greetings');
export const RETURNING_GREETINGS = _table('returning');
export const RESPECTFUL_GREETINGS = _table('respectful');
export const HOSTILE_GREETINGS = _table('hostile');
export const RUMORS = _table('rumours');
export const FAREWELLS = _table('farewells');
export const THREAT_RESPONSES = _table('threatResponses');
export const THREAT_SUCCESS = _table('threatSuccess');
export const FLATTER_RESPONSES = _table('flatterResponses');
export const FLATTER_SUCCESS = _table('flatterSuccess');
export const NPC_QUEST_HOOKS = _table('questHooks');
export const LOCATION_INFO = _table('locationInfo');

/** Time-of-day and weather asides ({ morning: [...] }, { rain: [...] }). */
export const TIME_COMMENTS = new Proxy({}, { get: (_, k) => (dialogData().time || {})[k] });
export const WEATHER_COMMENTS = new Proxy({}, { get: (_, k) => (dialogData().weather || {})[k] });
