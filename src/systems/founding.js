// ============================================
// FOUNDING — the player sends settlers out to found a village of their own
// ============================================
//
// The planning and paying side of a founding expedition (the land, the walk,
// the village and its years are world/villageFounding.js):
//
//   source(player, world, q, r)      — can settlers leave this town, how many, on what terms
//   plan(player, world, src, site, n) — survey, route, days, supplies (packs / market), fee, purses
//   dispatch(player, world, src, site, n, opts) — people, goods and coin really move; the party sets out
//
// Real economy: the settlers are the town's people (its population drops);
// their grain, tools and timber come out of the player's packs or are bought
// off the town's market (its stock drops, its purse takes the coin); the fee
// hires guides and carters there (the town's purse); a settler from a town
// not the player's own is paid a purse that goes with them and becomes the
// new village's coin. Nothing is made from nothing. Data: data/colonization.json
// `founding`. No randomness here but the WorldUnit's own (Utils).

import { Hex } from '../core/hex.js';
import { Economy } from '../world/economy.js';
import { SettlementMarket } from '../world/settlementMarket.js';
import { Colonization } from '../world/colonization.js';
import { VillageFounding } from '../world/villageFounding.js';
import { Holdings } from './holdings.js';
import { MarketDynamics } from './marketDynamics.js';
import { Ledger } from './ledger.js';
import { Barter } from '../world/barter.js';
import { Utils } from '../core/utils.js';
import { Townsfolk } from './townsfolk.js';
import { Migration } from './migration.js';
import { FarHire } from './farHire.js';

const _num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const SUPPLY_ORDER = ['grain', 'tools', 'wood'];

export const Founding = {
    cfg() {
        return VillageFounding.cfg();
    },

    /** Does the player hold this town (a holding, or a town of the realm they rule)? */
    holds(player, world, q, r) {
        const t = world.getTile(q, r);
        if (!t || !t.settlement) return false;
        if (Holdings.isHolding(player, world, t.q, t.r)) return true;
        const ruled = VillageFounding.ruledRealm(world);
        return !!(ruled && t.settlement.kingdom === ruled.id);
    },

    /**
     * Can settlers leave the town at (q, r)? → { ok, reason, held, name, q, r,
     * population, max, purse (per settler), terms (a line for the panel) }
     */
    source(player, world, q, r) {
        const C = Founding.cfg();
        const t = world.getTile(q, r);
        const s = t && t.settlement;
        if (!s) return { ok: false, reason: 'There is no town here.' };
        const held = Founding.holds(player, world, t.q, t.r);
        const minLeft = _num(C.minLeft, 60);
        const pop = Math.max(0, Math.floor(_num(s.population)));
        const out = { ok: false, held, name: s.name, q: t.q, r: t.r, population: pop, max: 0, purse: 0, reason: null };
        const share = held ? _num(C.holdingShare, 0.15) : _num(C.otherShare, 0.05);
        out.max = Math.max(0, Math.min(_num(C.maxSettlers, 60), Math.floor(pop * share), pop - minLeft));
        if (!held) {
            out.purse = _num(C.settlerPurse, 8);
            if (player.q !== t.q || player.r !== t.r) {
                // A town near enough: word is sent ahead, and the party gathers there before it sets out
                const d = Hex.wrappingDistance(player.q, player.r, t.q, t.r, world.width);
                if (!(d <= _num(C.farHexes, 12))) return { ...out, reason: `${s.name} is too far off to send word to: go there to ask its people yourself.` };
                const j = FarHire.journey(d);
                out.far = { d, days: j.days + _num(C.farGatherDays, 2), travel: j.travel };
            }
            if (s.kingdom) {
                const rep = _num(player.reputation && player.reputation[s.kingdom], 0);
                const k = world.getKingdom(s.kingdom);
                if (rep < _num(C.minReputation, -10)) return { ...out, reason: `${s.name} will not let its people go with you: your name in ${k ? k.name : 'this realm'} is too poor.` };
                const mine = [VillageFounding.ruledRealm(world), player.allegiance ? world.getKingdom(player.allegiance) : null].filter(Boolean);
                if (mine.some(m => (m.wars || []).includes(s.kingdom))) return { ...out, reason: `${s.name}'s realm is at war with yours.` };
            }
            const sieges = player.sieges && player.sieges.active;
            if (sieges && sieges.q === t.q && sieges.r === t.r) return { ...out, reason: 'You are besieging it.' };
        }
        if (out.max < _num(C.minSettlers, 10)) {
            return { ...out, reason: `${s.name} has too few people to spare a party (${pop}; it keeps ${minLeft}${held ? '' : ', and lets few go to a stranger'}).` };
        }
        out.ok = true;
        out.terms = held
            ? `Your own people: up to ${out.max} may go.`
            : `They will go for a purse of ${Utils.formatGold(out.purse)}g a head, which they take with them to the new village. Up to ${out.max}.`;
        if (out.far) out.terms += ` Word must go to ${s.name} (${Utils.formatGold(out.far.travel)}g to the rider); they set out in ${out.far.days} days.`;
        return out;
    },

    /** The towns settlers could come from: the player's holdings and realm towns, and the town they stand in. */
    sources(player, world) {
        const seen = new Set();
        const out = [];
        const add = (q, r) => {
            const k = `${q},${r}`;
            if (seen.has(k)) return;
            seen.add(k);
            const src = Founding.source(player, world, q, r);
            if (src.name) out.push(src);
        };
        const here = world.getTile(player.q, player.r);
        if (here && here.settlement) add(here.q, here.r);
        for (const h of Holdings.list(player, world)) add(h.q, h.r);
        const ruled = VillageFounding.ruledRealm(world);
        if (ruled) for (const v of VillageFounding._views(world)) if (v.kingdom === ruled.id) add(v.q, v.r);
        // (and the towns nearby, word sent ahead: nowhere is a dead end)
        const C = Founding.cfg();
        if (Number.isFinite(player.q)) {
            const views = typeof world.getSettlementViews === 'function' ? world.getSettlementViews() : [];
            const near = views.map(v => ({ v, d: Hex.wrappingDistance(player.q, player.r, v.q, v.r, world.width) }))
                .filter(x => x.d <= _num(C.farHexes, 12)).sort((a, b) => a.d - b.d || a.v.q - b.v.q || a.v.r - b.v.r)
                .slice(0, _num(C.farTowns, 6));
            for (const { v } of near) add(v.q, v.r);
        }
        return out;
    },

    /** What one settler needs: { grain, tools, wood } per head (data). */
    perHead() {
        return { grain: 3, tools: 0.25, wood: 1, ...(Founding.cfg().supplies || {}) };
    },

    /**
     * The whole bill of a party of `n` from `src` ({q, r}) to `site` ({q, r}).
     * → { ok, reasons[], warnings[], survey, route, days, people, supplies: [{ id, need, packs, market, short, unit, cost }],
     *     goodsCost, fee, purses, total, canPay, source }
     */
    plan(player, world, src, site, n) {
        const C = Founding.cfg();
        const source = Founding.source(player, world, src.q, src.r);
        const reasons = [];
        if (!source.ok) reasons.push(source.reason || 'No one can leave from here.');
        const people = Math.max(0, Math.floor(_num(n)));
        if (source.ok && people > source.max) reasons.push(`At most ${source.max} can leave ${source.name}.`);
        if (people < _num(C.minSettlers, 10)) reasons.push(`A village needs at least ${_num(C.minSettlers, 10)} settlers.`);
        const survey = VillageFounding.survey(world, site.q, site.r, { player, from: src });
        if (!survey.ok) reasons.push(...survey.reasons);
        const route = survey.ok ? VillageFounding.route(world, src, survey) : null;
        if (survey.ok && !route) reasons.push('There is no way overland from the town.');
        const speed = 2;
        const days = route ? Math.max(1, Math.ceil((route.length - 1) / speed)) : 0;

        // Supplies: the packs first, then the town's market at its price
        const tile = world.getTile(src.q, src.r);
        const town = tile && tile.settlement;
        if (town) { Economy.initSettlement(town); SettlementMarket.ensure(town); }
        const per = Founding.perHead();
        const supplies = [];
        let goodsCost = 0;
        for (const id of SUPPLY_ORDER) {
            const need = Math.ceil(people * _num(per[id]));
            if (need <= 0) continue;
            const packs = Math.min(need, Math.floor(_num(player.inventory && player.inventory[id])));
            const inStock = town ? SettlementMarket.available(town, id) : 0;
            const market = Math.min(need - packs, inStock);
            // Grain the market hasn't got is bought out of the town's granary, at the same price
            const granary = id === 'grain' && town ? Math.min(need - packs - market, Math.floor(Math.max(0, _num(town.economy.food)))) : 0;
            const unit = town ? MarketDynamics.getPrice(id, src.q, src.r, world) : 0;
            const cost = (market + granary) * unit;
            goodsCost += cost;
            supplies.push({ id, need, packs, market, granary, short: need - packs - market - granary, unit, cost });
        }
        const grain = supplies.find(x => x.id === 'grain');
        if (grain && grain.short > 0) reasons.push(`Short of grain: ${grain.short} more than your packs and ${source.name || 'the town'}'s market and granary hold.`);
        const warnings = [...(survey.warnings || [])];
        for (const x of supplies) if (x.id !== 'grain' && x.short > 0) warnings.push(`Only ${x.need - x.short} of ${x.need} ${x.id} to be had: the village starts short.`);

        const F = C.fee || {};
        // (word sent to a town afar: the rider is paid, and the party gathers before it walks)
        const farTravel = source.far ? _num(source.far.travel) : 0;
        const fee = Math.round(_num(F.base, 40) + _num(F.perHex, 4) * Math.max(0, days * speed) + farTravel);
        const waitDays = source.far ? _num(source.far.days) : 0;
        const purses = source.held ? 0 : people * _num(source.purse);
        const total = Math.round(goodsCost + fee + purses);
        // A town that barters is paid in kind: the goods in the player's packs
        // (less what goes with the settlers as supplies) by their worth (world/barter.js)
        const inKind = !!(town && Barter.active(world, town) && Barter.installed(player));
        const means = inKind
            ? Barter.purse(player) - supplies.reduce((a, x) => a + x.packs * Barter.unitValue(x.id), 0)
            : _num(player.gold);
        const canPay = means >= total;
        if (!canPay) reasons.push(inKind
            ? `It costs goods worth ${total}; what you carry beyond the supplies is worth ${Math.max(0, Math.floor(means))}.`
            : `It costs ${Utils.formatGold(total)}g; you have ${Utils.formatGold(_num(player.gold))}g.`);
        return { ok: reasons.length === 0, reasons, warnings, survey, route, days: days + waitDays, walkDays: days, waitDays, people, supplies, goodsCost: Math.round(goodsCost), fee, purses, total, canPay, inKind, source };
    },

    /**
     * Send the party out. opts: { name, policy }. → { success, reason?, unit, plan }
     * The town loses the people; the packs and the market lose the goods;
     * the town's purse takes the market's price and the fee; the purses
     * travel with the settlers.
     */
    dispatch(player, world, src, site, n, opts = {}) {
        const plan = Founding.plan(player, world, src, site, n);
        if (!plan.ok) return { success: false, reason: plan.reasons[0], plan };
        const tile = world.getTile(src.q, src.r);
        const town = tile.settlement;
        Economy.initSettlement(town);
        const inventory = {};
        let paidMarket = 0;
        for (const x of plan.supplies) {
            let got = 0;
            if (x.packs > 0) {
                player.inventory[x.id] = _num(player.inventory[x.id]) - x.packs;
                if (player.inventory[x.id] <= 0) delete player.inventory[x.id];
                got += x.packs;
            }
            if (x.market > 0) {
                const bought = SettlementMarket.take(town, x.id, x.market);
                got += bought;
                paidMarket += bought * x.unit;
            }
            if (x.granary > 0) {
                const fromGranary = Math.min(x.granary, Math.floor(Math.max(0, _num(town.economy.food))));
                town.economy.food = _num(town.economy.food) - fromGranary;
                got += fromGranary;
                paidMarket += fromGranary * x.unit;
            }
            if (got > 0) inventory[x.id] = got;
        }
        paidMarket = Math.round(paidMarket);
        const toTown = paidMarket + plan.fee;
        let purseGoods = null;
        if (plan.inKind) {
            // In kind: goods to the town's market for its stores and guides; the
            // settlers' purses as goods they carry to the new village
            Barter.pay(player, toTown, town);
            if (plan.purses > 0) purseGoods = Barter.pay(player, plan.purses, null).goods;
        } else {
            player.gold = _num(player.gold) - toTown - plan.purses;
            town.economy.gold = _num(town.economy.gold) + toTown;
        }
        town.population = Math.max(0, _num(town.population) - plan.people);
        Ledger.record(player, 'villageFounding', -(toTown + plan.purses));
        // The settlers are the town's named people too: whole households of its roster go
        const folk = Founding._settlerFolk(world, tile, plan.people);

        const realm = VillageFounding.ruledRealm(world);
        const unit = VillageFounding.spawnParty(world, {
            from: { q: tile.q, r: tile.r }, site: plan.survey, people: plan.people, inventory,
            coin: plan.inKind ? 0 : plan.purses, purseGoods, route: plan.route, sourceName: town.name,
            culture: town.culture || (town.kingdom && world.getKingdom(town.kingdom) ? world.getKingdom(town.kingdom).culture : null),
            policy: opts.policy && Colonization.POLICIES && Colonization.POLICIES[opts.policy] ? opts.policy : 'coexistence',
            realmId: realm ? realm.id : null,
            name: opts.name ? String(opts.name).trim().slice(0, 40) : null,
            founder: player.name || null,
            folk, waitDays: plan.waitDays || 0,
        });
        Founding._markSettlers(world, tile, folk, unit);
        const st = VillageFounding.state(player);
        st.sent = (st.sent || 0) + 1;
        return { success: true, unit, plan, paid: toTown + plan.purses };
    },

    /**
     * The households of the source town's roster who go (its roster reckoned now
     * if it has none): whole families, up to the head count a village roster of
     * that size would hold. → { q, r, ids: [person ids], key } or null
     */
    _settlerFolk(world, tile, people) {
        const C = Founding.cfg();
        const s = tile.settlement;
        if (!s.folk) { try { Townsfolk.seed(s, world, { q: tile.q, r: tile.r }); } catch (e) { /* no roster */ } }
        const folk = s.folk && Array.isArray(s.folk.people) ? s.folk : null;
        if (!folk) return null;
        const day = Math.floor(_num(world.day, 1));
        const res = Townsfolk.residents(folk).length;
        const want = Math.max(1, Math.min(Math.floor(people), _num(C.rosterSettlers, 14), Math.floor(res * _num(C.rosterShareMax, 0.25))));
        const hs = Migration.households(folk, day).filter(g => Migration._mayGo(g, day, null));
        // (the young families first: they have most to gain; ties by the eldest's id)
        const eld = g => Math.max(...g.map(p => Townsfolk.age(p, day)));
        hs.sort((a, b) => eld(a) - eld(b) || a[0].id - b[0].id);
        const ids = [];
        for (const g of hs) {
            if (ids.length >= want) break;
            if (ids.length && ids.length + g.length > want + 2) continue;
            for (const p of g) ids.push(p.id);
        }
        return ids.length ? { q: tile.q, r: tile.r, ids } : null;
    },

    /** Mark the settlers away from their town, bound for the new village with the party. */
    _markSettlers(world, tile, folk, unit) {
        if (!folk || !unit) return;
        const f = tile.settlement.folk;
        const day = Math.floor(_num(world.day, 1));
        const key = `fnd_${tile.q}_${tile.r}_${day}_${(world.units || []).length}`;
        folk.key = key;
        if (unit.expedition) unit.expedition.folk = folk;
        for (const id of folk.ids) {
            const p = Townsfolk.get(f, id);
            if (!p) continue;
            // (an away one's purse is in no count — systems/coinCensus.js: their heir's or their town's now)
            Townsfolk.leavePurse(f, p, world, day);
            p.away = { d: day, to: 'a new village', withPlayer: 'settling', settling: key, q: unit.targetQ, r: unit.targetR };
            Townsfolk.note(p, day, 'settling', null, unit.name || null);
        }
        delete f._index;
    },

    /**
     * The daughter villages' settlers are their mother's own named people: a
     * founded village's budding party (world/villageFounding.js _bud) and a
     * dawn village's new clan (world/dawn.js _bud, _crossSea) only move a head
     * count in the world layer — here, once the world has lived the day, whole
     * households of the mother's roster go with them (marked away, settling;
     * moved onto the new village's roster when it is founded and first
     * reckoned: Townsfolk._settlersRoster). A player's village has its roster
     * reckoned for it; a dawn village only if it keeps one. A party gone home
     * frees its own (VillageFounding._goHome); a clan gone without founding
     * frees them here. Draws nothing. → how many parties were named
     */
    nameBudSettlers(world) {
        if (!world || !Array.isArray(world.units)) return 0;
        let n = 0;
        for (const u of world.units) {
            if (!u) continue;
            const ex = u.expedition;
            if (ex && ex.bud && !ex.folkNamed && !u.destroyed) {
                ex.folkNamed = true;
                if (ex.folk || ex.sourceQ == null) continue;
                const tile = typeof world.getTile === 'function' ? world.getTile(ex.sourceQ, ex.sourceR) : null;
                if (!tile || !tile.settlement) continue;
                const folk = Founding._settlerFolk(world, tile, _num(u.population, 0));
                if (!folk) continue;
                Founding._markSettlers(world, tile, folk, u);
                n++;
            } else if (u.type === 'clan' && u.budOf && !u.folkNamed && !u.kinOfPlayer) {
                u.folkNamed = true;
                if (u.destroyed) continue;
                const tile = typeof world.getTile === 'function' ? world.getTile(u.budOf.q, u.budOf.r) : null;
                const f = tile && tile.settlement && tile.settlement.folk;
                if (!f || !Array.isArray(f.people)) continue;
                const folk = Founding._settlerFolk(world, tile, _num(u.population, 0));
                if (!folk) continue;
                const day = Math.floor(_num(world.day, 1));
                folk.key = `clan_${tile.q}_${tile.r}_${day}_${u.id != null ? u.id : n}`;
                for (const id of folk.ids) {
                    const p = Townsfolk.get(f, id);
                    if (!p) continue;
                    // (an away one's purse is in no count — systems/coinCensus.js: their heir's or their town's now)
                    Townsfolk.leavePurse(f, p, world, day);
                    p.away = { d: day, to: 'a new village', settling: folk.key };
                    Townsfolk.note(p, day, 'settling', null, u.name || null);
                }
                delete f._index;
                u.folk = folk;
                n++;
            } else if (u.type === 'clan' && u.folk && u.destroyed && !u.folkDone) {
                // (a clan gone from the world without founding a village: its people are home again)
                u.folkDone = true;
                const t = typeof world.getTile === 'function' ? world.getTile(u.q, u.r) : null;
                const founded = t && t.settlement && t.settlement.settlers && t.settlement.settlers.key === u.folk.key;
                const rostered = t && t.settlement && t.settlement.folk && !t.settlement.settlers && t.settlement.foundedBy === u.name;
                if (founded || rostered) continue;
                const ht = typeof world.getTile === 'function' ? world.getTile(u.folk.q, u.folk.r) : null;
                const hf = ht && ht.settlement && ht.settlement.folk;
                if (hf && Array.isArray(hf.people)) for (const p of hf.people) if (p && p.away && p.away.settling === u.folk.key) p.away = null;
            }
        }
        return n;
    },

    /** Stars for a 0-5 score: "★★★☆☆" */
    stars(score) {
        const n = Math.max(0, Math.min(5, Math.round(_num(score))));
        return '★'.repeat(n) + '☆'.repeat(5 - n);
    },

    /** Hexes from the town to a site (for listings). */
    distance(world, a, b) {
        return Hex.wrappingDistance(a.q, a.r, b.q, b.r, world.width);
    },
};
