import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { project, accept, applyOffice } from './projection.ts'
import { createOfficeWorld } from '../pixoffice/packages/scene-office/dist/core/index.js'

const cases = file => JSON.parse(readFileSync(new URL('../../docs/product/' + file, import.meta.url))).frames
const { customerAndSeat: review, unassigned, assignedAwaitingAuth: assigned, multiClosed, firstAfterCheck } =
  cases('09-PixOffice-契约修订与主线最小补充/03-补充样本.json')
const old = cases('07-PixOffice-只读数据契约/03-contract-cases.json')

test('Q1 新版仍待复核；沿用上游工位，不含示例人名或进度', () => {
  const view = project(review)
  assert.equal(view.open[0].key, 'Q1')
  assert.equal(view.roles.find(r => r.seat === 'review-agent').label, '待复核')
  const original = createOfficeWorld()
  const world = applyOffice(original, view)
  assert.equal(original.actors.length, 6)
  assert.deepEqual(world.actors.map(a => a.name).sort(), review.roles.map(r => r.name).sort())
  assert.equal(world.props.filter(p => p.templateId === 'office.workstation').length, 6)
  assert.match(world.props.find(p => p.id === 'whiteboard-1').state.text, /Q1/)
  assert.doesNotMatch(JSON.stringify(world), /王明|李研|等待指令|%/)
})
test('同岗多任务：阻塞优先、不省略实例、不借用工位', () => {
  const view = project(firstAfterCheck)
  assert.equal(view.roles.length, 1)
  assert.equal(view.roles[0].rows.length, 2)
  assert.equal(view.roles[0].rows[0].state, 'blocked')
  assert.equal(view.roles[0].seat, undefined)
  assert.equal(applyOffice(createOfficeWorld(), view).actors.length, 0)
})
test('定责后仍须保留拒收和授权要求，未定不猜人', () => {
  assert.equal(project(unassigned).open[0].ownerName, '责任待确认')
  assert.equal(project(assigned).open[0].ownerName, '前端实现')
  assert.equal(project(assigned).roles.find(r => r.id === 'R-401').label, '待授权')
  assert.equal(project(assigned).acceptance[1].state, 'rejected')
  assert.equal(project(multiClosed).open.length, 0)
  assert.equal(project(multiClosed).roles.length, 4)
})
test('仅按当前读权接纳完整新版；空、撤权、乱序、换范围和冲突分别处理', () => {
  const grant = { epoch: review.epoch, scope: review.scope }
  assert.equal(accept(grant, undefined, review), 'show')
  assert.equal(accept(grant, review, review), 'ignore')
  assert.equal(accept(grant, review, { ...review, seq: 1 }), 'ignore')
  assert.equal(accept(grant, review, { ...review, epoch: 'obsolete' }), 'ignore')
  assert.equal(accept(grant, review, { ...review, nodes: [] }), 'clear')
  assert.equal(accept(grant, review, { ...review, scope: assigned.scope }), 'clear')
  assert.equal(accept(grant, review, { ...review, kind: 'unavailable' }), 'clear')
  assert.equal(accept(grant, review, old.repair), 'clear')
  assert.equal(accept(grant, review, { contract:review.contract, epoch:review.epoch, asOf:review.asOf, seq:review.seq+1, kind:'empty' }), 'empty')
})

test('显式清空与同一运行不能混淆，过期版本不能复活已终结快照', () => {
  const grant = { epoch:review.epoch, scope:review.scope }
  const done = { ...review, run:{...review.run, state:'completed'} }
  assert.equal(accept(grant, done, { ...review, seq:review.seq+1 }), 'clear')
  assert.equal(accept(grant, undefined, { ...review, kind:'empty' }), 'clear')
})
test('未证续接不画执行、角色重复或引错拒绝整帧，倒序不沿用旧数据', () => {
  const grant = { epoch:review.epoch, scope:review.scope }
  const running = structuredClone(review)
  Object.assign(running.nodes[0], {state:'running', attempt:{number:2,state:'in_flight'}})
  running.nodes[0].binding.continuity='lost'
  assert.equal(project(running).roles[0].working,false)
  assert.equal(accept(grant,undefined,{...review,roles:[...review.roles,review.roles[0]]}),'clear')
  assert.equal(accept(grant,undefined,{...review,roles:[]}),'clear')
  assert.equal(accept(grant,review,{...review,seq:review.seq+1,asOf:'2026-01-01T00:00:00Z'}),'clear')
})


import { samples, groups, expectations } from './examples.mjs'
import { createReferenceOfficeWorld } from '../pixoffice/packages/scene-office/dist/core/index.js'

for (const { frame, role, badge } of expectations) {
  test('同源岗位提示：' + frame + ' / ' + badge, () => {
    const view = project(samples[frame])
    const row = view.roles.find(r => r.id === role)
    assert.equal(row.badge, badge)
    assert.equal(row.working, badge === 'working')
    assert.equal(view.roles.flatMap(r => r.rows).length, samples[frame].nodes.length)
  })
}

test('全景保留会议桌、工位，白板与文字同源；同岗多实例不多放人', () => {
  const facts = project(samples.delivered)
  const world = applyOffice(createReferenceOfficeWorld(), facts)
  assert.equal(world.actors.length, 4)
  assert.equal(world.props.filter(p => p.templateId === 'office.reference-workstation').length, 6)
  assert.ok(world.props.some(p => p.templateId === 'office.conference-table'))
  assert.equal(world.props.find(p => p.id === 'whiteboard-1').state.title, facts.board.title)
  assert.doesNotMatch(JSON.stringify(world), /等待指令|项目推进|的工位|progress|%/)
  assert.equal(facts.roles.find(r => r.id === 'R-501').rows.length, 2)
  assert.equal(project(samples.parallel).roles[0].caption, '2 项 · 1 阻塞、1 进行中')
})

test('已映射岗位的人物标题和列表共用完整的多实例摘要', () => {
  const mixed = structuredClone(samples.parallel)
  mixed.roles[0].id = 'R-501'
  for (const row of mixed.nodes) row.role = 'R-501'
  for (const [frame, expected] of [[mixed,'2 项 · 1 阻塞、1 进行中'], [samples.delivered,'2 项 · 2 已达标']]) {
    const facts = project(frame)
    const role = facts.roles.find(r => r.id === 'R-501')
    const world = applyOffice(createReferenceOfficeWorld(),facts)
    const actor = world.actors.find(a => a.id === role.seat)
    assert.equal(role.caption,expected)
    assert.equal(actor.presentation.title,role.caption)
    assert.equal(actor.presentation.status,'idle')
  }
})
test('每条合成联验链独立获权、全量按序接收，冻结时绝无工作动作', () => {
  for (const [group, ...keys] of groups) {
    let last
    for (const key of keys) {
      const frame = samples[key]
      const result = accept(last ?? frame, last, frame)
      assert.equal(result, frame.kind === 'snapshot' ? 'show' : frame.kind === 'empty' ? 'empty' : 'clear', group + ':' + key)
      if (result === 'show') {
        const view = project(frame)
        assert.ok(view.headline && view.board.subtitle)
        if (frame.run.dispatch !== 'open') assert.ok(!view.roles.some(r => r.working))
        assert.doesNotMatch(JSON.stringify(view.board), /undefined|NaN|%/)
      }
      last = frame
    }
  }
})
test('停派不等于停写，恢复不另计返修轮次，取消不算结单，未知不能重投', () => {
  const view = key => project(samples[key])
  assert.equal(view('stopping').headline, '停写待证')
  assert.equal(view('paused').headline, '已暂停')
  assert.equal(view('resumed').headline, '已恢复 · 返修中')
  assert.equal(view('resumed').open[0].round, 1)
  assert.equal(view('resumed').roles[0].rows[0].attempt.number, 3)
  assert.equal(view('pending').headline, '结果待核')
  assert.equal(view('cancelled').headline, '已取消')
  assert.equal(view('cancelled').open.length, 1)
  assert.equal(view('escalated').headline, '两轮未结 · 待裁定')
  assert.equal(view('lost').headline, '原会话失证')
  assert.equal(view('shaped').headline, '进行中')
  assert.equal(view('partial').decisionSummary, '1 项接受 · 1 项拒收')
  assert.deepEqual(view('customerAndSeat').open[0].origins, ['独立质询 · N20', '用户'])
})
test('实例稳定排序：先阻塞，同组先最近更新，最后按标识；不更改原帧', () => {
  const frame = structuredClone(samples.parallel)
  const b = frame.nodes[1]
  frame.nodes = [b, { ...b, id:'z' }, { ...b, id:'a' }, { ...b, id:'recent', updatedAt:'2026-01-11T00:00:00Z' }]
  assert.deepEqual(project(frame).roles[0].rows.map(r => r.id), ['recent','a',b.id,'z'])
  assert.equal(frame.nodes[0].id,b.id)
})
test('同版键序无关；残帧、责任断链、尝试回退、绑定置换、恢复证据缺失均关闭', () => {
  const { repair, paused, resumed, delivered } = samples
  const reorder = x => Object.fromEntries(Object.entries(x).reverse())
  assert.equal(accept(repair, repair, { ...reorder(repair), run:reorder(repair.run) }), 'ignore')
  for (const change of [f => delete f.events, f => f.issues[0].owner='missing', f => f.run.planRevision='x',
    f => f.nodes[0].attempt.number=1, f => f.nodes[0].binding.client='codex', f => f.nodes[1].role='R-501']) {
    const next = structuredClone(repair)
    next.seq++
    change(next)
    assert.equal(accept(repair,repair,next),'clear',String(change))
  }
  assert.equal(accept(paused,paused,{ ...resumed, evidence:[] }),'clear')
  assert.equal(accept(delivered,delivered,{ ...delivered,seq:11,evidence:[] }),'clear')
  assert.equal(accept(delivered,delivered,{ ...delivered,seq:11,evidence:[...delivered.evidence,{ ...delivered.evidence[0],id:'newEvidence' }] }),'show')
})

test('拒绝伪暂停、恢复时间越界、失证的返修、新会话冒充续接', () => {
  for (const [key, change] of [
    ['paused', f => f.evidence=[]], ['paused', f => f.run.writers='active'],
    ['resumed', f => f.run.recovery.verifiedAt='2027-01-01T00:00:00Z'],
    ['repair', f => f.nodes[0].attempt.sessionPolicy='new'], ['repair', f => f.nodes[0].binding.continuity='lost'],
    ['delivered', f => f.run.writers='active'], ['delivered', f => f.nodes[0].attempt.receipt='mismatch'],
    ['assignedAwaitingAuth', f => f.run.dispatch='open'], ['unassigned', f => f.issues[0].candidateVersion='b3'],
    ['effects', f => f.evidence[0].kind='artifact'], ['partial', f => delete f.acceptance[0].proofRef],
    ['partial', f => f.evidence[0].kind='artifact'], ['partial', f => f.acceptance[0].proofRef='userB'],
    ['customerAndSeat',f => f.issues[0].sources.push({kind:'user'})],
    ['customerAndSeat',f => f.issues[0].owner='critic'], ['customerAndSeat',f => delete f.run.dispatch],
  ]) {
    const frame = structuredClone(samples[key]); change(frame)
    assert.equal(accept(samples[key],undefined,frame),'clear',key+' '+String(change))
  }
})
test('补证不改判；返修不得回退轮次或换责任人；失证不能残留返修中', () => {
  const { repair, recheck } = samples
  for (const values of [{ round:0 }, { owner:'checker' }]) {
    const issues = [{...recheck.issues[0],...values}]
    assert.equal(accept(repair,repair,{...recheck,issues}),'clear')
  }
  const lost = structuredClone(repair)
  lost.nodes[0].binding.continuity='lost'
  assert.notEqual(project(lost).headline,'返修中')
})
test('展示非成功终点、无证据的待验和有依据的不适用，永远不从岗位推导交付', () => {
  for (const [state,label] of [['reviewed','评审结束'],['terminated','已终止'],['rolled_back','已回滚']]) {
    const f = structuredClone(samples.diag)
    f.run.state = state
    assert.equal(project(f).headline,label)
    assert.ok(!project(f).roles.some(r=>r.working))
  }
  const f = structuredClone(samples.partial)
  Object.assign(f.acceptance[0],{state:'not_applicable'})
  Object.assign(f.acceptance[1],{state:'pending'})
  delete f.acceptance[1].proofRef
  assert.equal(accept(f,undefined,f),'show')
  assert.equal(project(f).decisionSummary,'1 项不适用 · 1 项待验收')
  f.acceptance[1].state='disputed'
  assert.match(project(f).decisionSummary,/有争议/)
})

test('联动默认岗位优先当前卡点，规格编写前不选已结主笔；问题总数含已关闭', () => {
  for (const [key,role] of [['assignedAwaitingAuth','R-401'],['customerAndSeat','R-202'],['repair','R-201'],['multiClosed','R-203']]) {
    assert.equal(project(samples[key]).primaryRole,role,key)
  }
  assert.equal(project(samples.multiClosed).issues.length,1)
  assert.equal(project(samples.multiClosed).open.length,0)
})
test('未核实的原始模型、返修身份缺口与跨尝试停写证据不触发工作动作', () => {
  const stale = structuredClone(samples.paused)
  stale.evidence[1].sourceAttempt='aauthor1'
  assert.equal(accept(samples.paused,undefined,stale),'clear')
  for (const value of ['new','inherit','isolated']) {
    const frame = structuredClone(samples.repair)
    frame.nodes[0].attempt.sessionPolicy=value
    assert.equal(project(frame).roles[0].working,false)
  }
})
