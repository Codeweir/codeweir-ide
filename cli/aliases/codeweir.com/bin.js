#!/usr/bin/env node
'use strict';
// codeweir.com is another name of the npm package `codeweir` (CONTRACTS.md §243.0 #5):
// the same command, from the same code.
require('codeweir/bin/codeweir.js').main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
