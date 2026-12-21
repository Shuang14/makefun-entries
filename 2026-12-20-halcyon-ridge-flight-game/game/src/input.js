// Keyboard & mouse virtual-yoke input controller.

export function createInput(canvas, callbacks) {
  const keys = new Set();
  const mouse = {
    active: false,
    normX: 0,
    normY: 0,
    clientX: 0,
    clientY: 0,
  };

  function updateMouseNorm(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    mouse.clientX = clientX - rect.left;
    mouse.clientY = clientY - rect.top;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((clientY - rect.top) / rect.height) * 2 - 1;
    const dead = 0.05;
    const applyDead = (v) => {
      if (Math.abs(v) < dead) return 0;
      return ((Math.abs(v) - dead) / (1 - dead)) * Math.sign(v);
    };
    mouse.normX = Math.max(-1, Math.min(1, applyDead(nx) * 1.35));
    mouse.normY = Math.max(-1, Math.min(1, applyDead(ny) * 1.35));
  }

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (
      [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
      ].includes(code)
    ) {
      e.preventDefault();
    }

    const firstPress = !keys.has(code);
    keys.add(code);
    if (callbacks.onAnyInteraction) callbacks.onAnyInteraction();
    if (!firstPress) return;

    if (callbacks.onKeyPress) {
      callbacks.onKeyPress(code, e.key);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    mouse.active = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (callbacks.onAnyInteraction) callbacks.onAnyInteraction();
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    const consumed = callbacks.onPointerDown ? callbacks.onPointerDown(x, y, e.button) : false;
    if (!consumed && e.button === 0) {
      mouse.active = true;
      updateMouseNorm(e.clientX, e.clientY);
    }
  });

  window.addEventListener('pointermove', (e) => {
    if (mouse.active) {
      updateMouseNorm(e.clientX, e.clientY);
    }
  });

  window.addEventListener('pointerup', () => {
    mouse.active = false;
    mouse.normX = 0;
    mouse.normY = 0;
  });

  function sampleFlightControls() {
    let throttleDelta = 0;
    if (keys.has('KeyW') || keys.has('ShiftLeft') || keys.has('ShiftRight')) {
      throttleDelta += 0.95;
    }
    if (keys.has('KeyS') || keys.has('ControlLeft') || keys.has('ControlRight')) {
      throttleDelta -= 0.95;
    }

    // Aviation stick pitch: ArrowDown pulls stick back (nose UP +1), ArrowUp pushes nose DOWN (-1)
    let pitch = 0;
    if (keys.has('ArrowDown')) pitch += 1;
    if (keys.has('ArrowUp')) pitch -= 1;

    let roll = 0;
    if (keys.has('ArrowRight')) roll += 1;
    if (keys.has('ArrowLeft')) roll -= 1;

    if (mouse.active) {
      roll = Math.max(-1, Math.min(1, roll + mouse.normX));
      pitch = Math.max(-1, Math.min(1, pitch + mouse.normY));
    }

    let yaw = 0;
    if (keys.has('KeyD')) yaw += 1;
    if (keys.has('KeyA')) yaw -= 1;

    const brake = keys.has('KeyB');

    return {
      throttleDelta,
      pitch,
      roll,
      yaw,
      brake,
      mouseActive: mouse.active,
      mouseX: mouse.normX,
      mouseY: mouse.normY,
    };
  }

  return {
    keys,
    mouse,
    sampleFlightControls,
  };
}
