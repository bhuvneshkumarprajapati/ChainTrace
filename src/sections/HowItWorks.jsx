import { useRef, useState, useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Factory, Database, ShieldCheck, Truck, ScanLine } from "lucide-react";
import "./workflow.css";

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
const notes = [261.63, 329.63, 392, 440, 523.25];

function WorkflowCard({ step, index, reduced, play }) {
  const Icon = step.icon;
  const [replay, setReplay] = useState(0);
  return (
    <motion.article
      className="ct-workflow-card"
      initial={reduced ? false : { opacity: 0, y: 18 }}
      whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.18 }}
      transition={{ duration: .48 }}
    >
      <div className={`ct-workflow-art ct-workflow-art-${index}`}>
        <motion.div key={replay} className="ct-workflow-art-motion"
          initial={false}
          whileInView={reduced ? undefined : { scale: [1, 1.035, 1], opacity: [1, .94, 1] }}
          viewport={{ once: true, amount: .3 }}
          transition={{ duration: 2.8 }}
        >
          <img src={`/workflow/${artwork[index]}.svg`} width="640" height="340" loading="lazy" decoding="async" alt="" />
          <span className={reduced ? "ct-workflow-beam ct-workflow-still" : "ct-workflow-beam"} aria-hidden="true"/>
        </motion.div>
        <span className="ct-workflow-art-label" aria-hidden="true">ILLUSTRATIVE WORKFLOW</span>
      </div>
      <div className="ct-workflow-copy">
        <div className="ct-workflow-number">{step.number}<span/></div>
        <div className="ct-workflow-icon"><Icon size={22} strokeWidth={1.5} aria-hidden="true"/></div>
        <h3>{step.title}</h3>
        <p>{step.description}</p>
        <button type="button" className="ct-workflow-play" onClick={() => { setReplay(n => n + 1); play(index); }}>▶ Play illustration</button>
      </div>
    </motion.article>
  );
}

function HowItWorks() {
  const reduced = useReducedMotion();
  const [sound, setSound] = useState(false);
  const [audioMessage, setAudioMessage] = useState("");
  const audioRef = useRef(null);
  const activeRef = useRef([]);
  useEffect(() => () => {
    for (const oscillator of activeRef.current) { try { oscillator.stop(); } catch { /* already stopped */ } }
    if (audioRef.current) void audioRef.current.close().catch(() => {});
  }, []);
  async function play(index, enabled = sound) {
    if (!enabled) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) { setAudioMessage("Sound is unavailable in this browser."); return; }
    try {
      const context = audioRef.current || new Audio();
      audioRef.current = context;
      await context.resume();
      if (audioRef.current !== context || context.state !== "running") return;
      const t = context.currentTime;
      for (const [offset, frequency] of [[0, notes[index]], [.12, notes[index] * 1.5]]) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(.0001, t + offset);
        gain.gain.exponentialRampToValueAtTime(.035, t + offset + .025);
        gain.gain.exponentialRampToValueAtTime(.0001, t + offset + .24);
        oscillator.connect(gain);
        gain.connect(context.destination);
        activeRef.current.push(oscillator);
        oscillator.onended = () => {
          oscillator.disconnect();
          gain.disconnect();
          activeRef.current = activeRef.current.filter(node => node !== oscillator);
        };
        oscillator.start(t + offset);
        oscillator.stop(t + offset + .25);
      }
    } catch { setAudioMessage("Sound could not play. You can still view every illustration."); }
  }
  function toggleSound() {
    if (sound) {
      setSound(false);
      for (const oscillator of activeRef.current) { try { oscillator.stop(); } catch { /* already stopped */ } }
      if (audioRef.current) void audioRef.current.suspend().catch(() => {});
    } else {
      setSound(true);
      setAudioMessage("");
      void play(0, true);
    }
  }
  return (
    <section id="journey" className="ct-workflow relative overflow-hidden border-t border-white/10 px-6 py-24">
      <div className="relative mx-auto max-w-7xl">
        <div className="ct-workflow-header">
          <div>
            <div className="mb-5 text-xs font-semibold uppercase tracking-[.28em] text-[#36e6ad]">● Product journey</div>
            <h2 className="text-5xl font-medium leading-[.95] tracking-[-.045em] md:text-7xl">From factory<br/><span className="text-[#36e6ad]">to verification.</span></h2>
            <p className="mt-7 max-w-xl text-sm leading-6 text-white/70">ChainTrace connects every stage of the product journey into one transparent and verifiable record.</p>
          </div>
          <div className="ct-workflow-sound">
            <button type="button" aria-pressed={sound} onClick={toggleSound}>{sound ? "Sound on" : "Sound off — enable"}</button>
            <p>Optional short sounds play only when you interact.</p>
            <span role="status">{audioMessage}</span>
          </div>
        </div>
        <div className="ct-workflow-list">
          {steps.map((step,index) => <WorkflowCard key={step.number} step={step} index={index} reduced={reduced} play={play}/>)}
        </div>
      </div>
    </section>
  );
}
export default HowItWorks;
