import { test } from "bun:test"
import { Effect } from "effect"
import { lireLigne } from "@/tool/shell"
const D = "$"
const cas: Record<string, string> = {
  cite: `cat > "${D}TMPDIR/p3.py" <<'EOF'\nr("""  titre: string;\n}""","""x""")\ns=open(p).read()\nEOF\npython3 "${D}TMPDIR/p3.py"`,
  citeFr: `cat > a.py <<'EOF'\nr("l'essai", "${D}{membre} a \`déjà\`")\nEOF\npython3 a.py`,
  pwd: `cat > y.mts <<EOF\nimport * as m from '${D}PWD/src/l.ts';\nEOF\nnode y.mts`,
  pwdSeul: `cat > y.mts <<EOF\n${D}PWD\nEOF\nnode y.mts`,
  sansVariable: `cat > y.mts <<EOF\nconst ko = (code, f) => f();\nEOF\nnode y.mts`,
  apresVariable: `cat > y.mts <<EOF\nimport '${D}PWD/a.ts';\nconst ko = (code, f) => assert.throws(f, (e) => e && e.code === code);\n// l'essai\nEOF\nnode y.mts`,
  boucle: `for f in v w; do node "${D}TMPDIR/${D}f.mts" || echo "ECHEC ${D}f"; done; cat src/l.ts`,
  deux: `cat > a.py <<'EOF'\nprint(1)\nEOF\npython3 a.py\ncat > b.mts <<'EOF'\nconsole.log(1)\nEOF\nnode b.mts`,
  deuxDontUnLibre: `cat > a.py <<'EOF'\nprint(1)\nEOF\npython3 a.py\ncat > b.mts <<EOF\nimport '${D}PWD/a.ts';\nEOF\nnode b.mts`,
  libreEtBoucle: `cat > b.mts <<EOF\nimport '${D}PWD/a.ts';\nEOF\nfor f in v b; do node "${D}f.mts" || echo "ECHEC ${D}f"; done; cat a.ts`,
}
test("sonde", async () => {
  for (const [nom, ligne] of Object.entries(cas)) {
    const lu = await Effect.runPromise(lireLigne(ligne) as Effect.Effect<any>)
    console.log("SONDE", nom, JSON.stringify({ perdus: lu.perdus, mots: lu.commandes.map((une: any) => une.mots) }))
  }
})
