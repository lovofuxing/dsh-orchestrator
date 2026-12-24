import { type Row, type Snapshot } from './frames.ts'
import { decisions, status, type Projection } from './projection.ts'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const result = document.createElement(tag)
  if (className) result.className = className
  result.textContent = text
  return result
}
export function button(text: string, action: () => void, className = '') {
  const result = el('button',text,className)
  result.type = 'button'
  result.addEventListener('click',action)
  return result
}
export function time(utc:string) {
  const result = el('time',utc.slice(0,10)+' '+utc.slice(11,19)+' UTC')
  result.dateTime = utc
  return result
}
const translate = (name:string, set:Record<string,string>) => Object.hasOwn(set,name) ? set[name] : '待核实'
export const party = (id:string) => translate(id, {user:'请在原对话决定', operator:'调度方', owner:'责任岗位', reviewer:'复核岗位',
  system:'系统核实', none:'本次结果', unknown:'待确认'})
const proofState = (id:string) => translate(id, {valid:'有效', invalid:'已失效', pending:'待核验', disputed:'有争议', untested:'未检验'})
const clients = {claude:'Claude Code', codex:'Codex', opencode:'OpenCode', hidden:'不可展示'}
const receipts = {none:'尚无回执', pending:'回执待核', unknown:'结果未知，不重投', mismatch:'回执不符', matched:'回执匹配'}
const attempts = {pending:'待投递', in_flight:'已投递', settling:'结算中', accepted:'已接受', failed:'失败', stopped:'已停写', invalidated:'已失效'}
const continuity = {not_required:'无需续接', pending:'原绑定待核', verified:'原绑定已核', lost:'原会话失证'}
const policies = {new:'新会话', isolated:'隔离会话', inherit:'沿用会话', resume:'原会话续接'}
function line(name:string, value:string) {
  const item = el('div','','pair')
  item.append(el('span',name),el('span',value))
  return item
}
function record(label:string, tag:string, tone = '') {
  const item = el('article')
  const top = el('div','','spread')
  top.append(el('strong',label),el('span',tag,'tag '+tone))
  item.append(top)
  return item
}
function task(row:Row, frame:Snapshot, facts:Projection) {
  const {attempt:a, binding:b} = row
  const state = row.state === 'running' && frame.run.dispatch !== 'open' ? '已停派 · 状态待核' : status(row)
  const item = record(row.title,state)
  item.append(el('small',[row.flow,row.step,row.version,'实例 '+row.id].filter(Boolean).join('  /  ')))
  if (frame.nodes.some(other => other.id !== row.id && other.role === row.role)) {
    item.append(line('归属', [row.ticketRef,row.flowRef,row.shard].join(' / ')))
  }
  const verified = b.client !== 'hidden' && b.qualification === 'verified' && b.model
  item.append(line('执行端',translate(b.client,clients)+' · '+(verified || '模型待核')))
  if (a) {
    item.append(line('尝试 '+a.number, translate(a.state,attempts)+' · '+translate(a.receipt,receipts)),
      line('会话',translate(a.sessionPolicy,policies)+' · '+translate(b.continuity,continuity)))
  } else item.append(line('投递','暂无尝试记录'))
  if (row.reason) item.append(el('p',row.reason,'reason'))
  for (const q of facts.issues) {
    const owner = q.owner === row.id
    if (owner || q.sources.some(s => s.kind === 'node' && s.nodeRef === row.id)) {
      item.append(line(q.key, (owner ? '责任席' : '提出席')+' · '+q.phase+' · '+round(q.round)))
    }
  }
  item.append(time(row.updatedAt))
  return item
}
const round = (n:number) => n ? '第 '+n+' 轮' : '尚未返修'
export function roster(frame:Snapshot, facts:Projection, selected:string, select:(id:string)=>void) {
  const rail = el('aside','','rail')
  const title = el('div','','spread')
  title.append(el('h2','岗位与任务'),el('small',facts.roles.length+' 个岗位 · '+frame.nodes.length+' 项'))
  rail.append(title)
  const list = el('div','','roster')
  for (const role of facts.roles) {
    const choice = button('',() => select(role.id),'role '+role.badge)
    const name = el('span','','identity')
    name.append(el('strong',role.name),el('small',role.id+(role.seat ? '' : ' · 仅列表')))
    const initials = el('span',role.name.slice(-2),'initial')
    initials.setAttribute('aria-hidden','true')
    choice.append(initials,name,el('span',role.caption,'tag'))
    choice.setAttribute('aria-pressed',String(role.id === selected))
    list.append(choice)
  }
  const current = facts.roles.find(r => r.id === selected)
  if (current) {
    const detail = el('section','','instances')
    detail.setAttribute('aria-label',current.name+'的任务实例')
    detail.append(el('h3',current.name+' · '+current.rows.length+' 项任务'))
    for (const row of current.rows) detail.append(task(row,frame,facts))
    rail.append(list,detail)
  } else rail.append(el('p','本次快照未列出岗位实例。','quiet'))
  return rail
}

export const pages = ['问题','验收','证据','动态','运行'] as const
export type Page = typeof pages[number]
export function panel(frame:Snapshot, facts:Projection, page:Page, select:(id:string)=>void) {
  const {run,events,evidence,acceptance} = frame
  const items = el('div','','entries')
  const labels = (ref?:string) => evidence.find(p => p.id === ref)
  const summary = (ref?:string) => {
    const proof = labels(ref)
    return proof ? proof.label+' · '+proofState(proof.state) : '未提供核验记录'
  }
  if (page === '问题') for (const q of [...facts.open,...facts.issues.filter(q => q.state === 'closed')]) {
    const card = record(q.key+'　'+q.summary,q.phase, q.state === 'closed' ? 'finished' : 'hold')
    const owner = frame.nodes.find(n => n.id === q.owner)
    const link = owner ? button(q.ownerName+' · '+owner.step,() => select(owner.role),'inline') : el('strong',q.ownerName)
    const row = el('p','责任　')
    row.append(link,el('span','　 /　'+round(q.round)+'　 /　'+[q.baseVersion,q.candidateVersion].filter(Boolean).join(' → ')))
    card.append(row,line('来源',q.origins.join('、')), line('关闭条件',q.condition))
    items.append(card)
  }
  if (page === '验收') {
    if (acceptance.length) items.append(el('h3',facts.decisionSummary))
    for (const a of acceptance) {
      const card = record(a.label,decisions.get(a.state) ?? '待验收',a.state === 'accepted' ? 'finished' : 'hold')
      card.append(line('验收项',a.id+' · '+a.version),line('依据',summary(a.proofRef)))
      items.append(card)
    }
  }
  if (page === '证据') for (const p of evidence) {
    const card = record(p.label,proofState(p.state),p.state === 'valid' ? 'finished' : 'hold')
    const row = frame.nodes.find(n => n.id === p.sourceNode)
    const kind = translate(p.kind,{artifact:'产物',receipt:'回执',independent:'独立核验',user:'用户决定',stop:'停写',recovery:'恢复',impact:'影响'})
    card.append(el('small',[kind,p.version,row?.flow,row?.step,row?.title].filter(Boolean).join(' / ')))
    items.append(card)
  }
  if (page === '动态') for (const event of [...events].sort((a,b)=>Date.parse(b.occurredAt)-Date.parse(a.occurredAt))) {
    const entry = el('article','','event')
    entry.append(time(event.occurredAt), el('p',event.summary))
    items.append(entry)
  }
  if (page === '运行') {
    items.append(line('阶段',run.stage),line('派发',translate(run.dispatch,{open:'开放',frozen:'已停派',closed:'已关闭'})),
      line('写入',translate(run.writers,{active:'有写入',stop_requested:'已请求停写，待证明',stopped:'已停写',none:'无写者',unknown:'写入未知'})),
      line('影响',translate(run.effects,{clear:'已核清',pending:'待核',unknown:'未知'})),
      line('结算',translate(run.settlement,{settled:'已结算',pending:'待结算',reconcile:'待对账'})),
      line('交付',translate(run.delivery,{delivered:'已交回',withheld:'暂不交付',pending:'待交付',not_due:'尚未到期'})))
    if (run.recovery) items.append(line('恢复依据',summary(run.recovery.proofRef)),time(run.recovery.verifiedAt))
    for (const impact of run.impacts ?? []) {
      const card = record(translate(impact.track,{business:'业务影响',rework:'返修',recovery:'系统恢复'}),
        translate(impact.phase,{pending:'待处理',active:'进行中',blocked:'阻塞',verified:'已核实',unknown:'未知'}))
      card.append(el('p',impact.summary),line('条件',impact.condition))
      if (impact.proofRef) card.append(line('依据',summary(impact.proofRef)))
      items.append(card)
    }
  }
  if (!items.childElementCount) items.append(el('p','本次快照无'+page+'记录。','quiet'))
  return items
}
