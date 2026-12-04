// tests/atom-table.test.mjs -- V3 phase 3: the 118-cell table layout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAtomModule } from "./atom-helpers.mjs";

const { ELEMENTS } = loadAtomModule("data/elements");
const L = loadAtomModule("helpers/TableLayout");
const { cellPosition, cellGrid, sidePanelTop, CELL_W, CELL_H, TABLE_WIDTH, TABLE_HEIGHT } = L;
const at = (e) => cellGrid(e.z, e.group, e.period);
const sym = (s) => ELEMENTS.find((e) => e.symbol === s);

test("118 distinct cells inside the table panel, none overlapping", () => {
    assert.equal(ELEMENTS.length, 118);
    const keys = new Set(ELEMENTS.map((e) => `${at(e).col},${at(e).row}`));
    assert.equal(keys.size, 118);
    const rects = ELEMENTS.map((e) => {
        const p = cellPosition(e.z, e.group, e.period);
        return { z: e.z, l: p.x - CELL_W / 2, r: p.x + CELL_W / 2, t: p.y, b: p.y + CELL_H };
    });
    for (const r of rects) {
        // x is the cell centre relative to the table's centre.
        assert.ok(r.l >= -TABLE_WIDTH / 2 && r.r <= TABLE_WIDTH / 2 + 1e-9, `z${r.z} x`);
        assert.ok(r.t >= 0 && r.b <= TABLE_HEIGHT, `z${r.z} y`);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const apart = a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
        assert.ok(apart, `z${a.z} overlaps z${b.z}`);
    }
});

test("lanthanides 57-71 and actinides 89-103 have their own rows", () => {
    for (let z = 57; z <= 71; z++) assert.equal(at(ELEMENTS[z - 1]).row, 7);
    for (let z = 89; z <= 103; z++) assert.equal(at(ELEMENTS[z - 1]).row, 8);
    for (const e of ELEMENTS) if (!(e.z >= 57 && e.z <= 71) && !(e.z >= 89 && e.z <= 103)) {
        assert.ok(at(e).row <= 6, e.symbol);
    }
});

test("known cells", () => {
    const g = (s) => at(sym(s));
    assert.deepEqual(g("H"), { col: 0, row: 0 });
    assert.deepEqual(g("He"), { col: 17, row: 0 });
    assert.deepEqual(g("La"), { col: 2, row: 7 });
    assert.deepEqual(g("Lu"), { col: 16, row: 7 });
    assert.deepEqual(g("Hf"), { col: 3, row: 5 });
    assert.deepEqual(g("Ac"), { col: 2, row: 8 });
    assert.deepEqual(g("Lr"), { col: 16, row: 8 });
    assert.deepEqual(g("Rf"), { col: 3, row: 6 });
    assert.deepEqual(g("Og"), { col: 17, row: 6 });
});

test("z 1-36 keep the base column and row", () => {
    for (const e of ELEMENTS.filter((x) => x.z <= 36)) {
        assert.deepEqual(at(e), { col: e.group - 1, row: e.period - 1 }, e.symbol);
    }
});

test("sidePanelTop", () => {
    assert.equal(sidePanelTop(1164), 172);
    assert.ok(sidePanelTop(1163) >= 44 + TABLE_HEIGHT + 12);
});
