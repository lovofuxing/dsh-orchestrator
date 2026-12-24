// Local tests/build only. No runtime conversion and no host verification records in the browser.
import { readFileSync } from 'node:fs'
const load = name => JSON.parse(readFileSync(new URL('../../docs/product/' + name, import.meta.url), 'utf8'))
const base = load('07-PixOffice-只读数据契约/03-contract-cases.json')
const extra = load('09-PixOffice-契约修订与主线最小补充/03-补充样本.json').frames
export const expectations = base.views

function historical(name) {
  const frame = structuredClone(base.frames[name])
  frame.contract = extra.customerAndSeat.contract
  for (const issue of frame.issues ?? []) {
    issue.ownership = 'assigned'
    issue.sources = [{ kind: 'node', nodeRef: issue.raisedBy }]
    delete issue.raisedBy
  }
  return frame
}
export const groups = [
  ['规格交付', 'plan', 'wait', 'repair', 'recheck', 'shaped', 'delivered'],
  ['暂停与恢复', 'repair', 'stopping', 'paused', 'resumed'],
  ['撤销与停写', 'repair', 'stopping', 'cancel', 'cancelled'],
  ['原会话失证', 'wait', 'lost'], ['结果待核', 'repair', 'pending'],
  ['多方复核', 'customerAndSeat', 'multiClosed'], ['两轮未结', 'escalated'],
  ['同岗并行', 'parallel'], ['逐项验收', 'partial'], ['拒收与定责', 'unassigned', 'assignedAwaitingAuth'],
  ['首次投递', 'neverDispatched', 'firstAfterCheck'], ['影响与恢复', 'effects'], ['仅诊断', 'diag'],
  ['明确无任务', 'empty'], ['不可用', 'deny'],
]
export const samples = Object.fromEntries(groups.flatMap(([, ...names]) => names.map(name => [name, extra[name] ?? historical(name)])))
