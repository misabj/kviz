import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { useAnimations, useGLTF } from "@react-three/drei";
import { useReducedMotion } from "motion/react";
import { Box3, LoopOnce, LoopRepeat, MathUtils, Vector2, Vector3, Vector4, type Bone, type Group, type Material, type Mesh } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { HostMood, PresenterId, PresenterLook } from "./HostCharacter";

/** Rigged models play their own clips; a static model (a scan without a skeleton) is moved in code. */
type RiggedDef = { url: string; clips: Record<HostMood, string>; idle: string; oneShot: HostMood[]; walking?: boolean; headroom?: number };
type ScanDef = { url: string; still: true; phase: number; bothArms: boolean; neck: [number, number, number] };
type ModelDef = RiggedDef | ScanDef;

/** Model sources and licences: public/models/LICENSE.txt. */
const MODEL: Record<PresenterId, ModelDef> = {
  marisol: { url: "/models/presenter-gothic.glb", still: true, phase: 0, bothArms: false, neck: [-0.035, 0.695, -0.04] },
  rik: { url: "/models/presenter-biker.glb", still: true, phase: 1.8, bothArms: true, neck: [-0.003, 0.715, 0.123] },
};

export type Framing = "full" | "bust";

function Model({ who, mood, turn, headLook }: { who: PresenterId; mood: HostMood; turn: number; headLook?: PresenterLook }) {
  const def = MODEL[who];
  return "still" in def ? <StillModel def={def} turn={turn} headLook={headLook} /> : <RiggedModel def={def} mood={mood} turn={turn} />;
}

/**
 * Mood motion layered on a figure in code: breathing and a slow sway at rest, nods while reading,
 * little hops when happy and a startled jump back on "wow". Returns the group to move.
 */
function useMoodMotion(mood: HostMood, walking: boolean) {
  const body = useRef<Group>(null);
  const since = useRef(0);
  useEffect(() => {
    since.current = -1; // reset on the next frame
  }, [mood]);

  useFrame(({ clock }) => {
    const g = body.current;
    if (!g) return;
    const t = clock.elapsedTime;
    if (since.current < 0) since.current = t;
    const dt = t - since.current;
    // A walking figure already moves: skip the breathing and the idle sway.
    let y = 0, rx = 0, ry = 0, rz = walking ? 0 : Math.sin(t * 0.9) * 0.015, sy = walking ? 1 : 1 + Math.sin(t * 2.2) * 0.006;
    if (mood === "talk" && walking) {
      ry = Math.sin(t * 1.3) * 0.06;
    } else if (mood === "talk") {
      rx = Math.sin(t * 5.5) * 0.025 + 0.02;
      ry = Math.sin(t * 1.3) * 0.08;
    } else if (mood === "happy") {
      y = walking ? 0 : Math.abs(Math.sin(t * 4.2)) * 0.07;
      ry = Math.sin(t * 2.1) * 0.25;
      rz = Math.sin(t * 4.2) * 0.04;
    } else if (mood === "wow") {
      const k = Math.max(0, 1 - dt / 0.9); // fades back to rest
      y = Math.sin(Math.min(dt, 0.45) / 0.45 * Math.PI) * 0.16;
      rx = -0.14 * k;
      ry = Math.sin(t * 0.7) * 0.06 * (1 - k);
    } else if (!walking) {
      ry = Math.sin(t * 0.6) * 0.07;
    }
    g.position.y = y;
    g.rotation.set(rx, ry, rz);
    g.scale.set(1, sy, 1);
  });

  return body;
}

/** Turn the head and optionally let the upper torso follow around the same vertical axis. */
function createAnimatedScan(scene: Group, neck: ScanDef["neck"]) {
  const model = scene.clone(true);
  const motion = { value: new Vector2() };
  const armMotion = { value: new Vector2() };
  const headYaw = { value: 0 };
  const torsoYaw = { value: 0 };
  const headReaction = { value: new Vector2() };
  const headPivot = { value: new Vector3(...neck) };
  const materials: Material[] = [];

  model.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    if (!box || box.max.y <= box.min.y) return;
    const bounds = { value: new Vector4(
      box.min.y,
      box.max.y - box.min.y,
      (box.min.x + box.max.x) / 2,
      (box.max.x - box.min.x) / 2 || 1,
    ) };

    const animateMaterial = (original: Material) => {
      const material = original.clone();
      material.onBeforeCompile = (shader) => {
        shader.uniforms.idleMotion = motion;
        shader.uniforms.idleArmMotion = armMotion;
        shader.uniforms.idleScanBounds = bounds;
        shader.uniforms.headYaw = headYaw;
        shader.uniforms.torsoYaw = torsoYaw;
        shader.uniforms.headReaction = headReaction;
        shader.uniforms.headPivot = headPivot;
        shader.vertexShader = shader.vertexShader.replace("#include <common>", `
          #include <common>
          uniform vec2 idleMotion;
          uniform vec2 idleArmMotion;
          uniform vec4 idleScanBounds;
          uniform float headYaw;
          uniform float torsoYaw;
          uniform vec2 headReaction;
          uniform vec3 headPivot;

          mat3 lookRotation(vec3 vertex) {
            vec3 offset = vertex - headPivot;
            float shoulder = 0.065 * smoothstep(0.095, 0.21, abs(offset.x));
            float headWeight = smoothstep(-0.045, 0.06, offset.y - shoulder);
            // Keep the hips fixed and blend into the turn between the waist and shoulders.
            float height = (vertex.y - idleScanBounds.x) / idleScanBounds.y;
            float torsoWeight = smoothstep(0.56, 0.82, height);
            float yaw = headYaw * headWeight + torsoYaw * torsoWeight;
            float c = cos(yaw);
            float s = sin(yaw);
            mat3 yawPose = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
            vec2 reaction = headReaction * headWeight;
            vec2 reactionCos = cos(reaction);
            vec2 reactionSin = sin(reaction);
            mat3 nodPose = mat3(1.0, 0.0, 0.0, 0.0, reactionCos.x, reactionSin.x, 0.0, -reactionSin.x, reactionCos.x);
            mat3 tiltPose = mat3(reactionCos.y, reactionSin.y, 0.0, -reactionSin.y, reactionCos.y, 0.0, 0.0, 0.0, 1.0);
            return yawPose * tiltPose * nodPose;
          }
        `).replace("#include <beginnormal_vertex>", `
          #include <beginnormal_vertex>
          mat3 lookPose = lookRotation(position);
          objectNormal = lookPose * objectNormal;
          #ifdef USE_TANGENT
            objectTangent = lookPose * objectTangent;
          #endif
        `).replace("#include <begin_vertex>", `
          #include <begin_vertex>
          transformed = headPivot + lookPose * (transformed - headPivot);
          float height = (position.y - idleScanBounds.x) / idleScanBounds.y;
          float upperBody = smoothstep(0.35, 0.88, height);
          float chest = smoothstep(0.47, 0.64, height) * (1.0 - smoothstep(0.74, 0.89, height));
          transformed += vec3(idleMotion.x * upperBody, idleMotion.y * upperBody * 0.32, idleMotion.y * chest)
            * idleScanBounds.y;
          // Fade through the shoulders and toward the center so the arms can follow the rest pose.
          float side = (position.x - idleScanBounds.z) / idleScanBounds.w;
          float handRegion = smoothstep(0.37, 0.46, height) * (1.0 - smoothstep(0.56, 0.79, height));
          float armWeight = smoothstep(0.58, 0.88, abs(side)) * handRegion;
          float swing = side < 0.0 ? idleArmMotion.x : idleArmMotion.y;
          transformed += vec3(swing * sign(side) * 0.33, swing * swing * 3.5, swing)
            * armWeight * idleScanBounds.y;
        `);
      };
      materials.push(material);
      return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(animateMaterial) : animateMaterial(mesh.material);
  });

  return { model, motion, armMotion, headYaw, torsoYaw, headReaction, materials };
}

const HEAD_TURN_SECONDS = 0.65;
const HEAD_HOLD_SECONDS = 5;

function StillModel({ def, turn, headLook }: { def: ScanDef; turn: number; headLook?: PresenterLook }) {
  const { scene } = useGLTF(def.url);
  const { model, motion, armMotion, headYaw, torsoYaw, headReaction, materials } = useMemo(() => createAnimatedScan(scene, def.neck), [scene, def.neck]);
  const reducedMotion = useReducedMotion();
  const gaze = useRef({ cue: undefined as PresenterLook["cue"] | undefined, since: 0, from: 0 });
  useEffect(() => () => {
    for (const material of materials) material.dispose();
  }, [materials]);

  useFrame(({ clock }) => {
    const now = clock.elapsedTime;
    const cue = headLook?.cue ?? null;
    if (gaze.current.cue !== cue) gaze.current = { cue, since: now, from: headYaw.value + torsoYaw.value };
    headReaction.value.set(0, 0);

    if (headLook || reducedMotion) {
      motion.value.set(0, 0);
      armMotion.value.set(0, 0);
      const delay = cue === null ? 0 : (headLook?.delaySeconds ?? 0);
      const repeat = cue === null ? 0 : (headLook?.repeatSeconds ?? 0);
      const sinceCue = now - gaze.current.since;
      const cycle = repeat > 0 ? Math.floor(sinceCue / repeat) : 0;
      const elapsed = (repeat > 0 ? sinceCue % repeat : sinceCue) - delay;
      const towards = MathUtils.smoothstep(elapsed, 0, HEAD_TURN_SECONDS);
      const returnAt = HEAD_TURN_SECONDS + HEAD_HOLD_SECONDS;
      const back = MathUtils.smoothstep(elapsed, returnAt, returnAt + HEAD_TURN_SECONDS);
      const target = cue === null ? 0 : (headLook?.yaw ?? 0);
      const from = cycle > 0 ? 0 : gaze.current.from;
      const lookYaw = reducedMotion ? 0 : MathUtils.lerp(from, target, towards) * (1 - back);
      torsoYaw.value = lookYaw * (headLook?.torsoFollow ?? 0);
      headYaw.value = lookYaw - torsoYaw.value;
      const reaction = headLook?.reaction;
      if (reaction && cue !== null && !reducedMotion) {
        const sinceReaction = elapsed - HEAD_TURN_SECONDS - reaction.waitSeconds;
        const lean = MathUtils.smoothstep(sinceReaction, 0, 0.34);
        const relax = MathUtils.smoothstep(sinceReaction, 0.42, 1.08);
        const weight = lean * (1 - relax) * (1 - back);
        headReaction.value.set(reaction.pitch * weight, reaction.roll * weight);
      }
      return;
    }
    headYaw.value = 0;
    torsoYaw.value = 0;
    const t = now + def.phase;
    const weightShift = 0.006 * (0.75 * Math.sin(t * 0.77) + 0.25 * Math.sin(t * 0.46));
    const breath = 0.0045 * Math.sin(t * 1.75);
    motion.value.set(weightShift, breath);
    armMotion.value.set(0.010 * Math.sin(t * 0.83), def.bothArms ? 0.009 * Math.sin(t * 0.67 + 0.95) : 0);
  });

  const fit = useMemo(() => {
    const box = new Box3().setFromObject(model);
    const h = box.max.y - box.min.y || 1;
    const s = 1.8 / h;
    return { s, x: -((box.min.x + box.max.x) / 2) * s, y: -box.min.y * s, z: -((box.min.z + box.max.z) / 2) * s };
  }, [model]);
  return (
    <group rotation={[0, turn, 0]}>
      <group scale={fit.s} position={[fit.x, fit.y, fit.z]}>
        <primitive object={model} />
      </group>
    </group>
  );
}

function RiggedModel({ def, mood, turn }: { def: RiggedDef; mood: HostMood; turn: number }) {
  const body = useMoodMotion(mood, def.walking ?? false);
  const { scene, animations } = useGLTF(def.url);
  // Skinned meshes need a skeleton-aware clone so several copies (picker, hero, TV) can animate on their own.
  const model = useMemo(() => clone(scene), [scene]);
  const root = useRef<Group>(null);
  const { actions, mixer } = useAnimations(animations, root);

  // Scale to 1.8 units tall, feet on the floor, centred. Measured in the idle pose (the bind
  // pose of these exports lies along another axis); the fit goes on a wrapper group.
  const fit = useRef<Group>(null);
  useLayoutEffect(() => {
    const g = fit.current;
    const idle = actions[def.idle];
    if (!g || !idle) return;
    idle.play();
    mixer.update(0);
    g.scale.setScalar(1);
    g.position.set(0, 0, 0);
    g.updateWorldMatrix(true, true);
    // Bounds from the skeleton: the skinned meshes of these exports report unusable boxes.
    const box = new Box3();
    const p = new Vector3();
    model.traverse((o) => {
      if ((o as Bone).isBone) box.expandByPoint(o.getWorldPosition(p));
    });
    if (box.isEmpty()) return;
    // Bones usually stop at the base of the skull and the ankles: add a little for hair and shoes.
    const h = (box.max.y - box.min.y) * (def.headroom ?? 1.12) || 1;
    const s = 1.8 / h;
    g.scale.setScalar(s);
    g.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s + 0.04, -((box.min.z + box.max.z) / 2) * s);
  }, [model, actions, mixer, def]);

  // Keyed on the clip, not the mood: moods sharing a clip keep it playing without a restart.
  const clip = def.clips[mood];
  const once = def.oneShot.includes(mood);
  useEffect(() => {
    const action = actions[clip] ?? actions[def.idle];
    if (!action) return;
    action.reset();
    action.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = false;
    action.fadeIn(0.5).play();
    // A one-shot reaction (surprise) settles back into the idle loop.
    const back = () => {
      const idle = actions[def.idle];
      if (idle && idle !== action) {
        action.fadeOut(0.3);
        idle.reset().fadeIn(0.3).play();
      }
    };
    if (once) mixer.addEventListener("finished", back);
    return () => {
      mixer.removeEventListener("finished", back);
      action.fadeOut(0.5);
      if (actions[def.idle] !== action) actions[def.idle]?.fadeOut(0.5);
    };
  }, [clip, once, actions, mixer, def]);

  return (
    <group rotation={[0, turn, 0]}>
      <group ref={body}>
        <group ref={fit}>
          <group ref={root}>
            <primitive object={model} />
          </group>
        </group>
      </group>
    </group>
  );
}

/**
 * A 3D presenter in a transparent canvas. "full" shows the whole figure (TV), "bust" the head
 * and shoulders (picker cards). `turn` rotates the figure (radians; negative = towards the left).
 */
export default function Presenter3D({ who, mood, framing = "full", turn = -0.35, headLook }: { who: PresenterId; mood: HostMood; framing?: Framing; turn?: number; headLook?: PresenterLook }) {
  const cam = framing === "bust" ? { position: [0, 1.5, 1.35] as [number, number, number], fov: 30, target: 1.45 } : { position: [0, 1.05, 4.4] as [number, number, number], fov: 28, target: 0.92 };
  return (
    <Canvas
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true }}
      camera={{ position: cam.position, fov: cam.fov }}
      onCreated={({ camera }) => camera.lookAt(0, cam.target, 0)}
      style={{ width: "100%", height: "100%" }}
    >
      <hemisphereLight args={["#fff3f8", "#2b1257", 1.4]} />
      <directionalLight position={[1.5, 3, 4]} intensity={2.2} />
      {/* neon rim lights: pink from the left, cyan from the right */}
      <pointLight position={[-2, 1.6, 0.5]} color="#ff4fa3" intensity={3} />
      <pointLight position={[2, 1.4, -0.5]} color="#39e6ff" intensity={3} />
      <Suspense fallback={null}>
        <Model who={who} mood={mood} turn={turn} headLook={headLook} />
      </Suspense>
    </Canvas>
  );
}

for (const def of Object.values(MODEL)) useGLTF.preload(def.url);
