const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto'),vm=require('node:vm');
const {Store}=require('./store.cjs'),{reconcile,lessons}=require('./allineamento.cjs'),plan=require('./allineamento.json');
const snapshot=()=>JSON.parse(fs.readFileSync(path.join(__dirname,'dati/calendario-gestionale-completo.json')));
function previous(){const s=snapshot();delete s.allineamento;s.collections.mods=s.collections.mods.filter(m=>m.batch!==plan.id);return s;}
function engine(collections){const ctx=vm.createContext({console,document:{addEventListener(){}}});vm.runInContext(['data.js','rules.js','engine.js','app.js'].map(f=>fs.readFileSync(path.join(__dirname,'app',f),'utf8')).join('\n')+'\nthis.X={ST,bump,lezioni,DOCENTI,DOC,controlli,pCal,U};',ctx);Object.assign(ctx.X.ST,{mods:collections.mods,assenze:collections.assenze,sost:collections.sost,regole:collections.regole,docOv:Object.fromEntries(collections.docenti.map(d=>[d.id,d]))});ctx.X.bump();return ctx.X;}
const canonical=d=>d.lezioni.map(l=>({id:l.id,weekday:l.weekday,start:l.start,end:l.end,subject:l.subject,year:l.year,class:l.class,teacher:l.teacher,room:l.room,note:l.note||'',tracks:l.tracks||null,affiancaA:l.affiancaA||[],esercizi:!!l.esercizi,zoomUrl:l.zoomUrl||'',zoomPasscode:l.zoomPasscode||''})).sort((a,b)=>a.id.localeCompare(b.id));
test('Academy Linguistico 2/3: dieci lezioni, sessioni condivise e termine esplicito alle 18:00',()=>{
 const s=snapshot(),rows=lessons(s.collections),newRows=rows.filter(l=>l.anno==='2/3');
 assert.equal(newRows.length,10);assert.ok(newRows.every(l=>l.cal==='S'&&l.ind==='LINGUISTICO'&&l.tracks.length===1&&l.tracks[0]==='linguistico'));
 const expected=[[1,17,'ed','5'],[1,18,'aa','4'],[1,19,'ed','5'],[2,19,'gl','6'],[3,17,'lp','2'],[3,18,'aa','4'],[5,17,'aa','4'],[5,18,'mb','3'],[5,19,'mr','5'],[5,20,'mr','5']];
 assert.deepEqual(newRows.map(l=>[l.g,l.h,l.doc,l.aula]),expected);
 const art=newRows.find(l=>l.g===3&&l.h===17);assert.equal(art.end,'18:00');assert.match(art.materia,/STORIA DELL.*ARTE.*FILOSOFIA/);
 const access=require('../accessi-zoom.cjs').tabella;
 for(const l of newRows){const a=access['AULA '+l.aula+'|'+l.h+':00'];assert.ok(l.zoomUrl===a.link&&l.zoomPasscode===a.passcode,'Accesso aula/orario corretto');}
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'janus-academy-'));
 try{fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify(s.collections));cp.execFileSync(process.execPath,[path.join(__dirname,'app/studenti/genera-studenti.js'),path.join(dir,'state.json'),dir]);
 const students=JSON.parse(fs.readFileSync(path.join(dir,'sera.json'))),teachers=JSON.parse(fs.readFileSync(path.join(dir,'docenti.json')));
 assert.equal(students.lezioni.filter(l=>l.year==='2/3 ANNO').length,10);assert.equal(students.lezioni.find(l=>l.id===art.id).end,'18:00');assert.equal(teachers.serale.find(l=>l.id===art.id).end,'18:00');
 for(const l of newRows)assert.equal(teachers.serale.filter(t=>t.id===l.id).length,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 assert.equal(engine(s.collections).controlli().filter(i=>i.sev==='err').length,0);
});
test('LES 1/2: Economia politica e doppie scelte con accessi delle sessioni esistenti',()=>{
 const s=snapshot(),rows=lessons(s.collections),row=id=>rows.find(l=>l.id===id);
 assert.equal(row('A017'),undefined);assert.ok(row('L052').tracks.includes('les'));assert.equal(row('L052').doc,'lc');assert.equal(row('L052').aula,'7');
 assert.ok(row('L060').tracks.includes('les'));assert.equal(row('L060').h,10);assert.equal(row('L060').aula,'1');
 for(const id of ['L051','L059','A015'])assert.ok(row(id),'Opzione precedente conservata: '+id);
 const french=row('LJ20261102_LES_FRANCESE'),shared=row('L118');assert.equal(french.anno,'1/2');assert.equal(french.g,5);assert.equal(french.h,10);assert.equal(french.doc,'ed');assert.equal(french.aula,'5');
 assert.equal(french.zoomUrl,shared.zoomUrl);assert.equal(french.zoomPasscode,shared.zoomPasscode);assert.equal(rows.filter(l=>l.id===french.id).length,1);
 const prior={...s,allineamento:{id:'allineamento_20261030',stato:'completato'},collections:{...s.collections,mods:s.collections.mods.filter(m=>m.batch!==plan.id)}};
 assert.equal(reconcile(prior).report.stato,"completato");
 prior.collections.mods.push({id:'variazione_collega',tipo:'set',lessonId:'L060',creata:'2099-01-01',patch:{ind:'GRUPPO LOCALE'}});const conflict=reconcile(prior);assert.equal(conflict.report.stato,'conflitti');assert.deepEqual(conflict.collections,prior.collections);
});
test('allineamento completo e idempotente, con preservazione di storico, assenze, sostituzioni e proposte',()=>{
 const old=previous();old.collections.assenze.push({id:'assenza_locale',docenteId:'as',dal:'2026-10-09',al:'2026-10-09'});old.collections.sost.push({id:'sost_locale',data:'2026-10-09',map:{L001:'gd'}});old.collections.proposte.push({id:'proposta_locale',stato:'in attesa',azioni:[]});old.collections.docenti.push({id:'gd',matExtra:['materia locale']});
 old.collections.mods.push({id:'nota_locale',tipo:'set',lessonId:'L001',creata:'2099-01-01',patch:{note:'Nota locale da conservare'}});
 old.collections.mods.push({id:'nuova_locale',tipo:'add',lessonId:'LOCALE_EXTRA',creata:'2099-01-01',lezione:{g:1,h:14,anno:'5',materia:'INCONTRO LOCALE',ind:'MME',doc:null,aula:'',note:''}});
 const next=reconcile(old);assert.equal(next.report.stato,'completato');
 for(const k of ['assenze','sost','proposte','regole','docenti'])assert.deepEqual(next.collections[k],old.collections[k]);
 const migrated={...old,collections:next.collections,allineamento:next.report};const twice=reconcile(migrated);assert.equal(twice.changed,false);assert.deepEqual(twice.collections,next.collections);assert.equal(new Set(next.collections.mods.map(m=>m.id)).size,next.collections.mods.length);
 const active=engine(next.collections);assert.ok(active.DOCENTI.some(d=>d.id==='mr'&&d.nome==='Marianna Raia'));assert.ok(!active.DOCENTI.some(d=>d.id==='as'));assert.equal(active.DOC.as.nome,'Alessandra Sbucafratta');
 assert.equal(active.lezioni().find(l=>l.id==='L001').note,'Nota locale da conservare');assert.ok(active.lezioni().some(l=>l.id==='LOCALE_EXTRA'));
 assert.ok(active.pCal().includes('Marianna Raia'));assert.ok(!active.pCal().includes('Alessandra Sbucafratta'));assert.ok(active.lezioni().every(l=>l.doc!=='as'));
 const unchanged=previous();unchanged.allineamento={id:plan.id,stato:'completato'};unchanged.collections.mods.push({id:'dopo_allineamento',tipo:'set',lessonId:'L001',creata:'2099-01-01',patch:{aula:'9'}});assert.deepEqual(reconcile(unchanged).collections,unchanged.collections);
});
test('modifiche locali discordanti bloccano l’allineamento senza sovrascrivere alcuna collezione',()=>{
 const old=previous(),action=plan.actions.find(a=>a.tipo==='set'&&a.patch.materia&&a.before.materia!==a.patch.materia);
 old.collections.mods.push({id:'modifica_locale',tipo:'set',lessonId:action.lessonId,creata:'2099-01-01',patch:{materia:'Materia scelta dalla collega'}});
 const res=reconcile(old);assert.equal(res.report.stato,'conflitti');assert.ok(res.report.conflitti.some(c=>c.lessonId===action.lessonId&&c.campi.includes('materia')));assert.deepEqual(res.collections,old.collections);assert.equal(res.changed,false);
 const code=fs.readFileSync(path.join(__dirname,'server.cjs'),'utf8');assert.match(code,/allineamento\?\.stato==='conflitti'/);
});
test('archivio già esistente: backup, migrazione una sola volta e mantenimento del marcatore dopo i salvataggi',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'janus-migrazione-'));try{const old=previous();old.revision=12;fs.writeFileSync(path.join(dir,'stato.json'),JSON.stringify(old));const store=new Store(dir,path.join(__dirname,'importazione')),after=store.read();assert.equal(after.revision,13);assert.equal(after.allineamento.stato,'completato');assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'backup/stato-12.json'))),old);assert.equal(new Store(dir,path.join(__dirname,'importazione')).read().revision,13);const cols=structuredClone(after.collections);cols.proposte.push({id:'nuova',stato:'in attesa',azioni:[]});store.save(13,cols);assert.equal(new Store(dir,path.join(__dirname,'importazione')).read().revision,14);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('tutte le lezioni esportate coincidono con i calendari pubblicati, inclusi link e passcode',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'janus-confronto-'));try{
 const state=snapshot(),file=path.join(dir,'collections.json');fs.writeFileSync(file,JSON.stringify(state.collections));cp.execFileSync(process.execPath,[path.join(__dirname,'app/studenti/genera-studenti.js'),file,dir],{stdio:'pipe'});
 const expected=require('./allineamento-verifica.json');for(const n of ['mattina','sera']){const d=JSON.parse(fs.readFileSync(path.join(dir,n+'.json')));assert.equal(d.lezioni.length,expected.conteggi[n]);assert.equal(crypto.createHash('sha256').update(JSON.stringify(canonical(d))).digest('hex'),expected.sha256[n]);assert.equal(new Set(d.lezioni.map(l=>l.id)).size,d.lezioni.length);}
 const teacher=JSON.parse(fs.readFileSync(path.join(dir,'docenti.json')));assert.equal(teacher.nomi.MR,'Marianna Raia');assert.ok(!teacher.nomi.AS);assert.ok([...teacher.diurno,...teacher.serale].every(l=>l.doc!=='AS'));
 assert.equal(teacher.diurno.find(l=>l.id==='LJ20261014_7').materia,'Lab fisica');assert.equal(teacher.diurno.find(l=>l.id==='L118').materia,'Francese grammatica');assert.equal(teacher.diurno.find(l=>l.id==='L128').materia,'Francese avanzato');
 const serale=JSON.parse(fs.readFileSync(path.join(dir,'sera.json')));const meet=serale.lezioni.find(l=>l.id==='SJ20261030_MME_MECCANICA');assert.equal(meet.teacher,'');assert.equal(meet.zoomUrl,'https://meet.google.com/ahe-wpeq-zwu');assert.equal(meet.start,'18:00');
 const {sheets}=require('./sheets.cjs');const payload=sheets(dir,state.collections,path.join(__dirname,'app'));const row=payload.sheets.Sera.find(r=>r[9]===meet.id);assert.equal(row[5],'');assert.equal(row[8],meet.zoomUrl);
 assert.ok(payload.sheets['Orari docenti'].some(r=>r[0]==='Marianna Raia'));assert.ok(payload.sheets['Turni docenti'].every(r=>r[0]!=='Alessandra Sbucafratta'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('Classico 4/5: Greco sostituisce Scienze integrate e Latino condivide la sessione del venerdì senza duplicati',()=>{
 const s=snapshot(),rows=lessons(s.collections),greek=rows.find(l=>l.id==='LJ20261202_CLASSICO_GRECO'),latin=rows.find(l=>l.id==='LJ20261202_CLASSICO_LATINO'),shared=rows.find(l=>l.id==='L127');
 assert.deepEqual([greek.g,greek.h,greek.anno,greek.doc,greek.aula,greek.materia],[3,11,'4/5','lp','2','GRECO']);
 assert.deepEqual([latin.g,latin.h,latin.anno,latin.doc,latin.aula,latin.materia],[5,11,'4/5','lp','2','LATINO']);
 assert.deepEqual(greek.tracks,['classico']);assert.deepEqual(latin.tracks,['classico']);
 assert.ok(!rows.find(l=>l.id==='LJ20261015_1').tracks.includes('classico'));assert.ok(rows.find(l=>l.id==='LJ20261015_2').tracks.includes('classico'));
 assert.equal(shared.anno,'1/2');assert.equal(shared.ind,'Scienze umane');
 // Confronto diretto con l'assegnazione della sessione condivisa e con l'accesso esplicito, non con URL nuovi.
 assert.equal(latin.zoomUrl,greek.zoomUrl);assert.equal(latin.zoomPasscode,greek.zoomPasscode);assert.ok(latin.zoomUrl);
 const active=engine(s.collections);
 const current=rows.filter(l=>l.g===5&&l.h===11&&l.doc==='lp');assert.equal(current.length,2);assert.equal(new Set(current.map(l=>l.cal+'|'+l.g+'|'+l.h+'|'+l.doc+'|'+l.aula+'|'+l.materia)).size,1);
 assert.equal(active.controlli().filter(i=>i.sev==='err').length,0);
 assert.equal(new Set(rows.map(l=>l.id)).size,rows.length);
});
