// Shared by the Monte Carlo illustrations on the home page.
const pdmp = (() => {
  "use strict";

  // A repeatable stream of open-interval uniforms (Mulberry32).
  function stream(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let z = Math.imul(seed ^ (seed >>> 15), seed | 1);
      z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
      return (((z ^ (z >>> 14)) >>> 0) + 0.5) / 4294967296;
    };
  }

  function gaussian(d, random) {
    const x = new Float64Array(d);
    for (let i = 0; i < d; i += 2) {
      const r = Math.sqrt(-2 * Math.log(random()));
      const a = 2 * Math.PI * random();
      x[i] = r * Math.cos(a);
      x[i + 1] = r * Math.sin(a);
    }
    return x;
  }

  function dot(x, y) {
    let sum = 0;
    for (let i = 0; i < x.length; ++i) sum += x[i] * y[i];
    return sum;
  }

  function unit(x) {
    const norm = Math.sqrt(dot(x, x));
    return x.map(value => value / norm);
  }

  function tangent(v, n) {
    const radial = dot(v, n);
    return v.map((value, i) => value - radial * n[i]);
  }

  // Unit-speed FECMC, Shiba & Kamatani (2026), §2.4, eq. (2.7).
  function bounce(x, v, random) {
    const d = x.length;
    const n = unit(x);
    let u = tangent(v, n);
    if (dot(u, u) < 1e-20) u = tangent(gaussian(d, random), n);
    u = unit(u);

    // PDMPFlux orthogonal switch: swapping two random tangent axes is
    // reflection in their normalized difference. Preserve the forward sign.
    if (d > 2 && random() < 0.05) {
      const axis = unit(tangent(gaussian(d, random), n));
      const a = dot(u, axis);
      const sign = 1 - 2 * a * a < 0 ? -1 : 1;
      u = u.map((value, i) => sign * (value - 2 * a * axis[i]));
    }

    const s = Math.log(random()) / (d - 1);
    const parallel = -Math.sqrt(-Math.expm1(2 * s));
    const perpendicular = Math.exp(s);
    return u.map((value, i) => perpendicular * value + parallel * n[i]);
  }

  // For a standard Gaussian, integrate the bounce rate [slope + speed² t]₊.
  function bounceTime(slope, random, speed = 1) {
    if (speed === 0) return Infinity;
    const a = slope / speed;
    return (Math.sqrt(Math.max(0, a) ** 2 - 2 * Math.log(random())) - a) / speed;
  }

  // Pause off screen, and let readers who prefer reduced motion start with a still.
  function player(root, { draw, end, seconds, intro = end }) {
    const button = root.querySelector(".pdmp-play");
    const step = root.querySelector(".pdmp-step");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let time = reduced.matches ? intro : 0;
    let playing = !reduced.matches, visible = false, stop = intro;
    let frame, previous, singleStep = false;

    function tick(now) {
      // Give readers more time to see the two updates when stepping by hand.
      const elapsed = previous === undefined ? 0 : (now - previous) / 1000;
      time = Math.min(stop, time + elapsed * end / seconds * (singleStep ? 0.5 : 1));
      previous = now;
      draw(time);
      if (time === stop) {
        playing = false;
        playback();
      } else {
        frame = requestAnimationFrame(tick);
      }
    }

    function playback() {
      cancelAnimationFrame(frame);
      previous = undefined;
      button.textContent = playing ? "Pause" : time === end ? "Replay" : "Play";
      if (step) step.disabled = time === end;
      if (playing && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }

    button.addEventListener("click", () => {
      if (time === end) time = 0;
      singleStep = false;
      stop = end;
      playing = !playing;
      if (step && !playing) {
        time = Math.round(time);
        draw(time);
      }
      playback();
    });
    // In a discrete chain the animation between two draws is only a guide.
    // Stop at an actual Gibbs draw, including when motion is disabled.
    step?.addEventListener("click", () => {
      if (singleStep && playing) time = stop;
      singleStep = true;
      stop = Math.min(end, Math.floor(time) + 1);
      playing = !reduced.matches;
      if (!playing) time = stop;
      draw(time);
      playback();
    });
    document.addEventListener("visibilitychange", playback);
    new IntersectionObserver(entries => {
      // A jump to a demo's anchor can deliver both states in one callback.
      visible = entries.at(-1).isIntersecting;
      playback();
    }).observe(root);
    playback();

    return {
      get time() { return time; },
      get playing() { return playing; },
      seek(t) {
        time = Math.max(0, Math.min(t, end));
        playing = false;
        draw(time);
        playback();
      },
      restart() {
        singleStep = false;
        if (time === end && !reduced.matches) playing = true;
        if (playing) time = 0;
        stop = end;
        playback();
      }
    };
  }

  return { stream, gaussian, dot, unit, bounce, bounceTime, player };
})();
