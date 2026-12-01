// Song Selection – Google Sheet sync.
// Keeps this spreadsheet and the Song Selection app (Firebase) in step, both ways.
// Menu: Song Selection > Sync now / Turn on automatic sync.
// Rules: field by field; when the app and the sheet changed the same field since the last sync, the app wins
// and the sheet's value is kept in the "_history" tab. Rows deleted here (that were not changed in the app) are deleted in the app.
const PROJECT = 'song-selection-be34d';
const BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
const PARTS = [{k:'Kyrie',f:'kyrie',label:'Kyrie'},{k:'Gloria',f:'gloria',label:'Gloria'},{k:'Credo',f:'credo',label:'Credo'},{k:'Sanctus',f:'sanctus',label:'Sanctus'},{k:'Agnus',f:'agnus',label:'Agnus Dei'}];
const OF = ['part','title','key','tunes','audio','group','artist','language','hidden'];
const KF = PARTS.map(p=>p.f+'_k'), SFL = PARTS.map(p=>p.f+'_s');
const SELF = ['kyrie','gloria','credo','sanctus','agnus','notes',...KF,...SFL];
const HDR = ['#','Title','Key','Tunes','Audio','Group','Artist','Language','Hidden','ID'];
const SHDR = ['Date','Day','Celebration','Season','Year',...PARTS.map(p=>p.label),'Keys used','Skipped','Notes','Key'];
const GREY = '#e6e6e6';

/* ---------- menu ---------- */
function onOpen(){SpreadsheetApp.getUi().createMenu('Song Selection').addItem('Sync now','syncNow').addSeparator().addItem('Turn on automatic sync (every 15 minutes)','installTrigger').addItem('Turn off automatic sync','removeTrigger').addToUi()}
function syncNow(){const m=sync('menu');SpreadsheetApp.getActive().toast(m,'Song Selection',10)}
function autoSync(){sync('auto')}
function installTrigger(){removeTrigger();ScriptApp.newTrigger('autoSync').timeBased().everyMinutes(15).create();SpreadsheetApp.getActive().toast('Automatic sync is on: every 15 minutes.','Song Selection',6)}
function removeTrigger(){ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='autoSync').forEach(t=>ScriptApp.deleteTrigger(t))}

/* ---------- Firestore REST (uses your own Google sign-in; you own the Firebase project) ---------- */
function req(method,path,body){
  const r=UrlFetchApp.fetch(BASE+path,{method:method,contentType:'application/json',payload:body?JSON.stringify(body):undefined,headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
  const c=r.getResponseCode();if(c===404&&method==='get')return null;if(c>=300)throw new Error('Firebase '+c+': '+r.getContentText().slice(0,300));
  const t=r.getContentText();return t?JSON.parse(t):{};
}
function fromV(v){if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('doubleValue'in v)return v.doubleValue;if('booleanValue'in v)return v.booleanValue;if('nullValue'in v)return null;if('timestampValue'in v)return v.timestampValue;if('mapValue'in v)return fromF(v.mapValue.fields||{});if('arrayValue'in v)return(v.arrayValue.values||[]).map(fromV);return null}
function fromF(f){const o={};for(const k in f)o[k]=fromV(f[k]);return o}
function toV(x){if(x===null||x===undefined)return{nullValue:null};if(typeof x==='string')return{stringValue:x};if(typeof x==='boolean')return{booleanValue:x};if(typeof x==='number')return Number.isInteger(x)?{integerValue:String(x)}:{doubleValue:x};if(Array.isArray(x))return{arrayValue:{values:x.map(toV)}};return{mapValue:{fields:toF(x)}}}
function toF(o){const f={};for(const k in o)f[k]=toV(o[k]);return f}
function listDocs(c){const out=new Map();let tok='';do{const r=req('get','/'+c+'?pageSize=300'+(tok?'&pageToken='+encodeURIComponent(tok):''));((r&&r.documents)||[]).forEach(d=>out.set(d.name.split('/').pop(),fromF(d.fields||{})));tok=r&&r.nextPageToken}while(tok);return out}
function setDoc(p,o){req('patch','/'+p,{fields:toF(o)})}
function updDoc(p,o){const m=Object.keys(o).map(k=>'updateMask.fieldPaths='+encodeURIComponent(k)).join('&');req('patch','/'+p+'?'+m,{fields:toF(o)})}
function delDoc(p){req('delete','/'+p)}

/* ---------- helpers (same rules as the app) ---------- */
const norm=v=>String(v==null?'':v).trim();
const sfa=t=>String(t==null?'':t).replace(/([drmfslt])''/g,'$1²').replace(/([drmfslt])'/g,'$1¹').replace(/([drmfslt]),,/g,'$1₂').replace(/([drmfslt]),/g,'$1₁');
const unsfa=t=>String(t==null?'':t).replace(/²/g,"''").replace(/¹/g,"'").replace(/₂/g,',,').replace(/₁/g,',');
const same=(a,b,fs)=>fs.every(f=>norm(a&&a[f])===norm(b&&b[f]));
const pick=(o,fs)=>{const r={};fs.forEach(f=>r[f]=norm(o&&o[f]));return r};
function m3(e,d,b,fs,kind,id,title,out){const r={};fs.forEach(f=>{const E=norm(e[f]),Dv=norm(d[f]),Bv=b?norm(b[f]):null;if(E===Dv)r[f]=Dv;else if(Bv!==null&&E===Bv)r[f]=Dv;else if(Bv!==null&&Dv===Bv)r[f]=E;else{r[f]=Dv;out.push({at:new Date().toISOString(),kind:kind,id:id,title:title,field:f,sheet:E,app:Dv,kept:'app'})}});return r}
const byPart=(p,M)=>[...M.entries()].filter(([,o])=>o.part===p).sort((a,b)=>((a[1].order==null?1e9:a[1].order)-(b[1].order==null?1e9:b[1].order))||(a[1].title||'').localeCompare(b[1].title||'')||(a[1].artist||'').localeCompare(b[1].artist||'')||(a[1].group||'').localeCompare(b[1].group||'')||(a[1].tunes||'').localeCompare(b[1].tunes||''));
function labels(M){const m=new Map();PARTS.forEach(p=>{const rows=byPart(p.k,M),seen={};rows.forEach(([id,o])=>{let l=o.title||'(untitled)';const by=o.artist||o.group;if(by)l+=' – '+by;seen[l]=(seen[l]||0)+1;m.set(id,{l:l,base:l,p:p.k})});const cnt={};rows.forEach(([id])=>{const x=m.get(id);if(seen[x.base]>1){cnt[x.base]=(cnt[x.base]||0)+1;x.l=x.base+' ('+cnt[x.base]+')'}})});return m}
const newId=p=>p.slice(0,3).toLowerCase()+'-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const readAudio=v=>{const t=norm(v);if(!t)return'';if(/^https?:\/\//i.test(t))return t;return'file:'+t.replace(/^audio\//,'')};
const writeAudio=a=>!a?'':a.indexOf('file:')===0?a.slice(5):a;

/* ---------- state (last agreed version, for the 3-way merge) ---------- */
function stateSheet(){const ss=SpreadsheetApp.getActive();let sh=ss.getSheetByName('_sync');if(!sh){sh=ss.insertSheet('_sync');sh.hideSheet()}return sh}
function loadState(){const v=stateSheet().getRange('A1:A40').getValues().map(r=>r[0]).join('');try{return v?JSON.parse(v):null}catch(e){return null}}
function saveState(o){const s=JSON.stringify(o),sh=stateSheet(),parts=[];for(let i=0;i<40;i++)parts.push([s.slice(i*45000,(i+1)*45000)]);if(s.length>40*45000)throw new Error('sync state too large');sh.getRange('A1:A40').setNumberFormat('@').setValues(parts)}
function logHistory(rows){if(!rows.length)return;const ss=SpreadsheetApp.getActive();let sh=ss.getSheetByName('_history');if(!sh){sh=ss.insertSheet('_history');sh.appendRow(['When','What','ID','Title','Field','Sheet had','App had','Kept']);sh.setFrozenRows(1)}
  sh.getRange(sh.getLastRow()+1,1,rows.length,8).setValues(rows.map(c=>[c.at,c.kind,c.id,c.title||'',c.field||'',String(c.sheet==null?'':c.sheet).slice(0,500),String(c.app==null?'':c.app).slice(0,500),c.kept||'']))}

/* ---------- liturgical calendar ---------- */
const D=(y,m,d)=>new Date(Date.UTC(y,m-1,d));
const add=(d,n)=>new Date(d.getTime()+n*864e5);
const iso=d=>d.toISOString().slice(0,10);
const dow=d=>d.getUTCDay();
const sunOnOrAfter=d=>add(d,(7-dow(d))%7);
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return D(y,mo,da)}
const ORDN=['','1st','2nd','3rd','4th','5th','6th','7th','8th','9th','10th','11th','12th','13th','14th','15th','16th','17th','18th','19th','20th','21st','22nd','23rd','24th','25th','26th','27th','28th','29th','30th','31st','32nd','33rd','34th'];
const COL={};
function litYear(Y){
 const cyc='ABC'[((Y-2022)%3+3)%3],out=[],push=(d,name,season,o={})=>out.push({key:iso(d)+(o.suf||''),date:iso(d),name,season,cyc,gloria:o.gloria??!(season==='Advent'||season==='Lent'||season==='Holy Week'),col:o.col||COL[season]});
 const a1=sunOnOrAfter(D(Y,11,27)),E=easter(Y+1),nextA1=sunOnOrAfter(D(Y+1,11,27)),ctk=add(nextA1,-7);
 for(let i=0;i<4;i++)push(add(a1,7*i),ORDN[i+1]+' Sunday of Advent','Advent',{col:i===2?'var(--rose)':undefined});
 let ic=D(Y,12,8);if(dow(ic)===0)ic=add(ic,1);push(ic,'Immaculate Conception of the BVM','Advent',{gloria:true,col:'var(--gold)'});
 push(D(Y,12,24),'Christmas: Vigil Mass','Christmas',{suf:'-vigil'});push(D(Y,12,25),'Christmas: the Nativity of the Lord','Christmas');
 let hf=null;for(let d=26;d<=31;d++)if(dow(D(Y,12,d))===0)hf=D(Y,12,d);push(hf||D(Y,12,30),'The Holy Family','Christmas');
 push(D(Y+1,1,1),'Mary, Mother of God','Christmas');
 const ep=sunOnOrAfter(D(Y+1,1,2));push(ep,'The Epiphany of the Lord','Christmas');
 const bap=ep.getUTCDate()>=7?add(ep,1):add(ep,7);push(bap,'The Baptism of the Lord','Christmas');
 const ash=add(E,-46);let n=2;for(let d=sunOnOrAfter(add(bap,1));d<ash;d=add(d,7))pushOT(d,n++);
 push(ash,'Ash Wednesday','Lent');
 for(let i=1;i<=5;i++)push(add(E,-49+7*i),ORDN[i]+' Sunday of Lent','Lent',{col:i===4?'var(--rose)':undefined});
 push(add(E,-7),'Palm Sunday of the Passion of the Lord','Holy Week');push(add(E,-3),'Holy Thursday: Mass of the Lord’s Supper','Holy Week',{gloria:true,col:'var(--gold)'});
 push(add(E,-1),'Easter Vigil','Easter',{suf:'-vigil'});push(E,'Easter Sunday of the Resurrection','Easter');
 for(let i=2;i<=6;i++)push(add(E,7*(i-1)),ORDN[i]+' Sunday of Easter','Easter');
 push(add(E,42),'The Ascension of the Lord','Easter');push(add(E,49),'Pentecost Sunday','Easter',{col:'var(--crimson)'});
 push(add(E,56),'The Most Holy Trinity','Ordinary Time',{col:'var(--gold)'});push(add(E,63),'The Body and Blood of Christ','Ordinary Time',{col:'var(--gold)'});
 for(let d=add(E,70);d<ctk;d=add(d,7))pushOT(d,34-Math.round((ctk-d)/6048e5));
 push(ctk,'Our Lord Jesus Christ, King of the Universe','Ordinary Time',{col:'var(--gold)'});
 const fixed=[[8,15,'Assumption of the BVM'],[11,1,'All Saints'],[6,29,'Ss Peter and Paul'],[8,6,'The Transfiguration of the Lord'],[9,14,'The Exaltation of the Holy Cross'],[2,2,'The Presentation of the Lord'],[11,2,'All Souls']];
 for(const[m,d,nm]of fixed){const dt=D(Y+1,m,d),k=iso(dt),hit=out.find(x=>x.key===k);
  if(hit&&hit.season==='Ordinary Time'&&/Sunday in Ordinary/.test(hit.name)){hit.name=nm+' (replaces the '+hit.name+')';hit.gloria=true;hit.col=nm==='All Souls'?'#555':'var(--gold)'}
  else if(!hit&&(m===8&&d===15||m===11&&d===1))push(dt,nm,'Ordinary Time',{gloria:true,col:'var(--gold)'})}
 out.sort((a,b)=>a.key<b.key?-1:1);return out;
 function pushOT(d,k){push(d,ORDN[k]+' Sunday in Ordinary Time','Ordinary Time')}
}

function allDays(){const out=[];[2025,2026,2027].forEach(Y=>litYear(Y).forEach(d=>out.push(d)));return out}

/* ---------- the sync ---------- */
function sync(why){
  const lock=LockService.getDocumentLock();if(!lock.tryLock(20000))return'Another sync is running.';
  try{
    const ss=SpreadsheetApp.getActive(),base=loadState(),B=(base&&base.ord)||{},Bs=(base&&base.sel)||{},now=new Date().toISOString();
    const ORD=listDocs('ordinaries'),SEL=listDocs('selections');
    // read the part sheets
    const ex=new Map(),extra=new Map(),exSeq={},noId=[],sheetHdr={};let numDiff=false;
    PARTS.forEach(p=>{let sh=ss.getSheetByName(p.k);if(!sh){sh=ss.insertSheet(p.k);sh.getRange(1,1,1,HDR.length).setValues([HDR]).setFontWeight('bold');sh.setFrozenRows(1)}
      const vals=sh.getDataRange().getValues(),hdr=vals[0].map(norm);HDR.forEach(h=>{if(hdr.indexOf(h)<0)hdr.push(h)});sheetHdr[p.k]=hdr;
      const H={};hdr.forEach((h,i)=>H[h]=i);exSeq[p.k]=[];let nth=0;
      for(let r=1;r<vals.length;r++){const row=vals[r],g=h=>H[h]!=null&&H[h]<row.length?norm(row[H[h]]):'';const title=g('Title');if(!title)continue;nth++;if(g('#')!==String(nth))numDiff=true;
        const o={part:p.k,title:title,key:g('Key'),tunes:unsfa(g('Tunes')),audio:readAudio(g('Audio')),group:g('Group'),artist:g('Artist'),language:g('Language'),hidden:/^(y|yes|true|1|x)$/i.test(g('Hidden'))?'Yes':''},id=g('ID');
        const keep={};hdr.forEach((h,i)=>{if(HDR.indexOf(h)<0)keep[h]=i<row.length?row[i]:''});
        if(id&&!ex.has(id)){ex.set(id,o);extra.set(id,keep);exSeq[p.k].push({id:id})}else{const hold={id:null};exSeq[p.k].push(hold);noId.push([o,keep,hold])}}});
    const used=new Set(ex.keys()),MF=OF.filter(f=>f!=='hidden');
    noId.forEach(([o,keep,hold])=>{let id=[...ORD.keys()].find(k=>!used.has(k)&&!B[k]&&same(ORD.get(k),o,MF));if(!id)id=newId(o.part);used.add(id);hold.id=id;ex.set(id,o);extra.set(id,keep)});
    // merge settings
    const fin=new Map(),dbOps=[],clash=[];
    new Set([...ex.keys(),...ORD.keys(),...Object.keys(B)]).forEach(id=>{const e=ex.get(id),d=ORD.get(id),b=B[id];
      if(e&&d){const r=m3(e,d,b,OF,'setting',id,d.title,clash);fin.set(id,r);if(!same(r,d,OF))dbOps.push(['set',id,r])}
      else if(e&&!d){if(b&&same(e,b,OF)){}else{fin.set(id,pick(e,OF));dbOps.push(['set',id,e])}}
      else if(!e&&d){if(b&&same(d,b,OF))dbOps.push(['del',id]);else fin.set(id,pick(d,OF))}});
    const dels=dbOps.filter(o=>o[0]==='del').length;
    if(ORD.size>0&&dels>Math.max(5,ORD.size*.3)){const m='Stopped: this sync would delete '+dels+' settings in the app. Check the sheet, then use Sync now.';setMeta(m,[]);return m}
    // row order
    const eqA=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]),finOrd=new Map(),ordOps=[],seqs={};let orderDiff=false;
    PARTS.forEach(p=>{const inF=id=>fin.has(id)&&fin.get(id).part===p.k;const eS=exSeq[p.k].map(h=>h.id).filter(inF),dS=byPart(p.k,ORD).map(x=>x[0]).filter(inF),bS=base&&base.seq&&base.seq[p.k]?base.seq[p.k].filter(inF):null,has=dS.some(id=>ORD.get(id).order!=null);
      let useE=false;if(!eqA(eS,dS)){if(!base&&!has)useE=true;else if(bS&&eqA(dS,bS)&&!eqA(eS,bS))useE=true;else if(bS&&!eqA(eS,bS))clash.push({at:now,kind:'order',id:p.k,title:p.label+' row order',field:'order',sheet:eS.map(i=>fin.get(i).title).join(' / '),app:dS.map(i=>fin.get(i).title).join(' / '),kept:'app'})}
      let sq=useE?eS:dS;sq=sq.concat([...fin.keys()].filter(id=>inF(id)&&sq.indexOf(id)<0));seqs[p.k]=sq;if(!eqA(eS,sq))orderDiff=true;
      if(useE)sq.forEach((id,i)=>{const v=(i+1)*10;finOrd.set(id,v);if(ORD.has(id)&&ORD.get(id).order!==v)ordOps.push([id,v])});else sq.forEach(id=>{const v=ORD.has(id)?ORD.get(id).order:null;if(v!=null)finOrd.set(id,v)})});
    // selections
    const L0=labels(fin),byLabel={};L0.forEach((x,id)=>byLabel[x.p+'|'+x.l]=id);
    let sws=ss.getSheetByName('Selections');const exS=new Map();
    if(sws){const vals=sws.getDataRange().getValues(),H={};vals[0].forEach((h,i)=>H[norm(h)]=i);
      for(let r=1;r<vals.length;r++){const row=vals[r],g=h=>H[h]!=null?norm(row[H[h]]):'';const k=g('Key');if(!k)continue;const s={notes:g('Notes')};
        PARTS.forEach(p=>{const v=g(p.label);s[p.f]=!v?'':(byLabel[p.k+'|'+v]||'?'+v);s[p.f+'_k']='';s[p.f+'_s']=''});
        const pf=t=>PARTS.find(p=>[p.label,p.k].some(l=>l.toLowerCase()===norm(t).toLowerCase()));
        g('Keys used').split(';').forEach(x=>{const m=x.match(/^\s*([^:]+):\s*(.*)$/),pp=m&&pf(m[1]);if(pp)s[pp.f+'_k']=norm(m[2])});
        g('Skipped').split(/[;,]/).forEach(x=>{const pp=pf(x);if(pp)s[pp.f+'_s']='Yes'});exS.set(k,s)}}
    const finS=new Map(),sOps=[],empty=x=>!x||SELF.every(f=>!norm(x[f]));
    new Set([...exS.keys(),...SEL.keys(),...Object.keys(Bs)]).forEach(k=>{const e=exS.get(k),d=SEL.has(k)?pick(SEL.get(k),SELF):null,b=Bs[k],E=empty(e)?null:e,Dd=empty(d)?null:d;
      if(E&&Dd){const r=m3(E,Dd,b,SELF,'selection',k,k,clash);finS.set(k,r);if(!same(r,Dd,SELF))sOps.push(['set',k,r])}
      else if(E&&!Dd){if(b&&same(E,b,SELF)){}else{finS.set(k,pick(E,SELF));sOps.push(['set',k,E])}}
      else if(!E&&Dd){if(b&&same(Dd,b,SELF)&&sws)sOps.push(['del',k]);else finS.set(k,Dd)}});
    // write to the app
    const setIds=new Set(dbOps.filter(o=>o[0]==='set').map(o=>o[1]));
    ordOps.forEach(([id,v])=>{if(!setIds.has(id))updDoc('ordinaries/'+id,{order:v,updatedAt:now,src:'sheet'})});
    dbOps.forEach(op=>{if(op[0]==='set'){const o=Object.assign({},pick(op[2],OF),{updatedAt:now,src:'sheet'});if(finOrd.has(op[1]))o.order=finOrd.get(op[1]);setDoc('ordinaries/'+op[1],o)}else delDoc('ordinaries/'+op[1])});
    sOps.forEach(op=>{if(op[0]==='set')setDoc('selections/'+op[1],Object.assign({},pick(op[2],SELF),{updatedAt:now,src:'sheet'}));else delDoc('selections/'+op[1])});
    // write to the sheet
    const exSig=JSON.stringify([...ex.entries()].map(([k,v])=>[k,pick(v,OF)]).sort()),finSig=JSON.stringify([...fin.entries()].map(([k,v])=>[k,pick(v,OF)]).sort());
    const selSig=m=>JSON.stringify([...m.entries()].filter(([,v])=>!empty(v)).map(([k,v])=>[k,pick(v,SELF)]).sort());
    const needX=orderDiff||numDiff||!base||exSig!==finSig||noId.length>0||!sws||selSig(exS)!==selSig(finS);
    if(needX)writeSheets(ss,fin,extra,finS,L0,seqs,sheetHdr);
    saveState({at:now,ord:Object.fromEntries([...fin.entries()].map(([k,v])=>[k,pick(v,OF)])),sel:Object.fromEntries([...finS.entries()].map(([k,v])=>[k,pick(v,SELF)])),seq:seqs});
    logHistory(clash);
    const n=dbOps.length+sOps.length+ordOps.length;
    const msg=(n?n+' change'+(n>1?'s':'')+' from the sheet sent to the app; ':'')+(needX?'sheet updated':'up to date')+(clash.length?'; '+clash.length+' clash'+(clash.length>1?'es':'')+': kept the app’s value (see _history)':'');
    if(needX||n||clash.length||why!=='auto')setMeta(needX?'sheet updated':'up to date',clash);
    return msg;
  }finally{lock.releaseLock()}
}
function setMeta(msg,clash){let prev=[];try{const m=req('get','/meta/sync');prev=(m&&m.fields&&m.fields.clashes)?fromV(m.fields.clashes):[]}catch(e){}
  const c=(prev||[]).concat(clash.map(x=>({at:x.at,kind:x.kind,id:x.id,title:x.title||'',field:x.field||'',excel:String(x.sheet).slice(0,300),phone:String(x.app).slice(0,300),kept:'app'}))).slice(-20);
  setDoc('meta/sync',{at:new Date().toISOString(),msg:msg+' (Google Sheet)',clashes:c})}

function writeSheets(ss,fin,extra,finS,L0,seqs,sheetHdr){
  PARTS.forEach(p=>{const sh=ss.getSheetByName(p.k),hdr=sheetHdr[p.k],rows=seqs[p.k].map(id=>[id,fin.get(id)]);
    const out=rows.map(([id,o],i)=>{const k=extra.get(id)||{};return hdr.map(h=>h==='#'?i+1:h==='Title'?o.title:h==='Key'?o.key:h==='Tunes'?sfa(o.tunes):h==='Audio'?writeAudio(o.audio):h==='Group'?o.group:h==='Artist'?o.artist:h==='Language'?o.language:h==='Hidden'?(o.hidden==='Yes'?'Yes':''):h==='ID'?id:(k[h]!=null?k[h]:''))});
    sh.getRange(1,1,1,hdr.length).setValues([hdr]).setFontWeight('bold');
    const last=Math.max(sh.getLastRow(),rows.length+1);if(last>1)sh.getRange(2,1,last-1,hdr.length).clearContent().setBackground(null).setFontColor(null).setFontStyle(null);
    if(out.length){hdr.forEach((h,c)=>{if(h!=='#')sh.getRange(2,c+1,out.length,1).setNumberFormat('@')});sh.getRange(2,1,out.length,hdr.length).setValues(out);rows.forEach(([,o],i)=>{if(o.hidden==='Yes')sh.getRange(i+2,1,1,hdr.length).setBackground(GREY).setFontColor('#8a8a8a').setFontStyle('italic')})}
    sh.setFrozenRows(1)});
  let sh=ss.getSheetByName('Selections');if(!sh){sh=ss.insertSheet('Selections');sh.setFrozenRows(1);sh.setFrozenColumns(3)}
  const days=allDays(),lab=v=>!v?'':v.indexOf('?')===0?v.slice(1):((L0.get(v)||{}).l||'(deleted setting)');
  const out=days.map(d=>{const s=finS.get(d.key)||{},dt=new Date(d.date+'T12:00:00Z');return[dt,Utilities.formatDate(dt,'UTC','EEE'),d.name,d.season,d.cyc,...PARTS.map(p=>lab(s[p.f])),PARTS.filter(p=>s[p.f+'_k']).map(p=>p.label+': '+s[p.f+'_k']).join('; '),PARTS.filter(p=>s[p.f+'_s']==='Yes').map(p=>p.label).join('; '),s.notes||'',d.key]});
  const last=Math.max(sh.getLastRow(),out.length+1);if(last>1)sh.getRange(2,1,last-1,SHDR.length).clearContent();
  sh.getRange(1,1,1,SHDR.length).setValues([SHDR]).setFontWeight('bold').setBackground('#8f1d2c').setFontColor('#ffffff');
  sh.getRange(2,2,out.length,SHDR.length-1).setNumberFormat('@');sh.getRange(2,1,out.length,1).setNumberFormat('d mmm yyyy');sh.getRange(2,1,out.length,SHDR.length).setValues(out);
  PARTS.forEach((p,i)=>{const list=[...L0.values()].filter(x=>x.p===p.k).map(x=>x.l).sort();if(list.length)sh.getRange(2,6+i,out.length,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list.slice(0,500),true).setAllowInvalid(true).build())});
}
