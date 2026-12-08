// `report_gap`: the markdown draft of an engine gap (the row for ENGINE-GAPS.md and the detail entry). Pure text, no files.
const cell = text => String(text).replace(/\s*\r?\n\s*/g, " ").replace(/\|/g, "\\|").trim();

/** @param {{ title: string, found: string, evidence: string, workaround?: string, build?: string }} gap */
export function gapDraft({ title, found, evidence, workaround, build }) {
    const against = build ?? "(unknown: no open session)";
    return `${[
        `# Engine gap draft: ${cell(title)}`,
        "",
        "Draft only: nothing was added to ENGINE-GAPS.md. Re-verify against the current engine build, then add the row to its Open table and the detail entry to your repo's own gap list.",
        "",
        "## Row for ENGINE-GAPS.md",
        "",
        "| # | Gap | Found in | Found against | Detail |",
        "|---|---|---|---|---|",
        `| G? | ${cell(title)} | ${cell(found)} | ${cell(against)} | (the detail entry below, in your repo's gap list) |`,
        "",
        "## Detail entry",
        "",
        `### ${cell(title)}`,
        "",
        `**Found in:** ${found.trim()}`,
        `**Found against:** ${against}`,
        "",
        "**Evidence**",
        "",
        evidence.trim(),
        "",
        "**What the consumer does instead**",
        "",
        workaround?.trim() || "(nothing yet)",
    ].join("\n")}\n`;
}
