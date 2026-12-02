const DEFAULT_BRAND: [number, number, number] = [37, 99, 235]; // blue-600 (logo)

function clamp(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (!m) return null;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgbToHex(rgb: [number, number, number]): string {
  return '#' + rgb.map((v) => clamp(v).toString(16).padStart(2, '0')).join('');
}

function mix(rgb: [number, number, number], target: [number, number, number], amount: number): [number, number, number] {
  return [
    rgb[0] + (target[0] - rgb[0]) * amount,
    rgb[1] + (target[1] - rgb[1]) * amount,
    rgb[2] + (target[2] - rgb[2]) * amount,
  ];
}

/**
 * Calcule les variables CSS (--brand-*) dérivées de la couleur principale
 * d'un tenant, pour permettre au portail client de s'habiller aux couleurs
 * de la société à laquelle appartient le client final.
 */
export function computeBrandVars(color?: string | null): Record<string, string> {
  const rgb = (color && hexToRgb(color)) || DEFAULT_BRAND;
  const dark = mix(rgb, [0, 0, 0], 0.28);
  const darker = mix(rgb, [0, 0, 0], 0.48);
  const light = mix(rgb, [255, 255, 255], 0.94);
  const [r, g, b] = rgb.map(clamp);

  return {
    '--brand': rgbToHex(rgb),
    '--brand-dark': rgbToHex(dark),
    '--brand-darker': rgbToHex(darker),
    '--brand-light': rgbToHex(light),
    '--brand-ring': `rgba(${r}, ${g}, ${b}, 0.16)`,
    '--brand-shadow': `rgba(${r}, ${g}, ${b}, 0.32)`,
  };
}

const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];
const NIGHT: [number, number, number] = [10, 18, 32]; // #0a1220, fond du panneau par défaut

/**
 * Variables --auth-* des pages d'authentification (connexion, mot de passe
 * oublié…), déclinées de la couleur principale d'un tenant. Sans couleur
 * valide, renvoie un objet vide : les valeurs par défaut de globals.css
 * (palette OptimaCRM) s'appliquent alors à l'identique.
 */
export function computeAuthVars(color?: string | null): Record<string, string> {
  const rgb = color ? hexToRgb(color) : null;
  if (!rgb) return {};

  const tint = (amount: number) => rgbToHex(mix(rgb, WHITE, amount));
  const shade = (amount: number) => rgbToHex(mix(rgb, BLACK, amount));

  return {
    '--auth-primary': rgbToHex(rgb),
    '--auth-primary-hover': shade(0.15),
    '--auth-accent': shade(0.3),
    '--auth-focus': tint(0.12),
    '--auth-soft': tint(0.85),
    '--auth-tint-1': tint(0.94),
    '--auth-tint-2': tint(0.97),
    '--auth-halo-1': tint(0.7),
    '--auth-halo-2': tint(0.8),
    '--auth-glow-1': rgbToHex(rgb),
    '--auth-glow-2': tint(0.35),
    '--auth-glow-3': tint(0.2),
    '--auth-hero-from': tint(0.45),
    '--auth-hero-via': tint(0.6),
    '--auth-hero-to': tint(0.75),
    '--auth-panel': rgbToHex(mix(NIGHT, rgb, 0.14)),
    '--auth-shadow-deep': shade(0.7),
  };
}
