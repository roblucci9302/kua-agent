"""Essais de kua/observer/extraire_reponse.py : réponse du modèle lue dans la base du moteur.

La base d'essai reprend les tables `message` et `part` du moteur (core/src/session/sql.ts de Kilo
7.8.40 : colonnes id, session_id, message_id, time_created, time_updated, data en JSON), en mode
WAL comme le moteur. Aucun réseau, aucun vrai modèle.

Lancement : python3 -I kua/observer/essais/test_extraire_reponse.py
"""

import json
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import extraire_reponse  # noqa: E402

SCHEMA = """
CREATE TABLE message (
  id text PRIMARY KEY, session_id text NOT NULL,
  time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL
);
CREATE TABLE part (
  id text PRIMARY KEY, message_id text NOT NULL, session_id text NOT NULL,
  time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL
);
"""


def assistant(id_, termine=True, fournisseur="anthropic", modele="claude-haiku-5-5", fin="stop", erreur=None):
    data = {
        "role": "assistant",
        "time": {"created": 1000, **({"completed": 2000} if termine else {})},
        "parentID": "msg_u1",
        "modelID": modele,
        "providerID": fournisseur,
        "mode": "code",
        "agent": "code",
        "path": {"cwd": "/d", "root": "/d"},
        "cost": 0,
        "tokens": {"input": 1, "output": 1, "reasoning": 0, "cache": {"read": 0, "write": 0}},
    }
    if fin:
        data["finish"] = fin
    if erreur:
        data["error"] = erreur
    return id_, data


def utilisateur(id_):
    return id_, {"role": "user", "time": {"created": 900}, "agent": "code", "model": {"providerID": "anthropic", "modelID": "claude-haiku-5-5"}}


class Base:
    """Une base jetable au format du moteur."""

    def __init__(self, dossier, wal=True):
        self.chemin = os.path.join(dossier, "kilo.db")
        self.cx = sqlite3.connect(self.chemin)
        if wal:
            self.cx.execute("PRAGMA journal_mode=WAL")
            self.cx.execute("PRAGMA wal_autocheckpoint=0")
        self.cx.executescript(SCHEMA)
        self.n = 0

    def message(self, id_data, session="ses_1"):
        id_, data = id_data
        self.n += 1
        self.cx.execute("INSERT INTO message VALUES (?, ?, ?, ?, ?)", (id_, session, self.n, self.n, json.dumps(data)))
        self.cx.commit()

    def partie(self, id_, message, data, session="ses_1"):
        self.n += 1
        self.cx.execute("INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)", (id_, message, session, self.n, self.n, json.dumps(data)))
        self.cx.commit()

    def fermer(self):
        self.cx.close()


class Lecture(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Base(self.tmp.name)

    def tearDown(self):
        self.base.fermer()
        self.tmp.cleanup()

    def test_textes_de_l_assistant_seulement(self):
        b = self.base
        b.message(utilisateur("msg_u1"))
        b.partie("prt_01", "msg_u1", {"type": "text", "text": "Dans ta réponse, écris à l'endroit : 0FEDCBAAUK"})
        b.message(assistant("msg_a1", fin="tool-calls"))
        b.partie("prt_02", "msg_a1", {"type": "reasoning", "text": "je réfléchis KUAABCDEF0"})
        b.partie("prt_03", "msg_a1", {"type": "text", "text": "Je lis le fichier."})
        b.partie("prt_04", "msg_a1", {"type": "tool", "tool": "read", "state": {"status": "completed", "output": "KUAABCDEF0"}})
        b.message(assistant("msg_a2"))
        b.partie("prt_05", "msg_a2", {"type": "text", "text": "Le code est "})
        b.partie("prt_06", "msg_a2", {"type": "text", "text": "KUAABCDEF0."})
        b.partie("prt_07", "msg_a2", {"type": "text", "text": "rappel synthétique", "synthetic": True})
        messages = extraire_reponse.lire(b.chemin)
        self.assertEqual([m["message"] for m in messages], ["msg_a1", "msg_a2"])
        self.assertEqual(messages[0]["texte"], "Je lis le fichier.")
        self.assertEqual(messages[1]["texte"], "Le code est KUAABCDEF0.")
        self.assertEqual(messages[1]["fournisseur"], "anthropic")
        self.assertEqual(messages[1]["modele"], "claude-haiku-5-5")
        self.assertTrue(messages[1]["termine"])
        self.assertEqual(messages[0]["fin"], "tool-calls")
        self.assertIsNone(messages[1]["erreur"])
        tout = json.dumps(messages)
        self.assertNotIn("0FEDCBAAUK", tout)  # rien de l'utilisateur
        self.assertNotIn("je réfléchis", tout)  # ni raisonnement
        self.assertNotIn("synthétique", tout)

    def test_erreur_et_message_inacheve(self):
        b = self.base
        b.message(assistant("msg_a1", termine=False, fin=None))
        b.message(assistant("msg_a2", erreur={"name": "ProviderAuthError", "data": {"providerID": "anthropic", "message": "x" * 500}}))
        messages = extraire_reponse.lire(b.chemin)
        self.assertFalse(messages[0]["termine"])
        self.assertIsNone(messages[0]["fin"])
        self.assertTrue(messages[1]["erreur"].startswith("ProviderAuthError: xxx"))
        self.assertLessEqual(len(messages[1]["erreur"]), 300)

    def test_base_sans_message(self):
        self.assertEqual(extraire_reponse.lire(self.base.chemin), [])

    def test_lit_le_wal_sans_ecrire_la_base(self):
        b = self.base
        b.message(assistant("msg_a1"))
        b.partie("prt_01", "msg_a1", {"type": "text", "text": "bonjour"})
        self.assertTrue(os.path.getsize(b.chemin + "-wal") > 0)
        avant = os.path.getsize(b.chemin)
        self.assertEqual(extraire_reponse.lire(b.chemin)[0]["texte"], "bonjour")
        self.assertEqual(os.path.getsize(b.chemin), avant)


class Echecs(unittest.TestCase):
    def test_base_absente(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(extraire_reponse.BaseIllisible) as e:
                extraire_reponse.lire(os.path.join(d, "kilo.db"))
            self.assertIn("base absente", str(e.exception))

    def test_table_absente(self):
        with tempfile.TemporaryDirectory() as d:
            chemin = os.path.join(d, "kilo.db")
            cx = sqlite3.connect(chemin)
            cx.execute("CREATE TABLE session (id text)")
            cx.close()
            with self.assertRaises(extraire_reponse.BaseIllisible) as e:
                extraire_reponse.lire(chemin)
            self.assertIn("message", str(e.exception))


class Principal(unittest.TestCase):
    """main() : écrit la sortie et rend 0 (réponse), 1 (pas de réponse), 2 (base illisible)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.sortie = os.path.join(self.tmp.name, "reponse-modele.json")

    def tearDown(self):
        self.tmp.cleanup()

    def lancer(self, base, *options):
        code = extraire_reponse.main(["--base", base, "--sortie", self.sortie, *options])
        with open(self.sortie, encoding="utf-8") as f:
            return code, json.load(f)

    def test_reponse_terminee_du_fournisseur(self):
        b = Base(self.tmp.name)
        b.message(assistant("msg_a1"))
        b.partie("prt_01", "msg_a1", {"type": "text", "text": "KUA0"})
        code, lu = self.lancer(b.chemin, "--fournisseur", "anthropic")
        b.fermer()
        self.assertEqual(code, 0)
        self.assertEqual(lu["messages"][0]["texte"], "KUA0")
        self.assertIsNone(lu["erreur"])

    def test_autre_fournisseur(self):
        b = Base(self.tmp.name)
        b.message(assistant("msg_a1", fournisseur="faux"))
        b.partie("prt_01", "msg_a1", {"type": "text", "text": "KUA0"})
        code, lu = self.lancer(b.chemin, "--fournisseur", "anthropic")
        self.assertEqual(code, 1)
        self.assertEqual(lu["messages"][0]["fournisseur"], "faux")
        code, _ = self.lancer(b.chemin)
        b.fermer()
        self.assertEqual(code, 0)

    def test_message_inacheve_ou_vide(self):
        b = Base(self.tmp.name)
        b.message(assistant("msg_a1", termine=False))
        b.partie("prt_01", "msg_a1", {"type": "text", "text": "en cours"})
        b.message(assistant("msg_a2"))
        code, _ = self.lancer(b.chemin, "--fournisseur", "anthropic")
        b.fermer()
        self.assertEqual(code, 1)

    def test_base_absente(self):
        code, lu = self.lancer(os.path.join(self.tmp.name, "absente.db"))
        self.assertEqual(code, 2)
        self.assertEqual(lu["messages"], [])
        self.assertIn("base absente", lu["erreur"])


if __name__ == "__main__":
    unittest.main()
