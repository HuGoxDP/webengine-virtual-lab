// scripts/helpers/TableLayout.ts
// ============================================================
// Where each element's button goes in the periodic table.
//
// Positions come from `group` and `period`, not from a layout group. The
// table's shape IS its holes: hydrogen sits at group 1 and helium at group 18
// with fourteen empty columns between them, and any layout that packs cells
// left to right destroys exactly the information the table exists to carry.
// ============================================================

/** Button size and the gap around it, in canvas units. */
export const CELL_W = 26;
export const CELL_H = 20;
const GAP = 2;

export const COL_PITCH = CELL_W + GAP;
export const ROW_PITCH = CELL_H + GAP;

/** Groups 1...18, so the table is 18 columns wide. */
const COLUMNS = 18;

/** Full width of the table -- the caller needs it to size the panel behind. */
export const TABLE_WIDTH = COLUMNS * COL_PITCH;

/** Space between the seven periods and the two f-block rows. */
const F_GAP = 8;

/** Seven periods, a gap, then the lanthanide and actinide rows. */
export const TABLE_HEIGHT = 7 * ROW_PITCH + F_GAP + 2 * ROW_PITCH;

/** Gap between the table panel and the side panels, and its padding. */
const PANEL_PAD = 6;
const SIDE_MARGIN = 8;
const SIDE_PANEL_WIDTH = 316;

/** Top of the table's cells, measured from the top of the canvas. */
export const TABLE_TOP = 50;

/** Lanthanides 57-71 and actinides 89-103 sit in their own rows. */
export function isFBlockRow(z: number): 0 | 1 | 2 {
    if (z >= 57 && z <= 71) return 1;
    if (z >= 89 && z <= 103) return 2;
    return 0;
}

/**
 * Zero-based column and row of one cell. The f-block is placed by atomic
 * number, because the data gives every lanthanide and actinide group 3 and
 * they would otherwise stack on one cell.
 */
export function cellGrid(z: number, group: number, period: number): { col: number; row: number } {
    const f = isFBlockRow(z);
    if (f === 1) return { col: 2 + (z - 57), row: 7 };
    if (f === 2) return { col: 2 + (z - 89), row: 8 };
    return { col: group - 1, row: period - 1 };
}

/**
 * Offset of one cell from the table's top-centre, in canvas units.
 *
 * Pair with a `top-center` anchor: x is signed (negative is left of centre),
 * y is measured downwards. x is the cell centre; y is the cell top, as in the base.
 */
export function cellPosition(z: number, group: number, period: number): { x: number; y: number } {
    const { col, row } = cellGrid(z, group, period);
    return {
        x: (col + 1 - (COLUMNS + 1) / 2) * COL_PITCH,
        y: row * ROW_PITCH + (row >= 7 ? F_GAP : 0),
    };
}

/** Where the left and right panels start: beside the table if the view is wide enough. */
export function sidePanelTop(viewWidth: number): number {
    const needed = TABLE_WIDTH + 12 + 2 * (SIDE_PANEL_WIDTH + SIDE_MARGIN);
    if (viewWidth >= needed) return 172;
    return TABLE_TOP - PANEL_PAD + TABLE_HEIGHT + 2 * PANEL_PAD + SIDE_MARGIN;
}
