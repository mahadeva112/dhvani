/**
 * The light sums the 3D letters (mesh.ts) and the 3D models (glbDraw.ts) share,
 * as GLSL: what the surroundings send back, how metal, paint and stone take
 * light, and how light brighter than the screen is brought into it.
 * Directions point away from the surface; y is down, the viewer is at z minus.
 */
import { SURROUNDINGS, type Surroundings } from './model.ts';

/** The shader's number of a layer's surroundings. Letters have a studio of their own: flat faces need lamps in front of them to look like metal. */
export const LETTER_STUDIO = 100;
export const aroundOf = (s: Surroundings | undefined, letters = false): number => (letters && s === 'studio' ? LETTER_STUDIO : SURROUNDINGS.indexOf(s ?? 'studio'));

/** Whether a layer is lit by what is all round it; older titles, and those put back to "simple", are not. */
export const inSurroundings = (l: { surroundings?: string }): boolean => (SURROUNDINGS as readonly string[]).includes(l.surroundings ?? '');

/** Needs `uniform int around`. */
export const SURROUND_GLSL = `
// Light from a patch of the surroundings; what is rough sees it wide and faint.
vec3 patch_(vec3 d, vec3 to, float size, float rough, vec3 c) {
  float x = dot(d, normalize(to)), soft = mix(0.02, 0.95, rough);
  return c * smoothstep(cos(size) - soft, cos(size) + soft * 0.25 + 0.001, x) * mix(1.0, 0.42, rough);
}
// A lamp with corners, \`half_\` its half width and height at one unit away.
vec3 panel_(vec3 d, vec3 to, vec2 half_, float rough, vec3 c) {
  vec3 n = normalize(to), x = normalize(cross(vec3(0.0, 1.0, 0.0), n)), y = cross(n, x);
  float z = dot(d, n);
  if (z <= 0.02) return vec3(0.0);
  float soft = mix(0.035, 1.1, rough);
  vec2 e = 1.0 - smoothstep(half_ - soft * 0.4, half_ + soft, abs(vec2(dot(d, x), dot(d, y)) / z));
  return c * e.x * e.y * mix(1.0, 0.4, rough);
}
vec3 surround(vec3 d, float rough) {
  float up = -d.y;
  float k = mix(6.0, 1.3, rough);
  float sky = 1.0 / (1.0 + exp(-up * k * 2.0));
  if (around == 1) {
    vec3 c = mix(vec3(0.30, 0.27, 0.22), mix(vec3(0.72, 0.78, 0.84), vec3(0.24, 0.44, 0.82), clamp(up * 1.3, 0.0, 1.0) * (1.0 - 0.6 * rough)), sky);
    return c + patch_(d, vec3(-0.5, -0.75, -0.45), 0.09, rough, vec3(6.0, 5.6, 4.9)) * mix(1.0, 0.07, rough);
  }
  if (around == 2) {
    vec3 c = mix(vec3(0.11, 0.07, 0.09), mix(vec3(0.85, 0.36, 0.15), vec3(0.13, 0.14, 0.34), clamp(up * 1.6 + 0.1, 0.0, 1.0) * (1.0 - 0.5 * rough)), sky);
    return c + patch_(d, vec3(-0.8, -0.12, 0.25), 0.16, rough, vec3(4.2, 1.9, 0.7)) * mix(1.0, 0.14, rough) + patch_(d, vec3(0.7, -0.3, -0.6), 0.5, rough, vec3(0.35, 0.22, 0.45));
  }
  if (around == 3) {
    vec3 c = mix(vec3(0.015, 0.016, 0.03), vec3(0.03, 0.04, 0.09), sky);
    return c + patch_(d, vec3(-0.85, -0.2, -0.3), 0.34, rough, vec3(1.9, 0.25, 1.5)) + patch_(d, vec3(0.85, -0.1, -0.25), 0.34, rough, vec3(0.15, 1.1, 2.0)) + patch_(d, vec3(0.0, -1.0, -0.2), 0.3, rough, vec3(0.5, 0.5, 0.7));
  }
  if (around == 4) {
    // A stage: dark, a row of warm lamps over it, blue and magenta washes from the wings.
    vec3 c = mix(vec3(0.05, 0.035, 0.03), vec3(0.012, 0.014, 0.03), sky);
    for (int i = 0; i < 5; i++) c += panel_(d, vec3((float(i) - 2.0) * 0.36, -0.52, -0.8), vec2(0.075, 0.1), rough, vec3(5.2, 3.9, 2.4));
    c += panel_(d, vec3(-0.95, -0.12, -0.45), vec2(0.2, 1.0), rough, vec3(0.25, 0.75, 2.9));
    c += panel_(d, vec3(0.95, -0.12, -0.45), vec2(0.2, 1.0), rough, vec3(2.3, 0.3, 1.5));
    return c + panel_(d, vec3(0.0, 0.32, -1.0), vec2(1.3, 0.16), rough, vec3(0.34, 0.24, 0.16)) + patch_(d, vec3(0.0, -0.5, 1.0), 0.6, rough, vec3(1.3, 1.1, 1.0));
  }
  if (around == 5) {
    // Fire from below and in front, tongues of it in what shines, a dark sky.
    float tongue = 0.5 + 0.5 * sin(d.x * 9.0 + 2.2 * sin(d.x * 4.3 + d.z * 3.0) + up * 5.0);
    float low = smoothstep(0.42 + 0.3 * tongue * (1.0 - rough), -0.55, up);
    vec3 c = mix(vec3(0.02, 0.014, 0.022), vec3(1.9, 0.62, 0.09), low * mix(0.25 + 0.95 * tongue * tongue, 0.5, rough));
    c += panel_(d, vec3(0.1, 0.42, -0.85), vec2(0.8, 0.07), rough, vec3(4.6, 3.0, 1.1));
    return c + patch_(d, vec3(-0.6, -0.75, 0.4), 0.35, rough, vec3(0.16, 0.24, 0.5));
  }
  if (around == 6) {
    // Moonlight: one cold lamp high at the left, thin cloud, a trace of warmth on the horizon.
    vec3 c = mix(vec3(0.012, 0.014, 0.022), vec3(0.05, 0.085, 0.17), sky);
    c += vec3(0.16, 0.24, 0.42) * exp(-up * up * mix(30.0, 3.0, rough));
    c += patch_(d, vec3(-0.45, -0.6, -0.72), 0.24, rough, vec3(3.3, 4.1, 5.4));
    c += panel_(d, vec3(0.5, -0.38, -0.85), vec2(0.7, 0.1), rough, vec3(0.32, 0.46, 0.78));
    return c + patch_(d, vec3(0.9, 0.05, 0.3), 0.3, rough, vec3(0.5, 0.28, 0.14));
  }
  if (around == ${LETTER_STUDIO}) {
    // A dark room with real lamps in it: a long box over the camera, a tall strip at each side, a low card in front, one behind.
    vec3 c = mix(vec3(0.028, 0.027, 0.03), vec3(0.075, 0.08, 0.095), sky) + 0.07 * exp(-up * up * mix(40.0, 3.0, rough));
    c += panel_(d, vec3(0.0, -0.62, -0.8), vec2(1.15, 0.2), rough, vec3(3.6, 3.45, 3.2));
    c += panel_(d, vec3(-0.62, -0.05, -0.8), vec2(0.1, 0.9), rough, vec3(2.3, 2.25, 2.2));
    c += panel_(d, vec3(0.78, -0.05, -0.66), vec2(0.07, 0.9), rough, vec3(1.7, 1.9, 2.25));
    c += panel_(d, vec3(0.0, 0.3, -1.0), vec2(1.4, 0.2), rough, vec3(0.62, 0.55, 0.48));
    return c + panel_(d, vec3(0.05, -0.45, 1.0), vec2(1.6, 0.35), rough, vec3(1.7, 1.75, 1.9));
  }
  // A light tent: grey below, a bright band round the middle, soft boxes over it and at both sides.
  vec3 c = mix(vec3(0.13), vec3(0.42, 0.43, 0.45), sky) + 0.22 * exp(-up * up * mix(14.0, 2.0, rough));
  c += patch_(d, vec3(0.0, -1.0, -0.35), 0.55, rough, vec3(0.75));
  c += patch_(d, vec3(-0.95, -0.25, -0.35), 0.34, rough, vec3(0.62, 0.61, 0.59));
  c += patch_(d, vec3(0.95, -0.15, -0.15), 0.24, rough, vec3(0.42, 0.45, 0.49));
  return c + patch_(d, vec3(0.1, -0.2, 1.0), 0.4, rough, vec3(0.3));
}`;

export const LIT_GLSL = `
const float PI = 3.14159265;
float spread(float n_h, float r) { float q = r * r, e = n_h * n_h * (q * q - 1.0) + 1.0; return q * q / (PI * e * e + 1e-6); }
float hidden(float n_v, float n_l, float r) { float k = (r + 1.0) * (r + 1.0) / 8.0; return 0.25 / ((n_v * (1.0 - k) + k) * (n_l * (1.0 - k) + k) + 1e-5); }
vec3 lit(vec3 n, vec3 v, vec3 l, vec3 albedo, vec3 f0, float rough) {
  float n_l = max(dot(n, l), 0.0);
  if (n_l <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float n_v = max(dot(n, v), 1e-3);
  vec3 f = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  return ((1.0 - f) * albedo / PI + f * spread(max(dot(n, h), 0.0), rough) * hidden(n_v, n_l, rough)) * n_l * PI;
}
// How much of what is all round comes back, by Karis' fit: times f0, and added to it.
vec2 mirrored(float rough, float n_v) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * n_v)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}
// Khronos' PBR Neutral: colours stay as painted, only what is brighter than the screen is brought in.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b)), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float d = 0.24, made = 1.0 - d * d / (peak + d - 0.76);
  c *= made / peak;
  return mix(c, vec3(made), 1.0 - 1.0 / (0.15 * (peak - made) + 1.0));
}
vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 linear_(vec3 c) { return mix(c / 12.92, pow((max(c, 0.0) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }`;
