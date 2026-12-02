import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { planGifting } from '../src/catalog/plan-gifting.js';
try {
  const {values} = parseArgs({options:{snapshot:{type:'string'},target:{type:'string'},'dry-run':{type:'boolean'}}});
  if (!values.snapshot || !values.target) throw new Error('Supply --snapshot FILE and --target local, staging or production.');
  const snapshot = JSON.parse((await readFile(values.snapshot,'utf8')).replace(/^\uFEFF/,''));
  console.log(JSON.stringify(planGifting(snapshot,values.target),null,2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
