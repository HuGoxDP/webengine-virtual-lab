#!/usr/bin/env node
import { main } from "../src/mcp-main.mjs";

const code = await main(process.argv.slice(2));
process.exit(code);
