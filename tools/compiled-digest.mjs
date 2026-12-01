import {readFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileHash} from './setup-files.mjs';

export async function stagedSourceHash(directory) {
  const hash=createHash('sha256');
  for(const name of (await readdir(directory)).filter(x=>x.endsWith('.circom')).sort()) {
    hash.update(name+'\0');hash.update(await readFile(path.join(directory,name)));hash.update('\0');
  }
  return hash.digest('hex');
}

// Old 0.4.5 reports contain artifact hashes but no source digest. Accept that
// migration only when explicitly requested, and rerun witness checks afterward.
export async function selectCompiledDigest({root,buildDirectory,stagedDirectory,sourceHash,report,circuitId,allowLegacy=false,compile,log=console.log}) {
  let reason='No matching completed preflight';
  if(report?.passed===true&&report.circuitId===circuitId) {
    const sourceMatches=report.sourceSha256===sourceHash;
    const legacyAllowed=allowLegacy&&report.sourceSha256===undefined;
    if(sourceMatches||legacyAllowed) {
      const directory=path.resolve(root,report.artifactDirectory??path.relative(root,buildDirectory));
      const relative=path.relative(buildDirectory,directory);
      if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Compiled digest checkpoint escaped its build directory');
      const r1cs=path.join(directory,'header-digest.r1cs'),wasm=path.join(directory,'header-digest_js','header-digest.wasm');
      try {
        if(await fileHash(r1cs)===report.r1csSha256&&await fileHash(wasm)===report.wasmSha256) {
          log('[digest] Reusing hash-matched compiled R1CS/WASM; Circom will NOT run');
          if(legacyAllowed)log('[digest] Migrating 0.4.5 artifact checkpoint; all witness checks will run again');
          return {r1cs,wasm,directory,reused:true,legacyMigration:legacyAllowed};
        }
        reason='A previous compiler run changed an artifact after preflight';
      }catch(e){if(e.code!=='ENOENT')throw e;reason='A compiled checkpoint artifact is missing';}
    }else{reason='Circuit sources differ from the completed checkpoint';}
  }
  log('[digest] '+reason+'. Compiling ONCE in a fresh directory; old artifacts stay untouched');
  // The staging directory is unique and has never contained compiler output.
  await compile(stagedDirectory);
  return {r1cs:path.join(stagedDirectory,'header-digest.r1cs'),wasm:path.join(stagedDirectory,'header-digest_js','header-digest.wasm'),directory:stagedDirectory,reused:false,legacyMigration:false};
}
