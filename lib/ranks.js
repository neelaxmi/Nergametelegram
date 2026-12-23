export const TIERS = [["Bronze", 0], ["Silver", 1100], ["Gold", 1200], ["Platinum", 1300], ["Diamond", 1400], ["Master", 1550], ["Legendary", 1700]];
export const tierOf = (rating = 1000) => TIERS.filter(([, min]) => rating >= min).at(-1)[0];
export const nextTier = (rating = 1000) => { const t = TIERS.find(([, min]) => min > rating); return t ? { name: t[0], need: t[1] - rating } : null; };
export const DEFAULT_SETTINGS = { winCoins: 20, drawCoins: 10, lossCoins: 5, pairDailyCap: 3, referralL1: 50, referralL2: 20, maintenance: 0 };
