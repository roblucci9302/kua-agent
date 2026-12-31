"""Essais de « observer.sh verifier » : la ligne du moteur lancé à la main, lue par outils/essais-ont-tourne.sh. Elle dit
« pass » seulement s'il a répondu et si rien d'inattendu n'est joint ; le code de sortie reste celui du verdict.

Lancement : python3 -I kua/observer/essais/test_verifier.py
"""

import os
import subprocess
import tempfile
import unittest

OBSERVER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "observer.sh")
LIGNE = "kua moteur lancé à la main > "
VERDICTS = {"0": "RIEN D'AUTRE JOINT", "1": "SITE INATTENDU : Kua", "2": "PAS PU VÉRIFIER"}
REPOND = "kua_lance\tok\tx\nmoteur_a_la_main\tok\tx\n"


class Verifier(unittest.TestCase):
    def jouer(self, code, verifications=REPOND, verdict=None):
        with tempfile.TemporaryDirectory() as obs:
            resultats = os.path.join(obs, "resultats")
            os.mkdir(resultats)
            contenus = {"code-verdict.txt": code, "verdict.txt": (verdict or VERDICTS.get(code, "")) + "\n",
                        "verifications.tsv": verifications}
            for nom, contenu in contenus.items():
                if contenu is not None:
                    with open(os.path.join(resultats, nom), "w", encoding="utf-8") as f:
                        f.write(contenu)
            fini = subprocess.run(["bash", OBSERVER, "verifier"], capture_output=True, encoding="utf-8",
                                  env={"PATH": os.environ["PATH"], "OBS": obs, "APP": "/x/Kua.app"})
        lignes = [ligne for ligne in fini.stdout.splitlines() if LIGNE in ligne]
        self.assertEqual(len(lignes), 1, fini.stdout + fini.stderr)
        return fini.returncode, lignes[0].split(" ", 1)[0], lignes[0]

    def test_il_repond_et_rien_d_inattendu(self):
        self.assertEqual(self.jouer("0")[:2], (0, "(pass)"))

    def test_un_site_inattendu(self):
        self.assertEqual(self.jouer("1")[:2], (1, "(fail)"))

    def test_pas_pu_verifier_n_est_pas_un_succes_et_le_dit(self):
        code, sens, ligne = self.jouer("2")
        self.assertEqual((code, sens), (2, "(fail)"))
        self.assertIn("pas pu vérifier", ligne)

    def test_un_moteur_muet_absent_ou_dit_deux_fois(self):
        for verifications in ("moteur_a_la_main\techec\tx\n", "kua_lance\tok\tx\n", None,
                              "moteur_a_la_main\tok\tx\nmoteur_a_la_main\techec\tx\n"):
            self.assertEqual(self.jouer("0", verifications)[1], "(fail)", verifications)

    def test_un_verdict_absent_ou_une_panne_de_l_analyse(self):
        self.assertEqual(self.jouer(None)[:2], (2, "(fail)"))
        self.assertEqual(self.jouer("1", verdict="Traceback")[:2], (2, "(fail)"))

    def test_la_verification_est_exigee(self):
        with open(OBSERVER, encoding="utf-8") as f:
            requises = [ligne for ligne in f if ligne.startswith("VERIFS_REQUISES=")]
        self.assertEqual(len(requises), 1)
        self.assertIn("moteur_a_la_main", requises[0])


if __name__ == "__main__":
    unittest.main()
