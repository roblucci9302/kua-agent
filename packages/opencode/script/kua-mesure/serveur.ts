// kua_change: mesure temporaire (branche d'essai) : lancer tsserver dans le vrai bac des vérificateurs et lui parler.
import { execFile, spawn } from "node:child_process"
import { Effect } from "effect"
import { confine, run, type Profile } from "@kilocode/sandbox"
import { model } from "../../src/kilocode/process/env"
import { profilDesVerificateurs } from "../../src/kilocode/sandbox/policy"
import { bacDuProcessus } from "../../src/kua/bac-arriere-plan"

export const TS = process.env.MESURE_TS!
export type Executant = { nom: string; bin: string; avant: string[]; env: Record<string, string> }

export function executant(nom: "moteur" | "node", extra: string[] = []): Executant {
  if (nom === "node") return { nom, bin: process.env.MESURE_NODE!, avant: extra, env: {} }
  return { nom, bin: process.env.MESURE_MOTEUR!, avant: ["--no-install", "--no-env-file", ...extra], env: { BUN_BE_BUN: "1" } }
}

/** Le bac que la garde des vérificateurs applique, pour ce dossier de projet. */
export async function bacDe(projet: string): Promise<Profile> {
  const ctx = { directory: projet, worktree: projet, project: { vcs: "git" } } as any
  const bac = await Effect.runPromise(run(profilDesVerificateurs(ctx, {} as any), bacDuProcessus) as any)
  if (!bac) throw new Error("pas de bac de Kua : la mesure ne vaudrait rien")
  return bac as Profile
}

/** Comme `preparer` de la garde : la commande sous sandbox-exec, avec l'environnement du modèle. */
export function confiner(bac: Profile, command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return Effect.runSync(Effect.scoped(confine(bac, { command, args, cwd, environment: model(env) }) as any)) as any
}

export const ARGS = ["--disableAutomaticTypingAcquisition", "--useInferredProjectPerProjectRoot", "--suppressDiagnosticEvents", "--noGetErrOnBackgroundUpdate"]

export type Diag = { code: number; text: string; category: string; line: number }

export async function lancer(o: { projet: string; exe: Executant; cwd?: string; args?: string[]; dehors?: boolean; ts?: string }) {
  const argv = [...o.exe.avant, `${o.ts ?? TS}/lib/tsserver.js`, ...(o.args ?? ARGS)]
  const env = { ...process.env, ...o.exe.env }
  const cwd = o.cwd ?? o.projet
  const c = o.dehors
    ? { command: o.exe.bin, args: argv, environment: env }
    : confiner(await bacDe(o.projet), o.exe.bin, argv, cwd, env)
  const depart = performance.now()
  const enfant = spawn(c.command, [...c.args], { cwd, env: c.environment as any, stdio: ["pipe", "pipe", "pipe"] })
  let tampon = Buffer.alloc(0)
  let erreurs = ""
  let mort: string | undefined
  let seq = 0
  let pic = 0
  const attentes = new Map<number, { ok: (v: any) => void; non: (e: Error) => void }>()
  const evenements: string[] = []
  enfant.stderr.on("data", (d) => (erreurs = (erreurs + d).slice(-3000)))
  enfant.stdout.on("data", (d: Buffer) => {
    tampon = Buffer.concat([tampon, d])
    for (;;) {
      const fin = tampon.indexOf("\r\n\r\n")
      if (fin < 0) return
      const taille = Number(/Content-Length: (\d+)/.exec(tampon.subarray(0, fin).toString())?.[1])
      if (tampon.length < fin + 4 + taille) return
      const message = JSON.parse(tampon.subarray(fin + 4, fin + 4 + taille).toString())
      tampon = tampon.subarray(fin + 4 + taille)
      if (message.type === "event") evenements.push(message.event)
      if (message.type !== "response") continue
      attentes.get(message.request_seq)?.ok(message)
      attentes.delete(message.request_seq)
    }
  })
  enfant.on("close", (code, signal) => {
    mort = `tsserver arrêté (${code ?? signal}) : ${erreurs}`
    for (const a of attentes.values()) a.non(new Error(mort))
    attentes.clear()
  })
  const memoire = () =>
    new Promise<number>((ok) =>
      execFile("/bin/ps", ["-o", "rss=", "-p", String(enfant.pid)], (_e, sortie) => {
        const mo = Math.round(Number(String(sortie).trim() || 0) / 1024)
        pic = Math.max(pic, mo)
        ok(mo)
      }),
    )
  const horloge = setInterval(() => void memoire(), 100)
  const ecrire = (command: string, args: object) => {
    if (mort) throw new Error(mort)
    const numero = ++seq
    enfant.stdin.write(JSON.stringify({ seq: numero, type: "request", command, arguments: args }) + "\n")
    return numero
  }
  const demander = (command: string, args: object = {}) => {
    const numero = ecrire(command, args)
    return new Promise<any>((ok, non) => {
      const limite = setTimeout(() => non(new Error(`${command} : sans réponse après 180 s ${erreurs}`)), 180_000)
      attentes.set(numero, { ok: (v) => (clearTimeout(limite), ok(v)), non: (e) => (clearTimeout(limite), non(e)) })
    })
  }
  const ouvrir = (fichiers: { file: string; texte: string }[], fermer: string[] = []) =>
    demander("updateOpen", {
      openFiles: fichiers.map((f) => ({ file: f.file, fileContent: f.texte, projectRootPath: o.projet })),
      changedFiles: [],
      closedFiles: fermer,
    })
  const diags = async (file: string): Promise<Diag[]> => {
    const reponses = await Promise.all(
      ["syntacticDiagnosticsSync", "semanticDiagnosticsSync"].map((c) => demander(c, { file })),
    )
    for (const r of reponses) if (!r.success) throw new Error(`${file} : ${r.message}`)
    return reponses.flatMap((r) => r.body).map((d: any) => ({ code: d.code, text: d.text, category: d.category, line: d.start?.line }))
  }
  await demander("configure", { hostInfo: "kua" })
  return {
    pid: enfant.pid!,
    depart,
    demander,
    notifier: ecrire,
    ouvrir,
    diags,
    evenements,
    memoire,
    pic: () => pic,
    erreurs: () => erreurs,
    async arreter() {
      clearInterval(horloge)
      if (!mort) {
        const fin = new Promise((ok) => enfant.on("close", ok))
        enfant.kill("SIGKILL")
        await fin
      }
    },
  }
}
