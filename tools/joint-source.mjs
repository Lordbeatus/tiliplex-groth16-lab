import {readFile,readdir} from 'node:fs/promises';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';import path from 'node:path';
export async function jointSourceHash(){
  const root=fileURLToPath(new URL('../src/joint/',import.meta.url)),h=createHash('sha256');
  for(const name of (await readdir(root)).filter(n=>n.endsWith('.mjs')).sort()){h.update(name+'\0');h.update(await readFile(path.join(root,name)));h.update('\0');}
  return h.digest('hex');
}
