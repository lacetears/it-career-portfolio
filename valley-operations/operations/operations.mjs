import {createServer} from 'node:http';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {compareService} from '../engine/scenarios.mjs';
import {releasedPacket} from '../engine/permit-release.mjs';
import {sources} from '../engine/permit-rules.mjs';
import {roles,decision,permitted,editRole,reviewRole} from './workflow.mjs';

const feed = JSON.parse(readFileSync(new URL('../engine/feed.json',import.meta.url)));
const db = new DatabaseSync(process.env.OPERATIONS_DB || new URL('./operations.db',import.meta.url).pathname);
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS account_keys(key_hash TEXT PRIMARY KEY,account TEXT NOT NULL REFERENCES accounts(id));
CREATE TABLE IF NOT EXISTS invites(code TEXT PRIMARY KEY,workspace TEXT NOT NULL,role TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,account TEXT REFERENCES accounts(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,owner TEXT NOT NULL REFERENCES accounts(id),
kind TEXT NOT NULL,status TEXT NOT NULL,version INTEGER NOT NULL,title TEXT NOT NULL,payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,record TEXT NOT NULL REFERENCES records(id),actor TEXT NOT NULL REFERENCES accounts(id),
action TEXT NOT NULL,note TEXT NOT NULL,version INTEGER NOT NULL,at TEXT NOT NULL,snapshot TEXT);
CREATE INDEX IF NOT EXISTS record_workspace ON records(workspace,kind);
CREATE INDEX IF NOT EXISTS event_record ON events(record,id);
`);
const secret = () => randomBytes(24).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('hex');
const get = (query,...args) => db.prepare(query).get(...args);
const many = (query,...args) => db.prepare(query).all(...args);
const run = (query,...args) => db.prepare(query).run(...args);
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const now = () => new Date().toISOString();
const routePrefix = '/operations';
const duration = 12*60*60*1000;
const fail = (status,message) => Object.assign(new Error(message),{status});
const tokenOf = req => (req.headers.cookie ?? '').match(/(?:^|; *)valley_work=([\w-]+)/)?.[1];
const csrfOf = token => hash('csrf:' + token);
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result=fn(); db.exec('COMMIT'); return result; }
  catch(error) { db.exec('ROLLBACK'); throw error; }
}
function login(req,res,account) {
  const token=secret();
  const previous=tokenOf(req);
  if(previous) run('DELETE FROM sessions WHERE token=?',hash(previous));
  run('INSERT INTO sessions VALUES(?,?,?)',hash(token),account,Date.now()+duration);
  const secure=req.socket.encrypted || req.headers['x-forwarded-proto']==='https' || !/^(localhost|127\.0\.0\.1)(:|$)/.test(req.headers.host??'');
  res.setHeader('Set-Cookie',`valley_work=${token}; Path=/operations; HttpOnly; SameSite=Strict; Max-Age=43200${secure?'; Secure':''}`);
  return token;
}
function showAccessKey(req,res,id) {
  const key=secret();
  run('INSERT INTO account_keys VALUES(?,?)',hash(key),id);
  const token=login(req,res,id);
  const actor=get('SELECT * FROM accounts WHERE id=?',id);
  page(res,'Save your sign-in key',`<p>Keep this key private. It lets you reopen this account after signing out.</p><pre>${escape(key)}</pre><a class="button" href="/operations/">Open workspace</a>`,actor,token);
}
const csrf = token => `<input type="hidden" name="csrf" value="${csrfOf(token)}">`;
function page(res,title,content,actor,token,status=200) {
  res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} | Valley Operations</title><link rel="stylesheet" href="/operations/style.css"><header><a href="/operations/">Valley Operations</a>${actor? `<form method="post" action="/operations/logout">${csrf(token)}<span>${escape(actor.role)}</span><button>Sign out</button></form>`:''}</header><main><h1>${escape(title)}</h1>${content}</main></html>`);
}
function go(res,path) {res.writeHead(303,{Location:routePrefix+path}).end();}
function log(record,actor,action,note,snapshot=null) {
  run('INSERT INTO events(record,actor,action,note,version,at,snapshot) VALUES(?,?,?,?,?,?,?)',
    record.id,actor.id,action,note,record.version,now(),snapshot?JSON.stringify(snapshot):null);
}
function clean(form,name,max=350) {
  const value=(form.get(name)??'').trim();
  if(!value || value.length>max) throw fail(400,`Enter ${name} (up to ${max} characters).`);
  return value;
}
function inputKind(value) { if(!['transit','permit'].includes(value)) throw fail(404,'Unknown workflow.'); return value; }
const dayKey = value => value.replaceAll('-','');
const dateFrom = key=>key.slice(0,4)+'-'+key.slice(4,6)+'-'+key.slice(6);
const formatTime = sec => String(Math.floor(sec/3600)).padStart(2,'0')+':'+String(Math.floor(sec/60)%60).padStart(2,'0');
function scheduledDate(value) {
  const date=new Date(value+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)|| !Number.isFinite(+date)||date.toISOString().slice(0,10)!==value||
     dayKey(value)<feed.info.feed_start_date||dayKey(value)>feed.info.feed_end_date) throw fail(400,'Choose a date covered by the loaded schedule.');
  return value;
}
function seconds(value) {
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw fail(400,'Choose a valid time.');
  return Number(value.slice(0,2))*3600+Number(value.slice(3))*60;
}
function fromForm(form,kind) {
  const title=clean(form,'title',100);
  if(kind==='permit') {
    const answers=Object.fromEntries(['preparation','existing','operating'].map(field=>[field,form.get(field)]));
    for(const [field,values] of Object.entries(permitOptions)) {
      if(!Object.hasOwn(values,answers[field])) throw fail(400,'Choose a supported operation type.');
    }
    return {title,payload:{answers,summary:clean(form,'summary',600)}};
  }
  const origin=form.get('origin');
  const omitRoute=form.get('omitRoute');
  if(!Object.hasOwn(feed.stops,origin)|| (omitRoute && !Object.hasOwn(feed.routes,omitRoute))) throw fail(400,'Choose a valid stop and route.');
  const start=seconds(form.get('start')??'');
  const deadline=seconds(form.get('deadline')??'');
  if(start>=deadline) throw fail(400,'The deadline must follow departure.');
  const base={origin,start,deadline,transfers:1};
  const baseline={...base,date:scheduledDate(form.get('baseline')??'')};
  const proposal={...base,date:scheduledDate(form.get('proposal')??''),omitRoute};
  return {title,payload:{baseline,proposal,summary:clean(form,'summary',600)}};
}
const permitOptions={
  preparation:{unsure:'Still deciding',shelf:'Shelf-stable packaged food',limited:'Limited handling',cooked:'Cook and hold on the vehicle'},
  existing:{no:'No',yes:'Yes'}, operating:{regular:'Regular McAllen location',event:'Special event'}
};
const options=(values,selected)=>Object.entries(values).map(([id,name])=>`<option value="${escape(id)}"${id===selected?' selected':''}>${escape(name)}</option>`).join('');
function editor(kind,token,record) {
  const payload=record?JSON.parse(record.payload):{};
  const baseline=payload.baseline??{},proposal=payload.proposal??{};
  const dateLimits=`min="${dateFrom(feed.info.feed_start_date)}" max="${dateFrom(feed.info.feed_end_date)}"`;
  const action=record?`/operations/records/${record.id}/edit`:`/operations/new/${kind}`;
  const fields=kind==='permit'? `<label>Food preparation<select name="preparation">${options(permitOptions.preparation,payload.answers?.preparation)}</select></label><label>Existing Texas local license<select name="existing">${options(permitOptions.existing,payload.answers?.existing)}</select></label><label>Operating site<select name="operating">${options(permitOptions.operating,payload.answers?.operating)}</select></label>`:
    `<label>Origin<select name="origin">${options(Object.fromEntries(Object.entries(feed.stops).map(([id,[name]])=>[id,name+' ('+id+')'])),baseline.origin??'100')}</select></label><label>Baseline date<input required type="date" name="baseline" value="${baseline.date??'2026-12-05'}" ${dateLimits}></label><label>Proposal date<input required type="date" name="proposal" value="${proposal.date??'2026-12-06'}" ${dateLimits}></label><label>Depart after<input required type="time" name="start" value="${formatTime(baseline.start??32400)}"></label><label>Arrive by<input required type="time" name="deadline" value="${formatTime(baseline.deadline??36000)}"></label><label>Simulate removing a route<select name="omitRoute">${options({'':'Keep all routes',...feed.routes},proposal.omitRoute)}</select></label>`;
  return `<form class="panel fields" method="post" action="${action}">${csrf(token)}${record?`<input type="hidden" name="version" value="${record.version}">`:''}<label>Title<input required name="title" maxlength="100" value="${escape(record?.title)}"></label>${fields}<label class="wide">${kind==='permit'?'Operation summary (sample data only)':'Planning question'}<textarea required name="summary" maxlength="600">${escape(payload.summary)}</textarea></label><button>Save ${record?'revision':'draft'}</button></form>`;
}
function evidence(record) {
  const payload=JSON.parse(record.payload);
  const submitted=get("SELECT snapshot FROM events WHERE record=? AND action='submit' AND version<=? ORDER BY id DESC LIMIT 1",record.id,record.version);
  if(submitted && !['draft','changes requested'].includes(record.status)) return JSON.parse(submitted.snapshot);
  if(record.kind==='permit') {
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    return {packet:releasedPacket(payload.answers,date),effectiveAsOf:date};
  }
  return {feedVersion:feed.info.feed_version,feedHash:feed.sha256,comparison:compareService(feed,payload.baseline,payload.proposal)};
}
function renderEvidence(record) {
  const report=evidence(record);
  if(record.kind==='permit') return `<section class="panel"><h2>Checklist evidence</h2><p>Guidance snapshot ${escape(report.effectiveAsOf)}</p><ol>${report.packet.map(item=>`<li><strong>${escape(item.en[0])}</strong><p>${escape(item.en[1])}</p><a href="${escape(sources[item.source])}">Agency source</a></li>`).join('')}</ol></section>`;
  const {before,after,destinations}=report.comparison;
  return `<section class="panel"><h2>Service impact</h2><div class="metrics"><span><strong>${before}</strong> Baseline reachable stops</span><span><strong>${after}</strong> Proposed reachable stops</span></div><table><thead><tr><th>Destination</th><th>Baseline</th><th>Proposal</th></tr></thead><tbody>${destinations.map(row=>`<tr><td><a href="${escape(row.place.source)}">${escape(row.place.name)}</a></td><td>${row.before?formatTime(row.before.arrival):'Unavailable'}</td><td>${row.after?formatTime(row.after.arrival):'Unavailable'}</td></tr>`).join('')}</tbody></table><p>Feed ${escape(report.feedVersion)}. Scheduled trips with an estimated final walk. Confirm pedestrian access separately.</p></section>`;
}
function recordPage(res,record,actor,token) {
  const events=many('SELECT e.*,a.role FROM events e JOIN accounts a ON a.id=e.actor WHERE record=? ORDER BY e.id DESC',record.id);
  const actions=['submit','approve','return'].filter(action=>decision(record,actor,action));
  const canEdit=actor.role===editRole[record.kind]&&['draft','changes requested'].includes(record.status);
  const status=`<div class="record-meta"><strong>${escape(record.status)}</strong><span>Revision ${record.version}</span><a href="/operations/records/${record.id}/evidence">Download evidence</a></div>`;
  const buttons=actions.map(action=>`<button name="action" value="${action}">${{submit:'Submit for review',approve:record.kind==='permit'?'Mark preparation reviewed':'Approve plan',return:'Request changes'}[action]}</button>`).join('');
  page(res,record.title,`<p><a href="/operations/">Back to queue</a></p>${status}${renderEvidence(record)}
  ${actions.length?`<form class="panel fields" method="post" action="/operations/records/${record.id}/decision">${csrf(token)}<input type="hidden" name="version" value="${record.version}"><label class="wide">Action note<textarea name="note" required maxlength="600"></textarea></label><div class="wide actions">${buttons}</div></form>`:''}
  ${canEdit?`<details class="panel"><summary>Edit draft</summary>${editor(record.kind,token,record)}</details>`:''}
  <section class="panel"><h2>Record history</h2><ol class="timeline">${events.map(event=>`<li><strong>${escape(event.action)}</strong> · ${escape(event.role)} · <time datetime="${escape(event.at)}">${escape(event.at.slice(0,16).replace('T',' '))} UTC</time><p>${escape(event.note)}</p></li>`).join('')}</ol></section>`,actor,token);
}
async function getForm(req) {
  if(req.headers['sec-fetch-site']==='cross-site') throw fail(403,'Cross-site form submission rejected.');
  if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) throw fail(415,'Unsupported form submission.');
  let text='';
  for await(const chunk of req) {text+=chunk; if(Buffer.byteLength(text)>16_384) throw fail(413,'Form too large.');}
  return new URLSearchParams(text);
}
createServer(async(req,res)=>{
  const url=new URL(req.url,'http://local');
  const token=tokenOf(req);
  let actor=token&&get('SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.token=? AND expires>?',hash(token),Date.now());
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'");
  let path=url.pathname;
  if(path==='/'||path==='/operations') return go(res,'/');
  if(!path.startsWith('/operations/')) return page(res,'Page missing','',actor,token,404);
  path=path.slice(routePrefix.length);
  try {
    if(req.method==='GET'&&path==='/style.css') {
      return res.writeHead(200,{'Content-Type':'text/css'}).end(readFileSync(new URL('./style.css',import.meta.url)));
    }
    if(req.method==='GET'&&path==='/'&&!actor) {
      return page(res,'Permit and transit workspaces',`<p class="lede">Run a transit service review or a sample food-vendor intake case.</p><div class="grid"><form class="panel" method="post" action="/operations/start"><h2>Start a workspace</h2><p>Open the transit planner account. Create one-time codes for the other team roles.</p><button>Create workspace</button></form><form class="panel" method="post" action="/operations/join"><h2>Join a workspace</h2><label>One-time access code<input name="code" required autocomplete="off" maxlength="96"></label><button>Join</button></form><form class="panel" method="post" action="/operations/sign-in"><h2>Return to your workspace</h2><label>Sign-in key<input name="key" type="password" required autocomplete="current-password" maxlength="96"></label><button>Sign in</button></form></div>`,null);
    }
    if(req.method==='POST') {
      const form=await getForm(req);
      if(path==='/start'&&!actor) {
        const id=randomUUID();
        run('INSERT INTO accounts VALUES(?,?,?)',id,randomUUID(),'planner');
        return showAccessKey(req,res,id);
      }
      if(path==='/join'&&!actor) {
        const id=transaction(()=>{
          const hashed=hash(clean(form,'code',96));
          const invite=get('SELECT * FROM invites WHERE code=? AND expires>?',hashed,Date.now());
          if(!invite) throw fail(403,'This access code is invalid, used or expired.');
          run('DELETE FROM invites WHERE code=?',hashed);
          const id=randomUUID();
          run('INSERT INTO accounts VALUES(?,?,?)',id,invite.workspace,invite.role);
          return id;
        });
        return showAccessKey(req,res,id);
      }
      if(path==='/sign-in'&&!actor) {
        const found=get('SELECT account FROM account_keys WHERE key_hash=?',hash(clean(form,'key',96)));
        if(!found) throw fail(403,'Sign-in key is invalid.');
        login(req,res,found.account);
        return go(res,'/');
      }
      if(!actor||form.get('csrf')!==csrfOf(token)) throw fail(403,'Sign in and reload the form.');
      if(path==='/logout') {
        run('DELETE FROM sessions WHERE token=?',hash(token));
        res.setHeader('Set-Cookie','valley_work=; Path=/operations; HttpOnly; SameSite=Strict; Max-Age=0');
        return go(res,'/');
      }
      if(path==='/invite' && actor.role==='planner') {
        const role=clean(form,'role',40);
        if(!roles.includes(role)) throw fail(400,'Unknown role.');
        const code=secret();
        run('INSERT INTO invites VALUES(?,?,?,?)',hash(code),actor.workspace,role,Date.now()+3600000);
        return page(res,'One-time access code',`<p>For the ${escape(role)} role. Copy this code and open the workspace in a separate browser profile or private window. It expires in one hour.</p><pre>${escape(code)}</pre><p><a href="/operations/">Back to queue</a></p>`,actor,token);
      }
      if(path.startsWith('/new/')) {
        const kind=inputKind(path.slice(5));
        if(actor.role!==editRole[kind]) throw fail(403,'Your role cannot create this record.');
        const {title,payload}=fromForm(form,kind);
        const record={id:randomUUID(),version:1};
        transaction(()=>{
          run('INSERT INTO records VALUES(?,?,?,?,?,?,?,?)',record.id,actor.workspace,actor.id,kind,'draft',1,title,JSON.stringify(payload));
          log(record,actor,'Draft created',payload.summary);
        });
        return go(res,'/records/'+record.id);
      }
      const match=path.match(/^\/records\/([\w-]+)\/(edit|decision)$/);
      if(match) {
        const [,id,operation]=match;
        transaction(()=>{
          const record=get('SELECT * FROM records WHERE id=?',id);
          if(!record||!permitted(record,actor)) throw fail(404,'Record unavailable for this role.');
          if(String(record.version)!==form.get('version')) throw fail(409,'The record changed. Reload to see the latest revision.');
          if(operation==='edit') {
            if(actor.role!==editRole[record.kind]||!['draft','changes requested'].includes(record.status)) throw fail(403,'This record is not editable.');
            const {title,payload}=fromForm(form,record.kind);
            run('UPDATE records SET title=?,payload=?,version=version+1 WHERE id=?',title,JSON.stringify(payload),id);
            log({...record,version:record.version+1},actor,'Draft updated',payload.summary);
            return;
          }
          const action=clean(form,'action',20);
          const status=decision(record,actor,action);
          if(!status) throw fail(403,'This action is unavailable for your role or the current status.');
          const note=clean(form,'note',600);
          const snapshot=action==='submit'?evidence(record):null;
          run('UPDATE records SET status=?,version=version+1 WHERE id=?',status,id);
          log({...record,version:record.version+1},actor,action,note,snapshot);
        });
        return go(res,'/records/'+id);
      }
    }
    if(!actor) throw fail(403,'Open the workspace and sign in first.');
    if(req.method==='GET'&&path==='/') {
      const records=many('SELECT * FROM records WHERE workspace=? ORDER BY rowid DESC',actor.workspace).filter(record=>permitted(record,actor));
      let create='';
      for(const kind of Object.keys(editRole)) if(editRole[kind]===actor.role) create=`<a class="button" href="/operations/new/${kind}">New ${kind==='transit'?'service plan':'permit case'}</a>`;
      const invite=actor.role==='planner'?`<form class="panel actions" method="post" action="/operations/invite">${csrf(token)}<label>Invite a workspace member<select name="role">${options(Object.fromEntries(roles.map(role=>[role,role])))}</select></label><button>Create one-time code</button></form>`:'';
      return page(res,'Workspace queue',`<p class="lede">${escape(actor.role)} workspace. Use fictional permit details. Transit plans use the bundled Metro McAllen schedule.</p>${create}${invite}<section class="panel"><h2>Your records</h2>${records.length?`<ul class="queue">${records.map(record=>`<li><a href="/operations/records/${record.id}">${escape(record.title)}</a><span>${escape(record.status)}</span></li>`).join('')}</ul>`:'<p>No records in this queue yet.</p>'}</section>`,actor,token);
    }
    if(req.method==='GET'&&path.startsWith('/new/')) {
      const kind=inputKind(path.slice(5));
      if(actor.role!==editRole[kind]) throw fail(403,'Your role cannot create this record.');
      return page(res,kind==='transit'?'New service plan':'New permit case',editor(kind,token),actor,token);
    }
    const match=path.match(/^\/records\/([\w-]+)(\/evidence)?$/);
    if(req.method==='GET'&&match) {
      const record=get('SELECT * FROM records WHERE id=?',match[1]);
      if(!record||!permitted(record,actor)) throw fail(404,'Record unavailable for this role.');
      if(match[2]) {
        res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="valley-evidence.json"'});
        return res.end(JSON.stringify({status:record.status,title:record.title,parameters:JSON.parse(record.payload),evidence:evidence(record)},null,2));
      }
      return recordPage(res,record,actor,token);
    }
    throw fail(404,'Page not found.');
  } catch(error) {
    if(!error.status) console.error(error);
    page(res,'Unable to complete request',`<p>${escape(error.status?error.message:'Unexpected server error.')}</p><a href="/operations/">Back to workspace</a>`,actor,token,error.status||500);
  }
}).listen(Number(process.env.PORT||3000),'0.0.0.0');
