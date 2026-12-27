// kua_change: fichier propre à Kua (« après un refus, le panneau parle »).
// Sous un refus sans message qui a arrêté l'agent : une phrase et le bouton « Une autre solution », sans aucun appel au
// modèle avant le clic. Le vrai composant sur le vrai SessionProvider, sous happy-dom (tests/fixtures/kua/apres-refus.tsx).
import { describe, expect, it } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { preparerFixture } from "./fixture"

const jouer = preparerFixture("apres-refus")

describe("kua après un refus", () => {
  it("commande refusée : elle n'a pas été lancée, dit la phrase, et le bouton, une seule fois pour plusieurs refus", () => jouer("commande"), 30_000)
  it("autre outil refusé : « L'agent s'est arrêté là »", () => jouer("outil"), 30_000)
  it("ni avec un message, ni sans refus, ni ailleurs que sous le dernier message", () => jouer("aucun"), 30_000)
  it("seulement le tour fini ; le bouton disparaît dès qu'un message part", () => jouer("tour"), 30_000)
  it("ni chez un sous-agent, ni en lecture seule, ni en mission", () => jouer("ailleurs"), 30_000)
  it("le clic envoie la demande comme un message ordinaire ; un double clic n'en envoie qu'un", () => jouer("clic"), 30_000)
  it("en anglais", () => jouer("anglais"), 30_000)

  it("le fil le monte, avec son état de lecture seule", () => {
    const fil = fs.readFileSync(
      path.resolve(import.meta.dir, "../../../webview-ui/src/components/chat/MessageList.tsx"),
      "utf8",
    )
    expect(fil).toContain("<AutreSolution readonly={props.readonly} />")
  })
})
