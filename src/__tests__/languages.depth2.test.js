/**
 * Language depth, the leftovers: maps written in a tongue (read only to the
 * share of the script you hold; a scribe reads the rest aloud for a fee paid
 * to a real townsperson), street talk by kind of words (dialect, the market
 * pidgin, a guard's talk military), the interregnum's world tick moving the
 * tongues of the towns, and the spoken tongue at the town school.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';

let Cultures, Languages, LanguageDepth, Cartography, TownSchool, Afterlife, newGame;

beforeAll(async () => {
    globalThis.HTMLImageElement = globalThis.HTMLImageElement || class {};
    globalThis.Image = class extends globalThis.HTMLImageElement {
        set src(v) { this._src = v; setTimeout(() => this.onload && this.onload(), 0); }
        get src() { return this._src; }
    };
    const h = await import('./playtest/harness.js');
    await h.loadData();
    newGame = h.newGame;
    ({ Cultures } = await import('../world/cultures.js'));
    ({ Languages } = await import('../systems/languages.js'));
    ({ LanguageDepth } = await import('../systems/languageDepth.js'));
    ({ Cartography } = await import('../systems/cartography.js'));
    ({ TownSchool } = await import('../systems/townSchool.js'));
    ({ Afterlife } = await import('../player/afterlife.js'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
}, 120000);

const SEED = 4242;
const fresh = () => newGame(SEED, { terrainGen: 3 });

/** A settlement of another tongue (not kin) than the player's: { s (live), lang, v } */
function foreign(world, player, pred = () => true) {
    for (const v of world.getSettlementViews()) {
        const lang = Languages.settlementLanguage(world, v);
        if (lang && Cultures.understands(player.languages, lang) < 20 && pred(v)) return { s: world.getTile(v.q, v.r).settlement, lang, v };
    }
    return null;
}
const goTo = (player, v) => { player.q = v.q; player.r = v.r; };

function chart(world, player, lang, over = {}) {
    return {
        id: 'm1', type: 'regional', name: 'Chart of the Marches', quality: 'basic', accuracy: 1, centerQ: player.q, centerR: player.r, radius: 6,
        createdDay: 1, createdBy: 'A Foreign Cartographer', value: 60, deliberateErrors: [], tiles: [], lang, ...over,
    };
}
const unexplore = (world, q, r, rad) => {
    for (let dq = -rad - 2; dq <= rad + 2; dq++) for (let dr = -rad - 2; dr <= rad + 2; dr++) {
        const t = world.getTile(q + dq, r + dr);
        if (t) t.explored = false;
    }
};

describe('maps written in a tongue', () => {
    it('you read only the share of the script you hold; your own tongue, your own hand and a scribed map in full', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        const lang = f.lang;
        expect(LanguageDepth.mapShare(player, chart(world, player, player.nativeLanguage))).toBe(1);
        expect(LanguageDepth.mapShare(player, chart(world, player, null))).toBe(1);
        expect(LanguageDepth.mapShare(player, chart(world, player, lang, { createdBy: player.name }))).toBe(1);
        // no script: only the drawing itself (the pictureShare)
        const none = LanguageDepth.mapShare(player, chart(world, player, lang));
        expect(none).toBeGreaterThan(0);
        expect(none).toBeLessThan(0.2);
        // half the script: about half the marks
        LanguageDepth.state(player).script[lang] = 45;
        const half = LanguageDepth.mapShare(player, chart(world, player, lang));
        expect(half).toBeGreaterThan(none);
        expect(half).toBeLessThan(1);
        LanguageDepth.state(player).script[lang] = 95;
        expect(LanguageDepth.mapShare(player, chart(world, player, lang))).toBe(1);
        LanguageDepth.state(player).script[lang] = 0;
        expect(LanguageDepth.mapShare(player, chart(world, player, lang, { scribed: true }))).toBe(1);
    });

    it('a partly read map reveals only some of its hexes, and a hardly read one hides its labels', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.v);
        const rad = 6;
        const all = Cartography.applyMap(player, chart(world, player, f.lang, { scribed: true }), world);
        unexplore(world, player.q, player.r, rad);
        LanguageDepth.state(player).script[f.lang] = 40;
        const some = Cartography.applyMap(player, chart(world, player, f.lang), world);
        unexplore(world, player.q, player.r, rad);
        LanguageDepth.state(player).script[f.lang] = 0;
        const few = Cartography.applyMap(player, chart(world, player, f.lang), world);
        expect(all.tilesRevealed).toBeGreaterThan(50);
        expect(some.tilesRevealed).toBeLessThan(all.tilesRevealed);
        expect(few.tilesRevealed).toBeLessThan(some.tilesRevealed);
        expect(few.readShare).toBeLessThan(0.2);
        expect(few.labelRead).toBe(false);
        expect(some.labelRead).toBe(false); // (under half the script)
        expect(all.labelRead).toBe(true);
    });

    it('an ancient map shows only the sites you can read; a treasure is marked only from half the script', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.v);
        const sites = [];
        for (let i = 0; i < 20; i++) sites.push({ q: player.q + 2 + (i % 5), r: player.r + 2 + Math.floor(i / 5) });
        const ancient = chart(world, player, f.lang, { isAncient: true, sites });
        const r0 = Cartography.applyMap(player, ancient, world);
        expect(r0.sitesRead).toBeLessThan(sites.length);
        const t = world.getTile(player.q + 3, player.r + 3);
        const tm = chart(world, player, f.lang, { type: 'treasure', treasureQ: t.q, treasureR: t.r });
        const before = !!t.improvement;
        Cartography.applyMap(player, tm, world);
        expect(!!t.improvement).toBe(before);
        LanguageDepth.state(player).script[f.lang] = 60;
        const r1 = Cartography.applyMap(player, tm, world);
        expect(r1.labelRead).toBe(true);
    });

    it('maps for sale are written in the tongue of the hand that drew them', () => {
        const { world, player } = fresh();
        const f = foreign(world, player, v => v.type !== 'village');
        goTo(player, f.v);
        const tile = world.getTile(f.v.q, f.v.r);
        const offers = Cartography.getAvailableMapsForSale(tile, world);
        expect(offers.length).toBeGreaterThan(0);
        for (const o of offers) expect(typeof o.map.lang).toBe('string');
        expect(offers[0].map.lang).toBe(f.lang);
    });

    it('a townsperson who has the tongue reads it out for a fee paid to them, and the whole map is plain', () => {
        const { world, player } = fresh();
        let found = null;
        for (const v of world.getSettlementViews()) {
            const lang = Languages.settlementLanguage(world, v);
            if (!lang || Cultures.understands(player.languages, lang) >= 20) continue;
            goTo(player, v);
            if (LanguageDepth.tutorOffer(player, world, lang)) { found = { v, lang }; break; }
        }
        expect(found).toBeTruthy();
        player.gold = 500;
        const map = chart(world, player, found.lang);
        const rd = LanguageDepth.mapReading(player, world, map);
        expect(rd.share).toBeLessThan(1);
        expect(rd.scribe).toBeTruthy();
        expect(rd.fee).toBeGreaterThanOrEqual(8);
        const who = Languages.translatorPerson(world, rd.scribe.offer);
        const purse = who.p.purse || 0;
        const res = LanguageDepth.hireScribe(player, world, map);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(500 - rd.fee);
        expect(Languages.translatorPerson(world, rd.scribe.offer).p.purse).toBeGreaterThan(purse);
        expect(map.scribed).toBe(true);
        expect(LanguageDepth.mapShare(player, map)).toBe(1);
        expect(LanguageDepth.hireScribe(player, world, map).success).toBe(false);
        // too poor
        const map2 = chart(world, player, found.lang);
        player.gold = 1;
        expect(LanguageDepth.hireScribe(player, world, map2).success).toBe(false);
    });
});

describe('street talk by kind of words', () => {
    it('a guard\'s talk is military, a priest\'s religious: each kind is understood to its own degree', () => {
        const { world, player } = fresh();
        const f = foreign(world, player, v => !LanguageDepth.hub(world, v));
        const tile = world.getTile(f.v.q, f.v.r);
        player.languages[f.lang] = 62;
        const guard = LanguageDepth.talkTongue(player, world, tile, { role: 'guard' });
        const priest = LanguageDepth.talkTongue(player, world, tile, { role: 'priest' });
        const lord = LanguageDepth.talkTongue(player, world, tile, { role: 'noble' });
        const farmer = LanguageDepth.talkTongue(player, world, tile, { role: 'villager' });
        expect(guard.cat).toBe('military');
        expect(priest.cat).toBe('religious');
        expect(lord.cat).toBe('courtly');
        expect(farmer.cat).toBe('street');
        expect(farmer.share).toBeGreaterThan(guard.share);
        expect(guard.share).toBeGreaterThan(priest.share);
        // the line's own topic overrides the speaker's trade
        expect(LanguageDepth.topicCategory('church_pray')).toBe('religious');
        expect(LanguageDepth.topicCategory('trade')).toBe('trade');
        expect(LanguageDepth.topicCategory('threat')).toBe('military');
        expect(LanguageDepth.topicCategory('ask_rumor')).toBeNull();
        expect(LanguageDepth.lineShare(farmer, 'church_pray')).toBeLessThan(LanguageDepth.lineShare(farmer, 'ask_rumor'));
        expect(LanguageDepth.lineShare(farmer, 'trade')).toBeCloseTo(farmer.cats.trade.share, 5);
    });

    it('the dialect of a realm makes it harder, until you have lived in it', () => {
        const { world, player } = fresh();
        const f = foreign(world, player, v => !LanguageDepth.hub(world, v));
        const tile = world.getTile(f.v.q, f.v.r);
        player.languages[f.lang] = 70;
        const strange = LanguageDepth.talkTongue(player, world, tile, { role: 'villager' });
        expect(strange.dialect).toBeGreaterThan(0);
        const d = LanguageDepth.dialect(world, f.lang, { settlement: f.s });
        LanguageDepth.state(player).familiar[d.key] = 200;
        const at_home = LanguageDepth.talkTongue(player, world, tile, { role: 'villager' });
        expect(at_home.dialect).toBe(0);
        expect(at_home.value).toBeGreaterThan(strange.value);
    });

    it('in a port or great town the trade pidgin carries a bargain and the street, and little else', () => {
        const { world, player } = fresh();
        const f = foreign(world, player, v => !!LanguageDepth.hub(world, v));
        expect(f).toBeTruthy();
        const tile = world.getTile(f.v.q, f.v.r);
        const cant = LanguageDepth.lingua().id;
        player.languages[cant] = 60;
        player.languages[f.lang] = 0;
        const t = LanguageDepth.talkTongue(player, world, tile, { role: 'merchant' });
        expect(t.cat).toBe('trade');
        expect(t.cats.trade.cant).toBe(true);
        expect(t.cats.trade.value).toBeGreaterThan(40);
        expect(t.cats.street.cant).toBe(true);
        expect(t.cats.religious.value).toBeLessThan(5);
        expect(t.cats.courtly.value).toBeLessThan(10);
        expect(t.via).toBe('cant');
        // no pidgin: nothing but gestures
        player.languages[cant] = 0;
        expect(LanguageDepth.talkTongue(player, world, tile, { role: 'merchant' }).value).toBe(0);
    });
});

describe('tongues move while the world waits with no player', () => {
    it('the interregnum\'s world day lets a conquered town\'s speech shift', () => {
        const { world, player } = fresh();
        expect(Afterlife.worldDaySystems()).toContain('Languages');
        expect('Languages' in Afterlife.worldDaySkipped()).toBe(false);
        const views = world.getSettlementViews().filter(v => v.kingdom != null && v.type !== 'village');
        const s = world.getTile(views[0].q, views[0].r).settlement;
        const base = Languages.settlementLanguage(world, s);
        const lords = world.kingdoms.find(k => k.id !== s.kingdom && Cultures.languageOfCulture(k.culture) && Cultures.languageOfCulture(k.culture) !== base);
        s.kingdom = lords.id;
        const ruler = Cultures.languageOfCulture(lords.culture);
        s.tongueMix = { [ruler]: 69.8 };
        Afterlife.begin(player, world, 'a fever');
        for (let d = 0; d < 70 && !s.speaks; d++) Afterlife.passDay(world, player);
        expect(s.speaks).toBe(ruler);
    });

    it('a village on a big neighbour\'s doorstep borrows its words, and some of its folk speak them', () => {
        const { world } = fresh();
        const vill = world.getSettlementViews().filter(v => v.type === 'village');
        let got = 0;
        for (let m = 0; m < 160; m++) { world.day += 30; LanguageDepth.worldDay(world); }
        for (const v of vill) {
            const sv = world.getTile(v.q, v.r).settlement;
            const mix = Object.entries(sv.tongueMix || {}).filter(([l, x]) => x >= 10);
            if (mix.length) got++;
        }
        expect(got).toBeGreaterThan(0);
    });
});

describe('the spoken tongue at school', () => {
    function setup() {
        const g = fresh();
        const { world, player } = g;
        const f = foreign(world, player, v => v.type !== 'village');
        goTo(player, f.v);
        // (a school day: not every seventh day)
        while (!TownSchool.schoolDay(world.day)) world.day++;
        player.gold = 100;
        return { ...g, f };
    }

    it('lessons at the school bench: cheap, slow, capped, once a day, the teacher paid', () => {
        const { world, player, f } = setup();
        const lessons = TownSchool.tongueLessons(player, world, f.s);
        const mine = lessons.find(l => l.lang === f.lang);
        expect(mine).toBeTruthy();
        expect(mine.can).toBe(true);
        expect(mine.fee).toBeLessThan(Languages.learning().tutor.cost);
        expect(mine.gain).toBeLessThan(Languages.learning().tutor.cost / 3);
        const folk = f.s.folk;
        const teachers = TownSchool._tongueTeachers(world, folk, world.day);
        const before = teachers.reduce((a, p) => a + (p.purse || 0), 0);
        const res = TownSchool.takeTongueLesson(player, world, f.s, f.lang);
        expect(res.success).toBe(true);
        expect(player.gold).toBe(100 - mine.fee);
        expect(Languages.fluency(player, f.lang)).toBeGreaterThan(0);
        expect(Languages.fluency(player, f.lang)).toBeLessThan(mine.gain * 2);
        expect(teachers.reduce((a, p) => a + (p.purse || 0), 0)).toBeGreaterThan(before);
        // once a day
        expect(TownSchool.takeTongueLesson(player, world, f.s, f.lang).success).toBe(false);
        // the school only goes so far
        player.langTalk = null;
        player.languages[f.lang] = mine.cap;
        expect(TownSchool.takeTongueLesson(player, world, f.s, f.lang).success).toBe(false);
        // and not on a day of rest
        player.languages[f.lang] = 5;
        player.langTalk = null;
        const rest = world.day;
        while (TownSchool.schoolDay(world.day)) world.day++;
        expect(TownSchool.takeTongueLesson(player, world, f.s, f.lang).success).toBe(false);
        world.day = rest;
    });

    it('the House\'s children at school learn the town\'s tongue, then a region\'s second; the fee goes to the teacher', () => {
        const { world, player, f } = setup();
        player.children = [{ name: 'Wren', age: 8, isAlive: true, languages: { [player.nativeLanguage]: 100 }, culture: player.culture }];
        const gold = player.gold;
        const n = TownSchool.houseLessons(player, world);
        expect(n).toBe(1);
        const c = player.children[0];
        expect(c.languages[f.lang]).toBeGreaterThan(0);
        expect(player.gold).toBeLessThan(gold);
        // a toddler and a grown child are not at school
        player.children.push({ name: 'Babe', age: 2, isAlive: true, languages: {} }, { name: 'Old', age: 16, isAlive: true, languages: {} });
        expect(TownSchool.houseLessons(player, world)).toBe(1);
        // once the town's tongue is taught as far as the school goes, the next tongue is
        c.languages[f.lang] = TownSchool.tongueConfig().childCap;
        const second = TownSchool.tongueTaught(world, f.s, f.s.folk, world.day).find(x => x.lang !== f.lang && x.lang !== player.nativeLanguage);
        if (second) {
            TownSchool.houseLessons(player, world);
            expect(c.languages[second.lang]).toBeGreaterThan(0);
        }
    });
});
