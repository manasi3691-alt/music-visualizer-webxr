/**
 * WristUIStyles: Visual styling constants, sculptural geometry dimensions,
 * and cosmic cyan/teal/silver palette for the single 3D Holographic Music Interface.
 */

export const HOLOGRAPHIC_UI_DIMENSIONS = {
  width: 0.37,                 // 37 cm sculpted curved glass canopy span
  height: 0.215,               // 21.5 cm balanced height (no empty lower row)
  thickness: 0.006,            // 6 mm solid beveled glass thickness
  curveRadius: 0.56,           // Concave ergonomic cockpit curvature radius
  defaultDistance: 0.48,       // 48 cm in front of seated user (comfortable waist reach)
  defaultHeight: 0.78,         // Waist / lower torso height (head 1.20m - 0.42m)
  waistHeightOffset: -0.42,    // Vertical offset below user's eye/head level
  defaultOffsetRight: 0.0,     // Centered comfortably in front of lower torso
  desktopOffsetX: 0.22,        // Desktop lower-right framing (clear of center lotus)
  desktopOffsetY: -0.11,
  desktopDistance: 0.56,
  centerButtonRadius: 0.032,   // 6.4 cm hero Play/Pause crystal core
  radialButtonRadius: 0.022,   // 4.4 cm transport controls
  wingButtonRadius: 0.020,     // 4.0 cm outer wing controls
  handleWidth: 0.094,          // Bottom drag handle width
  handleHeight: 0.015,         // Bottom drag handle height
};

export const MUSIC_UI_PALETTE = {
  // Translucent dark navy glass, subtle cyan borders & soft blue/purple cosmic glow
  glassTint: 0x071329,         // Translucent dark navy glass
  innerGlassTint: 0x0b1c3b,    // Deep navy inner glass bridge
  borderCyan: 0x00f2fe,        // Subtle electric cyan border
  borderTeal: 0x7b6dff,        // Soft blue-purple cosmic glow accent
  bluePurpleGlow: 0x6c5ce7,    // Soft purple-blue aura
  silverMetallic: 0xd8ecff,    // Brushed metallic silver rails & collars
  silverWarm: 0xe6f2ff,        // Specular silver highlight
  goldMicro: 0xd4af37,         // Subtle restrained star-gold node glint
  playActive: 0x00f2fe,        // Radiant cyan when playing
  playPaused: 0x24568a,        // Calm navy-blue when paused
  hoverGlow: 0x7df9ff,         // Luminous hover halo
  closeAccent: 0xff7597,       // Subtle rose-coral highlight for close
  ivoryText: 0xf4f9ff,         // Crisp starlight-white readout

  hex: {
    borderCyan: '#00f2fe',
    borderTeal: '#7b6dff',
    silverAccent: '#d8ecff',
    hoverGlow: '#7df9ff',
    ivoryText: '#f4f9ff',
    textMuted: '#a2cbe0',
    closeAccent: '#ff7597',
  },
};

// Backwards-compatible exports for any external references
export const FLOATING_PLAYER_DIMENSIONS = HOLOGRAPHIC_UI_DIMENSIONS;
