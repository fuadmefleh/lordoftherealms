/**
 * Language depth (systems/languageDepth.js): the kinds of words, writing, kin
 * tongues, dialects, the trade pidgin, interpreters of differing honesty,
 * slips at market and court, warmth, hired tutors and primers, children and
 * heirs, and tongues drifting under a conqueror.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';

let Cultures, Languages, LanguageDepth, Relationships, newGame;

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
    ({ Relationships } = await import('../systems/relationships.js'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
}, 120000);

const SEED = 4242;
const fresh = () => newGame(SEED, { terrainGen: 3 });

/** A settlement of another tongue (not kin) than the player's: { s (live), lang } */
function foreign(world, player, pred = () => true) {
    for (const v of world.getSettlementViews()) {
        const lang = Languages.settlementLanguage(world, v);
        if (lang && Cultures.understands(player.languages, lang) < 20 && pred(v)) return { s: world.getTile(v.q, v.r).settlement, lang };
    }
    return null;
}
const goTo = (player, s) => { player.q = s.q; player.r = s.r; };

describe('kinds of words', () => {
    it('court and scripture come slowly; practice lifts one kind, with diminishing returns, within reach', () => {
        const { player } = fresh();
        player.languages.norrish = 60;
        const street = LanguageDepth.catValue(player, 'norrish', 'street', 60);
        const trade = LanguageDepth.catValue(player, 'norrish', 'trade', 60);
        const courtly = LanguageDepth.catValue(player, 'norrish', 'courtly', 60);
        const religious = LanguageDepth.catValue(player, 'norrish', 'religious', 60);
        expect(street).toBe(60);
        expect(trade).toBe(60);
        expect(courtly).toBeLessThan(trade);
        expect(religious).toBeLessThan(courtly);
        const first = LanguageDepth.practice(player, 'norrish', 'courtly', 10);
        const second = LanguageDepth.practice(player, 'norrish', 'courtly', 10);
        expect(first).toBeGreaterThan(second);
        expect(LanguageDepth.catValue(player, 'norrish', 'courtly', 60)).toBeGreaterThan(courtly);
        for (let i = 0; i < 80; i++) LanguageDepth.practice(player, 'norrish', 'courtly', 10);
        expect(LanguageDepth.bonus(player, 'norrish', 'courtly')).toBeLessThanOrEqual(40);
        expect(LanguageDepth.catValue(player, 'norrish', 'courtly', 60)).toBeLessThanOrEqual(85);
        // nothing is practised in a tongue you do not speak at all
        expect(LanguageDepth.practice(player, 'khaan', 'trade', 5)).toBe(0);
    });

    it('what you can and cannot do follows the rung reached', () => {
        expect(LanguageDepth.canDo(10, 'trade').can).toEqual([]);
        expect(LanguageDepth.canDo(50, 'trade').can.length).toBe(2);
        expect(LanguageDepth.canDo(50, 'trade').next.at).toBe(75);
        expect(LanguageDepth.canDo(100, 'courtly').next).toBeNull();
    });

    it('a trade-fluent stranger is lost at court: the court\'s regard follows the courtly words', () => {
        const { world, player } = fresh();
        const k = world.kingdoms.find(x => Cultures.understands(player.languages, Cultures.languageOfCulture(x.culture)) < 20);
        const lang = Cultures.languageOfCulture(k.culture);
        player.languages[lang] = 55;
        expect(LanguageDepth.courtRespect(player, world, k)).toBeLessThanOrEqual(-1);
        player.languages[lang] = 95;
        expect(LanguageDepth.courtRespect(player, world, k)).toBeGreaterThanOrEqual(2);
        player.langDepth = null;
        player.languages[lang] = 100;
        expect(LanguageDepth.courtRespect(player, world, k)).toBe(6);
        // a native's court asks no regard, nor does an interpreter earn any
        expect(LanguageDepth.courtRespect(player, world, { culture: Object.keys(Cultures.data().cultures).find(c => Cultures.languageOfCulture(c) === player.nativeLanguage) })).toBe(0);
    });
});

describe('kin tongues and the trade pidgin', () => {
    it('knowing a kindred tongue gives a head start; strangers do not', () => {
        const { player } = fresh();
        player.languages = { vellish: 100 };
        player.nativeLanguage = 'vellish';
        expect(LanguageDepth.gainMult(player, 'liturgic')).toBeGreaterThan(1.5);
        expect(LanguageDepth.gainMult(player, 'norrish')).toBe(1);
        const a = Languages._gain(player, 'liturgic', 5).to;
        const b = Languages._gain(player, 'norrish', 5).to;
        expect(a).toBeGreaterThan(b * 1.5);
        expect(LanguageDepth.kinOf(player, 'liturgic').map(k => k.lang)).toEqual(['vellish']);
    });

    it('the great markets speak a cheap pidgin: picked up by living there, good for bargains', () => {
        const { world, player } = fresh();
        const f = foreign(world, player, (v) => v.type === 'capital' || v.type === 'city');
        expect(f).toBeTruthy();
        const hub = LanguageDepth.hub(world, f.s);
        expect(hub).toBe('marketcant');
        expect(Cultures.languageName(hub)).toBe('Market Cant');
        goTo(player, f.s);
        const before = Languages.tradeModifier(player, f.s, world);
        expect(before).toBeLessThan(0);
        for (let d = 0; d < 40; d++) { world.day++; Languages.processDay(player, world); }
        // (the pidgin is capped, and learned faster than the local tongue)
        expect(player.languages.marketcant).toBeGreaterThan(30);
        expect(player.languages.marketcant).toBeLessThanOrEqual(60);
        expect(player.languages.marketcant).toBeGreaterThan(Languages.fluency(player, f.lang));
        const c = LanguageDepth.tradeComprehension(player, world, f.s);
        expect(['cant', 'self']).toContain(c.via);
        expect(Languages.tradeModifier(player, f.s, world)).toBeGreaterThan(before);
        // a village far from the quays has none of it
        const v = foreign(world, player, (x) => x.type === 'village' && !LanguageDepth.isPort(world, x));
        if (v) expect(LanguageDepth.hub(world, v.s)).toBeNull();
    });
});

describe('dialects', () => {
    it('a realm\'s speech is strange until lived in; your mother tongue never is', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        player.languages[f.lang] = 60;
        const target = { settlement: f.s };
        const p0 = LanguageDepth.dialectPenalty(player, world, f.lang, target);
        expect(p0).toBeGreaterThan(0);
        const key = LanguageDepth.dialect(world, f.lang, target).key;
        LanguageDepth.state(player).familiar[key] = 30;
        expect(LanguageDepth.dialectPenalty(player, world, f.lang, target)).toBeLessThan(p0);
        LanguageDepth.state(player).familiar[key] = 60;
        expect(LanguageDepth.dialectPenalty(player, world, f.lang, target)).toBe(0);
        expect(LanguageDepth.dialectPenalty(player, world, player.nativeLanguage, target)).toBe(0);
        // the comprehension there shows it
        LanguageDepth.state(player).familiar[key] = 0;
        const c = Languages.comprehension(player, f.lang, { world, settlement: f.s });
        expect(c.value).toBeLessThan(60);
        // and a day spent there makes it familiar
        goTo(player, f.s);
        world.day++;
        Languages.processDay(player, world);
        expect(LanguageDepth.state(player).familiar[key]).toBeGreaterThanOrEqual(1);
    });
});

describe('interpreters', () => {
    it('each has a skill and an honesty (the same all week); a dishonest one shades the price', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 500;
        const offer = Languages.translatorOffer(player, world);
        expect(offer.fluency).toBeGreaterThanOrEqual(70);
        expect(offer.fluency).toBeLessThanOrEqual(95);
        expect(typeof offer.honesty).toBe('number');
        expect(Languages.translatorOffer(player, world).honesty).toBe(offer.honesty);
        expect(Languages.hireTranslator(player, world).success).toBe(true);
        player.translator.honesty = 100;
        const honest = Languages.tradeModifier(player, f.s, world);
        player.translator.honesty = 0;
        let worse = 0;
        for (let d = 0; d < 30; d++) { world.day++; if (Languages.tradeModifier(player, f.s, world) < honest) worse++; }
        expect(worse).toBeGreaterThan(5);
        expect(worse).toBeLessThan(30);
        expect(LanguageDepth.skim(player, world, f.s)).toBeLessThanOrEqual(0);
    });

    it('a shady interpreter may be caught, and is only paid by the day', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 2000;
        Languages.hireTranslator(player, world);
        player.translator.honesty = 0;
        let caught = false;
        for (let d = 0; d < 120 && !caught; d++) {
            world.day++;
            player.gold = Math.max(player.gold, 500);
            const out = Languages.processDay(player, world);
            if (out.notices.some(n => /shades the figures/.test(n.title))) caught = true;
        }
        expect(caught).toBe(true);
        expect(player.translator.caught).toBe(true);
        expect(player.translator.skimmed).toBeGreaterThan(0);
    });
});

describe('what not having the words costs', () => {
    it('a misheard word at market costs coin that goes to the town', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 300;
        let slip = null;
        for (let i = 0; i < 200 && !slip; i++) slip = LanguageDepth.mishap(player, world, 'trade', { lang: f.lang, settlement: f.s });
        expect(slip).toBeTruthy();
        expect(slip.loss).toBeGreaterThan(0);
        expect(slip.text).toContain(String(slip.loss));
        expect(player.gold).toBeLessThan(300);
        // a native-tongue deal has no slip, nor does a nearly perfect command
        expect(LanguageDepth.mishap(player, world, 'trade', { lang: player.nativeLanguage, settlement: f.s })).toBeNull();
        player.languages[f.lang] = 99;
        for (let i = 0; i < 100; i++) expect(LanguageDepth.mishap(player, world, 'trade', { lang: f.lang, settlement: f.s })).toBeNull();
    });

    it('an oath misworded at court costs regard in that realm, not elsewhere', () => {
        const { world, player } = fresh();
        const k = world.kingdoms.find(x => Cultures.understands(player.languages, Cultures.languageOfCulture(x.culture)) < 20);
        const other = world.kingdoms.find(x => x.id !== k.id);
        player.reputation = { [k.id]: 0, [other.id]: 0 };
        let slip = null;
        for (let i = 0; i < 200 && !slip; i++) slip = LanguageDepth.audienceSlip(player, world, k, 'oath');
        expect(slip).toBeTruthy();
        expect(slip.rep).toBeLessThan(0);
        expect(player.reputation[k.id]).toBe(slip.rep);
        expect(player.reputation[other.id]).toBe(0);
        // each audience practises the courtly words
        expect(LanguageDepth.bonus(player, Cultures.languageOfCulture(k.culture), 'courtly')).toBe(0);
        player.languages[Cultures.languageOfCulture(k.culture)] = 40;
        LanguageDepth.audienceSlip(player, world, k, 'gold');
        expect(LanguageDepth.bonus(player, Cultures.languageOfCulture(k.culture), 'courtly')).toBeGreaterThan(0);
    });

    it('people warm to one who speaks their tongue, once a day', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        player.languages[f.lang] = 60;
        const mem = { disposition: 50 };
        const npc = { id: 'n1', role: 'merchant' };
        const tile = { q: f.s.q, r: f.s.r };
        expect(LanguageDepth.roleCategory(npc)).toBe('trade');
        expect(LanguageDepth.warmTalk(player, world, npc, mem, tile)).toBeGreaterThan(0);
        expect(mem.disposition).toBeGreaterThan(50);
        const d = mem.disposition;
        expect(LanguageDepth.warmTalk(player, world, npc, mem, tile)).toBe(0);
        expect(mem.disposition).toBe(d);
        world.day++;
        expect(LanguageDepth.warmTalk(player, world, npc, mem, tile)).toBeGreaterThan(0);
        // no warmth for what you cannot say, or a tongue that is your own
        player.languages[f.lang] = 0;
        expect(LanguageDepth.warmTalk(player, world, { id: 'n2' }, { disposition: 50 }, tile)).toBe(0);
    });

    it('reaching conversational or fluent in a realm\'s tongue wins its regard once', () => {
        const { world, player } = fresh();
        const k = world.kingdoms.find(x => Cultures.understands(player.languages, Cultures.languageOfCulture(x.culture)) < 20);
        const lang = Cultures.languageOfCulture(k.culture);
        player.reputation = {};
        player.languages[lang] = 55;
        const out = { notices: [] };
        LanguageDepth._milestones(player, world, out);
        expect(player.reputation[k.id]).toBe(2);
        LanguageDepth._milestones(player, world, out);
        expect(player.reputation[k.id]).toBe(2);
        player.languages[lang] = 85;
        LanguageDepth._milestones(player, world, out);
        expect(player.reputation[k.id]).toBe(5);
    });
});

describe('writing', () => {
    it('a book in a foreign tongue needs its script; scripture needs the meaning; kin letters carry over', () => {
        const { world, player } = fresh();
        player.languages = { norrish: 100 };
        player.nativeLanguage = 'norrish';
        player.langDepth = null;
        const book = { id: 'x', title: 'A Book of Hours', lang: 'liturgic', topic: 'devotion' };
        expect(Languages.readBook(player, book).blocked).toMatch(/cannot yet read/);
        expect(Languages.readBook(player, { id: 'y', title: 'Plain', topic: 'trade' })).toEqual({});
        expect(Languages.readBook(player, { ...book, lang: 'norrish' })).toEqual({});
        // a Vellish native has the letters at half, and the speech at 40 through kin
        player.nativeLanguage = 'vellish';
        player.languages = { vellish: 100 };
        expect(LanguageDepth.script(player, 'liturgic')).toBe(50);
        expect(Languages.readBook(player, book)).toEqual({});
        // letters without the meaning: scripture stays shut
        player.nativeLanguage = 'norrish';
        player.languages = { norrish: 100 };
        LanguageDepth.state(player).script.liturgic = 60;
        expect(Languages.readBook(player, book).blocked).toMatch(/not their meaning/);
        player.languages.liturgic = 45;
        expect(Languages.readBook(player, book)).toEqual({});
        // letters in a tongue you cannot read come out garbled
        expect(Languages.readShare(player, 'khaan')).toBe(0);
        expect(Languages.readShare(player, 'norrish')).toBe(1);
        expect(Languages.readShare(player, 'liturgic')).toBeGreaterThan(0.4);
        expect(world).toBeTruthy();
    });

    it('a primer: bought of the town\'s scribe (coin into the town), studied an hour a day, teaches speech and letters', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 300;
        player.literacy = { lv: 80, of: String(player.name || player.firstName || '') };
        const offers = LanguageDepth.primerOffers(player, world, f.lang);
        expect(offers.length).toBeGreaterThanOrEqual(5);
        const before = player.gold;
        const buy = LanguageDepth.buyPrimer(player, world, 'wordlist', f.lang);
        expect(buy.success).toBe(true);
        expect(player.gold).toBeLessThan(before);
        expect(LanguageDepth.buyPrimer(player, world, 'wordlist', f.lang).success).toBe(false);
        const key = `wordlist:${f.lang}`;
        const r = LanguageDepth.study(player, world, key);
        expect(r.success).toBe(true);
        expect(Languages.fluency(player, f.lang)).toBeGreaterThan(0);
        expect(LanguageDepth.state(player).script[f.lang]).toBeGreaterThan(0);
        expect(LanguageDepth.study(player, world, key).success).toBe(false);
        world.day++;
        expect(LanguageDepth.study(player, world, key).success).toBe(true);
        // too poor, or not lettered
        player.gold = 0;
        expect(LanguageDepth.buyPrimer(player, world, 'glossary', f.lang).success).toBe(false);
        player.literacy = { lv: 0, of: String(player.name || player.firstName || '') };
        world.day++;
        expect(LanguageDepth.study(player, world, key).success).toBe(false);
    });

    it('a lesson with a focus works one kind of words and the letters', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 100;
        LanguageDepth.setFocus(player, 'military');
        const r = Languages.lesson(player, world, f.lang);
        expect(r.success).toBe(true);
        expect(r.text).toMatch(/military words/);
        expect(LanguageDepth.bonus(player, f.lang, 'military')).toBeGreaterThan(0);
        expect(LanguageDepth.setFocus(player, 'nonsense')).toBeNull();
    });
});

describe('tutors, partners, children', () => {
    it('a hired tutor goes where you go, is paid into their own purse, teaches daily and leaves unpaid', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        goTo(player, f.s);
        player.gold = 500;
        const offer = LanguageDepth.tutorOffer(player, world, f.lang);
        expect(offer).toBeTruthy();
        expect(offer.skill).toBeGreaterThanOrEqual(0.7);
        const res = LanguageDepth.hireTutor(player, world, f.lang);
        expect(res.success).toBe(true);
        expect(LanguageDepth.hireTutor(player, world, f.lang).success).toBe(false);
        const who = Languages.translatorPerson(world, LanguageDepth.state(player).tutor);
        const purse = who.p.purse || 0;
        const gold = player.gold;
        world.day++;
        Languages.processDay(player, world);
        expect(player.gold).toBeCloseTo(gold - offer.wage, 1);
        expect(who.p.purse).toBeGreaterThan(purse);
        expect(Languages.fluency(player, f.lang)).toBeGreaterThan(1);
        // abroad with you: the lessons go on on the road
        const away = Languages.fluency(player, f.lang);
        player.q += 1;
        world.day++;
        Languages.processDay(player, world);
        expect(Languages.fluency(player, f.lang)).toBeGreaterThan(away);
        player.gold = 0;
        world.day++;
        const out = Languages.processDay(player, world);
        expect(out.notices.some(n => /tutor leaves/i.test(n.title))).toBe(true);
        expect(LanguageDepth.state(player).tutor).toBeNull();
    });

    it('a spouse or companion who speaks a tongue you lack teaches it over the days', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        const npc = { id: 'comp1', firstName: 'Ilse', culture: Object.keys(Cultures.data().cultures).find(c => Cultures.languageOfCulture(c) === f.lang) };
        const spy = vi.spyOn(Relationships, 'getTravelPartyMembers').mockReturnValue([npc]);
        for (let d = 0; d < 30; d++) { world.day++; Languages.processDay(player, world); }
        spy.mockRestore();
        expect(Languages.fluency(player, f.lang)).toBeGreaterThan(5);
        expect(LanguageDepth.state(player).partnerDays).toBeGreaterThan(20);
    });

    it('children take their parents\' tongues and the tutor\'s from the cradle; the heir keeps a share of the word-kinds', () => {
        const { world, player } = fresh();
        const f = foreign(world, player);
        player.languages[f.lang] = 80;
        LanguageDepth.practice(player, f.lang, 'trade', 30);
        const kid = { firstName: 'Mara', age: 4, culture: Object.keys(Cultures.data().cultures).find(c => Cultures.languageOfCulture(c) === player.nativeLanguage), isAlive: true };
        const away = { firstName: 'Far', age: 5, pathKind: 'merchant', isAlive: true };
        player.children = [kid, away];
        for (let d = 0; d < 400; d++) { world.day++; LanguageDepth._children(player, world); }
        expect(kid.languages[player.nativeLanguage]).toBeGreaterThan(50);
        expect(kid.languages[f.lang]).toBeGreaterThan(10);
        expect(kid.languages[f.lang]).toBeLessThanOrEqual(80 * 0.85 + 0.01);
        expect(away.languages).toBeUndefined();
        const bonus = LanguageDepth.bonus(player, f.lang, 'trade');
        player.languages = { [player.nativeLanguage]: 100, [f.lang]: 70 };
        LanguageDepth.takeHeir(player, kid);
        expect(LanguageDepth.bonus(player, f.lang, 'trade')).toBeCloseTo(bonus * 0.5, 1);
        expect(LanguageDepth.state(player).tutor).toBeNull();
    });
});

describe('tongues drift under a conqueror', () => {
    it('a conquered town slowly takes up its masters\' tongue; a free one does not', () => {
        const { world } = fresh();
        const views = world.getSettlementViews().filter(v => v.kingdom != null);
        const s = world.getTile(views[0].q, views[0].r).settlement;
        const base = Languages.settlementLanguage(world, s);
        const lords = world.kingdoms.find(k => k.id !== s.kingdom && Cultures.languageOfCulture(k.culture) && Cultures.languageOfCulture(k.culture) !== base);
        s.kingdom = lords.id;
        const rulerLang = Cultures.languageOfCulture(lords.culture);
        let shifted = false;
        for (let m = 0; m < 400 && !shifted; m++) {
            world.day += 30;
            const shifts = LanguageDepth.worldDay(world);
            shifted = shifts.some(x => x.town === s.name);
        }
        expect(shifted).toBe(true);
        expect(s.speaks).toBe(rulerLang);
        expect(Languages.settlementLanguage(world, s)).toBe(rulerLang);
        expect(Cultures.languageAt(world, s.q, s.r)).toBe(rulerLang);
        // the walls' culture is still the founders'
        expect(s.culture).toBeTruthy();
        // freed again, the old tongue returns
        s.kingdom = views[0].kingdom;
        const home = world.kingdoms.find(k => k.id === views[0].kingdom);
        const homeLang = home ? Cultures.languageOfCulture(home.culture) : null;
        if (homeLang && homeLang === base) {
            for (let m = 0; m < 400 && s.speaks; m++) { world.day += 30; LanguageDepth.worldDay(world); }
            expect(s.speaks).toBeUndefined();
        }
    });

    it('the drift is monthly, not daily', () => {
        const { world } = fresh();
        world.day = 100;
        LanguageDepth.worldDay(world);
        const s = world.getSettlementViews()[0];
        const live = world.getTile(s.q, s.r).settlement;
        const before = JSON.stringify(live.tongueMix || {});
        world.day = 101;
        expect(LanguageDepth.worldDay(world)).toEqual([]);
        expect(JSON.stringify(live.tongueMix || {})).toBe(before);
    });
});

describe('the journal and saving', () => {
    it('the journal lists each tongue by kind of words, and survives a save', () => {
        const { world, player } = fresh();
        player.languages.norrish = 55;
        LanguageDepth.practice(player, 'norrish', 'trade', 10);
        LanguageDepth.note(player, world, 'A thing happened.');
        const J = LanguageDepth.journal(player, world);
        const n = J.tongues.find(t => t.id === 'norrish');
        expect(n.cats.map(c => c.id)).toEqual(['street', 'trade', 'courtly', 'military', 'religious']);
        expect(n.cats.find(c => c.id === 'trade').value).toBeGreaterThan(n.cats.find(c => c.id === 'courtly').value);
        expect(J.journal[0].text).toBe('A thing happened.');
        const copy = JSON.parse(JSON.stringify(player.langDepth));
        expect(copy.cats.norrish.trade).toBeGreaterThan(0);
        // a new life forgets the old word-kinds
        Languages.initialize(player, world);
        expect(player.langDepth).toBeNull();
    });
});
