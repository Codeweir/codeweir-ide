#!/usr/bin/env node
'use strict';
// codeweir: connect your editor's AI assistant to your Codeweir workspace
// (CONTRACTS.md §243).

const path = require('node:path');
const readline = require('node:readline/promises');
const { mcpUrl } = require('../lib/address');
const cfg = require('../lib/config');
const { doctor, DoctorError } = require('../lib/doctor');
const { version } = require('../package.json');

const HELP = `codeweir ${version}: connect your editor's AI assistant to Codeweir

Usage:
  npx codeweir init [--claude | --cursor | --codex] [--address <address>] [--dir <path>]
  npx codeweir doctor
  npx codeweir --version

init     Writes the Codeweir MCP server into your editor's config:
           --claude  ./.mcp.json            (the default)
           --cursor  ./.cursor/mcp.json
           --codex   ~/.codex/config.toml
         --address is the address you open Codeweir at, such as
         yourcompany.cloud.codeweir.com, or the MCP URL your admin gave you.
         The token is never written to a file: init prints the two lines
         to put in your shell profile.
doctor   Checks the connection with CODEWEIR_MCP_URL and CODEWEIR_MCP_TOKEN.

Docs: https://docs.codeweir.com/v2/guides/mcp-setup
`;

function parse(argv) {
  const out = { cmd: '', target: 'claude', address: '', dir: process.cwd() };
  const args = argv.slice();
  while (args.length) {
    const a = args.shift();
    if (a === '-h' || a === '--help' || a === 'help') out.cmd = out.cmd || 'help';
    else if (a === '-v' || a === '--version') out.cmd = 'version';
    else if (a === '--claude' || a === '--cursor' || a === '--codex') out.target = a.slice(2);
    else if (a === '--address' || a === '--url') out.address = args.shift() || '';
    else if (a.startsWith('--address=') || a.startsWith('--url=')) out.address = a.slice(a.indexOf('=') + 1);
    else if (a === '--dir') out.dir = path.resolve(args.shift() || '.');
    else if (!a.startsWith('-') && !out.cmd) out.cmd = a;
    else throw new UsageError('unknown argument ' + JSON.stringify(a));
  }
  return out;
}

class UsageError extends Error {}

async function ask(question) {
  if (!process.stdin.isTTY) return '';
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function init(o, io) {
  let raw = o.address || process.env.CODEWEIR_MCP_URL || '';
  if (!raw) raw = await ask('Your Codeweir address (such as yourcompany.cloud.codeweir.com): ');
  if (!raw) throw new UsageError('give the address you open Codeweir at: npx codeweir init --address yourcompany.cloud.codeweir.com');
  const url = mcpUrl(raw);
  if (!url) throw new UsageError(JSON.stringify(raw) + ' is not a web address');

  const file = cfg.targetFile(o.target, o.dir);
  const existing = cfg.readIfExists(file);
  let res;
  try {
    res = o.target === 'codex' ? cfg.mergeCodex(existing, url) : cfg.mergeJson(existing, o.target);
  } catch (e) {
    if (e instanceof cfg.ConfigError) throw new UsageError(file + ': ' + e.message);
    throw e;
  }
  const rel = path.relative(process.cwd(), file);
  const where = rel && !rel.startsWith('..') ? rel : file;
  if (res.state === 'present') {
    io.out(where + ' already has a [mcp_servers.codeweir] table; it was left as it is. It should read:\n\n' + cfg.codexBlock(url));
  } else if (res.state === 'unchanged') {
    io.out(where + ': the codeweir server is already set.');
  } else {
    cfg.write(file, res.text);
    io.out(where + ': ' + { created: 'created with', added: 'added', updated: 'updated' }[res.state] + ' the codeweir server.');
  }
  io.out(`
Put these two lines in your shell profile (~/.zshrc or ~/.bashrc), not in any repository:

  export CODEWEIR_MCP_URL="${url}"
  export CODEWEIR_MCP_TOKEN="nxm_..."   # your token: an admin issues it on the Users page

Then open a new terminal and run:  npx codeweir doctor`);
  if (o.target === 'claude' || o.target === 'cursor') {
    io.out('\n' + where + ' holds no secret, so it can be committed for the whole team.');
  }
}

async function main(argv, io = { out: (s) => console.log(s), err: (s) => console.error(s) }) {
  let o;
  try {
    o = parse(argv);
    switch (o.cmd) {
      case '':
      case 'help':
        io.out(HELP);
        return 0;
      case 'version':
        io.out(version);
        return 0;
      case 'init':
        await init(o, io);
        return 0;
      case 'doctor': {
        const r = await doctor();
        io.out('Connected to ' + r.server + (r.version ? ' ' + r.version : '') + ' at ' + r.url + ': ' + r.tools + ' tools.');
        return 0;
      }
      default:
        throw new UsageError('unknown command ' + JSON.stringify(o.cmd) + '; run npx codeweir --help');
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof DoctorError) {
      io.err('codeweir: ' + e.message);
      return 1;
    }
    throw e;
  }
}

module.exports = { main, parse };

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
