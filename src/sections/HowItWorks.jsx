import { motion, useReducedMotion } from "framer-motion";
import {
  Factory,
  Database,
  ShieldCheck,
  Truck,
  ScanLine,
} from "lucide-react";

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


// Lightweight decorative vector scenes; never represent live verification results.
function JourneyArt({ index, reduced }) {
  const teal = "#36e6ad";
  const scene = [
    <g key="factory">
      <path d="M45 155V85l48 25V78l48 26V61h65v94Z" fill="#123b39" />
      <path d="M151 61V30h17v31m14 0V17h17v44" />
      {[65,102,151,181].map(x=><rect key={x} x={x} y="121" width="15" height="17" fill={teal} fillOpacity=".55"/>)}
      <rect x="38" y="157" width="278" height="24" rx="12" fill="#10292c"/>
      {[57,97,137,177,217,257,297].map(x=><circle key={x} cx={x} cy="169" r="6"/>)}
      <motion.g animate={reduced ? undefined : {x:[0,25,0]}} transition={{duration:4,repeat:1}}>
        {[228,266].map(x=><g key={x}><rect x={x} y="118" width="25" height="35" rx="4" fill="#164f48"/><path d={`M${x+7} 118v-9h11v9`}/><path d={`M${x+6} 135h13`}/></g>)}
      </motion.g>
    </g>,
    <g key="registry">
      <ellipse cx="116" cy="62" rx="62" ry="22" fill="#164f48"/>
      <path d="M54 62v91c0 29 124 29 124 0V62M54 93c0 29 124 29 124 0M54 123c0 29 124 29 124 0" fill="#102d30"/>
      <ellipse cx="116" cy="62" rx="62" ry="22" fill="#164f48"/>
      <rect x="208" y="50" width="104" height="126" rx="8" fill="#102d30"/>
      <path d="M223 72h73m-73 19h50m-50 19h73m-73 19h38"/>
      <motion.path d="m232 150 9 9 18-20" strokeWidth="4" animate={reduced ? undefined : {opacity:[.4,1,.4]}} transition={{duration:3,repeat:1}}/>
      <path d="M178 116h30" strokeDasharray="4 6"/>
    </g>,
    <g key="proof">
      <path d="M180 106 69 62m111 44 111-44M180 106 69 169m111-63 111 63" strokeDasharray="5 5"/>
      {[ [69,62],[291,62],[69,169],[291,169],[180,106] ].map(([x,y],i)=><motion.g key={i} animate={reduced ? undefined : {opacity:[.65,1,.65]}} transition={{duration:3,delay:i*.15,repeat:1}}><path d={`M${x} ${y-29}l32 17v35l-32 17-32-17v-35Z`} fill="#123b39"/><path d={`M${x-32} ${y-12}l32 17 32-17M${x} ${y+5}v35`}/></motion.g>)}
      <path d="m180 78 17 7v15c0 12-17 21-17 21s-17-9-17-21V85Z" fill="#0b2528"/><path d="m172 99 6 6 11-13" strokeWidth="3"/>
    </g>,
    <g key="supply">
      <path d="M28 174H332M40 174Q180 208 320 174" strokeDasharray="6 8"/>
      <path d="M43 150V87l55-35 55 35v63Z" fill="#123b39"/><path d="M68 150v-43h60v43m-60-29h60m-60 14h60"/>
      <motion.g animate={reduced ? undefined : {x:[0,18,0]}} transition={{duration:4,repeat:1}}><rect x="174" y="103" width="82" height="50" rx="4" fill="#164f48"/><path d="M256 119h28l22 23v11h-50Z" fill="#123b39"/><circle cx="196" cy="155" r="11" fill="#081014"/><circle cx="283" cy="155" r="11" fill="#081014"/><path d="M188 116h54m-54 12h32"/></motion.g>
      <path d="M309 45c-25 0-31 25 0 58 31-33 25-58 0-58Z" fill="#164f48"/><circle cx="309" cy="67" r="8"/>
    </g>,
    <g key="verify">
      <rect x="99" y="23" width="112" height="176" rx="15" fill="#102d30"/><rect x="110" y="42" width="90" height="134" rx="5" fill="#081014"/>
      <path d="M124 85V65h20m22 0h20v20m0 22v20h-20m-22 0h-20v-20" strokeWidth="3"/>
      {[ [131,72],[165,72],[131,106] ].map(([x,y])=><g key={x+":"+y}><rect x={x} y={y} width="14" height="14"/><rect x={x+4} y={y+4} width="6" height="6" fill={teal}/></g>)}
      <path d="M151 89h10v10h-10m14 6h10v10h-10m-15-3v9" strokeWidth="3"/>
      <motion.path d="M119 68h72" strokeWidth="3" animate={reduced ? undefined : {y:[0,60,0]}} transition={{duration:3,repeat:1}}/>
      <circle cx="270" cy="103" r="39" fill="#123b39"/><path d="m250 103 13 13 25-30" strokeWidth="5"/>
      <path d="M211 103h20" strokeDasharray="4 4"/>
    </g>
  ][index];
  return (
    <div className="pointer-events-none relative flex min-h-48 w-full items-center justify-center overflow-hidden md:w-[43%]" aria-hidden="true">
      <div className="absolute inset-8 rounded-full bg-[#36e6ad]/10 blur-3xl"/>
      <svg viewBox="0 0 360 220" className="relative w-full max-w-md" fill="none" stroke={teal} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
        {[35,75,115,155,195].map(y=><path key={y} d={`M15 ${y}h330`} opacity=".06"/>)}
        {[40,100,160,220,280,340].map(x=><path key={x} d={`M${x} 15v190`} opacity=".06"/>)}
        <ellipse cx="180" cy="196" rx="145" ry="13" opacity=".18"/>
        {scene}
      </svg>
    </div>
  );
}

function HowItWorks() {
  const reduced = useReducedMotion();
  return (
    <section
      id="journey"
      className="relative overflow-hidden border-t border-white/10 bg-[#05090b] px-6 py-28"
    >
      {/* Background glow */}
      <div className="pointer-events-none absolute left-1/2 top-20 h-80 w-80 -translate-x-1/2 rounded-full bg-[#36e6ad]/5 blur-3xl" />

      <div className="relative mx-auto max-w-7xl">

        {/* HEADER */}
        <div className="max-w-2xl">

          <motion.div
            initial={reduced ? false : { opacity: 0, y: 15 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="mb-5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-[#36e6ad]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#36e6ad]" />

            Product journey
          </motion.div>

          <motion.h2
            initial={reduced ? false : { opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7 }}
            className="text-5xl font-medium leading-[0.95] tracking-[-0.045em] md:text-7xl"
          >
            From factory
            <br />
            <span className="text-[#36e6ad]">to verification.</span>
          </motion.h2>

          <motion.p
            initial={reduced ? false : { opacity: 0, y: 15 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, delay: 0.15 }}
            className="mt-7 max-w-xl text-sm leading-6 text-white/65"
          >
            ChainTrace connects every stage of the product journey into one
            transparent and verifiable record.
          </motion.p>

        </div>

        {/* TIMELINE */}
        <div className="relative mt-20">

          {/* Main line */}
          <div className="absolute left-6 top-0 hidden h-full w-px bg-white/10 md:left-1/2 md:block md:-translate-x-1/2" />

          <div className="space-y-10 md:space-y-16">

            {steps.map((step, index) => {
              const Icon = step.icon;
              const isLeft = index % 2 === 0;

              return (
                <motion.div
                  key={step.number}
                  initial={reduced ? false : { opacity: 0, y: 40 }}
                  whileInView={{
                    opacity: 1,
                    y: 0,
                  }}
                  viewport={{
                    once: true,
                    amount: 0.2,
                  }}
                  transition={{
                    duration: 0.7,
                    delay: index * 0.08,
                  }}
                  className={`relative flex flex-col gap-4 md:items-center md:gap-0 md:justify-between ${
                    isLeft
                      ? "md:flex-row"
                      : "md:flex-row-reverse"
                  }`}
                >

                  {/* Center node */}
                  <div className="absolute left-1/2 top-1/2 z-10 -translate-y-1/2 hidden h-3 w-3 -translate-x-1/2 rounded-full bg-[#36e6ad] shadow-[0_0_18px_#36e6ad] md:block" />

                  {/* CARD */}
                  <div
                    className={`w-full md:w-[43%] ${
                      isLeft ? "md:text-right" : "md:text-left"
                    }`}
                  >

                    <div className="group relative border border-white/10 bg-[#081014]/80 p-7 backdrop-blur-xl transition-all duration-500 hover:border-[#36e6ad]/30">

                      {/* Number */}
                      <div
                        className={`mb-6 flex items-center gap-3 ${
                          isLeft
                            ? "md:justify-end"
                            : "md:justify-start"
                        }`}
                      >
                        <span className="text-[10px] font-semibold tracking-[0.2em] text-[#36e6ad]">
                          {step.number}
                        </span>

                        <span className="h-px w-8 bg-[#36e6ad]/30" />
                      </div>

                      {/* Icon */}
                      <div
                        className={`mb-5 flex ${
                          isLeft
                            ? "md:justify-end"
                            : "md:justify-start"
                        }`}
                      >
                        <div className="flex h-12 w-12 items-center justify-center border border-[#36e6ad]/20 bg-[#36e6ad]/5 text-[#36e6ad] transition-all duration-500 group-hover:border-[#36e6ad]/50 group-hover:bg-[#36e6ad]/10">
                          <Icon size={21} strokeWidth={1.5} />
                        </div>
                      </div>

                      {/* Title */}
                      <h3 className="text-2xl font-medium tracking-tight">
                        {step.title}
                      </h3>

                      {/* Description */}
                      <p className="mt-4 text-sm leading-6 text-white/65">
                        {step.description}
                      </p>

                      {/* Hover line */}
                      <div
                        className={`absolute bottom-0 h-px w-0 bg-[#36e6ad] transition-all duration-500 group-hover:w-full ${
                          isLeft ? "right-0" : "left-0"
                        }`}
                      />

                    </div>

                  </div>

                  <JourneyArt index={index} reduced={reduced} />
                </motion.div>
              );
            })}

          </div>
        </div>

      </div>
    </section>
  );
}

export default HowItWorks;