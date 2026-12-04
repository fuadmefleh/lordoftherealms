// ============================================
// NPC KNOWLEDGE — what townsfolk can truthfully tell the player
// ============================================
// The dialog's "What do you know of the realm?", "Tell me about this place"
// and the rumour fallback used to fill templates with random words (a made-up
// tariff, a made-up army). Here every answer is read from the world:
//
//   realm  — the ruler (and their temper), wars and allies, the army against
//            the other realms', how firmly the crown holds the land, its
//            tariffs, bans and embargoes (systems/tradePolicy.js), taxes, the
//            treasury and its debts, the faith and its unity, the harvest
//            outlook where the NPC lives (world/harvests.js);
//   town   — its size and realm, the buildings and who keeps them (the inner
//            map's, passed in), what its market is short of or glutted with
//            (world/settlementMarket.js), its guilds, the old places and the
//            outlaws round about (systems/delves.js, systems/outlawLairs.js);
//   rumour — a shortage in a town nearby, a lair raiding, a ruin nobody came
//            back from, a war, a failing harvest elsewhere, word of folk the
//            player knows.
//
// Who is asked matters (data/npcKnowledge.json): a noble knows the court, a
// guard the army, a merchant the tariffs; outside their own field an NPC
// speaks from hearsay — a band can be off by one, and they say so ("— or so
// folk say"). How they feel about the player decides how much they share; at
// warm terms they add what is not said in the street (the crown's debts,
// soldiers unpaid). A guard who tells of a lair puts it on the player's map.
//
// Also: how hard an NPC is to flatter or persuade (personality, mood, being
// flattered before), and the cheap uses of goodwill — a bargain from a
// trader, a favour from anyone else.
//
// Deterministic: choices are hashes of a seed the caller passes (no draws on
// the shared RNG). World/player/npc passed in.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { PlayerInventory } from '../core/inventory.js';
import { Harvests } from '../world/harvests.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { TradePolicy } from './tradePolicy.js';
import { OutlawLairs } from './outlawLairs.js';
import { NpcTasks } from './npcTasks.js';
import { Townsfolk } from './townsfolk.js';
import { SocialSkills } from './socialSkills.js';
import { Ledger } from './ledger.js';
import { Names } from '../core/names.js';
import { Economy } from '../world/economy.js';
import { MoneySupply } from '../world/moneySupply.js';
import { Infrastructure } from './infrastructure.js';
// (what one townsperson can truly say of another: their grudges, courtships, and what they think of your House)
import { Brawls } from './brawls.js';
import { Romance } from './romance.js';
import { NpcMemory } from './npcMemory.js';

const DEFAULTS = {
    expertise: {
        villager: { topics: ['ruler', 'harvest', 'wars'], sure: 0, places: 1 },
    },
    hedges: ['— or so folk say'],
    guarded: ['*shrugs* '],
    openers: { sure: [''], hearsay: [''], guarded: [''] },
    bands: {
        army: ['barely an army worth the name', 'a small army', 'a middling army', 'a large army', 'the greatest host of any realm'],
        stability: ['close to open revolt', 'restless', 'settled enough', 'firmly held'],
        harvest: ['failing', 'thin', 'fair', 'bumper'],
        unity: ['split by heresy', 'of many minds', 'devout', 'devout to a man'],
        treasury: ['near empty', 'lean', 'comfortable', 'overflowing'],
    },
    social: {
        flatter: { base: 3, traits: {}, types: {}, warm: -1, cold: 1, again: 2 },
        persuade: { base: 5, traits: {}, types: {}, warm: -1, cold: 2 },
    },
    favour: { minDisposition: 65, cost: 8, everyDays: 30, bargainMin: 50, bargainCost: 5, bargainMax: 0.15, repayDays: 30, repaidWarmth: 4, lateWarmth: 1, overdueCold: -6 },
    // Who knows the land best (expertise places 3+) knows it further out, and a second old place
    wideKnowledge: { lairRadius: 10, siteRadius: 8, wideLairRadius: 16, wideSiteRadius: 14, wideAt: 3 },
    // Who won't tell you anything: below refuseBelow they always send you off, below
    // grudgingBelow they do so grudgingChance% of the time; a grudge always does.
    rebuff: {
        refuseBelow: 25, grudgingBelow: 40, grudgingChance: 50, pester: -1,
        lines: {
            grudge: ['After what you did to {victim}? Ask me nothing.'],
            hostile: ['Shove off.'],
            cold: ['I\'ve nothing to say to you.'],
            wary: ['*shrugs* Couldn\'t say.'],
        },
        topics: {},
    },
};

/** What learning a topic adds to the player's knowledge of the realm (player.learnAboutKingdom). */
const TOPIC_CATEGORY = { ruler: 'ruler', wars: 'diplomacy', army: 'military', tariffs: 'economy', fiscal: 'economy', religion: 'religion', stability: 'basics', harvest: 'economy' };

const TRADERS = ['merchant', 'blacksmith_npc', 'traveler'];

let _cfg = null;
let _cfgSrc;

function _obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
function _num(v, d = 0) { return typeof v === 'number' && Number.isFinite(v) ? v : d; }
function _h(s) { return Utils.hashStr(String(s)) >>> 0; }
function _pick(arr, h) { return arr && arr.length ? arr[h % arr.length] : ''; }
function _clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function _pct(x) { return `${Math.round(x * 100)}%`; }
function _list(xs) { return xs.length <= 1 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`; }
function _good(id) { return String(id || 'goods').replace(/_/g, ' '); }
function _cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }
function _fill(t, vars) { return String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)); }
function _kingdom(world, id) {
    if (!world || id == null) return null;
    const k = (world.kingdoms || []).find(x => x && x.id === id);
    return k && k.isAlive !== false ? k : null;
}
function _dist(world, a, b, c, d) { return world && world.width ? Hex.wrappingDistance(a, b, c, d, world.width) : Hex.distance(a, b, c, d); }

export const NpcKnowledge = {
    config() {
        const src = DataLoader._gamedata ? DataLoader._gamedata.npcKnowledge : undefined;
        if (!_cfg || src !== _cfgSrc) {
            _cfgSrc = src;
            const d = _obj(src) || {};
            _cfg = { ...DEFAULTS, ...d };
            _cfg.expertise = { ...DEFAULTS.expertise, ...(_obj(d.expertise) || {}) };
            _cfg.bands = { ...DEFAULTS.bands, ...(_obj(d.bands) || {}) };
            _cfg.openers = { ...DEFAULTS.openers, ...(_obj(d.openers) || {}) };
            _cfg.social = { ...DEFAULTS.social, ...(_obj(d.social) || {}) };
            _cfg.favour = { ...DEFAULTS.favour, ...(_obj(d.favour) || {}) };
            _cfg.wideKnowledge = { ...DEFAULTS.wideKnowledge, ...(_obj(d.wideKnowledge) || {}) };
            const rb = _obj(d.rebuff) || {};
            _cfg.rebuff = { ...DEFAULTS.rebuff, ...rb, lines: { ...DEFAULTS.rebuff.lines, ...(_obj(rb.lines) || {}) }, topics: { ...(_obj(rb.topics) || {}) } };
        }
        return _cfg;
    },

    /** What an NPC knows of the realm: by their trade (an occupation, systems/townJobs.js) where the data has one, else their type. */
    expertise(type, job = null) {
        const E = NpcKnowledge.config().expertise;
        return (job && E[job]) || E[type] || E.villager || DEFAULTS.expertise.villager;
    },

    /** How many things an NPC will tell, by how they feel about the player. */
    shareCount(disposition) {
        const d = _num(disposition, 50);
        if (d < 30) return 1;
        if (d < 60) return 2;
        if (d < 75) return 3;
        return 4;
    },

    // ──────────── THE REALM ────────────

    /** A band index (0..n-1) for a value against ascending thresholds. */
    _band(value, thresholds) {
        let i = 0;
        while (i < thresholds.length && value >= thresholds[i]) i++;
        return i;
    },

    /**
     * The true state of a realm, topic by topic: { topic: { band?, bands?, say(band), secret? } }.
     * `at` = the settlement the NPC stands in (for the harvest).
     */
    facts(world, player, kingdom, at = null) {
        const B = NpcKnowledge.config().bands;
        const out = {};
        if (!kingdom) return out;
        const alive = (world && world.kingdoms || []).filter(k => k && k.isAlive !== false);

        // The ruler and their temper
        const lordTrait = kingdom.lord && Array.isArray(kingdom.lord.traits) && kingdom.lord.traits[0] && kingdom.lord.traits[0].name;
        const ls = kingdom.lastSuccession;
        const newRuler = ls && world && Number.isFinite(world.day) && world.day - _num(ls.day) <= 120 ? (ls.oldRulerName || null) : null;
        out.ruler = {
            say: () => `${kingdom.ruler || 'The crown'} rules ${kingdom.name}${lordTrait ? ` — ${String(lordTrait).toLowerCase()}, by all accounts` : ''}${newRuler ? `, since ${newRuler} passed` : ''}.`,
            vague: () => `${kingdom.ruler || 'Some lord or other'} sits on the throne.`,
        };

        // Wars and friends
        const wars = (kingdom.wars || []).map(id => _kingdom(world, id)).filter(Boolean).map(k => k.name);
        const allies = (kingdom.allies || []).map(id => _kingdom(world, id)).filter(Boolean).map(k => k.name);
        let worst = null;
        for (const [id, v] of Object.entries(kingdom.relations || {})) {
            const k = _kingdom(world, id);
            if (k && !wars.includes(k.name) && (!worst || v < worst.v)) worst = { name: k.name, v };
        }
        out.wars = {
            say: () => (wars.length ? `${kingdom.name} is at war with ${_list(wars)}.` : `${kingdom.name} is at peace.`)
                + (allies.length ? ` ${_list(allies)} ${allies.length > 1 ? 'stand' : 'stands'} with us.` : '')
                + (!wars.length && worst && worst.v <= -30 ? ` There's bad blood with ${worst.name}, though.` : ''),
            vague: () => (wars.length ? `There's fighting somewhere — ${wars[0]}, I think.` : 'No war that I know of.'),
        };

        // The army against the other realms'
        const mil = _num(kingdom.military);
        const avg = alive.length ? alive.reduce((s, k) => s + _num(k.military), 0) / alive.length : mil || 1;
        const rank = alive.filter(k => _num(k.military) > mil).length + 1;
        const armyBand = rank === 1 && alive.length > 2 ? 4 : NpcKnowledge._band(mil / Math.max(1, avg), [0.4, 0.8, 1.25]);
        const unpaid = kingdom.fisc && _num(kingdom.fisc.arrearsDays) >= 7;
        out.army = {
            band: armyBand, bands: B.army,
            say: (b) => `The crown keeps ${B.army[b]}${b === armyBand ? ` — some ${Math.round(mil / 50) * 50 || mil} men under arms` : ''}.`,
            secret: unpaid ? 'And between us — the soldiers haven\'t been paid in weeks.' : null,
        };

        // How firmly the land is held
        const stab = _num(kingdom.stability, 50);
        const stabBand = NpcKnowledge._band(stab, [30, 50, 72]);
        const revolt = (world && world.activeEvents || []).some(e => e && e.id === 'rebellion' && e.kingdomId === kingdom.id);
        out.stability = {
            band: stabBand, bands: B.stability,
            say: (b) => `The realm is ${B.stability[b]}${revolt ? ' — there\'s open rebellion in places' : ''}.`,
        };

        // Tariffs, bans, embargoes
        const p = kingdom.tradePolicy && typeof kingdom.tradePolicy === 'object' ? kingdom.tradePolicy : null;
        if (p) {
            const stance = TradePolicy.stance(p.stance);
            const avgImp = TradePolicy.avgImport(kingdom);
            const bans = Object.keys(p.bans || {}).filter(c => p.bans[c]).map(c => (TradePolicy.category(c) || { label: c }).label.toLowerCase());
            const embargoes = Object.keys(p.embargo || {}).filter(id => p.embargo[id]).map(id => _kingdom(world, id)).filter(Boolean).map(k => k.name);
            const treaties = Object.keys(p.treaty || {}).filter(id => p.treaty[id]).map(id => _kingdom(world, id)).filter(Boolean).map(k => k.name);
            const tariffBand = NpcKnowledge._band(avgImp, [0.05, 0.1, 0.16]);
            const tariffWords = ['light', 'moderate', 'stiff', 'ruinous'];
            out.tariffs = {
                band: tariffBand, bands: tariffWords,
                say: (b) => `The crown's trade policy is ${stance.label.toLowerCase()} — duties on imports are ${tariffWords[b]}${b === tariffBand ? `, about ${_pct(avgImp)}` : ''}.`
                    + (bans.length ? ` No exporting ${_list(bans)}.` : '')
                    + (embargoes.length ? ` Nothing may be traded with ${_list(embargoes)}.` : '')
                    + (treaties.length ? ` Goods from ${_list(treaties)} come in duty-free by treaty.` : ''),
            };
        }

        // Taxes, the treasury, the coin
        const fisc = kingdom.fisc || null;
        const fin = kingdom.finance || null;
        const debt = fin && Array.isArray(fin.debt) ? fin.debt.reduce((s, d) => s + _num(d.owed), 0) : 0;
        const treasBand = NpcKnowledge._band(_num(kingdom.treasury), [500, 2500, 8000]);
        out.fiscal = {
            band: treasBand, bands: B.treasury,
            say: (b) => `${fisc && fisc.level ? `Taxes are ${String(fisc.level).replace(/_/g, ' ')}, ` : ''}the royal coffers ${B.treasury[b]}.`
                + (fin && _num(fin.purity, 1) < 0.97 ? ' And the coin\'s been clipped — there\'s less silver in it than there was.' : ''),
            secret: debt > 500 ? `The crown owes the bankers some ${Utils.formatGold(Math.round(debt / 100) * 100)} gold.` : null,
        };

        // The faith
        const rel = kingdom.religion;
        if (rel && rel.name) {
            const unityBand = NpcKnowledge._band(_num(rel.unity, 70), [40, 65, 90]);
            const heresies = Array.isArray(rel.heresies) ? rel.heresies.length : 0;
            out.religion = {
                band: unityBand, bands: B.unity,
                say: (b) => `The realm keeps ${rel.name}; the people are ${B.unity[b]}.${heresies ? ` A heresy has taken root, too.` : ''}`,
            };
        }

        // The harvest where the NPC lives
        if (at && world && world.harvests) {
            const region = Harvests.regionOfTown(world, at);
            const f = region != null ? Harvests.forecast(world, region) : null;
            if (f) {
                const hb = NpcKnowledge._band(_num(f.est, 1), [0.82, 0.95, 1.1]);
                const blight = (f.blights || [])[0];
                out.harvest = {
                    band: hb, bands: B.harvest,
                    say: (b) => (f.settled ? `The last harvest hereabouts was ${B.harvest[b]}.` : `The harvest's looking ${B.harvest[b]} this year.`)
                        + (blight ? ` There's ${String(Harvests.blightName(blight)).toLowerCase()} in the fields.` : ''),
                };
            }
        }
        return out;
    },

    /**
     * An NPC's answer about a realm: true where they know it, hearsay (and
     * said so) where they don't, little to someone they dislike.
     * @returns {{ text, tone: 'sure'|'hearsay'|'guarded', topics: string[], learned: string[] }}
     */
    aboutKingdom(world, player, npc, kingdom, opts = {}) {
        const C = NpcKnowledge.config();
        const type = (npc && npc.type) || 'villager';
        const ex = NpcKnowledge.expertise(type, npc && npc.job);
        const disp = _num(opts.disposition, 50);
        const seed = opts.seed || `${npc && (npc.uid || npc.id)}|${kingdom && kingdom.id}`;
        const facts = NpcKnowledge.facts(world, player, kingdom, opts.settlement || null);
        const want = (ex.topics || []).filter(t => facts[t]);
        const n = Math.min(want.length, NpcKnowledge.shareCount(disp));
        if (!kingdom || !n) return { text: 'I\'m afraid I don\'t know much about the wider politics.', tone: 'hearsay', topics: [], learned: [] };
        const parts = [];
        const learned = ['basics'];
        let sureCount = 0;
        for (let i = 0; i < n; i++) {
            const topic = want[i];
            const f = facts[topic];
            const sure = (ex.topics || []).indexOf(topic) < _num(ex.sure);
            if (sure) {
                sureCount++;
                parts.push(f.say(f.band));
                if (TOPIC_CATEGORY[topic] && !learned.includes(TOPIC_CATEGORY[topic])) learned.push(TOPIC_CATEGORY[topic]);
                if (disp >= 75 && f.secret) parts.push(f.secret);
            } else {
                // Hearsay: a band may be off by one, and it is said as hearsay
                const h = _h(`${seed}|${topic}`);
                let text;
                if (f.bands && f.band != null) {
                    const off = h % 5 === 0 ? 1 : h % 5 === 1 ? -1 : 0;
                    const b = _clamp(f.band + off, 0, f.bands.length - 1);
                    text = f.say(b);
                } else {
                    text = (f.vague || f.say)(f.band);
                }
                const hedge = _pick(C.hedges, h >>> 3);
                parts.push(text.replace(/\.$/, '') + (hedge.startsWith(',') ? '' : ' ') + hedge + (/[.?!]$/.test(hedge) ? '' : '.'));
            }
        }
        const tone = disp < 30 ? 'guarded' : sureCount >= Math.ceil(n / 2) ? 'sure' : 'hearsay';
        const h0 = _h(`${seed}|open`);
        const open = tone === 'guarded' ? _pick(C.guarded, h0) + _pick(C.openers.guarded, h0 >>> 2) : _pick(C.openers[tone], h0);
        return { text: (open + parts.join(' ')).replace(/\s+/g, ' ').trim(), tone, topics: want.slice(0, n), learned };
    },

    // ──────────── THE TOWN ────────────

    /**
     * An NPC's account of the town and the land about it. `opts.buildings`:
     * the inner map's buildings ({ type, ownerName }). Guards (and the
     * well-disposed) name the outlaws close by — the lair goes on the map —
     * and anyone may point out an old place nobody has explored.
     * @returns {{ text, revealed: { lairs: number[], sites: [{q,r}] } }}
     */
    aboutTown(world, player, npc, settlement, opts = {}) {
        const type = (npc && npc.type) || 'villager';
        const ex = NpcKnowledge.expertise(type, npc && npc.job);
        const disp = _num(opts.disposition, 50);
        const seed = opts.seed || `${npc && (npc.uid || npc.id)}|town`;
        const revealed = { lairs: [], sites: [] };
        if (!settlement) return { text: 'Just a spot on the road, this. Nothing to tell.', revealed };
        const parts = [];
        const k = _kingdom(world, settlement.kingdom);
        parts.push(`This is ${settlement.name}, ${/^[aeiou]/i.test(settlement.type || 'town') ? 'an' : 'a'} ${settlement.type || 'settlement'} of some ${Math.round(_num(settlement.population, 100) / 10) * 10} souls${k ? `, held by ${Names.realm(k.name)}` : ', beholden to no crown'}.`);

        // Buildings and who keeps them
        const B = Array.isArray(opts.buildings) ? opts.buildings : [];
        const NAMES = { tavern: 'the tavern', blacksmith: 'the smithy', church: 'the church', temple: 'the temple', marketplace: 'the market', barracks: 'the barracks', town_hall: 'the town hall', manor: 'the manor', castle: 'the castle', granary: 'the granary', stable: 'the stables', guard_tower: 'the watchtower' };
        const PREF = { guard: ['barracks', 'guard_tower', 'town_hall'], priest: ['temple', 'church'], merchant: ['marketplace', 'warehouse', 'tavern'], blacksmith_npc: ['blacksmith', 'marketplace'], noble: ['manor', 'town_hall'], farmer: ['granary', 'farm', 'stable'] };
        const order = [...(PREF[type] || []), 'tavern', 'marketplace', 'church', 'temple', 'blacksmith', 'barracks', 'town_hall', 'manor'];
        const said = [];
        for (const t of order) {
            if (said.length >= 3) break;
            const b = B.find(x => x && x.type === t && !said.some(s => s.type === t));
            if (b && NAMES[t]) said.push(b);
        }
        if (said.length) {
            parts.push(_cap(_list(said.map(b => b.ownerName && b.ownerName !== (npc && npc.name)
                ? `${b.ownerName} keeps ${NAMES[b.type]}` : `there's ${NAMES[b.type]}`))) + '.');
        }

        // The market: what's short and what's cheap
        if (settlement.market && (TRADERS.includes(type) || ['farmer', 'villager', 'beggar'].includes(type) || disp >= 60)) {
            const short = SettlementMarket.worstShortage(settlement, 1.6);
            const glut = SettlementMarket.biggestGlut(settlement, 0.65);
            if (short) parts.push(`${_cap(_good(short.id))} is dear — the market's nearly out of it.`);
            if (glut && parts.length < 5) parts.push(`${_cap(_good(glut.id))}'s going cheap, mind.`);
        }

        // Guilds
        const guilds = Object.values(settlement.guilds || {}).filter(g => g && g.name).map(g => g.name);
        if (guilds.length && (TRADERS.includes(type) || type === 'noble')) parts.push(`The ${_list(guilds.slice(0, 2))} ${guilds.length > 1 ? 'have' : 'has'} a hall here.`);

        // The land about: outlaws and old places
        const places = _num(ex.places, 1) + (disp >= 60 ? 1 : 0) - (disp < 30 ? 1 : 0);
        if (world && places > 0) {
            const q = settlement.q, r = settlement.r;
            // A guard or a traveller who likes you (places 3+) knows the land further out, and two old places
            const WK = NpcKnowledge.config().wideKnowledge;
            const wide = places >= _num(WK.wideAt, 3);
            const lairRadius = wide ? _num(WK.wideLairRadius, 16) : _num(WK.lairRadius, 10);
            const siteRadius = wide ? _num(WK.wideSiteRadius, 14) : _num(WK.siteRadius, 8);
            let lairBest = null;
            for (const l of OutlawLairs.active(player)) {
                const d = _dist(world, q, r, l.q, l.r);
                if (d <= lairRadius && (!lairBest || d < lairBest.d)) lairBest = { l, d };
            }
            if (lairBest && (type === 'guard' || places >= 2)) {
                const l = lairBest.l;
                const dir = NpcTasks.direction(world, q, r, l.q, l.r);
                parts.push(`Outlaws hole up at ${l.name}, ${NpcTasks.distanceWords(lairBest.d)}${dir ? ` to the ${dir}` : ''}${l.leader && l.leader.name && !l.leader.slain ? ` — ${l.leader.name} leads them` : ''}.`);
                if (type === 'guard') OutlawLairs.reveal(player, l.id);
                else l.rumoured = true;
                revealed.lairs.push(l.id);
            }
            if (places >= 2) {
                const sites = NpcTasks.delveSites(world, q, r, siteRadius).slice(0, wide ? 2 : 1);
                sites.forEach((site, i) => {
                    const dir = NpcTasks.direction(world, q, r, site.q, site.r);
                    const name = site.name.replace(/^The /, 'the ');
                    parts.push(i === 0
                        ? `There's ${name} ${NpcTasks.distanceWords(site.d)}${dir ? ` to the ${dir}` : ''} — nobody's been to the bottom of it.`
                        : `And further out, ${name}, ${NpcTasks.distanceWords(site.d)}${dir ? ` to the ${dir}` : ''}. Few come back from that one the same.`);
                    const t = world.getTile ? world.getTile(site.q, site.r) : null;
                    if (t && !t.explored) t.explored = true;
                    revealed.sites.push({ q: site.q, r: site.r });
                });
            }
        }

        const keep = NpcKnowledge.shareCount(disp) + 1;
        let text = parts.slice(0, Math.max(1, keep + (parts.length > keep && disp >= 60 ? 1 : 0))).join(' ');
        if (disp < 30) text = _pick(NpcKnowledge.config().guarded, _h(seed)) + text;
        return { text, revealed };
    },

    // ──────────── THE OPEN ROAD ────────────

    /** The road-side lines (data/npcKnowledge.json → road). */
    roadConfig() {
        const R = _obj(NpcKnowledge.config().road) || {};
        return R;
    },

    /** How a walk of `d` days is put — days on foot, data/travel.json ("a day's walk", "two or three days"). */
    roadDays(d) {
        const steps = Array.isArray(NpcKnowledge.roadConfig().days) ? NpcKnowledge.roadConfig().days : [[0.8, 'less than a day\'s walk'], [1.5, 'a day\'s walk'], [3.5, 'two or three days'], [7, 'the best part of a week'], [999, "more than a week away"]];
        for (const [max, words] of steps) if (d <= max) return words;
        return 'a long road';
    },

    /**
     * Where the road from (q, r) goes: traced along the road tiles to the
     * towns it reaches (nearest first, one per way out). Off the road, the
     * nearest town as the crow flies.
     * @returns {{ onRoad: boolean, ends: [{ name, d, dir, q, r }] }}
     */
    roadEnds(world, q, r, maxSteps = 40) {
        const out = { onRoad: false, ends: [] };
        if (!world || typeof world.getTile !== 'function') return out;
        const here = world.getTile(q, r);
        out.onRoad = !!(here && here.hasRoad);
        const seen = new Set([`${q},${r}`]);
        // (days: the walk along the road, days per hex — data/travel.json)
        let frontier = [{ q, r, d: 0, days: 0, first: null }];
        const found = [];
        while (frontier.length && out.onRoad) {
            const next = [];
            for (const n of frontier) {
                if (n.d >= maxSteps) continue;
                for (const nb of Hex.neighbors(n.q, n.r)) {
                    const nq = world.width ? ((nb.q % world.width) + world.width) % world.width : nb.q;
                    const key = `${nq},${nb.r}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const t = world.getTile(nq, nb.r);
                    if (!t) continue;
                    const first = n.first || key;
                    const step = t.terrain ? Infrastructure.getPlayerHexDays(t, null, world.day) : Infrastructure.openDays();
                    const days = n.days + (Number.isFinite(step) ? step : Infrastructure.openDays());
                    if (t.settlement) {
                        if (!found.some(f => f.first === first || f.name === t.settlement.name)) found.push({ name: t.settlement.name, d: n.d + 1, days, q: nq, r: nb.r, first });
                        continue;
                    }
                    if (t.hasRoad) next.push({ q: nq, r: nb.r, d: n.d + 1, days, first });
                }
            }
            frontier = next;
            if (found.length >= 2) break;
        }
        if (!found.length) {
            // Off the road (or a road to nowhere): the nearest town as the crow flies
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() || [] : [];
            let best = null;
            for (const s of views) {
                const d = _dist(world, q, r, s.q, s.r);
                if (!best || d < best.d) best = { name: s.name, d, days: d * Infrastructure.openDays(), q: s.q, r: s.r };
            }
            if (best) found.push(best);
            out.onRoad = false;
        }
        out.ends = found.slice(0, 2).map(f => ({ name: f.name, d: f.d, days: f.days, q: f.q, r: f.r, dir: NpcTasks.direction(world, q, r, f.q, f.r) }));
        return out;
    },

    /** Who an NPC is on the road: the keeper of the house they're in, a traveller, or someone else. */
    _roadRole(npc, opts) {
        if (opts.isKeeper) return 'keeper';
        // (those walking the road: world/innerMap/wildRoads.js, whose ends they know)
        return npc && (npc.type === 'traveler' || (npc._way && npc._way.to)) ? 'traveler' : 'other';
    },

    /** A greeting fit for the open road (or null in town). */
    roadGreeting(world, npc, opts = {}) {
        // A wayfarer on the road greets as their way is (data/roadFolk.json lines, said with their ends and goods)
        if (npc && npc._way && npc._way.line) return npc._way.line;
        const G = _obj(NpcKnowledge.roadConfig().greet);
        if (!G) return null;
        const role = NpcKnowledge._roadRole(npc, opts);
        const pool = [...(G[role] || []), ...(G.any || [])];
        if (!pool.length) return null;
        const line = _pick(pool, _h(opts.seed || `${npc && (npc.uid || npc.id)}|roadgreet`));
        return _fill(line, { house: (opts.house && opts.house.name) || 'the house', season: String((world && world.season) || 'year').toLowerCase() });
    },

    /**
     * An NPC's account of the open road where they stand: the roadhouse (its
     * keeper speaks of it as theirs), whose land it is and what kind, where
     * the road runs (to the towns it truly reaches), outlaws and old places
     * near, and the season. A traveller says where they've come from and
     * where they're bound. All read from the world.
     * @param {object} opts { q, r, house (systems/hospitality.js house), isKeeper, disposition, seed }
     * @returns {{ text, revealed: { lairs: number[], sites: [{q,r}] } }}
     */
    aboutRoad(world, player, npc, opts = {}) {
        const R = NpcKnowledge.roadConfig();
        const type = (npc && npc.type) || 'villager';
        const ex = NpcKnowledge.expertise(type);
        const disp = _num(opts.disposition, 50);
        const seed = opts.seed || `${npc && (npc.uid || npc.id)}|road`;
        const revealed = { lairs: [], sites: [] };
        const q = opts.q != null ? opts.q : player && player.q;
        const r = opts.r != null ? opts.r : player && player.r;
        if (!world || q == null) return { text: 'Just a stretch of road. Nothing to tell.', revealed };
        const role = NpcKnowledge._roadRole(npc, opts);
        const pick = (arr, salt) => _pick(arr, _h(`${seed}|${salt}`));
        const house = opts.house || null;
        const ends = NpcKnowledge.roadEnds(world, q, r);
        const [A, B] = ends.ends;
        const vars = {
            house: house ? house.name : 'this place', keeper: house ? house.keeper : 'someone', rooms: house ? house.rooms : 'a few',
            years: 3 + (_h(`${seed}|years`) % 24),
            from: A ? A.name : 'the last town', to: B ? B.name : (A ? A.name : 'the next town'),
            townA: A && A.name, townB: B && B.name, dirA: A && A.dir, dirB: B && B.dir,
            daysA: A && NpcKnowledge.roadDays(A.days), daysB: B && NpcKnowledge.roadDays(B.days),
        };
        const parts = [];

        // Who's speaking, and of the house
        if (role === 'keeper' && house) {
            const K = _obj(R.keeper) || {};
            parts.push(_fill(pick(K.house, 'house'), vars));
            const Q = _obj(K.quality) || {};
            const stars = _num(house.stars, 2.5);
            const band = stars >= 3.5 ? 'good' : stars >= 2.5 ? 'fair' : 'poor';
            if (Q[band]) parts.push(pick(Q[band], 'quality'));
        } else if (role === 'traveler' && A) {
            const T = _obj(R.traveler) || {};
            // Which way they walk: a hash of who they are
            const flip = _h(`${seed}|way`) % 2 === 1 && B;
            let from = flip ? B : A, to = flip ? A : (B || null);
            // (one walking the road tells their own journey: where they set out and where they are bound)
            const way = npc && npc._way;
            if (way && way.to) { from = { ...(from || A), name: way.from || (from || A).name }; to = { ...(to || A), name: way.to }; }
            if (to && T.journey) {
                parts.push(_fill(pick(T.journey, 'journey'), { ...vars, from: from.name, to: to.name, daysTo: _cap(NpcKnowledge.roadDays(to.days)), daysFrom: NpcKnowledge.roadDays(from.days) }));
            } else if (T.nowhere) parts.push(pick(T.nowhere, 'nowhere'));
            if (house && R.other && R.other.house) parts.push(_fill(pick(R.other.house, 'h'), vars));
        } else if (house && R.other && R.other.house) {
            parts.push(_fill(pick(R.other.house, 'h'), vars));
        }

        // Whose land, and what kind
        const L = _obj(R.land) || {};
        const tile = world.getTile ? world.getTile(q, r) : null;
        const k = tile ? _kingdom(world, tile.kingdom) : null;
        const landLine = k ? _fill(pick(L.realm, 'realm'), { realm: k.name, ruler: k.ruler || 'the crown' }) : pick(L.none, 'none');
        const tid = String((tile && tile.terrain && tile.terrain.id) || '').toLowerCase();
        const terr = _obj(L.terrain) || {};
        const tKey = Object.keys(terr).find(x => tid.includes(x));
        const land = landLine + (tKey ? ` ${terr[tKey]}` : '');
        // What a line, once said, puts on the player's map (only what is actually told is marked)
        const reveals = new Map();

        // The road and where it goes: the ways out, and how far
        const RD = _obj(R.road) || {};
        const toldJourney = role === 'traveler' && B;
        if (A && !toldJourney) {
            const pool = !ends.onRoad ? RD.off : B ? RD.both : RD.one;
            if (pool) parts.push(_fill(pick(pool, 'road'), vars));
        }

        // Danger on the road
        const D = _obj(R.danger) || {};
        let lairBest = null;
        for (const l of OutlawLairs.active(player)) {
            const d = _dist(world, q, r, l.q, l.r);
            if (d <= 10 && (!lairBest || d < lairBest.d)) lairBest = { l, d };
        }
        if (lairBest) {
            const l = lairBest.l;
            const dir = NpcTasks.direction(world, q, r, l.q, l.r) || 'out';
            const leaderBit = l.leader && l.leader.name && !l.leader.slain ? ` — ${l.leader.name} leads them` : '';
            parts.push(_fill(pick(l.raids > 0 ? D.raids : D.quiet, 'lair'), { lair: l.name, dir, leaderBit }));
            if ((_num(ex.places, 1) >= 2 || role !== 'other') && !l.rumoured && !l.known) {
                reveals.set(parts.length - 1, () => { l.rumoured = true; revealed.lairs.push(l.id); });
            }
        }
        // (a quiet road is told after the land: it says least)
        const safe = !lairBest && D.none ? pick(D.none, 'safe') : null;

        // An old place off the road
        const site = NpcTasks.delveSites(world, q, r, 8)[0];
        if (site && R.site && (_num(ex.places, 1) >= 2 || disp >= 60 || role === 'keeper')) {
            const dir = NpcTasks.direction(world, q, r, site.q, site.r) || 'off';
            parts.push(_fill(pick(R.site, 'site'), { site: site.name.replace(/^The /, 'the '), dir: `${NpcTasks.distanceWords(site.d).replace('just outside town', 'close by')} to the ${dir}` }));
            const t = world.getTile ? world.getTile(site.q, site.r) : null;
            if (t && !t.explored) {
                reveals.set(parts.length - 1, () => { t.explored = true; revealed.sites.push({ q: site.q, r: site.r }); });
            }
        }
        // Then whose land it is
        parts.push(land);
        if (safe) parts.push(safe);

        // The season on the road
        const S = _obj(R.season) || {};
        if (S[world.season]) parts.push(pick(S[world.season], 'season'));

        // How much they'll say: the speaker's own part first, then as their mood allows
        const keep = Math.max(2, NpcKnowledge.shareCount(disp) + 1);
        const said = [];
        parts.forEach((p, i) => {
            if (!p || said.length >= keep) return;
            said.push(p);
            if (reveals.has(i)) reveals.get(i)();
        });
        let text = said.join(' ');
        if (disp < 30) text = _pick(NpcKnowledge.config().guarded, _h(seed)) + text;
        // A name mid-sentence: "This is the Crooked Lantern", not "The"
        text = text.replace(/([a-z,] )The (?=[A-Z])/g, '$1the ');
        return { text: text.replace(/\s+/g, ' ').trim(), revealed };
    },

    // ──────────── RUMOURS ────────────

    /**
     * A rumour drawn from the world as it is (or null): a shortage nearby, a
     * lair raiding, an old place, a war, a failing harvest, word of folk the
     * player knows. The text only; rumourInfo has where and who.
     */
    rumour(world, player, npc, opts = {}) {
        const info = NpcKnowledge.rumourInfo(world, player, npc, opts);
        return info ? info.text : null;
    },

    /**
     * A rumour as the dialog can follow it up: { text, kind, place, source }.
     * place: { q, r, name, kind ('town'|'lair'|'site'), lairId? } — real, so
     * "Where exactly?" can mark it (null for a war or a harvest); source: who
     * they had it from (newsSource). opts.exclude: texts already told, passed
     * over while there is anything else.
     */
    rumourInfo(world, player, npc, opts = {}) {
        if (!world) return null;
        const at = opts.settlement || null;
        const q = at ? at.q : player && player.q;
        const r = at ? at.r : player && player.r;
        if (q == null) return null;
        const type = (npc && npc.type) || 'villager';
        const seed = opts.seed || `${npc && (npc.uid || npc.id)}|rumour`;
        const C = NpcKnowledge.config();
        const hedge = (h) => (NpcKnowledge.expertise(type, npc && npc.job).places >= 2 ? '' : ' ' + _pick(C.hedges, h).replace(/^[—,]\s*/, '(') + ')');
        const lines = [];
        const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];

        // A shortage in a town close by
        for (const s of views) {
            if (!s || s === at || !s.market || (at && s.name === at.name)) continue;
            const d = _dist(world, q, r, s.q, s.r);
            if (d > 10) continue;
            const short = SettlementMarket.worstShortage(s, 1.8);
            if (short) {
                lines.push({ w: TRADERS.includes(type) ? 3 : 1, kind: 'shortage', from: ['carter', 'merchant', 'stallkeeper'], place: { q: s.q, r: s.r, name: s.name, kind: 'town' }, text: `They say ${s.name} is short of ${_good(short.id)}. A body with a cart could do well there.` });
                break;
            }
        }
        // Outlaws
        for (const l of OutlawLairs.active(player)) {
            const d = _dist(world, q, r, l.q, l.r);
            if (d > 12) continue;
            const dir = NpcTasks.direction(world, q, r, l.q, l.r);
            lines.push({ w: type === 'guard' ? 3 : 2, kind: 'lair', from: ['carter', 'herder', 'guard', 'shepherd'], place: { q: l.q, r: l.r, name: l.name, kind: 'lair', lairId: l.id }, text: l.raids > 0 ? `Riders out of ${l.name} have been raiding the farms${dir ? ` ${dir} of here` : ''}. ${l.leader && !l.leader.slain ? `${l.leader.name} leads them.` : ''}`.trim() : `Folk whisper of an outlaw band holed up ${NpcTasks.distanceWords(d)}${dir ? ` to the ${dir}` : ''}.` });
            l.rumoured = true;
            break;
        }
        // An old place
        const site = NpcTasks.delveSites(world, q, r, 10)[0];
        if (site) {
            const dir = NpcTasks.direction(world, q, r, site.q, site.r);
            lines.push({ w: ['traveler', 'child', 'farmer'].includes(type) ? 3 : 1, kind: 'site', from: ['shepherd', 'woodcutter', 'herder', 'miner'], place: { q: site.q, r: site.r, name: site.name, kind: 'site' }, text: `There's an old ${site.kind === 'mine' ? 'mine' : site.kind === 'cave' ? 'cave' : 'ruin'} ${NpcTasks.distanceWords(site.d)}${dir ? ` to the ${dir}` : ''} — ${site.name}. Nobody who went to the bottom came back the same.${hedge(_h(seed + 's'))}` });
        }
        // War
        const kid = at ? at.kingdom : null;
        const k = _kingdom(world, kid);
        if (k && (k.wars || []).length) {
            const foe = _kingdom(world, k.wars[0]);
            if (foe) lines.push({ w: ['guard', 'noble', 'blacksmith_npc'].includes(type) ? 3 : 2, kind: 'war', from: ['guard', 'smith', 'carter'], place: null, text: `They're raising levies for the war with ${foe.name}.${hedge(_h(seed + 'w'))}` });
        }
        // A harvest failing elsewhere
        if (world.harvests) {
            const regions = Harvests.regions(world).filter(x => x && x.est < 0.82 && x.conf > 0.3);
            if (regions.length) lines.push({ w: ['farmer', 'merchant'].includes(type) ? 3 : 1, kind: 'harvest', from: ['farmer', 'miller', 'merchant'], place: null, text: `The harvest's failing round ${regions[0].name}. Bread will be dear there by winter.` });
        }
        // Word of folk the player knows
        const word = Townsfolk.recentWord(world, 3).find(x => x && x.text && (!at || x.town !== at.name));
        if (word) {
            const wt = views.find(s => s && s.name === word.town);
            lines.push({ w: 1, kind: 'word', from: ['carter', 'innkeeper', 'merchant'], place: wt ? { q: wt.q, r: wt.r, name: wt.name, kind: 'town' } : null, text: `Word from ${word.town}: ${word.text}` });
        }
        const told = Array.isArray(opts.exclude) ? opts.exclude : [];
        const fresh = lines.filter(l => !told.includes(l.text));
        const pool = fresh.length ? fresh : lines;
        if (!pool.length) return null;
        const total = pool.reduce((s, l) => s + l.w, 0);
        let roll = _h(seed) % total;
        let got = pool[0];
        for (const l of pool) { if (roll < l.w) { got = l; break; } roll -= l.w; }
        return { text: got.text, kind: got.kind, place: got.place, source: NpcKnowledge.newsSource(world, at, npc, `${seed}|src`, got.from) };
    },

    /**
     * Who a piece of news came from: a real person of this town (by the trades
     * that hear such things first), else a stranger by trade. → { name, first,
     * role, uid, real, ago } — ago: how long since they heard it (0 today, 1, 2+).
     */
    newsSource(world, settlement, npc, seed, jobs = null) {
        const L = ((DataLoader._gamedata && DataLoader._gamedata.npcDialog) || {}).news || {};
        const prefer = Array.isArray(jobs) && jobs.length ? jobs : (L.sourceJobs || ['innkeeper', 'carter', 'merchant']);
        const folk = settlement && settlement.folk;
        const day = _num(world && world.day, 1);
        const h = _h(seed);
        const self = npc && npc._person ? npc._person.id : null;
        if (folk && Array.isArray(folk.people)) {
            const adults = Townsfolk.residents(folk).filter(p => p && p.id !== self && p.died == null && p.role !== 'child' && Townsfolk.age(p, day) >= 14);
            const byJob = adults.filter(p => p.job && prefer.includes(p.job.id));
            const pool = byJob.length ? byJob : adults;
            if (pool.length) {
                const p = pool[h % pool.length];
                return { name: Townsfolk.name(p), first: p.first, role: String((p.job && p.job.id) || Townsfolk.roleTitle(p)).replace(/_/g, ' '), uid: `${folk.q},${folk.r}#${p.id}`, real: true, ago: (h >>> 4) % 3 };
            }
        }
        return { name: null, first: null, role: String(_pick(prefer, h >>> 2) || 'traveller').replace(/_/g, ' '), uid: null, real: false, ago: (h >>> 4) % 3 };
    },

    // ──────────── REAL PLACES ────────────
    // What a promise in a line ("I know where the outlaws camp"), a news
    // follow-up ("Where exactly?") or a task hook can point at: the nearest of
    // each, with how far and which way, or null when the world has none.

    /** The nearest active outlaw lair within `radius`: { lair, d, dir, dist } or null. */
    nearestLair(world, player, q, r, radius = 12) {
        if (!world || q == null) return null;
        let best = null;
        for (const l of OutlawLairs.active(player)) {
            const d = _dist(world, q, r, l.q, l.r);
            if (d <= radius && (!best || d < best.d)) best = { lair: l, d };
        }
        if (!best) return null;
        return { ...best, name: best.lair.name, dir: NpcTasks.direction(world, q, r, best.lair.q, best.lair.r) || 'east', dist: NpcTasks.distanceWords(best.d) };
    },

    /** The nearest old place nobody has been to the bottom of: { site, d, dir, dist, name } or null. */
    nearestSite(world, q, r, radius = 10) {
        if (!world || q == null) return null;
        const site = NpcTasks.delveSites(world, q, r, radius)[0];
        if (!site) return null;
        return { site, d: site.d, name: site.name.replace(/^The /, 'the '), dir: NpcTasks.direction(world, q, r, site.q, site.r) || 'east', dist: NpcTasks.distanceWords(site.d) };
    },

    /** What a market is glutted with and short of: { glut, short } (good names, or null each). */
    marketTip(settlement) {
        if (!settlement || !settlement.market) return { glut: null, short: null };
        const glut = SettlementMarket.biggestGlut(settlement, 0.75);
        const short = SettlementMarket.worstShortage(settlement, 1.4);
        return { glut: glut ? _good(glut.id) : null, short: short ? _good(short.id) : null, glutId: glut ? glut.id : null, shortId: short ? short.id : null };
    },

    // ──────────── TASKS FROM THE TOWN'S OWN TROUBLES ────────────

    /**
     * The favours this person could ask that come out of the town as it is
     * (data/npcDialog.json worldHooks): outlaws on the roads close by (a real
     * lair), what the market has run out of (a good to bring, sized by a hash),
     * their own child gone into the wild (a real son or daughter of the roster).
     * Each is an NPC_QUEST_HOOKS-shaped hook ({ text, type, task, reward,
     * find? }) that Quests.createNpcTask makes concrete. [] when nothing fits.
     */
    worldHooks(world, player, npc, settlement, seed = '') {
        const W = (((DataLoader._gamedata && DataLoader._gamedata.npcDialog) || {}).worldHooks) || {};
        const out = [];
        if (!world || !npc || !settlement) return out;
        const type = npc.type || 'villager';
        const job = npc.job || (npc._person && npc._person.job && npc._person.job.id) || null;
        const h = (s) => _h(`${seed}|${npc.uid || npc.id}|${s}`);
        // Outlaws on the roads
        const lair = NpcKnowledge.nearestLair(world, player, settlement.q, settlement.r, 10);
        if (lair && ((W.lairTypes || []).includes(type) || (W.lairJobs || []).includes(job))) {
            out.push({ text: _fill(_pick(W.lair, h('lair')), { lair: lair.name, dir: lair.dir, dist: lair.dist }), type: 'clear_bandits', task: 'clear_lair', reward: 'reputation', real: 'lair' });
        }
        // The market's out of something their trade (or their table) needs
        const short = settlement.market ? SettlementMarket.worstShortage(settlement, 1.6) : null;
        if (short) {
            const wants = (W.shortageJobs || {})[short.id] || [];
            if (wants.includes(job) || wants.includes(type) || (TRADERS.includes(type) && type !== 'traveler')) {
                const n = 3 + (h('n') % 5);
                const good = _good(short.id);
                out.push({ text: _fill(_pick(W.shortage, h('short')), { good, good_cap: _cap(good), n }), type: 'gather_resource', task: 'market_shortage', find: [`bring:${short.id}:${n}`], reward: 'gold', real: 'shortage' });
            }
        }
        // Their own child, old enough to wander (systems/npcTasks.js pickKid: the giver's real kid)
        const p = npc._person;
        if (p && npc.uid && type !== 'child' && (p.kids || []).length) {
            const kid = NpcTasks.pickKid(world, { uid: npc.uid }, `${seed}|kin`);
            if (kid && kid.real) {
                const kin = kid.gender === 'female' ? 'daughter' : 'son';
                out.push({ text: _fill(_pick(W.kin, h('kin')), { kin, person: kid.name, them: kid.gender === 'female' ? 'her' : 'him' }), type: 'rescue_person', task: 'missing_son', reward: 'reputation', real: 'kin' });
            }
        }
        return out;
    },

    // ──────────── WHAT THEY SAY OF ONE ANOTHER ────────────

    /**
     * What one townsperson can truly say of another (the dialog's "What can
     * you tell me about X?"): their trade, their spouse (or the one they lost),
     * the children at home, a grudge from the town's brawls (systems/brawls.js),
     * a courtship (systems/romance.js), and what that person thinks of the
     * player's House (systems/npcMemory.js). → [sentence], strongest first, by
     * data/npcDialog.json gossip.* templates, picked by a hash (no draws on the
     * shared RNG). [] when the other is no townsperson of a roll.
     */
    personFacts(world, speaker, other, player = null, seed = '') {
        const G = (((DataLoader._gamedata && DataLoader._gamedata.npcDialog) || {}).gossip) || {};
        const p = other && other._person;
        const folk = other && other._folk;
        if (!p || !folk) return [];
        const day = _num(world && world.day, 1);
        const name = other.name || p.first;
        const h = (s) => _h(`${seed}|${other.uid || other.id}|${s}`);
        const fill = (pool, salt, vars) => _fill(_pick(pool, h(salt)), { name, ...vars });
        const they = p.gender === 'female' ? 'her' : 'his';
        const out = [];
        const tile = world && typeof world.getTile === 'function' && Number.isFinite(folk.q) ? world.getTile(folk.q, folk.r) : null;
        const s = tile && tile.settlement;
        // A grudge from the brawls, hottest first
        try {
            const feuds = Brawls.feudsOf(s, p.id).sort((a, b) => _num(b.feud.heat) - _num(a.feud.heat));
            const f = feuds.find(x => Townsfolk.get(folk, x.other) && _num(x.feud.heat) >= 5);
            if (f) {
                const foe = Townsfolk.get(folk, f.other);
                const who = speaker && speaker._person && foe.id === speaker._person.id ? 'me' : foe.first;
                out.push(fill(_num(f.feud.heat) >= 40 ? G.feudHot : G.feudCold, 'feud', { foe: who, why: Brawls.whyText(f.feud) }));
            }
        } catch { /* no brawls kept here */ }
        // A courtship
        try {
            const c = Romance.courtOf(folk, p.id);
            const o = c ? Townsfolk.get(folk, c.a === p.id ? c.b : c.a) : null;
            if (o && o.died == null) out.push(fill(G.courting, 'court', { other: o.first }));
        } catch { /* no book of hearts */ }
        // What they make of the player's House
        if (player) {
            const op = NpcMemory.opinion(world, other, player);
            if (op >= 8) out.push(fill(G.thinksPlayerWell, 'opinion', {}));
            else if (op <= -8) out.push(fill(G.thinksPlayerIll, 'opinion', {}));
        }
        // Their trade
        const job = other.roleTitle || Townsfolk.roleTitle(p);
        if (job) out.push(fill(G.job, 'job', { job, article: /^[aeiou]/i.test(job) ? 'an' : 'a', place: s && s.name ? ` here in ${s.name}` : '' }));
        // Spouse, or the one they lost
        const sp = Townsfolk.get(folk, p.spouse);
        if (sp && sp.died == null) {
            const years = Number.isFinite(p.wedDay) ? Math.max(0, Math.floor((day - p.wedDay) / (Townsfolk.config().daysPerYear || 120))) : null;
            out.push(fill(G.spouse, 'spouse', { spouse: sp.first, years: years ? `${years} year${years === 1 ? '' : 's'} now` : 'not long since' }));
        } else if (sp && sp.died != null) {
            out.push(fill(G.widowed, 'widowed', { their: they, kin: Townsfolk.kinWord(sp, 'spouse'), when: Townsfolk.when(sp.died, world) }));
        }
        const kids = (p.kids || []).map(id => Townsfolk.get(folk, id)).filter(Townsfolk.isHere);
        if (kids.length) out.push(fill(G.kids, 'kids', { kids: kids.length === 1 ? 'One little one' : `${kids.length} children` }));
        return out.filter(Boolean);
    },

    // ──────────── SWAYING THEM ────────────

    /**
     * How hard an NPC is to flatter ('flatter') or persuade ('persuade'):
     * { difficulty, reasons: [label] } from their personality, their mood, and
     * whether they have been flattered before.
     */
    socialDifficulty(npc, mem, kind) {
        const S = NpcKnowledge.config().social[kind] || DEFAULTS.social[kind] || { base: 3 };
        let d = _num(S.base, 3);
        const reasons = [];
        for (const t of (npc && npc.personalityTraits) || []) {
            const m = _num(S.traits && S.traits[t]);
            if (m) { d += m; reasons.push(`${_cap(t)} ${m > 0 ? '+' : ''}${m}`); }
        }
        const tm = _num(S.types && S.types[npc && npc.type]);
        if (tm) { d += tm; reasons.push(`${_cap(String(npc.type).replace('_npc', ''))} ${tm > 0 ? '+' : ''}${tm}`); }
        const disp = _num(mem && mem.disposition, 50);
        if (disp >= 70 && S.warm) { d += S.warm; reasons.push(`Likes you ${S.warm}`); }
        if (disp < 35 && S.cold) { d += S.cold; reasons.push(`Dislikes you +${S.cold}`); }
        if (kind === 'flatter' && mem && mem.flattered && S.again) { d += S.again; reasons.push(`Flattered before +${S.again}`); }
        // A practised talker is harder to talk round: nobles, officials (Persuasion, systems/socialSkills.js)
        const glib = Math.round(SocialSkills.npcResistance(npc) * 10) / 10;
        if (glib > 0) { d += glib; reasons.push(`Silver-tongued +${glib}`); }
        return { difficulty: Math.max(1, d), reasons };
    },

    // ──────────── GOODWILL SPENT ────────────

    /** Can this trader be asked for a better price now? */
    canBargain(npc, mem) {
        const F = NpcKnowledge.config().favour;
        return !!npc && TRADERS.includes(npc.type) && _num(mem && mem.disposition) >= F.bargainMin && !(mem.bargain && mem.bargain.spoken === mem.timesSpoken);
    },

    /**
     * Ask a well-disposed trader for a better price: a discount for this
     * visit (NpcDisposition.getPriceModifiers reads mem.bargain), paid for in
     * goodwill. → { pct, cost }
     */
    bargain(npc, mem, player) {
        const F = NpcKnowledge.config().favour;
        const skill = _num(player && player.skills && player.skills.commerce);
        // Haggling against the trader's own (systems/socialSkills.js): the perk, ±1% a level between you
        let edge = 0, top = 0, you = 1, them = 1;
        if (player && SocialSkills.has('haggling')) {
            you = SocialSkills.level(player, 'haggling');
            them = SocialSkills.npcLevel(npc, 'haggling');
            top = SocialSkills.frac(player, 'haggling', 'bargain');
            edge = top + (you - them) * 0.01;
        }
        const pct = _clamp(0.05 + (_num(mem.disposition) - F.bargainMin) / 500 + skill * 0.01 + edge, 0.03, F.bargainMax + top);
        mem.bargain = { pct: Math.round(pct * 100) / 100, spoken: mem.timesSpoken };
        mem.disposition = _clamp(_num(mem.disposition) - F.bargainCost, 0, 100);
        if (player) SocialSkills.trainBy(player, 'haggling', 'bargain');
        return { pct: mem.bargain.pct, cost: F.bargainCost, you, them };
    },

    /** Can this NPC be asked a favour now (not a trader; liked enough; not asked lately)? */
    canAskFavour(npc, mem, day) {
        const F = NpcKnowledge.config().favour;
        if (!npc || TRADERS.includes(npc.type) || npc.type === 'child') return false;
        if (_num(mem && mem.disposition) < F.minDisposition) return false;
        return !(mem.favourDay != null && _num(day) - mem.favourDay < F.everyDays);
    },

    /**
     * A favour from someone who likes the player, paid for in goodwill: a
     * guard names the outlaws' lair, a farmer fills the packs, a priest
     * tends a wound, a noble speaks for the player at court, anyone else
     * points out an old place. → { text, summary, kind }
     */
    askFavour(world, player, npc, mem, opts = {}) {
        const F = NpcKnowledge.config().favour;
        const day = world && Number.isFinite(world.day) ? world.day : 0;
        mem.favourDay = day;
        mem.disposition = _clamp(_num(mem.disposition) - F.cost, 0, 100);
        const at = opts.settlement || null;
        const q = at ? at.q : player.q, r = at ? at.r : player.r;
        const type = npc.type || 'villager';
        if (type === 'guard') {
            let best = null;
            for (const l of OutlawLairs.active(player)) {
                const d = _dist(world, q, r, l.q, l.r);
                if (d <= 14 && !l.known && (!best || d < best.d)) best = { l, d };
            }
            if (best) {
                OutlawLairs.reveal(player, best.l.id);
                const dir = NpcTasks.direction(world, q, r, best.l.q, best.l.r);
                return { kind: 'lair', text: `*lowers voice* The watch knows where ${best.l.name} is — ${NpcTasks.distanceWords(best.d)}${dir ? `, ${dir}` : ''}. You didn't hear it from me.`, summary: `${best.l.name} marked on your map` };
            }
        }
        if (type === 'farmer' || type === 'villager') {
            // (the sack is real: their own grain, out of the town's stores on its stalls —
            // none there, no sack; without a world, the old way)
            const tile = world && typeof world.getTile === 'function' ? world.getTile(q, r) : null;
            const s = (tile && tile.settlement) || null;
            const n = !world ? 3 : s && s.market ? Math.min(3, SettlementMarket.available(s, 'grain')) : 0;
            const res = n > 0 ? PlayerInventory.addItem(player, 'grain', n) : null;
            if (res && res.success) {
                if (world && s) SettlementMarket.take(s, 'grain', n);
                return { kind: 'goods', text: '*presses a sack into your arms* Take this — there\'s more where it came from.', summary: `+${n} grain` };
            }
        }
        if (type === 'priest') {
            const max = _num(player.maxHealth, 100);
            const heal = Math.min(20, Math.max(0, max - _num(player.health, max)));
            player.health = _num(player.health, max) + heal;
            player.karma = _num(player.karma) + 1;
            return { kind: 'heal', text: '*lays a hand on your brow and murmurs a blessing*', summary: `${heal ? `+${heal} health, ` : ''}+1 karma` };
        }
        if (type === 'noble' && at && at.kingdom) {
            if (!player.reputation || typeof player.reputation !== 'object') player.reputation = {};
            player.reputation[at.kingdom] = _clamp(_num(player.reputation[at.kingdom]) + 3, -100, 100);
            const k = _kingdom(world, at.kingdom);
            return { kind: 'reputation', text: '*nods* I shall speak well of you at court. My word carries.', summary: `+3 reputation with ${k ? k.name : 'the realm'}` };
        }
        const site = NpcTasks.delveSites(world, q, r, 12)[0];
        if (site) {
            const t = world.getTile ? world.getTile(site.q, site.r) : null;
            if (t) t.explored = true;
            const dir = NpcTasks.direction(world, q, r, site.q, site.r);
            return { kind: 'site', text: `I'll tell you a thing few know: ${site.name} lies ${NpcTasks.distanceWords(site.d)}${dir ? ` to the ${dir}` : ''}. Old, and never emptied.`, summary: `${site.name} marked on your map` };
        }
        // (lent out of their own purse, or their town's common purse: as much as there is)
        const lend = NpcKnowledge._lenderPurse(world, npc, at, q, r);
        const gold = lend ? lend.take(10 + (_h(`${npc.uid || npc.id}|favour|${day}`) % 15)) : 0;
        if (!(gold > 0)) return { kind: 'none', text: '*turns out an empty purse* I would if I could, truly.', summary: 'They have no coin to lend' };
        player.gold = _num(player.gold) + gold;
        Ledger.record(player, 'borrowed', gold);
        // "Pay me back when you can": a small debt they remember (mem.owed)
        const prior = mem.owed && _num(mem.owed.amount) > 0 ? _num(mem.owed.amount) : 0;
        mem.owed = { amount: prior + gold, day, due: day + _num(F.repayDays, 30), dunned: false, q, r };
        return { kind: 'gold', text: '*presses a few coins into your hand* For the road. Pay me back when you can.', summary: `+${Utils.formatGold(gold)} gold (you owe them ${prior + gold})`, owed: prior + gold };
    },

    // ──────────── WHAT THE PLAYER OWES ────────────

    /**
     * The purse a person of the town lends from and is paid back into: their own
     * (a townsperson's, systems/townsfolk.js), else the common purse of their
     * town (at, else the nearest to q, r that keeps one). → { take(n), give(n) } | null.
     */
    _lenderPurse(world, npc, at, q, r) {
        if (!world) return null;
        const p = npc && npc._person;
        const folk = npc && npc._folk;
        if (p && folk && p.died == null) {
            return {
                take: (n) => { const purse = Townsfolk.purse(folk, p, world); const paid = Math.min(Math.max(0, Math.floor(purse)), n); p.purse = Math.round((purse - paid) * 100) / 100; return paid; },
                give: (n) => { p.purse = Math.round((Townsfolk.purse(folk, p, world) + n) * 100) / 100; return n; },
            };
        }
        const t = at && at.economy ? null : (typeof world.getTile === 'function' && Number.isFinite(q) ? world.getTile(q, r) : null);
        const s = (at && at.economy ? at : null) || (t && t.settlement && t.settlement.economy ? t.settlement : null) || Economy.nearestPurse(world, q, r);
        if (!s) return null;
        return {
            take: (n) => Utils.cents(Economy.drawTown(s, Math.min(n, Math.floor(Economy.townPurse(s) ?? n)))),
            give: (n) => Economy.payTown(s, n),
        };
    },

    /** The coin the player owes this person ({ amount, due, overdue }) or null. */
    owedTo(mem, day) {
        const o = mem && mem.owed;
        if (!o || !(_num(o.amount) > 0)) return null;
        return { amount: _num(o.amount), due: _num(o.due), overdue: _num(day) > _num(o.due) };
    },

    /**
     * Speaking with someone the player owes, past the day it was due: they
     * say so, and like the player a little less (once per debt). Returns the
     * reminder line, or null.
     */
    dunning(mem, day) {
        const o = NpcKnowledge.owedTo(mem, day);
        if (!o || !o.overdue || mem.owed.dunned) return null;
        mem.owed.dunned = true;
        mem.disposition = _clamp(_num(mem.disposition, 50) + _num(NpcKnowledge.config().favour.overdueCold, -6), 0, 100);
        return `*pointedly* Those ${Utils.formatGold(o.amount)} coins I lent you — I'd have them back now, if it's all the same to you.`;
    },

    /** Pay back what the player owes: { success, amount, warmth, text } or { success: false, reason }. */
    repay(player, mem, day, world = null, npc = null) {
        const o = NpcKnowledge.owedTo(mem, day);
        if (!o) return { success: false, reason: 'You owe them nothing.' };
        if (_num(player.gold) < o.amount) return { success: false, reason: `You need ${Utils.formatGold(o.amount)} gold.` };
        const F = NpcKnowledge.config().favour;
        player.gold = _num(player.gold) - o.amount;
        Ledger.record(player, 'borrowed', -o.amount);
        // (back into the lender's purse, or their town's; with no world to hand, the town where it was lent)
        if (world) {
            const lend = NpcKnowledge._lenderPurse(world, npc, null, Number.isFinite(mem.owed.q) ? mem.owed.q : player.q, Number.isFinite(mem.owed.r) ? mem.owed.r : player.r);
            if (!(lend && lend.give(o.amount))) MoneySupply.leak(world, -o.amount, 'npcLoans');
        }
        const warmth = o.overdue ? _num(F.lateWarmth, 1) : _num(F.repaidWarmth, 4);
        mem.disposition = _clamp(_num(mem.disposition, 50) + warmth, 0, 100);
        delete mem.owed;
        return { success: true, amount: o.amount, warmth, text: o.overdue ? '*takes the coins* Late, but paid. We\'re square.' : '*smiles* Paid back, and early! Good as your word.' };
    },

    // ──────────── TURNED AWAY ────────────

    /**
     * How willing they are to tell the player anything: 'refuses' (a grudge, or
     * they dislike the player too much), 'grudging' (they may send them off), or 'open'.
     */
    willingness(mem) {
        const R = NpcKnowledge.config().rebuff;
        if (mem && mem.grudge) return 'refuses';
        const d = _num(mem && mem.disposition, 50);
        if (d < _num(R.refuseBelow, 25)) return 'refuses';
        if (d < _num(R.grudgingBelow, 40)) return 'grudging';
        return 'open';
    },

    /**
     * The line someone who dislikes the player says instead of answering a
     * question about `topic` (news, town, realm, folk, family, people, work),
     * or null when they'll answer. Seeded: the same question the same day gets the same answer.
     */
    rebuff(npc, mem, topic, seed) {
        const R = NpcKnowledge.config().rebuff;
        const will = NpcKnowledge.willingness(mem);
        if (will === 'open') return null;
        if (will === 'grudging' && _h(`${seed}|rebuff|${topic}`) % 100 >= _num(R.grudgingChance, 50)) return null;
        const d = _num(mem && mem.disposition, 50);
        const L = R.lines || {};
        const mood = mem && mem.grudge ? 'grudge' : d < 10 ? 'hostile' : will === 'refuses' ? 'cold' : 'wary';
        let pool = (L[mood] || []).slice();
        if (mood === 'hostile' || mood === 'cold') pool = pool.concat((R.topics && R.topics[topic]) || []);
        if (!pool.length) pool = DEFAULTS.rebuff.lines[mood] || DEFAULTS.rebuff.lines.cold;
        const victim = (mem && mem.grudge && mem.grudge.victimName) || 'them';
        return _pick(pool, _h(`${seed}|line|${topic}|${_num(mem && mem.timesSpoken)}`)).replace(/\{victim\}/g, victim);
    },
};
