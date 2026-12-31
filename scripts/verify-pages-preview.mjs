import {readFile,realpath,stat} from 'node:fs/promises';
import {isAbsolute,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

// Check the artifact without connecting to Cloudflare or running a deployment.
export async function verifyPreview(outputDir) {
  const root=await realpath(outputDir);
  const entry=await realpath(resolve(root,'index.html'));
  const inside=(path)=>{
    const d=relative(root,path);
    return d!=='' && d!=='..' && !d.startsWith('..'+sep) && !isAbsolute(d);
  };
  if (!inside(entry)) throw new Error('index.html points outside the output directory');
  const html=await readFile(entry,'utf8');
  if (!/<(?:div|main)\b[^>]*\bid=["']root["']/i.test(html)) throw new Error('Store app root missing');
  const tags=[...html.matchAll(/<(script|link)\b[^>]*>/gi)].map(match=>match[0]);
  const paths=tags.flatMap(tag=>{
    const attrs=Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(([,key,value])=>[key.toLowerCase(),value]));
    if (/^<script\b/i.test(tag) && attrs.type==='module') return attrs.src?[{url:attrs.src,module:true}]:[];
    return attrs.rel==='stylesheet'&&attrs.href?[{url:attrs.href,module:false}]:[];
  });
  for(const {url:asset,module} of paths){
    if(!(module ? /^\/?assets\/[\w.-]+\.m?js(?:[?#].*)?$/i : /^\/?assets\/[\w.-]+\.css(?:[?#].*)?$/i).test(asset)) throw new Error('Unexpected build asset path: '+asset);
    const path=await realpath(resolve(root,asset.replace(/^\//,'').split(/[?#]/,1)[0]));
    if(!inside(path) || !(await stat(path)).isFile()) throw new Error('Build asset is not a file inside the output directory: '+asset);
  }
  if (!paths.some(asset=>asset.module)) throw new Error('Built JavaScript entry missing');
  return {entry:'index.html',assets:[...new Set(paths.map(asset=>asset.url))]};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await verifyPreview(process.argv[2]??'apps/web/dist'))); }
  catch(error){ console.error('Store Pages preview verification failed: '+error.message);process.exitCode=1; }
}
