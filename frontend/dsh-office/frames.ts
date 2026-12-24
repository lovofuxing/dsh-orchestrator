// Display-only subset. The trusted host must authorize, validate draft.2 and cross-check
// the underlying ledger before sending any frame; these guards are not an authorizer.
type Scope = { botRef: string; projectRef: string; conversationRef: string; runRef: string; configRevision: string; projectName: string; botName: string }
export type Grant = { epoch: string; scope: Scope }
export type Row = {
  id: string; role: string; state: string; reason?: string; title: string; step: string; flow: string; version?: string
  updatedAt: string; ticketRef: string; flowRef: string; flowRevision: string; shard: string
  attempt?: { id: string; number: number; state: string; receipt: string; sessionPolicy: string }
  binding: { qualification: string; client: string; model?: string; continuity: string; policy: string }
}
type Issue = {
  id: string; key: string; state: string; summary: string; ownership: string; owner?: string
  sources: ({kind:'node'; nodeRef:string} | {kind:'user'})[]; round: number; condition: string
  baseVersion: string; candidateVersion?: string
}
export type Snapshot = Grant & {
  contract: string; kind: 'snapshot'; seq: number; asOf: string
  run: {
    title: string; target: string; stage: string; state: string; version?: string; planRevision:string; goal:string
    dispatch: string; writers: string; effects: string; settlement: string; delivery: string
    next: { by: string; reason: string; summary: string; condition?: string; impact?:string }
    recovery?: { verifiedAt: string; proofRef: string }
    impacts?: { id: string; track: string; phase: string; summary: string; condition: string; proofRef?: string }[]
  }
  nodes: Row[]; roles: { id: string; name: string }[]; issues: Issue[]
  acceptance: { id: string; label: string; state: string; version: string; proofRef?: string }[]
  evidence: { id:string; kind:string; state:string; version:string; label:string; sourceNode?:string; sourceAttempt?:string }[]
  events: { id:string; occurredAt:string; kind:string; summary:string; nodeRef?:string }[]
}
export type Frame = Snapshot | { contract: string; kind: 'unavailable' }
  | { contract: string; kind: 'empty'; epoch: string; seq: number; asOf: string }
export const terminal = new Set(['completed','cancelled','diagnosed','terminated','rolled_back','reviewed'])

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k,v]) =>
    Object.hasOwn(b,k) && same(v, (b as Record<string, unknown>)[k]))
}

// Only reject contradictions visible in the display frame. Absence of a contradiction
// does not prove a decision maker, original session, binding or receipt is authentic.
function evidenceMatches(frame: Snapshot) {
  const { run, evidence, acceptance, nodes } = frame
  const valid = (ref:string|undefined, kind:string) => evidence.some(p => p.id === ref && p.kind === kind && p.state === 'valid')
  const seen = new Set<string>()
  for (const item of acceptance) {
    const p = evidence.find(proof => proof.id === item.proofRef)
    if (item.proofRef && (!p || p.version !== item.version)) return false
    if (!['accepted','rejected','not_applicable'].includes(item.state)) continue
    if (!p || p.kind !== 'user' || p.state !== 'valid' || seen.has(p.id)) return false
    seen.add(p.id)
  }
  if (run.recovery && (!valid(run.recovery.proofRef,'recovery') || !run.recovery.verifiedAt ||
      !(Date.parse(run.recovery.verifiedAt) <= Date.parse(frame.asOf)))) return false
  for (const impact of run.impacts ?? []) {
    const kind = new Map([['business','impact'],['rework','independent'],['recovery','recovery']]).get(impact.track)
    if (!kind || (impact.phase === 'verified' && !valid(impact.proofRef,kind))) return false
  }
  if (run.state === 'paused' || terminal.has(run.state)) {
    const paused = run.state === 'paused'
    if (run.dispatch !== (paused ? 'frozen' : 'closed') || !['stopped','none'].includes(run.writers) ||
        run.effects !== 'clear' || run.settlement !== 'settled') return false
    if (paused && run.writers === 'stopped') {
      const stops = evidence.filter(p => p.kind === 'stop' && p.state === 'valid')
      if (!stops.length || nodes.some(n => n.attempt?.state === 'stopped' && !stops.some(p =>
        p.sourceNode === n.id && p.sourceAttempt === n.attempt?.id && p.version === n.version))) return false
    }
    if (nodes.some(n => n.state === 'running' || (n.attempt && (['in_flight','settling'].includes(n.attempt.state) ||
        (!paused && n.attempt.state === 'pending'))))) return false
  }
  return true
}

function issueMatches(q:Issue, frame:Snapshot) {
  if (!q.sources?.length || !q.condition || !q.key || !Number.isInteger(q.round) || q.round < 0 || q.round > 2) return false
  const origins = new Set<string>()
  for (const source of q.sources) {
    if (source.kind !== 'user' && (source.kind !== 'node' || source.nodeRef === q.owner ||
        !frame.nodes.some(n => n.id === source.nodeRef))) return false
    const key = source.kind === 'user' ? 'user' : 'node:'+source.nodeRef
    if (origins.has(key)) return false
    origins.add(key)
  }
  if (q.ownership === 'pending') return !('owner' in q) && !('candidateVersion' in q) &&
    ['open','disputed','escalated'].includes(q.state) && frame.run.dispatch === 'frozen' &&
    ['blocked','waiting_user'].includes(frame.run.state)
  const owner = frame.nodes.find(n => n.id === q.owner)
  if (q.ownership !== 'assigned' || !owner) return false
  if (q.state === 'repairing' && owner.state === 'running' && frame.run.dispatch === 'open') {
    return owner.attempt?.sessionPolicy === 'resume' && owner.attempt.state === 'in_flight' && owner.binding.continuity === 'verified'
  }
  return !['closed','rechecking'].includes(q.state) || !!q.candidateVersion
}

function consistent(frame: Snapshot) {
  const { nodes, roles, issues, run, evidence, events, acceptance } = frame
  if (!run?.next?.summary || !run.next.by || !run.next.reason || !run.planRevision || !run.title || !run.stage || !run.target ||
      !run.state || !run.goal || !run.dispatch || !run.writers || !run.settlement || !run.delivery || !run.effects ||
      (run.state === 'waiting_auth' && run.dispatch !== 'frozen')) return false
  for (const list of [nodes, roles, issues, evidence, events, acceptance]) {
    if (!Array.isArray(list) || new Set(list.map(item => item.id)).size !== list.length || list.some(item => !item.id)) return false
  }
  if (roles.some(r => !r.name) || nodes.some(n => !roles.some(r => r.id === n.role) || !n.binding?.client || !n.title ||
      !n.state || !n.updatedAt || !n.step || !n.flow || (n.attempt?.state === 'accepted' && n.attempt.receipt !== 'matched'))) return false
  return issues.every(q => issueMatches(q,frame)) && evidenceMatches(frame)
}

function follows(prior: Snapshot, next: Snapshot) {
  if (next.run.planRevision !== prior.run.planRevision || next.run.goal !== prior.run.goal) return false
  if (terminal.has(prior.run.state)) {
    for (const k of ['run','nodes','issues','roles','acceptance','scope'] as const) if (!same(next[k],prior[k])) return false
    return prior.evidence.every(p => next.evidence.some(e => same(p,e))) && prior.events.every(p => next.events.some(e => same(p,e)))
  }
  if (prior.run.state === 'paused' && next.run.dispatch === 'open' && !next.run.recovery) return false
  for (const issue of next.issues) {
    const old = prior.issues.find(q => q.id === issue.id)
    if (old && (old.key !== issue.key || old.round > issue.round || (old.owner && old.owner !== issue.owner))) return false
  }
  for (const row of next.nodes) {
    const before = prior.nodes.find(n => n.id === row.id)
    if (!before) continue
    for (const k of ['ticketRef','flow','flowRef','flowRevision','step','role','shard'] as const) if (before[k] !== row[k]) return false
    if (before.binding.client !== row.binding.client || before.binding.policy !== row.binding.policy ||
        (before.binding.model && row.binding.model && before.binding.model !== row.binding.model)) return false
    const a = before.attempt, b = row.attempt
    if (!a) continue
    if (!b || a.number > b.number || (a.number === b.number) !== (a.id === b.id)) return false
    if (a.id === b.id && ['accepted','failed','stopped','invalidated'].includes(a.state) && ['pending','in_flight','settling'].includes(b.state)) return false
  }
  return true
}

export function accept(grant: Grant, prior: Frame | undefined, next: Frame) {
  if (next.kind === 'unavailable') return 'clear'
  if (next.epoch && next.epoch !== grant.epoch) return 'ignore'
  if (!next.epoch || next.contract !== 'dsh-office/1.0-draft.2' || !Number.isSafeInteger(next.seq) ||
      next.seq < 1 || !Number.isFinite(Date.parse(next.asOf))) return 'clear'
  if (next.kind === 'snapshot') {
    const keys = ['botRef','projectRef','conversationRef','runRef','configRevision'] as const
    if (!next.scope || keys.some(k => !grant.scope[k] || next.scope[k] !== grant.scope[k]) || !consistent(next)) return 'clear'
  } else if (next.kind !== 'empty' || Object.keys(next).some(k => !['contract','epoch','seq','asOf','kind'].includes(k))) return 'clear'
  if (prior && prior.kind !== 'unavailable') {
    if (next.seq < prior.seq) return 'ignore'
    if (next.seq === prior.seq) return same(prior,next) ? 'ignore' : 'clear'
    if (Date.parse(next.asOf) < Date.parse(prior.asOf)) return 'clear'
    if (prior.kind === 'snapshot' && (next.kind === 'snapshot' ? !follows(prior,next) : terminal.has(prior.run.state))) return 'clear'
  }
  return next.kind === 'empty' ? 'empty' : 'show'
}
