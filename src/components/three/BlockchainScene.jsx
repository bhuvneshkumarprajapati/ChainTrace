import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Line, OrbitControls } from "@react-three/drei";
import { useEffect, useRef } from "react";
import { useInView } from "framer-motion";

function Node({ position, size = 0.12 }) {
  return (
    <Float
      speed={1.5}
      rotationIntensity={0.2}
      floatIntensity={0.5}
    >
      <mesh position={position}>
        <sphereGeometry args={[size, 32, 32]} />

        <meshStandardMaterial
          color="#36e6ad"
          emissive="#36e6ad"
          emissiveIntensity={2}
        />
      </mesh>
    </Float>
  );
}

/* MOVING DATA PARTICLE */
function DataParticle({ start, end, delay = 0 }) {
  const ref = useRef();
  const progress = useRef(delay);

  useFrame((_, delta) => {
    if (!ref.current) return;

    progress.current += delta * packetSpeed;

    if (progress.current > 1) {
      progress.current = 0;
    }

    const t = progress.current;

    ref.current.position.x =
      start[0] + (end[0] - start[0]) * t;

    ref.current.position.y =
      start[1] + (end[1] - start[1]) * t;

    ref.current.position.z =
      start[2] + (end[2] - start[2]) * t;
  });

  return (
    <mesh ref={ref}>
      <sphereGeometry args={[0.045, 16, 16]} />

      <meshStandardMaterial
        color="#ffffff"
        emissive="#36e6ad"
        emissiveIntensity={5}
      />
    </mesh>
  );
}

const nodes = [
  [-1.6, 0.8, 0],
  [0, 1.5, 0],
  [1.6, 0.8, 0],

  [-1.6, -0.8, 0],
  [0, -1.5, 0],
  [1.6, -0.8, 0],

  [0, 0, 0.2],
];

const edges = [
  [0, 1], [1, 2],
  [0, 6], [1, 6], [2, 6],
  [3, 6], [4, 6], [5, 6],
  [3, 4], [4, 5],
];
const connections = edges.map(([a, b]) => [nodes[a], nodes[b]]);

// Match the original camera, orbit and packet timing even without WebGL.
const distance = 6;
const fov = 45;
const orbitSpeed = 0.5;
const packetSpeed = 0.45;
const packetOffset = 0.12;

export function CircleNetwork({ paused = false }) {
  const svg = useRef(null);
  const visible = useInView(svg);
  const elapsed = useRef(0);

  useEffect(() => {
    const lines = svg.current.querySelectorAll("line");
    const dots = svg.current.querySelectorAll(".network-node");
    const packets = svg.current.querySelectorAll(".network-packet");
    const focalLength = 215 / Math.tan(fov * Math.PI / 360);
    let frame;
    let last = performance.now();

    function draw(now) {
      const moving = !paused && visible;
      if (moving) elapsed.current += (now - last) / 1000;
      last = now;
      const time = elapsed.current;
      const angle = time * orbitSpeed * Math.PI / 30;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const points = nodes.map(([x, y, z], i) => {
        const scale = focalLength / (distance + x * sin - z * cos);
        const px = (x * cos + z * sin) * scale;
        const py = -y * scale;
        dots[i].setAttribute("cx", px);
        dots[i].setAttribute("cy", py);
        dots[i].setAttribute("r", scale * (i === 6 ? 0.2 : 0.12));
        return [px, py];
      });
      edges.forEach(([a, b], i) => {
        const [x1, y1] = points[a];
        const [x2, y2] = points[b];
        const t = (time * packetSpeed + i * packetOffset) % 1;
        lines[i].setAttribute("x1", x1);
        lines[i].setAttribute("y1", y1);
        lines[i].setAttribute("x2", x2);
        lines[i].setAttribute("y2", y2);
        packets[i].setAttribute("cx", x1 + (x2 - x1) * t);
        packets[i].setAttribute("cy", y1 + (y2 - y1) * t);
      });
      if (moving) frame = requestAnimationFrame(draw);
    }
    draw(last);
    return () => cancelAnimationFrame(frame);
  }, [paused, visible]);

  return (
    <svg ref={svg} viewBox="-215 -215 430 430" aria-hidden="true"
      className="h-full w-full" data-circle-network="">
      <g stroke="#36e6ad" strokeOpacity=".35">
        {edges.map((_, i) => <line key={i} />)}
      </g>
      {edges.map((_, i) => <circle key={i} className="network-packet" r="3.9" fill="#edfff8" />)}
      {nodes.map((_, i) => <circle key={i} className="network-node" fill="#c6f5e6" />)}
    </svg>
  );
}

function Network() {
  return (
    <group>

      {/* CONNECTION LINES */}
      {connections.map(([start, end], index) => (
        <Line
          key={index}
          points={[start, end]}
          color="#36e6ad"
          lineWidth={1}
          transparent
          opacity={0.35}
        />
      ))}

      {/* DATA FLOW */}
      {connections.map(([start, end], index) => (
        <DataParticle
          key={`particle-${index}`}
          start={start}
          end={end}
          delay={index * packetOffset}
        />
      ))}

      {/* NODES */}
      {nodes.map((position, index) => (
        <Node
          key={index}
          position={position}
          size={index === 6 ? 0.2 : 0.12}
        />
      ))}

    </group>
  );
}

function BlockchainScene() {
  return (
    <div className="h-full w-full">
      <Canvas
        camera={{
          position: [0, 0, distance],
          fov,
        }}
      >

        {/* LIGHT */}
        <ambientLight intensity={0.4} />

        <pointLight
          position={[0, 2, 3]}
          intensity={10}
          color="#36e6ad"
        />

        {/* NETWORK */}
        <Network />

        {/* CAMERA */}
        <OrbitControls
          enableZoom={false}
          enablePan={false}
          autoRotate
          autoRotateSpeed={orbitSpeed}
        />

      </Canvas>
    </div>
  );
}

export default BlockchainScene;