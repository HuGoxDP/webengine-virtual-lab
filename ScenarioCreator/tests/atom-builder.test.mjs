// tests/atom-builder.test.mjs -- V3 phase 2: AtomBuilder works for shells 1...7.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAtomModule } from "./atom-helpers.mjs";

const { ELEMENTS } = loadAtomModule("data/elements");
const builder = loadAtomModule("helpers/AtomBuilder");
const { occupancyFor, SHELL_CAPACITY, SHELL_TILT, SHELL_SPEED } = builder;

// Base (four-shell) rule, kept here verbatim to pin z = 1...36 to the old behaviour.
function baseOccupancy(shells, charge) {
    const cap = [2, 8, 18, 32];
    const result = shells.slice();
    for (let removed = 0; removed < charge; removed++) {
        let i = result.length - 1;
        while (i >= 0 && result[i] === 0) i--;
        if (i < 0) break;
        result[i]--;
    }
    for (let added = 0; added < -charge; added++) {
        let i = result.length - 1;
        while (i >= 0 && result[i] === 0) i--;
        if (i < 0) { result[0] = (result[0] ?? 0) + 1; continue; }
        if (result[i] < cap[i]) result[i]++;
        else if (i + 1 < cap.length) result[i + 1] = (result[i + 1] ?? 0) + 1;
    }
    while (result.length > 1 && result[result.length - 1] === 0) result.pop();
    return result;
}

const CHARGES = [-3, -2, -1, 0, 1, 2, 3];

test("DW-2.1: occupancy sums to z - charge, no trailing zero, for all 118", () => {
    for (const e of ELEMENTS) {
        for (const c of CHARGES) {
            if (e.z - c < 1) continue;
            const occ = occupancyFor(e.shells, c);
            assert.equal(occ.reduce((a, b) => a + b, 0), e.z - c, `${e.symbol} ${c}`);
            assert.notEqual(occ[occ.length - 1], 0, `${e.symbol} ${c} trailing zero`);
        }
    }
});

test("DW-2.1: Cs- and Fr- add to shells 6 and 7; Pd+ strips shell 4", () => {
    const by = (s) => ELEMENTS.find((e) => e.symbol === s);
    assert.deepEqual(occupancyFor(by("Cs").shells, -1), [2, 8, 18, 18, 8, 2]);
    assert.deepEqual(occupancyFor(by("Fr").shells, -1), [2, 8, 18, 32, 18, 8, 2]);
    assert.deepEqual(occupancyFor(by("Pd").shells, 1), [2, 8, 18, 17]);
});

test("DW-2.2: z = 1...36 unchanged from the base", () => {
    for (const e of ELEMENTS.filter((x) => x.z <= 36)) {
        for (const c of CHARGES) {
            if (e.z - c < 1) continue;
            assert.deepEqual(occupancyFor(e.shells, c), baseOccupancy(e.shells, c), `${e.symbol} ${c}`);
        }
    }
});

test("DW-2.3: seven capacities, tilts and speeds, first four as in the base", () => {
    assert.deepEqual(SHELL_CAPACITY, [2, 8, 18, 32, 50, 72, 98]);
    assert.equal(SHELL_TILT.length, 7);
    assert.equal(SHELL_SPEED.length, 7);
    assert.deepEqual(SHELL_TILT.slice(0, 4), [[0, 0, 0], [62, 0, 14], [-48, 0, -22], [26, 0, 38]]);
    assert.deepEqual(SHELL_SPEED.slice(0, 4), [46, 33, 25, 19]);
    for (let i = 1; i < 7; i++) assert.ok(SHELL_SPEED[i] < SHELL_SPEED[i - 1]);
    const keys = new Set(SHELL_TILT.map((t) => t.join(",")));
    assert.equal(keys.size, 7);
});
