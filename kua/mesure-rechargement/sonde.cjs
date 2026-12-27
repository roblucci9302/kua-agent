// Mesure provisoire : observe un dossier ou un fichier et dit chaque evenement, ou fait un seul geste sur un fichier.
const fs = require("node:fs")
const path = require("node:path")
const [genre, cible, autre] = process.argv.slice(2)
const dire = (objet) => process.stdout.write(JSON.stringify({ t: Date.now(), ...objet }) + "\n")
const vu = (type, chemin) => dire({ type, chemin })
const panne = (e) => dire({ erreur: String((e && e.message) || e).slice(0, 300) })
const pret = () => setImmediate(() => setImmediate(() => dire({ pret: true })))
const gestes = {
  modifier: () => fs.appendFileSync(cible, `${Date.now()}\n`),
  creer: () => fs.writeFileSync(cible, "neuf\n"),
  renommer: () => fs.renameSync(cible, autre),
  supprimer: () => fs.rmSync(cible),
}

async function observer() {
  if (genre === "fsrec") {
    fs.watch(cible, { recursive: true }, (type, nom) => vu(type, nom ? path.join(cible, nom) : cible)).on("error", panne)
    pret()
  } else if (genre === "fsun") {
    fs.watch(cible, (type) => vu(type, cible)).on("error", panne)
    pret()
  } else if (genre === "sondage") {
    fs.watchFile(cible, { interval: 100 }, (c, p) => {
      if (c.mtimeMs || p.mtimeMs) vu("change", cible)
    })
    // Le premier releve part avant celui-ci, dans la meme file.
    fs.stat(cible, () => setImmediate(() => dire({ pret: true })))
  } else if (genre === "fsevents") {
    // Le module natif, sans repli : celui de chokidar 3, donc de Vite.
    require("fsevents").watch(cible, (chemin) => vu("fsevents", chemin))
    pret()
  } else if (genre === "chokidar") {
    const chokidar = await import("chokidar")
    chokidar
      .watch(cible, { ignoreInitial: true })
      .on("all", vu)
      .on("error", panne)
      .on("ready", () => dire({ pret: true }))
  } else if (genre === "parcel") {
    const parcel = require("@parcel/watcher")
    await parcel.subscribe(cible, (e, evenements) => (e ? panne(e) : evenements.forEach((x) => vu(x.type, x.path))))
    dire({ pret: true })
  }
  setInterval(() => {}, 1000)
}

if (gestes[genre]) {
  const t = Date.now()
  try {
    gestes[genre]()
    process.stdout.write(JSON.stringify({ t, fait: true }) + "\n")
  } catch (e) {
    panne(e)
    process.exitCode = 1
  }
} else observer().catch((e) => (panne(e), dire({ pret: true, rate: true }), setInterval(() => {}, 1000)))
