/**
 * Himangshu Tie-Dye Design Studio
 * Core Application Engine
 */

(function () {
  // --- Simulation Grid Settings ---
  let SIM_W = 180;
  let SIM_H = 180;
  let GRID_SIZE = SIM_W * SIM_H;

  // --- State Variables ---
  let state = {
    fabric: 'silk',
    activeMode: 'bind', // 'bind' or 'dye'
    activeTech: 'itajime', // 'itajime', 'arashi', 'kumo', 'kanoko', etc.
    bindingTension: 0.9, // 30% to 100%
    bindingSize: 12, // 4px to 40px
    dyeColor: '#0a1d37', // Natural Indigo
    bleedRate: 5.0, // Simulation diffusion speed
    bleedFuzz: 15, // Blur radius for capillary edges
    bindings: [], // Saved resists
    dyeDrops: [], // Dye drop sources
    zoom: 1.0,
    is4KZoom: false,
    showBlueprint: false,
    activeMasterclass: null,
    masterclassStep: 0,
    savedDesigns: [],
    history: [],
    activeLayout: 'classic',
    isDirty: false,
    // Image Input Engine state
    uploadedImage: null,       // HTMLImageElement
    imageOpacity: 0.70,        // 0.0 – 1.0
    imageBlendMode: 'multiply',// CSS composite operation
    imageLoaded: false,
    // Shibori Generator state
    genTech: 'itajime',        // Active generator technique
    genIntensity: 0.60,        // 0.0 – 1.0
    genSymmetry: '4',          // '2', '4', '8', 'radial'
    // --- Randomize Traits state ---
    traitLocks: { technique: false, symmetry: false, palette: false, intensity: false, tension: false, fabric: false },
    traitAnimating: false,
    traitAnimIntervalId: null,
    intensityMin: 0.3,
    intensityMax: 0.9,
    tensionMin: 0.5,
    tensionMax: 0.98,
    // --- Gallery Modal state ---
    galleryFilter: { technique: 'all', fabric: 'all', search: '', sort: 'date-desc' },
    gallerySelected: []
  };

  // --- Telemetry Monitor Variables ---
  let lastFrameTime = performance.now();
  let frameCount = 0;
  let fps = 60;
  let renderLag = 0.5; // ms
  let simRunning = false;
  let animFrameId = null;

  // --- Canvas Elements ---
  const designCanvas = document.getElementById('designCanvas');
  const ctx = designCanvas.getContext('2d', { willReadFrequently: true });
  
  // Offscreen canvases for double buffering and texture generation
  const simCanvas = document.createElement('canvas');
  simCanvas.width = SIM_W;
  simCanvas.height = SIM_H;
  const simCtx = simCanvas.getContext('2d');

  const textureCanvas = document.createElement('canvas');
  textureCanvas.width = 512;
  textureCanvas.height = 512;
  const texCtx = textureCanvas.getContext('2d');

  // --- Grid Buffers (Double-Buffered Float32) ---
  let dyeR = new Float32Array(GRID_SIZE);
  let dyeG = new Float32Array(GRID_SIZE);
  let dyeB = new Float32Array(GRID_SIZE);
  let dyeA = new Float32Array(GRID_SIZE); // Dye saturation/water content

  let nextR = new Float32Array(GRID_SIZE);
  let nextG = new Float32Array(GRID_SIZE);
  let nextB = new Float32Array(GRID_SIZE);
  let nextA = new Float32Array(GRID_SIZE);

  let resistGrid = new Float32Array(GRID_SIZE); // 0.0 to 1.0

  // Interaction State
  let isDrawing = false;
  let drawStartX = 0;
  let drawStartY = 0;
  let lastX = 0;
  let lastY = 0;
  let currentShikariPath = [];

  // --- Masterclass Tutorial Definitions ---
  const masterclasses = [
    {
      name: 'Arashi "Indigo Storm" Stripes',
      desc: 'Traditional pole-wrapped diagonals. Recreate rain-swept sky textures on pure silk.',
      tech: 'arashi',
      fabric: 'silk',
      steps: [
        { text: 'Place at least 3 diagonal pole-wrap bindings across the canvas.', check: () => countBindings('arashi') >= 3 },
        { text: 'Switch to Dye Mode and click near the center to drop Deep Indigo dye.', check: () => state.activeMode === 'dye' && hasDyeColor('#0a1d37') },
        { text: 'Run the dye bleed simulation and watch the storm lines appear.', check: () => simRunning || state.dyeDrops.some(d => d.bleedProgress > 10) }
      ]
    },
    {
      name: 'Kumo "Sunburst" Mandala',
      desc: 'Pleated spiderweb ties forming radiating concentric circles.',
      tech: 'kumo',
      fabric: 'cotton',
      steps: [
        { text: 'Place a large Kumo spiderweb binding directly in the center of the canvas.', check: () => hasCenterBinding('kumo') },
        { text: 'Switch to Dye Mode. Drip Turmeric Gold in the center, and Madder Crimson at the outer edges.', check: () => hasDyeColor('#e2c275') && hasDyeColor('#b83b5e') },
        { text: 'Run the dye bleed and watch the colors mix into an organic orange sunburst.', check: () => simRunning || state.dyeDrops.some(d => d.bleedProgress > 15) }
      ]
    },
    {
      name: 'Traditional Rajasthani Bandhej',
      desc: 'Meticulous cluster ties including Ekdali (single dot) and Shikari (figurative designs).',
      tech: 'ekdali',
      fabric: 'linen',
      steps: [
        { text: 'Tether at least 6 tiny Ekdali dot ties around the canvas.', check: () => countBindings('ekdali') >= 6 },
        { text: 'Place at least 1 decorative Shikari contour path.', check: () => countBindings('shikari') >= 1 },
        { text: 'Switch to Dye Mode, soak the fabric with Indigo or Terracotta dye and run the simulation.', check: () => state.activeMode === 'dye' && state.dyeDrops.length > 0 }
      ]
    }
  ];

  // --- Initial Setup & Initialization ---
  function init() {
    setupDOMEventListeners();
    setupBatchGeneratorEvents();
    setupRandomizeTraitsEvents();
    setupGalleryModalEvents();
    setupCanvas();
    generateFabricTextures();
    resetSimulationGrids();
    loadSavedCollection();
    updateUIElements();
    startTelemetryLoop();
    render();
    // Restore saved layout preference
    const savedLayout = localStorage.getItem('htd_layout') || 'classic';
    applyLayout(savedLayout, false);
  }

  // Set canvas scale based on viewport bounds
  function setupCanvas() {
    const wrapper = document.querySelector('.canvas-wrapper');
    const width = parseInt(document.getElementById('selectCanvasSize').value) || 600;
    designCanvas.width = width;
    designCanvas.height = width;
    wrapper.style.width = width + 'px';
    wrapper.style.height = width + 'px';
    ctx.imageSmoothingEnabled = true;
  }

  function generateFabricTextures() {
    // Renders custom repeating patterns to represent weave texture structures
    texCtx.fillStyle = '#fbfbfb';
    texCtx.fillRect(0, 0, 512, 512);

    texCtx.strokeStyle = 'rgba(0, 0, 0, 0.05)';
    texCtx.lineWidth = 1;
    
    // Draw weaving threads
    for (let i = 0; i < 512; i += 4) {
      texCtx.beginPath();
      texCtx.moveTo(i, 0);
      texCtx.lineTo(i, 512);
      texCtx.stroke();

      texCtx.beginPath();
      texCtx.moveTo(0, i);
      texCtx.lineTo(512, i);
      texCtx.stroke();
    }

    // Add noise for cloth fibers
    for (let i = 0; i < 3000; i++) {
      let x = Math.random() * 512;
      let y = Math.random() * 512;
      let w = Math.random() * 3 + 1;
      let h = Math.random() * 2 + 1;
      texCtx.fillStyle = 'rgba(255, 255, 255, 0.15)';
      texCtx.fillRect(x, y, w, h);
    }
  }

  function resetSimulationGrids() {
    for (let i = 0; i < GRID_SIZE; i++) {
      dyeR[i] = 255;
      dyeG[i] = 255;
      dyeB[i] = 255;
      dyeA[i] = 0.0;
      resistGrid[i] = 0.0;
    }
  }

  // --- Simulation Bleed Physics (Heat Equation Diffusion + Obstacles) ---
  function stepSimulation() {
    const tStart = performance.now();
    
    // Rate of diffusion based on bleed setting and fabric type
    let rate = state.bleedRate * 0.05;
    if (state.fabric === 'silk') rate *= 1.3;
    if (state.fabric === 'hemp') rate *= 0.6;
    if (state.fabric === 'linen') rate *= 0.85;

    // Boundary constraints: dye grid size
    const w = SIM_W;
    const h = SIM_H;

    // Double buffer update
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const resVal = resistGrid[idx];

        // If a point is 100% clamped, no dye diffuses here
        if (resVal >= 0.99) {
          nextR[idx] = 255;
          nextG[idx] = 255;
          nextB[idx] = 255;
          nextA[idx] = 0;
          continue;
        }

        // Neighbors index
        const top = (y - 1) * w + x;
        const bottom = (y + 1) * w + x;
        const left = y * w + (x - 1);
        const right = y * w + (x + 1);

        // Alpha / water diffusion
        let sumA = 0;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;

        const neighbors = [top, bottom, left, right];
        for (let n of neighbors) {
          // Tension acts as a multiplier to resist dye flow between neighbors
          const resNeigh = resistGrid[n];
          const barrier = Math.max(resVal, resNeigh);
          const flowFactor = 1.0 - barrier;

          sumA += (dyeA[n] - dyeA[idx]) * flowFactor;
          
          // Color flow
          if (dyeA[n] > 0.01) {
            sumR += (dyeR[n] - dyeR[idx]) * flowFactor;
            sumG += (dyeG[n] - dyeG[idx]) * flowFactor;
            sumB += (dyeB[n] - dyeB[idx]) * flowFactor;
          }
          count++;
        }

        // Apply diffusion values
        nextA[idx] = Math.max(0, Math.min(1.0, dyeA[idx] + rate * sumA));
        
        if (nextA[idx] > 0.01) {
          nextR[idx] = Math.max(0, Math.min(255, dyeR[idx] + rate * sumR));
          nextG[idx] = Math.max(0, Math.min(255, dyeG[idx] + rate * sumG));
          nextB[idx] = Math.max(0, Math.min(255, dyeB[idx] + rate * sumB));
        } else {
          nextR[idx] = 255;
          nextG[idx] = 255;
          nextB[idx] = 255;
        }
      }
    }

    // Swap buffers
    let temp;
    temp = dyeR; dyeR = nextR; nextR = temp;
    temp = dyeG; dyeG = nextG; nextG = temp;
    temp = dyeB; dyeB = nextB; nextB = temp;
    temp = dyeA; dyeA = nextA; nextA = temp;

    // Slowly grow user placed droplets
    for (let drop of state.dyeDrops) {
      if (drop.bleedProgress < drop.maxBleed) {
        drop.bleedProgress += state.bleedRate * 0.3;
        injectDyeSource(drop.x, drop.y, drop.color, drop.bleedProgress);
      }
    }

    renderLag = performance.now() - tStart;
  }

  function injectDyeSource(cx, cy, colorHex, radius) {
    const rgb = hexToRgb(colorHex);
    if (!rgb) return;

    // Convert screen coordinates to grid coordinates
    const gx = Math.round((cx / designCanvas.width) * SIM_W);
    const gy = Math.round((cy / designCanvas.height) * SIM_H);
    const rGrid = Math.round((radius / designCanvas.width) * SIM_W);

    for (let dy = -rGrid; dy <= rGrid; dy++) {
      for (let dx = -rGrid; dx <= rGrid; dx++) {
        const x = gx + dx;
        const y = gy + dy;

        if (x >= 0 && x < SIM_W && y >= 0 && y < SIM_H) {
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= rGrid) {
            const idx = y * SIM_W + x;
            
            // Linear fade outward for drop concentration
            const falloff = 1.0 - (dist / rGrid);
            const intensity = falloff * 0.8;

            // If resist blocks it, skip or attenuate
            if (resistGrid[idx] >= 0.9) continue;

            // Dye mixing
            dyeR[idx] = (dyeR[idx] * (1 - intensity)) + (rgb.r * intensity);
            dyeG[idx] = (dyeG[idx] * (1 - intensity)) + (rgb.g * intensity);
            dyeB[idx] = (dyeB[idx] * (1 - intensity)) + (rgb.b * intensity);
            dyeA[idx] = Math.min(1.0, dyeA[idx] + intensity);
          }
        }
      }
    }
  }

  // --- Re-rasterize Bindings to Resist Grid ---
  function updateResistGrid() {
    // Reset grid
    resistGrid.fill(0.0);

    for (let b of state.bindings) {
      const tension = b.tension;
      const size = b.size;

      if (b.type === 'itajime') {
        drawGridLine(b.x1, b.y1, b.x2, b.y2, size, tension);
      } else if (b.type === 'arashi') {
        // Arashi spiral threads
        drawGridLine(b.x1, b.y1, b.x2, b.y2, size, tension);
        // Draw diagonal ripples parallel to thread
        drawDiagonalGridLines(b.x1, b.y1, b.x2, b.y2, size, tension * 0.5);
      } else if (b.type === 'kumo') {
        // Concentric rings
        drawGridCircles(b.cx, b.cy, size, tension, [20, 45, 75]);
      } else if (b.type === 'kanoko') {
        // Tight bound knot
        drawGridCircle(b.cx, b.cy, size * 2.0, tension);
        drawGridCircle(b.cx, b.cy, size * 0.8, 1.0); // center node
      } else if (b.type === 'ekdali') {
        // Tiny tight knot
        drawGridCircle(b.cx, b.cy, size * 0.8, tension);
      } else if (b.type === 'trikunti') {
        // 3 clustered dots
        const offset = size * 1.2;
        drawGridCircle(b.cx, b.cy - offset * 0.5, size * 0.6, tension);
        drawGridCircle(b.cx - offset * 0.6, b.cy + offset * 0.4, size * 0.6, tension);
        drawGridCircle(b.cx + offset * 0.6, b.cy + offset * 0.4, size * 0.6, tension);
      } else if (b.type === 'chaubundi') {
        // 4 clustered dots
        const offset = size * 0.9;
        drawGridCircle(b.cx - offset, b.cy - offset, size * 0.5, tension);
        drawGridCircle(b.cx + offset, b.cy - offset, size * 0.5, tension);
        drawGridCircle(b.cx - offset, b.cy + offset, size * 0.5, tension);
        drawGridCircle(b.cx + offset, b.cy + offset, size * 0.5, tension);
      } else if (b.type === 'shikari') {
        // Dotted contour path
        for (let pt of b.points) {
          drawGridCircle(pt.x, pt.y, size * 0.7, tension);
        }
      }
    }
  }

  // Draw line onto the low-res resist buffer
  function drawGridLine(x1, y1, x2, y2, thickness, value) {
    const gx1 = (x1 / designCanvas.width) * SIM_W;
    const gy1 = (y1 / designCanvas.height) * SIM_H;
    const gx2 = (x2 / designCanvas.width) * SIM_W;
    const gy2 = (y2 / designCanvas.height) * SIM_H;
    const gt = Math.max(1, (thickness / designCanvas.width) * SIM_W);

    // Standard Bresenham/DDA line drawing with thickness
    const steps = Math.max(Math.abs(gx2 - gx1), Math.abs(gy2 - gy1)) * 2;
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      const lx = gx1 + (gx2 - gx1) * t;
      const ly = gy1 + (gy2 - gy1) * t;

      // Draw thick points
      for (let dy = -Math.floor(gt/2); dy <= Math.floor(gt/2); dy++) {
        for (let dx = -Math.floor(gt/2); dx <= Math.floor(gt/2); dx++) {
          const px = Math.round(lx + dx);
          const py = Math.round(ly + dy);
          if (px >= 0 && px < SIM_W && py >= 0 && py < SIM_H) {
            const idx = py * SIM_W + px;
            resistGrid[idx] = Math.max(resistGrid[idx], value);
          }
        }
      }
    }
  }

  // Draw diagonal stripes representing pole pleats
  function drawDiagonalGridLines(x1, y1, x2, y2, thickness, value) {
    // Draw 3 stripes parallel to the pole-wrapping thread
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const perpAngle = angle + Math.PI / 2;
    const dist = 35; // distance between pleats

    for (let offset of [-dist, 0, dist]) {
      const ox = Math.cos(perpAngle) * offset;
      const oy = Math.sin(perpAngle) * offset;
      drawGridLine(x1 + ox, y1 + oy, x2 + ox, y2 + oy, thickness * 0.4, value);
    }
  }

  // Draw solid circle onto the resist buffer
  function drawGridCircle(cx, cy, diameter, value) {
    const gcx = (cx / designCanvas.width) * SIM_W;
    const gcy = (cy / designCanvas.height) * SIM_H;
    const gd = Math.max(1, (diameter / designCanvas.width) * SIM_W);
    const radius = gd / 2;

    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        const px = Math.round(gcx + x);
        const py = Math.round(gcy + y);
        if (px >= 0 && px < SIM_W && py >= 0 && py < SIM_H) {
          const dist = Math.sqrt(x*x + y*y);
          if (dist <= radius) {
            const idx = py * SIM_W + px;
            resistGrid[idx] = Math.max(resistGrid[idx], value);
          }
        }
      }
    }
  }

  // Draw multiple concentric rings onto the resist buffer
  function drawGridCircles(cx, cy, baseDiameter, value, ringOffsets) {
    const gcx = (cx / designCanvas.width) * SIM_W;
    const gcy = (cy / designCanvas.height) * SIM_H;
    
    for (let offset of ringOffsets) {
      const radius = ((baseDiameter + offset) / designCanvas.width) * SIM_W / 2;
      const thickness = 2; // grid pixels

      for (let y = -radius - 2; y <= radius + 2; y++) {
        for (let x = -radius - 2; x <= radius + 2; x++) {
          const px = Math.round(gcx + x);
          const py = Math.round(gcy + y);
          if (px >= 0 && px < SIM_W && py >= 0 && py < SIM_H) {
            const dist = Math.sqrt(x*x + y*y);
            if (Math.abs(dist - radius) <= thickness / 2) {
              const idx = py * SIM_W + px;
              resistGrid[idx] = Math.max(resistGrid[idx], value);
            }
          }
        }
      }
    }
  }

  // --- Rendering Loop ---
  function render() {
    // Clear display
    ctx.clearRect(0, 0, designCanvas.width, designCanvas.height);

    // 1. Draw baseline fabric background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, designCanvas.width, designCanvas.height);

    // 1b. [NEW] Composite uploaded photo as base layer (below dye)
    if (state.imageLoaded && state.uploadedImage) {
      ctx.save();
      ctx.globalAlpha = state.imageOpacity;
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(state.uploadedImage, 0, 0, designCanvas.width, designCanvas.height);
      ctx.restore();
    }

    // 2. Render dye diffusion simulation onto screen
    drawSimulationToCanvas();

    // 3. Composite fabric textures over the dyed pattern
    ctx.globalCompositeOperation = 'multiply';
    const pattern = ctx.createPattern(textureCanvas, 'repeat');
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, designCanvas.width, designCanvas.height);
    ctx.globalCompositeOperation = 'source-over';

    // 3b. [NEW] Re-composite photo over dye with selected blend mode for artistic fusion
    if (state.imageLoaded && state.uploadedImage && state.imageBlendMode !== 'source-over') {
      ctx.save();
      ctx.globalAlpha = state.imageOpacity * 0.35;
      ctx.globalCompositeOperation = state.imageBlendMode;
      ctx.drawImage(state.uploadedImage, 0, 0, designCanvas.width, designCanvas.height);
      ctx.restore();
    }

    // 4. Render Bindings overlays (Visual cords, clamps)
    if (state.activeMode === 'bind' || state.showBlueprint) {
      drawBindingsOverlays();
    }

    // 5. Draw interactive active sketch lines
    if (isDrawing && state.activeMode === 'bind') {
      drawActiveSketchOverlay();
    }

    // If 4K Preview Zoom is active, render a magnifying window
    if (state.is4KZoom) {
      render4KMagnifier();
    }
  }

  // Upscale simulation grid to screen canvas with blur cap
  function drawSimulationToCanvas() {
    const simImgData = simCtx.createImageData(SIM_W, SIM_H);
    for (let i = 0; i < GRID_SIZE; i++) {
      const pos = i * 4;
      simImgData.data[pos] = dyeR[i];     // R
      simImgData.data[pos + 1] = dyeG[i]; // G
      simImgData.data[pos + 2] = dyeB[i]; // B
      simImgData.data[pos + 3] = Math.round(dyeA[i] * 255); // Alpha
    }
    simCtx.putImageData(simImgData, 0, 0);

    // Draw to main canvas with custom blur blur factor
    ctx.save();
    ctx.filter = `blur(${state.bleedFuzz}px)`;
    ctx.drawImage(simCanvas, 0, 0, SIM_W, SIM_H, 0, 0, designCanvas.width, designCanvas.height);
    ctx.restore();
  }

  function drawBindingsOverlays() {
    ctx.save();
    
    for (let b of state.bindings) {
      const activeColor = b.type === 'itajime' ? 'rgba(194, 153, 83, 0.7)' : 'rgba(255, 255, 255, 0.85)';
      const strokeStyle = b.type === 'itajime' ? '#8b5a2b' : '#d1d5db';

      ctx.lineWidth = b.size;
      ctx.lineCap = 'round';
      ctx.strokeStyle = strokeStyle;

      if (b.type === 'itajime') {
        // Geometric Clamps - Draw wooden blocks
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        // Wooden board visual
        ctx.lineWidth = b.size * 0.6;
        ctx.strokeStyle = 'rgba(226, 194, 117, 0.7)';
        ctx.stroke();

        // Draw clamp screw nodes
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.circle(b.x1, b.y1, b.size * 0.4);
        ctx.circle(b.x2, b.y2, b.size * 0.4);
        ctx.fill();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1;
        ctx.stroke();
      } 
      else if (b.type === 'arashi') {
        // Pole helix wrap thread
        ctx.shadowColor = 'rgba(0,0,0,0.3)';
        ctx.shadowBlur = 4;
        
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();

        // Helix spiral wrapping cues (perpendicular hashes)
        const steps = 15;
        const dx = b.x2 - b.x1;
        const dy = b.y2 - b.y1;
        const len = Math.sqrt(dx*dx + dy*dy);
        const angle = Math.atan2(dy, dx);
        
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#ffffff';
        ctx.shadowBlur = 0;
        
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const px = b.x1 + dx * t;
          const py = b.y1 + dy * t;
          
          ctx.beginPath();
          ctx.moveTo(px - Math.sin(angle) * 8, py + Math.cos(angle) * 8);
          ctx.lineTo(px + Math.sin(angle) * 8, py - Math.cos(angle) * 8);
          ctx.stroke();
        }
      } 
      else if (b.type === 'kumo') {
        // Concentric spiderweb ties
        ctx.shadowColor = 'rgba(0,0,0,0.3)';
        ctx.shadowBlur = 4;

        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 2.5;

        // Draw circles
        const rings = [20, 45, 75];
        for (let r of rings) {
          ctx.beginPath();
          ctx.arc(b.cx, b.cy, b.size/2 + r, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Draw radiating pleat cords
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
          ctx.beginPath();
          ctx.moveTo(b.cx, b.cy);
          ctx.lineTo(b.cx + Math.cos(a) * (b.size/2 + 85), b.cy + Math.sin(a) * (b.size/2 + 85));
          ctx.stroke();
        }

        // Center tie knot
        ctx.fillStyle = '#f3f4f6';
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.size/2 * 0.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } 
      else if (b.type === 'kanoko') {
        // Circle cluster knot
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.size * 1.3, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#e5e7eb';
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.stroke();
      } 
      else if (b.type === 'ekdali') {
        // Bandhani dots (white tie thread around tiny point)
        ctx.strokeStyle = '#f3f4f6';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, b.size * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(b.cx, b.cy, 2, 0, Math.PI * 2);
        ctx.fill();
      } 
      else if (b.type === 'trikunti') {
        // Triangle group
        const offset = b.size * 1.2;
        drawTinyKnot(b.cx, b.cy - offset * 0.5, b.size);
        drawTinyKnot(b.cx - offset * 0.6, b.cy + offset * 0.4, b.size);
        drawTinyKnot(b.cx + offset * 0.6, b.cy + offset * 0.4, b.size);
      } 
      else if (b.type === 'chaubundi') {
        // Quad group
        const offset = b.size * 0.9;
        drawTinyKnot(b.cx - offset, b.cy - offset, b.size);
        drawTinyKnot(b.cx + offset, b.cy - offset, b.size);
        drawTinyKnot(b.cx - offset, b.cy + offset, b.size);
        drawTinyKnot(b.cx + offset, b.cy + offset, b.size);
      } 
      else if (b.type === 'shikari') {
        // Draw dashed path outline of dotted shape
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let i = 0; i < b.points.length; i++) {
          if (i === 0) ctx.moveTo(b.points[i].x, b.points[i].y);
          else ctx.lineTo(b.points[i].x, b.points[i].y);
        }
        ctx.stroke();
        ctx.setLineDash([]); // clear dash

        // Draw the dot binds along path
        for (let pt of b.points) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, b.size * 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    
    ctx.restore();
  }

  function drawTinyKnot(x, y, size) {
    ctx.strokeStyle = '#f3f4f6';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.4, 0, Math.PI * 2);
    ctx.stroke();
    
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw active drawing drag visual
  function drawActiveSketchOverlay() {
    ctx.save();
    ctx.lineWidth = state.bindingSize;
    ctx.strokeStyle = state.activeTech === 'itajime' ? 'rgba(139, 90, 43, 0.5)' : 'rgba(255, 255, 255, 0.5)';
    ctx.lineCap = 'round';

    if (state.activeTech === 'itajime' || state.activeTech === 'arashi') {
      ctx.beginPath();
      ctx.moveTo(drawStartX, drawStartY);
      ctx.lineTo(lastX, lastY);
      ctx.stroke();
    } 
    else if (state.activeTech === 'shikari') {
      ctx.beginPath();
      for (let i = 0; i < currentShikariPath.length; i++) {
        if (i === 0) ctx.moveTo(currentShikariPath[i].x, currentShikariPath[i].y);
        else ctx.lineTo(currentShikariPath[i].x, currentShikariPath[i].y);
      }
      ctx.stroke();
    }
    
    ctx.restore();
  }

  // 4K Pixel Magnifier overlay window under mouse pointer
  function render4KMagnifier() {
    // Draws a magnifying circle details displaying pixel clusters
    const mSize = 160;
    const mx = Math.max(mSize/2, Math.min(designCanvas.width - mSize/2, lastX));
    const my = Math.max(mSize/2, Math.min(designCanvas.height - mSize/2, lastY));

    ctx.save();
    
    // Circle clipping mask
    ctx.beginPath();
    ctx.arc(mx, my, mSize/2, 0, Math.PI*2);
    ctx.clip();

    // Render zoomed portion
    ctx.fillStyle = '#000';
    ctx.fillRect(mx - mSize/2, my - mSize/2, mSize, mSize);

    // Zoom factor
    const zoomFactor = 4.0;
    ctx.drawImage(
      designCanvas,
      mx - mSize / (2 * zoomFactor),
      my - mSize / (2 * zoomFactor),
      mSize / zoomFactor,
      mSize / zoomFactor,
      mx - mSize / 2,
      my - mSize / 2,
      mSize,
      mSize
    );

    // Draw grid bounds subpixels
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(mx, my, mSize/2, 0, Math.PI*2);
    ctx.stroke();

    // Crosshair target
    ctx.strokeStyle = 'rgba(226, 194, 117, 0.7)';
    ctx.beginPath();
    ctx.moveTo(mx - 8, my);
    ctx.lineTo(mx + 8, my);
    ctx.moveTo(mx, my - 8);
    ctx.lineTo(mx, my + 8);
    ctx.stroke();

    ctx.restore();
  }

  // Custom Canvas circle function wrapper
  HTMLCanvasElement.prototype.circle = function() {};
  CanvasRenderingContext2D.prototype.circle = function(x, y, r) {
    this.arc(x, y, r, 0, Math.PI * 2);
  };

  // --- Input & Gestures Event Handlers ---
  function setupDOMEventListeners() {
    // Mode toggles
    document.querySelectorAll('#modeSelector button').forEach(btn => {
      btn.addEventListener('click', function () {
        document.querySelectorAll('#modeSelector button').forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        state.activeMode = this.dataset.mode;
        
        // Toggle control panels
        if (state.activeMode === 'bind') {
          document.getElementById('bindingSection').style.display = 'block';
          document.getElementById('dyeSection').style.display = 'none';
          document.getElementById('btnRunBleed').style.display = 'none';
          document.getElementById('lblEditHint').innerText = 'Active Step: Bind Fabric with Clamps & Thread';
        } else {
          document.getElementById('bindingSection').style.display = 'none';
          document.getElementById('dyeSection').style.display = 'block';
          document.getElementById('btnRunBleed').style.display = 'inline-flex';
          document.getElementById('lblEditHint').innerText = 'Active Step: Drip Liquid Colors on Fabric';
        }
        updateUIElements();
        render();
      });
    });

    // Fabric selector
    document.querySelectorAll('.fabric-option').forEach(opt => {
      opt.addEventListener('click', function () {
        document.querySelectorAll('.fabric-option').forEach(o => o.classList.remove('active'));
        this.classList.add('active');
        state.fabric = this.dataset.fabric;
        render();
      });
    });

    // Technique categories (Shibori/Bandhani)
    document.querySelectorAll('.tabs-control button').forEach(btn => {
      btn.addEventListener('click', function () {
        const parent = this.parentElement;
        parent.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        this.classList.add('active');

        // Toggle subtabs
        if (this.dataset.tab) {
          document.querySelectorAll('.technique-pane').forEach(p => p.classList.remove('active'));
          const target = document.getElementById('pane' + capitalizeFirstLetter(this.dataset.tab));
          if (target) target.classList.add('active');

          // Auto-select first tech in the new pane
          const firstTechBtn = target.querySelector('.tech-btn');
          if (firstTechBtn) firstTechBtn.click();
        } else if (this.dataset.subtab) {
          // Right sidebar tab toggle (Guides vs Collection)
          document.querySelectorAll('.subtab-pane').forEach(p => p.classList.remove('active'));
          const target = document.getElementById('pane' + capitalizeFirstLetter(this.dataset.subtab));
          if (target) target.classList.add('active');
          document.querySelectorAll('#btnTabGuides, #btnTabCollection').forEach(b => b.classList.remove('active'));
          this.classList.add('active');
        }
      });
    });

    // Resist buttons selector
    document.querySelectorAll('.tech-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        document.querySelectorAll('.tech-btn').forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        state.activeTech = this.dataset.tech;
        
        // Update help details
        updateTechDescription();
      });
    });

    // Binding sliders
    document.getElementById('sliderBindingTension').addEventListener('input', function () {
      state.bindingTension = parseInt(this.value) / 100;
      document.getElementById('valBindingTension').innerText = this.value + '%';
    });

    document.getElementById('sliderBindingSize').addEventListener('input', function () {
      state.bindingSize = parseInt(this.value);
      document.getElementById('valBindingSize').innerText = this.value + 'px';
    });

    // Dye Pots selection
    document.querySelectorAll('.pot').forEach(pot => {
      pot.addEventListener('click', function () {
        document.querySelectorAll('.pot').forEach(p => p.classList.remove('active'));
        this.classList.add('active');
        state.dyeColor = this.dataset.color;
      });
    });

    document.getElementById('btnCustomPot').addEventListener('click', function () {
      const hex = document.getElementById('customColorPicker').value;
      state.dyeColor = hex;
      
      // Create new pot button dynamically
      const potsContainer = document.querySelector('.pots-container');
      const newPot = document.createElement('button');
      newPot.className = 'pot active';
      newPot.dataset.color = hex;
      newPot.style.backgroundColor = hex;
      newPot.title = 'Custom Dye Pot';
      
      const reflection = document.createElement('span');
      reflection.className = 'pot-reflection';
      newPot.appendChild(reflection);

      document.querySelectorAll('.pot').forEach(p => p.classList.remove('active'));
      potsContainer.insertBefore(newPot, potsContainer.querySelector('.custom-pot-adder'));
      
      newPot.addEventListener('click', function () {
        document.querySelectorAll('.pot').forEach(p => p.classList.remove('active'));
        this.classList.add('active');
        state.dyeColor = this.dataset.color;
      });
    });

    // Bleed sliders
    document.getElementById('sliderBleedRate').addEventListener('input', function () {
      state.bleedRate = parseFloat(this.value);
      document.getElementById('valBleedRate').innerText = this.value;
    });

    document.getElementById('sliderBleedFuzz').addEventListener('input', function () {
      state.bleedFuzz = parseInt(this.value);
      document.getElementById('valBleedFuzz').innerText = this.value + 'px';
      render();
    });

    // Canvas Zoom Buttons
    document.getElementById('btnZoomIn').addEventListener('click', () => {
      state.zoom = Math.min(2.0, state.zoom + 0.1);
      applyZoom();
    });
    document.getElementById('btnZoomOut').addEventListener('click', () => {
      state.zoom = Math.max(0.5, state.zoom - 0.1);
      applyZoom();
    });

    // Canvas touch/mouse bindings
    designCanvas.addEventListener('mousedown', dragStart);
    designCanvas.addEventListener('mousemove', dragMove);
    window.addEventListener('mouseup', dragEnd);

    // Support Live Touch-Binding on tablet/mobile screens
    designCanvas.addEventListener('touchstart', (e) => {
      const touch = e.touches[0];
      const mouseEvent = new MouseEvent('mousedown', {
        clientX: touch.clientX,
        clientY: touch.clientY
      });
      designCanvas.dispatchEvent(mouseEvent);
      e.preventDefault();
    }, { passive: false });

    designCanvas.addEventListener('touchmove', (e) => {
      const touch = e.touches[0];
      const mouseEvent = new MouseEvent('mousemove', {
        clientX: touch.clientX,
        clientY: touch.clientY
      });
      designCanvas.dispatchEvent(mouseEvent);
      e.preventDefault();
    }, { passive: false });

    window.addEventListener('touchend', () => {
      const mouseEvent = new MouseEvent('mouseup', {});
      window.dispatchEvent(mouseEvent);
    });

    // Reset controls
    document.getElementById('btnClearBindings').addEventListener('click', () => {
      state.bindings = [];
      updateResistGrid();
      render();
    });

    document.getElementById('btnClearDyes').addEventListener('click', () => {
      state.dyeDrops = [];
      resetSimulationGrids();
      render();
    });

    document.getElementById('btnResetCanvas').addEventListener('click', () => {
      if (confirm('Start brand new design project? This resets all bindings and dyes.')) {
        state.bindings = [];
        state.dyeDrops = [];
        state.activeMasterclass = null;
        document.getElementById('mclassTrackerBox').style.display = 'none';
        resetSimulationGrids();
        render();
      }
    });

    // Undo button
    document.getElementById('btnUndo').addEventListener('click', () => {
      if (state.activeMode === 'bind' && state.bindings.length > 0) {
        state.bindings.pop();
        updateResistGrid();
      } else if (state.activeMode === 'dye' && state.dyeDrops.length > 0) {
        state.dyeDrops.pop();
        // Recalculate simulation state from scratch by resetting and re-injecting
        resetSimulationGrids();
        for (let drop of state.dyeDrops) {
          injectDyeSource(drop.x, drop.y, drop.color, drop.bleedProgress);
        }
      }
      render();
    });

    // Run dye bleed simulation toggle
    document.getElementById('btnRunBleed').addEventListener('click', function () {
      simRunning = !simRunning;
      if (simRunning) {
        this.innerHTML = `
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
          </svg>
          Pause Simulation`;
        this.classList.remove('btn-accent');
        this.classList.add('btn-secondary');
        runSimulationLoop();
      } else {
        this.innerHTML = `
          <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="5 3 19 12 5 21 5 3"/>
          </svg>
          Run Dye Bleed`;
        this.classList.remove('btn-secondary');
        this.classList.add('btn-accent');
        cancelAnimationFrame(animFrameId);
      }
    });

    // 4K magnification inspector
    document.getElementById('chkInspector4K').addEventListener('change', function () {
      state.is4KZoom = this.checked;
      render();
    });

    // Show vector blueprint
    document.getElementById('chkBlueprintOverlay').addEventListener('change', function () {
      state.showBlueprint = this.checked;
      const overlay = document.getElementById('blueprintGridOverlay');
      overlay.style.display = this.checked ? 'block' : 'none';
      render();
    });

    // Modals bindings
    document.getElementById('btnHelp').addEventListener('click', () => {
      document.getElementById('helpModal').classList.add('active');
    });

    document.getElementById('btnHelpClose').addEventListener('click', () => {
      document.getElementById('helpModal').classList.remove('active');
    });

    // Specs modal toggling
    document.getElementById('btnExportSpecs').addEventListener('click', () => {
      document.getElementById('specModal').classList.add('active');
      drawSpecBlueprintSchematic();
      updateSpecsTable();
    });

    document.getElementById('btnSpecClose').addEventListener('click', () => {
      document.getElementById('specModal').classList.remove('active');
    });

    // Print & downloads
    document.getElementById('btnPrintSpecs').addEventListener('click', () => {
      window.print();
    });

    document.getElementById('btnSpecDownload').addEventListener('click', () => {
      // JSON spec download
      const specData = {
        studio: "Himangshu Tie-Dye Design Studio v1.0",
        fabric: state.fabric,
        tension: state.bindingTension * 100 + '%',
        bindingsCount: state.bindings.length,
        bindings: state.bindings,
        colorsUsed: getUniqueColorsUsed()
      };
      
      const blob = new Blob([JSON.stringify(specData, null, 2)], {type : 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `himangshu_blueprint_specs_${Date.now()}.json`;
      a.click();
    });

    // Export 4K PNG
    document.getElementById('btnExportPNG').addEventListener('click', () => {
      export4KMasterPNG();
    });

    // Export Vector SVG
    document.getElementById('btnExportSVG').addEventListener('click', () => {
      exportBlueprintSVG();
    });

    // Masterclasses guides list selection
    document.querySelectorAll('.btn-mclass-action').forEach(btn => {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        const card = this.closest('.masterclass-card');
        const classIdx = parseInt(card.dataset.class);
        startMasterclassGuide(classIdx);
      });
    });

    document.getElementById('btnExitMClass').addEventListener('click', () => {
      state.activeMasterclass = null;
      document.getElementById('mclassTrackerBox').style.display = 'none';
      document.querySelectorAll('.masterclass-card').forEach(c => c.classList.remove('active'));
    });

    // Saving design to library
    document.getElementById('btnSaveDesign').addEventListener('click', () => {
      const nameInput = document.getElementById('inputDesignName');
      const name = nameInput.value.trim() || 'Untitled Tie-Dye Crepe';
      
      const thumbnail = captureCanvasThumbnail();
      const design = {
        id: Date.now(),
        name: name,
        date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
        fabric: state.fabric,
        technique: state.activeTech,
        source: 'manual',
        bindings: JSON.parse(JSON.stringify(state.bindings)),
        dyeDrops: JSON.parse(JSON.stringify(state.dyeDrops)),
        dyeR: Array.from(dyeR),
        dyeG: Array.from(dyeG),
        dyeB: Array.from(dyeB),
        dyeA: Array.from(dyeA),
        thumbnail: thumbnail
      };

      state.savedDesigns.push(design);
      localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns));
      nameInput.value = '';
      clearDirty();
      loadSavedCollection();
      showToast(`✅ "${name}" saved to your studio gallery!`, 'success');

      // Auto-switch to collection tab to show the saved design
      document.getElementById('btnTabCollection').click();
    });

    // --- TOP DROPDOWN MENU EVENTS ---

    // File Menu
    document.getElementById('menuNew').addEventListener('click', () => {
      document.getElementById('btnResetCanvas').click();
    });

    document.getElementById('menuSave').addEventListener('click', () => {
      document.getElementById('btnSaveDesign').click();
    });

    document.getElementById('menuLoad').addEventListener('click', () => {
      document.getElementById('btnTabCollection').click();
    });

    document.getElementById('menuExportPNG').addEventListener('click', () => {
      document.getElementById('btnExportPNG').click();
    });

    document.getElementById('menuExportSVG').addEventListener('click', () => {
      document.getElementById('btnExportSVG').click();
    });

    document.getElementById('menuPrint').addEventListener('click', () => {
      document.getElementById('btnExportSpecs').click();
      setTimeout(() => { window.print(); }, 500);
    });

    // Edit Menu
    document.getElementById('menuUndo').addEventListener('click', () => {
      document.getElementById('btnUndo').click();
    });

    document.getElementById('menuCutBindings').addEventListener('click', () => {
      document.getElementById('btnClearBindings').click();
    });

    document.getElementById('menuWashDye').addEventListener('click', () => {
      document.getElementById('btnClearDyes').click();
    });

    document.getElementById('menuResetAll').addEventListener('click', () => {
      document.getElementById('btnResetCanvas').click();
    });

    // Design Menu
    document.querySelectorAll('.menu-tech-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const tech = this.dataset.tech;
        const isBandhani = ['ekdali', 'trikunti', 'chaubundi', 'shikari'].includes(tech);
        const tabName = isBandhani ? 'bandhani' : 'shibori';

        document.querySelector(`.tabs-control button[data-tab="${tabName}"]`).click();
        const sidebarBtn = document.querySelector(`.tech-btn[data-tech="${tech}"]`);
        if (sidebarBtn) sidebarBtn.click();
      });
    });

    // Dye Menu
    document.getElementById('menuRunBleed').addEventListener('click', () => {
      if (state.activeMode !== 'dye') {
        document.querySelector('[data-mode="dye"]').click();
      }
      document.getElementById('btnRunBleed').click();
    });

    document.querySelectorAll('.menu-color-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        const color = this.dataset.color;
        if (state.activeMode !== 'dye') {
          document.querySelector('[data-mode="dye"]').click();
        }
        const pot = document.querySelector(`.pot[data-color="${color}"]`);
        if (pot) pot.click();
      });
    });

    // View Menu
    document.getElementById('menuToggleLeft').addEventListener('click', () => {
      const leftSidebar = document.querySelector('.left-sidebar');
      const workspace = document.querySelector('.app-workspace');
      leftSidebar.classList.toggle('collapsed');
      
      const leftCollapsed = leftSidebar.classList.contains('collapsed');
      const rightCollapsed = document.querySelector('.right-sidebar').classList.contains('collapsed');
      
      updateWorkspaceGridClass(workspace, leftCollapsed, rightCollapsed);
    });

    document.getElementById('menuToggleRight').addEventListener('click', () => {
      const rightSidebar = document.querySelector('.right-sidebar');
      const workspace = document.querySelector('.app-workspace');
      rightSidebar.classList.toggle('collapsed');
      
      const leftCollapsed = document.querySelector('.left-sidebar').classList.contains('collapsed');
      const rightCollapsed = rightSidebar.classList.contains('collapsed');
      
      updateWorkspaceGridClass(workspace, leftCollapsed, rightCollapsed);
    });

    function updateWorkspaceGridClass(workspace, leftC, rightC) {
      workspace.classList.remove('left-collapsed', 'right-collapsed', 'both-collapsed');
      if (leftC && rightC) workspace.classList.add('both-collapsed');
      else if (leftC) workspace.classList.add('left-collapsed');
      else if (rightC) workspace.classList.add('right-collapsed');
    }

    document.getElementById('menuToggleBlueprint').addEventListener('click', () => {
      const chk = document.getElementById('chkBlueprintOverlay');
      chk.checked = !chk.checked;
      chk.dispatchEvent(new Event('change'));
    });

    document.getElementById('menuToggle4KZoom').addEventListener('click', () => {
      const chk = document.getElementById('chkInspector4K');
      chk.checked = !chk.checked;
      chk.dispatchEvent(new Event('change'));
    });

    document.getElementById('menuZoomIn').addEventListener('click', () => {
      document.getElementById('btnZoomIn').click();
    });

    document.getElementById('menuZoomOut').addEventListener('click', () => {
      document.getElementById('btnZoomOut').click();
    });

    document.getElementById('menuResetZoom').addEventListener('click', () => {
      state.zoom = 1.0;
      applyZoom();
    });

    // Layout Menu entries
    document.querySelectorAll('.menu-layout-btn').forEach(btn => {
      btn.addEventListener('click', function () {
        applyLayout(this.dataset.layout);
      });
    });

    document.getElementById('menuShowLayoutPanel').addEventListener('click', () => {
      openLayoutPanel();
    });

    // Layout Switcher button in header
    document.getElementById('btnLayoutSwitcher').addEventListener('click', () => {
      openLayoutPanel();
    });

    // Layout overlay close
    document.getElementById('btnLayoutClose').addEventListener('click', () => {
      closeLayoutPanel();
    });

    document.querySelector('.layout-panel-backdrop').addEventListener('click', () => {
      closeLayoutPanel();
    });

    // Layout preset cards inside panel
    document.querySelectorAll('.layout-preset-card').forEach(card => {
      card.addEventListener('click', function () {
        applyLayout(this.dataset.layout);
        setTimeout(closeLayoutPanel, 300);
      });
    });

    // Keyboard shortcuts: Alt+1 through Alt+5 for layouts, Alt+L for panel
    window.addEventListener('keydown', (e) => {
      if (!e.altKey) return;
      if (e.key === '1') { e.preventDefault(); applyLayout('classic'); }
      else if (e.key === '2') { e.preventDefault(); applyLayout('focus'); }
      else if (e.key === '3') { e.preventDefault(); applyLayout('designlab'); }
      else if (e.key === '4') { e.preventDefault(); applyLayout('inspector'); }
      else if (e.key === '5') { e.preventDefault(); applyLayout('presentation'); }
      else if (e.key === 'l' || e.key === 'L') { e.preventDefault(); openLayoutPanel(); }
    });

    // Ctrl+S shortcut to save
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        document.getElementById('btnSaveDesign').click();
      }
    });

    // Help Menu
    document.getElementById('menuHelpManual').addEventListener('click', () => {
      document.getElementById('btnHelp').click();
    });

    // --- CANVAS & GRID RESIZING EVENTS ---
    document.getElementById('selectCanvasSize').addEventListener('change', function () {
      const newWidth = parseInt(this.value);
      const wrapper = document.querySelector('.canvas-wrapper');
      designCanvas.width = newWidth;
      designCanvas.height = newWidth;
      wrapper.style.width = newWidth + 'px';
      wrapper.style.height = newWidth + 'px';
      updateResistGrid();
      render();
    });

    document.getElementById('selectGridResolution').addEventListener('change', function () {
      const newRes = parseInt(this.value);
      resizeSimulationGrid(newRes);
    });

    // ---- IMAGE INPUT ENGINE EVENTS ----
    const imageDropzone = document.getElementById('imageDropzone');
    const imageFileInput = document.getElementById('imageFileInput');

    imageDropzone.addEventListener('click', (e) => {
      if (e.target.id !== 'btnRemoveImage') imageFileInput.click();
    });

    imageFileInput.addEventListener('change', function () {
      if (this.files && this.files[0]) loadImageFromFile(this.files[0]);
    });

    // Drag-and-drop onto dropzone
    imageDropzone.addEventListener('dragover', (e) => { e.preventDefault(); imageDropzone.classList.add('dragover'); });
    imageDropzone.addEventListener('dragleave', () => imageDropzone.classList.remove('dragover'));
    imageDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      imageDropzone.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (file) loadImageFromFile(file);
    });

    document.getElementById('btnRemoveImage').addEventListener('click', (e) => {
      e.stopPropagation();
      removeUploadedImage();
    });

    document.getElementById('sliderImageOpacity').addEventListener('input', function () {
      state.imageOpacity = parseInt(this.value) / 100;
      document.getElementById('valImageOpacity').innerText = this.value + '%';
      render();
    });

    document.getElementById('selectBlendMode').addEventListener('change', function () {
      state.imageBlendMode = this.value;
      render();
    });

    document.getElementById('btnApplyShiboriToImage').addEventListener('click', () => {
      applyShiboriEffectToImage();
    });

    // ---- SHIBORI GENERATOR EVENTS ----
    document.querySelectorAll('.gen-pill').forEach(pill => {
      pill.addEventListener('click', function () {
        document.querySelectorAll('.gen-pill').forEach(p => p.classList.remove('active'));
        this.classList.add('active');
        state.genTech = this.dataset.gentech;
      });
    });

    document.getElementById('sliderPatternIntensity').addEventListener('input', function () {
      state.genIntensity = parseInt(this.value) / 100;
      document.getElementById('valPatternIntensity').innerText = this.value + '%';
    });

    document.getElementById('selectSymmetry').addEventListener('change', function () {
      state.genSymmetry = this.value;
    });

    document.getElementById('btnGenerateShibori').addEventListener('click', () => {
      generateShiboriPattern(state.genTech, state.genSymmetry, state.genIntensity);
    });

    document.getElementById('btnRandomizeShibori').addEventListener('click', () => {
      // Randomize all generator params
      const techs = ['itajime', 'arashi', 'kumo', 'kanoko'];
      const symmetries = ['2', '4', '8', 'radial'];
      const randomTech = techs[Math.floor(Math.random() * techs.length)];
      const randomSymmetry = symmetries[Math.floor(Math.random() * symmetries.length)];
      const randomIntensity = 0.3 + Math.random() * 0.65;

      state.genTech = randomTech;
      state.genSymmetry = randomSymmetry;
      state.genIntensity = randomIntensity;

      // Update UI to reflect randomized values
      document.querySelectorAll('.gen-pill').forEach(p => p.classList.toggle('active', p.dataset.gentech === randomTech));
      document.getElementById('sliderPatternIntensity').value = Math.round(randomIntensity * 100);
      document.getElementById('valPatternIntensity').innerText = Math.round(randomIntensity * 100) + '%';
      document.getElementById('selectSymmetry').value = randomSymmetry;

      generateShiboriPattern(randomTech, randomSymmetry, randomIntensity);
    });

    // Quick Shibori button in canvas toolbar
    document.getElementById('btnQuickShibori').addEventListener('click', () => {
      generateShiboriPattern(state.genTech, state.genSymmetry, state.genIntensity);
    });
  }

  // --- Zoom logic ---
  function applyZoom() {
    document.getElementById('lblZoomLevel').innerText = Math.round(state.zoom * 100) + '%';
    designCanvas.style.transform = `scale(${state.zoom})`;
    designCanvas.style.transformOrigin = 'center center';
  }

  // ============================================================
  // IMAGE INPUT ENGINE
  // ============================================================

  function loadImageFromFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('Please upload a valid image file (PNG, JPG, WEBP).', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = function (e) {
      const img = new Image();
      img.onload = function () {
        state.uploadedImage = img;
        state.imageLoaded = true;
        document.getElementById('dropzoneInner').style.display = 'none';
        document.getElementById('dropzonePreview').style.display = 'flex';
        document.getElementById('imagePreviewThumb').src = e.target.result;
        const fname = file.name.length > 22 ? file.name.substring(0, 22) + '\u2026' : file.name;
        document.getElementById('imagePreviewName').textContent = fname;
        document.getElementById('imageControls').style.display = 'block';
        render();
        showToast(`\ud83d\udcf8 Image <strong>"${file.name}"</strong> loaded! Adjust blend and apply Shibori effect.`, 'success');
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function removeUploadedImage() {
    state.uploadedImage = null;
    state.imageLoaded = false;
    document.getElementById('dropzoneInner').style.display = 'flex';
    document.getElementById('dropzonePreview').style.display = 'none';
    document.getElementById('imageControls').style.display = 'none';
    document.getElementById('imageFileInput').value = '';
    render();
    showToast('Image removed from canvas.', 'info');
  }

  /**
   * Applies Shibori tie-dye colorization directly to uploaded image pixels.
   * Resist areas stay near-original; open fabric areas get dye color blended in.
   */
  function applyShiboriEffectToImage() {
    if (!state.imageLoaded || !state.uploadedImage) {
      showToast('Please load an image first before applying the Shibori effect.', 'warning');
      return;
    }
    const offCanvas = document.createElement('canvas');
    offCanvas.width = SIM_W;
    offCanvas.height = SIM_H;
    const offCtx = offCanvas.getContext('2d');
    offCtx.drawImage(state.uploadedImage, 0, 0, SIM_W, SIM_H);
    const imgData = offCtx.getImageData(0, 0, SIM_W, SIM_H);
    const pixels = imgData.data;
    const dyeRgb = hexToRgb(state.dyeColor) || { r: 10, g: 29, b: 55 };

    for (let i = 0; i < SIM_W * SIM_H; i++) {
      const px = i * 4;
      const resist = resistGrid[i];
      if (resist >= 0.8) {
        // Resist area: bleach toward white (dye cannot penetrate)
        const bleach = resist * 0.55;
        pixels[px]     = Math.round(pixels[px]     + (255 - pixels[px])     * bleach);
        pixels[px + 1] = Math.round(pixels[px + 1] + (255 - pixels[px + 1]) * bleach);
        pixels[px + 2] = Math.round(pixels[px + 2] + (255 - pixels[px + 2]) * bleach);
      } else {
        // Open / transition area: multiply image with dye color
        const partialOpen = (1.0 - resist);
        const strength = partialOpen * state.genIntensity * 0.75;
        pixels[px]     = Math.round(pixels[px]     * (1 - strength) + (pixels[px]     * dyeRgb.r / 255) * strength);
        pixels[px + 1] = Math.round(pixels[px + 1] * (1 - strength) + (pixels[px + 1] * dyeRgb.g / 255) * strength);
        pixels[px + 2] = Math.round(pixels[px + 2] * (1 - strength) + (pixels[px + 2] * dyeRgb.b / 255) * strength);
      }
    }
    offCtx.putImageData(imgData, 0, 0);
    const newImg = new Image();
    newImg.onload = function () {
      state.uploadedImage = newImg;
      document.getElementById('imagePreviewThumb').src = newImg.src;
      render();
      showToast('\u2728 Shibori tie-dye effect applied to image! Export or continue editing.', 'success');
    };
    newImg.src = offCanvas.toDataURL('image/png');
  }

  // ============================================================
  // SHIBORI AUTO PATTERN GENERATOR
  // ============================================================

  function generateShiboriPattern(tech, symmetry, intensity) {
    state.bindings = [];
    resistGrid.fill(0.0);
    const w = designCanvas.width;
    const h = designCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const tension = Math.min(0.98, 0.6 + intensity * 0.38);

    switch (tech) {
      case 'itajime':  generateItajimePattern(cx, cy, w, h, intensity, symmetry, tension);  break;
      case 'arashi':   generateArashiPattern(cx, cy, w, h, intensity, symmetry, tension);   break;
      case 'kumo':     generateKumoPattern(cx, cy, w, h, intensity, symmetry, tension);     break;
      case 'kanoko':   generateKanokoPattern(cx, cy, w, h, intensity, symmetry, tension);   break;
    }

    applySymmetryToResistGrid(symmetry);
    render();
    showToast(`\u2726 <strong>${tech.charAt(0).toUpperCase() + tech.slice(1)}</strong> Shibori pattern generated! Switch to Dye mode and apply colors.`, 'success');
    markDirty();
  }

  function generateItajimePattern(cx, cy, w, h, intensity, symmetry, tension) {
    const folds = Math.round(2 + intensity * 6);
    const clampSize = Math.max(8, w * 0.04);
    for (let i = 0; i <= folds; i++) {
      const y = (i / folds) * h;
      state.bindings.push({ type: 'itajime', x1: 0, y1: y, x2: w, y2: y, size: clampSize, tension });
    }
    for (let i = 0; i <= folds; i++) {
      const x = (i / folds) * w;
      state.bindings.push({ type: 'itajime', x1: x, y1: 0, x2: x, y2: h, size: clampSize, tension });
    }
    if (symmetry === '8' || symmetry === 'radial') {
      state.bindings.push({ type: 'itajime', x1: 0, y1: 0, x2: w, y2: h, size: clampSize * 0.8, tension });
      state.bindings.push({ type: 'itajime', x1: w, y1: 0, x2: 0, y2: h, size: clampSize * 0.8, tension });
    }
    updateResistGrid();
  }

  function generateArashiPattern(cx, cy, w, h, intensity, symmetry, tension) {
    const numStrands = Math.round(3 + intensity * 8);
    const primaryAngle = 35;
    const angleRad = (primaryAngle * Math.PI) / 180;
    const spacing = w / numStrands;
    const len = Math.sqrt(w * w + h * h);
    for (let i = -2; i < numStrands + 2; i++) {
      const offset = i * spacing;
      const cos = Math.cos(angleRad);
      const sin = Math.sin(angleRad);
      const perpX = Math.sin(angleRad) * offset;
      const perpY = -Math.cos(angleRad) * offset;
      state.bindings.push({
        type: 'arashi',
        x1: perpX - cos * len / 2, y1: cy + perpY - sin * len / 2,
        x2: perpX + cos * len,     y2: cy + perpY + sin * len,
        size: Math.max(3, w * 0.012), tension
      });
    }
    if (symmetry !== '2') {
      const numStrands2 = Math.round(numStrands * 0.6);
      const angle2Rad = (-primaryAngle * Math.PI) / 180;
      const cos2 = Math.cos(angle2Rad);
      const sin2 = Math.sin(angle2Rad);
      for (let i = -2; i < numStrands2 + 2; i++) {
        const offset2 = i * (w / numStrands2);
        const perpX2 = Math.sin(angle2Rad) * offset2;
        const perpY2 = -Math.cos(angle2Rad) * offset2;
        state.bindings.push({
          type: 'arashi',
          x1: perpX2 - cos2 * len / 2, y1: cy + perpY2 - sin2 * len / 2,
          x2: perpX2 + cos2 * len,     y2: cy + perpY2 + sin2 * len,
          size: Math.max(3, w * 0.010), tension: tension * 0.8
        });
      }
    }
    updateResistGrid();
  }

  function generateKumoPattern(cx, cy, w, h, intensity, symmetry, tension) {
    const maxRadius = Math.min(w, h) * 0.48;
    const numRings = Math.round(2 + intensity * 5);
    const ringSpacing = maxRadius / numRings;
    const primarySize = ringSpacing * 0.6;
    state.bindings.push({ type: 'kumo', cx, cy, size: primarySize, tension });

    const subCenters = [];
    if (symmetry === '4' || symmetry === '8' || symmetry === 'radial') {
      const subRadius = maxRadius * 0.45;
      const numSub = symmetry === '8' ? 8 : 4;
      for (let i = 0; i < numSub; i++) {
        const angle = (i / numSub) * Math.PI * 2 + Math.PI / numSub;
        subCenters.push({ cx: cx + Math.cos(angle) * subRadius, cy: cy + Math.sin(angle) * subRadius });
      }
    } else if (symmetry === '2') {
      subCenters.push({ cx: cx - maxRadius * 0.35, cy });
      subCenters.push({ cx: cx + maxRadius * 0.35, cy });
    }
    if (intensity > 0.3) {
      for (const sc of subCenters) {
        state.bindings.push({ type: 'kumo', cx: sc.cx, cy: sc.cy, size: primarySize * 0.55, tension });
      }
    }
    updateResistGrid();
  }

  function generateKanokoPattern(cx, cy, w, h, intensity, symmetry, tension) {
    const numKnots = Math.round(6 + intensity * 20);
    const knotSize = Math.max(6, w * 0.025);
    const margin = w * 0.05;
    const usedPositions = [];
    const minDist = knotSize * 3;
    let attempts = 0;
    while (usedPositions.length < numKnots && attempts < 500) {
      attempts++;
      let nx, ny;
      if (symmetry === 'radial' || symmetry === '4') {
        const angle = Math.random() * (Math.PI / 2);
        const dist = margin + Math.random() * (Math.min(w, h) / 2 - margin * 2);
        nx = cx + Math.cos(angle) * dist;
        ny = cy + Math.sin(angle) * dist;
      } else {
        nx = margin + Math.random() * (w - margin * 2);
        ny = margin + Math.random() * (h - margin * 2);
      }
      const tooClose = usedPositions.some(p => Math.sqrt((p.x - nx) ** 2 + (p.y - ny) ** 2) < minDist);
      if (!tooClose) {
        usedPositions.push({ x: nx, y: ny });
        state.bindings.push({ type: 'kanoko', cx: nx, cy: ny, size: knotSize * (0.7 + Math.random() * 0.6), tension });
      }
    }
    updateResistGrid();
  }

  /**
   * Mirrors the resist grid for authentic Shibori fold symmetry patterns.
   */
  function applySymmetryToResistGrid(symmetry) {
    const w = SIM_W;
    const h = SIM_H;
    if (symmetry === '2') {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < Math.floor(w / 2); x++) {
          const val = resistGrid[y * w + x];
          resistGrid[y * w + (w - 1 - x)] = Math.max(resistGrid[y * w + (w - 1 - x)], val);
        }
      }
    } else if (symmetry === '4') {
      for (let y = 0; y < Math.floor(h / 2); y++) {
        for (let x = 0; x < Math.floor(w / 2); x++) {
          const val = resistGrid[y * w + x];
          resistGrid[y * w + (w - 1 - x)]            = Math.max(resistGrid[y * w + (w - 1 - x)], val);
          resistGrid[(h - 1 - y) * w + x]            = Math.max(resistGrid[(h - 1 - y) * w + x], val);
          resistGrid[(h - 1 - y) * w + (w - 1 - x)] = Math.max(resistGrid[(h - 1 - y) * w + (w - 1 - x)], val);
        }
      }
    } else if (symmetry === '8') {
      applySymmetryToResistGrid('4');
      const minDim = Math.min(w, h);
      for (let y = 0; y < minDim; y++) {
        for (let x = y + 1; x < minDim; x++) {
          const maxVal = Math.max(resistGrid[y * w + x], resistGrid[x * w + y]);
          resistGrid[y * w + x] = maxVal;
          resistGrid[x * w + y] = maxVal;
        }
      }
    } else if (symmetry === 'radial') {
      applySymmetryToResistGrid('8');
      const halfW = Math.floor(w / 2);
      const halfH = Math.floor(h / 2);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const relX = x - halfW;
          const relY = y - halfH;
          const angle = Math.atan2(relY, relX);
          const dist  = Math.sqrt(relX * relX + relY * relY);
          let maxVal = resistGrid[y * w + x];
          for (let k = 1; k < 8; k++) {
            const a = angle + (k * Math.PI / 4);
            const sx = Math.round(halfW + Math.cos(a) * dist);
            const sy = Math.round(halfH + Math.sin(a) * dist);
            if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
              maxVal = Math.max(maxVal, resistGrid[sy * w + sx]);
            }
          }
          resistGrid[y * w + x] = maxVal;
        }
      }
    }
  }

  // --- Gesture coordinate offsets ---
  function getCanvasMouseCoords(e) {
    const rect = designCanvas.getBoundingClientRect();
    // Accounting for scale factors
    return {
      x: (e.clientX - rect.left) * (designCanvas.width / rect.width),
      y: (e.clientY - rect.top) * (designCanvas.height / rect.height)
    };
  }

  // Drag handles
  function dragStart(e) {
    isDrawing = true;
    const coords = getCanvasMouseCoords(e);
    drawStartX = coords.x;
    drawStartY = coords.y;
    lastX = coords.x;
    lastY = coords.y;

    if (state.activeMode === 'bind') {
      if (state.activeTech === 'shikari') {
        currentShikariPath = [{ x: coords.x, y: coords.y }];
      }
    } else {
      // Drip Dye directly
      const drop = {
        x: coords.x,
        y: coords.y,
        color: state.dyeColor,
        bleedProgress: 2.0,
        maxBleed: 100 + (Math.random() * 80)
      };
      state.dyeDrops.push(drop);
      injectDyeSource(coords.x, coords.y, drop.color, drop.bleedProgress);
      checkMasterclassProgress();
      markDirty();
      render();
    }
  }

  function dragMove(e) {
    if (!isDrawing) return;
    const coords = getCanvasMouseCoords(e);
    lastX = coords.x;
    lastY = coords.y;

    if (state.activeMode === 'bind') {
      if (state.activeTech === 'shikari') {
        currentShikariPath.push({ x: coords.x, y: coords.y });
      }
      render();
    } else if (state.activeMode === 'dye' && state.is4KZoom) {
      render(); // refresh loop magnifier cursor
    }
  }

  function dragEnd() {
    if (!isDrawing) return;
    isDrawing = false;

    if (state.activeMode === 'bind') {
      let newBinding = null;

      if (state.activeTech === 'itajime') {
        // Wooden Clamp line
        newBinding = {
          type: 'itajime',
          x1: drawStartX, y1: drawStartY,
          x2: lastX, y2: lastY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'arashi') {
        // Spiral thread pole binding
        newBinding = {
          type: 'arashi',
          x1: drawStartX, y1: drawStartY,
          x2: lastX, y2: lastY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'kumo') {
        // concentric circles centered at origin click
        newBinding = {
          type: 'kumo',
          cx: drawStartX, cy: drawStartY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'kanoko') {
        newBinding = {
          type: 'kanoko',
          cx: drawStartX, cy: drawStartY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'ekdali') {
        newBinding = {
          type: 'ekdali',
          cx: drawStartX, cy: drawStartY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'trikunti') {
        newBinding = {
          type: 'trikunti',
          cx: drawStartX, cy: drawStartY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'chaubundi') {
        newBinding = {
          type: 'chaubundi',
          cx: drawStartX, cy: drawStartY,
          size: state.bindingSize,
          tension: state.bindingTension
        };
      } 
      else if (state.activeTech === 'shikari') {
        newBinding = {
          type: 'shikari',
          points: currentShikariPath,
          size: state.bindingSize,
          tension: state.bindingTension
        };
        currentShikariPath = [];
      }

      if (newBinding) {
        state.bindings.push(newBinding);
        updateResistGrid();
        checkMasterclassProgress();
        markDirty();
      }
    }
    render();
  }

  // --- Real-time telemetry thread ---
  function startTelemetryLoop() {
    function telemetryTick() {
      const now = performance.now();
      frameCount++;
      
      if (now - lastFrameTime >= 1000) {
        fps = Math.round((frameCount * 1000) / (now - lastFrameTime));
        frameCount = 0;
        lastFrameTime = now;
        
        // Update Telemetry Panel displays
        document.getElementById('valFPS').innerText = fps + ' FPS';
        const fpsBar = document.getElementById('barFPS');
        fpsBar.style.width = Math.min(100, (fps / 60) * 100) + '%';
        
        // Color grading telemetry bar based on performance
        if (fps >= 45) {
          fpsBar.className = 'telemetry-bar green';
        } else if (fps >= 30) {
          fpsBar.className = 'telemetry-bar orange';
        } else {
          fpsBar.className = 'telemetry-bar red';
        }

        // Show rendering calculations warning if calculations creep too high
        const warning = document.getElementById('renderingWarning');
        const badge = document.getElementById('telemetryStatus');
        
        if (renderLag > 8.0) {
          warning.className = 'alert-box alert-warning';
          warning.innerHTML = `
            <div class="alert-title">
              <span class="alert-dot orange"></span>
              <span>Guard Active: Bleed Lag Warning</span>
            </div>
            <p class="alert-text">Capillarity diffusion grid calculations exceed 8ms limits. Render frame skip engaged.</p>
          `;
          badge.className = 'stats-badge orange';
          badge.innerHTML = `<span class="status-dot orange"></span><span>Grid throttled</span>`;
        } else {
          warning.className = 'alert-box alert-success';
          warning.innerHTML = `
            <div class="alert-title">
              <span class="alert-dot green"></span>
              <span>Canvas Guard Status: Optimal</span>
            </div>
            <p class="alert-text">Calculations are in safe viewport bounds. Dynamic draft mode is idle.</p>
          `;
          badge.className = 'stats-badge green';
          badge.innerHTML = `<span class="status-dot green"></span><span>Guard: ACTIVE</span>`;
        }

        document.getElementById('valRenderLag').innerText = renderLag.toFixed(2) + ' ms';
        
        // Est VRAM
        const pixels = state.is4KZoom ? 3840*2160 : designCanvas.width * designCanvas.height;
        const bytes = pixels * 4 * 2.5; // (rgba floats + overlays)
        const mb = bytes / (1024 * 1024);
        document.getElementById('valVRAM').innerText = mb.toFixed(1) + ' MB';
      }
      
      requestAnimationFrame(telemetryTick);
    }
    requestAnimationFrame(telemetryTick);
  }

  // --- Run active simulation loops ---
  function runSimulationLoop() {
    if (!simRunning) return;
    
    // Perform multiple grid steps per frame for smooth speed
    const subSteps = 3;
    for (let i = 0; i < subSteps; i++) {
      stepSimulation();
    }
    
    render();
    checkMasterclassProgress();
    animFrameId = requestAnimationFrame(runSimulationLoop);
  }

  // --- Masterclass Tutorial Tracker logic ---
  function startMasterclassGuide(idx) {
    state.activeMasterclass = idx;
    state.masterclassStep = 0;

    const mclass = masterclasses[idx];
    
    // Set UI elements
    document.getElementById('mclassTrackerBox').style.display = 'flex';
    document.querySelector('.tracker-active-title').innerText = mclass.name;

    // Highlight Masterclass cards
    document.querySelectorAll('.masterclass-card').forEach((c, cidx) => {
      if (cidx === idx) c.classList.add('active');
      else c.classList.remove('active');
    });

    // Populate steps
    const stepsDiv = document.querySelector('.tracker-steps');
    stepsDiv.innerHTML = '';
    mclass.steps.forEach((step, sidx) => {
      const div = document.createElement('div');
      div.className = sidx === 0 ? 'step-item active' : 'step-item';
      div.id = `mstep${sidx + 1}`;
      div.innerHTML = `
        <span class="step-num">${sidx + 1}</span>
        <span class="step-txt">${step.text}</span>
      `;
      stepsDiv.appendChild(div);
    });

    // Automate initial variables
    state.fabric = mclass.fabric;
    // Activate correct sidebar tab selector
    if (idx === 2) {
      document.querySelector('[data-tab="bandhani"]').click();
    } else {
      document.querySelector('[data-tab="shibori"]').click();
    }

    // click on correct technique button
    const targetTechBtn = document.querySelector(`[data-tech="${mclass.tech}"]`);
    if (targetTechBtn) targetTechBtn.click();

    updateUIElements();
    updateMasterclassUI();
    render();
  }

  function checkMasterclassProgress() {
    if (state.activeMasterclass === null) return;
    
    const mclass = masterclasses[state.activeMasterclass];
    const currentStep = mclass.steps[state.masterclassStep];

    if (currentStep && currentStep.check()) {
      // Mark step as completed
      const stepEl = document.getElementById(`mstep${state.masterclassStep + 1}`);
      if (stepEl) {
        stepEl.classList.remove('active');
        stepEl.classList.add('completed');
      }

      state.masterclassStep++;
      
      if (state.masterclassStep < mclass.steps.length) {
        const nextStepEl = document.getElementById(`mstep${state.masterclassStep + 1}`);
        if (nextStepEl) nextStepEl.classList.add('active');
      } else {
        // Complete masterclass
        alert(`🎉 Masterclass Completed: ${mclass.name}! You have mastered these resist folding and dye bleed mechanics.`);
        state.activeMasterclass = null;
        document.getElementById('mclassTrackerBox').style.display = 'none';
      }
      
      updateMasterclassUI();
    }
  }

  function updateMasterclassUI() {
    if (state.activeMasterclass === null) return;
    const mclass = masterclasses[state.activeMasterclass];
    const progress = (state.masterclassStep / mclass.steps.length) * 100;
    document.getElementById('mclassProgressBar').style.width = progress + '%';
  }

  // --- Local Collections Library functions ---
  function captureCanvasThumbnail() {
    // Create 120×120 offscreen canvas for thumbnail
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 120;
    thumbCanvas.height = 120;
    const thumbCtx = thumbCanvas.getContext('2d');
    thumbCtx.fillStyle = '#ffffff';
    thumbCtx.fillRect(0, 0, 120, 120);
    // Draw current canvas scaled down
    thumbCtx.drawImage(designCanvas, 0, 0, designCanvas.width, designCanvas.height, 0, 0, 120, 120);
    return thumbCanvas.toDataURL('image/png');
  }

  function showToast(msg, type = 'info', duration = 3500) {
    const toast = document.getElementById('toastNotification');
    toast.className = 'toast-notification toast-' + type + ' toast-visible';
    toast.innerHTML = msg;
    clearTimeout(toast._dismissTimer);
    toast._dismissTimer = setTimeout(() => {
      toast.classList.remove('toast-visible');
    }, duration);
  }

  function markDirty() {
    if (!state.isDirty) {
      state.isDirty = true;
      document.getElementById('unsavedIndicator').style.display = 'flex';
    }
  }

  function clearDirty() {
    state.isDirty = false;
    document.getElementById('unsavedIndicator').style.display = 'none';
  }

  // --- Layout System ---
  function applyLayout(layoutName, showFeedback = true) {
    state.activeLayout = layoutName;
    localStorage.setItem('htd_layout', layoutName);

    const workspace = document.querySelector('.app-workspace');
    const leftSidebar = document.querySelector('.left-sidebar');
    const rightSidebar = document.querySelector('.right-sidebar');
    const header = document.querySelector('.app-header');

    // Reset all collapsed/layout states
    leftSidebar.classList.remove('collapsed', 'hidden');
    rightSidebar.classList.remove('collapsed', 'hidden');
    workspace.classList.remove('left-collapsed', 'right-collapsed', 'both-collapsed', 'layout-focus', 'layout-presentation');
    header.classList.remove('header-minimal');

    switch (layoutName) {
      case 'classic':
        // Both sidebars open — default
        break;
      case 'focus':
        leftSidebar.classList.add('collapsed');
        rightSidebar.classList.add('collapsed');
        workspace.classList.add('both-collapsed', 'layout-focus');
        break;
      case 'designlab':
        rightSidebar.classList.add('collapsed');
        workspace.classList.add('right-collapsed');
        break;
      case 'inspector':
        leftSidebar.classList.add('collapsed');
        workspace.classList.add('left-collapsed');
        break;
      case 'presentation':
        leftSidebar.classList.add('collapsed');
        rightSidebar.classList.add('collapsed');
        workspace.classList.add('both-collapsed', 'layout-presentation');
        header.classList.add('header-minimal');
        break;
    }

    // Update active state on layout preset cards
    document.querySelectorAll('.layout-preset-card').forEach(card => {
      card.classList.toggle('active', card.dataset.layout === layoutName);
    });

    const layoutNames = {
      classic: 'Classic Studio',
      focus: 'Focus Mode',
      designlab: 'Design Lab',
      inspector: 'Inspector Mode',
      presentation: 'Presentation'
    };

    if (showFeedback) {
      showToast(`🖥️ Layout: <strong>${layoutNames[layoutName]}</strong>`, 'info', 2000);
    }
  }

  function openLayoutPanel() {
    const panel = document.getElementById('layoutSwitcherPanel');
    panel.style.display = 'flex';
    setTimeout(() => panel.classList.add('panel-open'), 10);
  }

  function closeLayoutPanel() {
    const panel = document.getElementById('layoutSwitcherPanel');
    panel.classList.remove('panel-open');
    setTimeout(() => { panel.style.display = 'none'; }, 300);
  }

  function loadSavedCollection() {
    const list = document.getElementById('galleryList');
    list.innerHTML = '';

    const saved = localStorage.getItem('artisan_designs');
    if (saved) {
      state.savedDesigns = JSON.parse(saved);
    } else {
      state.savedDesigns = [];
    }

    if (state.savedDesigns.length === 0) {
      list.innerHTML = '<p class="gallery-empty-msg">No designs saved yet. Create a masterpiece and save it to your local studio collection.</p>';
      return;
    }

    state.savedDesigns.forEach(design => {
      const card = document.createElement('div');
      card.className = 'gallery-card';
      const thumbHtml = design.thumbnail
        ? `<div class="gcard-thumb"><img src="${design.thumbnail}" alt="${design.name} preview" class="gcard-thumb-img"/></div>`
        : `<div class="gcard-thumb gcard-thumb-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9l5-5 5 5 4-4 4 4"/></svg></div>`;
      card.innerHTML = `
        ${thumbHtml}
        <div class="gcard-body">
          <div class="gcard-info">
            <span class="gcard-title">${design.name}</span>
            <span class="gcard-meta">
              <span class="gcard-fabric-badge">${design.fabric.toUpperCase()}</span>
              ${design.date}
            </span>
          </div>
          <div class="gcard-actions">
            <button class="btn btn-small btn-accent btn-load" data-id="${design.id}" title="Load this design">Load</button>
            <button class="btn btn-small btn-secondary btn-export-thumb" data-id="${design.id}" title="Export PNG">PNG</button>
            <button class="btn btn-small btn-danger btn-delete" data-id="${design.id}" title="Delete">Del</button>
          </div>
        </div>
      `;
      list.appendChild(card);
    });

    // Attach actions
    list.querySelectorAll('.btn-load').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const design = state.savedDesigns.find(d => d.id === id);
        if (design) {
          loadDesignToStudio(design);
        }
      });
    });

    list.querySelectorAll('.btn-export-thumb').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const design = state.savedDesigns.find(d => d.id === id);
        if (design && design.thumbnail) {
          const a = document.createElement('a');
          a.href = design.thumbnail;
          a.download = `${design.name.replace(/\s+/g, '_')}_thumbnail.png`;
          a.click();
        } else {
          showToast('No thumbnail available for this design.', 'warning');
        }
      });
    });

    list.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const design = state.savedDesigns.find(d => d.id === id);
        const name = design ? design.name : 'design';
        state.savedDesigns = state.savedDesigns.filter(d => d.id !== id);
        localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns));
        loadSavedCollection();
        showToast(`🗑️ "${name}" deleted from gallery.`, 'warning');
      });
    });
  }

  function loadDesignToStudio(design) {
    state.fabric = design.fabric;
    state.bindings = JSON.parse(JSON.stringify(design.bindings));
    state.dyeDrops = JSON.parse(JSON.stringify(design.dyeDrops));
    
    // Load Float grids
    dyeR = new Float32Array(design.dyeR);
    dyeG = new Float32Array(design.dyeG);
    dyeB = new Float32Array(design.dyeB);
    dyeA = new Float32Array(design.dyeA);

    updateResistGrid();
    updateUIElements();
    render();
    clearDirty();
    showToast(`🎨 Loaded <strong>"${design.name}"</strong> to workspace!`, 'success');
  }

  // --- Technical Schematics Blueprint Renderer ---
  function drawSpecBlueprintSchematic() {
    const canvas = document.getElementById('specPreviewCanvas');
    const sCtx = canvas.getContext('2d');
    
    sCtx.fillStyle = '#0f172a'; // dark blueprints base color
    sCtx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw grid grids lines
    sCtx.strokeStyle = 'rgba(59, 130, 246, 0.1)';
    sCtx.lineWidth = 1;
    for (let i = 0; i < canvas.width; i += 20) {
      sCtx.beginPath();
      sCtx.moveTo(i, 0); sCtx.lineTo(i, canvas.height);
      sCtx.stroke();
    }
    for (let i = 0; i < canvas.height; i += 20) {
      sCtx.beginPath();
      sCtx.moveTo(0, i); sCtx.lineTo(canvas.width, i);
      sCtx.stroke();
    }

    // Scale canvas elements down to schematic size
    const scaleX = canvas.width / designCanvas.width;
    const scaleY = canvas.height / designCanvas.height;

    sCtx.save();
    
    // Render bindings schematic vectors
    for (let b of state.bindings) {
      if (b.type === 'itajime' || b.type === 'arashi') {
        sCtx.strokeStyle = b.type === 'itajime' ? '#3b82f6' : '#60a5fa';
        sCtx.lineWidth = b.size * scaleX;
        sCtx.setLineDash(b.type === 'itajime' ? [4, 4] : [1, 3]);
        
        sCtx.beginPath();
        sCtx.moveTo(b.x1 * scaleX, b.y1 * scaleY);
        sCtx.lineTo(b.x2 * scaleX, b.y2 * scaleY);
        sCtx.stroke();
      } else if (b.type === 'kumo' || b.type === 'kanoko' || b.type === 'ekdali') {
        sCtx.strokeStyle = '#fbbf24';
        sCtx.lineWidth = 1.5;
        sCtx.setLineDash([2, 2]);

        const cx = (b.cx || b.x1 || 100) * scaleX;
        const cy = (b.cy || b.y1 || 100) * scaleY;
        const r = (b.size * 1.5) * scaleX;

        sCtx.beginPath();
        sCtx.arc(cx, cy, r, 0, Math.PI * 2);
        sCtx.stroke();
      } else if (b.type === 'trikunti' || b.type === 'chaubundi' || b.type === 'shikari') {
        sCtx.strokeStyle = '#fb923c';
        sCtx.lineWidth = 1.5;
        sCtx.setLineDash([1, 2]);

        const cx = (b.cx || 100) * scaleX;
        const cy = (b.cy || 100) * scaleY;
        
        sCtx.beginPath();
        sCtx.arc(cx, cy, b.size * 0.8 * scaleX, 0, Math.PI * 2);
        sCtx.stroke();
      }
    }
    
    sCtx.restore();
  }

  function updateSpecsTable() {
    document.getElementById('specFabricVal').innerText = state.fabric.toUpperCase() + ' Base';
    document.getElementById('specMethodVal').innerText = capitalizeFirstLetter(state.activeTech) + ' Resist';
    
    // Count ties/clamps
    const clamps = state.bindings.filter(b => b.type === 'itajime').length;
    const ropes = state.bindings.filter(b => b.type === 'arashi').length;
    const knots = state.bindings.filter(b => b.type !== 'itajime' && b.type !== 'arashi').length;
    document.getElementById('specBindingsCount').innerText = `${clamps} Clamps | ${ropes} Pole-Threads | ${knots} Knots`;
    document.getElementById('specTension').innerText = state.bindingTension * 100 + '% (High Resist)';

    // Formula dye soak details based on colors
    const uniqueColors = getUniqueColorsUsed();
    const container = document.getElementById('specDyeFormulaContainer');
    container.innerHTML = '';

    if (uniqueColors.length === 0) {
      container.innerHTML = '<span class="spec-small-text">No active dye elements applied. Dyes must be mixed first.</span>';
      return;
    }

    uniqueColors.forEach(color => {
      const dyeItem = document.createElement('div');
      dyeItem.className = 'spec-dye-item';
      
      let soakTime = '30 Mins';
      if (state.fabric === 'silk') soakTime = '15 Mins';
      if (state.fabric === 'linen') soakTime = '45 Mins';
      if (state.fabric === 'hemp') soakTime = '60 Mins';

      dyeItem.innerHTML = `
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="spec-dye-color-box" style="background-color: ${color};"></span>
          <span>Dye ${color}</span>
        </div>
        <span>Soak: ${soakTime}</span>
      `;
      container.appendChild(dyeItem);
    });

    if (state.activeMasterclass !== null) {
      document.getElementById('specGuideMatch').innerText = `Active Tutorial Match: ${masterclasses[state.activeMasterclass].name}`;
    } else {
      document.getElementById('specGuideMatch').innerText = 'Custom Studio Session (Blueprint Freehand)';
    }
  }

  // --- High-Resolution 4K Export Engine ---
  function export4KMasterPNG() {
    // Generate an offscreen canvas at 3840x2160 pixels
    const width4K = 3840;
    const height4K = 2160;
    
    const canvas4K = document.createElement('canvas');
    canvas4K.width = width4K;
    canvas4K.height = height4K;
    const ctx4K = canvas4K.getContext('2d');

    // Display a process alert
    alert('Processing high-fidelity 4K output file (3840x2160 pixels). Canvas guards are rendering subpixel passes. Please stand by...');

    // 1. Draw plain white background
    ctx4K.fillStyle = '#ffffff';
    ctx4K.fillRect(0, 0, width4K, height4K);

    // 2. Render upscaled dye simulation
    // Using high quality interpolation
    ctx4K.save();
    ctx4K.imageSmoothingEnabled = true;
    ctx4K.imageSmoothingQuality = 'high';
    
    // Scale blur relative to 4K resolution factor
    const scaleFactor = width4K / designCanvas.width;
    const blurAmount4K = state.bleedFuzz * scaleFactor * 0.7; // slight scaling reduction to keep it crisp
    ctx4K.filter = `blur(${blurAmount4K}px)`;
    ctx4K.drawImage(simCanvas, 0, 0, SIM_W, SIM_H, 0, 0, width4K, height4K);
    ctx4K.restore();

    // 3. Composite cloth fibers at 4K resolution
    ctx4K.save();
    ctx4K.globalCompositeOperation = 'multiply';
    
    // Draw repeating high-res pattern textures
    const texPattern4K = ctx4K.createPattern(textureCanvas, 'repeat');
    ctx4K.fillStyle = texPattern4K;
    ctx4K.fillRect(0, 0, width4K, height4K);
    ctx4K.restore();

    // 4. Overlap blueprint vector spec lines if toggled
    if (state.showBlueprint) {
      drawBlueprintVectorsToContext(ctx4K, scaleFactor);
    }

    // Trigger download
    const url = canvas4K.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `himangshu_tie_dye_4k_${Date.now()}.png`;
    a.click();
  }

  function drawBlueprintVectorsToContext(context, scale) {
    context.save();
    
    for (let b of state.bindings) {
      context.lineWidth = b.size * scale;
      context.lineCap = 'round';

      if (b.type === 'itajime' || b.type === 'arashi') {
        context.strokeStyle = b.type === 'itajime' ? 'rgba(59, 130, 246, 0.45)' : 'rgba(96, 165, 250, 0.45)';
        context.setLineDash(b.type === 'itajime' ? [20 * scale, 20 * scale] : [5 * scale, 15 * scale]);
        
        context.beginPath();
        context.moveTo(b.x1 * scale, b.y1 * scale);
        context.lineTo(b.x2 * scale, b.y2 * scale);
        context.stroke();
      } else {
        context.strokeStyle = 'rgba(251, 191, 36, 0.5)';
        context.lineWidth = 2 * scale;
        context.setLineDash([4 * scale, 8 * scale]);
        
        const cx = (b.cx || b.x1 || 100) * scale;
        const cy = (b.cy || b.y1 || 100) * scale;
        
        context.beginPath();
        context.arc(cx, cy, b.size * 1.8 * scale, 0, Math.PI * 2);
        context.stroke();
      }
    }
    
    context.restore();
  }

  // --- Export Vector SVG Files ---
  function exportBlueprintSVG() {
    const w = designCanvas.width;
    const h = designCanvas.height;

    let svgContent = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" height="100%">`;
    
    // Background card representing canvas board
    svgContent += `<rect width="${w}" height="${h}" fill="#0f172a"/>`;

    // Render grid background elements
    for (let i = 0; i < w; i += 50) {
      svgContent += `<line x1="${i}" y1="0" x2="${i}" y2="${h}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5"/>`;
    }
    for (let i = 0; i < h; i += 50) {
      svgContent += `<line x1="0" y1="${i}" x2="${w}" y2="${i}" stroke="rgba(255,255,255,0.05)" stroke-width="0.5"/>`;
    }

    // Add vector components
    for (let b of state.bindings) {
      if (b.type === 'itajime') {
        svgContent += `<line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="#3b82f6" stroke-width="${b.size}" stroke-dasharray="8,8" opacity="0.8"/>`;
        svgContent += `<circle cx="${b.x1}" cy="${b.y1}" r="${b.size*0.4}" fill="#475569" stroke="#000"/>`;
        svgContent += `<circle cx="${b.x2}" cy="${b.y2}" r="${b.size*0.4}" fill="#475569" stroke="#000"/>`;
      } 
      else if (b.type === 'arashi') {
        svgContent += `<line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="#60a5fa" stroke-width="${b.size}" stroke-dasharray="2,6" opacity="0.8"/>`;
      } 
      else if (b.type === 'kumo') {
        const rings = [20, 45, 75];
        for (let r of rings) {
          svgContent += `<circle cx="${b.cx}" cy="${b.cy}" r="${b.size/2 + r}" fill="none" stroke="#fbbf24" stroke-width="2" stroke-dasharray="4,4"/>`;
        }
      } 
      else if (b.type === 'kanoko' || b.type === 'ekdali') {
        svgContent += `<circle cx="${b.cx}" cy="${b.cy}" r="${b.size * 0.8}" fill="none" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="3,3"/>`;
      }
    }

    svgContent += `</svg>`;

    const blob = new Blob([svgContent], {type: 'image/svg+xml'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `himangshu_blueprint_${Date.now()}.svg`;
    a.click();
  }

  // --- Resize Simulation Buffers ---
  function resizeSimulationGrid(newRes) {
    const oldRes = SIM_W;
    SIM_W = newRes;
    SIM_H = newRes;
    GRID_SIZE = SIM_W * SIM_H;

    // Resize offscreen sim canvas
    simCanvas.width = SIM_W;
    simCanvas.height = SIM_H;

    // Reallocate buffers
    const newDyeR = new Float32Array(GRID_SIZE);
    const newDyeG = new Float32Array(GRID_SIZE);
    const newDyeB = new Float32Array(GRID_SIZE);
    const newDyeA = new Float32Array(GRID_SIZE);

    // Initialize to fabric base (white)
    for (let i = 0; i < GRID_SIZE; i++) {
      newDyeR[i] = 255;
      newDyeG[i] = 255;
      newDyeB[i] = 255;
      newDyeA[i] = 0.0;
    }

    // Bilinear map old grid dye concentrations to resized coordinates
    for (let y = 0; y < SIM_H; y++) {
      for (let x = 0; x < SIM_W; x++) {
        const oldX = Math.min(oldRes - 1, Math.floor((x / SIM_W) * oldRes));
        const oldY = Math.min(oldRes - 1, Math.floor((y / SIM_H) * oldRes));
        const oldIdx = oldY * oldRes + oldX;
        const newIdx = y * SIM_W + x;

        newDyeR[newIdx] = dyeR[oldIdx];
        newDyeG[newIdx] = dyeG[oldIdx];
        newDyeB[newIdx] = dyeB[oldIdx];
        newDyeA[newIdx] = dyeA[oldIdx];
      }
    }

    dyeR = newDyeR;
    dyeG = newDyeG;
    dyeB = newDyeB;
    dyeA = newDyeA;

    nextR = new Float32Array(GRID_SIZE);
    nextG = new Float32Array(GRID_SIZE);
    nextB = new Float32Array(GRID_SIZE);
    nextA = new Float32Array(GRID_SIZE);

    resistGrid = new Float32Array(GRID_SIZE);

    // Re-rasterize
    updateResistGrid();
    render();
  }

  // --- Helper utility functions ---
  function capitalizeFirstLetter(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : null;
  }

  function getUniqueColorsUsed() {
    const colors = [];
    for (let d of state.dyeDrops) {
      if (!colors.includes(d.color)) {
        colors.push(d.color);
      }
    }
    return colors;
  }

  function countBindings(type) {
    return state.bindings.filter(b => b.type === type).length;
  }

  function hasCenterBinding(type) {
    const cx = designCanvas.width / 2;
    const cy = designCanvas.height / 2;
    // Check if there is a binding within 50px of center
    return state.bindings.some(b => {
      if (b.type !== type) return false;
      const bx = b.cx || b.x1 || 0;
      const by = b.cy || b.y1 || 0;
      const dist = Math.sqrt((bx - cx)**2 + (by - cy)**2);
      return dist <= 50;
    });
  }

  function hasDyeColor(hex) {
    return state.dyeDrops.some(d => d.color.toLowerCase() === hex.toLowerCase());
  }

  function updateTechDescription() {
    const info = document.getElementById('techDescription');
    const name = capitalizeFirstLetter(state.activeTech);
    
    let desc = '';
    switch (state.activeTech) {
      case 'itajime':
        desc = 'Geometric clamping blocks. Click & drag straight lines across fabric to lay clamp folds.';
        break;
      case 'arashi':
        desc = 'Diagonal helix wrapping resists. Drag lines diagonally to wrap around cylinder templates.';
        break;
      case 'kumo':
        desc = 'Spiderweb concentric pleats. Click canvas to position tight radiating cord guides.';
        break;
      case 'kanoko':
        desc = 'Concentric node circles. Click canvas points to pinch fold and lock threads.';
        break;
      case 'ekdali':
        desc = 'Traditional single dot. Click points to bind tiny knots with core resists.';
        break;
      case 'trikunti':
        desc = 'Indian cluster of 3 dots. Click to bind a clover cluster motif.';
        break;
      case 'chaubundi':
        desc = 'Indian square grouping of 4 dots. Click points to insert decorative squares.';
        break;
      case 'shikari':
        desc = 'Figurative dotted resists. Drag cursor freehand to sketch outline paths of design animals or blooms.';
        break;
    }
    
    info.innerHTML = `<strong>${name} Selected:</strong> ${desc}`;
    document.getElementById('lblInteractionGuide').innerHTML = `💡 <strong>Interaction Guide:</strong> Click or drag on the canvas to place ${name} bindings.`;
  }

  function updateUIElements() {
    // Sync slider value reads
    document.getElementById('valBindingTension').innerText = Math.round(state.bindingTension * 100) + '%';
    document.getElementById('sliderBindingTension').value = state.bindingTension * 100;

    document.getElementById('valBindingSize').innerText = state.bindingSize + 'px';
    document.getElementById('sliderBindingSize').value = state.bindingSize;

    document.getElementById('valBleedRate').innerText = state.bleedRate;
    document.getElementById('sliderBleedRate').value = state.bleedRate;

    document.getElementById('valBleedFuzz').innerText = state.bleedFuzz + 'px';
    document.getElementById('sliderBleedFuzz').value = state.bleedFuzz;
  }

  // ============================================================
  // BATCH GENERATOR ENGINE
  // ============================================================

  const BATCH_TECHS_SHIBORI  = ['itajime', 'arashi', 'kumo', 'kanoko'];
  const BATCH_TECHS_BANDHANI = ['ekdali', 'trikunti', 'chaubundi', 'shikari'];
  const BATCH_TECHS_ALL      = [...BATCH_TECHS_SHIBORI, ...BATCH_TECHS_BANDHANI];
  const BATCH_FABRICS_ALL    = ['silk', 'cotton', 'linen', 'hemp'];
  const BATCH_SYMS_ALL       = ['2', '4', '8', 'radial'];

  const BATCH_PALETTES = {
    japanese: ['#0a1d37', '#1a3a5c', '#0d2951', '#163152', '#2d3436', '#2c1d11'],
    indian:   ['#b83b5e', '#e2c275', '#a64b2a', '#516043', '#c9184a', '#ffb703'],
    earth:    ['#a64b2a', '#795548', '#6d4c41', '#8d6e63', '#5d4037', '#2c1d11'],
    mono:     ['#0a1d37', '#0d2951', '#1a3a5c', '#15294d', '#0f2044', '#081730'],
    random:   ['#0a1d37', '#b83b5e', '#e2c275', '#a64b2a', '#516043', '#2c1d11', '#1a3a5c', '#c9184a', '#ffb703', '#40916c']
  };

  const TECH_DISPLAY_NAMES = {
    itajime: 'Itajime', arashi: 'Arashi', kumo: 'Kumo', kanoko: 'Kanoko',
    ekdali: 'Ekdali', trikunti: 'Trikunti', chaubundi: 'Chaubundi', shikari: 'Shikari'
  };

  const PALETTE_DISPLAY_NAMES = {
    japanese: 'Indigo', indian: 'Festive', earth: 'Earth', mono: 'Sumi', random: 'Natural'
  };

  let batchTimerId    = null;
  let batchCurrentIdx = 0;
  let batchTotalCount = 0;
  let batchOpts       = {};
  let batchIsActive   = false;
  let batchIsPaused   = false;
  let batchGeneratedIds = [];

  function setupBatchGeneratorEvents() {
    document.getElementById('btnOpenBatch').addEventListener('click', () => {
      document.getElementById('batchModal').classList.add('active');
    });
    document.getElementById('btnBatchClose').addEventListener('click', () => {
      document.getElementById('batchModal').classList.remove('active');
    });
    const slider = document.getElementById('sliderBatchCount');
    slider.addEventListener('input', function () {
      document.getElementById('valBatchCount').innerText = this.value;
      document.getElementById('batchCountDisplay').innerText = this.value;
    });
    document.getElementById('btnBatchStart').addEventListener('click', startBatch);
    document.getElementById('btnBatchPause').addEventListener('click', toggleBatchPause);
    document.getElementById('btnBatchStop').addEventListener('click', stopBatch);
    document.getElementById('btnBatchExportZIP').addEventListener('click', exportBatchZIP);
  }

  function startBatch() {
    batchTotalCount   = parseInt(document.getElementById('sliderBatchCount').value);
    batchCurrentIdx   = 0;
    batchGeneratedIds = [];
    batchIsActive     = true;
    batchIsPaused     = false;
    batchOpts = {
      mix:      document.getElementById('selectBatchMix').value,
      palette:  document.getElementById('selectBatchPalette').value,
      symmetry: document.getElementById('selectBatchSymmetry').value,
      fabric:   document.getElementById('selectBatchFabric').value
    };
    // Stop any ongoing dye simulation
    if (simRunning) { simRunning = false; cancelAnimationFrame(animFrameId); }
    // Show progress UI
    document.getElementById('batchProgressSection').style.display = 'block';
    document.getElementById('batchProgTotal').innerText   = batchTotalCount;
    document.getElementById('batchProgCurrent').innerText = 0;
    document.getElementById('batchProgressBar').style.width = '0%';
    document.getElementById('batchProgItemName').innerText  = 'Starting generation…';
    // Toggle buttons
    document.getElementById('btnBatchStart').style.display      = 'none';
    document.getElementById('btnBatchPause').style.display      = 'inline-flex';
    document.getElementById('btnBatchStop').style.display       = 'inline-flex';
    document.getElementById('btnBatchExportZIP').style.display  = 'none';
    // Clear live preview
    document.getElementById('batchPreviewGrid').innerHTML = '';
    scheduleBatchNext();
  }

  function scheduleBatchNext() {
    if (!batchIsActive || batchIsPaused) return;
    batchTimerId = setTimeout(processBatchItem, 15);
  }

  function processBatchItem() {
    if (!batchIsActive || batchIsPaused || batchCurrentIdx >= batchTotalCount) {
      if (batchCurrentIdx >= batchTotalCount && batchIsActive) onBatchComplete();
      return;
    }
    const idx = batchCurrentIdx;

    // Pick technique
    let techPool;
    if (batchOpts.mix === 'shibori')  techPool = BATCH_TECHS_SHIBORI;
    else if (batchOpts.mix === 'bandhani') techPool = BATCH_TECHS_BANDHANI;
    else if (BATCH_TECHS_ALL.includes(batchOpts.mix)) techPool = [batchOpts.mix];
    else techPool = BATCH_TECHS_ALL;
    const pickedTech = techPool[Math.floor(Math.random() * techPool.length)];

    // Pick symmetry
    const symPool  = batchOpts.symmetry === 'random' ? BATCH_SYMS_ALL : [batchOpts.symmetry];
    const pickedSym = symPool[Math.floor(Math.random() * symPool.length)];

    // Pick fabric
    const fabPool   = batchOpts.fabric === 'random' ? BATCH_FABRICS_ALL : [batchOpts.fabric];
    const pickedFabric = fabPool[Math.floor(Math.random() * fabPool.length)];
    state.fabric = pickedFabric;

    // Pick color
    const palKey    = BATCH_PALETTES[batchOpts.palette] ? batchOpts.palette : 'random';
    const palColors = BATCH_PALETTES[palKey];
    const pickedColor     = palColors[Math.floor(Math.random() * palColors.length)];
    const pickedIntensity = 0.3 + Math.random() * 0.65;

    // Reset canvas state
    state.bindings = [];
    state.dyeDrops = [];
    resetSimulationGrids();

    // Generate pattern (calls internal generators directly — no toast/markDirty)
    const w  = designCanvas.width;
    const h  = designCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const tension = Math.min(0.98, 0.6 + pickedIntensity * 0.38);

    if (BATCH_TECHS_SHIBORI.includes(pickedTech)) {
      resistGrid.fill(0.0);
      switch (pickedTech) {
        case 'itajime': generateItajimePattern(cx, cy, w, h, pickedIntensity, pickedSym, tension); break;
        case 'arashi':  generateArashiPattern(cx, cy, w, h, pickedIntensity, pickedSym, tension);  break;
        case 'kumo':    generateKumoPattern(cx, cy, w, h, pickedIntensity, pickedSym, tension);    break;
        case 'kanoko':  generateKanokoPattern(cx, cy, w, h, pickedIntensity, pickedSym, tension);  break;
      }
      applySymmetryToResistGrid(pickedSym);
    } else {
      generateBandhaniPatternBatch(pickedTech, pickedSym, pickedIntensity, tension);
    }

    // Apply dye drops
    state.dyeColor = pickedColor;
    const dropPositions = [
      { x: w * 0.5, y: h * 0.5 }, { x: w * 0.25, y: h * 0.25 }, { x: w * 0.75, y: h * 0.25 },
      { x: w * 0.25, y: h * 0.75 }, { x: w * 0.75, y: h * 0.75 }
    ];
    const numDrops = 2 + Math.floor(Math.random() * 3);
    for (let d = 0; d < numDrops; d++) {
      const pos = dropPositions[d % dropPositions.length];
      const drop = {
        x: pos.x + (Math.random() - 0.5) * w * 0.15,
        y: pos.y + (Math.random() - 0.5) * h * 0.15,
        color: pickedColor, bleedProgress: 35, maxBleed: 120
      };
      state.dyeDrops.push(drop);
      injectDyeSource(drop.x, drop.y, drop.color, drop.bleedProgress);
    }

    // Quick synchronous simulation
    for (let s = 0; s < 18; s++) stepSimulation();
    render();

    // Build auto-name
    const palLabel  = PALETTE_DISPLAY_NAMES[batchOpts.palette] || 'Art';
    const techLabel = TECH_DISPLAY_NAMES[pickedTech] || pickedTech;
    const fabLabel  = pickedFabric.charAt(0).toUpperCase() + pickedFabric.slice(1);
    const designName = `${techLabel}-${palLabel} ${fabLabel} #${String(idx + 1).padStart(3, '0')}`;

    // Save to collection
    const thumbnail = captureCanvasThumbnail();
    const design = {
      id: Date.now() + Math.floor(Math.random() * 9999),
      name: designName,
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      fabric: pickedFabric,
      technique: pickedTech,
      palette: batchOpts.palette,
      source: 'batch',
      bindings: JSON.parse(JSON.stringify(state.bindings)),
      dyeDrops: JSON.parse(JSON.stringify(state.dyeDrops)),
      dyeR: Array.from(dyeR), dyeG: Array.from(dyeG),
      dyeB: Array.from(dyeB), dyeA: Array.from(dyeA),
      thumbnail: thumbnail
    };
    state.savedDesigns.push(design);
    batchGeneratedIds.push(design.id);

    // Throttled localStorage save (every 25 items)
    if (idx % 25 === 0 || idx === batchTotalCount - 1) {
      try { localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns)); }
      catch (e) { showToast('⚠️ Storage full! Export ZIP to free space.', 'warning', 5000); }
    }

    addBatchMiniCard(thumbnail, designName, idx + 1);

    batchCurrentIdx++;
    const pct = (batchCurrentIdx / batchTotalCount) * 100;
    document.getElementById('batchProgressBar').style.width   = pct + '%';
    document.getElementById('batchProgCurrent').innerText     = batchCurrentIdx;
    document.getElementById('batchProgItemName').innerText    = designName;

    if (batchCurrentIdx < batchTotalCount) scheduleBatchNext();
    else onBatchComplete();
  }

  function addBatchMiniCard(thumb, name, num) {
    const grid = document.getElementById('batchPreviewGrid');
    const empty = grid.querySelector('.batch-preview-empty');
    if (empty) empty.remove();
    const card = document.createElement('div');
    card.className = 'batch-mini-card';
    card.title = name;
    card.innerHTML = `<img src="${thumb}" alt="${name}" class="batch-mini-img"><span class="batch-mini-num">#${String(num).padStart(3,'0')}</span>`;
    grid.appendChild(card);
    grid.scrollTop = grid.scrollHeight;
  }

  function toggleBatchPause() {
    batchIsPaused = !batchIsPaused;
    const btn = document.getElementById('btnBatchPause');
    if (batchIsPaused) {
      clearTimeout(batchTimerId);
      btn.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg> Resume`;
    } else {
      btn.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg> Pause`;
      scheduleBatchNext();
    }
  }

  function stopBatch() {
    batchIsActive = false; batchIsPaused = false; clearTimeout(batchTimerId);
    document.getElementById('btnBatchStart').style.display     = 'inline-flex';
    document.getElementById('btnBatchPause').style.display     = 'none';
    document.getElementById('btnBatchStop').style.display      = 'none';
    document.getElementById('btnBatchExportZIP').style.display = batchGeneratedIds.length > 0 ? 'inline-flex' : 'none';
    document.getElementById('batchProgItemName').innerText     = `Stopped at ${batchCurrentIdx} / ${batchTotalCount}.`;
    loadSavedCollection();
    showToast(`Batch stopped. ${batchCurrentIdx} patterns saved.`, 'info');
  }

  function onBatchComplete() {
    batchIsActive = false; clearTimeout(batchTimerId);
    document.getElementById('btnBatchStart').style.display     = 'inline-flex';
    document.getElementById('btnBatchPause').style.display     = 'none';
    document.getElementById('btnBatchStop').style.display      = 'none';
    document.getElementById('btnBatchExportZIP').style.display = 'inline-flex';
    document.getElementById('batchProgItemName').innerText     = `✅ All ${batchTotalCount} patterns generated!`;
    try { localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns)); } catch (e) {}
    loadSavedCollection();
    showToast(`🎉 Batch complete! <strong>${batchTotalCount} patterns</strong> saved to gallery.`, 'success', 5000);
  }

  async function exportBatchZIP() {
    if (typeof JSZip === 'undefined') { showToast('❌ JSZip not loaded. Check internet connection.', 'error'); return; }
    if (batchGeneratedIds.length === 0) { showToast('No batch items to export.', 'warning'); return; }
    showToast('📦 Building ZIP archive…', 'info', 8000);
    const zip = new JSZip();
    const folder = zip.folder('tie_dye_batch');
    const toExport = state.savedDesigns.filter(d => batchGeneratedIds.includes(d.id));
    for (const d of toExport) {
      if (d.thumbnail) {
        const b64 = d.thumbnail.split(',')[1];
        folder.file((d.name || 'design').replace(/[^a-zA-Z0-9_\-#]/g, '_') + '.png', b64, { base64: true });
      }
    }
    try {
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tiedye_batch_${Date.now()}.zip`;
      a.click();
      showToast(`✅ ZIP exported: ${toExport.length} patterns!`, 'success');
    } catch (e) { showToast('❌ ZIP export failed.', 'error'); }
  }

  function generateBandhaniPatternBatch(tech, symmetry, intensity, tension) {
    const w  = designCanvas.width;
    const h  = designCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    state.bindings = [];
    resistGrid.fill(0.0);

    if (['ekdali', 'trikunti', 'chaubundi'].includes(tech)) {
      const numDots = Math.round(8 + intensity * 32);
      const kSize   = Math.max(5, w * 0.022);
      const margin  = w * 0.06;
      const positions = [];
      let attempts = 0;
      while (positions.length < numDots && attempts < 1200) {
        attempts++;
        let nx, ny;
        if (symmetry === 'radial' || symmetry === '4') {
          const angle = Math.random() * (Math.PI / 2);
          const dist  = margin + Math.random() * (Math.min(w, h) * 0.45);
          nx = cx + Math.cos(angle) * dist;
          ny = cy + Math.sin(angle) * dist;
        } else {
          nx = margin + Math.random() * (w - margin * 2);
          ny = margin + Math.random() * (h - margin * 2);
        }
        if (!positions.some(p => Math.sqrt((p.x - nx) ** 2 + (p.y - ny) ** 2) < kSize * 3.5)) {
          positions.push({ x: nx, y: ny });
          state.bindings.push({ type: tech, cx: nx, cy: ny, size: kSize * (0.6 + Math.random() * 0.8), tension });
        }
      }
    } else if (tech === 'shikari') {
      const numPaths = Math.round(2 + intensity * 4);
      for (let p = 0; p < numPaths; p++) {
        const pts    = [];
        const startX = w * 0.1 + Math.random() * w * 0.8;
        const startY = h * 0.1 + Math.random() * h * 0.8;
        const numPts = 6 + Math.round(intensity * 10);
        for (let pt = 0; pt < numPts; pt++) {
          pts.push({
            x: Math.max(0, Math.min(w, startX + (Math.random() - 0.5) * w * 0.45)),
            y: Math.max(0, Math.min(h, startY + (Math.random() - 0.5) * h * 0.45))
          });
        }
        state.bindings.push({ type: 'shikari', points: pts, size: Math.max(4, w * 0.018), tension });
      }
    }
    updateResistGrid();
    applySymmetryToResistGrid(symmetry);
    render();
  }

  // ============================================================
  // RANDOMIZE TRAITS ENGINE
  // ============================================================

  function setupRandomizeTraitsEvents() {
    ['Technique', 'Symmetry', 'Palette', 'Intensity', 'Tension', 'Fabric'].forEach(trait => {
      const chk = document.getElementById('lock' + trait);
      if (!chk) return;
      chk.addEventListener('change', function () {
        state.traitLocks[trait.toLowerCase()] = this.checked;
        const hint = document.getElementById('hint' + trait);
        if (hint) {
          hint.textContent = this.checked ? '🔒 locked' : 'unlocked';
          hint.style.color = this.checked ? 'var(--accent-gold)' : '';
        }
      });
    });

    function syncIntRange() {
      let lo = parseInt(document.getElementById('sliderIntensityMin').value);
      let hi = parseInt(document.getElementById('sliderIntensityMax').value);
      if (lo > hi) { const t = lo; lo = hi; hi = t; document.getElementById('sliderIntensityMin').value = lo; document.getElementById('sliderIntensityMax').value = hi; }
      state.intensityMin = lo / 100; state.intensityMax = hi / 100;
      document.getElementById('valIntensityRange').innerText = lo + '%–' + hi + '%';
    }
    document.getElementById('sliderIntensityMin').addEventListener('input', syncIntRange);
    document.getElementById('sliderIntensityMax').addEventListener('input', syncIntRange);

    function syncTenRange() {
      let lo = parseInt(document.getElementById('sliderTensionMin').value);
      let hi = parseInt(document.getElementById('sliderTensionMax').value);
      if (lo > hi) { const t = lo; lo = hi; hi = t; document.getElementById('sliderTensionMin').value = lo; document.getElementById('sliderTensionMax').value = hi; }
      state.tensionMin = lo / 100; state.tensionMax = hi / 100;
      document.getElementById('valTensionRange').innerText = lo + '%–' + hi + '%';
    }
    document.getElementById('sliderTensionMin').addEventListener('input', syncTenRange);
    document.getElementById('sliderTensionMax').addEventListener('input', syncTenRange);

    document.getElementById('btnRandomizeAll').addEventListener('click', randomizeAllTraits);

    document.getElementById('btnAnimateTraits').addEventListener('click', function () {
      const controls = document.getElementById('traitAnimControls');
      if (state.traitAnimating) {
        stopTraitAnimation();
        controls.style.display = 'none';
        this.classList.replace('btn-accent', 'btn-secondary');
        this.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg> Animate`;
      } else {
        controls.style.display = 'block';
        startTraitAnimation(parseInt(document.getElementById('sliderAnimInterval').value) * 1000);
        this.classList.replace('btn-secondary', 'btn-accent');
        this.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg> Animating…`;
      }
    });

    document.getElementById('sliderAnimInterval').addEventListener('input', function () {
      document.getElementById('valAnimInterval').innerText = this.value + 's';
      if (state.traitAnimating) { stopTraitAnimation(); startTraitAnimation(parseInt(this.value) * 1000); }
    });

    document.getElementById('btnStopAnimation').addEventListener('click', () => {
      stopTraitAnimation();
      document.getElementById('traitAnimControls').style.display = 'none';
      const animBtn = document.getElementById('btnAnimateTraits');
      animBtn.classList.replace('btn-accent', 'btn-secondary');
      animBtn.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg> Animate`;
    });

    document.getElementById('traitsSectionHeader').addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      const body    = document.getElementById('traitsBody');
      const toggler = document.getElementById('btnTraitsToggle');
      const collapsed = body.style.display === 'none';
      body.style.display = collapsed ? 'block' : 'none';
      toggler.innerText  = collapsed ? '▼' : '▶';
    });
  }

  function randomizeAllTraits() {
    const ALL_TECHS  = ['itajime', 'arashi', 'kumo', 'kanoko', 'ekdali', 'trikunti', 'chaubundi', 'shikari'];
    const ALL_SYMS   = ['2', '4', '8', 'radial'];
    const ALL_FABS   = ['silk', 'cotton', 'linen', 'hemp'];
    const ALL_COLORS = ['#0a1d37','#b83b5e','#e2c275','#a64b2a','#516043','#2c1d11','#1a3a5c','#c9184a','#ffb703','#40916c'];

    if (!state.traitLocks.technique) {
      const newTech = ALL_TECHS[Math.floor(Math.random() * ALL_TECHS.length)];
      state.activeTech = newTech; state.genTech = newTech;
      document.querySelectorAll('.gen-pill').forEach(p => p.classList.toggle('active', p.dataset.gentech === newTech));
      document.querySelectorAll('.tech-btn').forEach(b => b.classList.toggle('active', b.dataset.tech === newTech));
      updateTechDescription();
    }
    if (!state.traitLocks.symmetry) {
      const newSym = ALL_SYMS[Math.floor(Math.random() * ALL_SYMS.length)];
      state.genSymmetry = newSym;
      document.getElementById('selectSymmetry').value = newSym;
    }
    if (!state.traitLocks.palette) {
      const newColor = ALL_COLORS[Math.floor(Math.random() * ALL_COLORS.length)];
      state.dyeColor = newColor;
      document.querySelectorAll('.pot').forEach(p => p.classList.toggle('active', p.dataset.color === newColor));
    }
    if (!state.traitLocks.intensity) {
      const range = Math.max(0.01, state.intensityMax - state.intensityMin);
      state.genIntensity = state.intensityMin + Math.random() * range;
      const pct = Math.round(state.genIntensity * 100);
      document.getElementById('sliderPatternIntensity').value = pct;
      document.getElementById('valPatternIntensity').innerText = pct + '%';
    }
    if (!state.traitLocks.tension) {
      const range = Math.max(0.01, state.tensionMax - state.tensionMin);
      state.bindingTension = state.tensionMin + Math.random() * range;
      const tenPct = Math.round(state.bindingTension * 100);
      document.getElementById('sliderBindingTension').value = tenPct;
      document.getElementById('valBindingTension').innerText = tenPct + '%';
    }
    if (!state.traitLocks.fabric) {
      const newFabric = ALL_FABS[Math.floor(Math.random() * ALL_FABS.length)];
      state.fabric = newFabric;
      document.querySelectorAll('.fabric-option').forEach(o => o.classList.toggle('active', o.dataset.fabric === newFabric));
    }

    // Reset and generate fresh pattern
    state.dyeDrops = [];
    resetSimulationGrids();
    const tech    = state.genTech;
    const w       = designCanvas.width;
    const h       = designCanvas.height;
    const cx      = w / 2;
    const cy      = h / 2;
    const tension = Math.min(0.98, 0.6 + state.genIntensity * 0.38);

    if (BATCH_TECHS_SHIBORI.includes(tech)) {
      state.bindings = []; resistGrid.fill(0.0);
      switch (tech) {
        case 'itajime': generateItajimePattern(cx, cy, w, h, state.genIntensity, state.genSymmetry, tension); break;
        case 'arashi':  generateArashiPattern(cx, cy, w, h, state.genIntensity, state.genSymmetry, tension);  break;
        case 'kumo':    generateKumoPattern(cx, cy, w, h, state.genIntensity, state.genSymmetry, tension);    break;
        case 'kanoko':  generateKanokoPattern(cx, cy, w, h, state.genIntensity, state.genSymmetry, tension);  break;
      }
      applySymmetryToResistGrid(state.genSymmetry);
    } else {
      generateBandhaniPatternBatch(tech, state.genSymmetry, state.genIntensity, tension);
    }

    // Auto-inject dye drop at center
    const drop = { x: w * 0.5, y: h * 0.5, color: state.dyeColor, bleedProgress: 28, maxBleed: 110 };
    state.dyeDrops.push(drop);
    injectDyeSource(drop.x, drop.y, drop.color, drop.bleedProgress);
    for (let s = 0; s < 6; s++) stepSimulation();
    render();
    markDirty();
  }

  function startTraitAnimation(intervalMs) {
    state.traitAnimating = true;
    state.traitAnimIntervalId = setInterval(randomizeAllTraits, intervalMs);
    showToast(`🎨 Trait animation — morphing every ${intervalMs / 1000}s`, 'info', 2000);
  }

  function stopTraitAnimation() {
    state.traitAnimating = false;
    clearInterval(state.traitAnimIntervalId);
    state.traitAnimIntervalId = null;
  }

  // ============================================================
  // FULL ARTISAN GALLERY MODAL
  // ============================================================

  function setupGalleryModalEvents() {
    document.getElementById('btnOpenGallery').addEventListener('click', openGalleryModal);
    document.getElementById('btnGalleryClose').addEventListener('click', () => {
      document.getElementById('galleryModal').classList.remove('active');
    });
    document.getElementById('gallerySearchInput').addEventListener('input', function () {
      state.galleryFilter.search = this.value.toLowerCase().trim();
      renderGalleryGrid();
    });
    document.querySelectorAll('.filter-pill').forEach(pill => {
      pill.addEventListener('click', function () {
        const type = this.dataset.filter, val = this.dataset.value;
        document.querySelectorAll(`.filter-pill[data-filter="${type}"]`).forEach(p => p.classList.remove('active'));
        this.classList.add('active');
        state.galleryFilter[type] = val;
        renderGalleryGrid();
      });
    });
    document.getElementById('gallerySort').addEventListener('change', function () {
      state.galleryFilter.sort = this.value; renderGalleryGrid();
    });
    document.getElementById('btnGallerySelectAll').addEventListener('click', () => {
      const filtered = getFilteredDesigns();
      state.gallerySelected = state.gallerySelected.length === filtered.length ? [] : filtered.map(d => d.id);
      renderGalleryGrid();
    });
    document.getElementById('btnGalleryDeleteSelected').addEventListener('click', () => {
      const count = state.gallerySelected.length;
      if (!count || !confirm(`Delete ${count} selected designs? Cannot be undone.`)) return;
      state.savedDesigns = state.savedDesigns.filter(d => !state.gallerySelected.includes(d.id));
      state.gallerySelected = [];
      try { localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns)); } catch (e) {}
      loadSavedCollection(); renderGalleryGrid();
      showToast(`${count} designs deleted.`, 'info');
    });
    document.getElementById('btnGalleryExportZIP').addEventListener('click', exportGallerySelectedZIP);
  }

  function openGalleryModal() {
    const saved = localStorage.getItem('artisan_designs');
    if (saved) { try { state.savedDesigns = JSON.parse(saved); } catch (e) {} }
    state.galleryFilter   = { technique: 'all', fabric: 'all', search: '', sort: 'date-desc' };
    state.gallerySelected = [];
    document.querySelectorAll('.filter-pill').forEach(p => p.classList.toggle('active', p.dataset.value === 'all'));
    document.getElementById('gallerySearchInput').value = '';
    document.getElementById('gallerySort').value = 'date-desc';
    document.getElementById('galleryModal').classList.add('active');
    renderGalleryGrid();
  }

  function getFilteredDesigns() {
    let designs = [...state.savedDesigns];
    const f = state.galleryFilter;
    if (f.technique !== 'all') {
      if (f.technique === 'batch') designs = designs.filter(d => d.source === 'batch');
      else designs = designs.filter(d =>
        d.technique === f.technique ||
        (Array.isArray(d.bindings) && d.bindings.some(b => b.type === f.technique))
      );
    }
    if (f.fabric !== 'all') designs = designs.filter(d => d.fabric === f.fabric);
    if (f.search) designs = designs.filter(d => d.name.toLowerCase().includes(f.search));
    if (f.sort === 'date-desc') designs.sort((a, b) => b.id - a.id);
    else if (f.sort === 'date-asc')  designs.sort((a, b) => a.id - b.id);
    else if (f.sort === 'name-asc')  designs.sort((a, b) => a.name.localeCompare(b.name));
    else if (f.sort === 'technique') designs.sort((a, b) => (a.technique || '').localeCompare(b.technique || ''));
    return designs;
  }

  function renderGalleryGrid() {
    const grid    = document.getElementById('galleryModalGrid');
    const designs = getFilteredDesigns();
    const badge   = document.getElementById('galleryCountBadge');
    if (badge) badge.innerText = `${designs.length} design${designs.length !== 1 ? 's' : ''}`;

    const hasSel = state.gallerySelected.length > 0;
    const delBtn = document.getElementById('btnGalleryDeleteSelected');
    const zipBtn = document.getElementById('btnGalleryExportZIP');
    const selBtn = document.getElementById('btnGallerySelectAll');
    if (delBtn) { delBtn.style.display = hasSel ? 'inline-flex' : 'none'; delBtn.innerText = hasSel ? `Delete (${state.gallerySelected.length})` : 'Delete'; }
    if (zipBtn) { zipBtn.style.display = hasSel ? 'inline-flex' : 'none'; zipBtn.innerText = hasSel ? `Export ZIP (${state.gallerySelected.length})` : 'Export ZIP'; }
    if (selBtn) selBtn.innerText = (hasSel && state.gallerySelected.length === designs.length) ? 'Deselect All' : 'Select All';

    if (designs.length === 0) {
      grid.innerHTML = `<div class="gallery-empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" style="width:56px;height:56px;opacity:0.2;margin-bottom:14px;"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><p>No designs match your filters.</p><p style="font-size:.76rem;opacity:.45;margin-top:6px;">Use Batch Generator to create patterns.</p></div>`;
      return;
    }
    grid.innerHTML = '';
    designs.forEach(design => {
      const isSelected = state.gallerySelected.includes(design.id);
      const techName   = design.technique ? capitalizeFirstLetter(design.technique) :
        (Array.isArray(design.bindings) && design.bindings[0] ? capitalizeFirstLetter(design.bindings[0].type) : 'Custom');
      const thumbHtml  = design.thumbnail
        ? `<img src="${design.thumbnail}" alt="${design.name}" class="gfc-img" loading="lazy">`
        : `<div class="gfc-img-empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:36px;height:36px;opacity:.3"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9l5-5 5 5 4-4 4 4"/></svg></div>`;
      const card = document.createElement('div');
      card.className = `gfc-card${isSelected ? ' gfc-selected' : ''}`;
      card.dataset.id = design.id;
      card.innerHTML = `
        <div class="gfc-thumb">
          ${thumbHtml}
          <div class="gfc-overlay">
            <label class="gfc-check-lbl" onclick="event.stopPropagation()">
              <input type="checkbox" class="gfc-chk" data-id="${design.id}" ${isSelected ? 'checked' : ''}>
              <span class="gfc-chk-box"></span>
            </label>
            ${design.source === 'batch' ? '<span class="gfc-batch-tag">BATCH</span>' : ''}
          </div>
          <div class="gfc-actions">
            <button class="gfc-btn gfc-load" data-id="${design.id}" title="Load Design">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:12px;height:12px"><path d="M5 12h14M12 5l7 7-7 7"/></svg> Load
            </button>
            <button class="gfc-btn gfc-png" data-id="${design.id}" title="Download PNG">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:12px;height:12px"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
            </button>
            <button class="gfc-btn gfc-del" data-id="${design.id}" title="Delete">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:12px;height:12px"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
            </button>
          </div>
        </div>
        <div class="gfc-info">
          <span class="gfc-name" title="${design.name}">${design.name}</span>
          <div class="gfc-meta">
            <span class="gfc-tech-badge">${techName}</span>
            <span class="gfc-fab-badge">${design.fabric ? design.fabric.toUpperCase() : ''}</span>
            <span class="gfc-date">${design.date || ''}</span>
          </div>
        </div>`;
      grid.appendChild(card);
    });

    // Wire card events
    grid.querySelectorAll('.gfc-chk').forEach(chk => {
      chk.addEventListener('change', function () {
        const id = parseInt(this.dataset.id);
        if (this.checked) { if (!state.gallerySelected.includes(id)) state.gallerySelected.push(id); }
        else { state.gallerySelected = state.gallerySelected.filter(s => s !== id); }
        const card = grid.querySelector(`.gfc-card[data-id="${id}"]`);
        if (card) card.classList.toggle('gfc-selected', this.checked);
        renderGalleryGrid();
      });
    });
    grid.querySelectorAll('.gfc-load').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const design = state.savedDesigns.find(d => d.id === id);
        if (design) { loadDesignFromGallery(design); document.getElementById('galleryModal').classList.remove('active'); }
      });
    });
    grid.querySelectorAll('.gfc-png').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const d  = state.savedDesigns.find(d => d.id === id);
        if (d && d.thumbnail) {
          const a = document.createElement('a');
          a.href = d.thumbnail;
          a.download = (d.name || 'design').replace(/[^a-zA-Z0-9_\-#]/g, '_') + '.png';
          a.click();
        }
      });
    });
    grid.querySelectorAll('.gfc-del').forEach(btn => {
      btn.addEventListener('click', function () {
        const id = parseInt(this.dataset.id);
        const d  = state.savedDesigns.find(dd => dd.id === id);
        if (!d || !confirm(`Delete "${d.name}"?`)) return;
        state.savedDesigns      = state.savedDesigns.filter(dd => dd.id !== id);
        state.gallerySelected   = state.gallerySelected.filter(s => s !== id);
        try { localStorage.setItem('artisan_designs', JSON.stringify(state.savedDesigns)); } catch (e) {}
        loadSavedCollection(); renderGalleryGrid();
        showToast('Design deleted.', 'info');
      });
    });
  }

  function loadDesignFromGallery(design) {
    state.bindings = JSON.parse(JSON.stringify(design.bindings || []));
    state.dyeDrops = JSON.parse(JSON.stringify(design.dyeDrops || []));
    state.fabric   = design.fabric || 'silk';
    if (design.dyeR && design.dyeR.length === GRID_SIZE) {
      dyeR = new Float32Array(design.dyeR); dyeG = new Float32Array(design.dyeG);
      dyeB = new Float32Array(design.dyeB); dyeA = new Float32Array(design.dyeA);
    } else { resetSimulationGrids(); }
    updateResistGrid(); updateUIElements();
    document.querySelectorAll('.fabric-option').forEach(o => o.classList.toggle('active', o.dataset.fabric === state.fabric));
    render();
    showToast(`✅ Loaded: "<strong>${design.name}</strong>"`, 'success');
  }

  async function exportGallerySelectedZIP() {
    if (typeof JSZip === 'undefined') { showToast('❌ JSZip not loaded.', 'error'); return; }
    if (!state.gallerySelected.length) return;
    showToast('📦 Building ZIP archive…', 'info', 6000);
    const zip      = new JSZip();
    const folder   = zip.folder('selected_tiedye');
    const toExport = state.savedDesigns.filter(d => state.gallerySelected.includes(d.id));
    for (const d of toExport) {
      if (d.thumbnail) {
        const b64 = d.thumbnail.split(',')[1];
        folder.file((d.name || 'design').replace(/[^a-zA-Z0-9_\-#]/g, '_') + '.png', b64, { base64: true });
      }
    }
    try {
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tiedye_selected_${Date.now()}.zip`;
      a.click();
      showToast(`✅ ${toExport.length} designs exported as ZIP!`, 'success');
    } catch (e) { showToast('ZIP export failed.', 'error'); }
  }

  // --- Initialize App ---
  window.addEventListener('load', init);

})();
