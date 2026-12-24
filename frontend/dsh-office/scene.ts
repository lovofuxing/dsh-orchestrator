import { mountScene } from '../pixoffice/packages/renderer-pixi/dist/index.js'
import { referenceOfficeScenePack } from '../pixoffice/packages/scene-office/dist/core/index.js'
import { createReferenceOfficePresentation } from '../pixoffice/packages/scene-office/dist/pixi/index.js'
import { createAssembly } from '../pixoffice/example/minimal-vanilla/src/assembly.ts'
import { applyOffice, type Projection } from './projection.ts'

// Keep Pixi alive across full frames for the same seats. Only project display facts,
// never schedule movements, local work effects, dispatches or simulated task progress.
export async function mountOffice(host: HTMLElement, initial: Projection, signal: AbortSignal,
  select: (seat: string) => void) {
  const base = referenceOfficeScenePack.createWorld()
  // Replace the timer-driven wall prop with a keyboard-readable surface at the same coordinates.
  base.props = base.props.filter(p => p.templateId !== 'office.wall-whiteboard')
  let display = applyOffice(base, initial)
  const { view } = await mountScene(host, async loadSignal => {
    const presentation = createReferenceOfficePresentation({ presentation:'panorama' })
    return {
      ...createAssembly(loadSignal),
      scene: { ...referenceOfficeScenePack, createWorld: () => structuredClone(display) },
      pack: { ...presentation, projectActors(runtime) {
        return presentation.projectActors(runtime, display).map(actor => ({
          ...actor, task: undefined, title: display.actors.find(a => a.id === actor.id)?.presentation.title,
        }))
      } },
    }
  }, { signal, step: () => {}, view: { onActorClick: ({ actorId }) => select(actorId) } })
  return (facts: Projection, seat?: string) => {
    if (signal.aborted) return
    display = applyOffice(base, facts)
    view.selectActor(seat)
  }
}
