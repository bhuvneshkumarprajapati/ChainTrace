import { useEffect, useRef, useState } from "react";
import { createUiSound, isAudibleActivation } from "../lib/uiSound";

function UiSound() {
  const [enabled, setEnabled] = useState(true);
  const sound = useRef(null);
  useEffect(() => {
    const engine = createUiSound(() => {
      const Audio = window.AudioContext || window.webkitAudioContext;
      return Audio ? new Audio() : null;
    });
    sound.current = engine;
    function onClick(event) {
      if (isAudibleActivation(event)) void engine.play();
    }
    // Capture so navigation and unmounting cannot swallow the user's gesture.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      engine.dispose();
      if (sound.current === engine) sound.current = null;
    };
  }, []);
  function toggle() {
    const next = !enabled;
    sound.current?.setEnabled(next);
    setEnabled(next);
    if (next) void sound.current?.play();
  }
  return (
    <button type="button" data-ui-sound-control aria-label="Website button sounds" aria-pressed={enabled}
      onClick={toggle}
      className="fixed bottom-4 left-4 z-50 flex min-h-11 items-center gap-2 rounded-full border border-[#36e6ad]/40 bg-[#09181d] px-3 py-2 text-xs text-[#afffe5] shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#afffe5]">
      <span aria-hidden="true">{enabled ? "♪" : "×"}</span> Sound {enabled ? "on" : "off"}
    </button>
  );
}
export default UiSound;
