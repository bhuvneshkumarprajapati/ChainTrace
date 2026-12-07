import { useState } from "react";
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

function WorkflowCard({ step, index, reduced }) {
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
        <div key={replay} className={`ct-workflow-art-motion ${replay > 0 && !reduced ? "ct-workflow-playing" : ""}`}>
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
        <button type="button" className="ct-workflow-play" aria-label={`Play ${step.title} illustration`} onClick={() => setReplay(n => n + 1)}>{replay ? "↻ Replay illustration" : "▶ Play illustration"}</button>
        <span className="ct-workflow-feedback" role="status" key={replay}>{replay > 0 ? (reduced ? "Illustration displayed. Reduced motion is on." : "Illustration replayed.") : ""}</span>
      </div>
    </motion.article>
  );
}

function HowItWorks() {
  const reduced = useReducedMotion();
  return (
    <section id="journey" className="ct-workflow relative overflow-hidden border-t border-white/10 px-6 py-24">
      <div className="relative mx-auto max-w-7xl">
        <div className="ct-workflow-header">
          <div>
            <div className="mb-5 text-xs font-semibold uppercase tracking-[.28em] text-[#36e6ad]">● Product journey</div>
            <h2 className="text-5xl font-medium leading-[.95] tracking-[-.045em] md:text-7xl">From factory<br/><span className="text-[#36e6ad]">to verification.</span></h2>
            <p className="mt-7 max-w-xl text-sm leading-6 text-white/70">ChainTrace connects every stage of the product journey into one transparent and verifiable record.</p>
          </div>
          <p className="ct-workflow-guide">Tap Play on any card to replay its visual effect. Use the site sound control to mute button sounds.</p>
        </div>
        <div className="ct-workflow-list">
          {steps.map((step,index) => <WorkflowCard key={step.number} step={step} index={index} reduced={reduced}/>)}
        </div>
      </div>
    </section>
  );
}
export default HowItWorks;
