// kua_change: fichier propre à Kua (M12a, partie F). L'écran d'une demande de sortie du bac : la carte réelle (fixture
// tests/fixtures/kua/carte-sortie.tsx), la fin d'une longue commande, et l'approbation automatique, qui n'y répond pas.
import { afterEach, describe, expect, it } from "bun:test"
import * as vscode from "vscode"
import type { Event, KiloClient } from "@kilocode/sdk/v2/client"
import { registerToggleAutoApprove } from "../../../src/commands/toggle-auto-approve"
import type { KiloConnectionService } from "../../../src/services/cli-backend/connection-service"
import { separerLAide } from "../../../webview-ui/src/kua/arriere"
import { finDeCommande, lireSortie } from "../../../webview-ui/src/kua/sortie-lecture"
import { texteKua } from "../../../webview-ui/src/kua/textes"
import { jouerCarte } from "./decor-carte"

const lireReglages = vscode.workspace.getConfiguration

afterEach(() => {
  Object.assign(vscode.workspace, { getConfiguration: lireReglages })
})

describe("kua bac : sortie ecran", () => {
  it("la carte : avertissement, commande entière, raison de l'agent, en français et en anglais", async () => {
    await jouerCarte("carte-sortie", [])
  })

  it("la fin d'une longue commande se montre, avec ce qui la cachait", () => {
    expect(finDeCommande("git clone a b")).toBeUndefined()
    expect(finDeCommande("a\nb\nc\nd")).toBeUndefined()
    expect(finDeCommande("a\nb\nc\nd\nrm x")).toEqual({ lignes: 5, fin: "a\\nb\\nc\\nd\\nrm x" })
    const loin = finDeCommande(`echo a${"\u00a0".repeat(400)}; rm\u200b x   \n\n`)
    expect(loin).toEqual({ lignes: 3, fin: "echo a [400 × ␣] ; rm\\u200b x" })
    const large = finDeCommande("😀".repeat(500))
    expect([...(large?.fin ?? "")]).toEqual(Array(160).fill("😀"))
  })

  it("mal formée, la demande reste une sortie ; une carte de git n'en est pas une", () => {
    const lire = (args: Record<string, unknown>, toolName = "sandbox_escalation") => lireSortie({ toolName, args })
    for (const horsDuBac of [null, true, "x", {}, { raison: 3, dossier: "", motif: "inconnu" }])
      expect(lire({ horsDuBac })).toEqual({ raison: undefined, dossier: undefined, motif: undefined })
    expect(lire({ horsDuBac: { motif: "serveur" } })?.motif).toBe("serveur")
    expect(lire({ command: "git push" })).toBeUndefined()
    expect(lire({ horsDuBac: { raison: "x" } }, "bash")).toBeUndefined()
  })

  it("un dossier qui ne mène plus au même endroit : la carte dit lequel et le bon remède, en français et en anglais", async () => {
    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const { deplace } = await import("../../../../kilo-sandbox/src/kua")
    const t = (langue: string) => (cle: string, valeurs?: Record<string, string | number | boolean>) =>
      (texteKua(langue, cle) ?? cle).replace("{{dossier}}", String(valeurs?.dossier))
    const cas = [
      ["projet", "ouvre le vrai dossier", "open the real folder"],
      ["moteur", "Redémarre Kua", "Restart Kua"],
      ["reglage", "dans les réglages", "in the settings"],
      ["perdu", "ne sait plus où menait", "no longer knows where"],
      ["perdu", "le vrai dossier dans une fenêtre de Kua", "in a Kua window"],
      ["perdu", "aux projets de la fenêtre « Agents » ne suffit pas", "the projects of the Agents window is not enough"],
      ["perdu", "remplaces-y le raccourci", "replace the shortcut there"],
      ["disque", "ibère de la place sur le disque", "ree some disk space"],
    ] as const
    for (const [remede, francais, anglais] of cas) {
      // La phrase exacte du moteur, précédée de ce que son erreur ajoute.
      const modele = deplace("/un dossier/ici", remede)
      const erreur = `PermissionDenied: Sandbox.racines (/autre): ${modele}`
      const textes = [traduireRefus(erreur, t("fr")), traduireRefus(erreur, t("en")), modele]
      for (const texte of textes) expect(texte).toContain("/un dossier/ici")
      expect(textes[0]).toContain(francais)
      expect(textes[1]).toContain(anglais)
      expect(modele.toLowerCase()).toContain(anglais.toLowerCase())
      // Redémarrer ne répare que ce que le redémarrage oublie.
      if (remede !== "moteur") for (const texte of textes) expect(texte).not.toMatch(/redémarre|restart/i)
    }
    expect(traduireRefus("PermissionDenied: Sandbox.writeFile (/x): Write denied by sandbox", t("fr"))).toBeUndefined()
  })

  it("l'approbation automatique allumée ne répond pas à une demande de sortie", async () => {
    const reponses: string[] = []
    const enAttente = [
      { id: "sortie", metadata: { sandboxEscalation: true } },
      { id: "ordinaire", metadata: {} },
      { id: "geste", metadata: { gesteEnLigne: true } },
    ]
    Object.assign(vscode.workspace, {
      getConfiguration: () => ({ get: () => true, inspect: () => ({ globalValue: true }), update: async () => {} }),
    })
    // as : le geste ne se sert que de ces deux appels du moteur et de ces deux lectures de la connexion.
    const moteur = {
      permission: {
        // Une demande à laquelle on a répondu quitte la liste : c'est ainsi que le geste sait que sa réponse a compté.
        list: async () => ({ data: enAttente.filter((demande) => !reponses.includes(demande.id)) }),
        reply: async (reponse: { requestID: string }) => void reponses.push(reponse.requestID),
      },
    } as unknown as KiloClient
    const connexion = {
      getClient: () => moteur,
      getPermissionDirectory: () => "/projet",
    } as unknown as KiloConnectionService
    const geste = registerToggleAutoApprove(
      { subscriptions: [] } as unknown as vscode.ExtensionContext, // as : seule la liste sert
      connexion,
      () => "/projet",
      () => ["/projet"],
    )
    expect(geste.active()).toBe(true)
    const demande = (properties: object) =>
      ({ type: "permission.asked", properties: { sessionID: "s", ...properties } }) as Extract<
        Event,
        { type: "permission.asked" }
      > // as : les champs lus par le geste
    expect(await geste.approve(demande(enAttente[0]!))).toBe(false)
    expect(reponses).not.toContain("sortie")
    expect(await geste.approve(demande(enAttente[1]!))).toBe(true)
    // Un geste de l'agent sur un site public attend un vrai clic, lui aussi.
    expect(await geste.approve(demande(enAttente[2]!))).toBe(false)
    expect(reponses).toEqual(["ordinaire"])
    // Éteinte puis rallumée, elle répond à tout ce qui attendait déjà, sauf à la sortie et au geste.
    enAttente.push({ id: "ancienne", metadata: {} })
    await geste.toggle()
    expect(await geste.toggle()).toBe(true)
    expect(reponses).toEqual(["ordinaire", "ancienne"])
  })
})

describe("kua sans accord : ecran", () => {
  it("la carte qui demande les fichiers personnels : ce qui s'ouvre, la commande entière, la raison de l'agent", async () => {
    await jouerCarte("carte-sortie", ["fichiers"])
  })

  it("mal formée, la demande reste une demande de fichiers personnels ; une commande ordinaire n'en est pas une", () => {
    const lire = (args: Record<string, unknown>, toolName = "bash") => lireSortie({ toolName, args })
    for (const fichiersPersonnels of [null, true, "x", {}, { raison: 3 }])
      expect(lire({ fichiersPersonnels })).toMatchObject({ fichiers: true, raison: undefined })
    expect(lire({ fichiersPersonnels: { raison: "npm" } })?.raison).toBe("npm")
    expect(lire({ command: "npm test" })).toBeUndefined()
    expect(lire({ fichiersPersonnels: { raison: "npm" } }, "edit")).toBeUndefined()
  })

  it("une protection impossible à préparer : la carte dit que rien n'a été lancé, en français et en anglais", async () => {
    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const phrase = "This command was not run: Kua could not prepare its protection."
    const t = (langue: string) => (cle: string) => texteKua(langue, cle) ?? cle
    const erreur = `Error: ${phrase} Go on with other work and tell the user. Reason: ENOENT`
    expect(traduireRefus(erreur, t("fr"))).toStartWith("Cette commande n'a pas été lancée")
    expect(traduireRefus(erreur, t("en"))).toStartWith("This command was not run")
    expect(traduireRefus("Error: ENOENT", t("fr"))).toBeUndefined()
    // Écrite par le moteur, que cet essai ne charge pas.
    expect(await Bun.file(new URL("../../../../opencode/src/kua/bac-clic.ts", import.meta.url)).text()).toContain(phrase)
  })

  it("un agent ou un outil arrêté avec les autres : la carte le dit en français et en anglais", async () => {
    const { formeDuRefus, traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const t = (langue: string) => (cle: string) => texteKua(langue, cle) ?? cle
    for (const { phrase, fichier, fr, en } of [
      { phrase: "Task cancelled by the user", fichier: "tool/task.ts", fr: "Cet agent a été arrêté.", en: "This agent was stopped." },
      { phrase: "Tool execution aborted", fichier: "session/processor.ts", fr: "Arrêté avant la fin.", en: "Stopped before the end." },
    ]) {
      expect(traduireRefus(phrase, t("fr"))).toBe(fr)
      expect(traduireRefus(phrase, t("en"))).toBe(en)
      expect(traduireRefus(`${phrase} : autre chose`, t("fr"))).toBeUndefined()
      // Ce n'est pas un refus : ni « Une autre solution », ni la reprise n'en dépendent.
      expect(formeDuRefus(phrase)).toBeUndefined()
      // Écrite par le moteur, que cet essai ne charge pas.
      expect(await Bun.file(new URL(`../../../../opencode/src/${fichier}`, import.meta.url)).text()).toContain(`"${phrase}"`)
    }
    // Un agent secondaire refusé : le moteur ajoute à son erreur de quoi le reprendre, pour le modèle seul.
    const { resumeHint } = await import("../../../../opencode/src/kilocode/task-resume")
    const refus = "The user rejected permission to use this specific tool call"
    for (const erreur of [`${refus}.`, `${refus} with the following feedback: pas ce fichier`, "Task cancelled by the user", "Aborted"]) {
      const seule = traduireRefus(erreur, t("fr"))
      expect(seule).toBeString()
      expect(traduireRefus(`${erreur}\n${resumeHint("ses_1")}`, t("fr"))).toBe(seule!)
      // Envoyé par un autre agent secondaire : chacun a ajouté la sienne.
      expect(traduireRefus(`${erreur}\n${resumeHint("ses_1")}\n${resumeHint("ses_2")}`, t("fr"))).toBe(seule!)
    }
  })

  it("un outil que l'agent n'a pas dans ce mode : la carte le nomme, en français et en anglais, sans la liste des autres", async () => {
    const { formeDuRefus, traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const t = (langue: string) => (cle: string, valeurs?: Record<string, string>) =>
      texteKua(langue, cle)?.replace("{{outil}}", valeurs?.outil ?? "") ?? cle
    // L'erreur vient de la bibliothèque du moteur : construite par elle, sa phrase ne peut pas changer sans que l'essai le dise.
    const chemin = Bun.resolveSync("ai", new URL("../../../../opencode/src", import.meta.url).pathname)
    // as : importé par son chemin, le paquet n'a pas de type ici.
    const { NoSuchToolError } = (await import(chemin)) as {
      NoSuchToolError: new (faits: { toolName: string; availableTools?: string[] }) => Error
    }
    for (const availableTools of [["bash", "grep"], undefined]) {
      const erreur = new NoSuchToolError({ toolName: "edit", availableTools }).message
      expect(traduireRefus(erreur, t("fr"))).toBe("L'agent n'a pas l'outil « edit » dans ce mode. Rien n'a été fait.")
      expect(traduireRefus(erreur, t("en"))).toBe("The agent does not have the “edit” tool in this mode. Nothing was done.")
      expect(formeDuRefus(erreur)).toBeUndefined()
    }
  })

  it("une règle interdit l'action : la carte le dit en une phrase, sans montrer les règles", async () => {
    const { formeDuRefus, traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const { DeniedError } = await import("../../../../core/src/v1/permission")
    const t = (langue: string) => (cle: string) => texteKua(langue, cle) ?? cle
    const erreur = new DeniedError({ ruleset: [{ permission: "edit", pattern: "*", action: "deny" }] }).message
    expect(traduireRefus(erreur, t("fr"))).toBe("Une règle interdit cette action ici. Rien n'a été fait.")
    expect(traduireRefus(erreur, t("en"))).toBe("A rule forbids this action here. Nothing was done.")
    expect(formeDuRefus(erreur)).toBeUndefined()
  })

  it("le compte des questions et la flèche qui les replie se disent dans la langue affichée", async () => {
    expect(texteKua("fr", "question.summary")).toBe("Question {{n}} sur {{total}}")
    expect(texteKua("en", "question.summary")).toBe("Question {{n}} of {{total}}")
    const vue = await Bun.file(new URL("../../../webview-ui/src/components/chat/QuestionDock.tsx", import.meta.url)).text()
    expect(vue).not.toMatch(/"(Expand|Collapse)"/)
    for (const cle of ["kua.question.deplier", "kua.question.replier"]) {
      expect(vue).toContain(`"${cle}"`)
      expect(texteKua("fr", cle)).toBeString()
      expect(texteKua("en", cle)).toBeString()
    }
  })

  it("un serveur qui survit à Kua : la carte dit qu'il garde cet accès", async () => {
    await jouerCarte("carte-sortie", ["persistant"])
    for (const persistant of [false, "oui", undefined])
      expect(lireSortie({ toolName: "bash", args: { fichiersPersonnels: { persistant } } })).not.toHaveProperty("persistant")
  })

  it("un programme en arrière-plan qui bute sur la fermeture : la carte garde sa sortie, sans la phrase du moteur", async () => {
    const moteur = await Bun.file(new URL("../../../../opencode/src/kua/bac-clic.ts", import.meta.url)).text()
    const aide = /AIDE_DE_FOND =\s+"([^"]+)"/.exec(moteur)?.[1]
    if (!aide) throw new Error("pas pu vérifier : la phrase du moteur a changé de place")
    expect(separerLAide(`${aide}\n\nid: bgp_1\n\nstatus: ready`)).toEqual({ aide: true, reste: "id: bgp_1\n\nstatus: ready" })
    expect(separerLAide(`npm ERR!\n${aide}`)).toEqual({ aide: false, reste: `npm ERR!\n${aide}` })
    expect(separerLAide(undefined)).toEqual({ aide: false, reste: undefined })
    for (const langue of ["fr", "en"]) expect(texteKua(langue, "kua.arriere.aide")).toBeString()
  })

  it("le réseau d'un programme en arrière-plan : la carte retire les phrases du moteur et les dit dans sa langue", async () => {
    const moteur = await Bun.file(new URL("../../../../opencode/src/kua/adresses.ts", import.meta.url)).text()
    const [reseau, survivant] = ["RESEAU_DE_FOND", "AIDE_SURVIVANT"].map(
      (nom) => new RegExp(`${nom} =\\s+"([^"]+)"`).exec(moteur)?.[1],
    )
    if (!reseau || !survivant) throw new Error("pas pu vérifier : les phrases du moteur ont changé de place")
    const fiche = "id: bgp_1\n\nstatus: ready"
    expect(separerLAide(`${reseau} Suite.\n\n${fiche}`)).toEqual({ aide: false, reseau: true, reste: fiche })
    expect(separerLAide(`${survivant}\n\n${reseau}\n\n${fiche}`)).toEqual({ aide: false, survivant: true, reseau: true, reste: fiche })
    // Le programme peut écrire la même phrase plus loin : elle est à lui.
    expect(separerLAide(`${fiche}\n\n${reseau}`)).toEqual({ aide: false, reste: `${fiche}\n\n${reseau}` })
    for (const cle of ["reseau", "survivant"])
      for (const langue of ["fr", "en"]) expect(texteKua(langue, `kua.arriere.${cle}`)).toBeString()
  })

  it("le dossier d'un programme n'existe plus : la carte le nomme, en français et en anglais", async () => {
    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const t = (langue: string) => (cle: string, valeurs?: Record<string, string | number | boolean>) =>
      (texteKua(langue, cle) ?? cle).replace("{{dossier}}", String(valeurs?.dossier))
    const moteur = await Bun.file(new URL("../../../../opencode/src/kua/bac-arriere-plan.ts", import.meta.url)).text()
    const phrase = /`(This command was not run: the folder [^`]+)`/.exec(moteur)?.[1]?.replace("${nu.cwd}", "/projet/site")
    if (!phrase) throw new Error("pas pu vérifier : la phrase du moteur a changé de place")
    expect(traduireRefus(`Error: ${phrase}`, t("fr"))).toBe(
      "Cette commande n'a pas été lancée : son dossier, /projet/site, n'existe plus.",
    )
    expect(traduireRefus(`Error: ${phrase}`, t("en"))).toBe("This command was not run: its folder, /projet/site, no longer exists.")
  })
})

describe("kua sites demandes : ecran", () => {
  it("la carte : un site par ligne, ce qui reste fermé, la commande entière, la description de l'agent", async () => {
    await jouerCarte("carte-sortie", ["sites"])
  })

  it("mal formée, la demande reste une demande de site ; une commande ordinaire n'en est pas une", () => {
    const lire = (sitesDemandes: unknown, toolName = "bash") => lireSortie({ toolName, args: { sitesDemandes } })
    for (const mauvais of [null, true, "x", {}, { sites: "un.example" }, { sites: [3, ""] }])
      expect(lire(mauvais)).toEqual({ sites: [], raison: undefined, dossier: undefined })
    expect(lire({ sites: ["un.example"], raison: "doc" })).toMatchObject({ sites: ["un.example"], raison: "doc" })
    expect(lire({ sites: ["un.example"] }, "edit")).toBeUndefined()
  })

  it("une demande de site qui ne se pose pas : la carte dit pourquoi, en français et en anglais", async () => {
    const { traduireRefus } = await import("../../../../kilo-ui/src/kua/refus")
    const t = (langue: string) => (cle: string) => texteKua(langue, cle) ?? cle
    // Écrites par le moteur, que cet essai ne charge pas.
    const moteur = await Bun.file(new URL("../../../../opencode/src/kua/bac-sortie.ts", import.meta.url)).text()
    for (const { phrase, fr, en } of [
      { phrase: "This command was not run: `network_hosts` cannot be used as written", fr: "ne peut pas te proposer", en: "cannot offer you" },
      { phrase: "This command was not run: the user turned off or limited the network", fr: "tu as coupé ou limité", en: "you turned off or limited" },
    ]) {
      expect(moteur.replaceAll("\\`", "`")).toContain(phrase)
      expect(traduireRefus(`Error: ${phrase}, suite.`, t("fr"))).toContain(fr)
      expect(traduireRefus(`Error: ${phrase}, suite.`, t("en"))).toContain(en)
    }
  })
})
