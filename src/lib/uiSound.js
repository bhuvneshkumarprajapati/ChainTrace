// UI-only sound. No network, account data, autoplay, or operation-side effects.
export function isAudibleActivation(event) {
  if (!event.isTrusted || event.button !== 0 || event.defaultPrevented) return false;
  const target = event.target?.closest?.('button, a[href], [role="button"], input[type="button"], input[type="submit"], input[type="reset"]');
  if (!target || target.closest('[data-ui-sound-control], [aria-disabled="true"], [inert]') || target.matches(':disabled')) return false;
  return true;
}

export function createUiSound(createContext) {
  let context = null;
  let active = null;
  let enabled = true;
  let generation = 0;
  function stop() {
    const previous = active;
    active = null;
    if (previous) { try { previous.stop(); } catch { /* already stopped */ } }
  }
  function setEnabled(value) {
    enabled = Boolean(value);
    generation++;
    if (!enabled) stop();
  }
  async function play() {
    if (!enabled) return;
    const ticket = ++generation;
    try {
      context ||= createContext();
      const ctx = context;
      if (!ctx) return;
      if (ctx.state !== "running") await ctx.resume();
      if (!enabled || ticket !== generation || ctx !== context || ctx.state !== "running") return;
      stop();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(720, t);
      oscillator.frequency.exponentialRampToValueAtTime(480, t + .09);
      gain.gain.setValueAtTime(.0001, t);
      gain.gain.exponentialRampToValueAtTime(.035, t + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, t + .11);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      active = oscillator;
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        if (active === oscillator) active = null;
      };
      oscillator.start(t);
      oscillator.stop(t + .12);
    } catch { /* Browser audio failure must never affect the requested action. */ }
  }
  function dispose() {
    setEnabled(false);
    const previous = context;
    context = null;
    if (previous) void previous.close().catch(() => {});
  }
  return { play, setEnabled, dispose };
}
