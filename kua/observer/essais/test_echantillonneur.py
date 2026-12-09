"""Essais de kua/observer/echantillonneur.py : arbre de processus et lecture de `lsof -F pcPn`.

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
            102: (101, "/tmp/obs/Kua.app/Contents/Resources/app/extensions/kilocode.kilo-code/bin/kilo serve --port 0"),
            103: (102, "/bin/bash -c printf"),
            200: (1, EXE + "-autre"),  # préfixe sans séparateur : pas Kua
            201: (1, "/usr/bin/python3 faux_modele.py"),
        }
        self.assertEqual(echantillonneur.arbre(table, EXE), {100, 101, 102, 103})

    def test_sans_kua_vide(self):
        self.assertEqual(echantillonneur.arbre({1: (0, "/sbin/launchd")}, EXE), set())


class LsofF(unittest.TestCase):
    def test_champs(self):
        texte = "p102\nckilo\nf20\nPTCP\nn10.0.0.5:51000->93.184.216.34:443\nf21\nPTCP\nn*:4096\np101\ncKua Helper\nf30\nPUDP\nn*:5353\n"
        self.assertEqual(echantillonneur.lire_lsof_f(texte), [
            ("102", "kilo", "TCP", "10.0.0.5:51000->93.184.216.34:443"),
            ("102", "kilo", "TCP", "*:4096"),
            ("101", "Kua Helper", "UDP", "*:5353"),
        ])

    def test_vide(self):
        self.assertEqual(echantillonneur.lire_lsof_f(""), [])


if __name__ == "__main__":
    unittest.main()
