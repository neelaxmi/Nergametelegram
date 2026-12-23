type Move = { cost: number; damage: number; range: number; cooldown: number; windup: number };
const m = (cost: number, damage: number, range: number, cooldown: number, windup: number): Move => ({ cost, damage, range, cooldown, windup });
export const WEAPONS: Record<string, { light: Move; heavy: Move; special: Move }> = {
  sword: { light: m(5, 8, 1.6, 450, 200), heavy: m(20, 18, 1.8, 1100, 450), special: m(50, 30, 2.6, 3000, 570) },
  axe: { light: m(7, 11, 1.45, 650, 250), heavy: m(26, 25, 1.7, 1400, 520), special: m(55, 36, 2.3, 3200, 620) },
  spear: { light: m(5, 6, 2.1, 500, 220), heavy: m(20, 14, 2.4, 1150, 470), special: m(50, 24, 3.1, 3000, 590) },
};
export const weaponOf = (w: unknown) => (typeof w === "string" && Object.hasOwn(WEAPONS, w) ? w : "sword");
