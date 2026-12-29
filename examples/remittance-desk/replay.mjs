// SPDX-License-Identifier: Apache-2.0
// Offline after npm ci. Only the three allow-listed Markdown files go into the publisher.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const root = fileURLToPath(new URL('.', import.meta.url));
const modules = join(root, 'node_modules', '@knolo');
const box = join(modules, 'box/bin/knolo-box.mjs');
const cli = join(modules, 'cli/bin/knolo.mjs');
const mcp = join(modules, 'mcp/bin/knolo-mcp.mjs');
const cases = [
  ['equal totals', 'balance-by-owner', 'Coral invoice I10 due 1200'],
  ['exceed the cash', 'split-receipts', '1761 from R10'],
  ['different endpoint', 'import-retry', '2099 cents'],
];
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, obj) =>
  writeFileSync(path, JSON.stringify(obj, null, 2) + '\n');
const dir = mkdtempSync(join(tmpdir(), 'remittance-'));
const env = { HOME: dir, USERPROFILE: dir, TEMP: dir, TMP: dir, TMPDIR: dir };
if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;

function run(bin, ...args) {
  const proc = spawnSync(process.execPath, [bin, ...args], {
    cwd: dir,
    env,
    encoding: 'utf8',
    timeout: 30000,
    windowsHide: true,
  });
  if (proc.error) throw proc.error;
  assert.equal(proc.status, 0, proc.stderr || proc.stdout);
  return proc.stdout;
}

function build(dest) {
  const skills = join(dir, 'skills');
  const managed = join(dir, 'empty');
  const cfg = join(dir, 'box.json');
  mkdirSync(managed);
  for (const [, name] of cases) {
    mkdirSync(join(skills, name), { recursive: true });
    const text = readFileSync(join(root, 'skills', name, 'SKILL.md'), 'utf8');
    writeFileSync(
      join(skills, name, 'SKILL.md'),
      text.replaceAll('\r\n', '\n')
    );
  }
  run(
    box,
    'init',
    '--config',
    cfg,
    '--skills',
    skills,
    '--managed-skills',
    managed,
    '--agent',
    'desk'
  );
  run(box, 'build', '--config', cfg);
  const out = join(dir, 'export');
  run(box, 'export', '--config', cfg, '--out', out, '--license', 'Apache-2.0');
  const store = join(dir, '.knolo', 'box');
  const { sha256, stateRoot } = read(join(store, 'pins.json')).scopes.skills;
  mkdirSync(dest);
  copyFileSync(join(out, 'skills.v5'), join(dest, 'skills.v5'));
  copyFileSync(join(store, 'policy.json'), join(dest, 'policy.json'));
  write(join(dest, 'pin.json'), { sha256, stateRoot });
}

function replay(image, pin, bundle) {
  const verify = JSON.parse(
    run(cli, 'receipt', 'verify', bundle, '--pack', image)
  );
  assert.equal(verify.ok, true);
  assert.equal(verify.integrity, 'record-and-replay');
  assert.equal(verify.redactedCaller, true);
  const cite = JSON.parse(run(cli, 'receipt', 'cite', bundle, '--pack', image));
  assert.equal(cite.version, 'knolo-verified-answer-v1');
  for (const p of [verify, cite.pack]) {
    assert.equal(p.byteSha256, pin.sha256);
    assert.equal(p.stateRoot, pin.stateRoot);
  }
  return { verify, cite };
}

async function exercise(dest, record) {
  const pin = read(join(dest, 'pin.json'));
  const image = join(dest, 'skills.v5');
  assert.equal(
    createHash('sha256').update(readFileSync(image)).digest('hex'),
    pin.sha256
  );
  run(cli, 'verify', image);
  console.log(pin);
  const bundle = join(dest, 'owner.receipt.json');
  if (!record) {
    const { verify, cite } = replay(image, pin, bundle);
    assert.deepEqual(verify, read(join(dest, 'owner.verify.json')));
    assert.deepEqual(cite, read(join(dest, 'owner.cite.json')));
  }
  const cfg = join(dir, 'mcp.json');
  const auditDir = join(dir, 'audit');
  mkdirSync(auditDir);
  write(cfg, {
    agentId: 'desk',
    auditDir,
    mounts: [
      {
        id: 'skills',
        path: image,
        ...pin,
        policyPath: join(dest, 'policy.json'),
        agents: ['desk'],
        principal: 'box:reader',
      },
    ],
  });
  const client = new Client({ name: 'remittance-desk', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcp, '--config', cfg],
    env,
    cwd: dir,
  });
  try {
    await client.connect(transport);
    for (const [query, name, expected] of cases) {
      const result = await client.callTool({
        name: 'knolo_search',
        arguments: { query, limit: 3 },
      });
      assert.ok(!result.isError, result.content[0].text);
      const answer =
        result.structuredContent ?? JSON.parse(result.content[0].text);
      assert.ok(answer.hits.length > 0, query);
      const { imageId, objectId, stateRoot, excerpt } = answer.hits[0];
      assert.equal(stateRoot, pin.stateRoot);
      assert.ok(excerpt.startsWith('source: skills/' + name + '/SKILL.md\n'));
      const found = await client.callTool({
        name: 'knolo_get',
        arguments: { imageId, objectId, stateRoot },
      });
      assert.ok(!found.isError, found.content[0].text);
      const chunk =
        found.structuredContent ?? JSON.parse(found.content[0].text);
      assert.equal(chunk.objectId, objectId);
      assert.equal(chunk.stateRoot, pin.stateRoot);
      assert.ok(chunk.content.includes(expected), expected);
      const source = readFileSync(
        join(root, 'skills', name, 'SKILL.md'),
        'utf8'
      ).replaceAll('\r\n', '\n');
      const body = source.slice(source.indexOf('\n# ') + 1).trim();
      assert.ok(chunk.content.includes(body), 'check the full body of ' + name);
      const id = answer.receipts?.[0]?.receiptId ?? answer.hits[0].receiptId;
      assert.match(id, /^qr_/);
      const temp = join(dir, name + '.json');
      run(
        cli,
        'receipt',
        'export',
        id,
        '--config',
        cfg,
        '--redact',
        '--out',
        temp
      );
      const { verify, cite } = replay(image, pin, temp);
      const receipt = read(temp).receipt;
      assert.equal(receipt.query, query);
      assert.equal(receipt.returned[0].objectId, objectId);
      if (!record && name === 'balance-by-owner') {
        const recorded = read(bundle).receipt;
        assert.equal(recorded.query, query);
        assert.deepEqual(receipt.returned, recorded.returned);
      }
      console.log(query, name, verify.integrity, cite.version);
      if (record && name === 'balance-by-owner') {
        copyFileSync(temp, bundle);
        write(join(dest, 'owner.verify.json'), verify);
        write(join(dest, 'owner.cite.json'), cite);
      }
    }
  } finally {
    await client.close();
  }
}

try {
  const mode = process.argv[2];
  assert.ok([undefined, '--build', '--record'].includes(mode));
  const dest = join(mode === '--build' ? dir : root, 'proof');
  if (mode) build(dest);
  await exercise(dest, Boolean(mode));
} finally {
  rmSync(dir, { force: true, recursive: true });
}
