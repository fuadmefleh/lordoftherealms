// ============================================
// CROPS — the player's own fields on the inner map
// ============================================
// Till a patch of ground on a hex's local map, sow seed bought at market (or
// found foraging) on it, keep it watered, and harvest it ripe. Content lives
// in data/crops.json; the menu, the work and the drawing are
// ui/innerMapFarming.js; re-laying the tilled soil on a regenerated map is
// world/innerMap/farmPlots.js.
//
// State, per hex, on the player (saved with them — inner maps are not):
//
//   player.farmPlots["wq,wr"] = { cells: { "iq,ir": cell } }
//   cell = { crop: null }                                 tilled, nothing sown
//        | { crop, sownDay, growth, wetDays, days, dry, watered,
//            ripeDays, dead: null|'frost'|'wilted'|'spoiled', lastDay }
//
// processDay(world, player), once per world day from endDay: every sown cell
// grows a day — fully on a wet day (rain on its hex, or watered by hand that
// day), dryGrowth on a dry one; too many dry days in a row wilt it, winter
// frost kills a crop that isn't hardy, a ripe crop left too long rots. Growth
// goes on while the player is away. Yield at harvest: a roll in the crop's
// range × the care it had (wet days ÷ days grown) × the farming skill. The
// farming level (systems/foodSkills.js) also lets a crop bear more dry days
// and live through a few frost days (cell.frostDays) before the frost takes it.
//
// Seed is sold in markets (world/economy.js marketGoods reads data/crops.json).
// No randomness but the harvest roll (Utils); no domain globals.

import { DataLoader } from '../core/dataLoader.js';
import { Utils } from '../core/utils.js';
import { PlayerInventory } from '../core/inventory.js';
import { Seasons } from '../world/seasons.js';
import { FoodSkills } from './foodSkills.js';
import { Farming } from './farming.js';
import { HandBuilding } from '../world/handBuilding.js';
import { Estates } from '../world/estates.js';
import { Calamities } from '../world/calamities.js';

const DEFAULTS = {
    maxCellsPerHex: 60,
    dryGrowth: 0.5,
    winterGrowth: 0.5,
    careFloor: 0.5,
    frostSeason: 'Winter',
    rainTypes: ['rain', 'storm', 'snow'],
    dryTolerance: { low: 6, medium: 4, high: 3 },
    spoilDays: 6,
    minutes: { till: 20, plant: 15, water: 5, harvest: 10, clear: 5 },
    seconds: { till: 3, plant: 1.5, water: 1, harvest: 1.5, clear: 1 },
    waterReach: 30,
    townRoadBuffer: 4,
    sheets: {},
    sownArt: null,
    crops: {},
};

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * The calamities lying on a hex today, read only through here:
 * [{ kind: 'drought'|'flood'|'hail'|'frost'|'blight'|'locusts'|'storm', sev: 0..1, until: day }].
 * world/calamities.js (Calamities.activeAt(world, q, r, day) -> [{ kind, severity, until }]) answers
 * when the world keeps calamities; a world without them has none.
 */
export function hazardAt(world, q, r, day) {
    if (!world || !world.calamities) return [];
    let raw = null;
    try {
        raw = Calamities.activeAt(world, q, r, day);
    } catch (e) { raw = null; }
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const h of raw) {
        const sev = _num(h && (h.severity != null ? h.severity : h.sev));
        if (!h || !h.kind || !(sev > 0)) continue;
        if (h.until != null && _num(h.until, day) < day) continue;
        out.push({ kind: String(h.kind), sev: Math.min(1, sev), until: h.until });
    }
    return out;
}

export const Crops = {
    /** data/crops.json over the defaults. */
    config() {
        const src = (DataLoader._gamedata && DataLoader._gamedata.crops) || null;
        if (!src) return DEFAULTS;
        return {
            ...DEFAULTS, ...src,
            dryTolerance: { ...DEFAULTS.dryTolerance, ...(src.dryTolerance || {}) },
            minutes: { ...DEFAULTS.minutes, ...(src.minutes || {}) },
            seconds: { ...DEFAULTS.seconds, ...(src.seconds || {}) },
        };
    },

    /** A crop's definition (with its id), or null. */
    crop(id) {
        const c = id && this.config().crops[id];
        return c ? { id, ...c } : null;
    },

    /** Every crop, in data order. */
    list() {
        return Object.keys(this.config().crops || {}).map(id => this.crop(id));
    },

    /** The crop a seed good sows, or null. */
    cropForSeed(seedId) {
        return this.list().find(c => c.seed === seedId) || null;
    },

    /** Is `goodId` a seed? */
    isSeed(goodId) {
        return !!this.cropForSeed(goodId);
    },

    /** The calamities on a hex today: see hazardAt. */
    hazardAt(world, q, r, day) { return hazardAt(world, q, r, day != null ? day : _num(world && world.day)); },

    hexKey(wq, wr) { return `${wq},${wr}`; },
    cellKey(iq, ir) { return `${iq},${ir}`; },

    /** The season today ('Spring' … 'Winter'). */
    season(world) {
        if (world && typeof world.season === 'string') return world.season;
        const day = Seasons.today(world);
        return day != null ? Seasons.seasonOf(day) : 'Spring';
    },

    /** The farm plot of a hex: { cells } (made when `create`), or null. */
    plot(player, wq, wr, create = false) {
        if (!player) return null;
        if (!player.farmPlots || typeof player.farmPlots !== 'object') {
            if (!create) return null;
            player.farmPlots = {};
        }
        const key = this.hexKey(wq, wr);
        let p = player.farmPlots[key];
        if (!p && create) p = player.farmPlots[key] = { cells: {} };
        if (p && !p.cells) p.cells = {};
        return p || null;
    },

    /** The cell at inner (iq, ir) of hex (wq, wr), or null when it isn't tilled. */
    cell(player, wq, wr, iq, ir) {
        const p = this.plot(player, wq, wr);
        return (p && p.cells[this.cellKey(iq, ir)]) || null;
    },

    /** How many cells of this hex are tilled. */
    cellCount(player, wq, wr) {
        const p = this.plot(player, wq, wr);
        return p ? Object.keys(p.cells).length : 0;
    },

    /** Room for another tilled cell on this hex? */
    hasRoom(player, wq, wr) {
        return this.cellCount(player, wq, wr) < _num(this.config().maxCellsPerHex, 60);
    },

    /** Record a tilled cell. { ok, reason } */
    markTilled(player, wq, wr, iq, ir) {
        if (!player) return { ok: false, reason: 'Nobody to till it.' };
        if (this.cell(player, wq, wr, iq, ir)) return { ok: true, already: true };
        if (!this.hasRoom(player, wq, wr)) {
            return { ok: false, reason: `You can't work more than ${this.config().maxCellsPerHex} patches of ground here.` };
        }
        this.plot(player, wq, wr, true).cells[this.cellKey(iq, ir)] = { crop: null };
        return { ok: true };
    },

    /** Forget a tilled cell (the ground built over, or let go). */
    removeCell(player, wq, wr, iq, ir) {
        const p = this.plot(player, wq, wr);
        if (!p) return false;
        const k = this.cellKey(iq, ir);
        if (!p.cells[k]) return false;
        delete p.cells[k];
        if (!Object.keys(p.cells).length) delete player.farmPlots[this.hexKey(wq, wr)];
        return true;
    },

    /** May this crop be sown in `season`? */
    canSow(crop, season) {
        return !!crop && Array.isArray(crop.sow) && crop.sow.includes(season);
    },

    /** The seeds the player carries: [{ crop, seed, qty, inSeason }]. */
    seedsHeld(player, season) {
        const inv = (player && player.inventory) || {};
        const out = [];
        for (const crop of this.list()) {
            const qty = _num(inv[crop.seed]);
            if (qty > 0) out.push({ crop, seed: crop.seed, qty, inSeason: this.canSow(crop, season) });
        }
        return out;
    },

    /** Can `cropId` be sown on this cell now? { ok, reason } */
    canPlant(player, world, wq, wr, iq, ir, cropId) {
        const crop = this.crop(cropId);
        if (!crop) return { ok: false, reason: 'No such crop.' };
        const cell = this.cell(player, wq, wr, iq, ir);
        if (!cell) return { ok: false, reason: 'Till the ground first.' };
        if (cell.crop) return { ok: false, reason: 'Something is already sown here.' };
        const season = this.season(world);
        if (!this.canSow(crop, season)) return { ok: false, reason: `${crop.name} isn't sown in ${season}. Sow it in ${crop.sow.join(' or ')}.` };
        if (!(_num(player.inventory && player.inventory[crop.seed]) > 0)) return { ok: false, reason: `You have no ${crop.name.toLowerCase()} seed.` };
        const fit = Farming.suit(world, wq, wr, crop);
        if (fit.mult <= _num(Farming.config().soil.noGrow, 0.3)) return { ok: false, reason: `${crop.name} will not grow here: ${fit.why ? `it is ${fit.why} for it` : 'the ground does not suit it'}.` };
        return { ok: true, crop };
    },

    /** Sow a cell: takes one seed. { ok, reason, crop } */
    plant(player, world, wq, wr, iq, ir, cropId) {
        const chk = this.canPlant(player, world, wq, wr, iq, ir, cropId);
        if (!chk.ok) return chk;
        const crop = chk.crop;
        const sq = Farming.drawSeed(player, crop);
        player.inventory[crop.seed] -= 1;
        if (player.inventory[crop.seed] <= 0) delete player.inventory[crop.seed];
        const day = _num(world && world.day);
        const cell = this.cell(player, wq, wr, iq, ir);
        Object.assign(cell, { crop: crop.id, sownDay: day, growth: 0, wetDays: 0, days: 0, dry: 0, watered: false, ripeDays: 0, dead: null, lastDay: day });
        // The soil, the rotation, the climate and the strain of the seed, fixed at sowing
        const fx = Farming.rotationFx(player, world, wq, wr, iq, ir, crop);
        const rec = Farming.soilRec(player, wq, wr, iq, ir, world, true);
        Object.assign(cell, { sq: Math.round(sq * 1000) / 1000, rot: fx.rot, suit: fx.suit, fm: Math.round(Farming.yieldMult(rec.f) * 1000) / 1000, dmg: 0 });
        if (crop.perennial) Object.assign(cell, { fruit: false, mature: false });
        return { ok: true, crop };
    },

    /** Water a sown cell for today. { ok, reason } */
    water(player, wq, wr, iq, ir) {
        const cell = this.cell(player, wq, wr, iq, ir);
        if (!cell || !cell.crop) return { ok: false, reason: 'Nothing is growing here.' };
        if (cell.dead) return { ok: false, reason: 'It is past watering.' };
        if (cell.watered) return { ok: false, reason: 'It has been watered today.' };
        cell.watered = true;
        return { ok: true };
    },

    /** Days of growth a crop needs to ripen (on wet days). */
    growDays(crop) {
        if (crop && crop.perennial) return _num(crop.perennial.maturity, 360);
        return (crop && Array.isArray(crop.stages) ? crop.stages : [3, 3, 3]).reduce((s, n) => s + _num(n), 0);
    },

    /** Is the cell's crop ripe (and not dead)? */
    isRipe(cell) {
        if (!cell || !cell.crop || cell.dead) return false;
        const crop = this.crop(cell.crop);
        if (crop && crop.perennial) return cell.fruit === true;
        return _num(cell.growth) >= this.growDays(crop);
    },

    /**
     * Where a cell stands: { phase: 'tilled'|'sown'|'growing'|'ripe'|'dead',
     * artIndex (0..stages-1 while growing), crop, daysLeft, watered, dead }.
     */
    status(cell) {
        if (!cell || !cell.crop) return { phase: 'tilled', crop: null };
        const crop = this.crop(cell.crop);
        if (!crop) return { phase: 'tilled', crop: null };
        const total = this.growDays(crop);
        const g = _num(cell.growth);
        const base = { crop, watered: !!cell.watered, dead: cell.dead || null };
        if (cell.dead) {
            // The stage it died at, for the withered art
            return { ...base, phase: 'dead', artIndex: this._artIndex(crop, Math.min(g, total - 0.01)), ripe: cell.dead === 'spoiled' };
        }
        if (crop.perennial) {
            if (cell.fruit) return { ...base, phase: 'ripe', daysLeft: 0, spoilsIn: Math.max(0, _num(this.config().spoilDays, 6) - _num(cell.ripeDays)) };
            const young = g < total;
            return { ...base, phase: g < 1 ? 'sown' : 'growing', artIndex: g < 1 ? -1 : (young ? Math.min(2, Math.floor((g / total) * 3)) : 2), daysLeft: young ? Math.ceil(total - g) : 0, resting: !young };
        }
        if (g >= total) return { ...base, phase: 'ripe', daysLeft: 0, spoilsIn: Math.max(0, _num(this.config().spoilDays, 6) - _num(cell.ripeDays)) };
        const daysLeft = Math.ceil(total - g);
        if (g < 1) return { ...base, phase: 'sown', artIndex: -1, daysLeft };
        return { ...base, phase: 'growing', artIndex: this._artIndex(crop, g), daysLeft };
    },

    _artIndex(crop, g) {
        const stages = Array.isArray(crop.stages) ? crop.stages : [3, 3, 3];
        let acc = 0;
        for (let i = 0; i < stages.length; i++) {
            acc += _num(stages[i]);
            if (g < acc) return i;
        }
        return stages.length - 1;
    },

    /** "Cabbage — 3 days to ripen, watered today" */
    describe(cell, world = null, wq = null, wr = null) {
        const s = this.status(cell);
        if (s.phase === 'tilled') return 'Tilled soil, ready for sowing';
        const name = s.crop.name;
        if (s.phase === 'dead') {
            const why = { frost: 'killed by the frost', wilted: 'wilted for want of water', spoiled: 'rotted in the ground', flooded: 'drowned by the flood', burned: 'burned in the wildfire', buried: 'buried by the landslide' }[s.dead] || 'dead';
            return `${name} — ${why}`;
        }
        if (s.phase === 'ripe') return `${name} — ripe! Harvest within ${s.spoilsIn} day${s.spoilsIn === 1 ? '' : 's'}`;
        if (s.resting) return `${name} — bare until the ${s.crop.perennial.bear.toLowerCase()} fruiting`;
        const wet = s.watered ? 'watered today'
            : (world && wq != null && this.rainedOn(world, wq, wr) ? 'rain is watering it' : 'dry today');
        const thirst = !s.watered && _num(cell.dry) > 0 ? ` (${cell.dry} dry day${cell.dry === 1 ? '' : 's'})` : '';
        return `${name} — ${s.daysLeft} day${s.daysLeft === 1 ? '' : 's'} to ripen, ${wet}${thirst}`;
    },

    /** Is it raining (or snowing) on this hex today? */
    rainedOn(world, wq, wr) {
        if (!world || !world.weather || typeof world.weather.getWeather !== 'function') return false;
        const w = world.weather.getWeather(wq, wr);
        return !!(w && (this.config().rainTypes || []).includes(w.type));
    },

    /**
     * A world day for every field: growth, thirst, frost and rot.
     * @returns {{ notices: Array<{icon,title,text,type}> }}
     */
    processDay(world, player) {
        const notices = [];
        if (!player) return { notices };
        const C = this.config();
        const day = _num(world && world.day);
        // (the barn's damp and rats, the hands' wages: whether or not a patch is sown today)
        const pay = this._upkeepDay(world, player, day, notices);
        if (!player.farmPlots || typeof player.farmPlots !== 'object') return { notices };
        const season = this.season(world);
        const year = Farming.yearOf(day);
        const frost = season === C.frostSeason;
        const frostGrace = FoodSkills.farmFrostDays(player);
        const dryGrace = FoodSkills.farmDryDays(player);
        const dead = {};
        for (const [hk, plot] of Object.entries(player.farmPlots)) {
            if (!plot || !plot.cells) continue;
            const [wq, wr] = hk.split(',').map(Number);
            const rained = this.rainedOn(world, wq, wr);
            const hazards = hazardAt(world, wq, wr, day);
            const tally = { ripe: {}, frost: {}, wilted: {}, spoiled: {}, flooded: {}, ruined: {}, hit: {} };
            for (const [ck, cell] of Object.entries(plot.cells)) {
                if (!cell) continue;
                if (!cell.crop) {
                    // Bare tilled ground rests
                    if (player.farmSoil) { const [rq, rr] = ck.split(',').map(Number); Farming.rest(player, wq, wr, rq, rr); }
                    continue;
                }
                if (cell.dead) continue;
                if (cell.lastDay === day && day !== 0) continue; // already counted today
                cell.lastDay = day;
                const crop = this.crop(cell.crop);
                if (!crop) continue;
                const total = this.growDays(crop);
                const per = !!crop.perennial;
                let wet = rained || !!cell.watered;
                cell.watered = false;
                let dryCut = 0;
                if (hazards.length) {
                    // Calamities (world/calamities.js): drought, flood, hail, frost, blight, locusts, storm
                    const fx = Farming.hazardFx(hazards, crop, _num(cell.growth) / total);
                    if (fx.kill) {
                        cell.dead = fx.kill;
                        const key = fx.kill === 'frost' ? 'frost' : fx.kill === 'flooded' ? 'flooded' : 'ruined';
                        tally[key][crop.name] = (tally[key][crop.name] || 0) + 1;
                        dead[fx.kill] = (dead[fx.kill] || 0) + 1;
                        continue;
                    }
                    if (fx.dmg > 0) {
                        Farming.damage(cell, fx.dmg);
                        for (const k of fx.kinds) tally.hit[Farming.config().hazards[k].label || k] = 1;
                    }
                    if (fx.silt > 0 && !per) { const [rq, rr] = ck.split(',').map(Number); const rec = Farming.soilRec(player, wq, wr, rq, rr, world, true); rec.f = Math.min(_num(Farming.config().soil.max, 1.3), Math.round((rec.f + fx.silt) * 1000) / 1000); }
                    if (fx.drought) { wet = false; dryCut = fx.dry; }
                }
                if (frost && !crop.hardy) {
                    // A practised farmer's tender crop lives through a few frosts
                    cell.frostDays = _num(cell.frostDays) + 1;
                    if (cell.frostDays > frostGrace) {
                        cell.dead = 'frost';
                        tally.frost[crop.name] = (tally.frost[crop.name] || 0) + 1;
                        dead.frost = (dead.frost || 0) + 1;
                        continue;
                    }
                }
                if (per && _num(cell.growth) >= total) {
                    // A grown orchard, vine or hop yard: bare through the year, in fruit in its season
                    cell.mature = true;
                    if (cell.fruit) {
                        cell.ripeDays = _num(cell.ripeDays) + 1;
                        if (cell.ripeDays > _num(C.spoilDays, 6)) {
                            cell.fruit = false; cell.ripeDays = 0;
                            tally.spoiled[crop.name] = (tally.spoiled[crop.name] || 0) + 1;
                        }
                    } else if (season === crop.perennial.bear && cell.fruitYear !== year) {
                        cell.fruit = true; cell.ripeDays = 0; cell.fruitYear = year;
                        tally.ripe[crop.name] = (tally.ripe[crop.name] || 0) + 1;
                    }
                    continue;
                }
                if (!per && _num(cell.growth) >= total) {
                    cell.ripeDays = _num(cell.ripeDays) + 1;
                    // (grain left standing sheds: the harvest is a race)
                    Farming.shed(cell, crop);
                    if (cell.ripeDays > _num(C.spoilDays, 6)) {
                        cell.dead = 'spoiled';
                        tally.spoiled[crop.name] = (tally.spoiled[crop.name] || 0) + 1;
                        dead.spoiled = (dead.spoiled || 0) + 1;
                    }
                    continue;
                }
                cell.days = _num(cell.days) + 1;
                let rate = wet ? 1 : _num(C.dryGrowth, 0.5);
                if (frost) rate *= _num(C.winterGrowth, 0.5);
                if (wet) {
                    cell.wetDays = _num(cell.wetDays) + 1;
                    cell.dry = 0;
                } else {
                    cell.dry = _num(cell.dry) + 1;
                    const tol = Math.max(1, _num(C.dryTolerance[crop.water], 4) + dryGrace - dryCut);
                    if (cell.dry > tol) {
                        cell.dead = 'wilted';
                        tally.wilted[crop.name] = (tally.wilted[crop.name] || 0) + 1;
                        dead.wilted = (dead.wilted || 0) + 1;
                        continue;
                    }
                }
                const before = _num(cell.growth);
                cell.growth = Math.round((before + rate) * 100) / 100;
                if (before < total && cell.growth >= total) {
                    if (per) { cell.growth = total; cell.mature = true; } else {
                        cell.ripeDays = 0;
                        tally.ripe[crop.name] = (tally.ripe[crop.name] || 0) + 1;
                    }
                }
            }
            const where = this._placeName(world, wq, wr);
            // Pests of the hex today
            const guard = (iq, ir) => { try { return _num(HandBuilding.guardBonus(world, wq, wr, iq, ir)); } catch (e) { return 0; } };
            for (const hit of Farming.pestDay(world, player, hk, plot, day, { rained, where, guard }, (id) => this.crop(id), (c) => this.growDays(c))) {
                notices.push({ icon: '🐛', title: hit.label, text: `${hit.text} at ${where} (${hit.n} patch${hit.n === 1 ? '' : 'es'}).`, type: 'warning' });
            }
            // Hired hands bring in the ripe and water the dry
            const workers = pay.working[hk] || 0;
            if (workers > 0) this._handsDay(world, player, hk, plot, workers, rained, day, notices, where);
            const list = (o) => Object.entries(o).map(([n, k]) => `${n} (${k})`).join(', ');
            if (Object.keys(tally.ripe).length) notices.push({ icon: '🌾', title: 'Crops Ripe', text: `Ripe for harvest at ${where}: ${list(tally.ripe)}.`, type: 'success' });
            if (Object.keys(tally.frost).length) notices.push({ icon: '❄️', title: 'Frost', text: `The frost killed your ${list(tally.frost)} at ${where}.`, type: 'warning' });
            if (Object.keys(tally.flooded).length) notices.push({ icon: '🌊', title: 'Flooded Fields', text: `The flood drowned your ${list(tally.flooded)} at ${where}.`, type: 'warning' });
            if (Object.keys(tally.ruined).length) notices.push({ icon: '🔥', title: 'Fields Ruined', text: `Fire or landslide took your ${list(tally.ruined)} at ${where}.`, type: 'warning' });
            if (Object.keys(tally.wilted).length) notices.push({ icon: '🥀', title: 'Crops Wilted', text: `Too many dry days: your ${list(tally.wilted)} at ${where} wilted.`, type: 'warning' });
            if (Object.keys(tally.spoiled).length) notices.push({ icon: '🍂', title: 'Crops Rotted', text: `Left too long, your ${list(tally.spoiled)} at ${where} rotted in the ground.`, type: 'warning' });
            const hits = Object.keys(tally.hit);
            if (hits.length && day - _num(plot.told, -99) >= 8) {
                plot.told = day;
                notices.push({ icon: '⛈️', title: 'Fields Battered', text: `${hits.join(' and ')} lie on your fields at ${where}: the crop is taking damage.`, type: 'warning' });
            }
        }
        if (Object.keys(dead).length) Farming.book(player, day, null, null, { dead });
        return { notices };
    },

    /** The barn's day and the hands' wages. → { working: { hex: hands paid today } } */
    _upkeepDay(world, player, day, notices) {
        if (player.farmStores) {
            for (const l of Farming.storeDay(world, player)) {
                notices.push({ icon: '🐀', title: 'Barn Losses', text: `Damp and rats took ${l.lost} unit${l.lost === 1 ? '' : 's'} of your stored goods at ${this._placeName(world, ...l.hex.split(',').map(Number))}.`, type: 'warning' });
            }
        }
        if (!Array.isArray(player.farmHands) || !player.farmHands.length) return { working: {} };
        const pay = Farming.payHands(world, player, day);
        if (pay.paid > 0) Farming.book(player, day, null, null, { wages: pay.paid });
        if (pay.left.length) notices.push({ icon: '🧑‍🌾', title: 'Hands Gone', text: `${pay.left.join(', ')} left your fields.`, type: 'warning' });
        return pay;
    },

    /** Today's work by a hex's hired hands: ripe patches into the barn first, then water for the dry. */
    _handsDay(world, player, hk, plot, workers, rained, day, notices, where) {
        const [wq, wr] = hk.split(',').map(Number);
        let left = workers * Math.max(1, _num(Farming.config().labour.handCells, 10));
        const got = {};
        for (const [ck, cell] of Object.entries(plot.cells)) {
            if (left <= 0) break;
            if (!this.isRipe(cell)) continue;
            const [iq, ir] = ck.split(',').map(Number);
            const res = this.harvest(player, wq, wr, iq, ir, { into: 'store', world, day });
            if (!res.ok) { if (res.full) break; continue; }
            got[res.good] = (got[res.good] || 0) + res.qty;
            left--;
        }
        let watered = 0;
        if (!rained) {
            for (const cell of Object.values(plot.cells)) {
                if (left <= 0) break;
                if (!cell || !cell.crop || cell.dead || cell.watered || this.isRipe(cell)) continue;
                const crop = this.crop(cell.crop);
                if (crop && crop.perennial && cell.mature) continue;
                cell.watered = true; watered++; left--;
            }
        }
        const what = Object.entries(got).map(([g, n]) => `${n} ${g.replace(/_/g, ' ')}`).join(', ');
        if (what) notices.push({ icon: '🧺', title: 'Hands Harvest', text: `Your hands at ${where} brought ${what} into the barn.`, type: 'success' });
        if (watered && !what) notices.push({ icon: '💧', title: 'Hands Water', text: `Your hands watered ${watered} patch${watered === 1 ? '' : 'es'} at ${where}.`, type: 'info' });
    },

    /** Spread manure, marl or ash on a tilled patch. { ok, reason } */
    amend(player, world, wq, wr, iq, ir, kind) {
        return Farming.amend(player, world, wq, wr, iq, ir, kind, this.cell(player, wq, wr, iq, ir));
    },

    /** A patch's soil in words: "fertility 82%, last wheat" */
    soilLine(player, world, wq, wr, iq, ir) {
        const rec = Farming.soilRec(player, wq, wr, iq, ir);
        const f = rec ? rec.f : Farming.baseFert(world, wq, wr);
        const last = rec && rec.fam ? `, last ${rec.fam}` : '';
        const tone = f < 0.55 ? ' (worn out)' : f < 0.8 ? ' (tired)' : f > 1.1 ? ' (rich)' : '';
        return `Soil ${Math.round(f * 100)}%${tone}${last}`;
    },

    /**
     * The almanac for a hex: each crop's fit to the ground and climate, whether it
     * can go in now, what a patch of it is worth at the going price, and what the
     * seed in the packs is. Best first.
     */
    almanac(world, player, wq, wr) {
        const season = this.season(world);
        const inv = (player && player.inventory) || {};
        const f = Farming.baseFert(world, wq, wr);
        const rows = this.list().map(crop => {
            const fit = Farming.suit(world, wq, wr, crop);
            const [lo, hi] = Array.isArray(crop.yield) ? crop.yield : [1, 2];
            const expect = ((lo + hi) / 2) * fit.mult * Farming.yieldMult(f);
            const price = _num(Estates.basePrice(crop.product), 0);
            const days = this.growDays(crop);
            return { crop, fit: fit.mult, why: fit.why, sowNow: this.canSow(crop, season), have: _num(inv[crop.seed]), expect: Math.round(expect * 10) / 10, value: Math.round(expect * price * 10) / 10, days, perDay: Math.round((expect * price / Math.max(1, days)) * 100) / 100 };
        });
        rows.sort((a, b) => (b.sowNow - a.sowNow) || (b.fit >= 0.5) - (a.fit >= 0.5) || b.perDay - a.perDay);
        return { season, hex: `${wq},${wr}`, fertility: f, rows };
    },

    /** Each worked hex in a line: patches, sown, ripe, fertility, hands, barn. */
    fieldSummary(world, player) {
        const out = [];
        for (const [hk, plot] of Object.entries((player && player.farmPlots) || {})) {
            if (!plot || !plot.cells) continue;
            const [wq, wr] = hk.split(',').map(Number);
            const cells = Object.entries(plot.cells);
            let sown = 0, ripe = 0, dead = 0, fsum = 0, fn = 0, dmg = 0;
            for (const [ck, c] of cells) {
                const [iq, ir] = ck.split(',').map(Number);
                fsum += Farming.fertility(player, world, wq, wr, iq, ir); fn++;
                if (!c || !c.crop) continue;
                if (c.dead) dead++; else if (this.isRipe(c)) ripe++; else sown++;
                dmg += _num(c.dmg);
            }
            const store = Farming.store(player, wq, wr);
            out.push({
                hex: hk, wq, wr, name: this._placeName(world, wq, wr), cells: cells.length, sown, ripe, dead,
                fertility: fn ? fsum / fn : 1, dmg: sown + ripe ? dmg / (sown + ripe) : 0,
                hands: Farming.hands(player, hk).length, need: Farming.labourNeed(player, hk),
                barn: store ? { used: Farming.used(store), cap: Farming.capacity(player, wq, wr), goods: { ...store.goods } } : null,
                terms: Farming.terms(world, player, wq, wr).kind,
            });
        }
        return out;
    },

    _placeName(world, wq, wr) {
        const t = world && typeof world.getTile === 'function' ? world.getTile(wq, wr) : null;
        if (t && t.settlement && t.settlement.name) return t.settlement.name;
        return `your fields (${wq}, ${wr})`;
    },

    /** The harvest a ripe cell yields for this player (rolls Utils): × the farming level's yield (× mult: a scarecrow's guard). */
    yieldFor(player, cell, mult = 1) {
        const C = this.config();
        const crop = this.crop(cell && cell.crop);
        if (!crop) return 0;
        const [lo, hi] = Array.isArray(crop.yield) ? crop.yield : [1, 2];
        const base = Utils.randInt(Math.round(lo), Math.round(hi));
        const days = Math.max(1, _num(cell.days));
        const care = Math.max(_num(C.careFloor, 0.5), Math.min(1, _num(cell.wetDays) / days));
        // (the soil, the rotation, the climate, the strain of the seed and what hail, pests and shedding took)
        const land = _num(cell.fm, 1) * _num(cell.rot, 1) * _num(cell.suit, 1) * _num(cell.sq, 1) * (1 - _num(cell.dmg));
        return Math.max(1, Math.round(base * care * land * FoodSkills.farmYieldMult(player) * (Number.isFinite(mult) && mult > 0 ? mult : 1)));
    },

    /** Harvest a ripe cell into the packs; the ground stays tilled (opts.yieldMult: a scarecrow by it). { ok, reason, good, qty, crop } */
    harvest(player, wq, wr, iq, ir, opts = {}) {
        const cell = this.cell(player, wq, wr, iq, ir);
        if (!cell || !cell.crop) return { ok: false, reason: 'Nothing is growing here.' };
        if (cell.dead) return { ok: false, reason: 'There is nothing worth taking: clear it.' };
        if (!this.isRipe(cell)) return { ok: false, reason: 'It isn\'t ripe yet.' };
        const crop = this.crop(cell.crop);
        // (hired hands fill the barn; you fill your packs)
        const toBarn = opts && opts.into === 'store';
        if (toBarn) {
            if (Farming.capacity(player, wq, wr) - Farming.used(Farming.store(player, wq, wr)) < 1) return { ok: false, reason: 'The barn is full.', full: true };
        } else if (!PlayerInventory.canAdd(player, crop.product)) return { ok: false, reason: PlayerInventory.fullMessage(player), full: true };
        const world = (opts && opts.world) || null;
        const day = _num(opts && opts.day, _num(world && world.day));
        const gross = this.yieldFor(player, cell, opts && opts.yieldMult);
        // What is owed on the land (a tithe, a rent in kind), then the seed for next year
        const tithe = world ? Farming.owe(world, player, wq, wr, crop.product, gross) : 0;
        let qty = gross - tithe;
        const seed = toBarn ? { saved: 0 } : Farming.saveSeed(player, crop, qty, cell);
        qty -= seed.saved;
        if (toBarn) {
            const put = Farming.deposit(player, wq, wr, crop.product, qty);
            for (let i = put; i < qty && PlayerInventory.canAdd(player, crop.product); i++) PlayerInventory.addItem(player, crop.product, 1);
        } else {
            PlayerInventory.addItem(player, crop.product, qty);
        }
        Farming.book(player, day, `${wq},${wr}`, crop.id, { n: 1, qty, saved: seed.saved || 0, tithe, dmg: _num(cell.dmg) });
        Farming.drawDown(player, world, wq, wr, iq, ir, crop);
        if (crop.perennial) {
            // The trees and vines stand: bare till the next fruiting
            cell.fruit = false; cell.ripeDays = 0; cell.dmg = 0; cell.watered = false;
            cell.fm = Math.round(Farming.yieldMult(Farming.fertility(player, world, wq, wr, iq, ir)) * 1000) / 1000;
        } else {
            this._reset(cell);
        }
        return { ok: true, good: crop.product, qty, crop, saved: seed.saved || 0, tithe, gross, thresh: Farming.threshMinutes(player, crop, qty) };
    },

    /** Pull up a dead crop (or a growing one): back to bare tilled soil. */
    clear(player, wq, wr, iq, ir) {
        const cell = this.cell(player, wq, wr, iq, ir);
        if (!cell || !cell.crop) return { ok: false, reason: 'Nothing to clear.' };
        this._reset(cell);
        return { ok: true };
    },

    _reset(cell) {
        for (const k of Object.keys(cell)) delete cell[k];
        cell.crop = null;
    },

    /** Every sown or tilled cell as a list, for a panel or a test: [{ hex, iq, ir, cell }]. */
    allCells(player) {
        const out = [];
        for (const [hex, plot] of Object.entries((player && player.farmPlots) || {})) {
            for (const [ck, cell] of Object.entries((plot && plot.cells) || {})) {
                const [iq, ir] = ck.split(',').map(Number);
                out.push({ hex, iq, ir, cell });
            }
        }
        return out;
    },
};
