"""Essais de kua/observer/faux_modele.py : décision pure, puis le serveur sur 127.0.0.1 (boucle locale).

Lancement : python3 -I kua/observer/essais/test_faux_modele.py
"""

import http.client
import json
import os
import re
import sys
import tempfile
import threading
import time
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


MOT_LENT = "kua-scenario:lent"
CODE_EN_LIGNE = re.compile(r"`[^`\n]+`")


class TestScenarioLent(unittest.TestCase):
    """Scénario « réponse lente » du banc d'essai (fiche N2) : quatre morceaux espacés de 1,5 s,
    dont un code en ligne, choisi par un mot du dernier message de l'utilisateur seulement."""

    def test_decision_quatre_morceaux_dont_un_code_en_ligne(self):
        mot = MOT_LENT + " Ajoute une pagination"
        en_morceaux = [{"type": "text", "text": "<contexte>"}, {"type": "text", "text": mot}]
        for contenu in (mot, en_morceaux):
            for resultats in (0, 2):
                messages = [{"role": "system", "content": "..."}, {"role": "user", "content": contenu}]
                messages += [RESULTAT_OUTIL] * resultats
                for outils in (True, False):
                    with self.subTest(contenu=type(contenu).__name__, resultats=resultats, outils=outils):
                        r = faux_modele.decider(requete(messages, outils=outils), DOSSIER)
                        self.assertEqual(r["type"], "texte")
                        self.assertEqual(len(r["morceaux"]), 4)
                        self.assertEqual(r["texte"], "".join(r["morceaux"]))
                        self.assertEqual(r["pause"], 1.5)
                        self.assertEqual(sum(1 for m in r["morceaux"] if CODE_EN_LIGNE.search(m)), 1)

    def test_mot_ignore_hors_dernier_message(self):
        cas = {
            "invite systeme": [{"role": "system", "content": MOT_LENT}, {"role": "user", "content": "Explique ce code"}],
            "message plus ancien": [{"role": "user", "content": MOT_LENT}, {"role": "assistant", "content": "ok"},
                                    {"role": "user", "content": "Explique ce code"}],
            "reponse de l'assistant": [{"role": "user", "content": "Explique ce code"}, {"role": "assistant", "content": MOT_LENT}],
        }
        for nom, messages in cas.items():
            with self.subTest(nom):
                r = faux_modele.decider(requete(messages), DOSSIER)
                self.assertEqual(r["type"], "outil")
                self.assertEqual(r["nom"], "write")

    def test_scenario_texte_reste_sans_pause(self):
        messages = [{"role": "user", "content": "kua-scenario:texte Bonjour"}]
        r = faux_modele.decider(requete(messages), DOSSIER)
        self.assertEqual(r["texte"], faux_modele.TEXTE_SCENARIO)
        self.assertFalse(r.get("pause"))

    def test_flux_quatre_morceaux_espaces_de_1_5_s(self):
        dossier = tempfile.mkdtemp()
        serveur = faux_modele.creer_serveur(0, DOSSIER, os.path.join(dossier, "journal.jsonl"))
        threading.Thread(target=serveur.serve_forever, daemon=True).start()
        try:
            c = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=20)
            corps = requete([{"role": "user", "content": MOT_LENT + " Ajoute une pagination"}])
            c.request("POST", "/v1/chat/completions", body=json.dumps(corps).encode(),
                      headers={"Content-Type": "application/json"})
            r = c.getresponse()
            self.assertEqual(r.status, 200)
            self.assertIn("text/event-stream", r.getheader("Content-Type"))
            arrivees, morceaux, fins, fin_du_flux = [], [], [], False
            while True:
                ligne = r.readline()
                if not ligne:
                    break
                ligne = ligne.decode().strip()
                if not ligne.startswith("data: "):
                    continue
                if ligne == "data: [DONE]":
                    fin_du_flux = True
                    continue
                for choix in json.loads(ligne[len("data: "):])["choices"]:
                    if choix["delta"].get("content"):
                        arrivees.append(time.monotonic())
                        morceaux.append(choix["delta"]["content"])
                    if choix.get("finish_reason"):
                        fins.append(choix["finish_reason"])
        finally:
            serveur.shutdown()
            serveur.server_close()
        self.assertTrue(fin_du_flux)
        self.assertEqual(fins, ["stop"])
        self.assertEqual(len(morceaux), 4)
        self.assertEqual(sum(1 for m in morceaux if CODE_EN_LIGNE.search(m)), 1)
        ecarts = [b - a for a, b in zip(arrivees, arrivees[1:])]
        for ecart in ecarts:
            self.assertGreaterEqual(ecart, 1.4)
            self.assertLess(ecart, 2.5)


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
