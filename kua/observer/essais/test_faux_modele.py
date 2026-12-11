"""Essais de kua/observer/faux_modele.py : décision pure, puis le serveur sur 127.0.0.1 (boucle locale).

Lancement : python3 -I kua/observer/essais/test_faux_modele.py
"""

import http.client
import json
import os
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import faux_modele  # noqa: E402

DOSSIER = "/tmp/dossier-ouvert"
OUTILS = [{"type": "function", "function": {"name": n, "parameters": {}}} for n in ("read", "write", "bash")]


def requete(messages, outils=True, flux=True):
    corps = {"model": "faux", "messages": messages, "stream": flux}
    if outils:
        corps["tools"] = OUTILS
    return corps


UTILISATEUR = [{"role": "system", "content": "..."}, {"role": "user", "content": "Explique ce code"}]
RESULTAT_OUTIL = {"role": "tool", "tool_call_id": "x", "content": "ok"}


class Decision(unittest.TestCase):
    def test_sans_outils_texte(self):
        r = faux_modele.decider(requete(UTILISATEUR, outils=False), DOSSIER)
        self.assertEqual(r["type"], "texte")

    def test_premier_tour_ecrit_le_fichier(self):
        r = faux_modele.decider(requete(UTILISATEUR), DOSSIER)
        self.assertEqual(r["type"], "outil")
        self.assertEqual(r["nom"], "write")
        self.assertEqual(r["arguments"]["filePath"], os.path.join(DOSSIER, "bonjour.txt"))
        self.assertIn(faux_modele.MARQUEUR, r["arguments"]["content"])

    def test_deuxieme_tour_lance_la_commande(self):
        r = faux_modele.decider(requete(UTILISATEUR + [{"role": "assistant", "content": ""}, RESULTAT_OUTIL]), DOSSIER)
        self.assertEqual(r["nom"], "bash")
        self.assertIn("commande-lancee.txt", r["arguments"]["command"])
        self.assertEqual(r["arguments"]["workdir"], DOSSIER)

    def test_troisieme_tour_texte_final(self):
        r = faux_modele.decider(requete(UTILISATEUR + [RESULTAT_OUTIL, RESULTAT_OUTIL]), DOSSIER)
        self.assertEqual(r["type"], "texte")
        self.assertTrue(r["fin"])

    def test_outil_absent_de_la_liste_texte_et_signale(self):
        corps = requete(UTILISATEUR)
        corps["tools"] = [{"type": "function", "function": {"name": "read"}}]
        r = faux_modele.decider(corps, DOSSIER)
        self.assertEqual(r["type"], "texte")
        self.assertIn("write", r["absent"])

    def test_scenario_texte_seul(self):
        mot = "kua-scenario:texte Bonjour"
        en_morceaux = [{"type": "text", "text": "<contexte>"}, {"type": "text", "text": mot}]
        for contenu in (mot, en_morceaux):
            for resultats in (0, 1, 2, 3):
                messages = [{"role": "system", "content": "..."}, {"role": "user", "content": contenu}]
                messages += [RESULTAT_OUTIL] * resultats
                for outils in (True, False):
                    with self.subTest(contenu=type(contenu).__name__, resultats=resultats, outils=outils):
                        r = faux_modele.decider(requete(messages, outils=outils), DOSSIER)
                        self.assertEqual(r["type"], "texte")
                        self.assertEqual(r["texte"], faux_modele.TEXTE_SCENARIO)
                        self.assertEqual(faux_modele.TEXTE_SCENARIO, "Réponse du banc d'essai de Kua.")

    def test_scenario_ignore_hors_dernier_message(self):
        mot = "kua-scenario:texte"
        cas = {
            "invite systeme": [{"role": "system", "content": mot}, {"role": "user", "content": "Explique ce code"}],
            "message plus ancien": [{"role": "user", "content": mot}, {"role": "assistant", "content": "ok"},
                                    {"role": "user", "content": [{"type": "text", "text": "Explique ce code"}]}],
            "reponse de l'assistant": [{"role": "user", "content": "Explique ce code"}, {"role": "assistant", "content": mot}],
        }
        for nom, messages in cas.items():
            with self.subTest(nom):
                r = faux_modele.decider(requete(messages), DOSSIER)
                self.assertEqual(r["type"], "outil")
                self.assertEqual(r["nom"], "write")


def lire_flux(reponse):
    """Rend la liste des objets JSON du flux SSE et vérifie qu'il finit par [DONE]."""
    texte = reponse.read().decode()
    lignes = [l[len("data: "):] for l in texte.splitlines() if l.startswith("data: ")]
    assert lignes and lignes[-1] == "[DONE]", texte
    return [json.loads(l) for l in lignes[:-1]]


class Serveur(unittest.TestCase):
    def setUp(self):
        self.dossier = tempfile.mkdtemp()
        self.journal = os.path.join(self.dossier, "journal.jsonl")
        self.serveur = faux_modele.creer_serveur(0, DOSSIER, self.journal)
        self.port = self.serveur.server_address[1]
        self.fil = threading.Thread(target=self.serveur.serve_forever, daemon=True)
        self.fil.start()

    def tearDown(self):
        self.serveur.shutdown()
        self.serveur.server_close()

    def poster(self, corps, chemin="/v1/chat/completions"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        donnees = corps if isinstance(corps, bytes) else json.dumps(corps).encode()
        c.request("POST", chemin, body=donnees, headers={"Content-Type": "application/json"})
        return c.getresponse()

    def etat(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", "/etat")
        return json.loads(c.getresponse().read())

    def test_flux_appel_d_outil(self):
        r = self.poster(requete(UTILISATEUR))
        self.assertEqual(r.status, 200)
        self.assertIn("text/event-stream", r.getheader("Content-Type"))
        morceaux = lire_flux(r)
        appels = [tc for m in morceaux for ch in m["choices"] for tc in ch["delta"].get("tool_calls", [])]
        self.assertEqual(len(appels), 1)
        self.assertEqual(appels[0]["function"]["name"], "write")
        self.assertTrue(appels[0]["id"])
        arguments = json.loads(appels[0]["function"]["arguments"])
        self.assertIn(faux_modele.MARQUEUR, arguments["content"])
        fins = [ch["finish_reason"] for m in morceaux for ch in m["choices"] if ch.get("finish_reason")]
        self.assertEqual(fins, ["tool_calls"])
        self.assertTrue(any(m.get("usage") for m in morceaux))
        etat = self.etat()
        self.assertEqual(etat["requetes"], 1)
        self.assertEqual(etat["requetes_outils"], 1)
        self.assertFalse(etat["fin"])

    def test_flux_texte_final_puis_etat_fin(self):
        morceaux = lire_flux(self.poster(requete(UTILISATEUR + [RESULTAT_OUTIL, RESULTAT_OUTIL])))
        texte = "".join(ch["delta"].get("content") or "" for m in morceaux for ch in m["choices"])
        self.assertTrue(texte)
        fins = [ch["finish_reason"] for m in morceaux for ch in m["choices"] if ch.get("finish_reason")]
        self.assertEqual(fins, ["stop"])
        self.assertTrue(self.etat()["fin"])

    def test_sans_flux_reponse_json(self):
        r = self.poster(requete(UTILISATEUR, outils=False, flux=False))
        self.assertEqual(r.status, 200)
        corps = json.loads(r.read())
        self.assertEqual(corps["choices"][0]["finish_reason"], "stop")
        self.assertTrue(corps["choices"][0]["message"]["content"])

    def test_corps_illisible_400_et_journalise(self):
        r = self.poster(b"{pas du json")
        self.assertEqual(r.status, 400)
        r.read()
        self.assertEqual(self.etat()["requetes"], 1)
        with open(self.journal) as f:
            lignes = [json.loads(l) for l in f]
        self.assertEqual(lignes[-1]["erreur"], "corps illisible")

    def test_flux_scenario_texte_seul_texte_exact(self):
        messages = UTILISATEUR[:1] + [{"role": "user", "content": [{"type": "text", "text": "kua-scenario:texte Bonjour"}]}]
        morceaux = lire_flux(self.poster(requete(messages)))
        texte = "".join(ch["delta"].get("content") or "" for m in morceaux for ch in m["choices"])
        self.assertEqual(texte, "Réponse du banc d'essai de Kua.")
        appels = [tc for m in morceaux for ch in m["choices"] for tc in ch["delta"].get("tool_calls", [])]
        self.assertEqual(appels, [])
        r = self.poster(requete(messages, flux=False))
        self.assertEqual(json.loads(r.read())["choices"][0]["message"]["content"], "Réponse du banc d'essai de Kua.")

    def test_journal_garde_le_corps_entier(self):
        corps = requete([{"role": "system", "content": "invite " + "x" * 1000}, {"role": "user", "content": "Explique"}])
        self.poster(corps).read()
        with open(self.journal, encoding="utf-8") as f:
            lignes = [json.loads(l) for l in f]
        self.assertEqual(lignes[-1]["corps"], corps)

    def test_chemin_inconnu_404(self):
        r = self.poster(requete(UTILISATEUR), chemin="/ailleurs")
        self.assertEqual(r.status, 404)


class Demarrage(unittest.TestCase):
    def test_ne_resout_pas_le_nom_de_l_adresse_locale(self):
        # Sur un Mac de GitHub au cache DNS vide, la resolution inverse de 127.0.0.1
        # a depasse 10 s : le serveur ne doit pas la faire.
        import socket
        appels = []
        origine = socket.getfqdn
        socket.getfqdn = lambda *a, **k: appels.append(a) or origine(*a, **k)
        try:
            with tempfile.TemporaryDirectory() as d:
                serveur = faux_modele.creer_serveur(0, d, os.path.join(d, "j.jsonl"))
                serveur.server_close()
        finally:
            socket.getfqdn = origine
        self.assertEqual(appels, [])


if __name__ == "__main__":
    unittest.main()
