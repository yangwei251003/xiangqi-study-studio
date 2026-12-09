import * as T from 'three'
import { createSound } from './sound'
import { flightClock, pose, type MoveBeat } from './motion'
import { paintRecommendation, impactWaves } from './feedback'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { BoardState, BoardSettings, BoardView } from '../types'
import {
  coords,
  squareAt,
  position,
  initialFen,
  defaults,
  W,
  H,
  paintBoard,
  paintFace,
  makeCanvas,
  markSquare,
  lastSquares,
} from './art'
import { bindInput, makeBadge } from './input'
import { flatBoard } from './flat'

type Stone = {
  code: string
  square: string
  group: T.Group
  body: T.Mesh
  face: T.Mesh
  shadow: T.Mesh
}
type Flight = {
  stone: Stone
  from: T.Vector3
  to: T.Vector3
  fade?: T.Material[]
  entering?: boolean
}
const Y = 0.035
const point = (square: string) => {
  const [x, z] = coords(square)
  return new T.Vector3(x, Y, z)
}
function texture(canvas: HTMLCanvasElement) {
  const t = new T.CanvasTexture(canvas)
  t.colorSpace = T.SRGBColorSpace
  t.anisotropy = 4
  return t
}

export function createBoard(
  host: HTMLElement,
  onSquare: (iccs: string) => void,
): BoardView {
  if (getComputedStyle(host).position === 'static')
    host.style.position = 'relative'
  const canvas = document.createElement('canvas')
  let gl: T.WebGLRenderer
  try {
    gl = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
    })
  } catch {
    return flatBoard(host, onSquare)
  }
  let state: BoardState = { fen: initialFen },
    opts: BoardSettings = { ...defaults }
  let view = createScene(host, gl, onSquare)
  function lost(e: Event) {
    e.preventDefault()
    const pending = state.beat
    const travelling = host.dataset.phase === 'travel'
    const active = host.dataset.phase !== 'idle'
    view.dispose()
    view = flatBoard(host, onSquare)
    view.configure(opts)
    view.setPosition({ ...state, beat: undefined })
    if (travelling) pending?.onLand()
    if (active) pending?.onFinish?.()
  }
  canvas.addEventListener('webglcontextlost', lost, { once: true })
  return {
    setPosition(s) {
      state = {
        ...s,
        beat: s.beat ?? (s.fen === state.fen ? state.beat : undefined),
      }
      view.setPosition(s)
    },
    configure(o) {
      opts = { ...o }
      view.configure(o)
    },
    resetCamera() {
      view.resetCamera()
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost)
      view.dispose()
    },
  }
}

function createScene(
  host: HTMLElement,
  renderer: T.WebGLRenderer,
  onSquare: (s: string) => void,
): BoardView {
  const systemGentle = matchMedia('(prefers-reduced-motion: reduce)')
  let settings = { ...defaults },
    state: BoardState = { fen: initialFen },
    dirty = true,
    disposed = false
  const canvas = renderer.domElement
  canvas.style.cssText =
    'display:block;width:100%;height:100%;touch-action:none;user-select:none'
  canvas.dataset.renderer = 'three'
  host.append(canvas)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65))
  renderer.setClearColor(0, 0)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene(),
    world = new T.Group(),
    camera = new T.PerspectiveCamera(32, 1, 0.1, 160)
  scene.add(world)
  const ctrl = new OrbitControls(camera, canvas)
  ctrl.enableDamping = false
  ctrl.minPolarAngle = 0.0001
  ctrl.maxPolarAngle = Math.PI / 2 - 0.001
  ctrl.minDistance = 5
  ctrl.maxDistance = 65
  ctrl.zoomSpeed = 0.72
  ctrl.rotateSpeed = 0.65
  ctrl.enablePan = true
  ctrl.enabled = settings.rotate
  ctrl.addEventListener('change', () => {
    dirty = true
  })
  const light = new T.DirectionalLight(0xfff0d7, 1.65)
  light.position.set(-5, 13, -6)
  light.castShadow = true
  light.shadow.mapSize.set(1024, 1024)
  Object.assign(light.shadow.camera, {
    left: -7.9,
    right: 7.9,
    top: 8.6,
    bottom: -8.6,
    near: 0.1,
    far: 33,
  })
  light.shadow.normalBias = 0.014
  light.shadow.bias = -0.0005
  scene.add(light, new T.HemisphereLight(0xfff7ed, 0xb1987b, 1.46))
  const rimLight = new T.DirectionalLight(0xdce6ff, 0.5)
  rimLight.position.set(7, 5, 6)
  scene.add(rimLight)
  const geos = new Set<T.BufferGeometry>(),
    mats = new Set<T.Material>(),
    maps = new Set<T.Texture>()
  const keepG = <G extends T.BufferGeometry>(g: G) => {
    geos.add(g)
    return g
  }
  const keepM = <M extends T.Material>(m: M) => {
    mats.add(m)
    return m
  }
  const keepT = (m: T.Texture) => {
    maps.add(m)
    return m
  }
  function addMesh(
    g: T.BufferGeometry,
    m: T.Material,
    y: number,
    parent: T.Object3D = world,
  ) {
    const mesh = new T.Mesh(g, m)
    mesh.position.y = y
    parent.add(mesh)
    return mesh
  }
  const metalBody = keepM(
    new T.MeshStandardMaterial({
      color: 0x9da6a4,
      roughness: 0.26,
      metalness: 0.86,
    }),
  )
  const woodBody = keepM(
    new T.MeshStandardMaterial({
      color: 0xac7448,
      roughness: 0.42,
      metalness: 0,
    }),
  )
  const frameMat = keepM(
    new T.MeshStandardMaterial({ color: 0x773e2d, roughness: 0.36 }),
  )
  const apronMat = keepM(
    new T.MeshStandardMaterial({ color: 0x432820, roughness: 0.46 }),
  )
  const trimMat = keepM(
    new T.MeshStandardMaterial({
      color: 0xb19154,
      roughness: 0.46,
      metalness: 0.28,
    }),
  )
  const base = addMesh(
    keepG(new RoundedBoxGeometry(W + 0.64, 0.34, H + 0.64, 2, 0.105)),
    frameMat,
    -0.19,
  )
  base.receiveShadow = true
  base.castShadow = true
  addMesh(
    keepG(new RoundedBoxGeometry(W + 0.56, 0.16, H + 0.56, 2, 0.05)),
    apronMat,
    -0.385,
  )
  addMesh(
    keepG(new RoundedBoxGeometry(W + 0.09, 0.032, H + 0.09, 1, 0.012)),
    trimMat,
    -0.009,
  )
  const fieldMat = keepM(
    new T.MeshStandardMaterial({ roughness: 0.84, metalness: 0 }),
  )
  const field = addMesh(keepG(new T.PlaneGeometry(W, H)), fieldMat, 0.012)
  field.rotation.x = -Math.PI / 2
  field.receiveShadow = true
  const faceCache = new Map<string, T.MeshStandardMaterial>(),
    artCache = new Map<string, T.CanvasTexture>()
  function baseMap() {
    const id = settings.skin + settings.coordinates
    if (!artCache.has(id))
      artCache.set(
        id,
        keepT(
          texture(paintBoard(settings.skin, settings.coordinates)),
        ) as T.CanvasTexture,
      )
    return artCache.get(id)!
  }
  function faceMaterial(code: string) {
    const key = settings.skin + code
    if (!faceCache.has(key))
      faceCache.set(
        key,
        keepM(
          new T.MeshStandardMaterial({
            map: keepT(texture(paintFace(code, settings.skin))),
            roughness: settings.skin === 'metal' ? 0.44 : 0.7,
            metalness: settings.skin === 'metal' ? 0.27 : 0,
          }),
        ),
      )
    return faceCache.get(key)!
  }
  function skin() {
    const metal = settings.skin === 'metal'
    if (metal && !scene.environment) {
      const env = makeCanvas(256, 128),
        c = env.getContext('2d')!
      const g = c.createLinearGradient(0, 0, 0, 128)
      g.addColorStop(0, '#eef1ec')
      g.addColorStop(0.47, '#d6d9cd')
      g.addColorStop(0.55, '#272f32')
      g.addColorStop(1, '#73766a')
      c.fillStyle = g
      c.fillRect(0, 0, 256, 128)
      c.fillStyle = '#ffffff'
      c.fillRect(39, 17, 28, 31)
      c.fillRect(190, 28, 17, 28)
      scene.environment = keepT(texture(env))
      scene.environment.mapping = T.EquirectangularReflectionMapping
      scene.environmentIntensity = 0.7
    }
    scene.environmentIntensity = metal ? 0.7 : 0
    frameMat.color.set(metal ? 0x586768 : 0x74402f)
    frameMat.metalness = metal ? 0.78 : 0
    frameMat.roughness = metal ? 0.34 : 0.36
    apronMat.color.set(metal ? 0x333c43 : 0x432820)
    trimMat.color.set(metal ? 0xa5b6b2 : 0xb19154)
    fieldMat.map = baseMap()
    fieldMat.needsUpdate = true
    for (const stone of stones.values()) {
      stone.body.material = metal ? metalBody : woodBody
      stone.face.material = faceMaterial(stone.code)
    }
    dirty = true
  }
  const disc = keepG(
    new T.LatheGeometry(
      [
        [0, 0],
        [0.38, 0],
        [0.421, 0.032],
        [0.44, 0.081],
        [0.44, 0.139],
        [0.426, 0.168],
        [0.431, 0.193],
        [0.424, 0.22],
        [0.402, 0.237],
        [0.384, 0.244],
        [0, 0.244],
      ].map(([x, y]) => new T.Vector2(x, y)),
      48,
    ),
  )
  const top = keepG(new T.CircleGeometry(0.404, 48)),
    stones = new Map<string, Stone>(),
    motions: Flight[] = []
  const shadeTexture = makeCanvas(64, 64),
    shadeCtx = shadeTexture.getContext('2d')!,
    grad = shadeCtx.createRadialGradient(32, 32, 12, 32, 32, 32)
  grad.addColorStop(0, 'rgba(36,19,12,.6)')
  grad.addColorStop(0.7, 'rgba(36,19,12,.30)')
  grad.addColorStop(1, 'rgba(36,19,12,0)')
  shadeCtx.fillStyle = grad
  shadeCtx.fillRect(0, 0, 64, 64)
  const shadeMat = keepM(
    new T.MeshBasicMaterial({
      map: keepT(texture(shadeTexture)),
      transparent: true,
      depthWrite: false,
    }),
  )
  const shadeGeom = keepG(new T.PlaneGeometry(1.13, 1.1))
  function stoneAt(code: string, square: string) {
    const group = new T.Group()
    group.position.copy(point(square))
    world.add(group)
    const body = addMesh(
      disc,
      settings.skin === 'metal' ? metalBody : woodBody,
      0,
      group,
    )
    const face = addMesh(top, faceMaterial(code), 0.247, group)
    face.rotation.x = -Math.PI / 2
    const shadow = addMesh(shadeGeom, shadeMat, -0.013, group)
    shadow.rotation.x = -Math.PI / 2
    shadow.position.x = 0.041
    shadow.position.z = 0.045
    body.castShadow = true
    body.receiveShadow = true
    const stone = { code, square, group, body, face, shadow }
    group.userData.stone = stone
    return stone
  }
  let pulseStart = -10000,
    motionStart = 0,
    duration = 0,
    flightKind: BoardState['transition']
  const guides = new T.Group()
  world.add(guides)
  const ringGeom = keepG(new T.RingGeometry(0.447, 0.483, 48)),
    dotGeom = keepG(new T.CircleGeometry(0.104, 28))
  const barGeom = keepG(new T.PlaneGeometry(1, 1))
  const markMats = new Map<string, T.MeshBasicMaterial>()
  function ink(color: string) {
    if (!markMats.has(color))
      markMats.set(
        color,
        keepM(
          new T.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.86,
            depthWrite: false,
            side: T.DoubleSide,
          }),
        ),
      )
    return markMats.get(color)!
  }
  let pulseRing: T.Mesh | undefined
  const arcGeometry = keepG(
    new T.RingGeometry(0.411, 0.457, 48, 1, 0, Math.PI * 0.68),
  )
  let keyArc: T.Mesh | undefined
  function mark(square: string, color: string, dot = false) {
    if (!/^[a-i][0-9]$/.test(square)) return
    const mesh = new T.Mesh(dot ? dotGeom : ringGeom, ink(color))
    mesh.rotation.x = -Math.PI / 2
    mesh.position.copy(point(square))
    mesh.position.y = 0.029
    guides.add(mesh)
    return mesh
  }
  function path(a: string, b: string, color: string) {
    if (!/^[a-i][0-9]$/.test(a) || !/^[a-i][0-9]$/.test(b)) return
    const from = point(a),
      to = point(b),
      delta = to.clone().sub(from),
      length = delta.length()
    if (length < 0.4) return
    const num = Math.ceil(length * 4)
    for (let i = 1; i < num; i++) {
      const obj = new T.Mesh(barGeom, ink(color))
      obj.rotation.order = 'YXZ'
      obj.rotation.y = Math.atan2(delta.x, delta.z)
      obj.rotation.x = -Math.PI / 2
      obj.scale.set(0.036, 0.13, 1)
      obj.position.lerpVectors(from, to, i / num)
      obj.position.y = 0.026
      guides.add(obj)
    }
  }
  let arrow: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial> | undefined
  let lastArrow: string | undefined
  function showRecommendation(move?: string) {
    if (move === lastArrow) return
    lastArrow = move
    if (!move) {
      if (arrow) arrow.visible = false
      return
    }
    if (!arrow) {
      const art = makeCanvas(960, Math.round((960 * H) / W))
      const mat = keepM(
        new T.MeshBasicMaterial({
          map: keepT(texture(art)),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      )
      arrow = new T.Mesh(keepG(new T.PlaneGeometry(W, H)), mat)
      arrow.rotation.x = -Math.PI / 2
      arrow.position.y = Y + 0.255
      arrow.renderOrder = 5
      world.add(arrow)
    }
    const map = arrow.material.map!,
      art = map.image as HTMLCanvasElement,
      ctx = art.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, art.width, art.height)
    ctx.translate(art.width / 2, art.height / 2)
    ctx.scale(art.width / W, art.height / H)
    paintRecommendation(ctx, move)
    map.needsUpdate = true
    arrow.visible = true
  }
  function redrawGuides() {
    showRecommendation(state.recommended)
    guides.clear()
    pulseRing = undefined
    keyArc = undefined
    if (settings.paths) {
      const [a, b] = lastSquares(state.last)
      if (a && b) {
        path(a, b, '#92602b')
        mark(a, '#a87236', true)
        mark(b, '#aa7a35')
      }
    }
    if (settings.guides)
      for (const value of state.annotated ?? []) {
        const b = value.slice(2)
        if (b !== state.recommended?.slice(2)) mark(b, '#649399')
      }
    if (state.selected) mark(state.selected, '#068c6a')
    for (const t of state.targets ?? []) mark(t, '#12835f', !stones.has(t))
    const s = activeBeat && !landed ? undefined : markSquare(state)
    if (
      s &&
      settings.guides &&
      (state.marker === 'check' || state.marker === 'mate')
    )
      for (const line of state.checks ?? []) {
        const from = line.slice(0, 2),
          to = line.slice(2, 4)
        path(from, to, state.marker === 'mate' ? '#be882d' : '#a34336')
        mark(from, state.marker === 'mate' ? '#d5a74e' : '#b84a3b')
      }
    if (state.marker && s)
      pulseRing = mark(
        s,
        state.marker === 'check'
          ? '#d73528'
          : state.marker === 'mate'
            ? '#fbba2b'
            : '#2699df',
      )
    if (s && state.marker === 'key') {
      keyArc = new T.Mesh(arcGeometry, ink('#77d4ff'))
      keyArc.position.copy(point(s))
      keyArc.position.y = 0.295
      keyArc.rotation.order = 'YXZ'
      keyArc.rotation.x = -Math.PI / 2
      guides.add(keyArc)
    }
    dirty = true
  }
  let activeBeat: MoveBeat | undefined
  let landed = false
  const sound = createSound(() => settings.sound),
    badge = makeBadge(host)
  const haloMat = keepM(
    new T.MeshBasicMaterial({
      color: 0xffe0a1,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  )
  const halo = new T.Mesh(keepG(new T.RingGeometry(0.44, 0.48, 64)), haloMat)
  halo.rotation.x = -Math.PI / 2
  halo.visible = false
  world.add(halo)
  const shadowInFlight = new T.Mesh(shadeGeom, keepM(shadeMat.clone()))
  shadowInFlight.rotation.x = -Math.PI / 2
  shadowInFlight.visible = false
  world.add(shadowInFlight)
  const echoMat = keepM(haloMat.clone())
  echoMat.color.set('#c4572f')
  const echo = new T.Mesh(halo.geometry, echoMat)
  echo.rotation.x = -Math.PI / 2
  const rays = new T.Group(),
    sparkMat = keepM(haloMat.clone())
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + 0.16,
      ray = new T.Mesh(barGeom, sparkMat)
    ray.rotation.x = -Math.PI / 2
    ray.rotation.z = -a
    rays.add(ray)
  }
  echo.visible = rays.visible = false
  world.add(echo, rays)
  function land() {
    if (!activeBeat || landed) return
    landed = true
    host.dataset.phase = 'impact'
    pulseStart = performance.now()
    sound.play(state.marker, Boolean(activeBeat.victim))
    badge.impact(
      state,
      settings.reduced || systemGentle.matches,
      activeBeat.victim,
    )
    effectRunning = Boolean(state.marker)
    redrawGuides()
    activeBeat.onLand()
  }
  let effectRunning = false
  const gleam = addMesh(
    keepG(new T.PlaneGeometry(W + 0.24, H + 0.24)),
    keepM(
      new T.MeshBasicMaterial({
        color: 0xffc453,
        transparent: true,
        depthWrite: false,
        opacity: 0,
      }),
    ),
    0.032,
  )
  gleam.rotation.x = -Math.PI / 2
  gleam.visible = false
  let sheet: T.Group | undefined
  function clearSheet() {
    if (!sheet) return
    const mesh = sheet.children[0] as T.Mesh<
      T.PlaneGeometry,
      T.MeshBasicMaterial
    >
    mesh.geometry.dispose()
    mesh.material.map?.dispose()
    mesh.material.dispose()
    sheet.removeFromParent()
    sheet = undefined
  }
  function makeSheet(old: BoardState) {
    clearSheet()
    const page = makeCanvas(720, Math.round((720 * H) / W)),
      ctx = page.getContext('2d')!
    ctx.drawImage(baseMap().image, 0, 0, page.width, page.height)
    const scale = page.width / W
    ctx.translate(page.width / 2, page.height / 2)
    ctx.scale(scale, scale)
    for (const [square, code] of position(old.fen)) {
      const [x, z] = coords(square)
      ctx.save()
      ctx.beginPath()
      ctx.arc(x, z, 0.425, 0, 7)
      ctx.clip()
      ctx.drawImage(
        faceMaterial(code).map!.image as HTMLCanvasElement,
        x - 0.425,
        z - 0.425,
        0.85,
        0.85,
      )
      ctx.restore()
    }
    sheet = new T.Group()
    sheet.position.set(-W / 2, 0.31, 0)
    world.add(sheet)
    const mesh = new T.Mesh(
      new T.PlaneGeometry(W, H),
      new T.MeshBasicMaterial({
        side: T.DoubleSide,
        map: texture(page),
        transparent: true,
      }),
    )
    mesh.rotation.x = -Math.PI / 2
    mesh.position.x = W / 2
    sheet.add(mesh)
  }
  function settle() {
    for (const m of motions) {
      if (m.fade) {
        m.stone.group.removeFromParent()
        m.fade.forEach((v) => v.dispose())
      } else {
        m.stone.group.position.copy(m.to)
        m.stone.group.scale.setScalar(1)
        m.stone.group.rotation.set(0, 0, 0)
        m.stone.shadow.visible = true
      }
    }
    motions.length = 0
    activeBeat = undefined
    halo.visible = echo.visible = rays.visible = shadowInFlight.visible = false
    badge.set(state)
    host.dataset.phase = 'idle'
    for (const value of stones.values())
      value.group.position.copy(point(value.square))
    world.rotation.z = 0
    clearSheet()
    camera.filmOffset = 0
    camera.zoom = 1
    camera.updateProjectionMatrix()
  }
  let frameTime = flightClock()
  function setState(next: BoardState) {
    const old = state,
      changed = old.fen !== next.fen
    if (!changed && stones.size) {
      state = next
      if (old.marker !== next.marker) {
        if (!motions.length) {
          const previousMark = markSquare(old)
          if (previousMark)
            stones.get(previousMark)?.group.position.copy(point(previousMark))
          world.rotation.z = 0
        }
        pulseStart = performance.now()
        effectRunning = Boolean(next.marker)
      }
      if (
        next.transition === 'chapter' &&
        old.transition !== 'chapter' &&
        !settings.reduced &&
        !systemGentle.matches
      ) {
        makeSheet(old)
        motionStart = performance.now()
        duration = 490
        flightKind = 'chapter'
      }
      if (next.transition !== 'move' && activeBeat) settle()
      badge.set(
        activeBeat && !landed ? undefined : next,
        landed ? activeBeat?.victim : undefined,
      )
      redrawGuides()
      return
    }
    settle()
    state = next
    activeBeat = next.beat
    landed = false
    const previous = new Map(stones),
      remaining = new Map(stones),
      desired = position(next.fen)
    const [src, dest] = lastSquares(next.last),
      animated =
        changed &&
        stones.size > 0 &&
        next.transition !== 'restore' &&
        (Boolean(activeBeat) || (!settings.reduced && !systemGentle.matches))
    stones.clear()
    function keep(stone: Stone, square: string) {
      remaining.delete(stone.square)
      stone.square = square
      stones.set(square, stone)
    }
    for (const [sq, code] of desired)
      if (previous.get(sq)?.code === code) keep(previous.get(sq)!, sq)
    for (const [sq, code] of desired) {
      if (stones.has(sq)) continue
      let candidate = src && sq === dest ? remaining.get(src) : undefined
      if (candidate?.code !== code) candidate = undefined
      if (!candidate)
        for (const e of remaining.values()) {
          if (
            e.code === code &&
            (!candidate ||
              point(sq).distanceToSquared(e.group.position) <
                point(sq).distanceToSquared(candidate.group.position))
          )
            candidate = e
        }
      const stone = candidate ?? stoneAt(code, sq)
      if (candidate) keep(stone, sq)
      else stones.set(sq, stone)
      const to = point(sq)
      if (animated)
        motions.push({
          stone,
          from: stone.group.position.clone(),
          to,
          entering: !candidate,
        })
      else stone.group.position.copy(to)
    }
    for (const stone of remaining.values()) {
      if (!animated) {
        stone.group.removeFromParent()
        continue
      }
      const fade: T.Material[] = []
      for (const child of stone.group.children) {
        const mesh = child as T.Mesh<T.BufferGeometry, T.Material>
        const material = mesh.material.clone()
        material.transparent = true
        material.depthWrite = false
        mesh.material = material
        fade.push(material)
      }
      motions.push({
        stone,
        from: stone.group.position.clone(),
        to: stone.group.position.clone(),
        fade,
      })
    }
    frameTime = flightClock()
    motionStart = pulseStart = performance.now()
    flightKind = next.transition
    effectRunning = !activeBeat && Boolean(next.marker)
    duration = !animated
      ? 0
      : flightKind === 'chapter'
        ? 490
        : flightKind === 'branch' || flightKind === 'jump'
          ? 375
          : (activeBeat?.duration ?? 220)
    if (animated && flightKind === 'chapter') makeSheet(old)
    badge.set(activeBeat ? undefined : next)
    if (activeBeat) {
      host.dataset.phase = 'travel'
      if (!animated) {
        land()
        activeBeat.onFinish?.()
        activeBeat = undefined
        badge.set(next)
        host.dataset.phase = 'idle'
      }
    }
    redrawGuides()
  }
  const ray = new T.Raycaster(),
    mouse = new T.Vector2(),
    plane = new T.Plane(new T.Vector3(0, 1, 0), -0.02),
    hit = new T.Vector3()
  function pick(e: PointerEvent) {
    const box = canvas.getBoundingClientRect()
    if (!box.width || !box.height) return
    mouse.set(
      (2 * (e.clientX - box.left)) / box.width - 1,
      1 - (2 * (e.clientY - box.top)) / box.height,
    )
    ray.setFromCamera(mouse, camera)
    const obj = ray.intersectObjects(
      [...stones.values()].map((v) => v.body),
      false,
    )[0]
    if (obj) return (obj.object.parent?.userData.stone as Stone).square
    if (ray.ray.intersectPlane(plane, hit)) return squareAt(hit.x, hit.z)
  }
  const unbind = bindInput(
    canvas,
    pick,
    onSquare,
    () => state,
    () => settings,
    sound.wake,
  )
  let baseDistance = 20
  function resetCamera() {
    ctrl.target.set(0, 0, 0.4)
    camera.position.set(0, baseDistance * 0.955, baseDistance * 0.296 + 0.4)
    camera.lookAt(ctrl.target)
    camera.updateMatrixWorld()
    ctrl.update()
    dirty = true
  }
  function resize() {
    const w = host.clientWidth || 1,
      h = host.clientHeight || 1,
      prev = baseDistance
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    baseDistance =
      Math.max(11.8, 11.18 / camera.aspect) /
      (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
    camera.position
      .sub(ctrl.target)
      .multiplyScalar(baseDistance / prev)
      .add(ctrl.target)
    ctrl.maxDistance = baseDistance * 3.2
    ctrl.update()
    dirty = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  resetCamera()
  skin()
  setState({ fen: initialFen })
  renderer.setAnimationLoop(() => {
    if (
      disposed ||
      (!dirty && motions.length === 0 && !sheet && !effectRunning)
    )
      return
    dirty = false
    const now = performance.now(),
      time =
        activeBeat && duration
          ? frameTime(now, duration)
          : duration
            ? Math.min(1, (now - motionStart) / duration)
            : 1
    if (motions.length || sheet) {
      const phase = activeBeat
        ? pose(activeBeat, time, settings.reduced)
        : undefined
      const ease = phase?.travel ?? time * time * (3 - 2 * time)
      for (const m of motions) {
        if (m.fade) {
          const fade = phase?.fade ?? Math.min(1, time * 1.8)
          for (const mat of m.fade) mat.opacity = 1 - fade
          if (phase && activeBeat) {
            const direction = point(activeBeat.to)
              .sub(point(activeBeat.from))
              .normalize()
            m.stone.group.position
              .copy(m.from)
              .addScaledVector(direction, 0.78 * phase.kick)
            m.stone.group.position.x -= direction.z * 0.3 * phase.kick
            m.stone.group.position.z += direction.x * 0.3 * phase.kick
            m.stone.group.position.y += 0.21 * Math.sin(Math.PI * phase.kick)
            m.stone.group.rotation.z = 0.32 * phase.kick
          }
          m.stone.group.scale.setScalar(1 - 0.4 * fade)
        } else {
          m.stone.group.position.lerpVectors(m.from, m.to, ease)
          m.stone.group.position.y +=
            phase?.lift ?? Math.sin(Math.PI * time) * 0.07
          if (phase) {
            const group = m.stone.group,
              span = m.from.distanceTo(m.to) || 1
            m.stone.shadow.visible = false
            shadowInFlight.visible = true
            shadowInFlight.position.set(
              group.position.x + 0.04 + phase.lift * 0.12,
              Y - 0.012,
              group.position.z + 0.045 + phase.lift * 0.16,
            )
            shadowInFlight.scale.setScalar(1 + phase.lift * 0.14)
            shadowInFlight.material.opacity = 1 - phase.lift * 0.19
            // Keep the arc readable from directly overhead, where real height projects into depth.
            group.position.x +=
              camera.matrixWorld.elements[4] * phase.lift * 0.3
            group.position.z +=
              camera.matrixWorld.elements[6] * phase.lift * 0.3
            group.scale.set(
              phase.scale * (1 + phase.squash),
              phase.scale * (1 - phase.squash),
              phase.scale * (1 + phase.squash),
            )
            group.rotation.x = (-(m.to.z - m.from.z) / span) * phase.tilt
            group.rotation.z = ((m.to.x - m.from.x) / span) * phase.tilt
          }
          if (m.entering) m.stone.group.scale.setScalar(0.15 + 0.85 * ease)
        }
      }
      if (activeBeat && phase && time >= activeBeat.contact) {
        land()
        halo.visible = true
        halo.position.copy(point(activeBeat.to))
        halo.position.y = 0.047
        const waves = impactWaves(phase.after, Boolean(activeBeat.victim))
        halo.scale.setScalar(waves.radius / 0.46)
        haloMat.opacity = waves.opacity
        echo.visible = rays.visible =
          !settings.reduced &&
          !systemGentle.matches &&
          Boolean(activeBeat.victim)
        echo.position.copy(halo.position)
        echo.position.y += 0.005
        echo.scale.setScalar(waves.secondRadius / 0.46)
        echoMat.opacity = waves.secondOpacity
        rays.position.copy(echo.position)
        sparkMat.opacity = waves.sparkOpacity
        rays.children.forEach((ray, i) => {
          const angle = (i * Math.PI) / 4 + 0.16
          ray.position.set(
            Math.cos(angle) * waves.sparkRadius,
            0.006,
            Math.sin(angle) * waves.sparkRadius,
          )
          ray.scale.set(waves.sparkLength, 0.055, 1)
        })
      }
      if (sheet) {
        sheet.rotation.z = Math.PI * 0.94 * ease
        ;(
          (sheet.children[0] as T.Mesh).material as T.MeshBasicMaterial
        ).opacity = 1 - Math.max(0, (time - 0.73) / 0.27)
      }
      if (flightKind === 'branch' || flightKind === 'jump') {
        camera.zoom = 1 - 0.062 * Math.sin(Math.PI * time)
        camera.updateProjectionMatrix()
      }
      if (time === 1) {
        const finished = activeBeat?.onFinish
        settle()
        finished?.()
      }
    }
    if (
      state.marker &&
      (!activeBeat || landed) &&
      !settings.reduced &&
      !systemGentle.matches
    ) {
      const t = Math.min(
          1,
          (now - pulseStart) / (state.marker === 'mate' ? 1250 : 760),
        ),
        wave = Math.sin(t * Math.PI)
      effectRunning = t < 1
      if (keyArc) keyArc.rotation.y = t * Math.PI * 1.8
      gleam.visible = state.marker === 'mate'
      ;(gleam.material as T.MeshBasicMaterial).opacity = 0.09 + 0.22 * wave
      pulseRing?.scale.setScalar(1 + wave * 0.22)
      world.rotation.z =
        state.marker === 'mate' ? Math.sin(t * Math.PI * 4) * wave * 0.005 : 0
      const sq = markSquare(state),
        stone = sq ? stones.get(sq) : undefined
      if (stone && state.marker === 'check' && !motions.length)
        stone.group.position.x =
          point(sq!).x + Math.sin(t * Math.PI * 6) * wave * 0.055
    } else {
      effectRunning = false
      world.rotation.z = 0
      gleam.visible = state.marker === 'mate' && (!activeBeat || landed)
      ;(gleam.material as T.MeshBasicMaterial).opacity = 0.12
    }
    renderer.render(scene, camera)
  })
  return {
    setPosition: setState,
    resetCamera,
    configure(o) {
      const faceChanged =
        o.skin !== settings.skin || o.coordinates !== settings.coordinates
      settings = { ...o }
      sound.sync()
      ctrl.enabled = settings.rotate
      canvas.style.cursor = settings.rotate ? 'grab' : 'pointer'
      if (faceChanged && activeBeat) {
        const finished = activeBeat.onFinish
        land()
        settle()
        finished?.()
      }
      if (faceChanged) skin()
      redrawGuides()
    },
    dispose() {
      disposed = true
      renderer.setAnimationLoop(null)
      observer.disconnect()
      unbind()
      badge.dispose()
      sound.dispose()
      ctrl.dispose()
      settle()
      geos.forEach((g) => g.dispose())
      mats.forEach((m) => m.dispose())
      maps.forEach((t) => t.dispose())
      light.shadow.dispose()
      scene.clear()
      renderer.dispose()
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
