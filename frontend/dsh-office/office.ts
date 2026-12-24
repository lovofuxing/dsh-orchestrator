import { accept, type Grant, type Frame, type Snapshot } from './frames.ts'
import { project, type Projection } from './projection.ts'
import { button, el, pages, panel, party, roster, time, type Page } from './panels.ts'
import './office.css'

type Paint = Awaited<ReturnType<typeof import('./scene.ts').mountOffice>>
const mounts = new WeakMap<HTMLElement, () => void>()

function frameHeader(frame: Snapshot, facts: Projection) {
  const { scope,run } = frame
  const header = el('header')
  const identity = el('div','','identity')
  const title = el('div','','heading')
  const tone = run.delivery === 'delivered' ? 'finished' : facts.roles.some(r => r.badge === 'hold') || run.next.by === 'user' ? 'hold' : ''
  title.append(el('h1',run.title),el('span',facts.headline,'tag headline '+tone))
  identity.append(el('small',scope.botName+'   /   '+scope.projectName+'   /   '+scope.runRef),title,
    el('p',[run.target,run.version,run.stage].filter(Boolean).join('　·　')))
  const stamp = el('div','','stamp')
  stamp.append(el('strong','只读 · 最近核实'),time(frame.asOf))
  header.append(identity, stamp)
  const next = el('section','','next')
  const memo = el('div','','identity')
  memo.append(el('strong',run.next.summary))
  const details = [run.next.impact && '影响：'+run.next.impact, run.next.condition && '条件：'+run.next.condition].filter(Boolean)
  if (details.length) memo.append(el('small',details.join('　 ·　')))
  next.append(el('b',party(run.next.by)),memo)
  next.setAttribute('role','status')
  return [header,next]
}

function startingPage(frame:Snapshot, facts:Projection):Page {
  if (frame.run.impacts?.length || frame.run.recovery || ['stop_pending','reconcile'].includes(frame.run.next.reason)) return '运行'
  if (facts.open.length) return '问题'
  if (frame.acceptance.length) return '验收'
  return frame.events.length ? '动态' : '运行'
}

// One handle per authorized subscription. Mounting again synchronously invalidates the old one.
export function attachOffice(container: HTMLElement, authorization: Grant) {
  mounts.get(container)?.()
  let auth: Grant | undefined = structuredClone(authorization)
  const root = el('div','','dsh-office')
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let active = true, prior: Frame | undefined, model: Projection | undefined
  let selected = '', tab: Page | undefined, textOnly = motion.matches
  let paint: Paint | undefined, scene: AbortController | undefined, sceneKey = ''
  const top = el('div'), columns = el('div','','columns'), left = el('div','','left'), right = el('div')
  const office = el('section','','panorama'), bar = el('div','','spread'), stage = el('div','','stage')
  const tabs = el('div','','tabs'), detail = el('section','','detail')
  const mode = button('', () => { textOnly = !textOnly; drawScene() }, 'mode')
  const location = el('strong')
  bar.append(location,mode)
  office.append(bar,stage)
  left.append(office,detail)
  columns.append(left,right)
  root.append(el('p','正在核实…','quiet'))
  container.replaceChildren(root)

  function clearScene() {
    scene?.abort()
    scene = paint = undefined
    sceneKey = ''
    stage.replaceChildren()
  }
  function select(id:string) {
    if (!model || !active || !model.roles.some(r => r.id === id)) return
    selected = id
    drawRoster(true)
    paint?.(model, model.roles.find(r => r.id === id)?.seat)
  }
  function drawRoster(focus:boolean) {
    if (!model || prior?.kind !== 'snapshot') return
    right.replaceChildren(roster(prior,model,selected,select))
    if (focus) {
      const target = right.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
      target?.focus({preventScroll:true})
      target?.scrollIntoView({block:'nearest'})
    }
  }
  function drawDetails(page:Page, focus=false) {
    if (!model || prior?.kind !== 'snapshot') return
    const counts = [model.issues.length,prior.acceptance.length,prior.evidence.length,prior.events.length]
    tabs.replaceChildren()
    for (const [i,key] of pages.entries()) {
      const item = button(key+(counts[i] === undefined ? '' : ' '+counts[i]), () => drawDetails(key,true))
      item.setAttribute('aria-pressed',String(key === page))
      tabs.append(item)
    }
    tab = page
    detail.replaceChildren(tabs,panel(prior,model,page,select))
    if (focus) {
      tabs.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({preventScroll:true})
      tabs.scrollIntoView({block:'nearest'})
    }
  }
  function drawScene() {
    if (!model || prior?.kind !== 'snapshot') return
    const {roles,board} = model
    const seated = roles.filter(r => r.seat)
    const key = JSON.stringify(seated.map(r => [r.seat,r.name]))
    mode.textContent = textOnly ? '显示全景' : '只看文字'
    mode.hidden = !seated.length
    location.textContent = textOnly || !seated.length ? '任务摘要' : '办公室全景 · '+seated.length+' 个工位在用'
    stage.classList.toggle('compact',textOnly || !seated.length)
    if (textOnly || !seated.length) {
      clearScene()
      stage.append(el('strong',board.headline+' · '+board.title),el('p',board.subtitle))
      if (!seated.length) stage.append(el('small',roles.length ? '当前岗位未映射工位，请查看任务列表。' : '当前尚无可展示的岗位实例。'))
      return
    }
    if (sceneKey !== key) {
      clearScene()
      sceneKey = key
      const controller = scene = new AbortController()
      const surface = el('div','','surface')
      surface.setAttribute('aria-hidden','true')
      const wait = el('p','正在载入办公室素材…','placeholder')
      const wall = button('',() => {
        if (prior?.kind === 'snapshot' && model) drawDetails(startingPage(prior,model),true)
      },'wall')
      wall.style.backgroundImage = 'url("'+import.meta.env.BASE_URL+'assets/office/reference-v1/whiteboard-adaptive-v1.webp")'
      wall.hidden = true
      stage.append(surface,wall,wait)
      void import('./scene.ts').then(({mountOffice}) => {
        controller.signal.throwIfAborted()
        return mountOffice(surface,model!,controller.signal,seat => {
          if (!controller.signal.aborted) {
            const role = model?.roles.find(r => r.seat === seat)
            if (role) select(role.id)
          }
        })
      }).then(update => {
        if (controller.signal.aborted || !model) return
        paint = update
        paint(model,model.roles.find(r => r.id === selected)?.seat)
        wait.remove()
        wall.hidden = false
      }).catch(() => {
        if (controller.signal.aborted) return
        clearScene()
        stage.classList.add('compact')
        stage.append(el('p','全景未载入，仍可阅读任务与核验记录。'))
        location.textContent = '文字视图'
        textOnly = true
        mode.textContent = '重试全景'
      })
    }
    const wall = stage.querySelector<HTMLButtonElement>('.wall')!
    wall.replaceChildren(el('strong',board.title),el('span',board.headline),el('b',board.subtitle),el('span',board.next))
    wall.setAttribute('aria-label','查看详情：'+[board.title,board.headline,board.subtitle,board.next].join('，'))
    paint?.(model,roles.find(r => r.id === selected)?.seat)
  }
  function onMotion() { if (motion.matches) { textOnly = true; drawScene() } }
  motion.addEventListener('change', onMotion)
  function reset(text:string) {
    prior = model = tab = undefined
    selected = ''
    clearScene()
    for (const field of [top,right,detail,tabs,location]) field.replaceChildren()
    root.replaceChildren(el('p',text,'quiet'))
  }
  function stop(message:string) {
    if (!active) return
    active = false
    mounts.delete(container)
    auth = undefined
    motion.removeEventListener('change',onMotion)
    reset(message)
  }
  const close = () => stop('当前不可用')
  function receive(frame:Frame) {
    if (!active || !auth) return
    try {
      const result = accept(auth,prior,frame)
      if (result === 'ignore') return
      if (result === 'clear') return close()
      if (frame.kind === 'empty') {
        reset('当前没有任务')
        prior = structuredClone(frame)
        return
      }
      if (frame.kind !== 'snapshot') return close()
      const next = structuredClone(frame)
      const facts = project(next)
      const focus = right.contains(document.activeElement)
      const oldTab = tabs.contains(document.activeElement)
      const followed = prior?.kind !== 'snapshot' || !model || startingPage(prior,model) === tab
      prior = next
      model = facts
      if (!focus || !facts.roles.some(r => r.id === selected)) selected = facts.primaryRole ?? ''
      top.replaceChildren(...frameHeader(next,facts))
      if (!root.contains(columns)) root.replaceChildren(top,columns)
      drawRoster(focus)
      drawDetails(followed || !tab ? startingPage(next,facts) : tab,oldTab)
      drawScene()
    } catch { close() }
  }
  mounts.set(container,close)
  return {receive,close,disconnect:() => stop('连接中断，当前状态未知')}
}
