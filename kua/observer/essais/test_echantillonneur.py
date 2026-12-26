"""Essais de kua/observer/echantillonneur.py : arbre de processus de Kua.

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


if __name__ == "__main__":
    unittest.main()
