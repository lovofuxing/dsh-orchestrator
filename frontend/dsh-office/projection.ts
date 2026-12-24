import type { World } from '../pixoffice/packages/runtime/dist/model.js'
import { terminal, type Row, type Snapshot } from './frames.ts'
export { accept, type Frame, type Grant, type Snapshot } from './frames.ts'

const seats = new Map([['R-201','file-agent'], ['R-202','review-agent'], ['R-501','data-agent'], ['R-203','app-agent']])
const nodeNames = new Map(Object.entries({blocked:'受阻', receipt_pending:'结果待核', returned:'待续接', waiting_auth:'待授权',
  invalidated:'结论失效', recheck:'待复核', running:'执行中', dependency:'等待上游', ready:'待开始', skipped:'已跳过', met:'已达标'}))
const runNames = new Map(Object.entries({plan_pending:'计划待确认', ready:'待开始', running:'进行中', waiting_user:'待你决定',
  waiting_auth:'待授权', paused:'已暂停', blocked:'受阻', cancelling:'取消核查中', completed:'已完成', diagnosed:'已诊断',
  reviewed:'评审结束', cancelled:'已取消', terminated:'已终止', rolled_back:'已回滚'}))
export const decisions = new Map(Object.entries({accepted:'接受', rejected:'拒收', disputed:'有争议', not_applicable:'不适用', pending:'待验收'}))
const issueNames = new Map(Object.entries({open:'待处理', returned:'已退回', repairing:'返修中', rechecking:'待复核',
  closed:'已关闭', reopened:'重新打开', disputed:'争议中', escalated:'待裁定'}))
const closed = new Set(['cancelled','terminated','rolled_back'])

function headlineFor(frame: Snapshot) {
  const { run, issues, nodes } = frame
  const fallback = runNames.get(run.state) ?? '状态待核'
  if (terminal.has(run.state) || run.state === 'paused') return fallback
  if (run.writers === 'stop_requested' || run.next.reason === 'stop_pending') return run.state === 'cancelling' ? '取消中 · 停写待证' : '停写待证'
  if (nodes.some(n => n.state === 'receipt_pending' || n.attempt?.receipt === 'unknown')) return '结果待核'
  if (run.settlement === 'reconcile') return '影响待核'
  if (run.next.reason === 'binding_lost') return '原会话失证'
  if (issues.some(q => q.state === 'escalated' && q.round === 2)) return '两轮未结 · 待裁定'
  if (issues.some(q => q.ownership === 'pending')) return '责任待确认'
  if (run.state !== 'running') return fallback
  if (nodes.some(n => n.state === 'blocked')) return '部分受阻'
  if (run.next.reason === 'return_pending') return '待原席续接'
  if (issues.some(q => q.state === 'rechecking')) return '待原席复核'
  if (issues.some(q => q.state === 'repairing')) {
    const verified = issues.some(q => q.state === 'repairing' && nodes.some(n => n.id === q.owner &&
      status(n) === '执行中' && n.attempt?.sessionPolicy === 'resume' && n.binding.continuity === 'verified'))
    if (!verified || run.dispatch !== 'open' || run.settlement !== 'settled') return '返修待核'
    return run.recovery ? '已恢复 · 返修中' : '返修中'
  }
  return run.recovery ? '已恢复' : fallback
}

export function status(row: Row) {
  if (row.state === 'running') {
    const { attempt, binding } = row
    if (!attempt || attempt.state !== 'in_flight' || !['none','pending'].includes(attempt.receipt) ||
        binding.qualification !== 'verified' || !binding.model || binding.client === 'hidden') return '待核实'
    const resume = attempt.sessionPolicy === 'resume'
    if (attempt.number > 1 && !resume) return '待核实'
    if (binding.continuity !== 'verified' && (resume || binding.continuity !== 'not_required')) return '待核实'
  }
  return nodeNames.get(row.state) ?? '待核实'
}
function priority(row: Row) {
  if (row.state === 'met' || row.state === 'skipped') return 3
  if (row.state === 'dependency' || row.state === 'ready') return 2
  return status(row) === '执行中' ? 1 : 0
}
function order(a:Row,b:Row) {
  return priority(a)-priority(b) || Date.parse(b.updatedAt)-Date.parse(a.updatedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}
function summarize(rows: Row[], frame: Snapshot) {
  const {run} = frame
  const first = rows[0]
  const frozen = run.dispatch !== 'open' || run.state !== 'running' || run.writers === 'stop_requested' || run.settlement !== 'settled'
  const held = priority(first) === 0 || (priority(first) === 1 && frozen)
  const badge = closed.has(run.state) ? 'closed' : held ? 'hold' : priority(first) === 1 ? 'working' :
    rows.every(r => r.state === 'met') ? 'finished' : 'waiting'
  const owner = frame.issues.find(q => q.owner === first.id && q.state === 'repairing')
  let label = status(first)
  if (badge === 'closed') label = runNames.get(run.state)!
  else if (run.state === 'paused' && held) label = '已暂停'
  else if (run.writers === 'stop_requested' && first.state === 'running') label = '停写待证'
  else if (first.binding.continuity === 'lost') label = '原会话失证'
  else if (first.state === 'running' && frozen) label = '执行待核'
  else if (owner && badge === 'working') label = '返修中'
  const counts = new Map<string,number>()
  for (const row of rows) {
    const text = row.state === 'blocked' ? '阻塞' : priority(row) === 1 ? (frozen ? '执行待核' : '进行中') : status(row)
    counts.set(text, (counts.get(text) ?? 0) + 1)
  }
  const summary = badge === 'closed' ? label : [...counts].map(([k,v]) => v+' '+k).join('、')
  return {badge, label, working:badge === 'working', caption:rows.length > 1 ? rows.length+' 项 · '+summary : label}
}

export function project(frame: Snapshot) {
  const { run, nodes, acceptance } = frame
  const roles = frame.roles.flatMap(role => {
    const rows = nodes.filter(n => n.role === role.id).sort(order)
    return rows.length ? [{ ...role, rows, seat:seats.get(role.id), ...summarize(rows,frame) }] : []
  })
  const getRole = (id?:string) => roles.find(r => r.rows.some(n => n.id === id))
  const issues = frame.issues.map(q => {
    const origins = q.sources.map(s => {
      if (s.kind === 'user') return '用户'
      const node = nodes.find(n => n.id === s.nodeRef)!
      return getRole(node.id)?.name+' · '+node.step
    })
    const owner = q.ownership === 'assigned' ? getRole(q.owner) : undefined
    const onHold = q.state === 'repairing' && !owner?.rows.some(n => n.id === q.owner && status(n) === '执行中' && owner.working)
    return {...q, origins, ownerName:owner?.name ?? '责任待确认',
      phase:onHold ? '返修未结' : issueNames.get(q.state) ?? '待核实'}
  })
  const open = issues.filter(q => q.state !== 'closed')
  const decisionSummary = [...decisions].flatMap(([state,name]) => {
    const count = acceptance.filter(a => a.state === state).length
    return count ? [count+' 项'+name] : []
  }).join(' · ')
  const headline = headlineFor(frame)
  const board = { title:run.stage, subtitle:open.length ? open.map(q => q.key+' '+q.phase).join(' · ') : decisionSummary || run.target,
    headline, next:run.next.summary }
  const auth = run.state === 'waiting_auth' && roles.find(r => r.rows.some(n => n.state === 'waiting_auth'))
  const primary = auth || roles.find(r => r.badge === 'hold') || roles.find(r => r.working) ||
    roles.find(r => r.rows.some(n => n.state === 'ready')) || roles.find(r => r.badge === 'waiting') || roles[0]
  return {roles, primaryRole:primary?.id, open, issues, headline, board, acceptance, decisionSummary, stage:run.stage, target:run.target}
}
export type Projection = ReturnType<typeof project>

export function applyOffice(original: World, view: Projection): World {
  const world = structuredClone(original)
  world.actors = world.actors.filter(actor => {
    const role = view.roles.find(r => r.seat === actor.id)
    if (!role) return false
    actor.name = role.name
    actor.presentation = {status:role.working ? 'working' : 'idle',
      title:role.caption, sourceRevision:0}
    return true
  })
  for (const prop of world.props) {
    if (prop.templateId.endsWith('workstation')) prop.name = '工位'
    if (prop.templateId === 'office.wall-whiteboard') prop.state = { title:view.board.title.slice(0,80), tasks:[] }
    if (prop.templateId === 'office.whiteboard') prop.state = { title:view.board.title.slice(0,8), text:view.board.subtitle.slice(0,32) }
  }
  return world
}
