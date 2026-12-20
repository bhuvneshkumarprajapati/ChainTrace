import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useInView } from "framer-motion";
import { ArrowRight, ArrowUpRight, Factory, Database, ShieldCheck, Truck, ScanLine } from "lucide-react";
import SceneBoundary from "../components/three/SceneBoundary";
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

// One native control covers the card and its illustration. Only an explicit
// activation of the last stage opens the verification page.
function StageAction({ index, onAdvance, actionRef }) {
  const next = steps[index + 1];
  if (!next) {
    return <a className="ct-stage-action" ref={actionRef} href="/verify" aria-label="Verify now, open product verification" />;
  }
  return (
    <button
      className="ct-stage-action"
      type="button"
      ref={actionRef}
      aria-label={`Next stage, ${next.title}`}
      onClick={() => onAdvance(index + 1)}
    />
  );
}

function StageHint({ index }) {
  const last = index === steps.length - 1;
  const Arrow = last ? ArrowUpRight : ArrowRight;
  return (
    <span className="ct-stage-hint" aria-hidden="true">
      {last ? "Verify now" : "Next stage"} <Arrow size={16} />
    </span>
  );
}

function WorkflowCard({ step, index, reduced, onAdvance, actionRef }) {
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
      <StageAction index={index} onAdvance={onAdvance} actionRef={actionRef} />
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
        <StageHint index={index} />
      </div>
    </motion.article>
  );
}

function JourneyCards({ reduced }) {
  const actions = useRef([]);
  function advance(index) {
    const target = actions.current[index];
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
  }
  return (
    <div className="ct-workflow-list">
      {steps.map((step, index) => (
        <WorkflowCard
          key={step.number}
          step={step}
          index={index}
          reduced={reduced}
          onAdvance={advance}
          actionRef={element => { actions.current[index] = element; }}
        />
      ))}
    </div>
  );
}

function trackMetrics(track, frame) {
  const { top, height } = track.getBoundingClientRect();
  const stickyTop = parseFloat(getComputedStyle(frame).top) || 0;
  return { top, height, stickyTop, frameHeight: frame.offsetHeight };
}

function CinematicJourney() {
  const track = useRef(null);
  const frame = useRef(null);
  // The last stage swaps the next button for a link. Carry keyboard focus
  // across the swap only if the user was already on that control.
  const keepFocus = useRef(false);
  const attachAction = useCallback(element => {
    if (!element) return;
    if (keepFocus.current) element.focus({ preventScroll: true });
    return () => { keepFocus.current = document.activeElement === element; };
  }, []);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let pending = 0;
    function measure() {
      pending = 0;
      if (!track.current || !frame.current) return;
      const { top, height, frameHeight, stickyTop } = trackMetrics(track.current, frame.current);
      const p = journeyProgress(top, height, frameHeight, stickyTop);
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
  // Move the real scroll position so the camera, the panel and manual
  // scrolling all use the same source of truth, even after a resize.
  function goToStage(target) {
    const { top, height, frameHeight, stickyTop } = trackMetrics(track.current, frame.current);
    const start = window.scrollY + top - stickyTop;
    const distance = (height - frameHeight) * target / (steps.length - 1);
    window.scrollTo({ top: start + distance, behavior: "smooth" });
  }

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
        <StageAction index={index} onAdvance={goToStage} actionRef={attachAction} />
        <motion.div className={`ct-cinematic-panel ${index % 2 ? "ct-cinematic-right" : ""}`} key={step.number}
          initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .28 }}>
          <div className="ct-workflow-number">STAGE {step.number} / 05 <span/></div>
          <div className="ct-workflow-icon"><Icon size={22} aria-hidden="true"/></div>
          <h3>{step.title}</h3><p>{step.description}</p>
          <div className="ct-cinematic-detail">
            <span>{["Production line", "Digital identity", "Tamper-resistant record", "Authorized handoffs", "Authenticity lookup"][index]}</span>
            <StageHint index={index} />
          </div>
        </motion.div>
        <div className="ct-cinematic-bottom">
          <div className="ct-cinematic-progress" role="group" aria-label="Jump to a stage">
            {steps.map((item, i) => (
              <button
                key={item.number}
                type="button"
                title={item.title}
                aria-label={`Stage ${i + 1}, ${item.title}`}
                aria-current={i === index ? "step" : undefined}
                className={i <= index ? "ct-cinematic-done" : ""}
                onClick={() => goToStage(i)}
              />
            ))}
          </div>
          <span>SCROLL OR CLICK · {step.number}/05</span>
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
        {wide && reduced === false ? <SceneBoundary fallback={<JourneyCards reduced={false}/>}><CinematicJourney/></SceneBoundary> : <JourneyCards reduced={reduced}/>}
      </div>
    </section>
  );
}
export default HowItWorks;
