import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Html } from "@react-three/drei";
import * as THREE from "three";

const metal = new THREE.MeshStandardMaterial({ color: "#586573", metalness: 0.78, roughness: 0.3 });
const darkMetal = new THREE.MeshStandardMaterial({ color: "#25313c", metalness: 0.72, roughness: 0.34 });
const brass = new THREE.MeshStandardMaterial({ color: "#a58a58", metalness: 0.72, roughness: 0.33 });
const rejectionTrackPoints = [[2.3, 0.11, 2.65], [3.6, 0.11, 2.65], [5.2, 0.11, 2.8], [6.6, 0.11, 3.5], [7.5, 0.11, 3.8]];
const rejectionCurve = new THREE.CatmullRomCurve3(rejectionTrackPoints.map((point) => new THREE.Vector3(...point)));

function Track({ z, sleeperOffset = 0 }) {
  const sleepers = useRef([]);
  useFrame(({ clock }) => {
    const drift = (clock.elapsedTime * 1.3 + sleeperOffset) % 0.82;
    sleepers.current.forEach((sleeper, index) => {
      if (sleeper) sleeper.position.x = -9 + index * 0.82 + drift;
    });
  });

  return (
    <group position={[0, 0, z]}>
      <mesh position={[0, -0.1, 0]} receiveShadow>
        <boxGeometry args={[20, 0.12, 1.6]} />
        <meshStandardMaterial color="#52544f" roughness={0.95} />
      </mesh>
      {[-0.38, 0.38].map((railZ) => (
        <mesh key={railZ} position={[0, 0.1, railZ]} castShadow receiveShadow>
          <boxGeometry args={[20, 0.12, 0.095]} />
          <primitive object={metal} attach="material" />
        </mesh>
      ))}
      {Array.from({ length: 24 }, (_, index) => (
        <mesh
          key={index}
          ref={(node) => { sleepers.current[index] = node; }}
          position={[-9 + index * 0.82, -0.015, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[0.18, 0.1, 1.3]} />
          <meshStandardMaterial color="#554c40" roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}

function Wheel({ position, spin }) {
  const ref = useRef();
  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.x += delta * 3.8 * spin;
  });
  return (
    <mesh ref={ref} position={position} rotation={[0, 0, Math.PI / 2]} castShadow>
      <cylinderGeometry args={[0.31, 0.31, 0.19, 20]} />
      <primitive object={darkMetal} attach="material" />
      <mesh position={[0, 0.105, 0]}>
        <cylinderGeometry args={[0.105, 0.105, 0.04, 12]} />
        <primitive object={brass} attach="material" />
      </mesh>
    </mesh>
  );
}

function Engine({ version, speed = 1 }) {
  const wheelSet = [[-0.95, 0.38, -0.39], [-0.95, 0.38, 0.39], [0.3, 0.38, -0.39], [0.3, 0.38, 0.39]];
  return (
    <group position={[-1.4, 0, 0]}>
      <mesh position={[-0.16, 0.78, 0]} castShadow>
        <boxGeometry args={[2.7, 0.4, 0.9]} />
        <primitive object={darkMetal} attach="material" />
      </mesh>
      <mesh position={[-0.8, 1.2, 0]} castShadow>
        <boxGeometry args={[1.05, 0.95, 0.84]} />
        <meshStandardMaterial color="#46586a" metalness={0.7} roughness={0.32} />
      </mesh>
      <mesh position={[0.22, 1.16, 0]} castShadow>
        <cylinderGeometry args={[0.34, 0.38, 1.55, 24, 1, false]} />
        <meshStandardMaterial color="#3c4c5a" metalness={0.78} roughness={0.28} />
      </mesh>
      <mesh position={[1.02, 0.93, 0]} castShadow>
        <boxGeometry args={[0.55, 0.32, 0.92]} />
        <primitive object={metal} attach="material" />
      </mesh>
      <mesh position={[0.7, 1.53, 0]}>
        <cylinderGeometry args={[0.12, 0.16, 0.35, 16]} />
        <primitive object={darkMetal} attach="material" />
      </mesh>
      <mesh position={[-0.8, 1.33, 0.43]}>
        <boxGeometry args={[0.57, 0.44, 0.025]} />
        <meshStandardMaterial color="#9bafba" metalness={0.55} roughness={0.22} />
      </mesh>
      {wheelSet.map((position, index) => <Wheel key={index} position={position} spin={speed} />)}
      <Html position={[-0.17, 1.78, 0]} center distanceFactor={9} style={{ pointerEvents: "none" }}>
        <div className="train-3d-label"><strong>main</strong><span>v{version ?? "—"}</span></div>
      </Html>
    </group>
  );
}

function Coach({ change, position }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.72, 0]} castShadow>
        <boxGeometry args={[1.72, 0.62, 0.78]} />
        <meshStandardMaterial color="#727a7c" metalness={0.62} roughness={0.38} />
      </mesh>
      <mesh position={[0, 1.08, 0]} castShadow>
        <boxGeometry args={[1.56, 0.08, 0.69]} />
        <primitive object={darkMetal} attach="material" />
      </mesh>
      {[-0.54, 0.54].flatMap((x) => [-0.36, 0.36].map((z) =>
        <Wheel key={`${x}-${z}`} position={[x, 0.32, z]} spin={0.22} />))}
      <Html position={[0, 1.45, 0]} center distanceFactor={8} style={{ pointerEvents: "none" }}>
        <div className="train-3d-label coach-label">{change.title}</div>
      </Html>
    </group>
  );
}

function CouplingCoach({ change, start, target, enabled }) {
  const group = useRef();
  const [beganAt, setBeganAt] = useState(null);
  useEffect(() => {
    if (enabled) setBeganAt(performance.now());
    else setBeganAt(null);
  }, [change.id, enabled]);
  useFrame(() => {
    if (!group.current) return;
    if (!enabled || beganAt == null) {
      group.current.position.set(...start);
      return;
    }
    const progress = Math.min(1, (performance.now() - beganAt) / 1100);
    const eased = 1 - (1 - progress) ** 3;
    group.current.position.set(
      THREE.MathUtils.lerp(start[0], target[0], eased),
      THREE.MathUtils.lerp(start[1], target[1], eased) + (1 - progress) * 0.055 * Math.sin(progress * Math.PI * 3),
      THREE.MathUtils.lerp(start[2], target[2], eased),
    );
  });
  return <group ref={group}><Coach change={change} position={[0, 0, 0]} /></group>;
}

function RejectedCoach({ change, phase, onResubmit, isOwner }) {
  const group = useRef();
  const dust = useRef([]);
  const startedAt = useRef(null);
  const moving = phase === "outcome" && change.status === "rejected";
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    startedAt.current = moving ? performance.now() : null;
    setLanded(false);
    if (!moving) return undefined;
    const timer = window.setTimeout(() => setLanded(true), 1150);
    return () => window.clearTimeout(timer);
  }, [change.id, moving]);

  useFrame(() => {
    if (!group.current) return;
    if (!moving || startedAt.current == null) {
      group.current.position.set(2.3, 0, 2.65);
      group.current.rotation.set(0, 0, 0);
    } else {
      const progress = Math.min(1, (performance.now() - startedAt.current) / 1150);
      const eased = 1 - (1 - progress) ** 2;
      const point = rejectionCurve.getPointAt(eased);
      const tangent = rejectionCurve.getTangentAt(eased);
      group.current.position.set(point.x, progress > 0.82 ? -0.07 : 0, point.z);
      group.current.rotation.set(
        progress > 0.82 ? (progress - 0.82) * 3.3 : progress * 0.12,
        -Math.atan2(tangent.z, tangent.x),
        progress > 0.82 ? (progress - 0.82) * 2.5 : 0,
      );
    }

    const landed = moving && startedAt.current != null && performance.now() - startedAt.current > 900;
    dust.current.forEach((particle, index) => {
      if (!particle) return;
      particle.visible = landed;
      if (landed) {
        const age = Math.min(1, (performance.now() - startedAt.current - 900) / 700);
        particle.position.set(6.75 + Math.sin(index * 2.1) * (0.24 + age * 0.24), 0.08 + age * (0.2 + index * 0.025), 3.5 + Math.cos(index * 1.7) * 0.22);
        particle.scale.setScalar(0.35 + age * 0.65);
        particle.material.opacity = (1 - age) * 0.22;
      }
    });
  });

  return (
    <>
      <group ref={group}>
        <Coach change={change} position={[0, 0, 0]} />
      </group>
      {Array.from({ length: 4 }, (_, index) => (
        <mesh
          key={index}
          ref={(node) => { dust.current[index] = node; }}
          visible={false}
        >
          <sphereGeometry args={[0.13, 8, 6]} />
          <meshStandardMaterial color="#9b9182" transparent opacity={0.2} depthWrite={false} />
        </mesh>
      ))}
      {landed && (
        <Html position={[6.7, 2.05, 3.65]} center distanceFactor={8} style={{ pointerEvents: "auto" }}>
          <div className="rejection-3d-card">
            <strong>{change.rejectionReason || "Validation failed"}</strong>
            {isOwner && <button type="button" onClick={() => onResubmit(change)}>Edit and resubmit</button>}
          </div>
        </Html>
      )}
    </>
  );
}

function OverflowMarker({ count, position }) {
  if (!count) return null;
  return (
    <Html position={position} center distanceFactor={9} style={{ pointerEvents: "none" }}>
      <div className="train-3d-label coach-overflow">+{count}</div>
    </Html>
  );
}

function CurvedTrack({ points, color = "#69736f" }) {
  const track = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    const railGeometries = [-0.38, 0.38].map((offset) => {
      const railPoints = curve.getPoints(32).map((point, index, all) => {
        const tangent = curve.getTangentAt(index / (all.length - 1));
        return point.add(new THREE.Vector3(-tangent.z, 0, tangent.x).multiplyScalar(offset));
      });
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPoints), 32, 0.055, 8, false);
    });
    const ties = Array.from({ length: 13 }, (_, index) => {
      const t = index / 12;
      const point = curve.getPointAt(t);
      const tangent = curve.getTangentAt(t);
      return { position: [point.x, 0, point.z], rotation: Math.atan2(tangent.x, tangent.z) };
    });
    return { railGeometries, ties };
  }, [points]);

  return (
    <group>
      {track.railGeometries.map((geometry, index) => (
        <mesh key={index} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color={color} metalness={0.75} roughness={0.32} />
        </mesh>
      ))}
      {track.ties.map((tie, index) => (
        <mesh key={index} position={tie.position} rotation={[0, tie.rotation, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.18, 0.1, 1.25]} />
          <meshStandardMaterial color="#554c40" roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}

function Signal({ active, phase, changes }) {
  const validating = changes.some((change) => change.status === "checking");
  const outcome = active && phase === "outcome" ? active.status : null;
  const color = outcome === "merged" ? "#4eaa72" : outcome === "rejected" ? "#c84e47" : active || validating ? "#d59a32" : "#6a7375";
  const switched = active?.status === "rejected" && phase === "outcome";
  return (
    <group position={[4, 0, 1.25]}>
      <mesh position={[0, 0.72, 0]} castShadow>
        <boxGeometry args={[0.1, 1.44, 0.1]} />
        <primitive object={darkMetal} attach="material" />
      </mesh>
      <mesh position={[0, 1.53, 0]} castShadow>
        <boxGeometry args={[0.38, 0.56, 0.2]} />
        <primitive object={darkMetal} attach="material" />
      </mesh>
      <mesh position={[0, 1.54, 0.12]}>
        <circleGeometry args={[0.12, 20]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.75} />
      </mesh>
      <Html position={[0, 2.05, 0]} center distanceFactor={10} style={{ pointerEvents: "none" }}>
        <div className="signal-3d-label">{outcome ? outcome : active || validating ? "VALIDATING" : "STANDBY"}</div>
      </Html>
      <mesh position={[0.18, 0.16, 1.1]} rotation={[0, 0, switched ? -0.23 : 0]} castShadow>
        <boxGeometry args={[1.3, 0.06, 0.08]} />
        <primitive object={brass} attach="material" />
      </mesh>
    </group>
  );
}

function Scene({ changes, queued, active, phase, mainVersion, user, onResubmit }) {
  const waiting = queued.filter((change) => change.status === "queued");
  const validating = changes.filter((change) => change.status === "checking");
  const merged = [...changes]
    .filter((change) => change.status === "merged")
    .sort((a, b) => new Date(b.updatedAt ?? b.createdAt ?? 0).getTime() - new Date(a.updatedAt ?? a.createdAt ?? 0).getTime());
  const mainCoaches = merged.slice(0, 4);
  const activeRank = active?.status === "merged" ? merged.findIndex((change) => String(change.id) === String(active.id)) : -1;
  const joinTarget = [2.8 + Math.max(0, activeRank) * 1.95, 0, 0];

  return (
    <>
      <color attach="background" args={["#dce2e5"]} />
      <fog attach="fog" args={["#dce2e5", 18, 38]} />
      <ambientLight intensity={0.62} />
      <hemisphereLight args={["#e8edf0", "#59605d", 0.72]} />
      <directionalLight position={[-5, 10, 7]} intensity={2.1} castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.23, 0]} receiveShadow>
        <planeGeometry args={[200, 100]} />
        <meshStandardMaterial color="#727a77" roughness={0.95} />
      </mesh>
      <Track z={0} />
      <Track z={2.65} sleeperOffset={0.28} />
      <CurvedTrack points={rejectionTrackPoints} color="#747a75" />
      <mesh position={[6.1, -0.13, 3.4]} receiveShadow>
        <boxGeometry args={[6.4, 0.08, 2.4]} />
        <meshStandardMaterial color="#4f514d" roughness={0.98} />
      </mesh>
      <Engine version={mainVersion} />
      {mainCoaches.map((change, index) => String(change.id) !== String(active?.id) && (
        <Coach key={change.id} change={change} position={[2.8 + index * 1.95, 0, 0]} />
      ))}
      <OverflowMarker count={Math.max(0, merged.length - 4)} position={[10.3, 1.35, 0]} />
      {waiting.map((change, index) => <Coach key={change.id} change={change} position={[2 - index * 2.05, 0, 2.65]} />)}
      {validating.map((change, index) => <Coach key={change.id} change={change} position={[2.3 - index * 1.8, 0, 2.65]} />)}
      {active && (active.status === "merged"
        ? <CouplingCoach change={active} start={[2.3, 0, 2.65]} target={joinTarget} enabled={phase === "outcome"} />
        : <RejectedCoach
            change={active}
            phase={phase}
            onResubmit={onResubmit}
            isOwner={user?.id != null && String(active.owner) === String(user.id)}
          />)}
      <Signal active={active} phase={phase} changes={changes} />
      <mesh position={[4, 0.03, 2.65]} receiveShadow>
        <boxGeometry args={[3.5, 0.05, 1.75]} />
        <meshStandardMaterial color="#8b8a7e" roughness={0.88} />
      </mesh>
      <ContactShadows position={[0, -0.19, 0]} opacity={0.24} scale={22} blur={2.2} far={5} />
    </>
  );
}

export default function QueueTrain3D({ changes, queued, active, phase, mainVersion, user, onResubmit, fallback, onFailure }) {
  const host = useRef();
  const handleFailure = useCallback(() => onFailure(), [onFailure]);
  useEffect(() => {
    const canvas = host.current?.querySelector("canvas");
    if (!canvas) return undefined;
    const lost = (event) => {
      event.preventDefault();
      handleFailure();
    };
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [handleFailure]);

  return (
    <div className="queue-train-3d" ref={host}>
      <Canvas
        shadows
        dpr={[1, 1.5]}
        camera={{ position: [9.5, 8.2, 12.5], fov: 36, near: 0.1, far: 80 }}
        gl={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
        fallback={fallback}
        onCreated={({ camera, gl }) => {
          camera.lookAt(0, 0.45, 1.1);
          gl.setClearColor("#dce2e5");
        }}
      >
        <Scene changes={changes} queued={queued} active={active} phase={phase} mainVersion={mainVersion} user={user} onResubmit={onResubmit} />
      </Canvas>
    </div>
  );
}
