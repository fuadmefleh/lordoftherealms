// The action menu's tabs: a district of ten or more actions splits into one tab per subject folder
// (AMX_GROUPS in ui/actionMenu/core.js), and no tab ever lists ten, locked ones included.
import { describe, it, expect, beforeAll } from 'vitest';
import { DataLoader } from '../core/dataLoader.js';

let ActionMenu, AMX_GROUPS, _amxDistricts;
beforeAll(async () => {
    DataLoader.clearCache();
    await DataLoader.initializeAll();
    ({ ActionMenu } = await import('../ui/actionMenu.js'));
    ({ AMX_GROUPS, _amxDistricts } = await import('../ui/actionMenu/core.js'));
});

const GAME = { player: {} };
const TOWN = { settlement: { name: 'Testby', type: 'town' }, terrain: { passable: true } };
const act = (type, extra = {}) => ({ type, label: type, icon: '*', description: '', ...extra });
const tabsOf = (actions) => _amxDistricts(actions, TOWN, GAME);
const biggest = (tabs) => Math.max(...tabs.map(t => t.actions.length));

describe('action menu tabs', () => {
    it('a fully unlocked place (every type in every folder) keeps every tab under ten', () => {
        const all = [];
        for (const defs of Object.values(AMX_GROUPS)) for (const g of defs) for (const t of g.types) all.push(act(t));
        const tabs = tabsOf(all);
        expect(tabs.reduce((n, t) => n + t.actions.length, 0)).toBe(all.length);
        expect(biggest(tabs)).toBeLessThan(10);
        expect(tabs.filter(t => /^More/.test(t.label))).toEqual([]);
    });

    it('every folder holds at most eight types, so a new feature still fits', () => {
        for (const [dist, defs] of Object.entries(AMX_GROUPS)) {
            for (const g of defs) expect(g.types.length, `${dist}/${g.id}`).toBeLessThanOrEqual(8);
        }
    });

    it('splits Trade & Work into its subjects when it holds ten or more', () => {
        const types = ['trade', 'odd_jobs', 'bank', 'smuggle', 'start_caravan', 'manage_property', 'commissions', 'gambling', 'harbour', 'mint', 'estates'];
        const tabs = tabsOf(types.map(t => act(t)));
        expect(tabs.every(t => t.parent === 'market')).toBe(true);
        expect(tabs.map(t => t.label)).toEqual(['Buy & Sell', 'Work & Wages', 'Money & Banking', 'Property & Estates', 'Caravans & Ships', 'Back Rooms']);
    });

    it('leaves a district of fewer than ten as one tab', () => {
        const tabs = tabsOf(['trade', 'odd_jobs', 'bank', 'smuggle', 'start_caravan'].map(t => act(t)));
        expect(tabs).toHaveLength(1);
        expect(tabs[0].id).toBe('market');
    });

    it('counts locked actions toward a tab', () => {
        const all = ['trade', 'odd_jobs', 'bank', 'smuggle', 'start_caravan', 'manage_property', 'commissions', 'gambling', 'harbour', 'mint']
            .map((t, i) => act(t, i % 2 ? { disabled: true, reason: 'no' } : {}));
        expect(tabsOf(all).length).toBeGreaterThan(1);
    });

    it('cuts a folder that still holds ten, and the unclassified, into numbered parts', () => {
        const many = Array.from({ length: 23 }, (_, i) => act('attack_unit', { unitId: `u${i}` }));
        const odd = Array.from({ length: 12 }, (_, i) => act(`brand_new_${i}`));
        const tabs = tabsOf([...many, ...odd]);
        expect(biggest(tabs)).toBeLessThan(10);
        expect(tabs.filter(t => /^Fight 1\//.test(t.label) || /^Fight \d\/3$/.test(t.label))).toHaveLength(3);
        expect(tabs.filter(t => /^More \d\/2$/.test(t.label))).toHaveLength(2);
        expect(tabs.reduce((n, t) => n + t.actions.length, 0)).toBe(35);
    });
});
