import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { displayGeometry } from './display-geometry.ts'
import type { SceneSnapshot } from '../cad/types.ts'

type GpuModel = { revision: number; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }

const rotationStep = THREE.MathUtils.degToRad(15)
const zoomFactor = 0.85
const cameraButtonClassName = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-2 py-2 text-[11px] font-medium text-stone-100 transition-colors hover:border-white/30 hover:bg-white/10'

function describeCamera(controls: OrbitControls) {
  const horizontalDegrees = THREE.MathUtils.radToDeg(controls.getAzimuthalAngle())
  const horizontalAngle = Math.round((horizontalDegrees % 360 + 360) % 360) % 360
  const elevation = Math.round(90 - THREE.MathUtils.radToDeg(controls.getPolarAngle()))
  const distance = Number(controls.getDistance().toPrecision(3))
  const heightDescription = elevation === 0
    ? 'level with the scene center'
    : `${Math.abs(elevation)} degrees ${elevation > 0 ? 'above' : 'below'} the scene center`

  return `Horizontal angle: ${horizontalAngle} degrees. View ${heightDescription}. Camera distance: ${distance} millimeters.`
}

function SceneViewport({ snapshot }: { snapshot: SceneSnapshot }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const updateSceneRef = useRef<((value: SceneSnapshot) => void) | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const resetViewRef = useRef<(() => void) | null>(null)
  const announceCameraRef = useRef<(() => void) | null>(null)
  const [hasRenderError, setHasRenderError] = useState(false)
  const [cameraFeedback, setCameraFeedback] = useState('Use the camera controls to describe the resulting view.')
  const visible = snapshot.objects.filter(model => model.visible && model.preview.kind === 'ready')

  function changeCamera(action: (controls: OrbitControls) => void) {
    const controls = controlsRef.current
    if (!controls) return

    action(controls)
    announceCameraRef.current?.()
  }

  // Create the scene once when this component appears on the page.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      // oxlint-disable-next-line react/set-state-in-effect -- Report external WebGL initialization failure after mounting.
      setHasRenderError(true)
      return
    }

    // oxlint-disable-next-line react/set-state-in-effect -- Reset the external WebGL status if initialization succeeds on a retry.
    setHasRenderError(false)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.domElement.className = 'block h-full w-full'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#17221c')
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000)
    camera.position.set(1, 0.75, 1)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.enableDamping = false
    controls.cursorStyle = 'grab'
    controlsRef.current = controls

    const models = new Map<string, GpuModel>()
    const bounds = new THREE.Box3()
    const grid = new THREE.GridHelper(4, 16, '#607550', '#314638')
    scene.add(grid)
    scene.add(new THREE.HemisphereLight('#ffffff', '#556344', 2.2))
    const sunlight = new THREE.DirectionalLight('#ffffff', 3)
    sunlight.position.set(3, 5, 4)
    scene.add(sunlight)

    function drawScene() {
      renderer.render(scene, camera)
    }

    let announcementTimeout: number | undefined

    function cancelCameraAnnouncement() {
      window.clearTimeout(announcementTimeout)
      announcementTimeout = undefined
    }

    function announceCamera() {
      cancelCameraAnnouncement()
      // Combine quick actions into one announcement of the final view.
      announcementTimeout = window.setTimeout(() => {
        setCameraFeedback(describeCamera(controls))
        announcementTimeout = undefined
      }, 300)
    }

    announceCameraRef.current = announceCamera

    // Fit on initial display, viewport resize, or a change in the visible set.
    function fitCamera(resetDirection = false) {
      // Automatic refits should not announce alongside the model dimensions.
      cancelCameraAnnouncement()
      const width = container!.clientWidth
      const height = container!.clientHeight
      if (width === 0 || height === 0) return

      renderer.setSize(width, height, false)
      camera.aspect = width / height

      // Fit the visible boundary inside both wide and narrow viewports.
      const verticalHalfFov = THREE.MathUtils.degToRad(camera.fov / 2)
      const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * camera.aspect)
      const dimensions = bounds.getSize(new THREE.Vector3())
      const radius = bounds.isEmpty() ? 2 : Math.max(dimensions.length() / 2, 0.0001)
      const distance = radius / Math.sin(Math.min(verticalHalfFov, horizontalHalfFov)) * 1.2

      const viewingDirection = resetDirection
        ? new THREE.Vector3(1, 0.75, 1)
        : camera.position.clone().sub(controls.target)

      bounds.getCenter(controls.target)
      controls.minDistance = radius * 1.3
      controls.maxDistance = distance * 4
      camera.position.copy(viewingDirection).normalize().multiplyScalar(distance).add(controls.target)
      camera.near = radius / 100
      camera.far = controls.maxDistance * 2
      camera.updateProjectionMatrix()
      controls.update()
      drawScene()
    }

    // Camera interactions redraw without resetting the camera or running a loop.
    controls.addEventListener('change', drawScene)
    controls.addEventListener('start', cancelCameraAnnouncement)
    controls.addEventListener('end', announceCamera)
    resetViewRef.current = () => {
      fitCamera(true)
      announceCamera()
    }

    function disposeModel({ mesh }: GpuModel) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
    }

    updateSceneRef.current = (value) => {
      const visibleModels = new Map(value.objects.filter(model => model.visible && model.preview.kind === 'ready')
        .map(model => [model.id, model]))
      // Moving an existing solid changes its revision. Keep the camera and grid
      // fixed so its displacement is visible, including on undo and redo.
      const refit = visibleModels.size !== models.size || [...visibleModels.keys()].some(id => !models.has(id))
      for (const [id, existing] of models) {
        if (visibleModels.get(id)?.revision === existing.revision) continue
        disposeModel(existing)
        models.delete(id)
      }
      bounds.makeEmpty()
      for (const model of visibleModels.values()) {
        if (model.preview.kind !== 'ready') continue
        const { origin, bounds: modelBounds } = model.preview
        bounds.expandByPoint(new THREE.Vector3(...modelBounds.min))
        bounds.expandByPoint(new THREE.Vector3(...modelBounds.max))
        let existing = models.get(model.id)
        if (!existing) {
          const material = new THREE.MeshStandardMaterial({ roughness: 0.62, flatShading: true })
          const mesh = new THREE.Mesh(displayGeometry(model.preview), material)
          mesh.position.set(...origin)
          scene.add(mesh)
          existing = { revision: model.revision, mesh }
          models.set(model.id, existing)
        }
        const index = value.selection.indexOf(model.id)
        existing.mesh.material.color.set(index === 0 ? '#c8f17b' : index === 1 ? '#92cef0' : '#b2bdad')
      }
      if (refit) {
        const center = bounds.getCenter(new THREE.Vector3())
        const size = bounds.getSize(new THREE.Vector3())
        grid.scale.setScalar(Math.max(size.x, size.y, size.z, 2) * 0.7)
        grid.position.set(center.x, bounds.isEmpty() ? 0 : bounds.min.y, center.z)
        fitCamera()
      } else drawScene()
    }

    const resizeObserver = new ResizeObserver(() => fitCamera())
    resizeObserver.observe(container)

    // Release the canvas and GPU resources when leaving the editor.
    return () => {
      updateSceneRef.current = null
      controlsRef.current = null
      resetViewRef.current = null
      announceCameraRef.current = null
      cancelCameraAnnouncement()
      resizeObserver.disconnect()
      controls.removeEventListener('change', drawScene)
      controls.removeEventListener('start', cancelCameraAnnouncement)
      controls.removeEventListener('end', announceCamera)
      controls.dispose()
      models.forEach(disposeModel)
      grid.geometry.dispose()
      const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material]
      gridMaterials.forEach((gridMaterial) => gridMaterial.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])

  useEffect(() => {
    updateSceneRef.current?.(snapshot)
  }, [snapshot])

  return (
    <div>
      <div ref={containerRef} className="relative flex h-[320px] items-center justify-center overflow-hidden rounded-xl sm:h-[420px] xl:h-[440px] 2xl:h-[500px]">
        {hasRenderError && (
          <p className="max-w-xs px-5 text-center text-sm leading-relaxed text-stone-300">
            3D preview is unavailable in this browser. The rest of the interface remains available.
          </p>
        )}
        {!hasRenderError && visible.length === 0 && (
          <p className="pointer-events-none absolute z-10 rounded-lg bg-[#17221c]/90 px-4 py-3 text-sm text-stone-200">
            No visible solids.
          </p>
        )}
      </div>

      <fieldset disabled={hasRenderError} className="mt-3 min-w-0 disabled:opacity-50">
        <legend className="mb-3 font-mono text-[10px] tracking-[0.15em] text-stone-400 uppercase">Camera controls</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.rotateLeft(rotationStep))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">←</span>Rotate left
          </button>
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.rotateLeft(-rotationStep))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">→</span>Rotate right
          </button>
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.rotateUp(rotationStep))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">↑</span>Rotate up
          </button>
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.rotateUp(-rotationStep))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">↓</span>Rotate down
          </button>
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.dollyIn(zoomFactor))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">+</span>Zoom in
          </button>
          <button
            type="button"
            onClick={() => changeCamera((controls) => controls.dollyOut(zoomFactor))}
            className={cameraButtonClassName}
          >
            <span aria-hidden="true" className="text-sm text-[#c8f17b]">−</span>Zoom out
          </button>
          <button
            type="button"
            onClick={() => resetViewRef.current?.()}
            className="col-span-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#c8f17b]/30 bg-[#c8f17b]/10 px-3 py-2 text-[11px] font-medium text-[#d7f6ab] transition-colors hover:bg-[#c8f17b]/20"
          >
            <span aria-hidden="true" className="text-sm">↺</span>Reset view
          </button>
        </div>
      </fieldset>
      {!hasRenderError && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3">
          <h3 className="mb-2 text-xs font-semibold text-stone-200">Last camera interaction</h3>
          <p className="text-xs leading-relaxed text-stone-300">Horizontal angles: 0° front, 90° right, 180° back, 270° left.</p>
          <p role="status" aria-atomic="true" className="mt-2 text-xs leading-relaxed text-[#d7f6ab]">{cameraFeedback}</p>
          <p className="mt-2 text-xs leading-relaxed text-stone-400">Use Reset view to bring all visible shapes back into frame after moving them.</p>
        </div>
      )}
    </div>
  )
}

export default SceneViewport
