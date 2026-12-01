import { readFile } from 'node:fs/promises';import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
try{
  const {checkFixtures}=await import('./fixture-suite.mjs');
  const m=JSON.parse(await readFile('fixtures/manifest.json','utf8'));
  await checkFixtures(m);
  process.exit(0);
}catch(e){console.error('CRYPTO CHECK BLOCKED OR FAILED: '+e.message);process.exit(2);}
