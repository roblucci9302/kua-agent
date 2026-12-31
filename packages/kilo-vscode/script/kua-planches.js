// kua_change: fichier de Kua. Le module qui remplace une planche d'icônes (`sprite.svg`) dans une page : il pose la planche
// dans le document, où les icônes la citent par leur nom.
//
// Chaque planche a son propre repère : avec un seul pour toutes, la première posée faisait croire la suivante déjà là, et
// ses icônes restaient vides. Les blancs entre deux balises ne se dessinent pas : 35 Ko sur les seules icônes de fichiers.

const path = require("path")

/** Une planche qui porte du texte garde ses blancs : entre deux mots, ils se voient. */
const serrer = (svg) => (/<text\b/.test(svg) ? svg : svg.replace(/>\s+</g, "><"))

function planche(fichier, svg) {
  const repere = `kua-planche-${path.basename(path.dirname(fichier))}`
  return `
    const svg = ${JSON.stringify(serrer(svg))};
    const inject = () => {
      if (!document.getElementById(${JSON.stringify(repere)})) {
        const el = document.createElement("div");
        el.id = ${JSON.stringify(repere)};
        el.style.display = "none";
        el.innerHTML = svg;
        document.body.appendChild(el);
      }
    };
    if (document.body) inject();
    else document.addEventListener("DOMContentLoaded", inject);
    export default "";
  `
}

module.exports = { planche }
