#!/usr/bin/env node
import { main } from "../src/cli.mjs";
import { exitOnSignals } from "../src/session.mjs";

exitOnSignals();

const code = await main(process.argv.slice(2));
// Exit explicitly (a stuck browser must not keep the process alive), after stdout has drained.
process.stdout.write("", () => process.exit(code));
