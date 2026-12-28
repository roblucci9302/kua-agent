export function creerAtelier(): any {
  return { p: {}, c: {}, s: {}, d: {}, r: {}, f: {}, av: [], nd: 0, nr: 0, cpt: {}, last: "" }
}

function ko(x: string): any {
  const e: any = new Error(x)
  e.code = x
  throw e
}

export function ajouterPersonne(a: any, o: any) {
  if (o.role != "gerant" && o.role != "reparateur" && o.role != "accueil") ko("ROLE_INCONNU")
  if (a.p[o.id]) ko("DEJA_EXISTANT")
  a.p[o.id] = o.role
}

export function ajouterClient(a: any, par: any, o: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  if (a.c[o.id] !== undefined) ko("DEJA_EXISTANT")
  if (!o.nom || o.nom.trim() == "") ko("NOM_VIDE")
  a.c[o.id] = o.nom
}

export function ajouterPiece(a: any, par: any, o: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant") ko("INTERDIT")
  if (a.s[o.reference]) ko("DEJA_EXISTANT")
  if (!Number.isInteger(o.prix) || o.prix < 1) ko("VALEUR_INVALIDE")
  if (!Number.isInteger(o.quantite) || o.quantite < 0) ko("VALEUR_INVALIDE")
  if (!Number.isInteger(o.seuil) || o.seuil < 0) ko("VALEUR_INVALIDE")
  a.s[o.reference] = { prix: o.prix, ph: o.quantite, res: 0, seuil: o.seuil }
}

export function changerPrix(a: any, par: any, ref: any, x: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant") ko("INTERDIT")
  if (!a.s[ref]) ko("PIECE_INCONNUE")
  if (!Number.isInteger(x) || x < 1) ko("VALEUR_INVALIDE")
  a.s[ref].prix = x
}

export function recevoir(a: any, par: any, ref: any, x: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant") ko("INTERDIT")
  if (!a.s[ref]) ko("PIECE_INCONNUE")
  if (!Number.isInteger(x) || x < 1) ko("VALEUR_INVALIDE")
  a.s[ref].ph += x
}

export function stockDe(a: any, ref: any) {
  if (!a.s[ref]) ko("PIECE_INCONNUE")
  return { physique: a.s[ref].ph, reserve: a.s[ref].res, disponible: a.s[ref].ph - a.s[ref].res }
}

export function aCommander(a: any) {
  const t: any[] = []
  for (const k in a.s) if (a.s[k].ph - a.s[k].res <= a.s[k].seuil) t.push(k)
  return t.sort()
}

export function creerDevis(a: any, par: any, o: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil" && a.p[par] != "reparateur") ko("INTERDIT")
  if (a.c[o.client] === undefined) ko("CLIENT_INCONNU")
  if (!o.appareil || o.appareil.trim() == "") ko("APPAREIL_VIDE")
  if (!Number.isInteger(o.minutes) || o.minutes < 0) ko("VALEUR_INVALIDE")
  const tmp: any = {}
  for (const x of o.pieces || []) {
    if (!a.s[x.reference]) ko("PIECE_INCONNUE")
    if (!Number.isInteger(x.quantite) || x.quantite < 1) ko("VALEUR_INVALIDE")
    tmp[x.reference] = (tmp[x.reference] || 0) + x.quantite
  }
  if (o.minutes == 0 && Object.keys(tmp).length == 0) ko("DEVIS_VIDE")
  let g: any = null
  if (o.garantie !== undefined) {
    const f = a.f[o.garantie]
    if (!f) ko("GARANTIE_REFUSEE")
    if (f.statut != "payee") ko("GARANTIE_REFUSEE")
    if (f.client != o.client) ko("GARANTIE_REFUSEE")
    if (a.d[f.devis].appareil != o.appareil) ko("GARANTIE_REFUSEE")
    if ((Date.parse(o.date + "T00:00Z") - Date.parse(f.date + "T00:00Z")) / 86400000 > 90) ko("GARANTIE_REFUSEE")
    g = a.d[f.devis]
  }
  let mo = 0
  if (!g && o.minutes > 0) {
    let n = Math.ceil(o.minutes / 15)
    if (n < 2) n = 2
    mo = n * 1500
  }
  let tp = 0
  const l: any[] = []
  for (const k in tmp) {
    let q = tmp[k]
    if (g) for (const y of g.pieces) if (y.reference == k) q = q - y.quantite
    if (q < 0) q = 0
    tp = tp + q * a.s[k].prix
    l.push({ reference: k, quantite: tmp[k] })
  }
  let nb = 0
  for (const k in a.f) if (a.f[k].client == o.client && a.f[k].statut == "payee") nb++
  let rem = 0
  if (nb >= 3) rem = Math.round(mo * 0.1)
  const ht = mo + tp - rem
  const tva = Math.round(ht * 0.2)
  a.nd++
  const obj = { id: "D-" + a.nd, client: o.client, appareil: o.appareil, date: o.date, minutes: o.minutes, pieces: l, garantie: o.garantie, mainOeuvre: mo, totalPieces: tp, remise: rem, ht: ht, tva: tva, ttc: ht + tva, penalites: 0, statut: "propose" }
  a.d[obj.id] = obj
  return { ...obj }
}

export function devisDe(a: any, id: any) {
  if (!a.d[id]) ko("INTROUVABLE")
  return { ...a.d[id] }
}

export function accepterDevis(a: any, par: any, id: any, date: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const x = a.d[id]
  if (x && x.ttc > 30000 && a.p[par] != "gerant") ko("INTERDIT")
  if (!x) ko("INTROUVABLE")
  if (x.statut != "propose") ko("STATUT_INVALIDE")
  if (date < x.date) ko("DATE_INVALIDE")
  const n = (Date.parse(date + "T00:00Z") - Date.parse(x.date + "T00:00Z")) / 86400000
  if (x.garantie === undefined) {
    if (n > 30) ko("DEVIS_EXPIRE")
  } else {
    if (n > 7) ko("DEVIS_EXPIRE")
  }
  for (const y of x.pieces) if (a.s[y.reference].ph - a.s[y.reference].res < y.quantite) ko("STOCK_INSUFFISANT")
  for (const y of x.pieces) a.s[y.reference].res += y.quantite
  x.statut = "accepte"
  return { ...x }
}

export function refuserDevis(a: any, par: any, id: any, date: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const x = a.d[id]
  if (!x) ko("INTROUVABLE")
  if (x.statut != "propose") ko("STATUT_INVALIDE")
  if (date < x.date) ko("DATE_INVALIDE")
  x.statut = "refuse"
  return { ...x }
}

export function prendreRendezVous(a: any, par: any, o: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const x = a.d[o.devis]
  if (!x) ko("INTROUVABLE")
  if (x.statut != "accepte") ko("STATUT_INVALIDE")
  if (a.p[o.reparateur] != "reparateur") ko("PAS_REPARATEUR")
  if (!/^\d{4}-\d\d-\d\dT\d\d:(00|15|30|45)$/.test(o.debut)) ko("HORAIRE_INVALIDE")
  let n = Math.ceil(x.minutes / 15)
  if (n < 2) n = 2
  const dur = n * 15
  const h = Number(o.debut.slice(11, 13)) * 60 + Number(o.debut.slice(14, 16))
  const j = new Date(o.debut.slice(0, 10) + "T00:00Z").getUTCDay()
  let ok = false
  if (j >= 2 && j <= 5) {
    if (h >= 540 && h + dur <= 720) ok = true
    if (h >= 840 && h + dur <= 1080) ok = true
  }
  if (j == 6) {
    if (h >= 540 && h + dur <= 720) ok = true
  }
  if (!ok) ko("FERME")
  const fin = new Date(Date.parse(o.debut + "Z") + dur * 60000).toISOString().slice(0, 16)
  for (const k in a.r) if (a.r[k].statut == "confirme" && a.r[k].devis == o.devis) ko("DEJA_PLANIFIE")
  for (const k in a.r) if (a.r[k].statut == "confirme" && a.r[k].reparateur == o.reparateur && a.r[k].debut < fin && o.debut < a.r[k].fin) ko("CRENEAU_PRIS")
  for (let t = h; t < h + dur; t += 15) {
    const inst = o.debut.slice(0, 11) + String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0")
    let nb = 0
    for (const k in a.r) if (a.r[k].statut == "confirme" && a.r[k].debut <= inst && inst < a.r[k].fin) nb++
    if (nb >= 2) ko("PAS_D_ETABLI")
  }
  a.nr++
  const obj = { id: "R-" + a.nr, devis: o.devis, reparateur: o.reparateur, debut: o.debut, fin: fin, statut: "confirme" }
  a.r[obj.id] = obj
  return { ...obj }
}

export function annulerRendezVous(a: any, par: any, id: any, now: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const x = a.r[id]
  if (!x) ko("INTROUVABLE")
  if (x.statut != "confirme") ko("STATUT_INVALIDE")
  if (now >= x.debut) ko("TROP_TARD")
  x.statut = "annule"
  if (a.p[par] != "gerant") {
    if (Date.parse(x.debut + "Z") - Date.parse(now + "Z") < 86400000) a.d[x.devis].penalites += 1500
  }
  return { ...x }
}

export function rendezVousDe(a: any, rep: any, jour: any) {
  const t: any[] = []
  for (const k in a.r) if (a.r[k].statut == "confirme" && a.r[k].reparateur == rep && a.r[k].debut.slice(0, 10) == jour) t.push({ ...a.r[k] })
  return t.sort((u: any, v: any) => (u.debut < v.debut ? -1 : 1))
}

export function terminerReparation(a: any, par: any, id: any, o: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "reparateur") ko("INTERDIT")
  const x = a.d[id]
  if (!x) ko("INTROUVABLE")
  let r: any = null
  for (const k in a.r) if (a.r[k].statut == "confirme" && a.r[k].devis == id) r = a.r[k]
  if (!r) ko("PAS_PLANIFIE")
  if (a.p[par] != "gerant" && r.reparateur != par) ko("INTERDIT")
  if (o.date < r.debut.slice(0, 10)) ko("DATE_INVALIDE")
  if (!Number.isInteger(o.minutes) || o.minutes < 0) ko("VALEUR_INVALIDE")
  for (const y of x.pieces) {
    a.s[y.reference].ph -= y.quantite
    a.s[y.reference].res -= y.quantite
  }
  r.statut = "termine"
  x.statut = "termine"
  x.fait = o.date
  x.reel = o.minutes
  return { ...x }
}

export function facturer(a: any, par: any, id: any, date: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const x = a.d[id]
  if (!x) ko("INTROUVABLE")
  if (x.statut != "termine") ko("STATUT_INVALIDE")
  if (date < x.fait || date < a.last) ko("DATE_INVALIDE")
  let mo = 0
  if (x.reel > 0) {
    let n = Math.ceil(x.reel / 15)
    if (n < 2) n = 2
    mo = n * 1500
  }
  if (mo > x.mainOeuvre) mo = x.mainOeuvre
  let rem = 0
  if (x.remise > 0) rem = Math.round(mo * 0.1)
  const ht = mo + x.totalPieces - rem + x.penalites
  const tva = Math.round((ht - x.penalites) * 0.2)
  const an = "F-" + date.slice(0, 4)
  a.cpt[an] = (a.cpt[an] || 0) + 1
  const obj = { numero: an + "-" + String(a.cpt[an]).padStart(3, "0"), devis: id, client: x.client, date: date, mainOeuvre: mo, totalPieces: x.totalPieces, remise: rem, penalites: x.penalites, ht: ht, tva: tva, ttc: ht + tva, paye: 0, reste: ht + tva, statut: ht + tva == 0 ? "payee" : "emise" }
  a.f[obj.numero] = obj
  a.last = date
  x.statut = "facture"
  return { ...obj }
}

export function factureDe(a: any, num: any) {
  if (!a.f[num]) ko("INTROUVABLE")
  return { ...a.f[num] }
}

export function payer(a: any, par: any, num: any, m: any, _date: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant" && a.p[par] != "accueil") ko("INTERDIT")
  const f = a.f[num]
  if (!f) ko("INTROUVABLE")
  if (f.statut == "annulee") ko("STATUT_INVALIDE")
  if (!Number.isInteger(m) || m < 1) ko("VALEUR_INVALIDE")
  if (m > f.reste) ko("TROP_PAYE")
  f.paye = f.paye + m
  f.reste = f.reste - m
  if (f.reste == 0) f.statut = "payee"
  return { ...f }
}

export function faireAvoir(a: any, par: any, num: any, date: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant") ko("INTERDIT")
  const f = a.f[num]
  if (!f) ko("INTROUVABLE")
  if (f.statut == "annulee") ko("STATUT_INVALIDE")
  if (date < f.date) ko("DATE_INVALIDE")
  if ((Date.parse(date + "T00:00Z") - Date.parse(f.date + "T00:00Z")) / 86400000 > 60) ko("DELAI_DEPASSE")
  f.statut = "annulee"
  f.reste = 0
  const an = "A-" + date.slice(0, 4)
  a.cpt[an] = (a.cpt[an] || 0) + 1
  const obj = { numero: an + "-" + String(a.cpt[an]).padStart(3, "0"), facture: num, date: date, ttc: -f.ttc, rembourse: f.paye }
  a.av.push(obj)
  return { ...obj }
}

export function exporterMois(a: any, par: any, mois: any) {
  if (!a.p[par]) ko("PERSONNE_INCONNUE")
  if (a.p[par] != "gerant") ko("INTERDIT")
  const t: any[] = []
  for (const k in a.f) {
    const f = a.f[k]
    if (f.date.slice(0, 7) == mois) t.push([f.numero, f.date, a.c[f.client], f.ht, f.tva, f.ttc, f.paye])
  }
  for (const v of a.av) {
    const f = a.f[v.facture]
    if (v.date.slice(0, 7) == mois) t.push([v.numero, v.date, a.c[f.client], -f.ht, -f.tva, -f.ttc, -v.rembourse])
  }
  t.sort((u: any, v: any) => (u[1] + u[0] < v[1] + v[0] ? -1 : 1))
  let s = "numero;date;client;ht;tva;ttc;paye\n"
  let t1 = 0
  let t2 = 0
  let t3 = 0
  let t4 = 0
  for (const l of t) {
    let n = l[2]
    if (n.indexOf(";") >= 0 || n.indexOf('"') >= 0) n = '"' + n.split('"').join('""') + '"'
    s += l[0] + ";" + l[1] + ";" + n
    for (let i = 3; i < 7; i++) {
      let c = l[i]
      s += ";" + (c < 0 ? "-" : "") + Math.floor(Math.abs(c) / 100) + "," + String(Math.abs(c) % 100).padStart(2, "0")
    }
    s += "\n"
    t1 += l[3]
    t2 += l[4]
    t3 += l[5]
    t4 += l[6]
  }
  s += "TOTAL;;"
  for (const c of [t1, t2, t3, t4]) s += ";" + (c < 0 ? "-" : "") + Math.floor(Math.abs(c) / 100) + "," + String(Math.abs(c) % 100).padStart(2, "0")
  return s + "\n"
}
