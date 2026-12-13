#!/usr/bin/env node
'use strict';
// codeweir: connect your editor's AI assistant to your Codeweir workspace
// (CONTRACTS.md §243; no token in any config since §252.8).

const path = require('node:path');
const readline = require('node:readline/promises');
const { mcpUrl } = require('../lib/address');
const cfg = require('../lib/config');
const { doctor, DoctorError } = require('../lib/doctor');
const { version } = require('../package.json');

const HELP = `codeweir ${version}: connect your editor's AI assistant to Codeweir

Usage:
  npx codeweir init [--claude | --cursor | --codex] [--address <address>] [--dir <path>]
  npx codeweir doctor [--address <address>] [--dir <path>]
  npx codeweir --version

init     Writes the Codeweir MCP server's address into your editor's config:
           --claude  ./.mcp.json            (the default)
           --cursor  ./.cursor/mcp.json
           --codex   ~/.codex/config.toml
         --address is your company's name (acme), the address you open
         Codeweir at (acme.cloud.codeweir.com), or the MCP URL your admin
         gave you. Nothing else is written: no token. Your editor signs in
         in your browser the first time it uses Codeweir (Codex: run
         codex mcp login codeweir once).
doctor   Checks that your editor can sign in: the server's sign-in metadata,
         the console it names, a matching issuer and PKCE (S256). The address
         comes from --address, CODEWEIR_MCP_URL, or the config init wrote.
         With CODEWEIR_MCP_TOKEN set (CI), it also lists the tools with that
         token.

Docs: https://docs.codeweir.com/guides/mcp-setup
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

// The sentence init ends with (§252.8 B2 #2): the editor signs in itself.
const SIGN_IN = {
  claude: 'The first time your editor uses Codeweir, it opens your browser to sign in.\n' +
    'In Claude Code, run /mcp and choose codeweir to sign in.',
  cursor: 'The first time your editor uses Codeweir, it opens your browser to sign in.\n' +
    'If Cursor does not, sign in to codeweir in the MCP section of its settings.',
  codex: 'Run  codex mcp login codeweir  once: it opens your browser to sign in.',
};

// shown makes a path relative to the current folder when it is inside it.
function shown(file) {
  const rel = path.relative(process.cwd(), file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file;
}

async function init(o, io, opts) {
  let raw = o.address || process.env.CODEWEIR_MCP_URL || '';
  if (!raw) raw = await ask('Your company\'s name in Codeweir, or the address you open it at (such as acme, or acme.cloud.codeweir.com): ');
  if (!raw) throw new UsageError('give your company\'s name or the address you open Codeweir at: npx codeweir init --address yourcompany');
  const url = mcpUrl(raw);
  if (!url) throw new UsageError(JSON.stringify(raw) + ' is not a web address');

  const file = cfg.targetFile(o.target, o.dir, opts.home);
  const existing = cfg.readIfExists(file);
  let res;
  try {
    res = o.target === 'codex' ? cfg.mergeCodex(existing, url) : cfg.mergeJson(existing, o.target, url);
  } catch (e) {
    if (e instanceof cfg.ConfigError) throw new UsageError(file + ': ' + e.message);
    throw e;
  }
  const where = shown(file);
  if (res.state === 'present') {
    io.out(where + ' already has a [mcp_servers.codeweir] table; it was left as it is. It should read:\n\n' +
      cfg.codexBlock(url) + (res.notes.length ? '\n' + res.notes.join('\n') : ''));
  } else if (res.state === 'unchanged') {
    io.out(where + ': the codeweir server is already set to ' + url + '.');
  } else {
    cfg.write(file, res.text);
    const did = { created: 'created with', added: 'added', updated: 'updated' }[res.state];
    const gone = res.dropped && res.dropped.length ? ' Removed from it: ' + res.dropped.join(', ') + '.' : '';
    io.out(where + ': ' + did + ' the codeweir server, ' + url + '.' + gone);
  }
  io.out('\n' + SIGN_IN[o.target] + '\nNo token is needed, and none was written: you sign in with your own Codeweir account.');
  if (o.target === 'claude' || o.target === 'cursor') {
    io.out(where + ' holds no secret, so it can be committed for the whole team.');
  }
  io.out('\nCheck it any time:  npx codeweir doctor');
}

async function doctorCmd(o, io, opts) {
  const r = await doctor({ ...opts, given: o.address, dir: o.dir });
  io.out('Checked ' + r.url + ' (from ' + (r.from.includes(path.sep) ? shown(r.from) : r.from) + ').');
  if (r.issuer) io.out('Signs in to ' + r.issuer);
  if (r.signInProblem) io.out('Signing in in the browser does not work here: ' + r.signInProblem);
  if (r.tools !== undefined) {
    io.out('Connected to ' + r.server + (r.version ? ' ' + r.version : '') + ' with CODEWEIR_MCP_TOKEN: ' + r.tools + ' tools.');
  } else {
    io.out('Your editor opens that console in your browser to sign in the first time it uses Codeweir (Codex: codex mcp login codeweir).');
  }
}

// main runs one command. opts is for tests: {home, get, fetchFn}.
async function main(argv, io = { out: (s) => console.log(s), err: (s) => console.error(s) }, opts = {}) {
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
        await init(o, io, opts);
        return 0;
      case 'doctor':
        await doctorCmd(o, io, opts);
        return 0;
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
