// ============================================
// KINGDOM — Kingdom data and management
// ============================================

import { Utils } from '../core/utils.js';
import { Hex } from '../core/hex.js';
import { TownSiting } from './townSiting.js';
import { RealmMuster } from './realmMuster.js';

export const Kingdom = {
    // Default starting kingdoms
    DEFAULTS: [
        {
            id: 'valdoria',
            name: 'Kingdom of Valdoria',
            ruler: 'King Aldric the Wise',
            color: '#e74c3c',
            colorLight: 'rgba(231, 76, 60, 0.2)',
            culture: 'Imperial',
            description: 'A proud and ancient kingdom known for its disciplined armies and grand cities.',
            preferredTerrain: ['plains', 'grassland', 'hills'],
            traits: ['militaristic', 'orderly'],
        },
        {
            id: 'sylvaris',
            name: 'Kingdom of Sylvaris',
            ruler: 'Queen Elara the Green',
            color: '#27ae60',
            colorLight: 'rgba(39, 174, 96, 0.2)',
            culture: 'Woodland',
            description: 'Forest dwellers who live in harmony with nature, masters of archery and herbal lore.',
            preferredTerrain: ['woodland', 'seasonal_forest', 'temperate_rainforest', 'grassland'],
            placementTerrain: ['grassland'],
            traits: ['peaceful', 'nature-loving'],
        },
        {
            id: 'kharzun',
            name: 'Khanate of Kharzun',
            ruler: 'Khan Borga Ironhand',
            color: '#f39c12',
            colorLight: 'rgba(243, 156, 18, 0.2)',
            culture: 'Nomadic',
            description: 'Fierce horse riders of the steppes, united under a mighty Khan.',
            preferredTerrain: ['plains', 'savanna', 'desert'],
            traits: ['aggressive', 'mobile'],
        },
        {
            id: 'azurath',
            name: 'Theocracy of Azurath',
            ruler: 'High Priest Solon',
            color: '#8e44ad',
            colorLight: 'rgba(142, 68, 173, 0.2)',
            culture: 'Religious',
            description: 'A nation governed by faith, where priests hold more power than warriors.',
            preferredTerrain: ['desert', 'hills', 'plains'],
            traits: ['religious', 'scholarly'],
        },
        {
            id: 'merathis',
            name: 'Republic of Merathis',
            ruler: 'Consul Lyanna of Tidewatch',
            color: '#2980b9',
            colorLight: 'rgba(41, 128, 185, 0.2)',
            culture: 'Maritime',
            description: 'Expert sailors and traders who dominate the coastal trade routes.',
            preferredTerrain: ['coast', 'beach', 'grassland'],
            traits: ['mercantile', 'naval'],
        }
    ],

    /**
     * Create a kingdom instance from a default template
     */
    create(template) {
        return {
            ...template,
            territory: [],       // Array of {q, r} tiles owned
            capital: null,       // {q, r} position of capital
            cities: [],          // Array of city objects
            population: 0,
            military: 0,
            treasury: Utils.randInt(500, 2000),
            relations: {},       // kingdom_id -> relation value (-100 to 100)
            isAlive: true,
            foundedDay: 1,
            wars: [],
            allies: [],
            royalBank: {        // Each kingdom has its own royal bank
                treasury: Utils.randInt(5000, 15000),
                interestRates: {
                    small: 0.10,
                    medium: 0.15,
                    large: 0.20
                }
            },
        };
    },

    /**
     * Terrain ids that score a capital site at world generation.
     * `placementTerrain` freezes the ids the old (partly misspelt)
     * preferredTerrain lists actually matched, so seeded worlds generate
     * exactly as before; the corrected preferredTerrain drives runtime
     * behaviour (expansion, home-ground battles).
     */
    placementTerrain(kingdom) {
        return kingdom.placementTerrain || kingdom.preferredTerrain || [];
    },

    /** Does this kingdom favour this terrain (runtime: expansion, battles)? */
    prefersTerrain(kingdom, terrainId) {
        return !!terrainId && Array.isArray(kingdom && kingdom.preferredTerrain) && kingdom.preferredTerrain.includes(terrainId);
    },

    /**
     * Place kingdoms on the map — find suitable capital locations.
     * `opts.terrainGen` >= 16: a capital weighs the site score
     * (world/townSiting.js) — rivers, river mouths, lake shores, good land —
     * and its first towns take the best sites of its land. Older worlds keep
     * the old scoring, draw for draw.
     */
    placeKingdoms(kingdoms, tiles, mapWidth, mapHeight, opts = {}) {
        const placedCapitals = [];
        const sited = TownSiting.applies(opts.terrainGen);
        const site = sited ? TownSiting.map(tiles, mapWidth, mapHeight) : null;
        const CW = sited ? (TownSiting.cfg().capital || {}) : null;
        const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
        const idealMinDistance = Math.floor(mapWidth / 4); // Ideal spacing

        for (const kingdom of kingdoms) {
            let bestTile = null;
            let bestScore = -Infinity;

            // Try with decreasing minimum distance until placement succeeds
            // This allows multiple kingdoms on the same continent when there aren't enough
            let minCapitalDistance = idealMinDistance;
            const minAllowedDistance = Math.max(4, Math.floor(mapWidth / 10)); // absolute floor — at least 4 tiles apart

            while (minCapitalDistance >= minAllowedDistance) {
                let attempts = 0;
                const maxAttempts = 1000;

                while (attempts < maxAttempts) {
                    attempts++;
                    const q = Utils.randInt(0, mapWidth - 1);
                    const r = Utils.randInt(Math.floor(mapHeight * 0.15), Math.floor(mapHeight * 0.85)); // avoid poles

                    const tile = tiles[r][q];

                    // Must be passable land
                    if (!tile.terrain.passable) continue;
                    if (tile.terrain.id === 'coast' || tile.terrain.id === 'beach') continue;
                    // (no capital in a marsh, terrainGen 16, unless the realm is a marsh folk's)
                    if (tile.terrain.id === 'swamp' && !Kingdom.placementTerrain(kingdom).includes('swamp')) continue;

                    // Preferred terrain bonus
                    const terrainBonus = Kingdom.placementTerrain(kingdom).includes(tile.terrain.id) ? (sited ? num(CW.cultureBonus, 10) : 50) : 0;

                    // Distance from other capitals
                    let tooClose = false;
                    let distScore = 0;
                    for (const cap of placedCapitals) {
                        const dist = Hex.wrappingDistance(q, r, cap.q, cap.r, mapWidth);
                        if (dist < minCapitalDistance) {
                            tooClose = true;
                            break;
                        }
                        distScore += dist;
                    }
                    if (tooClose) continue;

                    // Score: prefer terrain match + distance from others + some randomness
                    // (since terrainGen 16: + where a town would really grow)
                    const score = sited
                        ? num(CW.siteWeight, 8) * site.score(q, r, 'capital') + terrainBonus + distScore * num(CW.distWeight, 0.35) + Utils.randFloat(0, num(CW.jitter, 12))
                        : terrainBonus + distScore * 0.5 + Utils.randFloat(0, 20);
                    if (score > bestScore) {
                        bestScore = score;
                        bestTile = { q, r };
                    }
                }

                // Since terrainGen 16: settle on the best site near the chosen spot (the
                // river mouth beside it, the confluence down the valley), no RNG drawn
                if (bestTile && sited) bestTile = Kingdom._refineCapital(bestTile, tiles, mapWidth, mapHeight, site, placedCapitals, minCapitalDistance, num(CW.refine, 3));

                // If we found a valid position, stop reducing distance
                if (bestTile) break;

                // Reduce minimum distance and retry
                minCapitalDistance = Math.floor(minCapitalDistance * 0.6);
            }

            if (!bestTile) {
                // Last resort: find any passable land tile not already a capital
                console.warn(`Kingdom ${kingdom.name}: couldn't place with distance constraints, using fallback`);
                for (let attempt = 0; attempt < 2000; attempt++) {
                    const q = Utils.randInt(0, mapWidth - 1);
                    const r = Utils.randInt(Math.floor(mapHeight * 0.15), Math.floor(mapHeight * 0.85));
                    const tile = tiles[r][q];
                    if (!tile.terrain.passable) continue;
                    if (tile.terrain.id === 'coast' || tile.terrain.id === 'beach') continue;
                    // Just make sure we're not directly on top of another capital
                    let onCapital = false;
                    for (const cap of placedCapitals) {
                        if (cap.q === q && cap.r === r) { onCapital = true; break; }
                    }
                    if (onCapital) continue;
                    bestTile = { q, r };
                    break;
                }
            }

            if (bestTile) {
                placedCapitals.push(bestTile);
                Kingdom.foundAt(kingdom, bestTile, tiles, mapWidth, mapHeight, sited ? { terrainGen: opts.terrainGen } : {});
            }
        }
    },

    /**
     * The best capital site within `radius` of `from` (terrainGen 16+): the
     * highest site score among open inland hexes that keep the capitals'
     * spacing; `from` itself when nothing near beats it. Draws no RNG.
     */
    _refineCapital(from, tiles, mapWidth, mapHeight, site, placedCapitals, minDist, radius) {
        let best = from;
        let bestScore = site.score(from.q, from.r, 'capital');
        for (const h of Hex.hexesInRange(from.q, from.r, Math.max(0, Math.floor(radius)))) {
            const q = Hex.wrapQ(h.q, mapWidth);
            const r = h.r;
            if (r < Math.floor(mapHeight * 0.15) || r > Math.floor(mapHeight * 0.85)) continue;
            const tile = tiles[r][q];
            if (!tile.terrain.passable || tile.terrain.id === 'coast' || tile.terrain.id === 'beach') continue;
            const s = site.score(q, r, 'capital');
            if (!(s > bestScore)) continue;
            if (placedCapitals.some(c => Hex.wrappingDistance(q, r, c.q, c.r, mapWidth) < minDist)) continue;
            best = { q, r };
            bestScore = s;
        }
        return best;
    },

    /**
     * Seat a kingdom at `site`: its capital, its lands and its first towns.
     * `opts.territory` ({q, r} list) gives it those lands instead of the
     * usual 3-5 hex claim; `opts.towns: false` skips the 1-2 random towns
     * (a hand-made map that placed its own). With no opts the RNG draws are
     * exactly those placeKingdoms always made, so seeded worlds don't change.
     * `opts.terrainGen` >= 16: the towns take the best sites (placeTown).
     */
    foundAt(kingdom, site, tiles, mapWidth, mapHeight, opts = {}) {
        kingdom.capital = { q: site.q, r: site.r };

        const claim = (wq, wr) => {
            if (wr < 0 || wr >= mapHeight) return;
            const tile = tiles[wr][wq];
            if (tile.terrain.passable && !tile.kingdom) {
                tile.kingdom = kingdom.id;
                kingdom.territory.push({ q: wq, r: wr });
            }
        };
        if (Array.isArray(opts.territory) && opts.territory.length) {
            claim(site.q, site.r);
            for (const hex of opts.territory) claim(Hex.wrapQ(hex.q, mapWidth), hex.r);
        } else {
            // Claim territory around capital
            const initialRadius = Utils.randInt(3, 5);
            for (const hex of Hex.hexesInRange(site.q, site.r, initialRadius)) {
                claim(Hex.wrapQ(hex.q, mapWidth), hex.r);
            }
        }

        // Set capital tile
        tiles[site.r][site.q].settlement = {
            type: 'capital',
            name: opts.capitalName || Kingdom.generateCityName(kingdom.culture),
            population: Utils.randInt(5000, 15000),
            level: 3,
            kingdom: kingdom.id,
            founded: Utils.randInt(300, 500),
        };

        if (opts.towns !== false) {
            // Place 1-2 towns nearby
            const numTowns = Utils.randInt(1, 2);
            for (let i = 0; i < numTowns; i++) {
                Kingdom.placeTown(kingdom, tiles, mapWidth, mapHeight, { terrainGen: opts.terrainGen });
            }
        }

        // Initialize population and military from settlements
        Kingdom.initializeKingdomStats(kingdom, tiles, mapWidth, mapHeight);
    },

    /**
     * Initialize kingdom population & military from its settlements
     * Called at world generation so kingdoms don't start with 0 troops
     */
    initializeKingdomStats(kingdom, tiles, mapWidth, mapHeight) {
        let totalPop = 0;
        const towns = [];
        for (let r = 0; r < mapHeight; r++) {
            for (let q = 0; q < mapWidth; q++) {
                const tile = tiles[r][q];
                if (tile.settlement && tile.kingdom === kingdom.id) {
                    totalPop += tile.settlement.population;
                    towns.push(tile.settlement);
                }
            }
        }

        // Military: 5-8% of population — kingdoms maintain standing armies.
        // The men come out of the realm's towns (world/realmMuster.js, never
        // below a town's floor); men it already has (a host's guard) stay.
        const militaryPercent = Utils.randFloat(0.05, 0.08);
        const have = Math.max(0, Math.floor(Number(kingdom.military) || 0));
        const want = Math.floor(totalPop * militaryPercent);
        const drawn = want > have ? RealmMuster.drawFrom(towns, want - have).men : 0;
        kingdom.military = have + drawn;
        kingdom.population = Math.max(0, totalPop - drawn);
    },

    /**
     * Men of the realm's army serving away from it — drawn out of
     * kingdom.military into a lord's or the crown's household guard
     * (player/realmEscort.js) — are its soldiers still: the realm supports
     * `militaryCap` men wherever they serve, so its recruiters fill the ranks
     * only to the cap less these. Booked by whoever holds them as
     * kingdom.menAway = { key: { n, day } }; a booking not renewed since the
     * day before is stale (the guard ended, its holder died) and counts
     * nothing. Draws no RNG.
     */
    menAway(kingdom, day) {
        const a = kingdom && kingdom.menAway;
        if (!a || typeof a !== 'object') return 0;
        let n = 0;
        for (const v of Object.values(a)) {
            if (!v || !(Number(v.n) > 0)) continue;
            if (Number.isFinite(day) && Number.isFinite(v.day) && day - v.day > 1) continue;
            n += Number(v.n);
        }
        return n;
    },

    /** Book (or with n 0 clear) `n` men of the realm away under `key` on `day`. */
    setMenAway(kingdom, key, n, day) {
        if (!kingdom) return;
        if (!(Number(n) > 0)) {
            if (kingdom.menAway) delete kingdom.menAway[key];
            return;
        }
        if (!kingdom.menAway || typeof kingdom.menAway !== 'object') kingdom.menAway = {};
        kingdom.menAway[key] = { n: Math.floor(Number(n)), day: Number(day) || 0 };
    },

    /**
     * Book every realm's men out in the field under one `key` (a system's
     * hosts: war hosts, relief hosts, pursuits, wardens): totals = { kingdomId:
     * men }, read live off the hosts each day, so the dead never come back;
     * a realm with none out under the key has its booking cleared. Draws no RNG.
     */
    bookHosts(world, key, totals, day) {
        if (!world || !Array.isArray(world.kingdoms)) return;
        for (const k of world.kingdoms) {
            if (!k) continue;
            const n = totals ? Number(totals[k.id]) || 0 : 0;
            if (n > 0 || (k.menAway && k.menAway[key])) Kingdom.setMenAway(k, key, n, day);
        }
    },

    /**
     * Raise up to `amount` new troops, respecting `kingdom.militaryCap` (what
     * the realm can support, set daily by KingdomAI.updateMilitary). With no
     * cap computed yet, all of them join. Never shrinks an over-cap army —
     * KingdomAI demobilises the excess over time.
     * With `world`, the recruits come out of the realm's towns' people
     * (world/realmMuster.js: weighted by what each can spare, never below its
     * floor) — no more than they can give. Without one (old callers), the men
     * are taken as given (a company changing sides, the caller's own men).
     * @returns {number} troops actually added
     */
    recruitTroops(kingdom, amount, world = null) {
        if (!kingdom || !(amount > 0)) return 0;
        const cur = kingdom.military || 0;
        let added = Math.floor(amount);
        if (typeof kingdom.militaryCap === 'number') {
            added = Math.max(0, Math.min(added, kingdom.militaryCap - cur));
        }
        if (world && added > 0) added = RealmMuster.draw(kingdom, world, added).men;
        kingdom.military = cur + added;
        return added;
    },

    /**
     * Send `men` of the realm's army home to its towns (demobilised, a host
     * disbanded): kingdom.military falls, the towns' people rise. → men sent
     */
    demobilise(kingdom, world, men) {
        if (!kingdom) return 0;
        const n = Math.max(0, Math.min(Math.floor(men), Math.floor(kingdom.military || 0)));
        if (!n) return 0;
        kingdom.military = (kingdom.military || 0) - n;
        if (world) RealmMuster.release(kingdom, world, n);
        return n;
    },

    /**
     * Place a town in kingdom territory: a random open hex, or since
     * terrainGen 16 (`opts.terrainGen`) the best scored one (+ a little luck).
     */
    placeTown(kingdom, tiles, mapWidth, mapHeight, opts = {}) {
        // Collect all existing settlements to check distance against
        const existingSettlements = [];
        for (let r = 0; r < mapHeight; r++) {
            for (let q = 0; q < mapWidth; q++) {
                if (tiles[r][q].settlement) {
                    existingSettlements.push({ q, r });
                }
            }
        }

        const territory = kingdom.territory.filter(t => {
            const tile = tiles[t.r][t.q];
            if (!tile.terrain.passable || tile.settlement ||
                tile.terrain.id === 'coast' || tile.terrain.id === 'beach' || tile.terrain.id === 'swamp') {
                return false;
            }

            // Check distance to all other settlements
            const minTownDist = 3;
            for (const ancient of existingSettlements) {
                if (Hex.wrappingDistance(t.q, t.r, ancient.q, ancient.r, mapWidth) < minTownDist) {
                    return false;
                }
            }

            return true;
        });

        if (territory.length === 0) return;

        let loc;
        if (TownSiting.applies(opts.terrainGen)) {
            const site = TownSiting.map(tiles, mapWidth, mapHeight);
            const jitter = Number(TownSiting.cfg().town && TownSiting.cfg().town.jitter);
            let best = -Infinity;
            for (const t of territory) {
                const v = site.score(t.q, t.r, 'town') + Utils.randFloat(0, Number.isFinite(jitter) ? jitter : 3);
                if (v > best) { best = v; loc = t; }
            }
        } else {
            loc = Utils.randPick(territory);
        }
        tiles[loc.r][loc.q].settlement = {
            type: 'town',
            name: Kingdom.generateCityName(kingdom.culture),
            population: Utils.randInt(500, 3000),
            level: 1,
            kingdom: kingdom.id,
            founded: Utils.randInt(500, 840),
        };
    },


    /**
     * Generate a city name based on culture
     * Uses data from Kingdom._cityNames (loaded from kingdoms.json)
     */
    generateCityName(culture, world = null) {
        const names = Kingdom._cityNames || {};
        const cultureNames = names[culture] || names.Imperial || ['Settlement'];
        // Exactly one RNG draw whatever happens next: a reroll for a taken name
        // is a hash, so the seeded stream (and every golden) is unchanged.
        const picked = Utils.randPick(cultureNames);
        if (!world || !world.tiles) return picked;
        return Kingdom.uniqueCityName(picked, culture, Kingdom.settlementNames(world));
    },

    /** Every settlement name on the map (a Set). */
    settlementNames(world) {
        const taken = new Set();
        for (const row of world.tiles || []) {
            for (const t of row) if (t && t.settlement && t.settlement.name) taken.add(t.settlement.name);
        }
        return taken;
    },

    /**
     * `name` if nobody uses it yet, otherwise a free one — chosen by a hash of
     * the name and how many are taken (no RNG): an unused name of the same
     * culture, then any culture, then an affixed variant ('New Soulkeep').
     */
    uniqueCityName(name, culture, taken) {
        if (!taken.has(name)) return name;
        const all = Kingdom._cityNames || {};
        const h = Math.abs(Utils.hashStr(`${name}|${taken.size}`));
        const pickFree = list => {
            const free = list.filter(n => !taken.has(n));
            return free.length ? free[h % free.length] : null;
        };
        const own = pickFree(all[culture] || []);
        if (own) return own;
        const any = pickFree([].concat(...Object.keys(all).sort().map(k => all[k])));
        if (any) return any;
        const affixes = ['New', 'Old', 'Upper', 'Lower', 'Great', 'Little', 'East', 'West', 'North', 'South'];
        for (let i = 0; i < affixes.length; i++) {
            const n = `${affixes[(h + i) % affixes.length]} ${name}`;
            if (!taken.has(n)) return n;
        }
        for (let k = 2; ; k++) if (!taken.has(`${name} ${k}`)) return `${name} ${k}`;
    },

    /**
     * Rename duplicate settlements in place, in map order (the first keeps its
     * name). Runs once after world generation; draws no RNG.
     */
    dedupeSettlementNames(world) {
        // `taken` starts with every name on the map, so a new name never
        // collides with a settlement further along.
        const taken = Kingdom.settlementNames(world);
        const seen = new Set();
        const cultureOf = s => {
            const k = s.kingdom != null && (world.kingdoms || []).find(x => x.id === s.kingdom);
            return (k && k.culture) || 'Imperial';
        };
        let renamed = 0;
        for (const row of world.tiles || []) {
            for (const t of row) {
                const s = t && t.settlement;
                if (!s || !s.name) continue;
                if (seen.has(s.name)) {
                    s.name = Kingdom.uniqueCityName(s.name, cultureOf(s), taken);
                    taken.add(s.name);
                    renamed++;
                }
                seen.add(s.name);
            }
        }
        return renamed;
    },

    /**
     * Generate a ruler name based on culture
     * Uses data from Kingdom._rulerTitles, _rulerNames, _epithets (loaded from kingdoms.json)
     */
    generateRulerName(culture) {
        const titles = Kingdom._rulerTitles || {};
        const names = Kingdom._rulerNames || {};
        const epithets = Kingdom._epithets || ['the Great'];

        const cultureTitles = titles[culture] || titles.Imperial || ['Ruler'];
        const pool = names[culture] || names.Imperial || ['Unknown'];
        // The name first (its pool says the gender), then a title that fits it — never "King Helena".
        // (three draws, as ever: the dice that follow fall as they did)
        const tg = (t) => Kingdom.titleGender(t);
        const male = Array.isArray(pool) ? pool : (pool.male || []);
        const female = Array.isArray(pool) ? [] : (pool.female || []);
        const all = [...male, ...female];
        const name = Utils.randPick(all.length ? all : ['Unknown']);
        const gender = female.includes(name) && !male.includes(name) ? 'female' : (Array.isArray(pool) ? null : 'male');
        const fits = gender ? cultureTitles.filter(t => !tg(t) || tg(t) === gender) : cultureTitles;
        const title = Utils.randPick(fits.length ? fits : cultureTitles);
        const epithet = Utils.randPick(epithets);

        return `${title} ${name} ${epithet}`;
    },

    /** 'male' | 'female' for a ruler title that belongs to one (kingdoms.json rulerTitleGender), else null. */
    titleGender(title) {
        const map = Kingdom._rulerTitleGender || { King: 'male', Queen: 'female', Emperor: 'male', Empress: 'female' };
        const g = map[String(title || '').trim()];
        return g === 'male' || g === 'female' ? g : null;
    },

    /** kingdoms.json realmStyles (with a built-in minimum for bare test data). */
    _styles() {
        const s = Kingdom._realmStyles || {};
        return {
            types: s.types || { Kingdom: { male: 'King', female: 'Queen', of: 'land' }, Khanate: { male: 'Khan', female: 'Khatun', of: 'realm' } },
            cultures: s.cultures || { Nomadic: { male: 'Khan', female: 'Khatun' } },
            fallback: s.fallback || { male: 'King', female: 'Queen' },
        };
    },

    /**
     * Read a realm's name: its type and its proper name. 'Khanate of Kharzun'
     * and 'The Kharzun Khanate' → { type: 'Khanate', proper: 'Kharzun' };
     * 'Westmarch' → { type: null, proper: 'Westmarch' }.
     */
    parseRealmName(name) {
        const raw = String(name || '').trim().replace(/\s+/g, ' ');
        const types = Object.keys(Kingdom._styles().types).sort((a, b) => b.length - a.length);
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        for (const t of types) {
            const pre = new RegExp(`^(?:the )?${esc(t)} of (?:the )?(.+)$`, 'i').exec(raw);
            if (pre) return { type: t, proper: pre[1] };
            const post = new RegExp(`^(?:the )?(.+?) ${esc(t)}$`, 'i').exec(raw);
            if (post) return { type: t, proper: post[1] };
        }
        return { type: null, proper: raw.replace(/^the /i, '') || raw };
    },

    /**
     * How the ruler of `kingdom` is styled, for `gender`: the realm type's
     * title (or the culture's), and what they rule.
     * 'Kingdom of Valdoria' → { title: 'King', realm: 'Valdoria', full: 'King of Valdoria' };
     * 'Khanate of Kharzun', female → { title: 'Khatun', realm: 'the Kharzun Khanate',
     * full: 'Khatun of the Kharzun Khanate' }.
     */
    rulerStyle(kingdom, gender = 'male') {
        const S = Kingdom._styles();
        const g = gender === 'female' ? 'female' : 'male';
        const { type, proper } = Kingdom.parseRealmName(kingdom && kingdom.name);
        const def = type ? S.types[type] || {} : {};
        const culture = (kingdom && S.cultures[kingdom.culture]) || {};
        const title = def[g] || culture[g] || S.fallback[g] || (g === 'female' ? 'Queen' : 'King');
        let realm;
        if (!type) realm = /^the /i.test(String(kingdom && kingdom.name || '')) ? `the ${proper}` : proper;
        else realm = def.of === 'realm' ? `the ${proper} ${type}` : proper;
        return { title, realm, full: `${title} of ${realm}` };
    },

    /**
     * Initialize diplomatic relations between kingdoms
     */
    initRelations(kingdoms) {
        for (const k1 of kingdoms) {
            for (const k2 of kingdoms) {
                if (k1.id === k2.id) continue;
                // -30 to 30 starting relation
                k1.relations[k2.id] = Utils.randInt(-30, 30);
            }
        }
    }
};
