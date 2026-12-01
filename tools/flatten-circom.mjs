import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const includeLine = /^([\t ]*include[\t ]+")([^"]+)("[\t ]*;)/gm;
const fileName = relative =>
  'lib_' + relative.replace(/[^A-Za-z0-9]/g, '_') + '_' +
  createHash('sha256').update(relative).digest('hex').slice(0, 12) + '.circom';

// Some circom2 WASI builds resolve nested relative includes against the main
// compiler input, not their originating library source. Rewrite the *actual*
// transitive include graph to unique filenames in one working directory.
export async function flattenCircom({libraryRoot,mainSource,outputDirectory}) {
  const lib=path.resolve(libraryRoot);
  await mkdir(outputDirectory,{recursive:true});
  const visited=new Set();
  function resolve(from,reference) {
    const absolute=path.resolve(path.dirname(from),reference);
    const relative=path.relative(lib,absolute);
    if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))
      throw Error(`Circom include escaped installed library: ${reference}`);
    return {absolute,relative:relative.split(path.sep).join('/')};
  }
  async function stage(absolute) {
    const relative=path.relative(lib,absolute).split(path.sep).join('/');
    if(visited.has(relative))return fileName(relative);
    visited.add(relative);
    const source=await readFile(absolute,'utf8');
    const includes=[...source.matchAll(includeLine)].map(m=>resolve(absolute,m[2]));
    for(const dependency of includes)await stage(dependency.absolute);
    const rewritten=source.replace(includeLine,(_,before,reference,after)=>
      before+fileName(resolve(absolute,reference).relative)+after);
    await writeFile(path.join(outputDirectory,fileName(relative)),rewritten);
    return fileName(relative);
  }
  const shaSource=path.join(lib,'sha256','sha256.circom');
  const shaFile=await stage(shaSource);
  const main=await readFile(mainSource,'utf8');
  const original='include "sha256.circom";';
  if(main.split(original).length!==2)throw Error('Expected exactly one SHA-256 include in lab circuit');
  await writeFile(path.join(outputDirectory,'header-digest.circom'),main.replace(original,`include "${shaFile}";`));
  return {main:'header-digest.circom',dependencyFiles:visited.size};
}
