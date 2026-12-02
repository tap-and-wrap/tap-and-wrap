import { parseArgs } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, realpath, writeFile } from 'node:fs/promises';
import { validateDatabaseUri, databaseDiagnostic } from '../src/config/database-safety.js';
import { runtimeSettings } from '../src/config/deployment.js';
import { initializeDatabaseDns } from '../src/config/database-dns.js';
import { buildV12Plan, digest, same, verifyV12State } from '../src/catalog/v12-migration-plan.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const approvedHost = 'taw-production.oialf4z.mongodb.net';
const projectData = path.join(root, 'local-data');
const options = {
  target: { type: 'string' }, snapshot: { type: 'string' }, output: { type: 'string' }, plan: { type: 'string' },
  'expect-plan': { type: 'string' }, 'confirm-read': { type: 'boolean' }, 'confirm-writes': { type: 'boolean' },
  'confirm-production': { type: 'boolean' }, 'dry-run': { type: 'boolean' },
};
class ArgumentError extends Error {}
function requireArgument(condition, message) {
  if (!condition) throw new ArgumentError(message);
}
function within(parent, child) {
  const relative = path.relative(parent, child);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}
async function dataFile(value, output = false) {
  requireArgument(value && path.extname(value) === '.json', 'Use a JSON file beneath the project local-data directory.');
  const destination = path.resolve(value);
  requireArgument(within(projectData, destination), 'The operational file must be beneath local-data.');
  const base = await realpath(projectData);
  requireArgument(within(await realpath(root), base) && path.basename(base) === 'local-data', 'The local-data directory must resolve inside the project.');
  const actual = await realpath(output ? path.dirname(destination) : destination);
  requireArgument(actual === base || within(base, actual), 'The operational file resolves outside local-data.');
  return destination;
}
async function loadJson(value) {
  return JSON.parse((await readFile(await dataFile(value), 'utf8')).replace(/^\uFEFF/, ''));
}
async function writeJson(file, value) {
  const destination = await dataFile(file, true);
  await writeFile(destination, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
}

async function connect(target, phase) {
  requireArgument(process.env.DATABASE_TARGET === target, 'DATABASE_TARGET must explicitly match --target.');
  const configuration = {
    ...runtimeSettings(process.env), nodeEnv: process.env.NODE_ENV || 'development',
    databaseTarget: target, mongoUri: process.env.MONGODB_URI || '',
  };
  const validated = validateDatabaseUri(configuration.mongoUri, { ...configuration, target });
  const host = new URL(configuration.mongoUri).hostname;
  requireArgument(target !== 'production' || host === approvedHost, 'The production URI must use the audited Atlas SRV host.');
  requireArgument(target !== 'production' || new URL(configuration.mongoUri).protocol === 'mongodb+srv:', 'The production URI must use Atlas SRV discovery.');
  requireArgument(target !== 'staging' || host === process.env.V12_STAGING_DATABASE_HOST, 'Set V12_STAGING_DATABASE_HOST to the intended staging host.');
  process.env.TAP_WRAP_SKIP_DOTENV = 'true';
  const { default: mongoose } = await import('mongoose');
  try {
    initializeDatabaseDns(configuration);
    await mongoose.connect(configuration.mongoUri, { dbName: validated.dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 6000, maxPoolSize: 2 });
    const hello = await mongoose.connection.db.command({ hello: 1 }, { timeoutMS: 3500 });
    requireArgument(typeof hello.setName === 'string' && hello.setName && hello.logicalSessionTimeoutMinutes > 0, 'The workflow requires a replica set with transactions.');
    if (target === 'production' || target === 'staging')
      requireArgument(process.env.V12_EXPECT_REPLICA_SET === hello.setName, 'V12_EXPECT_REPLICA_SET must match the connected replica set.');
    if (phase === 'apply' || phase === 'rollback') requireArgument(hello.isWritablePrimary === true, 'Writes require the replica-set primary.');
    return { mongoose, configuration, identity: { host, cluster: target === 'production' ? 'taw-production' : target, replicaSet: hello.setName } };
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
}

async function main() {
  const { values, positionals } = parseArgs({ options, allowPositionals: true });
  const [phase] = positionals;
  const { target } = values;
  requireArgument(positionals.length === 1 && ['snapshot', 'plan', 'apply', 'rollback', 'verify'].includes(phase), 'Choose snapshot, plan, apply, rollback or verify.');
  requireArgument(['local', 'staging', 'production'].includes(target), 'Supply --target local, staging or production.');
  let snapshot, plan;
  if (phase !== 'snapshot') {
    const envelope = await loadJson(values.snapshot);
    snapshot = envelope.snapshot;
    requireArgument(snapshot && digest(snapshot) === envelope.snapshotDigest, 'Snapshot digest does not match the file.');
    try { plan = buildV12Plan(snapshot, target); }
    catch (error) { throw new ArgumentError('Catalogue plan rejected: ' + error.message); }
    if (phase === 'plan') {
      if (values.output) await writeJson(values.output, plan);
      const { operations, ...report } = plan;
      console.log(JSON.stringify({ ...report, operationCount: operations.length }, null, 2));
      return;
    }
    const reviewed = await loadJson(values.plan);
    requireArgument(same(reviewed, plan) && values['expect-plan'] === plan.planDigest, 'Provide the exact reviewed plan and its digest.');
  }
  if (values['dry-run']) {
    console.log(JSON.stringify({ phase, target, connected: false, writes: false, ...(plan ? { planDigest: plan.planDigest, operationCount: plan.operations.length } : {}) }));
    return;
  }
  requireArgument(values['confirm-read'] === true, 'Connected operations require --confirm-read.');
  requireArgument(target !== 'production' || values['confirm-production'] === true, 'Production access requires --confirm-production.');
  if (phase === 'apply' || phase === 'rollback')
    requireArgument(values['confirm-writes'] === true, 'Mutation requires --confirm-writes.');
  if (phase === 'snapshot') await dataFile(values.output, true);
  const connection = await connect(target, phase);
  const { mongoose, configuration, identity } = connection;
  const { captureV12Snapshot, runV12Migration, V12MigrationError } = await import('../src/catalog/v12-migration.js');
  try {
    if (snapshot) requireArgument(snapshot.host === identity.host && snapshot.cluster === identity.cluster && snapshot.replicaSet === identity.replicaSet, 'Connected target does not match the recorded snapshot.');
    if (phase === 'snapshot') {
      const payload = await captureV12Snapshot(mongoose.connection, configuration, identity);
      const snapshotDigest = digest(payload);
      await writeJson(values.output, { snapshotDigest, snapshot: payload });
      console.log(JSON.stringify({ snapshotDigest, products: payload.products.length, categories: payload.categories.length, addresses: payload.addresses.length, components: payload.components.length }));
      return;
    }
    const result = await runV12Migration(mongoose.connection, configuration, plan, snapshot, phase, row => console.log(JSON.stringify(row)));
    if (phase === 'verify') {
      const current = await captureV12Snapshot(mongoose.connection, configuration, identity);
      const replan = buildV12Plan(current, target);
      try { verifyV12State(snapshot, current, plan); }
      catch (error) { throw new ArgumentError(error.message); }
      requireArgument(replan.operations.length === 0, 'Current catalogue has pending planning operations.');
      Object.assign(result, { protectedCatalogueFieldsMatch: true, idempotent: true, counts: replan.counts, memberships: replan.memberships });
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof V12MigrationError) throw new ArgumentError(error.message);
    throw error;
  } finally {
    await mongoose.disconnect();
  }
}

try { await main(); }
catch (error) {
  console.error(error instanceof ArgumentError ? error.message : JSON.stringify(databaseDiagnostic(error)));
  process.exitCode = 1;
}
