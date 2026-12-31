// Song Selection – Google Sheet sync.
// Keeps this spreadsheet and the Song Selection app (Firebase) in step, both ways.
// Menu: Song Selection > Sync now / Turn on automatic sync.
// Rules: field by field; when the app and the sheet changed the same field since the last sync, the app wins
// and the sheet's value is kept in the "_history" tab. Rows deleted here (that were not changed in the app) are deleted in the app.
const PROJECT = 'song-selection-be34d';
const BASE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
// Every part of the Mass, in order. Parts with h:1 are free text (hymn no., title, tune, sol-fa, artist);
// the others are chosen from the settings library kept in their own tabs.
const PARTS = [{k:'Entrance',f:'entrance',label:'Entrance',h:1},{k:'Entrance 2',f:'entrance2',label:'Entrance 2',h:1},{k:'Kyrie',f:'kyrie',label:'Kyrie'},{k:'Gloria',f:'gloria',label:'Gloria'},{k:'Psalm',f:'psalm',label:'Psalm',h:1},{k:'Alleluia',f:'alleluia',label:'Alleluia',h:1},{k:'Credo',f:'credo',label:'Credo'},{k:'Offertory',f:'offertory',label:'Offertory',h:1},{k:'Consecration',f:'consecration',label:'Offertory 2',h:1},{k:'Sanctus',f:'sanctus',label:'Sanctus'},{k:'Agnus',f:'agnus',label:'Agnus Dei'},{k:'Communion',f:'communion',label:'Communion',h:1},{k:'Communion 2',f:'communion2',label:'Communion 2',h:1},{k:'Recessional',f:'recessional',label:'Recessional',h:1}];
const OP = PARTS.filter(p=>!p.h);
const OF = ['part','title','key','tunes','audio','group','artist','language','hidden'];
const SELF = ['notes','themes',...PARTS.reduce((a,p)=>a.concat(p.h?[p.f,p.f+'_h',p.f+'_n',p.f+'_t',p.f+'_a',p.f+'_k',p.f+'_s',p.f+'_i',p.f+'_ta']:[p.f,p.f+'_k',p.f+'_s']),[])];
const HDR = ['#','Title','Key','Tunes','Audio','Group','Composer','Language','Hidden','ID'];
// Song ID links a hymn row to its song in the compendium (set by the app; 'none' = not in the books)
const SHDR = ['Year','Date','Season','Sunday','Part','Hymn','Title','Key','Tune','Sol-fa','Skipped','Author','ID','Song ID','Composer'];
// renamed 31 Dec 2026: a column under its old name is renamed in place, so nothing in it is lost
const renHdr=(hdr,from,to)=>{const i=hdr.indexOf(from);if(i<0||hdr.indexOf(to)>=0)return false;hdr[i]=to;return true};
// Entrance, Offertory and Communion have two song lines. The second Offertory line (field 'consecration') may be a Consecration song; both names are read.
const OFF2 = ['offertory 2','offertory ii','2nd offertory','second offertory','offertory hymn 2','offertory song 2'];
const PL = p=>p.label;
// Other names people write in the Part column
const ALIAS = {entrance:['entrance','entrance hymn','entrance song','processional','opening hymn','entrance 1','entrance hymn 1'],entrance2:['entrance 2','entrance ii','2nd entrance','second entrance','entrance hymn 2','entrance song 2'],kyrie:['kyrie','kyrie eleison','lord have mercy','o lord have mercy'],gloria:['gloria','glory to god','glory be to god'],psalm:['psalm','responsorial psalm'],alleluia:['alleluia','gospel acclamation','acclamation'],credo:['credo','creed','i believe'],offertory:['offertory','offertory hymn','offertory song','offertory 1','offertory hymn 1'],consecration:['consecration','consecration hymn','consecration song'].concat(OFF2),sanctus:['sanctus','holy holy','holy holy holy','holy'],agnus:['agnus','agnus dei','lamb of god','o lamb of god'],communion:['communion','communion hymn','communion 1','communion hymn 1'],communion2:['communion 2','communion ii','2nd communion','second communion','communion hymn 2','thanksgiving after communion'],recessional:['recessional','recessional hymn','closing hymn','final hymn'],notes:['notes','note'],themes:['themes','theme']};
const hasP=(s,p)=>!s||!p?false:p.h?['','_h','_n','_t','_a','_k','_ta'].some(x=>norm(s[p.f+x])):!!norm(s[p.f]);
const GREY = '#e6e6e6';

/* ---------- menu ---------- */
function onOpen(){SpreadsheetApp.getUi().createMenu('Song Selection').addItem('Sync now','syncNow').addItem('Back up to Drive now','backupNow').addSeparator().addItem('Turn on automatic sync and weekly backup','installTrigger').addItem('Turn off automatic sync and backup','removeTrigger').addToUi()}
function syncNow(){const m=sync('menu');SpreadsheetApp.getActive().toast(m,'Song Selection',10)}
function autoSync(){sync('auto')}
function installTrigger(){removeTrigger();ScriptApp.newTrigger('autoSync').timeBased().everyMinutes(15).create();ScriptApp.newTrigger('weeklyBackup').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(3).create();SpreadsheetApp.getActive().toast('Automatic sync is on (every 15 minutes), and a backup goes to your Drive every Monday.','Song Selection',8)}
function removeTrigger(){ScriptApp.getProjectTriggers().filter(t=>['autoSync','weeklyBackup'].indexOf(t.getHandlerFunction())>=0).forEach(t=>ScriptApp.deleteTrigger(t))}

/* ---------- weekly backup: everything in the app, as one JSON file in Drive > "Song Selection backups" (latest 12 kept) ---------- */
function backupNow(){SpreadsheetApp.getActive().toast(backup(),'Song Selection',10)}
function weeklyBackup(){backup()}
function drive(method,url,body,ctype){const r=UrlFetchApp.fetch(url,{method:method,contentType:ctype||'application/json',payload:body==null?undefined:(typeof body==='string'?body:JSON.stringify(body)),headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
  const c=r.getResponseCode();if(c===404&&method==='get')return null;if(c>=300)throw new Error('Drive '+c+': '+r.getContentText().slice(0,300));const t=r.getContentText();return t?JSON.parse(t):{}}
function backup(){
  const data={at:new Date().toISOString(),project:PROJECT};['ordinaries','selections','audio','meta'].forEach(c=>{const m=listDocs(c),o={};m.forEach((v,k)=>o[k]=v);data[c]=o});
  const props=PropertiesService.getScriptProperties(),D3='https://www.googleapis.com/drive/v3/files';let fid=props.getProperty('backupFolder');
  if(fid){const f=drive('get',D3+'/'+fid+'?fields=id,trashed');if(!f||f.trashed)fid=null}
  if(!fid){fid=drive('post',D3,{name:'Song Selection backups',mimeType:'application/vnd.google-apps.folder'}).id;props.setProperty('backupFolder',fid)}
  const name='song-selection-'+Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd-HHmm')+'.json',b='ssbackup'+Date.now();
  const body='--'+b+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify({name:name,parents:[fid],mimeType:'application/json'})+'\r\n--'+b+'\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(data)+'\r\n--'+b+'--';
  drive('post','https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',body,'multipart/related; boundary='+b);
  const list=drive('get',D3+'?q='+encodeURIComponent("'"+fid+"' in parents and trashed=false")+'&orderBy=createdTime%20desc&fields=files(id,name)&pageSize=100');
  ((list&&list.files)||[]).slice(12).forEach(f=>drive('patch',D3+'/'+f.id,{trashed:true}));
  return 'Backup saved to Drive: Song Selection backups / '+name}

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
// sol-fa starting with "Plain" is typed freely and kept as it is
const isPlain=t=>/^\s*plain\b/i.test(String(t==null?'':t));
// hymn numbers always carry their book: "426" -> "H1 426", "H2-190" -> "H2 190"; several are comma-separated
const hnFmt=v=>{const out=[];String(v==null?'':v).split(/\s*[,;\/]\s*|\s*·\s*/).map(x=>x.trim()).filter(Boolean).forEach(x=>{const m=x.match(/^([A-Za-z]{1,4}\d?)?[\s\-.]*0*(\d+\s?[A-Za-z]?)$/);const y=m?(m[1]||'H1').toUpperCase()+' '+m[2].replace(/\s/g,'').toUpperCase():x;if(out.indexOf(y)<0)out.push(y)});return out.join(', ')};
const sfa=t=>isPlain(t)?String(t):String(t==null?'':t).replace(/([drmfslt])''/g,'$1²').replace(/([drmfslt])'/g,'$1¹').replace(/([drmfslt]),,/g,'$1₂').replace(/([drmfslt]),/g,'$1₁');
const unsfa=t=>isPlain(t)?String(t):String(t==null?'':t).replace(/²/g,"''").replace(/¹/g,"'").replace(/₂/g,',,').replace(/₁/g,',');
const same=(a,b,fs)=>fs.every(f=>norm(a&&a[f])===norm(b&&b[f]));
const pick=(o,fs)=>{const r={};fs.forEach(f=>r[f]=norm(o&&o[f]));return r};
function m3(e,d,b,fs,kind,id,title,out){const r={};fs.forEach(f=>{const E=norm(e[f]),Dv=norm(d[f]),Bv=b?norm(b[f]):null;if(E===Dv)r[f]=Dv;else if(Bv!==null&&E===Bv)r[f]=Dv;else if(Bv!==null&&Dv===Bv)r[f]=E;else{r[f]=Dv;out.push({at:new Date().toISOString(),kind:kind,id:id,title:title,field:f,sheet:E,app:Dv,kept:'app'})}});return r}
const byPart=(p,M)=>[...M.entries()].filter(([,o])=>o.part===p).sort((a,b)=>((a[1].order==null?1e9:a[1].order)-(b[1].order==null?1e9:b[1].order))||(a[1].title||'').localeCompare(b[1].title||'')||(a[1].artist||'').localeCompare(b[1].artist||'')||(a[1].group||'').localeCompare(b[1].group||'')||(a[1].tunes||'').localeCompare(b[1].tunes||''));
function labels(M){const m=new Map();OP.forEach(p=>{const rows=byPart(p.k,M),seen={};rows.forEach(([id,o])=>{let l=o.title||'(untitled)';const by=o.artist||o.group;if(by)l+=' – '+by;seen[l]=(seen[l]||0)+1;m.set(id,{l:l,base:l,p:p.k})});const cnt={};rows.forEach(([id])=>{const x=m.get(id);if(seen[x.base]>1){cnt[x.base]=(cnt[x.base]||0)+1;x.l=x.base+' ('+cnt[x.base]+')'}})});return m}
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
 push(D(Y,12,31),'Year End: Vigil Mass','Christmas',{suf:'-vigil'});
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

function allDays(){const t=iso(new Date(Date.now()+36e5)),y=+t.slice(0,4),cur=t>=iso(sunOnOrAfter(D(y,11,27)))?y:y-1,out=[];for(let Y=2025;Y<=cur+1;Y++)litYear(Y).forEach(d=>out.push(d));return out}

/* ---------- the sync ---------- */
function sync(why){
  const lock=LockService.getDocumentLock();if(!lock.tryLock(20000))return'Another sync is running.';
  try{
    const ss=SpreadsheetApp.getActive(),base=loadState(),B=(base&&base.ord)||{},Bs=(base&&base.sel)||{},now=new Date().toISOString();
    const ORD=listDocs('ordinaries'),SEL=listDocs('selections');
    // a day saved under a plain date that the calendar now names differently (e.g. 2026-12-31 -> 2026-12-31-vigil):
    // fold it into the calendar's day (the calendar day's own entries win), then remove the stray copy
    {const DM0=dayMap(),K0=new Set(allDays().map(d=>d.key));[...SEL.keys()].forEach(k=>{const T=DM0[k.slice(0,10)];if(K0.has(k)||!T||T===k)return;const a=SEL.get(k),t=Object.assign({},SEL.get(T)||{});SELF.forEach(f=>{if(!norm(t[f])&&norm(a[f]))t[f]=a[f]});
      setDoc('selections/'+T,Object.assign({},pick(t,SELF),{updatedAt:now,src:'sheet'}));delDoc('selections/'+k);SEL.set(T,t);SEL.delete(k);delete Bs[k]})}
    // read the part sheets
    const ex=new Map(),extra=new Map(),exSeq={},noId=[],sheetHdr={};let numDiff=false;
    OP.forEach(p=>{let sh=ss.getSheetByName(p.k);if(!sh){sh=ss.insertSheet(p.k);sh.getRange(1,1,1,HDR.length).setValues([HDR]).setFontWeight('bold');sh.setFrozenRows(1)}
      const vals=sh.getDataRange().getValues(),hdr=vals[0].map(norm);renHdr(hdr,'Artist','Composer');HDR.forEach(h=>{if(hdr.indexOf(h)<0)hdr.push(h)});sheetHdr[p.k]=hdr;
      const H={};hdr.forEach((h,i)=>H[h]=i);exSeq[p.k]=[];let nth=0;
      for(let r=1;r<vals.length;r++){const row=vals[r],g=h=>H[h]!=null&&H[h]<row.length?norm(row[H[h]]):'';const title=g('Title');if(!title)continue;nth++;if(g('#')!==String(nth))numDiff=true;
        const o={part:p.k,title:title,key:g('Key'),tunes:unsfa(g('Tunes')),audio:readAudio(g('Audio')),group:g('Group'),artist:g('Composer'),language:g('Language'),hidden:/^(y|yes|true|1|x)$/i.test(g('Hidden'))?'Yes':''},id=g('ID');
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
    OP.forEach(p=>{const inF=id=>fin.has(id)&&fin.get(id).part===p.k;const eS=exSeq[p.k].map(h=>h.id).filter(inF),dS=byPart(p.k,ORD).map(x=>x[0]).filter(inF),bS=base&&base.seq&&base.seq[p.k]?base.seq[p.k].filter(inF):null,has=dS.some(id=>ORD.get(id).order!=null);
      let useE=false;if(!eqA(eS,dS)){if(!base&&!has)useE=true;else if(bS&&eqA(dS,bS)&&!eqA(eS,bS))useE=true;else if(bS&&!eqA(eS,bS))clash.push({at:now,kind:'order',id:p.k,title:p.label+' row order',field:'order',sheet:eS.map(i=>fin.get(i).title).join(' / '),app:dS.map(i=>fin.get(i).title).join(' / '),kept:'app'})}
      let sq=useE?eS:dS;sq=sq.concat([...fin.keys()].filter(id=>inF(id)&&sq.indexOf(id)<0));seqs[p.k]=sq;if(!eqA(eS,sq))orderDiff=true;
      if(useE)sq.forEach((id,i)=>{const v=(i+1)*10;finOrd.set(id,v);if(ORD.has(id)&&ORD.get(id).order!==v)ordOps.push([id,v])});else sq.forEach(id=>{const v=ORD.has(id)?ORD.get(id).order:null;if(v!=null)finOrd.set(id,v)})});
    // selections
        const SS=readSel(ss,fin,dbOps,seqs,finOrd),exS=SS.exS;
    // a day that appears in more than one block in the sheet: the app's copy wins and the sheet gets one clean block
    SS.dups.forEach(k=>{if(SEL.has(k)){exS.set(k,pick(SEL.get(k),SELF));Bs[k]=pick(SEL.get(k),SELF);delete SS.xRows[k]}});let L0=labels(fin);
    const KNOWN=new Set(allDays().map(d=>d.key)),finS=new Map(),sOps=[],empty=x=>!x||SELF.every(f=>!norm(x[f]));
    new Set([...exS.keys(),...SEL.keys(),...Object.keys(Bs)]).forEach(k=>{const e=exS.get(k),d=SEL.has(k)?pick(SEL.get(k),SELF):null,b=Bs[k],E=empty(e)?null:e,Dd=empty(d)?null:d;
      if(E&&Dd){const r=m3(E,Dd,b,SELF,'selection',k,k,clash);finS.set(k,r);if(!same(r,Dd,SELF))sOps.push(['set',k,r])}
      else if(E&&!Dd){if(b&&same(E,b,SELF)){}else{finS.set(k,pick(E,SELF));sOps.push(['set',k,E])}}
      else if(!E&&Dd){if(b&&same(Dd,b,SELF)&&KNOWN.has(k))sOps.push(['del',k]);else finS.set(k,Dd)}});
    const sdel=sOps.filter(o=>o[0]==='del').length;
    if(SEL.size>0&&sdel>Math.max(5,SEL.size*.3)){const m='Stopped: this sync would clear '+sdel+' Sundays in the app. Check the Selections tab, then use Sync now.';setMeta(m,[]);return m}
    // write to the app
    const setIds=new Set(dbOps.filter(o=>o[0]==='set').map(o=>o[1]));
    ordOps.forEach(([id,v])=>{if(!setIds.has(id))updDoc('ordinaries/'+id,{order:v,updatedAt:now,src:'sheet'})});
    dbOps.forEach(op=>{if(op[0]==='set'){const o=Object.assign({},pick(op[2],OF),{updatedAt:now,src:'sheet'});if(finOrd.has(op[1]))o.order=finOrd.get(op[1]);setDoc('ordinaries/'+op[1],o)}else delDoc('ordinaries/'+op[1])});
    sOps.forEach(op=>{if(op[0]==='set')setDoc('selections/'+op[1],Object.assign({},pick(op[2],SELF),{updatedAt:now,src:'sheet'}));else delDoc('selections/'+op[1])});
    // write to the sheet
    const exSig=JSON.stringify([...ex.entries()].map(([k,v])=>[k,pick(v,OF)]).sort()),finSig=JSON.stringify([...fin.entries()].map(([k,v])=>[k,pick(v,OF)]).sort());
    const selSig=m=>JSON.stringify([...m.entries()].filter(([,v])=>!empty(v)).map(([k,v])=>[k,pick(v,SELF)]).sort());
    L0=labels(fin);
    const needX=orderDiff||numDiff||!base||exSig!==finSig||noId.length>0||SS.fix||selSig(exS)!==selSig(finS);
    if(needX){writeSheets(ss,fin,extra,seqs,sheetHdr);writeSel(SS,finS,fin,L0)}
    saveState({at:now,ord:Object.fromEntries([...fin.entries()].map(([k,v])=>[k,pick(v,OF)])),sel:Object.fromEntries([...finS.entries()].map(([k,v])=>[k,pick(v,SELF)])),seq:seqs});
    logHistory(clash);
    const n=dbOps.length+sOps.length+ordOps.length;
    const msg=(n?n+' change'+(n>1?'s':'')+' from the sheet sent to the app; ':'')+(needX?'sheet updated':'up to date')+(clash.length?'; '+clash.length+' clash'+(clash.length>1?'es':'')+': kept the app’s value (see _history)':'');
    setMeta(needX?'sheet updated':'up to date',clash);
    return msg;
  }finally{lock.releaseLock()}
}
function setMeta(msg,clash){let prev=[];try{const m=req('get','/meta/sync');prev=(m&&m.fields&&m.fields.clashes)?fromV(m.fields.clashes):[]}catch(e){}
  const c=(prev||[]).concat(clash.map(x=>({at:x.at,kind:x.kind,id:x.id,title:x.title||'',field:x.field||'',excel:String(x.sheet).slice(0,300),phone:String(x.app).slice(0,300),kept:'app'}))).slice(-20);
  setDoc('meta/sync',{at:new Date().toISOString(),msg:msg+' (Google Sheet)',clashes:c,sheet:SpreadsheetApp.getActive().getUrl()})}

function writeSheets(ss,fin,extra,seqs,sheetHdr){
  OP.forEach(p=>{const sh=ss.getSheetByName(p.k),hdr=sheetHdr[p.k],rows=seqs[p.k].map(id=>[id,fin.get(id)]);
    const out=rows.map(([id,o],i)=>{const k=extra.get(id)||{};return hdr.map(h=>h==='#'?i+1:h==='Title'?o.title:h==='Key'?o.key:h==='Tunes'?sfa(o.tunes):h==='Audio'?writeAudio(o.audio):h==='Group'?o.group:h==='Composer'?o.artist:h==='Language'?o.language:h==='Hidden'?(o.hidden==='Yes'?'Yes':''):h==='ID'?id:(k[h]!=null?k[h]:''))});
    sh.getRange(1,1,1,hdr.length).setValues([hdr]).setFontWeight('bold');
    const last=Math.max(sh.getLastRow(),rows.length+1);if(last>1)sh.getRange(2,1,last-1,hdr.length).clearContent().setBackground(null).setFontColor(null).setFontStyle(null);
    if(out.length){hdr.forEach((h,c)=>{if(h!=='#')sh.getRange(2,c+1,out.length,1).setNumberFormat('@')});sh.getRange(2,1,out.length,hdr.length).setValues(out);rows.forEach(([,o],i)=>{if(o.hidden==='Yes')sh.getRange(i+2,1,1,hdr.length).setBackground(GREY).setFontColor('#8a8a8a').setFontStyle('italic')})}
    sh.setFrozenRows(1)});
}

/* ---------- the Selections tab: one row per part, one block per Sunday ---------- */
const compact=t=>unsfa(t).replace(/\s+/g,'').toLowerCase();
const colA=n=>{let s='';while(n>0){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26)}return s};
const isTrue=v=>v===true||/^(y|yes|true|1|x|✓)$/i.test(norm(v));
const cellText=v=>typeof v==='number'?(Number.isInteger(v)?String(v):String(v)):norm(v);
function dayMap(){const m={};allDays().forEach(d=>{if(!m[d.date]||d.key===d.date)m[d.date]=d.key});return m}
function isoOf(v){if(v instanceof Date&&!isNaN(v))return Utilities.formatDate(v,Session.getScriptTimeZone(),'yyyy-MM-dd');const t=norm(v);if(!t)return'';if(/^\d{4}-\d{2}-\d{2}/.test(t))return t.slice(0,10);const d=new Date(t);return isNaN(d)?'':Utilities.formatDate(d,Session.getScriptTimeZone(),'yyyy-MM-dd')}
function partOf(label,fin){const l=norm(label).toLowerCase().replace(/[.:]+$/,'');if(!l)return null;
  for(const f in ALIAS)if(ALIAS[f].indexOf(l)>=0)return f==='notes'?{notes:1}:f==='themes'?{themes:1}:{p:PARTS.find(x=>x.f===f)};
  const p=PARTS.find(x=>x.k.toLowerCase()===l||x.label.toLowerCase()===l);if(p)return{p:p};
  // a setting's own name used as the part (e.g. "Obong Tua Nnyin")
  for(const [id,o] of fin){const t=norm(o.title).toLowerCase();if(t&&(t===l||t.indexOf(l+' ')===0))return{p:OP.find(x=>x.k===o.part),named:norm(label)}}
  return null}
function selSheet(ss){let sh=ss.getSheetByName('Selections');
  if(!sh){sh=ss.getSheets().find(s=>{const lc=s.getLastColumn();if(lc<1)return false;const h=s.getRange(1,1,1,lc).getValues()[0].map(x=>norm(x).toLowerCase());return h.indexOf('date')>=0&&h.indexOf('part')>=0})||null;if(sh)sh.setName('Selections')}
  if(!sh)sh=ss.insertSheet('Selections');
  let lc=Math.max(1,sh.getLastColumn()),hdr=sh.getRange(1,1,1,lc).getValues()[0].map(norm),fix=false;
  if(hdr.every(h=>!h)){hdr=SHDR.slice();fix=true}
  else{if(renHdr(hdr,'Artist','Author'))fix=true;if(renHdr(hdr,'Tune Artist','Composer'))fix=true;
    if(hdr.indexOf('Sol-fa')<0){const t=hdr.indexOf('Tune');if(t>=0){sh.insertColumnAfter(t+1);hdr.splice(t+1,0,'Sol-fa');fix=true}}
    SHDR.forEach(h=>{if(hdr.indexOf(h)<0){hdr.push(h);fix=true}})}
  if(fix)sh.getRange(1,1,1,hdr.length).setValues([hdr]);
  return{sh:sh,hdr:hdr,fix:fix}}
function readSel(ss,fin,dbOps,seqs,finOrd){
  const T=selSheet(ss),sh=T.sh,hdr=T.hdr,H={};hdr.forEach((h,i)=>{if(h&&H[h]==null)H[h]=i});
  const xIdx=hdr.map((h,i)=>i).filter(i=>SHDR.indexOf(hdr[i])<0||H[hdr[i]]!==i);
  const lr=sh.getLastRow(),vals=lr>1?sh.getRange(2,1,lr-1,hdr.length).getValues():[];
  const DM=dayMap(),exS=new Map(),xCells={},xRows={},seen={},created=[];let fix=T.fix,day=null;const dups={};
  const blank=()=>{const o={};SELF.forEach(f=>o[f]='');return o};
  let L=labels(fin);
  vals.forEach(row=>{const g=h=>H[h]==null?'':row[H[h]],t=h=>cellText(g(h));
    const iso=isoOf(g('Date'));if(iso){day=DM[iso]||iso;if(exS.has(day))dups[day]=1;else exS.set(day,blank())}
    if(!day)return;
    const pl=t('Part'),known=['Hymn','Title','Key','Tune','Sol-fa','Author','ID','Composer'].some(h=>t(h))||isTrue(g('Skipped')),xs=xIdx.filter(i=>norm(row[i])!=='');
    if(!pl&&!known&&!xs.length)return;
    const s=exS.get(day),P=partOf(pl,fin);
    const keepX=k=>{if(xs.length){xCells[day+'|'+k]={};xs.forEach(i=>xCells[day+'|'+k][i]=row[i])}};
    if(P&&P.notes){if(!seen[day+'|notes']){seen[day+'|notes']=1;s.notes=t('Title');keepX('notes');return}}
    if(P&&P.themes){if(!seen[day+'|themes']){seen[day+'|themes']=1;s.themes=t('Title');keepX('themes');return}}
    if(!P||P.notes||P.themes||seen[day+'|'+P.p.f]){(xRows[day]=xRows[day]||[]).push(row.slice());return}
    const p=P.p;seen[day+'|'+p.f]=1;keepX(p.f);
    let title=t('Title'),sol=t('Sol-fa');if(/^\|/.test(title)){if(!sol)sol=title;title='';fix=true}
    title=title.replace(/^\((.*)\)$/,'$1').trim();
    s[p.f+'_s']=isTrue(g('Skipped'))?'Yes':'';
    if(p.h){s[p.f]=title;s[p.f+'_h']=hnFmt(t('Hymn'));s[p.f+'_n']=t('Tune');s[p.f+'_t']=unsfa(sol);s[p.f+'_a']=t('Author');s[p.f+'_k']=t('Key');s[p.f+'_i']=t('Song ID');s[p.f+'_ta']=t('Composer');if(pl!==PL(p,s))fix=true;return}
    // a setting from the library
    const key=t('Key'),artist=t('Composer')||t('Author'),id0=t('ID'),inP=[...fin.entries()].filter(([,o])=>o.part===p.k);
    let id=null;const o0=id0&&fin.get(id0);
    if(o0&&o0.part===p.k&&(!title||title===o0.title||(L.get(id0)||{}).l===title))id=id0;
    if(!id&&title){const hit=inP.find(([k])=>(L.get(k)||{}).l===title);if(hit)id=hit[0]}
    if(!id&&sol){const c=compact(sol),c8=c.replace(/[',]/g,''),cut=x=>x.replace(/[|:.\-]+$/,''),pre=(a,b)=>{a=cut(a);b=cut(b);return a.length>=14&&b.length>=14&&(a.indexOf(b)===0||b.indexOf(a)===0)};
      const hit=inP.find(([,o])=>o.tunes&&compact(o.tunes)===c)||inP.find(([,o])=>o.tunes&&compact(o.tunes).replace(/[',]/g,'')===c8&&c8.length>=12)||inP.find(([,o])=>o.tunes&&pre(compact(o.tunes),c));if(hit)id=hit[0]}
    const want=(title||P.named||'').toLowerCase();
    if(!id&&want&&!sol){const hits=inP.filter(([,o])=>norm(o.title).toLowerCase()===want);const h2=artist?hits.filter(([,o])=>norm(o.artist||o.group).toLowerCase()===artist.toLowerCase()):[];id=(h2[0]||hits[0]||[])[0]||null;
      if(!id&&P.named){const h=inP.find(([,o])=>norm(o.title).toLowerCase().indexOf(want+' ')===0&&!o.tunes);if(h)id=h[0]}}
    if(!id&&(title||sol||P.named)){id=newId(p.k)+created.length;const o={part:p.k,title:title||P.named||(pl&&pl!==p.label?pl:p.label),key:key,tunes:unsfa(sol),audio:'',group:'',artist:artist,language:'',hidden:''};
      fin.set(id,pick(o,OF));dbOps.push(['set',id,o]);finOrd.set(id,Math.max(0,...(seqs[p.k]||[]).map(x=>finOrd.get(x)||0))+10);seqs[p.k]=(seqs[p.k]||[]).concat([id]);created.push(id);L=labels(fin)}
    if((id||'')!==id0)fix=true;if(pl!==p.label)fix=true;
    s[p.f]=id||'';const o=id&&fin.get(id);s[p.f+'_k']=o&&key===norm(o.key)?'':key});
  return{exS:exS,sh:sh,hdr:hdr,xCells:xCells,xRows:xRows,fix:fix||created.length>0||Object.keys(dups).length>0,created:created,dups:Object.keys(dups)}}
function writeSel(T,finS,fin,L0){
  const sh=T.sh,hdr=T.hdr,H={};hdr.forEach((h,i)=>{if(h&&H[h]==null)H[h]=i});const W=hdr.length;
  const days=allDays(),byKey=new Map(days.map(d=>[d.key,d])),today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
  const used=k=>finS.has(k)&&PARTS.some(p=>hasP(finS.get(k),p))||(finS.get(k)||{}).notes||(finS.get(k)||{}).themes||T.xRows[k];
  const keys=new Set([...finS.keys()].filter(used).concat(Object.keys(T.xRows)));
  days.filter(d=>d.date>=today&&!keys.has(d.key)).slice(0,3).forEach(d=>keys.add(d.key+'|t'));
  const out=[],kind=[];
  [...keys].sort().forEach(kk=>{const tmpl=/\|t$/.test(kk),k=kk.replace(/\|t$/,''),d=byKey.get(k)||{date:k.slice(0,10),name:'',season:'',cyc:''},s=finS.get(k)||{},rows=[];
    const mk=(part,f)=>{const r=new Array(W).fill('');r[H['Part']]=part;const x=T.xCells[k+'|'+f]||{};for(const i in x)r[i]=x[i];return r};
    if(s.themes)rows.push([(()=>{const r=mk('Themes','themes');r[H['Title']]=s.themes;return r})(),'n']);
    (tmpl?PARTS:PARTS.filter(p=>hasP(s,p))).forEach(p=>{const r=mk(PL(p,s),p.f),set=(h,v)=>{r[H[h]]=v==null?'':v};set('Skipped',s[p.f+'_s']==='Yes');
      if(p.h){set('Hymn',s[p.f+'_h']);set('Title',s[p.f]);set('Key',s[p.f+'_k']);set('Tune',s[p.f+'_n']);set('Sol-fa',sfa(s[p.f+'_t']));set('Author',s[p.f+'_a']);set('Song ID',s[p.f+'_i']);set('Composer',s[p.f+'_ta'])}
      else{const id=s[p.f],o=id&&fin.get(id);set('Title',o?o.title:(id&&id.indexOf('?')===0?id.slice(1):id?'(deleted setting)':''));set('Key',s[p.f+'_k']||(o&&o.key)||'');set('Sol-fa',o?sfa(o.tunes):'');set('Composer',o?(o.artist||o.group):'');set('ID',o?id:'')}
      rows.push([r,'p',p])});
    if(s.notes)rows.push([(()=>{const r=mk('Notes','notes');r[H['Title']]=s.notes;return r})(),'n']);
    (T.xRows[k]||[]).forEach(x=>{const r=new Array(W).fill('');x.forEach((v,i)=>{if(i<W)r[i]=v});rows.push([r,'x'])});
    if(!rows.length)return;
    const f=rows[0][0],m=String(d.name||'').match(/^(\d+)\w\w Sunday in Ordinary/);
    f[H['Year']]=d.cyc||'';f[H['Date']]=new Date(d.date+'T12:00:00');f[H['Season']]=String(d.season||'').toUpperCase();f[H['Sunday']]=m?Number(m[1]):(d.name||'');
    rows.forEach((x,i)=>{out.push(x[0]);kind.push(i===0?['f',x[1],x[2]]:['r',x[1],x[2]])});out.push(new Array(W).fill(''));kind.push(['b'])});
  const last=Math.max(sh.getLastRow(),out.length+1);
  if(last>1){const all=sh.getRange(2,1,last-1,W);all.clearContent();all.clearDataValidations();all.setFontWeight('normal')}
  if(!out.length)return;
  const txt=['Part','Hymn','Title','Key','Tune','Sol-fa','Author','ID','Song ID','Composer','Sunday'].filter(h=>H[h]!=null);
  txt.forEach(h=>sh.getRange(2,H[h]+1,out.length,1).setNumberFormat('@'));sh.getRange(2,H['Date']+1,out.length,1).setNumberFormat('ddd d mmm yyyy');
  const cb=[];kind.forEach((k,i)=>{if(k[1]==='p')cb.push(colA(H['Skipped']+1)+(i+2))});if(cb.length)sh.getRangeList(cb).insertCheckboxes();
  sh.getRange(2,1,out.length,W).setValues(out);
  const firsts=[];kind.forEach((k,i)=>{if(k[0]==='f')firsts.push('A'+(i+2)+':'+colA(H['Part']+1)+(i+2))});if(firsts.length)sh.getRangeList(firsts).setFontWeight('bold');
  const lists={};OP.forEach(p=>{const l=[...L0.entries()].filter(([id,x])=>x.p===p.k&&(fin.get(id)||{}).hidden!=='Yes').map(([,x])=>x.l).sort();if(l.length)lists[p.k]=SpreadsheetApp.newDataValidation().requireValueInList(l.slice(0,500),true).setAllowInvalid(true).build()});
  kind.forEach((k,i)=>{if(k[1]==='p'&&!k[2].h&&lists[k[2].k])sh.getRange(i+2,H['Title']+1).setDataValidation(lists[k[2].k])});
  sh.getRange(1,1,1,W).setFontWeight('bold');sh.setFrozenRows(1);sh.hideColumns(H['ID']+1);sh.hideColumns(H['Song ID']+1);
}
