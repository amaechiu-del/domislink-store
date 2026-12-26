import {test} from 'node:test';
import {equal,rejects} from 'node:assert/strict';
import {mkdir,mkdtemp,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyPreview} from './verify-pages-preview.mjs';

const rootTag='<div id="root"></div>';
const jsTag='<script type="module" src="/assets/index-test.js"></script>';
async function fixture(t, html) {
  const root=await mkdtemp(join(tmpdir(),'store-pages-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'assets'));
  if(html!==null) await writeFile(join(root,'index.html'),html);
  return root;
}
test('accepts the Store entry and its generated assets',async t=>{
  const root=await fixture(t,rootTag+jsTag+'<link rel="stylesheet" href="/assets/index-test.css">');
  await writeFile(join(root,'assets','index-test.js'),'export {}');
  await writeFile(join(root,'assets','index-test.css'),'body{}');
  equal((await verifyPreview(root)).assets.length,2);
});
test('fails a wrong output directory before upload',async t=>{
  await rejects(verifyPreview(await fixture(t,null)),/index\.html/);
});
test('fails an index with a missing generated JS file',async t=>{
  await rejects(verifyPreview(await fixture(t,rootTag+jsTag)),/index-test\.js/);
});
test('does not accept a placeholder index with no compiled JS',async t=>{
  await rejects(verifyPreview(await fixture(t,rootTag)),/JavaScript entry missing/);
});
test('rejects the Vite source entry instead of shipping it as a built file',async t=>{
  await rejects(verifyPreview(await fixture(t,rootTag+'<script type="module" src="/src/main.jsx"></script>')),/Unexpected build asset path/);
});
test('rejects a generated asset resolving outside dist',{skip:process.platform==='win32'},async t=>{
  const root=await fixture(t,rootTag+jsTag);
  const outside=await fixture(t,null);
  await writeFile(join(outside,'a.js'),'export {}');
  await symlink(join(outside,'a.js'),join(root,'assets','index-test.js'));
  await rejects(verifyPreview(root),/inside the output directory/);
});
