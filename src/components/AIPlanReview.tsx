import type { AIPlanStep } from '../ai/plan.ts'
import type { AIScene } from '../ai/scene-context.ts'
import type { Primitive, Triple } from '../cad/types.ts'

function dimensions(primitive: Primitive): string {
  switch (primitive.kind) {
    case 'cube': return `${primitive.size} mm sides`
    case 'cuboid': return `${primitive.width} × ${primitive.height} × ${primitive.depth} mm (X × Y × Z)`
    case 'cylinder':
    case 'cone': return `radius ${primitive.radius} mm, height ${primitive.height} mm, ${primitive.segments} segments`
    case 'sphere': return `radius ${primitive.radius} mm, ${primitive.widthSegments} × ${primitive.heightSegments} segments`
    case 'pyramid': return `radius ${primitive.radius} mm, height ${primitive.height} mm, ${primitive.sides} sides`
  }
}

function vector(values: Triple) {
  return values.map((value, axis) => `${'XYZ'[axis]} ${value}`).join(', ')
}

function Step({ step, scene }: { step: AIPlanStep; scene: AIScene }) {
  function reference(id: string) {
    const name = scene.objects.find(object => object.id === id)?.name
    return name ? <><bdi>{name}</bdi> (<code>{id}</code>)</> : <code>{id}</code>
  }

  const binding = 'as' in step && step.as ? <> as <code>{'$'}{step.as}</code></> : null
  switch (step.type) {
    case 'create':
      return <>Create a {step.primitive.kind} ({dimensions(step.primitive)}){step.name && <> named <bdi>{step.name}</bdi></>}{binding}.</>
    case 'boolean':
      return <>{step.operation === 'difference' ? 'Subtract ' : step.operation === 'intersection' ? 'Intersect ' : 'Unite '}
        {step.operation === 'difference' ? <>{reference(step.b)} from {reference(step.a)}</> : <>{reference(step.a)} with {reference(step.b)}</>}
        {step.name && <> and name the result <bdi>{step.name}</bdi></>}{binding}.</>
    case 'translate': return <>Move {reference(step.id)} by {vector(step.offset)} mm.</>
    case 'rotate': return <>Rotate {reference(step.id)} by {step.angle}° around {step.axis.toUpperCase()}.</>
    case 'scale': return <>Scale {reference(step.id)} by {vector(step.factors)} around its {step.anchor ?? 'center'}.</>
    case 'resetRotation': return <>Reset rotation of {reference(step.id)}.</>
    case 'rename': return <>Rename {reference(step.id)} to <bdi>{step.name}</bdi>.</>
    case 'delete': return <>Delete {reference(step.id)}.</>
    case 'visibility': return <>{step.visible ? 'Show' : 'Hide'} {reference(step.id)}.</>
    case 'select':
      return step.ids.length
        ? <>Select {step.ids.map((id, index) => <span key={id}>{index > 0 && ', '}{reference(id)}</span>)}.</>
        : <>Clear the model selection.</>
    case 'demo': return <>Run the <code>{step.demo}</code> demonstration.</>
    case 'inspect': return <>Inspect the scene.</>
    case 'undo': return <>Undo the last edit.</>
    case 'redo': return <>Redo the last undone edit.</>
  }
}

export default function AIPlanReview({ steps, scene }: { steps: readonly AIPlanStep[]; scene: AIScene }) {
  return (
    <ol aria-label="Proposed CAD commands" className="list-decimal space-y-2 ps-6 text-sm text-stone-800 [overflow-wrap:anywhere]">
      {steps.map((step, index) => <li key={index}><Step step={step} scene={scene} /></li>)}
    </ol>
  )
}
