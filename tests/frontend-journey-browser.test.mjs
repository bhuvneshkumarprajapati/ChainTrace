import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { preview } from "vite";

// Run on the GitHub-hosted frontend runner or locally with CHROMEWEBDRIVER
// set to the directory containing chromedriver. No browser is needed on Vercel.
const driverDir = process.env.CHROMEWEBDRIVER;
const skip = !process.env.GITHUB_ACTIONS && !driverDir;
const stages = ["Manufacture", "Register Product", "Blockchain Proof", "Supply Chain", "Verify Product"];

async function until(check, description) {
  const deadline = Date.now() + 15000;
  do {
    if (await check()) return;
    await delay(100);
  } while (Date.now() < deadline);
  assert.fail(description);
}

test("ChainTrace journey in Chrome", { skip, timeout: 100000 }, async t => {
  // Serve only the built app locally. No API proxy, external scripts or backend calls.
  const server = await preview({
    configFile: false,
    preview: {
      host: "127.0.0.1", port: 0,
      headers: { "Content-Security-Policy": "default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:" },
    },
  });
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.httpServer.address().port + "/";
  const driver = spawn(driverDir ? join(driverDir, "chromedriver") : "chromedriver", ["--port=9515"], { stdio: "inherit" });
  t.after(() => { driver.kill(); });
  let launchError;
  driver.on("error", error => { launchError = error; });

  async function command(path, body, method = "POST") {
    const response = await fetch("http://127.0.0.1:9515/" + path, {
      method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(20000),
    });
    const { value } = await response.json();
    assert.ok(response.ok, value?.message || path);
    return value;
  }
  await until(async () => {
    if (launchError) throw launchError;
    assert.equal(driver.exitCode, null, "ChromeDriver quit during startup");
    return command("status", undefined, "GET").then(s => s.ready, () => false);
  }, "ChromeDriver did not start");

  async function browse(flags, verify) {
    const caps = { browserName: "chrome", "goog:chromeOptions": {
      args: ["--headless", "--window-size=1360,900", "--disable-background-networking", ...flags],
    } };
    const { sessionId } = await command("session", { capabilities: { alwaysMatch: caps } });
    const session = "session/" + sessionId;
    const execute = (script, ...args) => command(session + "/execute/sync", { script, args });
    try {
      await command(session + "/url", { url });
      await until(() => execute("return !!document.querySelector('#journey')"), "Homepage did not mount");
      const emulate = (cmd, params) => command(session + "/goog/cdp/execute", { cmd, params });
      await verify(execute, emulate, () => command(session + "/refresh", {}));
    } finally {
      await command(session, undefined, "DELETE");
    }
  }

  async function cards(execute) {
    await until(() => execute("return document.querySelectorAll('.ct-workflow-card').length === 5 && !document.querySelector('#journey canvas')"), "Expected five illustrated cards");
    assert.deepEqual(await execute("return Array.from(document.querySelectorAll('.ct-workflow-card h3'), el => el.textContent)"), stages);
    assert.ok(await execute("return document.documentElement.scrollWidth <= innerWidth"), "Horizontal overflow");
  }

  // Click at the visible surface to catch pointer-event and stacking regressions.
  async function clickCenter(execute, emulate, selector) {
    const point = await execute(`
      const rect = document.querySelector(arguments[0]).getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    `, selector);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await emulate("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 });
    }
  }

  async function assertStillNetwork(execute) {
    const positions = () => execute(`
      return Array.from(document.querySelectorAll('[data-circle-network] .network-packet[cx][cy]'),
        dot => [dot.getAttribute('cx'), dot.getAttribute('cy')]);
    `);
    await until(async () => (await positions()).length === 10, "Static network was not drawn");
    const start = await positions();
    for (let sample = 0; sample < 3; sample++) {
      await delay(100);
      assert.deepEqual(await positions(), start, "Paused hero packets must stay still");
    }
  }

  await browse(["--use-angle=swiftshader", "--enable-unsafe-swiftshader"], async (execute, emulate, reload) => {
    const ready = () => execute(`
      const canvas = document.querySelector('#journey canvas[data-engine]');
      return !!canvas && canvas.width > 0 && !canvas.getContext('webgl2').isContextLost();
    `);
    await until(ready, "Working WebGL2 should keep the desktop journey mounted");
    await until(() => execute("return !!document.querySelector('main section:first-child canvas[data-engine]')"), "Original hero canvas missing");
    assert.equal(await execute("return document.querySelector('nav a[href=\"/#journey\"]')?.hash"), "#journey");
    for (const i of [0, 1, 2, 3, 4, 3, 2, 1, 0]) {
      await execute(`
        const track = document.querySelector('.ct-cinematic-track');
        const frame = document.querySelector('.ct-cinematic-frame');
        const start = scrollY + track.getBoundingClientRect().top - parseFloat(getComputedStyle(frame).top);
        scrollTo({ top: start + (track.offsetHeight - frame.offsetHeight) * arguments[0] / 4, behavior: 'instant' });
      `, i);
      await until(() => execute("return document.querySelector('.ct-cinematic-panel h3')?.textContent === arguments[0]", stages[i]), "Missing stage " + stages[i]);
      assert.ok(await ready(), "3D scene disappeared on scroll");
    }
    t.diagnostic("Desktop WebGL2, Workflow link and all five stages in both directions passed");
    const atStage = i => execute(`
      const track = document.querySelector('.ct-cinematic-track');
      const frame = document.querySelector('.ct-cinematic-frame');
      const expectedTop = parseFloat(getComputedStyle(frame).top)
        - (track.offsetHeight - frame.offsetHeight) * arguments[0] / 4;
      return Math.abs(track.getBoundingClientRect().top - expectedTop) < 2 &&
        document.querySelector('.ct-cinematic-panel h3')?.textContent === arguments[1] &&
        document.querySelectorAll('.ct-cinematic-progress button')[arguments[0]]?.getAttribute('aria-current') === 'step';
    `, i, stages[i]);
    await until(() => atStage(0), "Journey did not return to the start");
    for (let i = 1; i < stages.length; i++) {
      await clickCenter(execute, emulate, i === 2 ? ".ct-cinematic-canvas" : ".ct-cinematic-panel h3");
      await until(() => atStage(i), "Click did not reach " + stages[i]);
    }
    assert.equal(await execute("return location.pathname"), "/", "Stage five must wait for an explicit click");
    assert.equal(await execute("return document.querySelector('.ct-cinematic-frame a.ct-stage-action')?.pathname"), "/verify");
    await clickCenter(execute, emulate, ".ct-cinematic-progress button:nth-child(2)");
    await until(() => atStage(1), "Progress buttons must allow jumping back");
    assert.ok(await ready(), "Clicking must preserve the 3D scene");
    t.diagnostic("Journey clicks, verification link and progress navigation passed");
    await emulate("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await reload();
    await until(() => execute("return matchMedia('(prefers-reduced-motion: reduce)').matches"), "Reduced motion inactive");
    await cards(execute);
    const play = 'button[aria-label="Play circle animation"]';
    const pause = 'button[aria-label="Pause circle animation"]';
    await until(() => execute("return !!document.querySelector(arguments[0]) && !!document.querySelector('[data-circle-network]')", play), "Static hero missing");
    await assertStillNetwork(execute);
    await execute("document.querySelector(arguments[0]).click()", play);
    await until(() => execute("return !!document.querySelector('main section:first-child canvas[data-engine]')"), "Hero did not resume");
    await execute("document.querySelector(arguments[0]).click()", pause);
    await until(() => execute("return !!document.querySelector('[data-circle-network]') && !document.querySelector('main canvas')"), "Hero did not pause");
    await assertStillNetwork(execute);
    await cards(execute);
    t.diagnostic("Reduced motion passed");
    await emulate("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await emulate("Emulation.setEmulatedMedia", { features: [] });
    await reload();
    await until(() => execute("return innerWidth === 390 && !matchMedia('(prefers-reduced-motion: reduce)').matches"), "Mobile viewport inactive");
    await cards(execute);
    await execute("document.querySelector('.ct-workflow-card').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await clickCenter(execute, emulate, ".ct-workflow-card h3");
    await until(() => execute("return document.activeElement === document.querySelectorAll('.ct-workflow-card .ct-stage-action')[1]"), "Card did not focus the next stage");
    await execute("document.querySelector('.ct-workflow-card:last-child').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await clickCenter(execute, emulate, ".ct-workflow-card:last-child h3");
    await until(() => execute(`return location.pathname === '/verify' && !!document.querySelector('input[placeholder="CT-2026-XXXX"]')`), "Verify Product must open the public lookup form");
    t.diagnostic("Mobile layout and product verification passed");
  });
  await browse(["--disable-webgl"], async execute => {
    assert.equal(await execute("return !!document.createElement('canvas').getContext('webgl2')"), false);
    await until(() => execute("return !!document.querySelector('h1') && !document.querySelector('main canvas')"), "WebGL failure should preserve the homepage");
    await cards(execute);
    await until(() => execute(`
      const svg = document.querySelector('[data-circle-network]');
      return svg?.querySelectorAll('.network-node').length === 7 &&
        svg.querySelectorAll('.network-packet[cx]').length === 10;
    `), "Circle network missing without WebGL");
    const position = () => execute("return document.querySelector('.network-packet').getAttribute('cx')");
    const start = await position();
    await until(async () => (await position()) !== start, "Hero packets stopped moving without WebGL");
    t.diagnostic("WebGL disabled fallback passed");
  });
});
