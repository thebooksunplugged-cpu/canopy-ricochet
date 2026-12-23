"""
Isolated Headless Chrome E2E + Visual QA Harness for Canopy Ricochet.
Serves the exact unmodified dist/ folder on an ephemeral localhost port,
intercepts https://www.youtube.com/game_api/v1 via Playwright route interception
with a mock window.ytgame SDK, verifies viewports, inputs, pause/resume, audio gating,
delayed/failing/corrupt cloud saves, network hygiene, load time, and JS heap usage.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import socketserver
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from playwright.sync_api import Page, sync_playwright

PROJECT_ROOT = Path("/home/antigravity/canopy-ricochet")
DIST_DIR = PROJECT_ROOT / "dist"
QA_DIR = PROJECT_ROOT / "qa"
SHOTS_DIR = QA_DIR / "screenshots"
CHROME_BIN = "/usr/bin/google-chrome"
YT_SDK_URL = "https://www.youtube.com/game_api/v1"

SHOTS_DIR.mkdir(parents=True, exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass


class ThreadedTCPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def start_dist_server() -> tuple[ThreadedTCPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(DIST_DIR))
    server = ThreadedTCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def make_mock_sdk_js(
    initial_save: str = "",
    load_delay_ms: int = 0,
    fail_load_times: int = 0,
    initial_audio: bool = True,
) -> str:
    return f"""
(function() {{
  const t0 = performance.now();
  const qa = window.__qa = window.__qa || {{
    t0,
    events: [],
    calls: {{
      firstFrameReady: 0,
      gameReady: 0,
      loadData: 0,
      saveData: [],
      sendScore: [],
      logError: 0,
      logWarning: 0,
    }},
    timestamps: {{
      firstFrameReady: null,
      gameReady: null,
      loadDataStart: null,
      loadDataEnd: null,
    }},
    unhandledRejections: [],
    audioEnabled: {str(initial_audio).lower()},
    pauseCbs: [],
    resumeCbs: [],
    audioCbs: [],
    loadAttempts: 0,
    emitPause() {{
      this.events.push({{ t: performance.now() - t0, ev: 'HOST:pause' }});
      for (const cb of [...this.pauseCbs]) cb();
    }},
    emitResume() {{
      this.events.push({{ t: performance.now() - t0, ev: 'HOST:resume' }});
      for (const cb of [...this.resumeCbs]) cb();
    }},
    emitAudio(enabled) {{
      this.audioEnabled = Boolean(enabled);
      this.events.push({{ t: performance.now() - t0, ev: 'HOST:audio:' + this.audioEnabled }});
      for (const cb of [...this.audioCbs]) cb(this.audioEnabled);
    }},
    rafCount: 0,
    audioSpy: {{
      contexts: 0,
      resumeCalls: 0,
      suspendCalls: 0,
      oscCreated: 0,
      bufSrcCreated: 0,
      lastState: 'none',
      lastMasterGainTarget: null,
    }},
  }};

  window.ytgame = {{
    IN_PLAYABLES_ENV: true,
    SDK_VERSION: '1.0.0-e2e-mock',
    game: {{
      firstFrameReady() {{
        qa.calls.firstFrameReady += 1;
        if (qa.timestamps.firstFrameReady === null) {{
          qa.timestamps.firstFrameReady = performance.now() - t0;
        }}
        qa.events.push({{ t: performance.now() - t0, ev: 'firstFrameReady' }});
      }},
      gameReady() {{
        qa.calls.gameReady += 1;
        if (qa.timestamps.gameReady === null) {{
          qa.timestamps.gameReady = performance.now() - t0;
        }}
        qa.events.push({{ t: performance.now() - t0, ev: 'gameReady' }});
      }},
      loadData() {{
        qa.calls.loadData += 1;
        qa.loadAttempts += 1;
        const attempt = qa.loadAttempts;
        if (qa.timestamps.loadDataStart === null) {{
          qa.timestamps.loadDataStart = performance.now() - t0;
        }}
        qa.events.push({{ t: performance.now() - t0, ev: 'loadData:start:' + attempt }});
        return new Promise((resolve, reject) => {{
          const finish = () => {{
            qa.timestamps.loadDataEnd = performance.now() - t0;
            if (attempt <= {fail_load_times}) {{
              qa.events.push({{ t: performance.now() - t0, ev: 'loadData:reject:' + attempt }});
              reject(new Error('Mock loadData failure #' + attempt));
            }} else {{
              qa.events.push({{ t: performance.now() - t0, ev: 'loadData:resolve:' + attempt }});
              resolve({json.dumps(initial_save)});
            }}
          }};
          if ({load_delay_ms} > 0) {{
            setTimeout(finish, {load_delay_ms});
          }} else {{
            Promise.resolve().then(finish);
          }}
        }});
      }},
      saveData(data) {{
        qa.calls.saveData.push({{ t: performance.now() - t0, bytes: new TextEncoder().encode(data).byteLength, data }});
        qa.events.push({{ t: performance.now() - t0, ev: 'saveData' }});
        return Promise.resolve();
      }},
    }},
    engagement: {{
      sendScore(score) {{
        qa.calls.sendScore.push({{ t: performance.now() - t0, score }});
        qa.events.push({{ t: performance.now() - t0, ev: 'sendScore:' + score.value }});
        return Promise.resolve();
      }},
    }},
    system: {{
      isAudioEnabled() {{
        return qa.audioEnabled;
      }},
      onAudioEnabledChange(cb) {{
        qa.audioCbs.push(cb);
        return () => {{
          qa.audioCbs = qa.audioCbs.filter((fn) => fn !== cb);
        }};
      }},
      onPause(cb) {{
        qa.pauseCbs.push(cb);
        return () => {{
          qa.pauseCbs = qa.pauseCbs.filter((fn) => fn !== cb);
        }};
      }},
      onResume(cb) {{
        qa.resumeCbs.push(cb);
        return () => {{
          qa.resumeCbs = qa.resumeCbs.filter((fn) => fn !== cb);
        }};
      }},
      getLanguage() {{
        return Promise.resolve('en-US');
      }},
    }},
    health: {{
      logError() {{
        qa.calls.logError += 1;
        qa.events.push({{ t: performance.now() - t0, ev: 'logError' }});
      }},
      logWarning() {{
        qa.calls.logWarning += 1;
        qa.events.push({{ t: performance.now() - t0, ev: 'logWarning' }});
      }},
    }},
  }};
}})();
"""


INIT_SPY_JS = """
(() => {
  window.__qaUnhandled = [];
  window.addEventListener('unhandledrejection', (e) => {
    window.__qaUnhandled.push(String(e.reason && e.reason.stack ? e.reason.stack : e.reason));
  });

  // Wrap requestAnimationFrame to count frames during pause vs active
  const origRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function(cb) {
    return origRaf(function(ts) {
      if (window.__qa) window.__qa.rafCount += 1;
      cb(ts);
    });
  };

  // Spy on AudioContext while preserving native Web Audio behavior
  const OrigAC = window.AudioContext || window.webkitAudioContext;
  if (OrigAC) {
    const spyCtx = function(...args) {
      const ctx = new OrigAC(...args);
      const spy = window.__qa && window.__qa.audioSpy;
      if (spy) {
        spy.contexts += 1;
        spy.lastState = ctx.state;
        const origResume = ctx.resume.bind(ctx);
        ctx.resume = () => {
          spy.resumeCalls += 1;
          const p = origResume();
          p.finally(() => { spy.lastState = ctx.state; });
          return p;
        };
        const origSuspend = ctx.suspend.bind(ctx);
        ctx.suspend = () => {
          spy.suspendCalls += 1;
          const p = origSuspend();
          p.finally(() => { spy.lastState = ctx.state; });
          return p;
        };
        let gainIdx = 0;
        const origCreateGain = ctx.createGain.bind(ctx);
        ctx.createGain = () => {
          const g = origCreateGain();
          gainIdx += 1;
          if (gainIdx === 1) {
            const origSetTarget = g.gain.setTargetAtTime.bind(g.gain);
            g.gain.setTargetAtTime = (target, startTime, tc) => {
              spy.lastMasterGainTarget = target;
              return origSetTarget(target, startTime, tc);
            };
          }
          return g;
        };
        const origCreateOsc = ctx.createOscillator.bind(ctx);
        ctx.createOscillator = () => {
          spy.oscCreated += 1;
          return origCreateOsc();
        };
        const origCreateBufSrc = ctx.createBufferSource.bind(ctx);
        ctx.createBufferSource = () => {
          spy.bufSrcCreated += 1;
          return origCreateBufSrc();
        };
        ctx.addEventListener('statechange', () => {
          spy.lastState = ctx.state;
        });
      }
      return ctx;
    };
    spyCtx.prototype = OrigAC.prototype;
    window.AudioContext = spyCtx;
  }
})();
"""


def attach_monitors(page: Page, base_host: str) -> dict[str, Any]:
    mon: dict[str, Any] = {
        "console_errors": [],
        "console_warnings": [],
        "page_errors": [],
        "failed_requests": [],
        "http_errors": [],
        "external_requests": [],
        "local_assets": [],
    }

    def on_console(msg: Any) -> None:
        if msg.type == "error":
            mon["console_errors"].append(msg.text)
        elif msg.type == "warning":
            mon["console_warnings"].append(msg.text)

    def on_page_error(err: Any) -> None:
        mon["page_errors"].append(str(err))

    def on_request(req: Any) -> None:
        url = req.url
        parsed = urlparse(url)
        if url.startswith("data:") or url.startswith("blob:"):
            return
        if parsed.hostname == base_host:
            mon["local_assets"].append(parsed.path)
        elif url == YT_SDK_URL:
            pass
        else:
            mon["external_requests"].append(url)

    def on_response(res: Any) -> None:
        if res.status >= 400:
            mon["http_errors"].append({"url": res.url, "status": res.status})

    def on_failed(req: Any) -> None:
        mon["failed_requests"].append({"url": req.url, "failure": req.failure})

    page.on("console", on_console)
    page.on("pageerror", on_page_error)
    page.on("request", on_request)
    page.on("response", on_response)
    page.on("requestfailed", on_failed)
    return mon


def get_arena_to_client(vp_w: int, vp_h: int, ax: float, ay: float) -> tuple[float, float]:
    """Replicates CanopyApp.updateViewport math to aim at exact Stage 1 arena coordinates."""
    ARENA_W, ARENA_H = 720, 960
    is_portrait = vp_h > vp_w
    safe_top = 64 if is_portrait else 52
    safe_bottom = 16
    tentative_scale = (vp_h - safe_top - safe_bottom - 16) / ARENA_H
    free_side = (vp_w - ARENA_W * tentative_scale) * 0.5
    side_wings = (not is_portrait) and (free_side >= 164)
    if side_wings:
        scale = max(0.25, min(tentative_scale, (vp_w - 340) / ARENA_W))
        ox = (vp_w - ARENA_W * scale) * 0.5
        oy = safe_top + (vp_h - safe_top - safe_bottom - ARENA_H * scale) * 0.5
    else:
        hud_top = 58
        scale = max(0.25, min((vp_w - 16) / ARENA_W, (vp_h - safe_top - safe_bottom - hud_top) / ARENA_H))
        ox = (vp_w - ARENA_W * scale) * 0.5
        oy = safe_top + hud_top + (vp_h - safe_top - safe_bottom - hud_top - ARENA_H * scale) * 0.5
    return ox + ax * scale, oy + ay * scale


def check_layout_overflow(page: Page, vp_w: int, vp_h: int, selectors: list[str]) -> list[str]:
    issues: list[str] = []
    doc_overflow = page.evaluate(
        """() => ({
            sw: document.documentElement.scrollWidth,
            sh: document.documentElement.scrollHeight,
            iw: window.innerWidth,
            ih: window.innerHeight,
        })"""
    )
    if doc_overflow["sw"] > vp_w + 1:
        issues.append(f"Horizontal document overflow: scrollWidth={doc_overflow['sw']} > {vp_w}")
    if doc_overflow["sh"] > vp_h + 1:
        issues.append(f"Vertical document overflow: scrollHeight={doc_overflow['sh']} > {vp_h}")

    for sel in selectors:
        box = page.locator(sel).first.bounding_box() if page.locator(sel).count() > 0 else None
        if not box:
            continue
        if box["x"] < -2 or box["y"] < -2 or box["x"] + box["width"] > vp_w + 2 or box["y"] + box["height"] > vp_h + 2:
            issues.append(f"Element {sel} clipped outside viewport ({vp_w}x{vp_h}): {box}")
    return issues


def check_element_overlap(page: Page, sel_a: str, sel_b: str) -> str | None:
    if page.locator(sel_a).count() == 0 or page.locator(sel_b).count() == 0:
        return None
    ba = page.locator(sel_a).first.bounding_box()
    bb = page.locator(sel_b).first.bounding_box()
    if not ba or not bb:
        return None
    overlap_x = min(ba["x"] + ba["width"], bb["x"] + bb["width"]) - max(ba["x"], bb["x"])
    overlap_y = min(ba["y"] + ba["height"], bb["y"] + bb["height"]) - max(ba["y"], bb["y"])
    if overlap_x > 2 and overlap_y > 2:
        return f"Overlap between {sel_a} ({ba}) and {sel_b} ({bb}): {overlap_x:.1f}x{overlap_y:.1f}px"
    return None


def sample_cdp_heap_mb(cdp: Any) -> dict[str, float]:
    metrics = cdp.send("Performance.getMetrics")["metrics"]
    m = {item["name"]: item["value"] for item in metrics}
    return {
        "js_heap_used_mb": round(m.get("JSHeapUsedSize", 0) / (1024 * 1024), 2),
        "js_heap_total_mb": round(m.get("JSHeapTotalSize", 0) / (1024 * 1024), 2),
    }


def make_route_handler(mock_js: str):
    def handle(route: Any) -> None:
        if route.request.url == YT_SDK_URL:
            route.fulfill(status=200, content_type="application/javascript", body=mock_js)
        else:
            route.continue_()
    return handle


def wait_for_game_ready(page: Page, timeout_ms: int = 10000) -> dict[str, Any]:
    page.wait_for_function("() => window.__qa && window.__qa.calls.gameReady >= 1", timeout=timeout_ms)
    return page.evaluate(
        """() => ({
            calls: window.__qa.calls,
            timestamps: window.__qa.timestamps,
            events: window.__qa.events,
            unhandled: window.__qaUnhandled || [],
        })"""
    )


def main() -> None:
    server, port = start_dist_server()
    base_url = f"http://127.0.0.1:{port}/"
    base_host = "127.0.0.1"
    report: dict[str, Any] = {"tests": [], "metrics": {}, "screenshots": []}

    def add_test(name: str, passed: bool, details: Any = None, severity: str | None = None) -> None:
        report["tests"].append({
            "name": name,
            "status": "PASS" if passed else "FAIL",
            "severity": None if passed else (severity or "Major"),
            "details": details,
        })

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path=CHROME_BIN,
                headless=True,
                args=[
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-dev-shm-usage",
                    "--autoplay-policy=no-user-gesture-required",
                    "--use-gl=angle",
                    "--use-angle=swiftshader-webgl",
                    "--enable-unsafe-swiftshader",
                ],
            )

            # ===================== PASS A: Portrait 390x844 (9:16 mobile) =====================
            ctx_p = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, device_scale_factor=2)
            ctx_p.add_init_script(INIT_SPY_JS)
            ctx_p.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js()))
            page_p = ctx_p.new_page()
            mon_p = attach_monitors(page_p, base_host)
            cdp_p = ctx_p.new_cdp_session(page_p)
            cdp_p.send("Performance.enable")

            t_nav = time.monotonic()
            page_p.goto(base_url, wait_until="domcontentloaded")
            qa_p = wait_for_game_ready(page_p)
            load_ms_p = round((time.monotonic() - t_nav) * 1000, 1)
            page_p.wait_for_timeout(450)  # Let biome webp + lotus backdrop paint cleanly

            shot_menu_p = SHOTS_DIR / "menu_portrait.png"
            page_p.screenshot(path=str(shot_menu_p))
            report["screenshots"].append(str(shot_menu_p))

            endless_disabled = page_p.locator("#btn-endless").is_disabled()
            menu_p_issues = check_layout_overflow(page_p, 390, 844, [".menu-hero", "#btn-play", "#btn-stages", "#btn-endless", "#btn-settings"])

            # Verify Stage Select opens & closes with Esc on portrait
            page_p.click("#btn-stages")
            page_p.wait_for_selector("#dlg-stage-select")
            stage_sel_p_issues = check_layout_overflow(page_p, 390, 844, [".panel", "#btn-back"])
            page_p.keyboard.press("Escape")
            page_p.wait_for_selector("#btn-play")

            # Start Stage 1 on portrait, wait for orbs to roll visibly, aim at left bumper (255,385)
            page_p.click("#btn-play")
            page_p.wait_for_selector("#btn-hud-pause")
            page_p.wait_for_timeout(2000)
            cx, cy = get_arena_to_client(390, 844, 255, 385)
            page_p.mouse.move(cx, cy)
            page_p.wait_for_timeout(150)

            shot_play_p = SHOTS_DIR / "playing_portrait.png"
            page_p.screenshot(path=str(shot_play_p))
            report["screenshots"].append(str(shot_play_p))

            hud_p_issues = check_layout_overflow(page_p, 390, 844, [".hud-bar", "#btn-hud-pause", "#hud-stage-tag", "#hud-score"])
            ov_p = check_element_overlap(page_p, "#btn-hud-pause", "#hud-stage-tag")
            if ov_p:
                hud_p_issues.append(ov_p)
            ov_p2 = check_element_overlap(page_p, "#hud-stage-tag", ".hud-status-group")
            if ov_p2:
                hud_p_issues.append(ov_p2)

            # Touch tap to fire + Space to swap on portrait
            page_p.touchscreen.tap(cx, cy)
            page_p.wait_for_timeout(150)
            page_p.keyboard.press("Space")
            page_p.wait_for_timeout(250)
            heap_p = sample_cdp_heap_mb(cdp_p)

            ev_names_p = [e["ev"] for e in qa_p["events"]]
            ff_idx = ev_names_p.index("firstFrameReady") if "firstFrameReady" in ev_names_p else -1
            gr_idx = ev_names_p.index("gameReady") if "gameReady" in ev_names_p else -1
            add_test(
                "Portrait (390x844) boot, load<5s, lifecycle order",
                0 <= ff_idx < gr_idx and load_ms_p < 5000 and qa_p["calls"]["firstFrameReady"] == 1 and qa_p["calls"]["gameReady"] == 1,
                {"load_ms": load_ms_p, "events": ev_names_p[:6], "timestamps": qa_p["timestamps"]},
            )
            add_test(
                "Portrait (390x844) layout & HUD (menu, stage select, playing)",
                len(menu_p_issues) == 0 and len(stage_sel_p_issues) == 0 and len(hud_p_issues) == 0 and endless_disabled,
                {"menu_issues": menu_p_issues, "stage_sel_issues": stage_sel_p_issues, "hud_issues": hud_p_issues, "endless_disabled": endless_disabled},
            )
            unhandled_p = page_p.evaluate("() => window.__qaUnhandled || []")
            add_test(
                "Portrait (390x844) zero errors / 404s / unexpected external requests",
                not mon_p["console_errors"] and not mon_p["page_errors"] and not unhandled_p and not mon_p["http_errors"] and not mon_p["failed_requests"] and not mon_p["external_requests"],
                {**mon_p, "unhandled": unhandled_p},
            )
            report["metrics"]["portrait"] = {"load_ms": load_ms_p, **heap_p}
            ctx_p.close()

            # ===================== PASS B: Square 720x720 (1:1) =====================
            ctx_s = browser.new_context(viewport={"width": 720, "height": 720}, device_scale_factor=1)
            ctx_s.add_init_script(INIT_SPY_JS)
            ctx_s.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js()))
            page_s = ctx_s.new_page()
            mon_s = attach_monitors(page_s, base_host)
            page_s.goto(base_url, wait_until="domcontentloaded")
            wait_for_game_ready(page_s)
            page_s.click("#btn-play")
            page_s.wait_for_selector("#btn-hud-pause")
            page_s.wait_for_timeout(2000)
            scx, scy = get_arena_to_client(720, 720, 475, 385)
            page_s.mouse.move(scx, scy)
            page_s.wait_for_timeout(150)

            shot_play_s = SHOTS_DIR / "playing_square.png"
            page_s.screenshot(path=str(shot_play_s))
            report["screenshots"].append(str(shot_play_s))

            hud_s_issues = check_layout_overflow(page_s, 720, 720, [".hud-bar", "#btn-hud-pause", "#hud-stage-tag", "#hud-score"])
            unhandled_s = page_s.evaluate("() => window.__qaUnhandled || []")
            add_test(
                "Square (720x720) playing layout & runtime hygiene",
                not hud_s_issues and not mon_s["console_errors"] and not mon_s["page_errors"] and not unhandled_s and not mon_s["http_errors"] and not mon_s["external_requests"],
                {"hud_issues": hud_s_issues, "console_errors": mon_s["console_errors"], "http_errors": mon_s["http_errors"], "external_requests": mon_s["external_requests"]},
            )
            ctx_s.close()

            # ===================== PASS C: Landscape 1280x720 (16:9) + Full Interactive Flows =====================
            ctx_l = browser.new_context(viewport={"width": 1280, "height": 720}, device_scale_factor=1)
            ctx_l.add_init_script(INIT_SPY_JS)
            ctx_l.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js()))
            page_l = ctx_l.new_page()
            mon_l = attach_monitors(page_l, base_host)
            cdp_l = ctx_l.new_cdp_session(page_l)
            cdp_l.send("Performance.enable")

            t_nav_l = time.monotonic()
            page_l.goto(base_url, wait_until="domcontentloaded")
            qa_l = wait_for_game_ready(page_l)
            load_ms_l = round((time.monotonic() - t_nav_l) * 1000, 1)
            page_l.wait_for_timeout(450)

            shot_menu_l = SHOTS_DIR / "menu_landscape.png"
            page_l.screenshot(path=str(shot_menu_l))
            report["screenshots"].append(str(shot_menu_l))

            menu_l_issues = check_layout_overflow(page_l, 1280, 720, [".menu-hero", "#btn-play", "#btn-stages", "#btn-endless", "#btn-settings"])

            # Stage Select screenshot + Esc close
            page_l.click("#btn-stages")
            page_l.wait_for_selector("#dlg-stage-select")
            page_l.wait_for_timeout(200)
            shot_stage_sel = SHOTS_DIR / "stage_select.png"
            page_l.screenshot(path=str(shot_stage_sel))
            report["screenshots"].append(str(shot_stage_sel))
            stage_sel_l_issues = check_layout_overflow(page_l, 1280, 720, [".panel", "#btn-back"])
            page_l.keyboard.press("Escape")
            page_l.wait_for_selector("#btn-play")

            # Settings modal screenshot + toggle preference + verify debounced saveData + Esc close
            page_l.click("#btn-settings")
            page_l.wait_for_selector("#dlg-settings")
            page_l.click("#tog-contrast")
            page_l.wait_for_timeout(650)  # allow 500ms debounce
            save_after_toggle = page_l.evaluate("() => window.__qa.calls.saveData.length")
            shot_settings = SHOTS_DIR / "settings_modal.png"
            page_l.screenshot(path=str(shot_settings))
            report["screenshots"].append(str(shot_settings))
            settings_l_issues = check_layout_overflow(page_l, 1280, 720, [".panel", "#btn-close-settings", "#tog-music", "#tog-sfx"])
            # Reset contrast back to STD for clean playing screenshots
            page_l.click("#tog-contrast")
            page_l.keyboard.press("Escape")
            page_l.wait_for_selector("#btn-play")

            add_test(
                "Landscape (1280x720) Menu, Stage Select, Settings modals + Esc + debounced save",
                not menu_l_issues and not stage_sel_l_issues and not settings_l_issues and save_after_toggle >= 1,
                {"menu_issues": menu_l_issues, "stage_sel_issues": stage_sel_l_issues, "settings_issues": settings_l_issues, "save_after_toggle": save_after_toggle},
            )

            # Start Stage 1 in landscape
            page_l.click("#btn-play")
            page_l.wait_for_selector("#btn-hud-pause")
            page_l.wait_for_timeout(2100)
            lcx, lcy = get_arena_to_client(1280, 720, 255, 385)
            page_l.mouse.move(lcx, lcy)
            page_l.wait_for_timeout(150)

            shot_play_l = SHOTS_DIR / "playing_landscape.png"
            page_l.screenshot(path=str(shot_play_l))
            report["screenshots"].append(str(shot_play_l))

            hud_l_issues = check_layout_overflow(page_l, 1280, 720, [".hud-wing-left", ".hud-wing-right", "#btn-hud-pause", "#hud-score", "#hud-orbs-left"])
            wing_mode_ok = page_l.locator(".hud-wing-left").count() == 1
            add_test(
                "Landscape (1280x720) side-wing HUD layout",
                wing_mode_ok and not hud_l_issues,
                {"wing_mode": wing_mode_ok, "hud_issues": hud_l_issues},
            )

            # Interactive gameplay: swap (Space), shoot (Click + Enter), rapid double-tap/swap
            canvas_before_play = page_l.locator("#game-canvas").screenshot()
            page_l.keyboard.press("Space")
            page_l.wait_for_timeout(80)
            page_l.keyboard.press("Space")
            page_l.wait_for_timeout(80)
            page_l.mouse.click(lcx, lcy)
            page_l.wait_for_timeout(600)
            # Keyboard aim + Enter fire + rapid click spam
            page_l.keyboard.down("ArrowRight")
            page_l.wait_for_timeout(200)
            page_l.keyboard.up("ArrowRight")
            page_l.keyboard.press("Enter")
            page_l.mouse.dblclick(lcx + 60, lcy - 20)
            page_l.wait_for_timeout(700)
            canvas_after_play = page_l.locator("#game-canvas").screenshot()
            score_after_play = page_l.locator("#hud-score").inner_text()
            stage_after_play = page_l.locator("#hud-stage-tag").inner_text()
            add_test(
                "Interactive fire, swap (Space), keyboard aim (Arrow+Enter), rapid double-click",
                canvas_before_play != canvas_after_play,
                {"score_after_play": score_after_play, "stage": stage_after_play},
            )

            # Pause modal via ytgame.onPause()
            page_l.evaluate("() => window.__qa.emitPause()")
            page_l.wait_for_selector("#dlg-pause")
            page_l.wait_for_timeout(150)

            shot_pause = SHOTS_DIR / "pause_modal.png"
            page_l.screenshot(path=str(shot_pause))
            report["screenshots"].append(str(shot_pause))

            # Verify simulation halts AND rAF loop stops completely during system pause
            pause_canvas_1 = page_l.evaluate("() => document.getElementById('game-canvas').toDataURL()")
            raf_before_pause_wait = page_l.evaluate("() => window.__qa.rafCount")
            # Hold ArrowRight + press Space/Enter while paused!
            page_l.keyboard.down("ArrowRight")
            page_l.keyboard.press("Space")
            page_l.keyboard.press("Enter")
            page_l.wait_for_timeout(700)
            raf_after_pause_wait = page_l.evaluate("() => window.__qa.rafCount")
            pause_canvas_2 = page_l.evaluate("() => document.getElementById('game-canvas').toDataURL()")
            audio_state_paused = page_l.evaluate("() => window.__qa.audioSpy.lastState")
            page_l.keyboard.up("ArrowRight")

            raf_delta_paused = raf_after_pause_wait - raf_before_pause_wait
            sim_halted = (pause_canvas_1 == pause_canvas_2)
            loop_halted = (raf_delta_paused == 0)
            add_test(
                "ytgame onPause() halts simulation (canvas.toDataURL identical) and audio",
                sim_halted and audio_state_paused in ("suspended", "none"),
                {"sim_halted_canvas_exact": sim_halted, "audio_state_paused": audio_state_paused, "raf_delta_during_700ms_pause": raf_delta_paused},
            )
            add_test(
                "ytgame onPause() stops requestAnimationFrame loop (raf delta === 0) from PLAYING",
                loop_halted,
                {"raf_delta_during_700ms_pause": raf_delta_paused},
                severity="Minor",
            )

            # Spam pause/resume 5x rapidly + test Esc across Settings opened from Pause
            for _ in range(5):
                page_l.evaluate("() => window.__qa.emitResume()")
                page_l.evaluate("() => window.__qa.emitPause()")
            page_l.wait_for_timeout(120)
            page_l.evaluate("() => window.__qa.emitResume()")
            page_l.wait_for_selector("#btn-hud-pause")

            # Verify no jump/NaN after resume
            score_after_resume = page_l.locator("#hud-score").inner_text()
            stage_after_resume = page_l.locator("#hud-stage-tag").inner_text()
            # Test Esc -> Pause -> Settings -> Esc -> Pause -> Esc -> Playing
            page_l.keyboard.press("Escape")
            page_l.wait_for_selector("#dlg-pause")
            page_l.click("#btn-pause-settings")
            page_l.wait_for_selector("#dlg-settings")

            # onAudioEnabledChange(false) while Settings is open + clicking SFX/Music toggles
            page_l.evaluate("() => window.__qa.emitAudio(false)")
            page_l.wait_for_timeout(120)
            osc_before_mute_toggles = page_l.evaluate("() => window.__qa.audioSpy.oscCreated")
            note_locator = page_l.locator("#yt-audio-note")
            muted_note_visible = note_locator.count() == 1 and "currently muted" in note_locator.inner_text()
            page_l.click("#tog-music")
            page_l.click("#tog-music")
            page_l.click("#tog-sfx")
            page_l.click("#tog-sfx")
            page_l.wait_for_timeout(120)
            audio_after_mute = page_l.evaluate("() => ({ ...window.__qa.audioSpy })")
            osc_delta_muted = audio_after_mute["oscCreated"] - osc_before_mute_toggles
            # Verify live unmute banner update as well (then restore)
            page_l.evaluate("() => window.__qa.emitAudio(true)")
            page_l.wait_for_timeout(60)
            unmuted_note_restored = "native mute button" in note_locator.inner_text()
            page_l.evaluate("() => window.__qa.emitAudio(false)")
            page_l.wait_for_timeout(60)
            remuted_note_visible = "currently muted" in note_locator.inner_text()

            add_test(
                "onAudioEnabledChange(false) silences audio & live-updates #yt-audio-note in open Settings",
                muted_note_visible and unmuted_note_restored and remuted_note_visible and osc_delta_muted == 0 and audio_after_mute["lastState"] in ("suspended", "none") and audio_after_mute["lastMasterGainTarget"] in (0, None),
                {"muted_note_visible": muted_note_visible, "unmuted_note_restored": unmuted_note_restored, "remuted_note_visible": remuted_note_visible, "osc_delta_muted": osc_delta_muted, "audio_spy": audio_after_mute},
            )

            # Esc closes Settings -> Pause -> Playing
            page_l.keyboard.press("Escape")
            page_l.wait_for_selector("#dlg-pause")
            page_l.keyboard.press("Escape")
            page_l.wait_for_selector("#btn-hud-pause")
            add_test(
                "Esc closes Settings->Pause->Playing cleanly + pause/resume spam intact",
                stage_after_resume == stage_after_play and score_after_resume == score_after_play,
                {"stage_before": stage_after_play, "stage_after": stage_after_resume, "score_before": score_after_play, "score_after": score_after_resume},
            )

            # Mid-game rapid resize stress: 1280x720 -> 390x844 -> 720x720 -> 390x844 -> 1280x720
            pre_resize_score = int(page_l.locator("#hud-score").inner_text().replace(",", "") or "0")
            pre_resize_stage = page_l.locator("#hud-stage-tag").inner_text()
            page_l.set_viewport_size({"width": 390, "height": 844})
            page_l.wait_for_timeout(120)
            bar_on_portrait = page_l.locator(".hud-bar").count() == 1
            page_l.set_viewport_size({"width": 720, "height": 720})
            page_l.wait_for_timeout(120)
            page_l.set_viewport_size({"width": 390, "height": 844})
            page_l.wait_for_timeout(120)
            page_l.set_viewport_size({"width": 1280, "height": 720})
            page_l.wait_for_timeout(250)
            wing_restored = page_l.locator(".hud-wing-left").count() == 1
            post_resize_score = int(page_l.locator("#hud-score").inner_text().replace(",", "") or "0")
            post_resize_stage = page_l.locator("#hud-stage-tag").inner_text()
            resize_hud_issues = check_layout_overflow(page_l, 1280, 720, [".hud-wing-left", ".hud-wing-right", "#btn-hud-pause", "#hud-score"])
            add_test(
                "Dynamic rapid mid-game resize (1280x720 -> 390x844 -> 720x720 -> 1280x720)",
                bar_on_portrait and wing_restored and post_resize_score >= pre_resize_score and post_resize_stage == pre_resize_stage and not resize_hud_issues,
                {"bar_on_portrait": bar_on_portrait, "wing_restored": wing_restored, "pre_score": pre_resize_score, "post_score": post_resize_score, "pre_stage": pre_resize_stage, "post_stage": post_resize_stage, "issues": resize_hud_issues},
            )

            # Extended play loop (5s) + JS heap measurement
            page_l.evaluate("() => window.__qa.emitAudio(true)")
            for i in range(6):
                page_l.mouse.click(lcx + (i % 3) * 40 - 40, lcy - 10)
                page_l.wait_for_timeout(450)
                page_l.keyboard.press("Space")
                page_l.wait_for_timeout(200)
            heap_l = sample_cdp_heap_mb(cdp_l)
            perf_mem = page_l.evaluate("() => performance.memory ? { usedMB: +(performance.memory.usedJSHeapSize/1048576).toFixed(2), totalMB: +(performance.memory.totalJSHeapSize/1048576).toFixed(2) } : null")

            add_test(
                "JS heap usage well under 512 MB",
                heap_l["js_heap_used_mb"] < 512 and report["metrics"]["portrait"]["js_heap_used_mb"] < 512,
                {"landscape": heap_l, "portrait": report["metrics"]["portrait"], "perf_memory": perf_mem},
            )

            unhandled_l = page_l.evaluate("() => window.__qaUnhandled || []")
            add_test(
                "Landscape (1280x720) zero errors / 404s / unexpected external requests",
                not mon_l["console_errors"] and not mon_l["page_errors"] and not unhandled_l and not mon_l["http_errors"] and not mon_l["failed_requests"] and not mon_l["external_requests"],
                {**mon_l, "unhandled": unhandled_l},
            )
            report["metrics"]["landscape"] = {
                "load_ms": load_ms_l,
                **heap_l,
                "first_frame_ms": round(qa_l["timestamps"]["firstFrameReady"] or 0, 1),
                "game_ready_ms": round(qa_l["timestamps"]["gameReady"] or 0, 1),
            }
            ctx_l.close()

            # ===================== PASS D: Delayed loadData (2.5s) in Real Chrome =====================
            seeded_save = json.dumps({
                "v": 1, "u": 5,
                "sb": [5000, 3200, 1800, 0] + [0] * 20,
                "st": [3, 2, 1, 0] + [0] * 20,
                "eb": 900, "ew": 3, "cc": False, "sp": 1,
                "cfg": {"music": True, "sfx": True, "haptics": True, "highContrast": False},
                "stats": {"banks": 5, "maxChain": 3},
            })
            ctx_d = browser.new_context(viewport={"width": 1280, "height": 720})
            ctx_d.add_init_script(INIT_SPY_JS)
            ctx_d.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js(initial_save=seeded_save, load_delay_ms=2500)))
            page_d = ctx_d.new_page()
            mon_d = attach_monitors(page_d, base_host)
            page_d.goto(base_url, wait_until="domcontentloaded")
            qa_d = wait_for_game_ready(page_d, timeout_ms=12000)
            subtitle_d = page_d.locator(".menu-subtitle").inner_text()
            endless_unlocked_d = not page_d.locator("#btn-endless").is_disabled()
            add_test(
                "Real Chrome delayed loadData(2.5s): firstFrameReady early, gameReady after load, zero early saveData, cloud state loaded",
                qa_d["timestamps"]["firstFrameReady"] < 1500
                and qa_d["timestamps"]["gameReady"] >= qa_d["timestamps"]["loadDataEnd"]
                and qa_d["timestamps"]["loadDataEnd"] >= 2400
                and len(qa_d["calls"]["saveData"]) == 0
                and endless_unlocked_d
                and "6 / 120" in subtitle_d,
                {"timestamps": qa_d["timestamps"], "saveData_calls": len(qa_d["calls"]["saveData"]), "subtitle": subtitle_d, "endless_unlocked": endless_unlocked_d},
            )
            ctx_d.close()

            # ===================== PASS E: Double loadData() failure in Real Chrome =====================
            ctx_f = browser.new_context(viewport={"width": 1280, "height": 720})
            ctx_f.add_init_script(INIT_SPY_JS)
            ctx_f.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js(fail_load_times=2)))
            page_f = ctx_f.new_page()
            mon_f = attach_monitors(page_f, base_host)
            page_f.goto(base_url, wait_until="domcontentloaded")
            qa_f = wait_for_game_ready(page_f)
            page_f.click("#btn-settings")
            page_f.click("#tog-music")
            page_f.wait_for_timeout(700)
            saves_after_double_fail = page_f.evaluate("() => window.__qa.calls.saveData.length")
            log_errs_f = page_f.evaluate("() => window.__qa.calls.logError")
            add_test(
                "Real Chrome double loadData() failure: boots cleanly, never calls saveData()",
                saves_after_double_fail == 0 and log_errs_f == 2 and not mon_f["page_errors"] and not mon_f["console_errors"],
                {"saves_after_double_fail": saves_after_double_fail, "logError_calls": log_errs_f, "console_errors": mon_f["console_errors"]},
            )
            ctx_f.close()

            # ===================== PASS F: Corrupt JSON cloud save in Real Chrome =====================
            ctx_c = browser.new_context(viewport={"width": 1280, "height": 720})
            ctx_c.add_init_script(INIT_SPY_JS)
            ctx_c.route(YT_SDK_URL, make_route_handler(make_mock_sdk_js(initial_save="{corrupt json!!")))
            page_c = ctx_c.new_page()
            mon_c = attach_monitors(page_c, base_host)
            page_c.goto(base_url, wait_until="domcontentloaded")
            qa_c = wait_for_game_ready(page_c)
            add_test(
                "Real Chrome corrupt JSON save: boots cleanly without exceptions",
                qa_c["calls"]["logError"] == 1 and not mon_c["page_errors"] and not mon_c["console_errors"],
                {"logError_calls": qa_c["calls"]["logError"], "console_errors": mon_c["console_errors"], "page_errors": mon_c["page_errors"]},
            )
            ctx_c.close()

            browser.close()
    finally:
        server.shutdown()
        server.server_close()

    total = len(report["tests"])
    passed = sum(1 for t in report["tests"] if t["status"] == "PASS")
    report["summary"] = {"total": total, "passed": passed, "failed": total - passed}

    out_json = QA_DIR / "e2e_report.json"
    out_json.write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
