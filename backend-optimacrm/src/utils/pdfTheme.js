// Les gabarits PDF (factures, devis, contrats) sont écrits avec la palette
// violette par défaut ; applyPdfTheme la remplace par une palette dérivée de
// la couleur principale de la société (Paramètres > Société > Apparence).

const DEFAULT_PRIMARY = '#6b46c1';

function parseHex(value) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value || '').trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function toHex(rgb) {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

function mixWithWhite(rgb, ratio) {
  return rgb.map((v) => v + (255 - v) * ratio);
}

// Luminance relative WCAG : au-delà de ~0,5 le texte blanc devient illisible.
function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyPdfTheme(html, couleurPrincipale) {
  const rgb = parseHex(couleurPrincipale);
  if (!rgb || toHex(rgb) === DEFAULT_PRIMARY) return html;

  const palette = {
    '#6b46c1': toHex(rgb),
    '#7c3aed': toHex(mixWithWhite(rgb, 0.15)),
    '#a78bfa': toHex(mixWithWhite(rgb, 0.45)),
    '#ede9fe': toHex(mixWithWhite(rgb, 0.88)),
    '#f3f0ff': toHex(mixWithWhite(rgb, 0.92)),
    '#f5f3ff': toHex(mixWithWhite(rgb, 0.94)),
    '#f9f7ff': toHex(mixWithWhite(rgb, 0.96)),
    '#fbfaff': toHex(mixWithWhite(rgb, 0.975)),
  };

  let themed = html.replace(
    /#(?:6b46c1|7c3aed|a78bfa|ede9fe|f3f0ff|f5f3ff|f9f7ff|fbfaff)\b/gi,
    (match) => palette[match.toLowerCase()],
  );

  // Texte posé sur les bandeaux colorés (en-tête de tableau, total).
  if (luminance(rgb) > 0.5) {
    themed = themed.replace(/color:\s*#ffffff/gi, 'color:#1a1a2e');
  }

  return themed;
}
