/**
 * components/Auth/ocean-lobby.tsx — the databrain ocean lobby
 *
 * The pre-login scene from databrain `app/page.tsx`: a cube (scale 20) that
 * bounces `10 + sin(t) * 20` and spins on all three axes, over the three.js
 * ocean (`Water`, 10000×10000, color `0x001e0f`, distortion 3.7, normals
 * `public/assets/waternormals.jpeg`), under a Preetham sky (scale 1000,
 * turbidity 0.1, sun at 500, 150, −1000). Camera, lights, and orbit match
 * that page, including the react-three-fiber defaults it was rendered with
 * (ACES tone mapping, sRGB, damping orbit).
 */
"use client"

import { useEffect, useRef } from "react"
import * as THREE from "three"
import { Water } from "three/examples/jsm/objects/Water.js"
import { Sky } from "three/examples/jsm/objects/Sky.js"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import "./ocean-lobby.css"

export function OceanLobby() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    })
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(55, 1, 1, 20000)
    camera.position.set(0, 5, 100)
    camera.lookAt(0, 0, 0)

    const near = new THREE.PointLight(0xffffff)
    near.position.set(100, 100, 100)
    const far = new THREE.PointLight(0xffffff)
    far.position.set(-100, -100, -100)
    scene.add(near, far)

    const waterNormals = new THREE.TextureLoader().load("assets/waternormals.jpeg")
    waterNormals.wrapS = waterNormals.wrapT = THREE.RepeatWrapping
    const water = new Water(new THREE.PlaneGeometry(10000, 10000), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals,
      sunDirection: new THREE.Vector3(),
      sunColor: 0xffffff,
      waterColor: 0x001e0f,
      distortionScale: 3.7,
      fog: false,
    })
    water.rotation.x = -Math.PI / 2
    scene.add(water)

    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    box.scale.setScalar(20)
    scene.add(box)

    const sky = new Sky()
    sky.scale.setScalar(1000)
    const skyUniforms = (sky.material as THREE.ShaderMaterial).uniforms
    skyUniforms.turbidity.value = 0.1
    skyUniforms.rayleigh.value = 0.5
    skyUniforms.mieCoefficient.value = 0.005
    skyUniforms.mieDirectionalG.value = 0.8
    skyUniforms.sunPosition.value.set(500, 150, -1000)
    scene.add(sky)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true

    const clock = new THREE.Clock()
    let frame = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const delta = clock.getDelta()
      const waterUniforms = (water.material as THREE.ShaderMaterial).uniforms
      waterUniforms.time.value += delta
      box.position.y = 10 + Math.sin(clock.elapsedTime) * 20
      box.rotation.x = box.rotation.y = box.rotation.z += delta
      controls.update()
      renderer.render(scene, camera)
    }

    const fit = () => {
      const w = el.clientWidth
      const h = Math.max(el.clientHeight, 1)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    }
    fit()
    draw()
    const observed = new ResizeObserver(fit)
    observed.observe(el)

    return () => {
      cancelAnimationFrame(frame)
      observed.disconnect()
      controls.dispose()
      water.geometry.dispose()
      ;(water.material as THREE.Material).dispose()
      box.geometry.dispose()
      ;(box.material as THREE.Material).dispose()
      sky.geometry.dispose()
      ;(sky.material as THREE.Material).dispose()
      waterNormals.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  return <div className="threejs-container" ref={host} />
}
