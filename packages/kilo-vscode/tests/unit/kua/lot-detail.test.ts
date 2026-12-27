// Les demandes de détail des fichiers modifiés partent en un seul lot git quand leurs minuteries sont déjà posées, même
// si elles n'ont pas la même milliseconde. Sans git : un faux chargeur note ce qui part seul et ce qui part ensemble.
import { describe, expect, it } from "bun:test"
import { createDiffCache } from "../../../src/agent-manager/local-diff-cache"
import { summarize, type Meta } from "../../../src/agent-manager/local-diff-batch"

const meta = (file: string): Meta => ({
  file,
  additions: 1,
  deletions: 0,
  status: "modified",
  tracked: true,
  generatedLike: false,
  binary: false,
  stamp: "1",
})

// `ecartMs` : le temps qui passe entre deux poses de minuterie, comme sur une machine chargée.
async function demander(files: string[], ecartMs: number) {
  const metas = files.map(meta)
  const lots: string[][] = []
  const seuls: string[] = []
  const cache = createDiffCache({
    summary: async () => ({ anc: "ancetre", metas, entries: metas.map(summarize) }),
    file: async () => null,
    detail: async (_dir, _anc, one) => {
      seuls.push(one.file)
      return summarize(one)
    },
    batch: async (_dir, _anc, group) => {
      lots.push(group.map((one) => one.file))
      return { entries: new Map(group.map((one) => [one.file, summarize(one)])), deferred: new Set<string>() }
    },
  })
  await cache.summary("dossier", "base")
  const rendus = await Promise.all(
    files.map(
      (file) =>
        new Promise<Awaited<ReturnType<typeof cache.file>>>((resolve, reject) => {
          Bun.sleepSync(ecartMs)
          setTimeout(() => void cache.file("dossier", "base", file).then(resolve, reject), 0)
        }),
    ),
  )
  return { lots, seuls, rendus: rendus.map((one) => one?.file) }
}

describe("kua lot de détails", () => {
  it("des minuteries posées à quelques millisecondes d'écart partent en un seul lot", async () => {
    const files = ["a.ts", "b.ts", "c.ts"]
    expect(await demander(files, 3)).toEqual({ lots: [files], seuls: [], rendus: files })
  })

  it("une demande seule part seule", async () => {
    expect(await demander(["a.ts"], 0)).toEqual({ lots: [], seuls: ["a.ts"], rendus: ["a.ts"] })
  })
})
