import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('dist');
async function walk(dir){const files=[];for(const item of await readdir(dir,{withFileTypes:true})){const path=join(dir,item.name);files.push(...item.isDirectory()?await walk(path):[path]);}return files;}
const files=await walk(root);
const documents=new Map();
for(const path of files.filter(f=>f.endsWith('.html'))){documents.set(path,await readFile(path,'utf8'));}
for(const route of ['','world','ability','alien','ranger','organizations','archive','characters','ranger-id']) {
  const ko = documents.get(join(root,route,'index.html'));
  const en = documents.get(join(root,'en',route,'index.html'));
  assert(ko && en, `Missing language version: ${route}`);
  const path = route ? '/' + route + '/' : '/';
  const koreanOption = `<a href="${path}" lang="ko" hreflang="ko">한국어</a>`;
  const englishOption = `<a href="/en${path}" lang="en" hreflang="en">English</a>`;
  assert(ko.includes(englishOption) && en.includes(koreanOption), `Invalid language links: ${route}`);
  const anchors = html => [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(anchors(en), anchors(ko), `Mismatched sections: ${route}`);
  assert.doesNotMatch(en.replace(koreanOption, ''), /[가-힣]/, `Untranslated text: ${route}`);
}
// The department picker and the exported card must use the directory's localized names.
for (const lang of ['ko', 'en']) {
  const base = lang === 'en' ? join(root, 'en') : root;
  const directory = documents.get(join(base, 'organizations/index.html'));
  const builder = documents.get(join(base, 'ranger-id/index.html'));
  const departments = [...directory.matchAll(/id="department-([^"]+)">([^<]+)</g)];
  assert(departments.length, `Missing department directory: ${lang}`);
  const picker = builder.match(/<select id="id-affiliation"[^>]*>([\s\S]*?)<\/select>/)?.[1];
  assert(picker, `Missing Ranger ID affiliation picker: ${lang}`);
  const choices = [...picker.matchAll(/<option value="([^"]*)" data-card-label="([^"]*)">([^<]*)<\/option>/g)];
  assert.deepEqual(choices.map(([, id, card, title]) => [id, card, title]), [
    ['', '', lang === 'en' ? 'None' : '없음'],
    ...departments.map(([, id, title]) => [id, title, title]),
    ['sdc', 'SDC', 'SDC'],
  ], `Ranger ID affiliations differ from the directory: ${lang}`);
}
for(const [path,html] of documents){
  const lang = path.startsWith(join(root, 'en') + '/') ? 'en' : 'ko';
  const switcher = html.match(/<details class="language-switch"[^>]*>([\s\S]*?)<\/details>/)?.[1];
  assert(switcher, `Missing language dropdown: ${path}`);
  assert.equal(switcher.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1], lang === 'ko' ? 'KR' : 'EN', `Wrong language trigger: ${path}`);
  assert.match(switcher, new RegExp(`<a [^>]*lang="${lang}"[^>]*aria-current="true"`), `Wrong selected language: ${path}`);
  assert.match(html, new RegExp(`<html[^>]*lang="${lang}"`), `Incorrect language: ${path}`);
  assert.match(html,/<title>[^<]+<\/title>/,`Missing title: ${path}`);
  assert.match(html,/<meta name="description" content="[^"]+"/,`Missing description: ${path}`);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length,`Duplicate IDs: ${path}`);
  for(const match of html.matchAll(/\b(?:href|src)="([^"<>]+)"/g)){
    const ref=match[1];if(/^(?:https?:|data:|mailto:|tel:)/.test(ref))continue;
    const [pathname,hash]=ref.split('#');
    if(!pathname&&!hash)continue;
    let target=pathname?resolve(root,'.'+pathname.split('?')[0]):path;
    if(pathname.endsWith('/')) target=join(target,'index.html');
    assert(target.startsWith(root),`Reference outside output: ${ref}`);
    if(pathname) await stat(target).catch(()=>assert.fail(`Broken local reference ${ref} in ${path}`));
    if(hash&&documents.has(target)) assert(documents.get(target).includes(`id="${hash}"`),`Broken anchor ${ref} in ${path}`);
  }
  for(const match of html.matchAll(/<img\b[^>]*>/g)) assert.match(match[0],/\balt="[^"]*"/,`Missing image alternative: ${path}`);
  assert(!html.includes('character-slug')&&!html.includes('record-slug'),`Draft template leaked: ${path}`);
}
const sitemap=await readFile(join(root,'sitemap.xml'),'utf8');
if(process.env.SITE_URL) assert(sitemap.includes(process.env.SITE_URL),'Missing sitemap origin');
assert(!sitemap.includes('undefined'),'Invalid sitemap entry');
const total=(await Promise.all(files.map(f=>stat(f)))).reduce((sum,s)=>sum+s.size,0);
console.log(`Verified ${documents.size} HTML pages, all internal links/anchors/assets, metadata and draft exclusion. Output: ${Math.round(total/1024)} KB.`);
