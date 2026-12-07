import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useInView } from "framer-motion";
import { Factory, Database, ShieldCheck, Truck, ScanLine } from "lucide-react";
import "./workflow.css";
import { journeyProgress, journeyStage } from "../lib/journeyProgress";
const JourneyScene = lazy(() => import("../components/three/JourneyScene"));

const steps = [
  {
    number: "01",
    title: "Manufacture",
    description:
      "The manufacturer creates a product and registers its unique identity in ChainTrace.",
    icon: Factory,
  },
  {
    number: "02",
    title: "Register Product",
    description:
      "Product details are stored securely and linked with a unique verification record.",
    icon: Database,
  },
  {
    number: "03",
    title: "Blockchain Proof",
    description:
      "A cryptographic proof is recorded on the blockchain to make the product history tamper-resistant.",
    icon: ShieldCheck,
  },
  {
    number: "04",
    title: "Supply Chain",
    description:
      "Every authorized handoff creates a transparent event in the product journey.",
    icon: Truck,
  },
  {
    number: "05",
    title: "Verify Product",
    description:
      "Customers can scan or enter the product ID to verify authenticity and view its history.",
    icon: ScanLine,
  },
];

const artwork = ["manufacture", "register", "proof", "supply", "verify"];

function WorkflowCard({ step, index, reduced }) {
  const Icon = step.icon;
  const artRef = useRef(null);
  const inView = useInView(artRef, { amount: 0.35, once: false });
  return (
    <motion.article
      className="ct-workflow-card"
      initial={reduced ? false : { opacity: 0, y: 18 }}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: .48 }}
    >
      <div ref={artRef} className={`ct-workflow-art ct-workflow-art-${index}`}>
        <div className={`ct-workflow-art-motion ${inView && !reduced ? "ct-workflow-playing" : ""}`}>
          <img src={`/workflow/${artwork[index]}.svg`} width="640" height="340" loading="lazy" decoding="async" alt="" />
          <span className="ct-workflow-beam" aria-hidden="true"/>
        </div>
        <span className="ct-workflow-art-label" aria-hidden="true">ILLUSTRATIVE WORKFLOW</span>
      </div>
      <div className="ct-workflow-copy">
        <div className="ct-workflow-number">{step.number}<span/></div>
        <div className="ct-workflow-icon"><Icon size={22} strokeWidth={1.5} aria-hidden="true"/></div>
        <h3>{step.title}</h3>
        <p>{step.description}</p>
      </div>
    </motion.article>
  );
}

class JourneyBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function JourneyCards({ reduced }) {
  return <div className="ct-workflow-list">{steps.map((step,index) => <WorkflowCard key={step.number} step={step} index={index} reduced={reduced}/>)}</div>;
}

function CinematicJourney() {
  const track = useRef(null);
  const frame = useRef(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let pending = 0;
    function measure() {
      pending = 0;
      if (!track.current || !frame.current) return;
      const box = track.current.getBoundingClientRect();
      const stickyTop = parseFloat(getComputedStyle(frame.current).top) || 0;
      const p = journeyProgress(box.top, box.height, frame.current.offsetHeight, stickyTop);
      setProgress(old => Math.abs(old - p) < .001 ? old : p);
    }
    function schedule() {
      if (!pending) pending = requestAnimationFrame(measure);
    }
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (pending) cancelAnimationFrame(pending);
    };
  }, []);
  const index = journeyStage(progress, steps.length);
  const step = steps[index];
  const Icon = step.icon;
  if (failed) return <JourneyCards reduced={false}/>;
  return (
    <div className="ct-cinematic-track" ref={track}>
      <div className="ct-cinematic-frame" ref={frame}>
        <div className="ct-cinematic-canvas" aria-hidden="true">
          <Suspense fallback={<img className="ct-cinematic-loading" src={`/workflow/${artwork[index]}.svg`} alt=""/>}>
            <JourneyScene progress={progress} onUnavailable={() => setFailed(true)}/>
          </Suspense>
        </div>
        <div className="ct-cinematic-top"><span>● LIVE 3D MODEL</span><span>ILLUSTRATIVE PRODUCT JOURNEY</span></div>
        <motion.div className={`ct-cinematic-panel ${index % 2 ? "ct-cinematic-right" : ""}`} key={step.number}
          initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .28 }}>
          <div className="ct-workflow-number">STAGE {step.number} / 05 <span/></div>
          <div className="ct-workflow-icon"><Icon size={22} aria-hidden="true"/></div>
          <h3>{step.title}</h3><p>{step.description}</p>
          <div className="ct-cinematic-detail">{["01 / Production line", "02 / Digital identity", "03 / Tamper-resistant record", "04 / Authorized handoffs", "05 / Authenticity lookup"][index]}</div>
        </motion.div>
        <div className="ct-cinematic-bottom">
          <div className="ct-cinematic-progress" aria-hidden="true">{steps.map((item,i) => <span key={item.number} className={i <= index ? "ct-cinematic-done" : ""}/>)}</div>
          <span>SCROLL TO EXPLORE · {step.number}/05</span>
        </div>
        <ol className="ct-cinematic-sr">{steps.map(item => <li key={item.number}>{item.title}: {item.description}</li>)}</ol>
      </div>
    </div>
  );
}

function HowItWorks() {
  const reduced = useReducedMotion();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1000px)");
    const sync = () => setWide(query.matches);
    const frameId = requestAnimationFrame(sync);
    query.addEventListener("change", sync);
    return () => { cancelAnimationFrame(frameId); query.removeEventListener("change", sync); };
  }, []);
  return (
    <section id="journey" className="ct-workflow relative border-t border-white/10 px-6 py-24">
      <div className="relative mx-auto max-w-7xl">
        <div className="ct-workflow-header">
          <div>
            <div className="mb-5 text-xs font-semibold uppercase tracking-[.28em] text-[#36e6ad]">● Product journey</div>
            <h2 className="text-5xl font-medium leading-[.95] tracking-[-.045em] md:text-7xl">From factory<br/><span className="text-[#36e6ad]">to verification.</span></h2>
            <p className="mt-7 max-w-xl text-sm leading-6 text-white/70">ChainTrace connects every stage of the product journey into one transparent and verifiable record.</p>
          </div>
        </div>
        {wide && reduced === false ? <JourneyBoundary fallback={<JourneyCards reduced={false}/>}><CinematicJourney/></JourneyBoundary> : <JourneyCards reduced={reduced}/>}
      </div>
    </section>
  );
}
export default HowItWorks;
