"""Essais de kua/observer/echantillonneur.py : arbre de processus de Kua, et rattachement des programmes détachés.

Lancement : python3 -I kua/observer/essais/test_echantillonneur.py
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import echantillonneur  # noqa: E402

EXE = "/tmp/obs/Kua.app/Contents/MacOS/Kua"


class Arbre(unittest.TestCase):
    def test_racine_et_descendants_seulement(self):
        table = {
            1: (0, "/sbin/launchd"),
            100: (1, EXE + " --user-data-dir /tmp/u"),
            101: (100, "/tmp/obs/Kua.app/Contents/Frameworks/Kua Helper (Plugin).app/x"),
            102: (101, "/tmp/obs/Kua.app/Contents/Resources/app/extensions/kua.agent/bin/kua serve --port 0"),
            103: (102, "/bin/bash -c printf"),
            200: (1, EXE + "-autre"),  # préfixe sans séparateur : pas Kua
            201: (1, "/usr/bin/python3 faux_modele.py"),
        }
        self.assertEqual(echantillonneur.arbre(table, EXE), {100, 101, 102, 103})

    def test_sans_kua_vide(self):
        self.assertEqual(echantillonneur.arbre({1: (0, "/sbin/launchd")}, EXE), set())


class Releve(unittest.TestCase):
    def test_un_programme_de_l_application_detache_reste_kua(self):
        table = {
            1: (0, "/sbin/launchd"),
            300: (1, "/tmp/obs/Kua.app/Contents/Frameworks/chrome_crashpad_handler --x"),
            301: (300, "/usr/bin/curl https://exemple.test"),
            302: (1, "/tmp/obs/Kua.app.bis/outil"),
        }
        self.assertEqual(echantillonneur.arbre(table, EXE, "/tmp/obs/Kua.app"), {300, 301})


APP = "/tmp/obs/Kua.app"
MARQUE = " KILO_TEST_HOME=/private/var/folders/x/T/kua-coque-AbC123/home PATH=/usr/bin"


class Rattachement(unittest.TestCase):
    """Un programme dont le parent meurt avant d'être relevé passe sous launchd : il reste à Kua."""

    AVANT = {1: (0, 1, "/sbin/launchd"), 50: (1, 50, "/Users/runner/runners/bin/Runner.Listener run"),
             60: (50, 50, "bash observer.sh")}
    KUA = {100: (60, 100, EXE + " --user-data-dir /tmp/u"), 101: (100, 101, "/bin/bash -c x")}

    def suivre(self, *tables, environnements=None, chemins=None):
        suivi = echantillonneur.Suivi(APP)
        categories, kua = {}, set()
        for table in (self.AVANT, *tables):
            vus, nouveaux = suivi.tour(table, lambda pids: {p: (environnements or {}).get(p, "") for p in pids},
                                       (chemins or {}).get)
            categories.update(vus)
            kua.update(nouveaux)
        return categories, kua

    def test_orphelin_reconnu_a_la_variable_de_la_seance(self):
        orphelin = {200: (1, 200, "/usr/local/bin/python3 x.py")}
        categories, kua = self.suivre({**self.AVANT, **orphelin}, environnements={200: "python3 x.py" + MARQUE})
        self.assertIn(200, kua)
        self.assertEqual(categories[200], "marque")

    def test_orphelin_reste_dans_le_groupe_d_un_programme_de_kua(self):
        _, kua = self.suivre({**self.AVANT, **self.KUA}, {**self.AVANT, 300: (1, 101, "/usr/bin/curl x")})
        self.assertIn(300, kua)

    def test_le_groupe_de_l_outil_n_est_pas_a_kua(self):
        _, kua = self.suivre({**self.AVANT, 100: (60, 50, EXE + " --open-url y"), 400: (60, 50, "node seance.mjs")})
        self.assertEqual(kua, {100})

    def test_le_moteur_lance_a_la_main_par_l_outil_est_a_kua_avec_ses_programmes(self):
        # Vu d'abord sous le nom de l'outil qui le lance, puis comme le moteur ; sans la marque, son chemin suffit.
        outil = {400: (60, 50, "node seance.mjs")}
        moteur = APP + "/Contents/Resources/app/extensions/kua.agent/bin/kua run --model banc/banc-modele x"
        _, kua = self.suivre({**self.AVANT, **outil, 401: (400, 50, "node seance.mjs")},
                             {**self.AVANT, **outil, 401: (400, 50, moteur), 402: (401, 50, "/usr/bin/git status")})
        self.assertEqual(kua, {401, 402})

    def test_orphelin_sans_rien_qui_le_rattache(self):
        categories, kua = self.suivre({**self.AVANT, 500: (1, 500, "/usr/bin/curl https://exemple.test")})
        self.assertNotIn(500, kua)
        self.assertEqual(categories[500], "autre")

    def test_services_de_macos_et_programmes_du_runner(self):
        categories, _ = self.suivre({**self.AVANT, 600: (1, 600, "/usr/libexec/nsurlsessiond"),
                                     601: (50, 50, "/Users/runner/runners/bin/Runner.Worker"),
                                     602: (601, 50, "curl x"), 603: (60, 50, "node seance.mjs")})
        self.assertEqual([categories[p] for p in (50, 600, 601, 602, 603)], ["hors", "macos", "hors", "hors", "hors"])

    def test_service_de_macos_reconnu_a_son_executable_pas_a_son_nom_d_appel(self):
        systeme = "/System/Library/PrivateFrameworks/X.framework/Resources/amsondevicestoraged"
        categories, _ = self.suivre({**self.AVANT, 700: (1, 700, "amsondevicestoraged")}, chemins={700: systeme})
        self.assertEqual(categories[700], "macos")
        categories, _ = self.suivre({**self.AVANT, 700: (1, 700, "/usr/libexec/faux")}, chemins={700: "/tmp/faux"})
        self.assertEqual(categories[700], "autre")

    def test_le_lanceur_de_launchd_est_relu_une_fois_remplace(self):
        suivi = echantillonneur.Suivi(APP)
        lire = lambda pids: {}
        suivi.tour(self.AVANT, lire)
        avant, _ = suivi.tour({**self.AVANT, 800: (1, 800, "xpcproxy com.exemple")}, lire,
                              lambda pid: "/usr/libexec/xpcproxy")
        self.assertNotIn(800, avant)
        apres, _ = suivi.tour({**self.AVANT, 800: (1, 800, "storekitagent")}, lire,
                              lambda pid: "/System/Library/storekitagent")
        self.assertEqual(apres[800], "macos")


if __name__ == "__main__":
    unittest.main()
