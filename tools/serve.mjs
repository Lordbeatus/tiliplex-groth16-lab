import http from 'node:http';import https from 'node:https';
import fs from 'node:fs';import fsp from 'node:fs/promises';import path from 'node:path';import {fileURLToPath}from'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const host=process.env.LAB_HOST??'127.0.0.1',port=Number(process.env.LAB_PORT??8081);
const mime={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.bin':'application/octet-stream'};
const handler=async(req,res)=>{try{
  let pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(pathname==='/'){res.writeHead(302,{Location:'/web/'});res.end();return;}
  if(pathname==='/web/')pathname='/web/index.html';
  if(!/^\/(web|src|vendor|fixtures)\//.test(pathname))throw Error('Not served');
  const file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root)||!mime[path.extname(file)])throw Error('Not served');
  const bytes=await fsp.readFile(file);
  res.writeHead(200,{'Content-Type':mime[path.extname(file)],'Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'});res.end(bytes);
}catch{res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found. Prepare the cryptographic artifacts with npm run prepare:lab.');}};
const tls=process.env.LAB_TLS_CERT&&process.env.LAB_TLS_KEY;
const server=tls?https.createServer({cert:fs.readFileSync(process.env.LAB_TLS_CERT),key:fs.readFileSync(process.env.LAB_TLS_KEY)},handler):http.createServer(handler);
server.listen(port,host,()=>console.log(`Lab: ${tls?'https':'http'}://${host}:${server.address().port}/web/\nPhysical iPhone requires trusted HTTPS. HTTP localhost is for the same desktop only.`));
