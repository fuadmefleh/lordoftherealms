// Characters — gentry: the real people a court draws on.
//
// A court that needs someone — a consort for an unwed heir, a new advisor, a
// kinsman to hold the throne, a vassal for a seat, a pretender — takes them
// from people the world already keeps, never from nothing:
//
//   kin      the realm's own royal blood (characterData.children) of an age
//   abroad   a younger son or daughter of another realm's court (not its
//            ruler, its heir, one wed or promised) — they move to this court
//   folk     a townsperson of the realm's towns with a roster (settlement.folk:
//            systems/townsfolk.js), nobles first, then merchants, priests and
//            guards; one of the dynasty's own surname first when blood is
//            asked. They leave the roster for the court (p.away.court) and
//            their record keeps the link (char.folk = { q, r, pid, town })
//   court    another officer of this court (an advisor stepping up)
//
// Only when there is truly no one (a dead world, a realm without towns that
// keep rosters and no court abroad) may a caller invent someone, through
// Characters.inventGentry, which counts and logs the case (Characters.invented).
// One who leaves a court goes somewhere real (Characters.sendAway): a
// townsperson goes home to their roster; one of no town settles in a town of
// the realm that keeps a roster (else any), or follows to another court.
//
// No draws on the shared RNG: who is chosen is a sorted list, and the record
// a townsperson brings to court (skills, traits) is rolled on a stream hashed
// from the world seed and the person.
import { Characters } from './_ref.js';
import { Utils } from './_imports.js';
import { DataLoader } from '../../core/dataLoader.js';
import { Names } from '../../core/names.js';

/** Townsfolk roles by standing at court (lower first). */
const FOLK_RANK = { noble: 0, merchant: 1, priest: 1, guard: 2, blacksmith_npc: 3, farmer: 3, villager: 3 };
const FOLK_SKIP = new Set(['child', 'beggar']);
const INVENTED_CAP = 40;

function _num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function _day(world) { return Math.floor(_num(world && world.day, 0)); }
function _seed(world) { return (world && world.generationParams && world.generationParams.seed) || 1; }
function _year() {
    const c = DataLoader.get ? DataLoader.get('townsfolk') : null;
    return Math.max(1, _num(c && c.daysPerYear, 120));
}

/** A mulberry stream hashed from the world seed and a key. */
function _rng(world, key) {
    let a = (Utils.hashStr(`${_seed(world)}|gentry|${key}`) >>> 0) || 1;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

Object.assign(Characters, {
    /** The rare cases a court had to invent someone (newest last): [{ day, kingdomId, why }]. */
    invented: [],

    /** A seeded stream for a court's own draws (never the shared one). */
    gentryRng(world, key) { return _rng(world, key); },

    /** A townsperson's age today. */
    _folkAge(p, day) { return Math.floor((day - _num(p && p.born, day)) / _year()); },

    /** The rosters of a realm's towns (capital first, then by size): [{ s, folk }]. */
    _rosters(world, kingdomId = undefined) {
        if (!world || typeof world.getSettlementViews !== 'function') return [];
        const out = [];
        for (const s of world.getSettlementViews()) {
            if (!s || !s.folk || !Array.isArray(s.folk.people)) continue;
            if (kingdomId !== undefined && String(s.kingdom) !== String(kingdomId)) continue;
            out.push({ s, folk: s.folk });
        }
        return out.sort((a, b) => (b.s.type === 'capital') - (a.s.type === 'capital') || _num(b.s.population) - _num(a.s.population)
            || a.s.q - b.s.q || a.s.r - b.s.r);
    },

    /** Is this royal free to leave their court (not ruling, not the heir, not wed or promised)? */
    _freeRoyal(home, c) {
        const d = home && home.characterData;
        if (!d || !c || c.isAlive === false || c.isPlayer || c === d.ruler || c === d.spouse) return false;
        if (c.isRuler || c.spouseId || c.betrothedTo || c.captiveOf || c.standIn || c.cameFrom) return false;
        // The eldest living child of the ruler is the heir: they stay
        const kids = (d.children || []).filter(k => k && k.isAlive !== false && d.ruler && k.parentId === d.ruler.id);
        const heir = kids.sort((a, b) => _num(b.age) - _num(a.age))[0];
        return c !== heir;
    },

    /**
     * The real people a court could draw on, best first: [{ kind, score, char?,
     * home?, folk?, p?, s? }]. want = { purpose, gender, minAge, maxAge, near,
     * dynasty (blood first), sources: ['kin','abroad','folk','court'],
     * exclude: [char ids], unwed (no living spouse), notKin (never this
     * realm's own blood — a consort) }.
     */
    gentryCandidates(world, kingdom, want = {}) {
        if (!world || !kingdom) return [];
        const day = _day(world);
        const minAge = _num(want.minAge, 18);
        const maxAge = _num(want.maxAge, 65);
        const near = Number.isFinite(want.near) ? want.near : null;
        const sources = want.sources || ['kin', 'abroad', 'folk'];
        const exclude = new Set((want.exclude || []).filter(x => x != null).map(String));
        const okSex = g => !want.gender || g === want.gender;
        const ageGap = a => (near == null ? 0 : Math.abs(a - near));
        const out = [];
        const d = kingdom.characterData;
        sources.forEach((src, order) => {
            const base = order * 1000;
            if (src === 'kin' && d && !want.notKin) {
                for (const c of d.children || []) {
                    if (!c || c.isAlive === false || c.isPlayer || c === d.ruler || c.isRuler || c.cameFrom || exclude.has(String(c.id))) continue;
                    if (!(c.age >= minAge && c.age <= maxAge) || !okSex(c.gender) || (want.unwed && c.spouseId)) continue;
                    out.push({ kind: 'kin', char: c, home: kingdom, score: base - _num(c.age) * 0.01 + ageGap(c.age) });
                }
            } else if (src === 'abroad') {
                for (const k of world.kingdoms || []) {
                    if (!k || k === kingdom || !k.isAlive || !k.characterData) continue;
                    if ((kingdom.wars || []).includes(k.id)) continue;
                    const rel = _num(kingdom.relations && kingdom.relations[k.id]);
                    if (rel < -20) continue;
                    for (const c of k.characterData.children || []) {
                        if (!Characters._freeRoyal(k, c) || exclude.has(String(c.id))) continue;
                        if (!(c.age >= minAge && c.age <= maxAge) || !okSex(c.gender)) continue;
                        out.push({ kind: 'abroad', char: c, home: k, score: base + (100 - rel) + ageGap(c.age) * 2 });
                    }
                }
            } else if (src === 'bloodAbroad' && want.dynasty) {
                // (one of the dynasty's blood raised at another court: any but its ruler)
                for (const k of world.kingdoms || []) {
                    if (!k || k === kingdom || !k.isAlive || !k.characterData) continue;
                    const kd = k.characterData;
                    for (const c of kd.children || []) {
                        if (!c || c.isAlive === false || c.isPlayer || c === kd.ruler || c.isRuler || c.dynasty !== want.dynasty || exclude.has(String(c.id))) continue;
                        if (!(c.age >= minAge && c.age <= maxAge) || !okSex(c.gender)) continue;
                        out.push({ kind: 'abroad', char: c, home: k, score: base - _num(c.age) * 0.01 + ageGap(c.age) });
                    }
                }
            } else if (src === 'folk') {
                for (const { s, folk } of Characters._rosters(world, kingdom.id)) {
                    for (const p of folk.people) {
                        if (!p || p.died != null || p.away || p.camp || p.farCall || p.lotHome || FOLK_SKIP.has(p.role)) continue;
                        if (Number.isFinite(p.jailedUntil) && p.jailedUntil > day) continue;
                        const age = Characters._folkAge(p, day);
                        if (!(age >= minAge && age <= maxAge) || !okSex(p.gender)) continue;
                        if (want.unwed && p.spouse != null) {
                            const sp = folk.people.find(o => o && o.id === p.spouse);
                            if (sp && sp.died == null) continue;
                        }
                        const role = p.retired || p.role;
                        let rank = FOLK_RANK[role] != null ? FOLK_RANK[role] : 3;
                        if (want.dynasty && p.last === want.dynasty) rank -= 5; // (one of the blood before any noble)
                        out.push({ kind: 'folk', folk, p, s, age, score: base + rank * 100 + ageGap(age) * 2 + (p.rnpc ? 50 : 0) + (s.type === 'capital' ? 0 : 5) });
                    }
                }
            } else if (src === 'court' && d && d.advisors) {
                for (const [role, a] of Object.entries(d.advisors).sort()) {
                    if (!a || a.isAlive === false || exclude.has(String(a.id))) continue;
                    if (!(a.age >= minAge && a.age <= maxAge) || !okSex(a.gender)) continue;
                    out.push({ kind: 'court', char: a, home: kingdom, role, score: base + (100 - _num(a.loyalty, 50)) * -0.1 + ageGap(a.age) });
                }
            }
        });
        return out.sort((a, b) => a.score - b.score
            || String(a.char ? a.char.id : `${a.folk.q},${a.folk.r}#${a.p.id}`).localeCompare(String(b.char ? b.char.id : `${b.folk.q},${b.folk.r}#${b.p.id}`)));
    },

    /**
     * Bring a candidate to this court: a royal abroad leaves their court's
     * records, an advisor leaves their post, a townsperson their roster.
     * → the character record (placed nowhere yet: the caller seats them).
     */
    takeGentry(world, kingdom, cand, why = 'court') {
        if (!cand) return null;
        const day = _day(world);
        if (cand.kind === 'abroad') {
            const c = cand.char;
            const hd = cand.home.characterData;
            if (hd && Array.isArray(hd.children)) hd.children = hd.children.filter(x => x !== c);
            c.cameFrom = { kingdomId: cand.home.id, day, why };
            c.kingdomId = kingdom.id;
            return c;
        }
        if (cand.kind === 'court') {
            const d = kingdom.characterData;
            if (d && d.advisors && d.advisors[cand.role] === cand.char) d.advisors[cand.role] = null;
            delete cand.char.advisorRole;
            return cand.char;
        }
        if (cand.kind === 'kin') return cand.char;
        // A townsperson: off the roster, their coin spent in the town on the way out
        const { folk, p, s } = cand;
        const culture = folk.culture || s.culture || kingdom.culture;
        const ch = Utils.withRng(_rng(world, `${folk.q},${folk.r}#${p.id}|${why}`), () => Characters.generateCharacter({
            culture, gender: p.gender, age: Math.max(16, cand.age != null ? cand.age : Characters._folkAge(p, day)),
            dynasty: p.last, name: p.first,
        }));
        ch.kingdomId = kingdom.id;
        ch.folk = { q: folk.q, r: folk.r, pid: p.id, town: s.name || null };
        if (Array.isArray(p.traits) && p.traits.length) ch.temper = p.traits.slice(0, 2);
        if (typeof p.purse === 'number' && p.purse > 0 && s.economy && Number.isFinite(s.economy.gold) && !s.inKind) {
            s.economy.gold = Math.round((s.economy.gold + p.purse) * 100) / 100;
            p.purse = 0;
        }
        const to = `the court of ${Names.realm(kingdom.name)}`;
        p.away = { d: day || 1, to, court: kingdom.id, charId: ch.id };
        if (Array.isArray(p.log)) p.log.push({ d: day || 1, k: 'left', x: to });
        delete folk._index;
        return ch;
    },

    /** Find and take the best real person for `want` → the character, or null when there is no one. */
    gentry(world, kingdom, want = {}) {
        const cand = Characters.gentryCandidates(world, kingdom, want)[0];
        return cand ? Characters.takeGentry(world, kingdom, cand, want.purpose || 'court') : null;
    },

    /**
     * The last resort: no one at all to draw on. Invents the character (on a
     * seeded stream) and logs the case. → the character
     */
    inventGentry(world, kingdom, opts = {}, why = 'court') {
        const day = _day(world);
        const ch = Utils.withRng(_rng(world, `invent|${kingdom && kingdom.id}|${day}|${why}|${Utils.getIdCounter()}`),
            () => Characters.generateCharacter({ culture: (kingdom && kingdom.culture) || 'Imperial', ...opts }));
        if (kingdom) ch.kingdomId = kingdom.id;
        ch.invented = why;
        Characters.invented.push({ day, kingdomId: kingdom ? kingdom.id : null, why });
        if (Characters.invented.length > INVENTED_CAP) Characters.invented.shift();
        if (typeof process === 'undefined' || !process.env || !process.env.VITEST) {
            console.warn(`[gentry] no one real to draw on for ${why} in ${kingdom ? kingdom.name : 'a realm'}; invented ${Characters.getFullName(ch)}`);
        }
        return ch;
    },

    /** The townsperson behind a character from a roster: { folk, p, s } or null. */
    folkOf(world, ch) {
        const f = ch && ch.folk;
        if (!f || !world || typeof world.getTile !== 'function') return null;
        const t = world.getTile(f.q, f.r);
        const folk = t && t.settlement && t.settlement.folk;
        const p = folk && Array.isArray(folk.people) ? folk.people.find(o => o && o.id === f.pid) : null;
        return p ? { folk, p, s: t.settlement } : null;
    },

    /** A character from a roster has died: their town's record says so. */
    folkDied(world, ch, cause = 'died at court') {
        const got = Characters.folkOf(world, ch);
        if (!got || got.p.died != null) return;
        got.p.died = _day(world) || 1;
        got.p.cause = cause;
    },

    /**
     * One who leaves a court goes somewhere: a townsperson home to their
     * roster; one of no town onto the roster of a town of their realm (else
     * any town keeping one), as a noble newly come; else to another court's
     * records as a guest of its royal house (never anywhere if the world has
     * no towns and no courts: logged). → where they went (a name) or null
     */
    sendAway(world, kingdom, ch, why = 'left court') {
        if (!ch || ch.isAlive === false) return null;
        const day = _day(world) || 1;
        const home = Characters.folkOf(world, ch);
        if (home) {
            home.p.away = null;
            if (Array.isArray(home.p.log)) home.p.log.push({ d: day, k: 'arrived', x: `the court of ${Names.realm(kingdom ? kingdom.name : 'a realm')}` });
            delete home.folk._index;
            delete ch.folk;
            ch.leftCourt = { day, to: home.s.name, why };
            return home.s.name;
        }
        const rosters = Characters._rosters(world, kingdom ? kingdom.id : undefined);
        const at = rosters[0] || Characters._rosters(world)[0];
        if (at) {
            const folk = at.folk;
            const p = {
                id: _num(folk.n, folk.people.length), first: ch.firstName, last: ch.dynasty, gender: ch.gender,
                born: day - Math.max(16, _num(ch.age, 30)) * _year(), died: null, cause: null, role: 'noble',
                traits: [], spouse: null, parents: [], kids: [], away: null,
                log: [{ d: day, k: 'arrived', x: `the court of ${Names.realm(kingdom ? kingdom.name : 'a realm')}` }],
                from: { q: null, r: null, id: null, town: kingdom ? Names.realm(kingdom.name) : null },
            };
            folk.n = p.id + 1;
            folk.people.push(p);
            delete folk._index;
            ch.leftCourt = { day, to: at.s.name, why, q: folk.q, r: folk.r, pid: p.id };
            return at.s.name;
        }
        const other = (world && world.kingdoms || []).filter(k => k && k !== kingdom && k.isAlive && k.characterData)
            .sort((a, b) => _num(kingdom && kingdom.relations && kingdom.relations[b.id]) - _num(kingdom && kingdom.relations && kingdom.relations[a.id]) || String(a.id).localeCompare(String(b.id)))[0];
        if (other) {
            ch.kingdomId = other.id;
            ch.cameFrom = { kingdomId: kingdom ? kingdom.id : null, day, why };
            delete ch.advisorRole;
            (other.characterData.children || (other.characterData.children = [])).push(ch);
            return Names.realm(other.name);
        }
        Characters.invented.push({ day, kingdomId: kingdom ? kingdom.id : null, why: `nowhere to go: ${why}` });
        return null;
    },

    /**
     * A new advisor for a post, from real people: the realm's townsfolk (a
     * noble, a merchant, a priest…), then a younger royal of a court abroad
     * taking service; invented only when there is no one. → the advisor
     */
    gentryAdvisor(world, kingdom, roleId, exclude = []) {
        const d = kingdom.characterData;
        const taken = d && d.advisors ? Object.values(d.advisors).filter(Boolean).map(a => a.id) : [];
        let a = Characters.gentry(world, kingdom, {
            purpose: `advisor:${roleId}`, minAge: 22, maxAge: 62, sources: ['folk', 'abroad'], exclude: [...exclude, ...taken],
        });
        if (!a) a = Characters.inventGentry(world, kingdom, { age: 25 + Math.floor(_rng(world, `advAge|${kingdom.id}|${roleId}|${_day(world)}`)() * 30) }, `advisor:${roleId}`);
        const rng = _rng(world, `adv|${kingdom.id}|${roleId}|${a.id}`);
        a.advisorRole = roleId;
        a.kingdomId = kingdom.id;
        a.loyalty = 50 + Math.floor(rng() * 31);
        const roleDef = Characters.ADVISOR_ROLES[roleId];
        if (roleDef && a.skills) a.skills[roleDef.primarySkill] = Math.min(20, _num(a.skills[roleDef.primarySkill]) + 3 + Math.floor(rng() * 6));
        return a;
    },
});
