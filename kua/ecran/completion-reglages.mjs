// Les Réglages de la complétion, vus à l'écran (mode completion-reglages, mesurer-coque.mjs). Les gestes dans l'éditeur sont
// ceux de completion.mjs, passés en `banc.completion` ; la page des Réglages est celle de reglages-agent.mjs (`banc.pages`).
// Dans la même fenêtre : l'onglet « Complétion » (image), puis trois coupures faites par la page : interrupteur éteint,
// « .ts » écarté, pause d'une heure. Sous chacune, une ligne est tapée et enregistrée : aucun texte gris, aucune demande.
//
// « Aucune demande » ne se dit qu'entre deux témoins complétés. Le fournisseur de l'éditeur envoie une demande sur deux
// aussitôt et retarde l'autre (voir completion.mjs) : deux témoins précèdent chaque ligne muette, pour qu'une fuite parte à
// la frappe même, sans que la ligne suivante puisse l'annuler.
import { CONTENUS, demandesDe, FICHIERS, poserFichiers } from "./completion.mjs";

export const MODE_REGLAGES = "completion-reglages";
export const TEMOINS = [1, 2, 3, 4, 5, 6, 7].map((rang) => `const a${rang} = `);
export const MUETTES = { eteinte: "const off = ", ecartee: "const ext = ", pause: "const zzz = " };
// Les témoins qui entourent chaque ligne muette.
const AUTOUR = { eteinte: [0, 1, 2], ecartee: [2, 3, 4], pause: [4, 5, 6] };
const NOMS = { eteinte: "interrupteur éteint", ecartee: "« .ts » écarté", pause: "en pause" };
const REPRISE = /En pause\. Reprise à \d{1,2}\s?[:h]\s?\d{2}/;
const ECARTE = ".ts";
const DELAI_PAGE_MS = 15_000;

/** `temoins` : texte gris paru, dans l'ordre de TEMOINS ; `muets` : par coupure, { regle, ecrit, gris }. */
export function jugerCompletionReglages({ temoins, muets, affiche, journal }) {
  const demandes = demandesDe(journal).filter((d) => d.fichier === FICHIERS.ordinaire);
  const partie = (ligne) => demandes.filter((d) => d.avant.endsWith(ligne)).length;
  const complets = TEMOINS.map((ligne, rang) => temoins[rang] === true && partie(ligne) > 0);
  const resultats = [["réglages : témoins, les lignes complétées quand rien ne coupe", `${TEMOINS.length} textes gris et leurs demandes`,
    `${complets.filter(Boolean).length} complétée(s), ${temoins.filter(Boolean).length} texte(s) gris, ${demandes.length} demande(s)`, complets.every(Boolean)]];
  for (const [coupure, ligne] of Object.entries(MUETTES)) {
    const nom = `réglages : ${NOMS[coupure]}`;
    const vu = muets[coupure];
    const jugeable = !!vu?.regle && !!vu.ecrit && AUTOUR[coupure].every((rang) => complets[rang]);
    const parties = demandesDe(journal).filter((d) => d.avant.endsWith(ligne)).length;
    resultats.push(
      [`${nom}, la page a pris le choix, la ligne est écrite`, "oui", !vu ? "pas joué" : vu.regle && vu.ecrit ? "oui" : "non",
        !!vu?.regle && !!vu.ecrit],
      [`${nom}, texte gris`, "aucun", vu?.gris ? "un texte gris paraît" : jugeable ? "aucun" : "pas de quoi juger", jugeable && !vu.gris],
      [`${nom}, demande`, "aucune", parties ? `${parties} demande(s)` : jugeable ? "aucune" : "pas de quoi juger", jugeable && !parties],
    );
  }
  resultats.push(["réglages : la page en pause dit l'heure de reprise", "« En pause. Reprise à HH:MM. »",
    REPRISE.exec(affiche)?.[0] ?? "pas d'heure de reprise", REPRISE.test(affiche)]);
  return resultats;
}

/** Les gestes sur l'onglet « Complétion » ; chacun rouvre les Réglages et attend que la page montre son effet. */
function pageDesReglages(banc) {
  const { DOC_AGENT, pages } = banc;
  const RACINE = '[data-component="kua-completion-settings"]';
  const NET = "const net = (t) => (t ?? '').replace(/\\s+/g, ' ').trim();";
  const trouver = (selecteur) => `d.querySelector('${RACINE} ${selecteur}')`;
  const bouton = (texte, dans = "") => `[...d.querySelectorAll('${RACINE} ${dans} button')]
    .find((b) => b.textContent.replace(/\\s+/g, ' ').trim() === ${JSON.stringify(texte)})`;
  const lire = (client, corps) => client.evaluer(`(() => { const d = ${DOC_AGENT}; ${NET} ${corps} })()`);
  const attendre = (client, condition) => banc.attendreCondition(client,
    `(() => { const d = ${DOC_AGENT}; if (!d) return false; ${NET} return !!(${condition}); })()`, DELAI_PAGE_MS);

  const sur = (geste) => async (contexte) => {
    const client = await pages.ouvrirReglages(contexte);
    if (!client) throw banc.panne("pas pu vérifier : les Réglages ne s'ouvrent pas");
    try {
      const la = await attendre(client, `d.querySelector('[data-slot="tabs-trigger"][data-value="completion"]')`)
        && await pages.allerA(client, "completion") && await attendre(client, trouver('input[role="switch"]'));
      if (!la) throw banc.panne("pas pu vérifier : l'onglet « Complétion » ne s'ouvre pas");
      return await geste(client, contexte);
    } finally {
      client.fermer();
    }
  };
  const cliquer = async (client, cible, effet) => !!(await banc.pointer(client, cible)) && !!(await attendre(client, effet));
  const basculer = (voulu) => sur(async (client) => {
    await lire(client, `const i = ${trouver('input[role="switch"]')}; if (i.checked !== ${voulu}) i.click(); return true;`);
    return !!(await attendre(client, `${trouver('input[role="switch"]')}?.checked === ${voulu}`));
  });

  return {
    voir: sur(async (client, contexte) => pages.photographier(contexte, client, "reglages-completion")),
    eteindre: basculer(false),
    rallumer: basculer(true),
    ecarter: sur(async (client) => {
      await lire(client, `const i = ${trouver('[data-focus="ajout"] input')}; i?.focus(); i?.select(); return !!i;`);
      await client.envoyer("Input.insertText", { text: ECARTE });
      return cliquer(client, bouton("Ajouter", '[data-focus="ajout"]'), trouver('[data-focus="retirer-0"]'));
    }),
    retirer: sur((client) => cliquer(client, trouver('[data-focus="retirer-0"] button'), `!${trouver('[data-focus="retirer-0"]')}`)),
    /** Rend le texte de la page en pause, ou « » si la pause n'a pas pris. */
    suspendre: sur(async (client, contexte) => {
      const pris = await cliquer(client, bouton("1 heure"), bouton("Reprendre maintenant"));
      const texte = pris ? await lire(client, `return net(d.querySelector('${RACINE}')?.textContent);`) : "";
      await pages.photographier(contexte, client, "completion-en-pause");
      return texte;
    }),
    reprendre: sur((client) => cliquer(client, bouton("Reprendre maintenant"), bouton("1 heure"))),
  };
}

export function installerCompletionReglages(banc) {
  const { ouvrir, taper, enregistrer, surDisque, temoin, gris, journalDe, mesurer, moteur } = banc.completion;
  const page = banc.page ?? pageDesReglages(banc);

  async function parcours(contexte) {
    const { etat, espace, options } = contexte;
    const client = etat.client;
    const faits = { temoins: [], muets: {}, affiche: "" };
    let texte = CONTENUS.ordinaire;
    let aRouvrir = true;
    const juger = async () => jugerCompletionReglages({ ...faits, journal: await journalDe(espace) }).map((l) => banc.ligne(...l));
    const poser = async (ligne) => {
      if (aRouvrir) await ouvrir(client, FICHIERS.ordinaire, texte);
      aRouvrir = false;
      const ajout = texte.endsWith("\n") ? ligne : `\n${ligne}`;
      await taper(client, ajout);
      texte += ajout;
    };
    // Un témoin manquant arrête le parcours : la suite ne prouverait rien.
    const temoins = async (nombre) => {
      for (let i = 0; i < nombre; i += 1) {
        const ligne = TEMOINS[faits.temoins.length];
        await poser(ligne);
        faits.temoins.push(await temoin(client, espace, FICHIERS.ordinaire, ligne));
        if (!faits.temoins.at(-1)) return false;
      }
      return true;
    };
    const regler = (geste) => {
      aRouvrir = true;
      return page[geste](contexte);
    };
    const muette = async (coupure, regle) => {
      await poser(MUETTES[coupure]);
      await enregistrer(client);
      const ecrit = await surDisque(espace, FICHIERS.ordinaire, MUETTES[coupure]);
      faits.muets[coupure] = { regle: !!regle, ecrit, gris: await gris(client) };
      await banc.imageDe(etat, options, `muette-${coupure}`);
    };

    await regler("voir");
    if (!(await temoins(2))) return juger();
    await muette("eteinte", await regler("eteindre"));
    await regler("rallumer");
    if (!(await temoins(2))) return juger();
    await muette("ecartee", await regler("ecarter"));
    await regler("retirer");
    if (!(await temoins(2))) return juger();
    faits.affiche = await regler("suspendre");
    await muette("pause", faits.affiche);
    await regler("reprendre");
    await temoins(1);
    return juger();
  }

  banc.MODES.push(MODE_REGLAGES);
  banc.MODES_AGENT[MODE_REGLAGES] = { delaiMs: banc.delaiMs, langue: "fr", moteur, preparer: poserFichiers };
  banc.MESURES[MODE_REGLAGES] = mesurer(parcours);
  return { parcours };
}
