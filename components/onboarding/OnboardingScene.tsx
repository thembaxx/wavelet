"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import gsap from "gsap";
import { isSoftwareWebGL, onboardingRenderQuality } from "@/lib/onboarding-render-quality";
import {
  createWelcomeCrate,
  createWelcomeHeadphones,
  createWelcomeRecord,
} from "@/lib/onboarding-objects";

interface Props {
  step: number;
  impulse: number;
  reducedMotion: boolean;
  theme: "light" | "dark";
  onInteract: () => void;
  onReady: () => void;
  /** Optional 0–1 teardown scrub for the current turntable/headphone study. */
  inspectionProgress?: number;
}

export function OnboardingScene(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  const sync = useRef<(() => void) | null>(null);
  const [localInspectionProgress, setLocalInspectionProgress] = useState(0);
  useEffect(() => {
    latest.current = {
      ...props,
      inspectionProgress: props.inspectionProgress ?? localInspectionProgress,
    };
    sync.current?.();
  }, [props, localInspectionProgress]);

  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !coarse,
        powerPreference: coarse ? "low-power" : "high-performance",
      });
    } catch {
      return;
    }
    const context = renderer.getContext();
    const debug = context.getExtension("WEBGL_debug_renderer_info");
    const rendererName = context.getParameter(
      debug ? debug.UNMASKED_RENDERER_WEBGL : context.RENDERER,
    );
    const quality = onboardingRenderQuality(
      window.devicePixelRatio || 1,
      coarse,
      isSoftwareWebGL(String(rendererName)),
    );
    renderer.setPixelRatio(quality.dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.setClearColor(0x000000, 0);
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    camera.position.set(0, 0.1, 5.5);
    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environmentMap = pmrem.fromScene(environment, 0.04);
    scene.environment = environmentMap.texture;
    environment.dispose();
    pmrem.dispose();
    scene.add(new THREE.AmbientLight("#f7f8f2", 1.4));
    const key = new THREE.DirectionalLight("#fffaf0", 4);
    key.position.set(-3, 4, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight("#b4dda4", 3);
    rim.position.set(3, -1, 2);
    scene.add(rim);

    const objects = [createWelcomeRecord(), createWelcomeHeadphones(), createWelcomeCrate()];
    const homes = [
      new THREE.Euler(-0.24, -0.35, -0.18),
      new THREE.Euler(0.06, -0.3, 0.08),
      new THREE.Euler(-0.08, -0.26, 0.05),
    ];
    objects.forEach((object, index) => {
      object.rotation.copy(homes[index]);
      scene.add(object);
    });
    const constellation = new THREE.Group();
    const orbitMaterial = new THREE.MeshStandardMaterial({
      color: "#8bb99c",
      transparent: true,
      opacity: 0.3,
      metalness: 0.4,
      roughness: 0.3,
    });
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.009, 8, 120), orbitMaterial);
    orbit.rotation.set(0.7, -0.4, -0.3);
    constellation.add(orbit);
    const beadGeometry = new THREE.SphereGeometry(0.065, 16, 12);
    for (let index = 0; index < 5; index++) {
      const bead = new THREE.Mesh(
        beadGeometry,
        new THREE.MeshStandardMaterial({
          color: index % 2 ? "#176b56" : "#b4dda4",
          metalness: 0.25,
          roughness: 0.2,
        }),
      );
      const angle = (index / 5) * Math.PI * 2;
      bead.position.set(Math.cos(angle) * 1.78, Math.sin(angle) * 1.42, -0.35);
      constellation.add(bead);
    }
    scene.add(constellation);

    let step = -1,
      lastImpulse = props.impulse,
      frame = 0,
      lastTime = 0,
      elapsed = 0,
      lastRender = 0;
    let velocity = 0,
      spin = 0,
      dirty = true,
      drag: { x: number; y: number; moved: boolean } | null = null;
    const tilt = new THREE.Vector2();
    const pointer = new THREE.Vector2();
    const raycaster = new THREE.Raycaster();
    const transitions: gsap.core.Tween[] = [];
    const synchronize = () => {
      dirty = true;
      const current = latest.current;
      if (step !== current.step) {
        transitions.splice(0).forEach((tween) => tween.kill());
        step = current.step;
        spin = 0;
        velocity = 0;
        tilt.set(0, 0);
        objects.forEach((object, index) => {
          object.visible = true;
          const active = index === step;
          const duration = current.reducedMotion ? 0 : 0.75;
          transitions.push(
            gsap.to(object.scale, {
              x: active ? 1 : 0.001,
              y: active ? 1 : 0.001,
              z: active ? 1 : 0.001,
              duration,
              ease: "power3.inOut",
            }),
          );
          transitions.push(
            gsap.to(object.position, {
              x: active ? 0 : index < step ? -1.6 : 1.6,
              y: active ? 0 : -0.2,
              z: active ? 0 : -0.6,
              duration,
              ease: "power3.inOut",
              onComplete: () => {
                object.visible = active;
              },
            }),
          );
        });
      }
      const inspect = objects[step]?.userData.setExplodedView as
        | ((progress: number) => number)
        | undefined;
      inspect?.(current.inspectionProgress ?? 0);
      orbitMaterial.opacity = current.theme === "dark" ? 0.35 : 0.24;
      if (lastImpulse !== current.impulse) {
        lastImpulse = current.impulse;
        if (current.reducedMotion) spin += Math.PI / 3;
        else velocity += 13;
      }
    };
    sync.current = synchronize;
    // First frame is fully composed; subsequent steps share one continuous stage.
    objects.forEach((object, index) => {
      object.scale.setScalar(index === props.step ? 1 : 0.001);
      object.position.x = index === props.step ? 0 : 1.6;
    });
    synchronize();
    const resize = () => {
      dirty = true;
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.position.z = camera.aspect < 0.9 ? (5.5 / camera.aspect) * 0.9 : 5.5;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    const hit = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect();
      pointer.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((event.clientY - bounds.top) / bounds.height) * 2,
      );
      raycaster.setFromCamera(pointer, camera);
      return raycaster.intersectObject(objects[step], true).length > 0;
    };
    const down = (event: PointerEvent) => {
      if (!hit(event)) return;
      drag = { x: event.clientX, y: event.clientY, moved: false };
      element.setPointerCapture(event.pointerId);
      element.style.cursor = "grabbing";
      latest.current.onInteract();
      dirty = true;
    };
    const move = (event: PointerEvent) => {
      if (!drag) {
        element.style.cursor = hit(event) ? "grab" : "default";
        return;
      }
      dirty = true;
      const deltaX = event.clientX - drag.x,
        deltaY = event.clientY - drag.y;
      if (Math.abs(deltaX) + Math.abs(deltaY) > 2) drag.moved = true;
      spin += deltaX * 0.014;
      tilt.y = THREE.MathUtils.clamp(tilt.y + deltaY * 0.007, -0.45, 0.45);
      if (!latest.current.reducedMotion) velocity = deltaX * 0.35;
      drag.x = event.clientX;
      drag.y = event.clientY;
    };
    const up = (event: PointerEvent) => {
      dirty = true;
      // The browser cancels pointers when a touch becomes a vertical scroll.
      if (event.type !== "pointercancel" && drag && !drag.moved) {
        if (latest.current.reducedMotion) spin += Math.PI / 3;
        else velocity += 10;
      }
      drag = null;
      element.style.cursor = "grab";
      if (element.hasPointerCapture(event.pointerId))
        element.releasePointerCapture(event.pointerId);
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    let announced = false;
    const render = (now: number) => {
      frame = requestAnimationFrame(render);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      if (now - lastRender < 32) return;
      if (latest.current.reducedMotion && !dirty) return;
      dirty = false;
      const dt = Math.min(0.05, (now - (lastTime || now)) / 1000);
      lastTime = now;
      lastRender = now;
      const reduced = latest.current.reducedMotion;
      if (!reduced) {
        elapsed += dt;
        if (!drag) {
          spin += velocity * dt;
          velocity *= Math.exp(-dt * 2.3);
          tilt.y *= Math.exp(-dt * 3);
        }
      }
      objects.forEach((object, index) => {
        object.rotation.copy(homes[index]);
        if (index === step) {
          object.position.y = reduced ? 0 : Math.sin(elapsed * 1.3) * 0.055;
          object.rotation.x += tilt.y;
          if (step === 0) {
            // The record rotates under a fixed tonearm, just like a physical turntable.
            const disc = object.getObjectByName("wavelet-vinyl-spin");
            if (disc) disc.rotation.z = spin + (reduced ? 0 : elapsed * 0.16);
          } else if (step === 1) {
            object.rotation.y += Math.sin(spin) * 0.5;
            // Real articulated earcups react gently to the user's rotation.
            const left = object.getObjectByName("wavelet-headphones-left-earcup");
            const right = object.getObjectByName("wavelet-headphones-right-earcup");
            if (left) left.rotation.y = Math.sin(spin * 0.5) * 0.12;
            if (right) right.rotation.y = -Math.sin(spin * 0.5) * 0.12;
          } else object.rotation.y += Math.sin(spin) * 0.5;
        }
      });
      constellation.rotation.z = reduced ? 0 : Math.sin(elapsed * 0.15) * 0.1;
      renderer.render(scene, camera);
      if (!announced) {
        announced = true;
        latest.current.onReady();
      }
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      sync.current = null;
      transitions.forEach((tween) => tween.kill());
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          geometries.add(object.geometry);
          (Array.isArray(object.material) ? object.material : [object.material]).forEach(
            (value: THREE.Material) => materials.add(value),
          );
        }
      });
      geometries.forEach((value) => value.dispose());
      materials.forEach((value) => value.dispose());
      environmentMap.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    // Renderer lifetime is the open intro. Mutable props are synchronized above.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="onboarding-scene-shell" style={{ position: "relative" }}>
      <div
        ref={mount}
        className="onboarding-canvas"
        data-testid="onboarding-3d-scene"
        aria-hidden="true"
      />
      {props.step < 2 && (
        <label
          className="onboarding-inspection-control"
          style={{
            position: "absolute",
            zIndex: 4,
            left: 12,
            bottom: 12,
            display: "grid",
            gap: 4,
            padding: "8px 10px",
            borderRadius: 12,
            background: "rgba(18, 30, 24, .86)",
            color: "#fff",
            fontSize: 12,
          }}
        >
          <span>Inspect components</span>
          <input
            aria-label="Audio hardware teardown progress"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={props.inspectionProgress ?? localInspectionProgress}
            disabled={props.inspectionProgress !== undefined}
            onChange={(event) => setLocalInspectionProgress(Number(event.target.value))}
          />
          <output>
            {Math.round((props.inspectionProgress ?? localInspectionProgress) * 100)}%
          </output>
        </label>
      )}
    </div>
  );
}
