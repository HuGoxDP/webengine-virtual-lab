#!/usr/bin/env node
import { exitOnSignals } from "../src/session.mjs";
import { main } from "../src/wetools.mjs";

exitOnSignals();

const code = await main(process.argv.slice(2));
// Exit explicitly (a stuck browser must not keep the process alive), after stdout has drained.
process.stdout.write("", () => process.exit(code));
