#!/usr/bin/env node
// ROA archive: read-only KO/EN JSON parity checker. Node >= 22.12; no dependencies.
import { readFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const FILES = ['pages', 'systems', 'timeline'];
const SYSTEM_KEYS = ['grades','gradeIntro','gradePrinciples','factors','serviceTypes','types','incidentIntro','incidentNote'];
const SHARED = new Set(['id','en','tone','label']);
const WORDS = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const TENS = ['twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
const WORD = `(?:${TENS.join('|')})(?:[- ](?:${WORDS.slice(1,10).join('|')}))?|${WORDS.join('|')}`;
const NUM = `(?:\\d+(?:\\.\\d+)?|${WORD})`;
const num = s => { const v=s.toLowerCase().replace(/-/g,' '); if (/^\d/.test(v)) return Number(v); if(WORDS.includes(v)) return WORDS.indexOf(v); const [a,b]=v.split(' '); return (TENS.indexOf(a)+2)*10+(b?WORDS.indexOf(b):0); };
const normalize = s => s.normalize('NFKC').replace(/[‐‑‒–—―−]/g,'-').replace(/\u00a0/g,' ').trim();
const yearKey = s => normalize(s).toLowerCase().replace(/\b(\d{3,4})\s*년대/g,'$1s').replace(/(\d{3,4})\s*년대/g,'$1s').replace(/(\d{3,4})\s*년/g,'$1').replace(/\s*(?:~|〜|～|\bto\b|부터)\s*/g,'-').replace(/까지/g,'').replace(/\s+/g,'');
const factorNames = [
 ['영향력','Impact'],['범용성','Versatility'],['자립성','Self-Reliance'],['안정성','Reliability'],['지속성','Endurance'],['운용 리스크','Operational Risk'],['대체 가능성','Availability of Alternatives'],['작전 기여도','Mission Contribution']
];
const serviceNames = [['정규 레인저','Regular Rangers'],['병행 레인저','Concurrent Rangers']];
const knownTitle = (s, pairs) => pairs.findIndex(pair=>pair.some(t=>normalize(t).toLowerCase()===normalize(s).toLowerCase()));

// Compare explicit facts, not prose. Numbers written in words are recognized in
// contextual patterns; indefinite articles and idioms such as "one of" are not.
export function facts(value, path='') {
  let s = normalize(value).toLowerCase().replace(/(\d),(?=\d{3}\b)/g,'$1');
  const found = new Set();
  const add = (kind, value) => found.add(`${kind}:${value}`);
  const take = (re, fn) => { s = s.replace(re, (...args) => { fn(...args); return ' '; }); };
  if (path.endsWith('.eyebrow')) { const m=s.match(/^(\d+)\s*\//); return m?[`section-number:${Number(m[1])}`]:[]; }
  const en = (pre, post='') => new RegExp(`${pre}(${NUM})${post}`, 'gi');
  // Accept shared or repeated labels in ranges: Grade 1–5, Grades 1 to Grade 5.
  for(const [label,koLabel] of [['grade','(?:등급|급)'],['type','(?:타입|형 사건)']]){
    take(new RegExp(`\\b${label}s?\\s*(${NUM})\\s*(?:-|~|to\\b|through\\b)\\s*(?:${label}s?\\s*)?(${NUM})\\b`,'gi'),(_,a,b)=>{add(label,num(a));add(label,num(b));});
    take(new RegExp(`(\\d+)\\s*(?:${koLabel})?\\s*(?:-|~|부터)\\s*(\\d+)\\s*${koLabel}`,'g'),(_,a,b)=>{add(label,Number(a));add(label,Number(b));});
  }
  take(en('\\bgrades?\\s*','\\b'),(_,n)=>add('grade',num(n)));
  take(/(\d+)\s*(?:등급|급)(?!격)/g,(_,n)=>add('grade',Number(n)));
  take(en('\\btypes?\\s*','\\b'),(_,n)=>add('type',num(n)));
  take(/(\d+)\s*(?:타입|형 사건)/g,(_,n)=>add('type',Number(n)));
  take(en('(?:\\b|(?<=\\d))','\\s*(?:%|percent\\b|per cent\\b|퍼센트)'),(_,n)=>add('percent',num(n)));
  // Years / decades in prose; timeline.year itself is checked separately.
  take(/\b(\d{3,4})\s*s\b|(\d{3,4})\s*년대/g,(_,a,b)=>add('decade',Number(a??b)));
  take(/(\d{4})\s*년(?!대)/g,(_,n)=>add('number',Number(n)));
  // Context-specific team language: avoid treating "ability users alone" as one person.
  const team = /\[id=(?:formation|sdc|special-formation)\]|^timeline(?:\[|\.)/.test(path) || /\b(?:team|rangers?|personnel)\b|편성|전술조|레인저|인\s*1\s*조/.test(s);
  if(team){
    take(/(\d+)\s*인\s*1\s*조/g,(_,n)=>add('team-size',Number(n)));
    take(/(\d+)\s*인\s*이상/g,(_,n)=>add('team-min',Number(n)));
    take(/(\d+)\s*인\s*(?:페어|팀|조|편성)/g,(_,n)=>add('team-size',Number(n)));
    take(/\b(?:work(?:ing)? in pairs|(?:in )?pairs|paired teams|a pair of rangers)\b/g,()=>add('team-size',2));
    take(/두\s*명씩|두\s*명(?:으로|이)\s*(?:한\s*조|팀|조를)/g,()=>add('team-size',2));
    take(en('\\b','[- ]person\\s+(?:teams?|units?|groups?)\\b'),(_,n)=>add('team-size',num(n)));
    take(en('\\b','\\s*(?:or more|or above)\\b'),(_,n)=>add('team-min',num(n)));
    take(en('\\b','\\s*(?:rangers?|people|persons?|members?)\\b'),(_,n)=>add('team-size',num(n)));
    take(/단독\s*(?:임무|배치|출동|작전)|\b(?:a single ranger|a ranger alone|solo missions?|solo deployment)\b/g,()=>add('team-size',1));
  }
  take(en('\\b','\\s*(?:years? old|[- ]year[- ]old)\\b'),(_,n)=>add('number',num(n)));
  take(en('\\b(?:at age |at |under |aged )','\\b'),(_,n)=>add('number',num(n)));
  take(/(?:만\s*)?(\d+)\s*세/g,(_,n)=>add('number',Number(n)));
  // All remaining Arabic numerals are compared, even in new fields/paragraphs.
  take(/\d+(?:\.\d+)?/g,n=>add('number',Number(n)));
  return [...found].sort();
}

const kind = v => v===null?'null':Array.isArray(v)?'array':typeof v;
const own=(v,k)=>Object.hasOwn(v,k);
const pretty = v=>JSON.stringify(v);
export function compareData(ko,en,{allowReflow=false}={}) {
  const errors=[]; const warnings=[];
  const error=(code,path,message)=>errors.push({code,path,message});
  const warn=(code,path,message)=>warnings.push({code,path,message});
  const diffFacts=(a,b,p)=>{const x=facts(a,p), y=facts(b,p);if(pretty(x)!==pretty(y))error('FACT',p,`KR ${pretty(x)} / EN ${pretty(y)}`);};
  function validateRequired(v,keys,p,lang){if(kind(v)!=='object'){error('SCHEMA',p,`${lang}: object required`);return;}for(const k of keys)if(!own(v,k))error('SCHEMA',`${p}.${k}`,`${lang}: required field missing`);}
  function keyed(a,b,p,key){
    const make=(arr,lang)=>{const m=new Map();for(let i=0;i<arr.length;i++){const v=arr[i];if(kind(v)!=='object'||!own(v,key)){error('KEY',`${p}[${i}]`,`${lang}: missing ${key}`);continue;}const raw=v[key];const ok=key==='grade'||key==='type'?Number.isInteger(raw)&&raw>0:typeof raw==='string'&&raw.trim()!=='';if(!ok){error('KEY',`${p}[${i}]`,`${lang}: invalid ${key}: ${pretty(raw)}`);continue;}const id=key==='year'?yearKey(raw):String(raw);if(m.has(id)){error('DUPLICATE',p,`${lang}: duplicate ${key}=${id}; use unique IDs for distinct records`);continue;}m.set(id,v);}return m;};
    const x=make(a,'KR'),y=make(b,'EN');
    for(const [id,v] of x){const q=`${p}[${key}=${id}]`;if(!y.has(id))error('MISSING_EN',q,'present in KR only');else walk(v,y.get(id),q);}
    for(const id of y.keys())if(!x.has(id))error('MISSING_KR',`${p}[${key}=${id}]`,'present in EN only');
    if(x.size===y.size&&[...x.keys()].every(k=>y.has(k))&&pretty([...x.keys()])!==pretty([...y.keys()]))warn('ORDER',p,'same IDs, different display order');
  }
  function walk(a,b,p){
    const ka=kind(a),kb=kind(b);if(ka!==kb){error('TYPE',p,`KR ${ka} / EN ${kb}`);return;}
    if(ka==='object'){
      for(const k of Object.keys(a)){if(!own(b,k))error('MISSING_EN',`${p}.${k}`,'field exists in KR only');else walk(a[k],b[k],`${p}.${k}`);}
      for(const k of Object.keys(b))if(!own(a,k))error('MISSING_KR',`${p}.${k}`,'field exists in EN only');return;
    }
    if(ka==='array'){
      const field=p.split('.').at(-1);
      if(field==='sections'||field==='departments')return keyed(a,b,p,'id');
      if(p==='systems.grades')return keyed(a,b,p,'grade');
      if(p==='systems.types')return keyed(a,b,p,'type');
      if(p==='timeline')return keyed(a,b,p,[...a,...b].some(v=>v&&own(v,'id'))?'id':'year');
      if([...a,...b].length&&[...a,...b].every(v=>kind(v)==='object'&&own(v,'id')))return keyed(a,b,p,'id');
      if(a.length!==b.length){
        if(allowReflow&&field==='paragraphs'&&a.length&&b.length&&[...a,...b].every(v=>typeof v==='string'&&v.trim())){warn('REFLOW',p,`KR ${a.length} / EN ${b.length}; manual review required`);diffFacts(a.join(' '),b.join(' '),p);return;}
        error('COUNT',p,`KR ${a.length} / EN ${b.length}`);
      }
      const names=p==='systems.factors'?factorNames:p==='systems.serviceTypes'?serviceNames:null;
      for(let i=0;i<Math.min(a.length,b.length);i++){
        if(names&&typeof a[i]?.title==='string'&&typeof b[i]?.title==='string'){
          const x=knownTitle(a[i].title,names),y=knownTitle(b[i].title,names);
          if(x>=0&&y>=0&&x!==y)error('IDENTITY',`${p}[${i}].title`,'known KR/EN item names refer to different entries');
          else if(x<0||y<0)warn('UNKEYED',`${p}[${i}].title`,'unrecognized title; compared by position, review identity manually');
        }
        walk(a[i],b[i],`${p}[${i}]`);
      }return;
    }
    if(ka==='string'){
      const field=p.split('.').at(-1);
      if(!a.trim()!==!b.trim()){error('EMPTY',p,'one language has empty text');return;}
      if(field==='year'){if(yearKey(a)!==yearKey(b))error('YEAR',p,`KR ${pretty(a)} / EN ${pretty(b)}`);return;}
      if(SHARED.has(field)){if(a!==b)error('VALUE',p,`KR ${pretty(a)} / EN ${pretty(b)}`);return;}
      diffFacts(a,b,p);return;
    }
    if(a!==b)error('VALUE',p,`KR ${pretty(a)} / EN ${pretty(b)}`);
  }
  for(const [lang,data] of [['KR',ko],['EN',en]]){
    validateRequired(data,FILES,'data',lang);
    if(kind(data.pages)!=='object')error('SCHEMA','pages',`${lang}: object required`);
    else for(const [name,page] of Object.entries(data.pages)){
      const p=`pages.${name}`;validateRequired(page,['en','title','kicker','lead','sections'],p,lang);
      if(!Array.isArray(page?.sections))error('SCHEMA',`${p}.sections`,`${lang}: array required`);
      else for(const [i,s] of page.sections.entries()){
        const q=`${p}.sections[${i}]`;validateRequired(s,['id','title','eyebrow','paragraphs','tone'],q,lang);
        if(!Array.isArray(s?.paragraphs)||s.paragraphs.some(v=>typeof v!=='string'||!v.trim()))error('SCHEMA',`${q}.paragraphs`,`${lang}: nonblank string array required (empty array allowed)`);
        if(s&&own(s,'departments')){if(!Array.isArray(s.departments))error('SCHEMA',`${q}.departments`,`${lang}: array required`);else for(const [j,d] of s.departments.entries())validateRequired(d,['id','title','paragraphs'],`${q}.departments[${j}]`,lang);}
      }
    }
    validateRequired(data.systems,SYSTEM_KEYS,'systems',lang);
    for(const k of SYSTEM_KEYS)if(k!=='incidentNote'&&!Array.isArray(data.systems?.[k]))error('SCHEMA',`systems.${k}`,`${lang}: array required`);
    for(const [k,fields] of [['grades',['grade','description']],['types',['type','label','description']],['factors',['title','description']],['serviceTypes',['title','paragraphs']]])if(Array.isArray(data.systems?.[k]))data.systems[k].forEach((v,i)=>validateRequired(v,fields,`systems.${k}[${i}]`,lang));
    if(!Array.isArray(data.timeline))error('SCHEMA','timeline',`${lang}: array required`);
    else data.timeline.forEach((v,i)=>{validateRequired(v,['year','title','description','major'],`timeline[${i}]`,lang);if(v&&typeof v.major!=='boolean')error('SCHEMA',`timeline[${i}].major`,`${lang}: boolean required`);});
  }
  for(const f of FILES)walk(ko[f],en[f],f);
  return {errors,warnings};
}

export async function loadData(root){
  const languages=await Promise.all(['','en'].map(async lang=>Object.fromEntries(await Promise.all(FILES.map(async f=>{const p=join(root,'src','data',lang,`${f}.json`);try{return [f,JSON.parse((await readFile(p,'utf8')).replace(/^\uFEFF/,''))];}catch(e){throw new Error(`${p}: ${e.message}`);}})))));
  return {ko:languages[0],en:languages[1]};
}

function selfTest(ko,en,options){
  const baseline=compareData(ko,en,options);const baselineKeys=new Set(baseline.errors.map(e=>`${e.code}:${e.path}`));
  const sec=(data,page,id)=>data.pages[page].sections.find(s=>s.id===id);
  const department=data=>sec(data,'organizations','special-formation').departments;
  const tests=[];
  function test(name,mutate,code,path){const k=structuredClone(ko),e=structuredClone(en);mutate(k,e);const r=compareData(k,e,options);const newErrors=r.errors.filter(x=>!baselineKeys.has(`${x.code}:${x.path}`));if(code){assert(newErrors.some(x=>x.code===code&&x.path.includes(path)),`${name}: expected ${code} at ${path}; got ${JSON.stringify(newErrors)}`);}else assert.equal(newErrors.length,0,`${name}: ${JSON.stringify(newErrors)}`);tests.push(name);console.log(`PASS ${name}`);}
  test('translated prose / word order / number spelling',(_k,e)=>{e.pages.ability.title='Approximately two percent of the global population';sec(e,'ranger','formation').paragraphs[0]='ROA matches partners by abilities, grades, experience, compatibility and the nature of each incident. Rangers normally operate in two-person teams.';},null);
  test('normal grade/type range notation',(_k,e)=>{e.systems.gradeIntro[0]='Rangers are classified into Grades 1–5.';e.systems.incidentIntro[1]='The scale runs from Type one through five. Lower numbers indicate greater danger.';},null);
  test('normal section order change',(_k,e)=>{e.pages.world.sections.reverse();},null);
  test('missing page',(_k,e)=>{delete e.pages.alien;},'MISSING_EN','pages.alien');
  test('missing section',(_k,e)=>{e.pages.world.sections=e.pages.world.sections.filter(s=>s.id!=='anomaly');},'MISSING_EN','id=anomaly');
  test('missing department',(_k,e)=>{department(e).splice(department(e).findIndex(d=>d.id==='special-processing'),1);},'MISSING_EN','id=special-processing');
  test('duplicate section ID',(_k,e)=>{e.pages.world.sections.push(structuredClone(e.pages.world.sections[0]));},'DUPLICATE','pages.world.sections');
  test('missing KR field',(k)=>{delete k.pages.world.lead;},'MISSING_KR','pages.world.lead');
  if(!options.allowReflow)test('missing paragraph',(_k,e)=>{sec(e,'alien','hybrids').paragraphs.pop();},'COUNT','id=hybrids');
  test('empty translated text',(_k,e)=>{sec(e,'world','overview').paragraphs[0]=' ';},'EMPTY','id=overview');
  test('population 2% -> 3%',(_k,e)=>{e.pages.ability.title='About 3%';},'FACT','pages.ability.title');
  test('service age 19 -> 20',(_k,e)=>{sec(e,'ranger','service').paragraphs[0]=sec(e,'ranger','service').paragraphs[0].replace(/19/,'20');},'FACT','id=service');
  test('retirement age 60 -> 65',(_k,e)=>{sec(e,'ranger','service').paragraphs[0]=sec(e,'ranger','service').paragraphs[0].replace(/60/,'65');},'FACT','id=service');
  test('pair -> three-person team',(_k,e)=>{sec(e,'ranger','formation').paragraphs[0]='Rangers work in three-person teams.';},'FACT','id=formation');
  test('minimum team size three -> four',(_k,e)=>{sec(e,'ranger','formation').paragraphs[1]='A Ranger alone or a team of four or more.';},'FACT','id=formation');
  test('grade key changed',(_k,e)=>{e.systems.grades[0].grade=99;},'MISSING_EN','grade=1');
  test('missing grade record',(_k,e)=>{e.systems.grades.pop();},'MISSING_EN','grade=5');
  test('type key changed',(_k,e)=>{e.systems.types[0].type=99;},'MISSING_EN','type=1');
  test('type label changed',(_k,e)=>{e.systems.types[0].label='LOW';},'VALUE','type=1');
  test('prose Grade and Type swapped',(_k,e)=>{sec(e,'ranger','formation').paragraphs[2]='A Grade 1 Ranger can resolve a Type 3 incident.';},'FACT','id=formation');
  test('timeline year changed',(_k,e)=>{e.timeline.find(t=>t.year==='1940s').year='1930s';},'MISSING_EN','year=1940s');
  test('timeline event missing',(_k,e)=>{e.timeline.pop();},'MISSING_EN','year=1960s');
  test('timeline major flag changed',(_k,e)=>{e.timeline.find(t=>t.year==='1950s').major=false;},'VALUE','year=1950s');
  test('missing service type',(_k,e)=>{e.systems.serviceTypes.pop();},'COUNT','systems.serviceTypes');
  test('missing grading factor',(_k,e)=>{e.systems.factors.pop();},'COUNT','systems.factors');
  test('normal year typography',(_k,e)=>{e.timeline[0].year='1500s – 1600s';},null);
  console.log(`Self-test: ${tests.length}/${tests.length} passed (in-memory mutations only).`);
}

async function main(){
  const args=process.argv.slice(2);let root=resolve(dirname(fileURLToPath(import.meta.url)),'..');let allowReflow=false,runTests=false;
  for(let i=0;i<args.length;i++){switch(args[i]){case '--root':if(!args[i+1]||args[i+1].startsWith('--'))throw new Error('--root requires a directory');root=resolve(args[++i]);break;case '--allow-reflow':allowReflow=true;break;case '--self-test':runTests=true;break;case '--help':console.log('Usage: node scripts/verify-data.mjs [--root PATH] [--self-test] [--allow-reflow]');return;default:throw new Error(`Unknown option ${args[i]}`);}}
  const {ko,en}=await loadData(root);const options={allowReflow};const r=compareData(ko,en,options);
  for(const w of r.warnings)console.warn(`WARN [${w.code}] ${w.path}: ${w.message}`);
  for(const e of r.errors)console.error(`FAIL [${e.code}] ${e.path}: ${e.message}`);
  console.log(`ROA data parity: ${r.errors.length} error(s), ${r.warnings.length} warning(s).`);
  if(runTests)selfTest(ko,en,options);
  if(r.errors.length)process.exitCode=1;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(`ERROR: ${e.message}`);process.exitCode=2;});
