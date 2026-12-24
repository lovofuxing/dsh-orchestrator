// Synthetic checks only. No URL, message or user-provided frames are accepted.
import { attachOffice } from './office.ts'
import { el,button } from './panels.ts'
import data from 'virtual:office-example'

const { groups,samples } = data
const host = document.querySelector<HTMLElement>('#office')!
const tools = document.querySelector<HTMLElement>('#checks')!
const picker = el('select')
picker.setAttribute('aria-label','选择合成场景')
for (const [label] of groups) picker.add(new Option(label))
let cursor = 1
let office:ReturnType<typeof attachOffice>
const next = button('下一帧',() => { cursor++; render() })
const count = el('span')
const prev = button('上一帧',() => start(cursor-1))
function render() {
  const group = groups[picker.selectedIndex]
  office.receive(samples[group[cursor]])
  count.textContent = cursor+' / '+(group.length-1)
  next.disabled = cursor >= group.length-1
  prev.disabled = cursor === 1
}
let offline = false
const link = button('模拟断线',() => {
  if (offline) return start(cursor)
  office.disconnect()
  offline = true
  link.textContent = '重新核验'
  prev.disabled = next.disabled = true
})
function start(index=1) {
  offline = false
  link.textContent = '模拟断线'
  const group = groups[picker.selectedIndex]
  const initial = samples[group[1]]
  const fallback = {botRef:'botA',projectRef:'projectDemo',conversationRef:'chatA',runRef:'runA',configRevision:'cfg3',botName:'演示研发助手',projectName:'订单演示'}
  office = attachOffice(host,{
    epoch:initial.kind === 'unavailable' ? 'viewA' : initial.epoch,
    scope:initial.kind === 'snapshot' ? initial.scope : fallback,
  })
  cursor = index
  render()
}
if (groups.length > 1) {
  picker.value = '多方复核'
  picker.onchange = () => start()
  tools.append(picker,prev,count,next,link)
}
start()
window.addEventListener('pagehide',() => office.close())
window.addEventListener('pageshow',event => { if (event.persisted) start(cursor) })
