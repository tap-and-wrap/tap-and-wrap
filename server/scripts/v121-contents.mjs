import { parseArgs } from 'node:util';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDatabaseUri, assertDatabaseWriteAllowed } from '../src/config/database-safety.js';
import { initializeDatabaseDns } from '../src/config/database-dns.js';
import { runtimeSettings } from '../src/config/deployment.js';
import { digest, same } from '../src/catalog/v12-migration-plan.js';

process.env.TAP_WRAP_SKIP_DOTENV = 'true';
const dataRoot = fileURLToPath(new URL('../../local-data/', import.meta.url));
const authorizedHost = 'taw-production.oialf4z.mongodb.net';
const sha = /^[a-f0-9]{64}$/;
const strings = ['target', 'fence', 'snapshot', 'approvals', 'plan', 'expect-plan', 'output'];
const flags = ['dry-run', 'confirm-read', 'confirm-writes', 'confirm-production'];
const options = Object.fromEntries([...strings.map(key => [key, { type: 'string' }]), ...flags.map(key => [key, { type: 'boolean' }])]);
class GuardError extends Error {}
function guard(condition, message) { if (!condition) throw new GuardError(message); }

async function file(name, output) {
  guard(name && extname(name) === '.json', 'Specify a JSON file under local-data.');
  const root = await realpath(dataRoot);
  guard(root.toLowerCase() === resolve(dataRoot).toLowerCase(), 'local-data must resolve inside the workspace.');
  const path = resolve(name);
  const parent = await realpath(output ? dirname(path) : path);
  const rel = relative(root, parent);
  guard(!isAbsolute(rel) && rel !== '..' && !rel.startsWith('../') && !rel.startsWith('..\\'), 'Operational files must resolve under local-data.');
  return path;
}
async function read(name) { return JSON.parse((await readFile(await file(name), 'utf8')).replace(/^\uFEFF/, '')); }
async function write(name, value) { await writeFile(await file(name, true), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' }); }

function credentials(target, writing) {
  const production = target === 'production';
  const mongoUri = production ? process.env[writing ? 'V121_PRODUCTION_WRITER_URI' : 'V121_PRODUCTION_READER_URI'] : process.env.V121_DISPOSABLE_URI;
  const expectedName = writing ? 'tapandwrap_app_prod' : 'tapwrap-v12-reader';
  const config = { ...runtimeSettings(process.env), databaseTarget: production ? 'production' : 'local', nodeEnv: production ? 'production' : 'test', mongoUri };
  const validation = validateDatabaseUri(mongoUri, { ...config, target: config.databaseTarget });
  if (production) {
    const uri = new URL(mongoUri);
    guard(uri.protocol === 'mongodb+srv:' && uri.hostname === authorizedHost && decodeURIComponent(uri.username) === expectedName,
      'Use the production SRV target and the scoped principal for this operation.');
  } else guard(process.env.NODE_ENV === 'test' && validation.disposableTest, 'Use the guarded disposable loopback replica set.');
  return { config, database: validation.dbName };
}

async function main() {
  const { values: args, positionals } = parseArgs({ options, allowPositionals: true });
  const [phase] = positionals;
  guard(positionals.length === 1 && ['snapshot', 'plan', 'init', 'apply', 'verify', 'rollback'].includes(phase), 'Choose snapshot, plan, init, apply, verify or rollback.');
  guard(['production', 'disposable'].includes(args.target), 'Set an explicit production or disposable target.');
  const production = args.target === 'production';
  const writing = ['init', 'apply', 'rollback'].includes(phase);
  const migration = await import('../src/catalog/v121-contents-migration.js');
  let envelope, plan, fence;
  if (['plan', 'apply', 'verify', 'rollback'].includes(phase)) {
    envelope = await read(args.snapshot);
    guard(envelope.target === args.target && digest(envelope.snapshot) === envelope.digest, 'Snapshot target or digest mismatch.');
    const approval = await read(args.approvals);
    guard(Array.isArray(approval.records) && approval.records.length > 0 && approval.records.every(row => row.approved === true), 'Provide individually approved contents records.');
    try {
      plan = migration.buildContentsPlan(envelope.snapshot, approval.records.map(({ approved, ...row }) => row));
    } catch { throw new GuardError('Contents approval does not match the reviewed, published identities and schema.'); }
    if (phase === 'plan') {
      await write(args.output, plan);
      console.log(JSON.stringify({ planDigest: plan.digest, operations: plan.operations.length, connected: false }));
      return;
    }
    guard(sha.test(args['expect-plan'] || '') && args['expect-plan'] === plan.digest && same(await read(args.plan), plan),
      'Provide the exact reviewed contents plan and digest.');
  }
  if (args['dry-run']) {
    console.log(JSON.stringify({ phase, target: args.target, connected: false, writes: false, ...(plan ? { planDigest: plan.digest, operations: plan.operations.length } : {}) }));
    return;
  }
  guard(args['confirm-read'] && (!production || args['confirm-production']) && (!writing || args['confirm-writes']), 'Connected work requires the explicit read, target and write confirmations.');
  const expectedReplicaSet = process.env.V121_EXPECT_REPLICA_SET;
  guard(expectedReplicaSet && (!production || expectedReplicaSet === 'atlas-13iois-shard-0'), 'Confirm the approved replica-set identity.');
  if (production && (writing || phase === 'snapshot')) {
    fence = await read(args.fence);
    const at = Date.parse(fence.verifiedAt), backupAt = Date.parse(fence.backupAt);
    guard(fence.host === authorizedHost && fence.database === 'tapandwrap_production' && fence.replicaSet === expectedReplicaSet
      && fence.writersPaused === true && fence.seoScheduledWritesPaused === true && fence.restoreVerified === true
      && sha.test(fence.backupDigest || '') && at <= backupAt && backupAt <= Date.now() && Date.now() - at < 6 * 3600000,
    'Provide current, independently checked writer-fence and protected backup/restore evidence.');
    if (envelope) guard(envelope.snapshot.fenceDigest === digest(fence) && Date.parse(envelope.snapshot.capturedAt) >= backupAt,
      'Capture a fresh snapshot after this fence and backup.');
  }
  const { config, database } = credentials(args.target, writing);
  const { default: mongoose } = await import('mongoose');
  const { captureV12Snapshot } = await import('../src/catalog/v12-migration.js');
  try {
    initializeDatabaseDns(config);
    await mongoose.connect(config.mongoUri, { dbName: database, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 6000, maxPoolSize: 2 });
    const connection = mongoose.connection;
    const hello = await connection.db.command({ hello: 1 }, { timeoutMS: 3500 });
    const identity = { host: new URL(config.mongoUri).hostname, replicaSet: hello.setName };
    guard(hello.setName === expectedReplicaSet && hello.logicalSessionTimeoutMinutes > 0 && (!writing || hello.isWritablePrimary), 'Connected replica set does not match the approved target.');
    if (envelope) guard(envelope.snapshot.host === identity.host && envelope.snapshot.replicaSet === identity.replicaSet && envelope.snapshot.database === database, 'Snapshot and connected identity differ.');
    if (phase === 'init') {
      assertDatabaseWriteAllowed(connection, config);
      const collection = migration.contentsReceiptsCollection;
      if (!await connection.db.listCollections({ name: collection }, { nameOnly: true }).hasNext())
        await connection.db.createCollection(collection);
    } else if (phase === 'snapshot') {
      const snapshot = await captureV12Snapshot(connection, config, { ...identity, capturedAt: new Date().toISOString(), ...(fence ? { fenceDigest: digest(fence) } : {}) });
      await write(args.output, { target: args.target, digest: digest(snapshot), snapshot });
    } else {
      guard(await connection.db.listCollections({ name: migration.contentsReceiptsCollection }, { nameOnly: true }).hasNext(), 'The additive receipts collection requires explicit initialization.');
      const operations = { plan, approvedDigest: args['expect-plan'], phase, fenceVerified: Boolean(fence),
        afterBatch: batch => console.log(JSON.stringify(batch)) };
      if (production) await migration.runProductionContentsMigration(config, identity, operations);
      else await migration.rehearseV121Migration(operations);
    }
    console.log(JSON.stringify({ phase, target: args.target, completed: true, operations: plan?.operations.length }));
  } finally { await mongoose.disconnect(); }
}

try { await main(); } catch (error) {
  console.error(error instanceof GuardError ? error.message : 'The guarded contents command failed. Check target, permissions, plan, receipts and merchant conflicts.');
  process.exitCode = 1;
}
