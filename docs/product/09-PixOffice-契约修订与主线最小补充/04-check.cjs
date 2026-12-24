'use strict';
// 本地合成材料复验；只检查本稿实际使用的关键词，不是通用 JSON Schema 引擎。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { isDeepStrictEqual: same } = require('node:util');
const read = file => JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8'));
const schema = read('02-display.schema.json');
const {frames:legacy,negative,sequences,views,sceneExample} = read('../07-PixOffice-只读数据契约/03-contract-cases.json');
const supplement = read('03-补充样本.json');
const {contexts,byExample,inherit} = read('07-宿主核对样本.json');
for (const [name,config] of Object.entries(inherit)) {
  contexts[name]=structuredClone(contexts[config.from]);
  contexts[name].issues.issueA.sources=config.sources;
}
// Only adapt known local test fixtures, never a caller-supplied frame.
const frames=structuredClone(legacy);
for (const frame of Object.values(frames)) {
  assert.equal(frame.contract,'dsh-office/1.0-draft.1');
  frame.contract='dsh-office/1.0-draft.2';
  for (const issue of frame.issues||[]) {
    issue.ownership='assigned';
    issue.sources=[{kind:'node',nodeRef:issue.raisedBy}];
    delete issue.raisedBy;
  }
}
for(const [k,f] of Object.entries(supplement.frames)) {
  assert(!Object.hasOwn(frames,k)); frames[k]=f;
}
// The fixture runner supplies the read scope independently of the candidate payload.
const lookup=new Map();
for(const [key,names] of Object.entries(byExample)) for(const name of names.split(' ')) {
  assert(!lookup.has(name) && Object.hasOwn(frames,name));lookup.set(name,contexts[key]);
}
const field=(obj,key)=>obj && Object.hasOwn(obj,key)?obj[key]:undefined;
const own = (o,k) => Object.hasOwn(o,k);
const known = new Set('$schema title description definitions $ref oneOf const type required additionalProperties properties minLength maxLength pattern minimum maximum enum items minItems maxItems'.split(' '));
function audit(s) {
  for (const k of Object.keys(s)) assert(known.has(k), '未支持关键词 '+k);
  if (s.$ref) assert(/^#\/definitions\/\w+$/.test(s.$ref) && own(schema.definitions,s.$ref.split('/').pop()));
  if (s.type === 'object') {
    assert.equal(s.additionalProperties,false);
    for (const k of s.required) assert(own(s.properties,k));
  }
  for (const c of [...Object.values(s.definitions||{}), ...Object.values(s.properties||{}), ...s.oneOf||[], ...s.items?[s.items]:[]]) audit(c);
}
function fits(s,x) {
  if (s.$ref) return fits(schema.definitions[s.$ref.split('/').pop()],x);
  if (s.oneOf) return s.oneOf.filter(t=>fits(t,x)).length===1;
  if (own(s,'const')) return x===s.const;
  if (s.enum && !s.enum.includes(x)) return false;
  switch (s.type) {
    case 'object': return x!==null && typeof x==='object' && !Array.isArray(x) &&
      s.required.every(k=>own(x,k)) && Object.keys(x).every(k=>own(s.properties,k)&&fits(s.properties[k],x[k]));
    case 'array': return Array.isArray(x)&&x.length>=s.minItems&&x.length<=s.maxItems&&x.every(e=>fits(s.items,e));
    case 'string': return typeof x==='string' && [...x].length>=(s.minLength??0) && [...x].length<=(s.maxLength??Infinity) && (!s.pattern||new RegExp(s.pattern,'u').test(x));
    case 'integer': return Number.isInteger(x)&&x>=s.minimum&&x<=s.maximum;
    default: throw Error('未支持结构');
  }
}
const terminal = r => ['completed','diagnosed','reviewed','cancelled','terminated','rolled_back'].includes(r.state);
const settled = a => a && ['accepted','failed','stopped','invalidated'].includes(a.state);
const validTime = t => Number.isFinite(Date.parse(t))&&new Date(t).toISOString()===t.slice(0,-1)+'.000Z';
const distinct = a => new Set(a).size===a.length;
function check(f,host) {
  if (!fits(schema,f)) return 'shape';
  if (f.kind==='unavailable') return 'ok';
  if (!validTime(f.asOf)) return 'time';
  if (f.kind==='empty') return 'ok';
  const {roles,nodes,issues,events,evidence,acceptance,run:r}=f;
  const node = id=>nodes.find(n=>n.id===id), proof=id=>evidence.find(e=>e.id===id);
  const has = (kind,version)=>evidence.some(e=>e.kind===kind&&e.state==='valid'&&e.version===version);
  const times = [...nodes.map(n=>n.updatedAt),...events.map(e=>e.occurredAt)];
  if (r.recovery) times.push(r.recovery.verifiedAt);
  if (times.some(t=>!validTime(t)||t>f.asOf)) return 'time';
  if ([roles,nodes,issues,events,evidence,acceptance].some(list=>!distinct(list.map(x=>x.id)))||
      !distinct(nodes.flatMap(n=>n.attempt?[n.attempt.id]:[]))) return 'duplicate';
  for (const n of nodes) {
    const a=n.attempt,b=n.binding;
    if (!roles.some(e=>e.id===n.role)) return 'role';
    if (['blocked','skipped','returned'].includes(n.state)&&!n.reason) return 'reason';
    if (n.state==='running' && (!a||a.state!=='in_flight'||b.qualification!=='verified')) return 'running';
    if (n.state==='met' && (!a||a.state!=='accepted')) return 'receipt';
    if (!a) continue;
    if (a.state==='accepted'&&a.receipt!=='matched') return 'receipt';
    if (a.sessionPolicy==='resume' ? (a.number<2||b.continuity!=='verified') : a.number!==1) return 'resume';
    const independent=['R-202','R-501','R-502','R-503','R-504'].includes(n.role);
    if (independent && a.number===1&&a.sessionPolicy!=='isolated') return 'isolated';
    if (a.sessionPolicy==='inherit') {
      const src=node(a.from);
      if (!src||src===n||src.state!=='met'||src.ticketRef!==n.ticketRef||src.binding.client!==b.client||
          src.attempt?.sessionPolicy==='isolated'||['R-202','R-501','R-502','R-503','R-504'].includes(src.role)) return 'inherit';
    } else if (a.from) return 'inherit';
  }
  for (const q of issues) {
    const sources=q.sources.map(s=>s.kind==='user'?'user':'node:'+s.nodeRef);
    if (!distinct(sources)||q.sources.some(s=>s.kind==='node'&&!node(s.nodeRef))) return 'sources';
    if (q.ownership==='pending') {
      if (r.dispatch!=='frozen'||!['blocked','waiting_user'].includes(r.state)||
          !['ownership_pending','escalation','stop_pending','reconcile','risk'].includes(r.next.reason)||
          r.next.by==='owner') return 'ownership';
    } else {
      if (!node(q.owner)||q.sources.some(s=>s.kind==='node'&&s.nodeRef===q.owner)) return 'issue';
      const producers=evidence.filter(e=>e.kind==='artifact'&&e.version===q.baseVersion&&e.sourceNode);
      if (producers.length&&!producers.some(e=>e.sourceNode===q.owner)) return 'producer';
    }
    if (q.state==='escalated'&&(r.next.by!=='user'||r.dispatch!=='frozen')) return 'escalate';
  }
  if (events.some(e=>(e.nodeRef&&!node(e.nodeRef))||(e.attemptRef&&!e.nodeRef))||
      evidence.some(e=>(e.sourceNode&&!node(e.sourceNode))||(e.sourceAttempt&&!e.sourceNode))) return 'reference';
  for (const item of r.impacts||[]) {
    const e=proof(item.proofRef);
    const kind={business:'impact',recovery:'recovery',rework:'independent'}[item.track];
    if ((item.proofRef&&e?.kind!==kind)||(item.phase==='verified'&&e?.state!=='valid')) return 'impact';
  }
  if (r.state==='waiting_auth' && r.dispatch!=='frozen') return 'authorization';
  if (r.delivery==='delivered'&&!terminal(r)) return 'delivery';
  if (r.recovery && (proof(r.recovery.proofRef)?.kind!=='recovery'||proof(r.recovery.proofRef).state!=='valid')) return 'recovery';
  for (const a of acceptance) {
    const e=proof(a.proofRef);
    if ((a.proofRef&&!e)||(['accepted','rejected'].includes(a.state)&&(!e||e.state!=='valid'||e.kind!=='user'||e.version!==a.version))) return 'acceptance';
  }
  if (r.state==='completed' && (issues.some(q=>q.state!=='closed')||acceptance.some(a=>!['accepted','not_applicable'].includes(a.state)||a.version!==r.version))) return 'partial';
  const quiet = ['none','stopped'].includes(r.writers)&&r.effects==='clear'&&r.settlement==='settled';
  if (r.state==='paused' && (!quiet||r.dispatch!=='frozen'||r.writers==='stopped'&&!has('stop',r.version))) return 'pause';
  if (terminal(r)&&(!quiet||r.dispatch!=='closed'||nodes.some(n=>n.attempt&&!settled(n.attempt)))) return 'terminal';
  if (['blocked','cancelling'].includes(r.state)&&r.dispatch!=='frozen') return 'freeze';
  if (r.goal==='diagnosis'&&(r.state==='completed'||nodes.some(n=>n.flow==='F-402'&&n.step!=='N10'))) return 'diagnosis';
  if (r.goal==='spec'&&r.state==='completed') {
    // 本样本是一张票的非豁免需求链，不实现通用工作流准入判断。
    const ticket=nodes.find(n=>n.flow==='F-202'&&n.step==='N10')?.ticketRef;
    const chain=(flow,steps,version)=>{
      const members=nodes.filter(n=>n.flow===flow&&n.ticketRef===ticket&&n.state==='met');
      return members.some(start=>steps.every(step=>members.some(n=>n.step===step&&n.flowRef===start.flowRef&&
        n.flowRevision===start.flowRevision&&n.version===version)));
    };
    const v=nodes.find(n=>n.ticketRef===ticket&&n.flow==='F-201'&&n.step==='N10')?.version;
    if (!ticket||!v||!r.version||r.delivery!=='delivered'||!['artifact','independent','receipt'].every(k=>has(k,r.version))||
        !chain('F-201',['N10','N20','N30'],v)||!chain('F-202',['N10','N20'],r.version)) return 'spec';
  }
  if (!distinct(nodes.map(n=>JSON.stringify([n.ticketRef,n.flowRef,n.step,n.shard])))) return 'identity';
  return compareHost(f,host);
}

// Additional host checks: the ledger is never exported to the display layer.
function compareHost(f,h) {
  const {nodes,evidence,acceptance,run:r}=f;
  const node=id=>nodes.find(n=>n.id===id), proof=id=>evidence.find(e=>e.id===id);
  if (!h||Object.keys(h.scope).some(k=>f.scope[k]!==h.scope[k])) return 'scope';
  for(const id of h.zeroDispatch||[]) if(!node(id)||node(id).attempt) return 'attempt-number';
  for(const n of nodes) if(n.attempt) {
    const a=n.attempt, record=field(h.attempts,a.id);
    if(!record||record[0]!==n.id||record[1]!==a.number||record[2]!==a.sessionPolicy) return 'attempt-number';
  }
  for(const e of evidence) {
    const record=field(h.proofs,e.id);
    if(!record||record[0]!==e.kind||record[1]!==e.version) return 'proof-link';
    if(e.kind==='independent') {
      const check=field(h.independent,e.id);
      const reviewer=node(e.sourceNode), writer=check&&node(check[0]);
      if(!reviewer||!writer||record[2]!==reviewer.id||writer===reviewer||
         reviewer.role!==check[1]||reviewer.step!==check[2]||reviewer.ticketRef!==writer.ticketRef||
         reviewer.flowRef!==writer.flowRef || !e.sourceAttempt) return 'reviewer';
    }
    if(e.sourceNode!==record[2]||e.sourceAttempt!==record[3]||
       (e.sourceAttempt&&field(h.attempts,e.sourceAttempt)?.[0]!==e.sourceNode)) return 'attempt-link';
  }
  for(const e of f.events) if(e.attemptRef && field(h.attempts,e.attemptRef)?.[0]!==e.nodeRef) return 'attempt-link';
  for(const q of f.issues) {
    const origin=field(h.issues,q.id);
    if(!origin||origin.base!==q.baseVersion||origin.owner!==q.owner) return 'producer';
    const expected=origin.sources;
    const actual=q.sources.map(s=>s.kind==='user'?'user':'node:'+s.nodeRef);
    if(!expected || !same([...expected].sort(),actual.sort())) return 'sources';
    if(q.ownership==='pending') continue;
    if(q.candidateVersion||['rechecking','closed'].includes(q.state)) {
      const target=field(origin.versions,q.round);
      if(!target||target!==q.candidateVersion||!evidence.some(e=>e.kind==='artifact'&&e.state==='valid'&&
        e.version===target&&e.sourceNode===q.owner)) return 'candidate';
    }
  }
  for(const a of acceptance) if(['accepted','rejected','not_applicable'].includes(a.state)) {
    const decision=field(h.decisions,a.proofRef), p=proof(a.proofRef);
    if(!p||p.kind!=='user'||p.state!=='valid'||p.version!==a.version||!decision||
      !same(decision,[a.id,a.state,true])) return 'decision';
  }
  if(r.recovery) {
    const chain=h.recovery, stop=chain?.stop, verified=chain?.verified;
    const prior=proof(stop?.id), confirmation=proof(r.recovery.proofRef);
    // The user-paused branch has an authoritative stop record and an explicit restart grant.
    const after=node(prior?.sourceNode)?.attempt;
    if(chain?.authorized!==true||!stop||!verified||!chain.incident||chain.incident!==stop.incident||
       !after||chain.stoppedAttempt!==prior?.sourceAttempt||chain.restartAttempt!==after.id||
       after.id===prior.sourceAttempt||after.sessionPolicy!=='resume'||
       !validTime(chain.authorizedAt)||chain.authorizedAt<stop.time||chain.authorizedAt>r.recovery.verifiedAt||
       chain.incident!==verified.incident||verified.id!==r.recovery.proofRef||
       prior?.kind!=='stop'||prior.state!=='valid'||prior.version!==confirmation.version||
       !validTime(stop.time)||stop.time>r.recovery.verifiedAt||verified.time!==r.recovery.verifiedAt) return 'chronology';
  }
  return 'ok';
}

// 这里模拟已受信宿主传来的视图上下文，不证明真实身份或权限。
function trace(steps) {
  let current, open=true, gen=1;
  const first=steps[0]==='firstMismatch'?frames.wait:frames[steps[0]];
  let epoch=first.epoch, scope=first.scope;
  let source=lookup.get(steps[0]==='firstMismatch'?'wait':steps[0]);
  const clear = why => { current=undefined; open=false; gen++; return why; };
  return steps.map(k=>{
    if (['revoke','disconnect'].includes(k)) return clear('clear');
    if (['switch','reopen'].includes(k)) {
      clear('clear'); epoch=k==='switch'?frames.other.epoch:'newView';
      if (k==='switch') {scope=frames.other.scope;source=lookup.get('other');}
      open=true; return 'clear';
    }
    const requestGen=['late','lateDeny'].includes(k)?1:gen;
    if (!open||requestGen!==gen) return 'ignore';
    let f=k==='late'?frames.delivered:k==='lateDeny'?frames.deny:frames[k];
    if (epoch==='newView'&&k==='resumed') f={...frames.resumed,epoch,seq:1};
    if (k==='newEmpty') f={...frames.empty,seq:2,asOf:'2026-01-10T01:12:00Z'};
    if (k==='lostOrigin') {
      f=structuredClone(frames.assignedAwaitingAuth);
      f.issues[0].sources.shift();
    }
    if (k==='firstMismatch') f={...frames.other,epoch};
    if (k==='reversed') f={...frames.parallel,seq:4,nodes:[...frames.parallel.nodes].reverse()};
    if (k==='changedModel') {
      f=structuredClone(frames.repair); f.nodes[0].binding.model='Other';
    }
    if (k==='appendix') {
      f=structuredClone(frames.delivered); f.seq++;
      f.evidence.push({...f.evidence[0],id:'appendix',label:'迟到旧版证据，仅归档'});
    }
    if (k==='mismatch') f={...frames.other,epoch};
    if (k==='changedResult') { f=structuredClone(frames.diag); f.seq++; f.run.version='d2'; }
    if (k==='revived') f={...frames.repair,seq:11,asOf:'2026-01-10T01:11:00Z'};
    if (k==='reopened') {
      f=structuredClone(frames.repair);
      f.nodes[0].attempt={...f.nodes[0].attempt,id:'aauthor1',number:1,sessionPolicy:'new'};
    }
    if (f.kind==='unavailable') return clear('clear');
    if (f.epoch!==epoch) return 'ignore';
    const atRevision=lookup.get(k==='lostOrigin'?'assignedAwaitingAuth':k)||source;
    if (!same(scope,f.scope)||check(f,atRevision)!=='ok') return clear('reload');
    if (current) {
      if (!same(current.scope,f.scope)) return clear('reload');
      if (f.seq<current.seq) return 'ignore';
      if (f.seq===current.seq) return same(current,f)?'ignore':clear('reload');
      if (f.asOf<current.asOf) return clear('reload');
      if (current.run&&terminal(current.run)) {
        const frozen=['scope','roles','nodes','issues','run','acceptance'];
        if (frozen.some(key=>!same(current[key],f[key]))||
            current.evidence.some(e=>!f.evidence.some(x=>same(e,x)))) return clear('reload');
      }
      for (const n of f.nodes||[]) {
        const prev=current.nodes.find(p=>p.id===n.id);
        if (!prev) continue;
        if (['role','ticketRef','flowRef','step','shard'].some(key=>n[key]!==prev[key])) return clear('reload');
        const a=prev.attempt,b=n.attempt;
        if (a&&b&&['client','model','family'].some(key=>prev.binding[key]!==n.binding[key])) return clear('reload');
        if (a&&(!b||b.number<a.number||((b.id===a.id)!==(b.number===a.number))||
            b.id===a.id&&settled(a)&&b.state!==a.state)) return clear('reload');
      }
    }
    current=f; return 'show';
  });
}
function badge(r,rows) {
  if (['cancelled','terminated','rolled_back'].includes(r.state)) return 'closed';
  if (['blocked','paused','cancelling'].includes(r.state)||rows.some(n=>['blocked','recheck','invalidated','waiting_auth','returned','receipt_pending'].includes(n.state))) return 'hold';
  if (rows.some(n=>n.state==='running')) return 'working';
  if (rows.length&&rows.every(n=>n.state==='met')) return 'finished';
  return 'waiting';
}
audit(schema);
for (const [name,f] of Object.entries(frames)) assert.equal(check(f,lookup.get(name)),'ok',name);
const revised=[...supplement.gap,...supplement.extra];
assert.deepEqual(supplement.gap.map(t=>t.id),Array.from({length:10},(_,i)=>'G'+(i+1)));
assert(distinct([...negative,...revised].map(n=>n.id)));
for (const n of [...negative,...revised]) {
  const f=structuredClone(frames[n.base]), host=structuredClone(lookup.get(n.base));
  const chain=n.path.split('.'), last=chain.pop();
  let dst=n.source==='host'?host:f;
  for (const key of chain) { assert(own(dst,key)); dst=dst[key]; }
  if(n.omit) { assert(own(dst,last)); delete dst[last]; }
  else {
    assert.notDeepEqual(dst[last],n.value);
    Object.defineProperty(dst,last,{value:n.value,enumerable:true});
  }
  const observed=check(f,host);
  assert.notEqual(n.expect,'ok');
  assert.equal(observed,n.expect,n.id+' '+n.caseName);
  if(n.id.startsWith('G')) console.log(n.id,observed);
}
for (const t of [...sequences,...supplement.sequences]) assert.deepEqual(trace(t.steps),t.expect,t.id+' '+t.title);
for (const v of views) {
  const f=frames[v.frame],rows=f.nodes.filter(n=>n.role===v.role);
  assert.equal(badge(f.run,[...rows].reverse()),v.badge,v.frame);
  assert.equal(rows.length,v.count,v.frame); assert.equal(badge(f.run,rows),v.badge,v.frame);
  assert.equal(f.run.next.reason,v.reason,v.frame);
}
// 一张确定的映射对照，不加载上游库或场景。
const sample=frames[sceneExample.source];
const seats={'R-201':'file-agent','R-202':'review-agent','R-501':'data-agent','R-203':'app-agent'};
assert.deepEqual(sceneExample.dashboard,{
  schemaVersion:'1.0',conversationId:sample.scope.conversationRef,seq:sample.seq,
  workspace:{id:sample.scope.runRef,name:sample.run.title},
  employees:sample.roles.map(r=>({id:r.id,name:r.name,sceneActorId:seats[r.id]})),
  tasks:sample.nodes.map(n=>({id:n.id,title:n.title,assigneeId:n.role,
    status:({running:'running',dependency:'queued'})[n.state],updatedAt:n.updatedAt})),events:[]
});
const q=sample.issues[0], source=sample.nodes.find(n=>n.id===q.owner);
assert.equal(source.binding.continuity,'verified'); assert.equal(source.attempt.sessionPolicy,'resume');
assert.equal(source.state,'running'); assert.equal(q.state,'repairing');
assert.deepEqual(sceneExample.summary,{primary:'原主笔修订中 · 尝试 '+source.attempt.number,
  stage:sample.run.stage,next:sample.run.next.summary,issue:q.key,round:q.round});
const baseCount=Object.keys(legacy).length+negative.length+sequences.length+views.length+1;
const newFrames=Object.keys(supplement.frames).length;
assert.equal(baseCount,110);
console.log(JSON.stringify({baseCount,newFrames,gap:supplement.gap.length,extra:supplement.extra.length,
  sequencesAdded:supplement.sequences.length,total:baseCount+newFrames+revised.length+supplement.sequences.length,failed:0}));
