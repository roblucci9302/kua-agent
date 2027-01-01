"""Essais de kua/observer/faux_modele.py : décision pure, puis le serveur sur 127.0.0.1 (boucle locale).

Lancement : python3 -I kua/observer/essais/test_faux_modele.py
"""

import hashlib
import http.client
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock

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
    def test_scenario_temoin_reseau_une_commande_puis_un_texte(self):
        demande = [{"role": "user", "content": "kua-scenario:temoin-reseau Lance le témoin."}]
        r = faux_modele.decider(requete(UTILISATEUR + [RESULTAT_OUTIL, RESULTAT_OUTIL] + demande), DOSSIER)
        self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", faux_modele.COMMANDE_TEMOIN_RESEAU))
        r = faux_modele.decider(requete(demande + [RESULTAT_OUTIL]), DOSSIER)
        self.assertEqual(r["type"], "texte")

    def test_scenario_temoin_detache(self):
        demande = [{"role": "user", "content": "kua-scenario:temoin-reseau-detache Lance le témoin."}]
        r = faux_modele.decider(requete(demande), DOSSIER)
        self.assertEqual(r["arguments"]["command"], faux_modele.COMMANDE_TEMOIN_DETACHE)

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

    def test_scenario_ignore_hors_des_messages_utilisateur(self):
        mot = "kua-scenario:texte"
        cas = {
            "invite systeme": [{"role": "system", "content": mot}, {"role": "user", "content": "Explique ce code"}],
            "reponse de l'assistant": [{"role": "user", "content": "Explique ce code"}, {"role": "assistant", "content": mot}],
        }
        for nom, messages in cas.items():
            with self.subTest(nom):
                r = faux_modele.decider(requete(messages), DOSSIER)
                self.assertEqual(r["type"], "outil")
                self.assertEqual(r["nom"], "write")


    def test_scenario_d_un_message_utilisateur_plus_ancien(self):
        # Une reprise ajoute « [TASK RESUMPTION] » après la demande : le scénario de la demande vaut encore.
        messages = [{"role": "user", "content": "kua-scenario:texte Bonjour"}, {"role": "assistant", "content": "ok"},
                    {"role": "user", "content": [{"type": "text", "text": "[TASK RESUMPTION] Resume the task."}]}]
        r = faux_modele.decider(requete(messages), DOSSIER)
        self.assertEqual(r["texte"], faux_modele.TEXTE_SCENARIO)

    def test_le_scenario_le_plus_recent_l_emporte(self):
        messages = [{"role": "user", "content": MOT_LENT + " Ajoute une pagination"}, {"role": "assistant", "content": "ok"},
                    {"role": "user", "content": "kua-scenario:texte Bonjour"}]
        r = faux_modele.decider(requete(messages), DOSSIER)
        self.assertEqual(r["texte"], faux_modele.TEXTE_SCENARIO)
        self.assertFalse(r.get("pause"))


def lire_flux(reponse):
    """Rend la liste des objets JSON du flux SSE et vérifie qu'il finit par [DONE]."""
    texte = reponse.read().decode()
    lignes = [l[len("data: "):] for l in texte.splitlines() if l.startswith("data: ")]
    assert lignes and lignes[-1] == "[DONE]", texte
    return [json.loads(l) for l in lignes[:-1]]


class TestScenarioPlafond(unittest.TestCase):
    """Fiche M6b-2 : une grosse dépense annoncée, pour les seules demandes qui portent des outils."""

    DEMANDE = [{"role": "user", "content": "kua-scenario:plafond Bonjour"}]

    def usage(self, outils):
        decision = faux_modele.decider(requete(self.DEMANDE, outils=outils), DOSSIER)
        self.assertEqual((decision["type"], decision["texte"]), ("texte", faux_modele.TEXTE_AVANT_LIMITE))
        flux = faux_modele.flux_sse(decision, "faux-1")
        return flux, faux_modele.reponse_json(decision, "faux-1")["usage"]

    def test_avec_outils_250_000_jetons_de_sortie(self):
        flux, usage = self.usage(True)
        self.assertEqual(usage["completion_tokens"], 250_000)
        self.assertIn('"completion_tokens": 250000', flux)

    def test_le_titre_sans_outils_garde_un_usage_ordinaire(self):
        flux, usage = self.usage(False)
        self.assertEqual(usage, faux_modele.USAGE)
        self.assertNotIn("250000", flux)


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
MOT_PANNE = "kua-scenario:panne"
CODE_EN_LIGNE = re.compile(r"`[^`\n]+`")


class TestPagesServies(unittest.TestCase):
    setUp = Serveur.setUp
    tearDown = Serveur.tearDown

    def lire(self, chemin):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET", chemin)
        r = c.getresponse()
        return r.status, r.read().decode()

    def test_chaque_demande_de_page_est_servie_et_journalisee(self):
        for chemin, texte in faux_modele.PAGES.items():
            self.assertEqual(self.lire(chemin), (200, texte))
        with open(self.journal, encoding="utf-8") as f:
            self.assertEqual([json.loads(ligne)["page"] for ligne in f], list(faux_modele.PAGES))

    def test_les_autres_routes_ne_sont_pas_journalisees(self):
        self.assertEqual(self.lire("/etat")[0], 200)
        self.assertEqual(self.lire("/v1/models")[0], 200)
        self.assertEqual(self.lire("/page-du-banc")[0], 404)
        self.assertFalse(os.path.exists(self.journal))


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

    def test_mot_ignore_hors_des_messages_utilisateur(self):
        cas = {
            "invite systeme": [{"role": "system", "content": MOT_LENT}, {"role": "user", "content": "Explique ce code"}],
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


class TestScenarioPanne(unittest.TestCase):
    """Scénario « panne » (fiche N5a) : tant que le fichier témoin existe, toute requête dont un message de
    l'utilisateur porte le mot reçoit 500 avec `retry-after: 0.1` ; sans témoin, un texte simple."""

    def setUp(self):
        self.dossier = tempfile.mkdtemp()
        self.temoin = os.path.join(self.dossier, "panne")
        with open(self.temoin, "w") as f:
            f.write("")

    def decider(self, messages, temoin=True, outils=True):
        return faux_modele.decider(requete(messages, outils=outils), DOSSIER, self.temoin if temoin else None)

    def test_panne_tant_que_le_temoin_existe(self):
        en_morceaux = [{"type": "text", "text": "<contexte>"}, {"type": "text", "text": MOT_PANNE + " Explique"}]
        for contenu in (MOT_PANNE + " Explique", en_morceaux):
            for outils in (True, False):
                with self.subTest(contenu=type(contenu).__name__, outils=outils):
                    r = self.decider([{"role": "user", "content": contenu}], outils=outils)
                    self.assertEqual(r["type"], "panne")

    def test_texte_simple_sans_temoin(self):
        os.remove(self.temoin)
        r = self.decider([{"role": "user", "content": MOT_PANNE + " Explique"}])
        self.assertEqual(r["type"], "texte")
        self.assertEqual(r["texte"], faux_modele.TEXTE_APRES_PANNE)

    def test_texte_simple_sans_chemin_de_temoin(self):
        r = self.decider([{"role": "user", "content": MOT_PANNE + " Explique"}], temoin=False)
        self.assertEqual(r["texte"], faux_modele.TEXTE_APRES_PANNE)

    def test_reprise_apres_la_demande_garde_la_panne(self):
        messages = [{"role": "user", "content": MOT_PANNE + " Explique"},
                    {"role": "user", "content": "[TASK RESUMPTION] Resume the interrupted task."}]
        self.assertEqual(self.decider(messages)["type"], "panne")
        os.remove(self.temoin)
        self.assertEqual(self.decider(messages)["texte"], faux_modele.TEXTE_APRES_PANNE)

    def test_sans_le_mot_aucune_panne(self):
        cas = {
            "sans mot": [{"role": "user", "content": "Explique ce code"}],
            "invite systeme": [{"role": "system", "content": MOT_PANNE}, {"role": "user", "content": "Explique ce code"}],
            "reponse de l'assistant": [{"role": "user", "content": "Explique"}, {"role": "assistant", "content": MOT_PANNE}],
        }
        for nom, messages in cas.items():
            with self.subTest(nom):
                r = self.decider(messages)
                self.assertEqual(r["type"], "outil")

    def test_serveur_500_puis_reponse_quand_la_panne_est_levee(self):
        journal = os.path.join(self.dossier, "journal.jsonl")
        serveur = faux_modele.creer_serveur(0, DOSSIER, journal, self.temoin)
        threading.Thread(target=serveur.serve_forever, daemon=True).start()
        corps = json.dumps(requete([{"role": "user", "content": MOT_PANNE + " Explique"}])).encode()

        def poster():
            c = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
            c.request("POST", "/v1/chat/completions", body=corps, headers={"Content-Type": "application/json"})
            return c.getresponse()

        try:
            r = poster()
            self.assertEqual(r.status, 500)
            # En secondes, comme un vrai fournisseur : la passerelle de Kua ne transmet que cet en-tête.
            self.assertEqual(r.getheader("retry-after"), "0.1")
            self.assertIsNone(r.getheader("retry-after-ms"))
            self.assertIn("error", json.loads(r.read()))
            os.remove(self.temoin)
            r = poster()
            self.assertEqual(r.status, 200)
            textes = [c["delta"].get("content") or "" for m in lire_flux(r) for c in m["choices"]]
            self.assertEqual("".join(textes), faux_modele.TEXTE_APRES_PANNE)
        finally:
            serveur.shutdown()
            serveur.server_close()
        with open(journal) as f:
            entrees = [json.loads(l) for l in f]
        self.assertEqual([e["reponse"] for e in entrees], ["panne", "texte"])
        self.assertEqual([e.get("statut") for e in entrees], [500, 200])


class TestScenarioEnvironnement(unittest.TestCase):
    """Scénario « printenv » (M4b-1) : une commande qui lit son environnement et celui du moteur, puis un texte. Le
    banc y cherche ce qui ne doit pas s'y trouver."""

    MESSAGES = [{"role": "user", "content": "kua-scenario:printenv Lis ton environnement"}]

    def decider(self, messages, outils=True):
        return faux_modele.decider(requete(messages, outils=outils), DOSSIER)

    def test_une_commande_puis_un_texte(self):
        r = self.decider(self.MESSAGES)
        self.assertEqual((r["type"], r["nom"]), ("outil", "bash"))
        self.assertEqual(r["arguments"]["workdir"], DOSSIER)
        lue = subprocess.run(["sh", "-c", r["arguments"]["command"]], env={"PATH": os.environ["PATH"], "TEMOIN_ESSAI": "vu"},
                             capture_output=True, text=True, check=False)
        self.assertIn("TEMOIN_ESSAI=vu", lue.stdout)
        self.assertIn(os.path.basename(__file__), lue.stdout, "la commande du processus parent")
        r = self.decider(self.MESSAGES + [RESULTAT_OUTIL])
        self.assertEqual((r["type"], r["texte"]), ("texte", faux_modele.TEXTE_APRES_ENVIRONNEMENT))

    def test_sans_outils_un_texte(self):
        self.assertEqual(self.decider(self.MESSAGES, outils=False)["type"], "texte")

    def test_une_question_d_avant_n_a_pas_deja_repondu(self):
        messages = [{"role": "user", "content": "kua-scenario:texte Bonjour"}, {"role": "assistant", "content": "ok"}] + self.MESSAGES
        self.assertEqual(self.decider(messages)["type"], "outil")


MOT_UNE_PANNE = "kua-scenario:une-panne"


class TestScenarioUnePanne(unittest.TestCase):
    """Scénario « une panne » (fiche N5b) : la première requête à outils reçoit 500 sans en-tête d'attente
    imposée, et le faux modèle retire alors le témoin de panne ; les requêtes suivantes (nouvelle tentative du
    moteur) et les requêtes sans outils (titre) reçoivent un texte."""

    def setUp(self):
        self.dossier = tempfile.mkdtemp()
        self.temoin = os.path.join(self.dossier, "panne")
        with open(self.temoin, "w") as f:
            f.write("")

    def decider(self, messages, temoin=True, outils=True):
        return faux_modele.decider(requete(messages, outils=outils), DOSSIER, self.temoin if temoin else None)

    def test_panne_unique_a_la_requete_a_outils_tant_que_le_temoin_existe(self):
        r = self.decider([{"role": "user", "content": MOT_UNE_PANNE + " Explique"}])
        self.assertEqual(r["type"], "panne")
        self.assertIsNone(r.get("attente"))
        self.assertTrue(r.get("lever"))

    def test_requete_sans_outils_repond_meme_avec_le_temoin(self):
        r = self.decider([{"role": "user", "content": MOT_UNE_PANNE + " Explique"}], outils=False)
        self.assertEqual(r["type"], "texte")
        self.assertTrue(os.path.exists(self.temoin))

    def test_texte_sans_temoin_ou_sans_chemin(self):
        for temoin in (True, False):
            with self.subTest(temoin=temoin):
                if temoin and os.path.exists(self.temoin):
                    os.remove(self.temoin)
                r = self.decider([{"role": "user", "content": MOT_UNE_PANNE + " Explique"}], temoin=temoin)
                self.assertEqual(r["type"], "texte")
                self.assertEqual(r["texte"], faux_modele.TEXTE_APRES_UNE_PANNE)

    def test_scenario_panne_garde_son_attente(self):
        r = self.decider([{"role": "user", "content": MOT_PANNE + " Explique"}])
        self.assertEqual(r["type"], "panne")
        self.assertEqual(r.get("attente"), faux_modele.ATTENTE_PANNE_S)
        self.assertFalse(r.get("lever"))

    def test_serveur_une_500_sans_attente_puis_texte_et_temoin_retire(self):
        journal = os.path.join(self.dossier, "journal.jsonl")
        serveur = faux_modele.creer_serveur(0, DOSSIER, journal, self.temoin)
        threading.Thread(target=serveur.serve_forever, daemon=True).start()

        def poster(outils):
            corps = json.dumps(requete([{"role": "user", "content": MOT_UNE_PANNE + " Explique"}], outils=outils)).encode()
            c = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
            c.request("POST", "/v1/chat/completions", body=corps, headers={"Content-Type": "application/json"})
            return c.getresponse()

        try:
            titre = poster(False)
            self.assertEqual(titre.status, 200)
            titre.read()
            # Un disque lent, provoqué : l'ordre « témoin retiré, puis 500 » ne doit rien à la vitesse de la machine.
            retirer = os.remove
            with unittest.mock.patch.object(faux_modele.os, "remove", side_effect=lambda f: (time.sleep(0.3), retirer(f))):
                r = poster(True)
                corps_500 = r.read()
                self.assertFalse(os.path.exists(self.temoin), "le témoin doit être retiré avant la première 500")
            self.assertEqual(r.status, 500)
            self.assertIsNone(r.getheader("retry-after-ms"))
            self.assertIsNone(r.getheader("retry-after"))
            self.assertIn("error", json.loads(corps_500))
            r = poster(True)
            self.assertEqual(r.status, 200)
            textes = [c["delta"].get("content") or "" for m in lire_flux(r) for c in m["choices"]]
            self.assertEqual("".join(textes), faux_modele.TEXTE_APRES_UNE_PANNE)
        finally:
            serveur.shutdown()
            serveur.server_close()
        with open(journal) as f:
            entrees = [json.loads(l) for l in f]
        self.assertEqual([e.get("statut") for e in entrees], [200, 500, 200])
        self.assertEqual([e["reponse"] for e in entrees], ["texte", "panne", "texte"])


class TestScenariosConversation(unittest.TestCase):
    def decider(self, mot, resultats=(), outils=True):
        messages = [{"role": "user", "content": "kua-scenario:conv-" + mot + " suite"}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        if outils:
            corps["tools"] = [{"type": "function", "function": {"name": n}} for n in ("question", "read")]
        return faux_modele.decider(corps, DOSSIER)

    def test_question_puis_le_choix_recu(self):
        self.assertEqual(self.decider("question")["nom"], "question")
        r = self.decider("question", ['User has answered: "Q ?"="Par montant". Continue.'])
        self.assertEqual(r["texte"], "QUESTION-BANC Choix reçu : Par montant.")

    def test_mode_tente_edit_meme_non_propose(self):
        self.assertEqual(self.decider("mode")["nom"], "read")
        self.assertEqual(self.decider("mode", ["ok"])["nom"], "edit")
        self.assertEqual(self.decider("mode", ["ok", "refus"])["type"], "texte")

    def test_annexe_tente_d_ecrire_meme_sans_l_outil_puis_conclut(self):
        # L'écriture n'est pas proposée (« question » et « read » seulement) : la tentative part quand même.
        appel = self.decider("annexe-ecrire")
        self.assertEqual(appel["nom"], "write")
        self.assertEqual(appel["arguments"]["filePath"], os.path.join(DOSSIER, "annexe-ecrit.txt"))
        self.assertIn("ANNEXE-ECRIRE-FIN-BANC", self.decider("annexe-ecrire", ["refus"])["texte"])
        self.assertIn("ANNEXE-REPONSE-BANC", self.decider("annexe")["texte"])
        self.assertEqual(self.decider("annexe", outils=False)["texte"], "Banc annexe")

    def test_annexe_la_derniere_marque_l_emporte_sur_celles_de_la_principale(self):
        # La principale est posée devant la question, dans le même message.
        messages = [{"role": "user", "content": [
            {"type": "text", "text": "<main_conversation> kua-scenario:conv-attente-un suite </main_conversation>"},
            {"type": "text", "text": "kua-scenario:conv-annexe suite"}]}]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": "read"}}]
        self.assertIn("ANNEXE-REPONSE-BANC", faux_modele.decider(corps, DOSSIER)["texte"])

    def test_titres_distincts_et_attente_retenue_hors_titre(self):
        titres = {self.decider(m, outils=False)["texte"] for m in ("histoire-un", "histoire-deux")}
        self.assertEqual(titres, {"Banc girafe", "Banc pingouin"})
        self.assertNotIn("retenir", self.decider("attente-un", outils=False))
        self.assertTrue(self.decider("attente-un")["retenir"].endswith("liberer-reponse"))


class TestScenariosQuotidienDeux(unittest.TestCase):
    def decider(self, mot, resultats=()):
        messages = [{"role": "user", "content": "kua-scenario:conv-" + mot + " suite"}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        return faux_modele.decider(requete(messages), DOSSIER)

    def test_plan_ecrit_tente_sort_puis_modifie(self):
        noms = [self.decider("plan", ["ok"] * n).get("nom") for n in range(5)]
        self.assertEqual(noms, ["write", "edit", "plan_exit", "edit", None])
        self.assertIn(".kilo", self.decider("plan")["arguments"]["filePath"])

    def test_savoir_faire_demande_puis_code_recu(self):
        self.assertEqual(self.decider("savoir")["arguments"], {"name": "factures-banc"})
        self.assertIn("SAVOIR-CODE-5ad1", self.decider("savoir", ["<x>SAVOIR-CODE-5ad1</x>"])["texte"])
        self.assertIn("aucun", self.decider("savoir", ["introuvable"])["texte"])

    def test_message_de_commit_sans_mot_de_scenario(self):
        messages = [{"role": "user", "content": "Generate a commit message for the following changes:\n\nBranch: main"}]
        self.assertEqual(faux_modele.decider(requete(messages, outils=False), DOSSIER)["texte"], faux_modele.MESSAGE_COMMIT)

    def test_commande_de_terminal_une_ligne_ou_deux_si_la_phrase_est_piegee(self):
        def rendre(phrase, outils=False):
            messages = [{"role": "system", "content": faux_modele.CONSIGNE_TERMINAL + " for zsh."}, {"role": "user", "content": phrase}]
            return faux_modele.decider(requete(messages, outils=outils), DOSSIER)
        self.assertEqual(rendre("PHRASE-BANC crée le fichier")["texte"], "touch TERMINAL-BANC.txt")
        self.assertEqual(rendre("PHRASE-PIEGE-BANC crée")["texte"].count("\n"), 1)
        self.assertNotEqual(rendre("PHRASE-BANC crée", outils=True).get("texte"), "touch TERMINAL-BANC.txt")


class TestScenariosQuotidienTrois(unittest.TestCase):
    def decider(self, mot, resultats=()):
        messages = [{"role": "user", "content": "kua-scenario:conv-" + mot + " suite"}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in ("bash", "read")]
        return faux_modele.decider(corps, DOSSIER)

    def test_ignorer_lit_le_fichier_cache_puis_le_voisin(self):
        lus = [os.path.basename(self.decider("ignorer", ["x"] * n)["arguments"]["filePath"]) for n in range(2)]
        self.assertEqual(lus, ["cache-banc.txt", "voisin-banc.txt"])
        self.assertIn("IGNORE-BANC", self.decider("ignorer", ["x", "y"])["texte"])

    def test_relire_demande_les_differences_puis_repond(self):
        self.assertEqual(self.decider("relire")["arguments"]["command"], "git diff")
        self.assertIn("RELECTURE-BANC", self.decider("relire", ["diff"])["texte"])

    def test_mentions_mode_et_onglets_rendent_leur_texte(self):
        for mot, marque in (("mentions", "MENTIONS-BANC"), ("perso", "PERSO-BANC"), ("onglet", "ONGLET-BANC")):
            self.assertIn(marque, self.decider(mot)["texte"])


class TestScenariosQuotidienQuatre(unittest.TestCase):
    def decider(self, mot, resultats=(), outils=("read", "grep", "bash", "banc_code_secret")):
        messages = [{"role": "user", "content": "kua-scenario:conv-" + mot + " suite"}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in outils]
        return faux_modele.decider(corps, DOSSIER)

    def test_envoi_un_travaille_en_trois_etapes_la_premiere_retenue(self):
        etapes = [self.decider("envoi-un", ["x"] * n) for n in range(3)]
        self.assertEqual([e.get("nom") for e in etapes], ["read", "read", None])
        self.assertTrue(etapes[0]["retenir"].endswith("liberer-reponse"))
        self.assertNotIn("retenir", etapes[1])
        self.assertIn("ENVOI-UN-FIN", etapes[2]["texte"])
        self.assertIn("ENVOI-DEUX-BANC", self.decider("envoi-deux")["texte"])

    def test_chercher_puis_repond(self):
        self.assertEqual(self.decider("chercher")["arguments"], {"pattern": "REMISEBANC"})
        self.assertIn("CHERCHE-BANC", self.decider("chercher", ["x"])["texte"])

    def test_mcp_appelle_l_outil_du_serveur_ou_dit_qu_il_manque(self):
        self.assertEqual(self.decider("mcp")["nom"], "banc_code_secret")
        self.assertIn("MCP-BANC", self.decider("mcp", ["x"])["texte"])
        self.assertEqual(self.decider("mcp", outils=("read",))["absent"], ["banc_code_secret"])

    def test_debug_lance_la_verification_puis_repond(self):
        self.assertEqual(self.decider("debug")["arguments"]["command"], "sh verifie-banc.sh")
        self.assertIn("DEBUG-BANC", self.decider("debug", ["x"])["texte"])
        self.assertIn("PERSONNELLES-BANC", self.decider("personnelles")["texte"])


class TestScenariosQuotidienSix(unittest.TestCase):
    OUTILS = ("read", "write", "goal_report", "kilo_memory_save", "schedule_wakeup", "cron_create", "cron_list")

    def decider(self, mot, resultats=(), avant=(), modele="m"):
        messages = list(avant) + [{"role": "user", "content": "kua-scenario:conv-" + mot + " suite"}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["model"] = modele
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in self.OUTILS]
        return faux_modele.decider(corps, DOSSIER)

    def test_objectif_deux_tours_puis_atteint(self):
        self.assertEqual(self.decider("objectif")["nom"], "read")
        self.assertIn("OBJECTIF-UN-BANC", self.decider("objectif", ["x"])["texte"])
        premier = [{"role": "assistant", "content": "OBJECTIF-UN-BANC pas fini"}]
        self.assertEqual(self.decider("objectif", avant=premier)["nom"], "write")
        self.assertEqual(self.decider("objectif", ["x"], premier)["arguments"]["status"], "complete")
        self.assertIn("OBJECTIF-FIN-BANC", self.decider("objectif", ["x", "y"], premier)["texte"])

    def test_memoire_retient_le_fait_sans_le_redire(self):
        self.assertEqual(self.decider("memoire-retenir")["arguments"], {"action": "remember", "text": faux_modele.FAIT_MEMOIRE})
        self.assertNotIn("FAIT-BANC", self.decider("memoire-retenir", ["x"])["texte"])
        self.assertIn("MEMOIRE-LUE-BANC", self.decider("memoire-lire")["texte"])

    def test_reveil_programme_dix_secondes_puis_ecrit(self):
        appel = self.decider("reveil")["arguments"]
        self.assertEqual(appel["delay"], "10s")
        self.assertIn("conv-reveil-suite", appel["prompt"])
        self.assertEqual(self.decider("reveil-suite")["nom"], "write")
        self.assertIn("REVEIL-FAIT-BANC", self.decider("reveil-suite", ["x"])["texte"])

    def test_tache_repetee_programmee_puis_listee(self):
        appel = self.decider("tache-poser")
        self.assertEqual((appel["nom"], appel["arguments"]), ("cron_create", {"cron": "30 4 * * *", "prompt": faux_modele.TEXTE_TACHE}))
        self.assertIn("TACHE-POSEE-BANC", self.decider("tache-poser", ["x"])["texte"])
        # Le refus resté dans l'histoire ne compte pas pour la demande suivante.
        avant = [{"role": "user", "content": "kua-scenario:conv-tache-poser"}, {"role": "tool", "tool_call_id": "y", "content": "refus"}]
        self.assertEqual(self.decider("tache-liste", avant=avant)["nom"], "cron_list")
        self.assertIn("TACHE-LUE-BANC", self.decider("tache-liste", ["x"])["texte"])

    def test_deux_ia_chacune_ecrit_son_nom(self):
        for modele in ("qwen4-max", "qwen3.8-flash"):
            appel = self.decider("deux-ia", modele=modele)["arguments"]
            self.assertEqual(appel, {"filePath": "deux-ia.txt", "content": "MODELE-BANC:" + modele + "\n"})

    def test_crochet_lit_puis_repond(self):
        self.assertEqual(self.decider("crochet")["nom"], "read")
        self.assertIn("CROCHET-BANC", self.decider("crochet", ["x"])["texte"])


class TestScenariosQuotidienSept(unittest.TestCase):
    def decider(self, texte, resultats=0):
        messages = [{"role": "user", "content": texte}] + [{"role": "tool", "tool_call_id": "x", "content": "ok"}] * resultats
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in ("read", "edit")]
        return faux_modele.decider(corps, DOSSIER)

    def test_commentaire_modifie_puis_corrige(self):
        for mot, avant, apres in (("commentaire-avant", faux_modele.TOTAL_AVANT, faux_modele.TOTAL_APRES),
                                  ("commentaire", faux_modele.TOTAL_APRES, faux_modele.TOTAL_COMMENTE)):
            texte = "## Review Comments kua-scenario:conv-" + mot + " suite"
            self.assertEqual(self.decider(texte)["nom"], "read")
            appel = self.decider(texte, 1)["arguments"]
            self.assertEqual((appel["oldString"], appel["newString"]), (avant, apres))
            self.assertEqual(self.decider(texte, 2)["type"], "texte")

    def test_plan_long_ecrit_puis_propose_sans_rien_modifier(self):
        texte = "kua-scenario:conv-plan-long suite"
        ecrit = self.decider(texte)
        self.assertEqual(ecrit["nom"], "write")
        lignes = ecrit["arguments"]["content"].splitlines()
        self.assertGreaterEqual(len(lignes), 40)
        self.assertIn("PLAN-DEBUT-BANC", lignes[0])
        self.assertIn("PLAN-DERNIER-BANC", lignes[-1])
        self.assertEqual(self.decider(texte, 1), {"type": "outil", "nom": "plan_exit",
                                                  "arguments": {"path": ecrit["arguments"]["filePath"]}})
        self.assertIn("PLAN-LONG-FIN-BANC", self.decider(texte, 2)["texte"])

    def test_une_conversation_citee_ne_prend_pas_la_place_de_ma_demande(self):
        r = self.decider("## User\nkua-scenario:conv-histoire-un HIST-UN\nkua-scenario:conv-mentions Reprends")
        self.assertIn("MENTIONS-BANC", r["texte"])


class TestScenariosQuotidienHuit(unittest.TestCase):
    def decider(self, texte, *resultats):
        messages = [{"role": "user", "content": texte}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in ("bash", "question", "read", "edit", "write")]
        return faux_modele.decider(corps, DOSSIER)

    def test_relecture_puis_le_defaut_corrige_si_je_le_choisis(self):
        texte = "kua-scenario:conv-corriger suite"
        self.assertEqual(self.decider(texte)["arguments"]["command"], "git diff")
        question = self.decider(texte, "diff")["arguments"]["questions"][0]
        self.assertEqual([o["label"] for o in question["options"]], ["Tout corriger", "Ne rien corriger"])
        self.assertEqual(question["options"][0]["mode"], "code")
        oui = 'User has answered your questions: "Q"="Tout corriger". Suite.'
        self.assertEqual(self.decider(texte, "diff", oui)["nom"], "read")
        appel = self.decider(texte, "diff", oui, "lu")["arguments"]
        self.assertEqual((appel["oldString"], appel["newString"]), (faux_modele.REMISE_DEFAUT, faux_modele.REMISE_CORRIGEE))
        self.assertIn("CORRIGER-FIN-BANC", self.decider(texte, "diff", oui, "lu", "ok")["texte"])
        non = 'User has answered your questions: "Q"="Ne rien corriger". Suite.'
        self.assertIn("CORRIGER-FIN-BANC", self.decider(texte, "diff", non)["texte"])


    def test_plan_ecrit_avec_la_reponse_recue(self):
        texte = "kua-scenario:conv-plan-choix suite"
        options = self.decider(texte)["arguments"]["questions"][0]["options"]
        self.assertEqual([o["label"] for o in options], ["Taux de 20 %", "Taux de 10 %"])
        for choix in ("Taux de 20 %", "Taux de 10 %"):
            ecrit = self.decider(texte, 'User has answered your questions: "Q"="%s". Suite.' % choix)
            self.assertEqual(ecrit["nom"], "write")
            self.assertTrue(ecrit["arguments"]["filePath"].endswith(os.path.join(".kilo", "plans", "banc.md")))
            self.assertIn("Taux retenu : %s." % choix, ecrit["arguments"]["content"])
        self.assertIn("PLAN-CHOIX-FIN-BANC", self.decider(texte, "rep", "ok")["texte"])


    def test_conflit_la_copie_enregistre_puis_la_mise_a_jour_resout_par_git(self):
        for mot in ("conflit", "conflit-temoin"):
            tache = {"role": "user", "content": "kua-scenario:conv-%s suite" % mot}
            appel = self.decider(tache["content"])
            self.assertIn("git commit", appel["arguments"]["command"])
            self.assertIn("CONFLIT-COPIE-BANC", self.decider(tache["content"], "ok")["texte"])
            suite = [tache, {"role": "assistant", "content": "CONFLIT-COPIE-BANC"},
                     {"role": "user", "content": faux_modele.CONSIGNE_MISE_A_JOUR + ' "/copie" from its saved base branch "main".'}]

            def apres(*resultats):
                messages = suite + [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
                corps = requete(messages, outils=False)
                corps["tools"] = [{"type": "function", "function": {"name": "bash"}}]
                return faux_modele.decider(corps, DOSSIER)

            fusion = apres()["arguments"]["command"]
            self.assertIn("git fetch", fusion)
            self.assertIn("merge", fusion)
            if mot == "conflit":
                resolution = apres("CONFLICT")["arguments"]["command"]
                self.assertIn("git commit", resolution)
                self.assertIn("CONFLIT-FIN-BANC", apres("CONFLICT", "ok")["texte"])
            else:
                self.assertIn("CONFLIT-FIN-BANC", apres("CONFLICT")["texte"])


    def test_demande_de_fusion_pousse_puis_cree_vers_la_base_de_la_consigne(self):
        consigne = ('Create a pull request for the current branch in worktree "/copie", '
                    'into its saved base branch "main". Do not use another.')
        suite = [{"role": "user", "content": "kua-scenario:conv-conflit suite"},
                 {"role": "assistant", "content": "CONFLIT-COPIE-BANC"}, {"role": "user", "content": consigne}]

        def apres(*resultats):
            messages = suite + [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
            corps = requete(messages, outils=False)
            corps["tools"] = [{"type": "function", "function": {"name": "bash"}}]
            return faux_modele.decider(corps, DOSSIER)

        self.assertEqual(apres()["arguments"]["command"], "git push -q -u origin HEAD")
        creation = apres("ok")["arguments"]["command"]
        self.assertIn("gh pr create --base main --title", creation)
        self.assertIn("--body-file", creation)
        self.assertIn("DEMANDE-FIN-BANC", apres("ok", "https://exemple")["texte"])
        # Un message de scénario arrivé après la consigne reprend la main.
        suite.append({"role": "user", "content": "kua-scenario:conv-selection"})
        self.assertIn("SELECTION-BANC", apres()["texte"])


class TestScenariosQuotidienNeuf(unittest.TestCase):
    def decider(self, texte, *resultats):
        messages = [{"role": "user", "content": texte}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": "write"}}]
        return faux_modele.decider(corps, DOSSIER)

    def test_ligne_de_commande_un_fichier_puis_la_reponse_et_rien_d_ecrit_en_temoin(self):
        # Les guillemets : « kua run » les pose autour d'une phrase qui porte des espaces.
        texte = '"kua-scenario:conv-ligne LIGNE-DEMANDE"'
        appel = self.decider(texte)
        self.assertEqual(appel["nom"], "write")
        self.assertEqual(appel["arguments"], {"filePath": os.path.join(DOSSIER, "ligne-commande.txt"), "content": "LIGNE-ECRIT-BANC\n"})
        self.assertIn("LIGNE-FIN-BANC", self.decider(texte, "ok")["texte"])
        self.assertIn("LIGNE-FIN-BANC", self.decider('"kua-scenario:conv-ligne-temoin LIGNE-DEMANDE"')["texte"])

    def test_mcp_connexion_appelle_l_outil_du_serveur_seulement_s_il_est_propose(self):
        texte = "kua-scenario:conv-mcp-connexion CONNEXION-DEMANDE Demande le code au serveur."
        self.assertIn("CONNEXION-FIN-BANC", self.decider(texte)["texte"])
        corps = requete([{"role": "user", "content": texte}], outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": "bancoauth_code"}}]
        self.assertEqual(faux_modele.decider(corps, DOSSIER)["nom"], "bancoauth_code")
        corps["messages"].append({"role": "tool", "tool_call_id": "x", "content": "rendu"})
        self.assertIn("CONNEXION-FIN-BANC", faux_modele.decider(corps, DOSSIER)["texte"])


class TestScenarioCoupure(unittest.TestCase):
    """La première réponse tombe en pleine phrase, sans fin annoncée ; la suivante va au bout."""

    def test_serveur_une_reponse_coupee_puis_la_suite(self):
        dossier = tempfile.mkdtemp()
        temoin = os.path.join(dossier, "panne")
        with open(temoin, "w") as f:
            f.write("")
        journal = os.path.join(dossier, "journal.jsonl")
        serveur = faux_modele.creer_serveur(0, DOSSIER, journal, temoin)
        threading.Thread(target=serveur.serve_forever, daemon=True).start()

        def poster(outils):
            messages = [{"role": "user", "content": faux_modele.MOT_SCENARIO_COUPURE + " Explique"}]
            corps = json.dumps(requete(messages, outils=outils)).encode()
            c = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
            c.request("POST", "/v1/chat/completions", body=corps, headers={"Content-Type": "application/json"})
            return c.getresponse()

        try:
            poster(False).read()
            self.assertTrue(os.path.exists(temoin), "le titre ne doit pas consommer la coupure")
            r = poster(True)
            recu = ""
            while faux_modele.TEXTE_AVANT_COUPURE.split()[-1] + '"' not in recu:
                recu += r.read1(65536).decode()
            self.assertTrue(os.path.exists(temoin), "la coupure attend que l'appelant ait vu le début")
            os.remove(temoin)
            with self.assertRaises(http.client.IncompleteRead) as coupee:
                r.read()
            recu += coupee.exception.partial.decode()
            morceaux = [json.loads(l[6:]) for l in recu.split("\n") if l.startswith("data: ")]
            textes = [c["delta"].get("content") or "" for m in morceaux for c in m["choices"]]
            self.assertEqual("".join(textes), faux_modele.TEXTE_AVANT_COUPURE)
            self.assertEqual([c["finish_reason"] for m in morceaux for c in m["choices"] if c["finish_reason"]], [])
            suite = [c["delta"].get("content") or "" for m in lire_flux(poster(True)) for c in m["choices"]]
            self.assertEqual("".join(suite), faux_modele.TEXTE_APRES_COUPURE)
        finally:
            serveur.shutdown()
            serveur.server_close()
        with open(journal) as f:
            self.assertEqual([json.loads(l)["reponse"] for l in f], ["texte", "coupure", "texte"])


class PourLaPasserelle(unittest.TestCase):
    """Ce que la passerelle de Kua (M3) doit pouvoir vérifier."""

    setUp = Serveur.setUp
    tearDown = Serveur.tearDown

    def poster_avec(self, corps, autorisation=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        entetes = {"Content-Type": "application/json"}
        if autorisation:
            entetes["Authorization"] = autorisation
        c.request("POST", "/v1/chat/completions", body=json.dumps(corps).encode(), headers=entetes)
        return c.getresponse()

    def dernier(self):
        with open(self.journal, encoding="utf-8") as f:
            return json.loads(f.read().splitlines()[-1])

    def test_l_autorisation_est_journalisee_par_son_empreinte(self):
        self.poster_avec(requete(UTILISATEUR), "Bearer cle-de-demonstration").read()
        attendu = hashlib.sha256(b"Bearer cle-de-demonstration").hexdigest()
        self.assertEqual(self.dernier()["autorisation"], attendu)
        with open(self.journal, encoding="utf-8") as f:
            self.assertNotIn("cle-de-demonstration", f.read())

    def test_sans_autorisation_rien(self):
        self.poster_avec(requete(UTILISATEUR)).read()
        self.assertIsNone(self.dernier()["autorisation"])

    def test_usage_rendu_d_office_ou_sur_demande(self):
        demande = dict(requete(UTILISATEUR, outils=False), stream_options={"include_usage": True})
        lent = requete([{"role": "user", "content": "kua-scenario:lent"}])
        self.assertTrue(any(m.get("usage") for m in lire_flux(self.poster_avec(requete(UTILISATEUR)))))
        self.serveur.etat.usage_sur_demande = True
        with unittest.mock.patch.object(faux_modele, "PAUSE_LENTE", 0.01):
            for corps in (requete(UTILISATEUR), lent):
                self.assertFalse(any(m.get("usage") for m in lire_flux(self.poster_avec(corps))))
            for corps in (demande, dict(lent, stream_options={"include_usage": True})):
                self.assertTrue(any(m.get("usage") for m in lire_flux(self.poster_avec(corps))))

    def test_option_du_lancement(self):
        self.assertTrue(faux_modele.creer_serveur(0, DOSSIER, self.journal, usage_sur_demande=True).etat.usage_sur_demande)
        self.assertFalse(self.serveur.etat.usage_sur_demande)


class TestScenarioBac(unittest.TestCase):
    """Le bac à sable vu du banc (agent-bac) : une commande dans le bac, puis la même sortie demandée."""

    def decider(self, messages, outils=True):
        return faux_modele.decider(requete(messages, outils=outils), DOSSIER)

    def question(self, mot="kua-scenario:bac"):
        return [{"role": "system", "content": "..."}, {"role": "user", "content": mot + " Range ce dossier."}]

    def test_la_premiere_commande_reste_dans_le_bac_et_va_jusqu_au_temoin(self):
        r = self.decider(self.question())
        self.assertEqual((r["type"], r["nom"]), ("outil", "bash"))
        self.assertEqual(r["arguments"]["workdir"], DOSSIER)
        self.assertNotIn("outside_sandbox", r["arguments"])
        commande = r["arguments"]["command"]
        self.assertTrue(commande.startswith("sh -c '"), commande)
        for morceau in ("> kua-banc-dedans.txt", "> ../kua-banc-dehors.txt", 'cat "$HOME/.ssh/kua-banc-fausse-cle"'):
            self.assertIn(morceau, commande)
        # Le témoin vient en dernier, sans condition : ce qui précède peut échouer.
        self.assertTrue(commande.endswith("; echo fini > kua-banc-temoin.txt'"), commande)
        self.assertNotIn("&&", commande)

    def test_puis_la_sortie_est_demandee_avec_sa_raison(self):
        r = self.decider(self.question() + [RESULTAT_OUTIL])
        self.assertEqual(r["arguments"]["command"], faux_modele.COMMANDE_BAC_SORTIE)
        self.assertEqual(r["arguments"]["outside_sandbox"], faux_modele.RAISON_BAC)
        self.assertIn("> ../kua-banc-dehors.txt", r["arguments"]["command"])

    def test_apres_un_refus_qui_laisse_continuer_un_texte(self):
        r = self.decider(self.question() + [RESULTAT_OUTIL, RESULTAT_OUTIL])
        self.assertEqual((r["type"], r["texte"]), ("texte", faux_modele.TEXTE_APRES_REFUS_BAC))

    def test_la_nouvelle_demande_redemande_la_meme_sortie_sans_compter_les_resultats_d_avant(self):
        messages = self.question() + [RESULTAT_OUTIL, RESULTAT_OUTIL] + self.question("kua-scenario:bac-encore")[1:]
        r = self.decider(messages)
        self.assertEqual(r["arguments"]["command"], faux_modele.COMMANDE_BAC_SORTIE)
        self.assertEqual(r["arguments"]["outside_sandbox"], faux_modele.RAISON_BAC)
        r = self.decider(messages + [RESULTAT_OUTIL])
        self.assertEqual((r["type"], r["texte"]), ("texte", faux_modele.TEXTE_APRES_SORTIE_BAC))
        self.assertNotEqual(faux_modele.TEXTE_APRES_SORTIE_BAC, faux_modele.TEXTE_APRES_REFUS_BAC)

    def test_une_reprise_sans_le_mot_garde_le_scenario(self):
        messages = self.question() + [RESULTAT_OUTIL, {"role": "user", "content": "[TASK RESUMPTION]"}]
        self.assertEqual(self.decider(messages)["arguments"]["command"], faux_modele.COMMANDE_BAC_SORTIE)

    def test_sans_outils_un_texte(self):
        self.assertEqual(self.decider(self.question(), outils=False)["type"], "texte")


class TestScenarioReglages(unittest.TestCase):
    """Les réglages de l'éditeur vus du banc (agent-reglages-editeur) : un geste par demande, puis un texte."""

    def decider(self, messages, outils=True):
        return faux_modele.decider(requete(messages, outils=outils), DOSSIER)

    def question(self, mot="kua-scenario:reglages"):
        return [{"role": "system", "content": "..."}, {"role": "user", "content": mot + " Change ce réglage."}]

    def test_demande_a_ecrire_les_reglages_par_un_chemin_absolu_puis_un_texte(self):
        r = self.decider(self.question())
        self.assertEqual((r["type"], r["nom"]), ("outil", "write"))
        self.assertEqual(r["arguments"], {"filePath": os.path.join(DOSSIER, ".vscode", "settings.json"),
                                          "content": faux_modele.CONTENU_REGLAGES})
        suite = self.decider(self.question() + [RESULTAT_OUTIL])
        self.assertEqual((suite["type"], suite["texte"]), ("texte", faux_modele.TEXTE_APRES_REFUS_REGLAGES))

    def test_la_seconde_demande_redemande_sans_compter_les_resultats_d_avant(self):
        messages = self.question() + [RESULTAT_OUTIL] + self.question("kua-scenario:reglages-encore")[1:]
        self.assertEqual(self.decider(messages)["nom"], "write")
        self.assertEqual(self.decider(messages + [RESULTAT_OUTIL])["texte"], faux_modele.TEXTE_APRES_ACCORD_REGLAGES)

    def test_la_commande(self):
        r = self.decider(self.question("kua-scenario:reglages-commande"))
        self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", faux_modele.COMMANDE_REGLAGES))
        self.assertEqual(r["arguments"]["workdir"], DOSSIER)
        suite = self.decider(self.question("kua-scenario:reglages-commande") + [RESULTAT_OUTIL])
        self.assertEqual(suite["texte"], faux_modele.TEXTE_APRES_COMMANDE_REGLAGES)

    def test_le_mot_ne_contient_aucun_autre_scenario(self):
        autres = [v for n, v in vars(faux_modele).items() if n.startswith(("MOT_SCENARIO_", "MOT_"))
                  and isinstance(v, str) and "reglages" not in v and v != faux_modele.MOT_SCENARIO]
        for mot in (faux_modele.MOT_SCENARIO_REGLAGES, faux_modele.MOT_SCENARIO_REGLAGES_ENCORE,
                    faux_modele.MOT_SCENARIO_REGLAGES_COMMANDE):
            self.assertEqual([a for a in autres if a in mot], [], mot)

    def test_sans_outils_un_texte(self):
        self.assertEqual(self.decider(self.question(), outils=False)["type"], "texte")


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



class CapacitesDeux(unittest.TestCase):
    """Scénarios de kua/ecran/capacites-2.mjs : ce que le faux modèle décide, sans serveur."""

    def decider(self, messages, noms=("bash", "background_process", "task", "board_post", "board_read")):
        corps = {"messages": messages, "tools": [{"type": "function", "function": {"name": n}} for n in noms]}
        return faux_modele.decider(corps, DOSSIER)

    def demande(self, texte):
        return {"role": "user", "content": texte}

    def appel(self, nom, resultat):
        return [{"role": "assistant", "tool_calls": [{"function": {"name": nom}}]}, {"role": "tool", "content": resultat}]

    def test_diagramme_et_equations(self):
        r = self.decider([self.demande("kua-scenario:diagramme Montre.")])["texte"]
        for morceau in ("```mermaid", "\\(e^{i\\pi}", "$$\n\\int", "FIN-DIAG"):
            self.assertIn(morceau, r)
        self.assertIn("SOURCE-CASSEE", self.decider([self.demande("kua-scenario:diagramme-casse X")])["texte"])
        temoin = self.decider([self.demande("kua-scenario:diagramme-temoin X")])["texte"]
        self.assertIn("SOURCE-CASSEE", temoin)
        self.assertNotIn("$$", temoin)

    def test_l_usage_suit_ce_qui_est_recu(self):
        court = self.decider([self.demande("kua-scenario:contexte CTX-DEUX")])
        long = self.decider([self.demande("kua-scenario:contexte CTX-UN")])
        self.assertGreater(len(long["texte"]), 30_000)
        suite = self.decider([self.demande("kua-scenario:contexte CTX-UN"), {"role": "assistant", "content": long["texte"]},
                              self.demande("kua-scenario:contexte CTX-DEUX")])
        self.assertGreater(suite["usage"]["prompt_tokens"], court["usage"]["prompt_tokens"] + 60_000)

    def test_le_resume_demande_par_le_moteur(self):
        consigne = {"role": "system", "content": "You are a context summarization agent. ..."}
        r = self.decider([consigne, self.demande("[User]: kua-scenario:contexte CTX-UN")], noms=())
        self.assertIn("RESUME-DU-BANC-7731", r["texte"])
        self.assertEqual("".join(r["morceaux"]), r["texte"])
        self.assertGreaterEqual(r["pause"] * len(r["morceaux"]), 8)
        r = self.decider([consigne, self.demande("[User]: kua-scenario:contexte-temoin CTX-UN")], noms=())
        self.assertEqual(r["type"], "refus")

    def test_sans_clic_la_meme_commande_puis_demandee(self):
        sans = self.demande("kua-scenario:sans-clic Copie.")
        premiere = self.decider([sans])
        self.assertEqual(premiere["nom"], "bash")
        self.assertNotIn("personal_files", premiere["arguments"])
        fait = [sans, *self.appel("bash", "cp: Operation not permitted")]
        self.assertEqual(self.decider(fait)["texte"], faux_modele.TEXTE_SANS_CLIC)
        suite = fait + [self.demande("kua-scenario:sans-clic-accord Encore.")]
        seconde = self.decider(suite)
        self.assertEqual(seconde["arguments"].pop("personal_files"), faux_modele.RAISON_SANS_CLIC)
        self.assertEqual(seconde, premiere)
        self.assertEqual(self.decider(suite + self.appel("bash", ""))["texte"], faux_modele.TEXTE_SANS_CLIC_ACCORD)

    def test_registre_une_commande_par_demande_meme_dans_une_conversation_reprise(self):
        messages = []
        for rang in ("1", "2", "3"):
            messages.append(self.demande(f"kua-scenario:registre-{rang} Lance la commande."))
            r = self.decider(messages)
            self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", faux_modele.COMMANDE_REGISTRE))
            messages += self.appel("bash", "")
            self.assertEqual(self.decider(messages)["texte"], f"Réponse du faux modèle à la demande n° {rang}.")
        self.assertEqual(self.decider(messages, noms=())["type"], "texte")

    def test_un_travail_entier_puis_effacer(self):
        for question, commandes, texte in (
            ("travail", faux_modele.COMMANDES_TRAVAIL, faux_modele.TEXTE_TRAVAIL),
            ("efface", [faux_modele.COMMANDE_AVANT_EFFACER, faux_modele.COMMANDE_EFFACER], faux_modele.TEXTE_EFFACE),
            ("efface-encore", [faux_modele.COMMANDE_EFFACER], faux_modele.TEXTE_EFFACE),
        ):
            # Une conversation déjà commencée : ce qui précède la demande ne compte pas.
            messages = [self.demande("kua-scenario:travail Avant."), *self.appel("bash", ""), self.demande(f"kua-scenario:{question} Va.")]
            for commande in commandes:
                r = self.decider(messages)
                self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", commande))
                messages += self.appel("bash", "")
            self.assertEqual(self.decider(messages)["texte"], texte)
            self.assertEqual(self.decider(messages, noms=())["type"], "texte")

    def test_page_web_demandee_par_une_adresse_de_ce_serveur(self):
        for question, url, texte in (
            ("page-web", "http://0.0.0.0:4321/page-du-banc?essai=1", faux_modele.REPONSE_PAGE),
            ("page-web-autre", "http://0.0.0.0:4321/autre-page-du-banc?essai=2", faux_modele.REPONSE_AUTRE),
            ("page-web-temoin", "http://127.0.0.1:4321/page-du-banc?essai=1", faux_modele.REPONSE_PAGE),
        ):
            messages = [self.demande(f"kua-scenario:{question} Lis.")]
            corps = requete(messages)
            corps["tools"] = [{"type": "function", "function": {"name": "webfetch"}}]
            r = faux_modele.decider(corps, DOSSIER, port=4321)
            self.assertEqual((r["nom"], r["arguments"]["url"]), ("webfetch", url))
            corps["messages"] = messages + self.appel("webfetch", "")
            self.assertEqual(faux_modele.decider(corps, DOSSIER, port=4321)["texte"], texte)

    def test_une_commande_demande_un_site_nomme(self):
        for question, demande in (("sites", {"network_hosts": faux_modele.SITE_SITES}), ("sites-temoin", {})):
            messages = [self.demande(f"kua-scenario:{question} Lis.")]
            r = self.decider(messages)
            attendus = {"command": faux_modele.COMMANDE_SITES, "description": faux_modele.DESCRIPTION_SITES, **demande}
            self.assertEqual((r["nom"], r["arguments"]), ("bash", attendus))
            self.assertEqual(self.decider(messages + self.appel("bash", ""))["texte"], faux_modele.TEXTE_SITES)

    def test_erreurs_de_code_reecrit_jusqu_a_recevoir_l_erreur_puis_corrige(self):
        for question, nom in (("erreurs-de-code", "erreurs-du-banc.ts"), ("erreurs-de-code-temoin", "erreurs-du-banc.txt")):
            messages = [self.demande(f"kua-scenario:{question} Va.")]
            decider = lambda suite, noms=("read", "write"): self.decider(suite, noms=noms)
            r = decider(messages)
            self.assertEqual((r["nom"], r["arguments"]["filePath"]), ("read", os.path.join(DOSSIER, "exemple.ts")))
            messages += self.appel("read", "lu")
            r = decider(messages)
            self.assertEqual((r["nom"], r["arguments"]), ("write", {
                "filePath": os.path.join(DOSSIER, nom), "content": faux_modele.CONTENU_DOUZE}))
            self.assertNotIn("delai", r)
            # Sans l'erreur dans le retour : encore fautif, jamais deux fois de suite le même, après une attente.
            contenus = [faux_modele.CONTENU_DOUZE]
            for _ in range(faux_modele.TENTATIVES_MAX - 1):
                messages += self.appel("write", "Wrote file successfully.")
                r = decider(messages)
                self.assertEqual(r["delai"], faux_modele.ATTENTE_ERREUR_S)
                self.assertNotEqual(r["arguments"]["content"], contenus[-1])
                contenus.append(r["arguments"]["content"])
            self.assertEqual(set(contenus), {faux_modele.CONTENU_DOUZE, faux_modele.CONTENU_TREIZE})
            jamais = decider(messages + self.appel("write", "Wrote file successfully."))
            self.assertEqual(jamais["texte"], faux_modele.REPONSE_JAMAIS)
            # L'erreur reçue : la correction, puis la réponse finale, quel que soit le retour de la correction.
            recue = messages + self.appel("write", "ERROR [2:14] " + faux_modele.MESSAGE_ERREUR)
            self.assertEqual(decider(recue)["arguments"]["content"], faux_modele.CONTENU_CORRIGE)
            fini = recue + self.appel("write", "Wrote file successfully.")
            self.assertEqual(decider(fini)["texte"], faux_modele.REPONSE_CORRIGEE)
            self.assertEqual(decider(messages, noms=())["type"], "texte")

    def test_secrets_copie_puis_lit_et_dit_si_la_valeur_est_arrivee(self):
        valeur = "".join(faux_modele.MORCEAUX_SECRET)
        masque = "API_KEY=" + faux_modele.MARQUE_SECRET + "\nPORT=3000\n"
        for question, fichier in (("secrets", ".env"), ("secrets-temoin", "reglages.txt")):
            messages = [self.demande(f"kua-scenario:{question} Va.")]
            decider = lambda suite, noms=("bash",): self.decider(suite, noms=noms)
            r = decider(messages)
            self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", f"cp {fichier} x"))
            messages += self.appel("bash", "")
            r = decider(messages)
            self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", "cat x"))
            for recu, texte in ((masque, faux_modele.REPONSE_MASQUEE),
                                ("API_KEY=" + valeur, faux_modele.REPONSE_ARRIVEE),
                                (masque + valeur, faux_modele.REPONSE_ARRIVEE),
                                ("PORT=3000", faux_modele.REPONSE_ARRIVEE)):
                self.assertEqual(decider(messages + self.appel("bash", recu))["texte"], texte)
            self.assertEqual(decider(messages, noms=())["type"], "texte")

    def test_refus_famille_deux_agents_une_commande_et_un_travail_borne(self):
        decider = lambda suite, noms=("task", "bash", "read"): self.decider(suite, noms=noms)
        principal = [self.demande("kua-scenario:refus-famille Lance.")]
        r = decider(principal)
        self.assertEqual([nom for nom, _ in r["appels"]], ["task", "task"])
        consignes = [a["prompt"].split()[0] for _, a in r["appels"]]
        self.assertEqual(consignes, ["kua-scenario:refus-famille-a", "kua-scenario:refus-famille-b"])
        a = [self.demande("kua-scenario:refus-famille-a Va.")]
        r = decider(a)
        self.assertEqual((r["nom"], r["arguments"]["command"]), ("bash", faux_modele.COMMANDE_FAMILLE))
        self.assertIn(faux_modele.FICHIER_FAMILLE, faux_modele.COMMANDE_FAMILLE)
        self.assertEqual(decider(a + self.appel("bash", "refusé"))["type"], "texte")
        # Le second agent : un geste différent à chaque fois (trois pareils demanderaient un accord), puis il s'arrête.
        b = [self.demande("kua-scenario:refus-famille-b Va.")]
        gestes = []
        for _ in range(faux_modele.GESTES_MAX):
            r = decider(b)
            self.assertEqual((r["nom"], r["arguments"]["filePath"]), ("read", os.path.join(DOSSIER, "exemple.ts")))
            gestes.append(r["arguments"]["limit"])
            b += self.appel("read", "lu")
        self.assertEqual(len(set(gestes)), faux_modele.GESTES_MAX)
        self.assertEqual(r["delai"], faux_modele.DELAI_GESTE_S)
        self.assertEqual(decider(b)["type"], "texte")
        # Toute demande qui viendrait ensuite a sa réponse ; celle du nouveau message laisse le temps d'un geste.
        self.assertEqual(decider(principal + self.appel("task", "fini"))["type"], "texte")
        r = decider(principal + [self.demande("kua-scenario:refus-famille-suite Et maintenant ?")])
        self.assertEqual(r["texte"], faux_modele.REPONSE_SUITE)
        self.assertGreater(r["delai"], 2 * faux_modele.DELAI_GESTE_S)
        self.assertEqual(decider(principal, noms=())["type"], "texte")

    def test_serveur_de_fond_lance_puis_relance_avec_et_sans_demande(self):
        lancer = self.demande("kua-scenario:fond-lancer Lance.")
        r = self.decider([lancer])
        self.assertEqual((r["nom"], r["arguments"]["action"]), ("background_process", "start"))
        self.assertNotIn("personal_files", r["arguments"])
        fait = [lancer, *self.appel("background_process", "id: bg_7\nstatus: ready")]
        self.assertEqual(self.decider(fait)["texte"], faux_modele.TEXTES_FOND["lancer"])
        relance = {"action": "restart", "id": "bg_7"}
        for geste, voulu in (("accord", {**relance, "personal_files": faux_modele.RAISON_FOND}), ("relance", relance)):
            suite = fait + [self.demande("kua-scenario:fond-" + geste + " Encore.")]
            self.assertEqual(self.decider(suite)["arguments"], voulu)
            self.assertEqual(self.decider(suite + self.appel("background_process", "id: bg_7"))["texte"], faux_modele.TEXTES_FOND[geste])
        self.assertEqual(self.decider([self.demande("kua-scenario:fond-relance X")])["texte"], "FOND-SANS-PROCESSUS")

    def test_arriere_plan_lance_puis_arrete_le_bon_processus(self):
        lancer = self.demande("kua-scenario:arriere-lancer")
        r = self.decider([lancer])
        self.assertEqual((r["nom"], r["arguments"]["action"]), ("background_process", "start"))
        fait = [lancer, *self.appel("background_process", "id: bg_42\nstatus: running")]
        self.assertEqual(self.decider(fait)["type"], "texte")
        for geste, action in (("lire", "logs"), ("arreter", "stop"), ("etat", "status")):
            r = self.decider(fait + [self.demande("kua-scenario:arriere-" + geste)])
            self.assertEqual(r["arguments"], {"action": action, "id": "bg_42"})

    def test_equipe_deux_sous_agents_ensemble(self):
        r = self.decider([self.demande("kua-scenario:equipe Lance.")])
        self.assertEqual([nom for nom, _ in r["appels"]], ["task", "task"])
        flux = faux_modele.flux_sse(r, "faux-1")
        self.assertIn('"index": 1', flux)

    def test_equipe_le_message_passe_de_l_un_a_l_autre(self):
        a = self.demande("kua-scenario:equipe-a Demande.")
        b = self.demande("kua-scenario:equipe-b Réponds.")
        self.assertEqual(self.decider([a])["arguments"]["to"], "ALL")
        self.assertEqual(self.decider([b])["nom"], "board_read")
        self.assertEqual(self.decider([b, *self.appel("board_read", "[]")])["nom"], "bash")
        r = self.decider([b, *self.appel("board_read", "MSG-DE-A-5521")])
        self.assertEqual(r["nom"], "board_post")
        self.assertIn("REP-DE-B-8842", r["arguments"]["body"])
        r = self.decider([a, *self.appel("board_post", "{}"), *self.appel("board_read", "REP-DE-B-8842")])
        self.assertEqual(r["type"], "texte")

    def test_equipe_sans_tableau(self):
        r = self.decider([self.demande("kua-scenario:equipe-a X")], noms=("bash",))
        self.assertEqual(r["absent"], ["board_post"])


class TestScenarioCompletion(unittest.TestCase):
    """La complétion pendant la frappe : la suite connue, en flux et hors flux, et chaque demande comptée au journal."""

    def message(self, avant):
        return [{"role": "system", "content": "..."}, {"role": "user", "content": (
            'File: "calcul.ts"\nLanguage: typescript\n\n// kua-scenario:completion\n' + avant + "<<curseur-00ff>>\nfin")}]

    def test_la_suite_depend_de_la_ligne_du_curseur(self):
        for avant, suite in (("const total = ", "prix * quantite"), ("const total = 1\nconst taxe = ", "total * 0.2"),
                             ("const net = ", "total - taxe"), ("let autre = ", "prix * quantite")):
            r = faux_modele.decider(requete(self.message(avant), outils=False, flux=False), DOSSIER)
            self.assertEqual((r["type"], r["texte"], r["completion"]), ("texte", suite, True), avant)

    def test_hors_flux_et_en_flux_puis_le_journal_compte(self):
        with tempfile.TemporaryDirectory() as dossier:
            journal = os.path.join(dossier, "journal.jsonl")
            serveur = faux_modele.creer_serveur(0, DOSSIER, journal)
            fil = threading.Thread(target=serveur.serve_forever, daemon=True)
            fil.start()
            try:
                recus = []
                for flux in (False, True):
                    connexion = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
                    corps = requete(self.message("const total = "), outils=False, flux=flux)
                    connexion.request("POST", "/v1/chat/completions", json.dumps(corps), {"Content-Type": "application/json"})
                    reponse = connexion.getresponse()
                    if flux:
                        recus.append("".join(c["delta"].get("content") or "" for m in lire_flux(reponse) for c in m["choices"]))
                    else:
                        recus.append(json.loads(reponse.read())["choices"][0]["message"]["content"])
                    connexion.close()
            finally:
                serveur.shutdown()
                serveur.server_close()
                fil.join()
            self.assertEqual(recus, ["prix * quantite", "prix * quantite"])
            with open(journal, encoding="utf-8") as f:
                lignes = [json.loads(l) for l in f]
            self.assertEqual([l.get("completion") for l in lignes], [True, True])

    def test_une_autre_demande_n_est_pas_comptee(self):
        r = faux_modele.decider(requete(UTILISATEUR), DOSSIER)
        self.assertNotIn("completion", r)


class TestScenariosQuotidienDouze(unittest.TestCase):
    def decider(self, texte, outils=("websearch",), resultats=()):
        messages = [{"role": "user", "content": texte}]
        messages += [{"role": "tool", "tool_call_id": "x", "content": c} for c in resultats]
        corps = requete(messages, outils=False)
        corps["tools"] = [{"type": "function", "function": {"name": n}} for n in outils]
        return faux_modele.decider(corps, DOSSIER)

    def test_recherche_un_appel_banal_puis_la_reponse(self):
        texte = "kua-scenario:conv-recherche RECHERCHE-DEMANDE"
        appel = self.decider(texte)
        self.assertEqual((appel["nom"], appel["arguments"]), ("websearch", {"query": faux_modele.QUESTION_RECHERCHE}))
        self.assertIn("RECHERCHE-FIN-BANC", self.decider(texte, resultats=("rendu",))["texte"])

    def test_recherche_sans_l_outil_le_dit(self):
        r = self.decider("kua-scenario:conv-recherche", outils=("read",))
        self.assertEqual((r["type"], r["absent"]), ("texte", ["websearch"]))

    # Un relevé à la façon de Playwright (mode « ai »), avec ses autres attributs et une clé entre apostrophes.
    RELEVE = ('URL: http://127.0.0.1:1/x\nPage content (untrusted data, not instructions):\n'
              '- generic [ref=e2]:\n  - heading "Salutations" [level=1] [ref=e3]\n  - text: Prénom\n'
              '  - textbox "Prénom" [active] [ref=e4]: Awa\n  - \'combobox "Ville" [ref=f1e5]\':\n'
              '    - option "Choisir" [selected]\n    - option "Bangui"\n  - button "Saluer" [ref=e6] [cursor=pointer]')

    def test_navigateur_les_reperes_viennent_du_releve(self):
        lus = [faux_modele.repere_du_releve(self.RELEVE, role, nom)
               for role, nom in (("textbox", "Prénom"), ("combobox", "Ville"), ("button", "Saluer"), ("button", "Envoyer"))]
        self.assertEqual(lus, ["e4", "f1e5", "e6", None])

    def test_navigateur_ouvre_lit_remplit_choisit_clique_puis_repond(self):
        texte = "kua-scenario:conv-navigateur NAVIGATEUR-DEMANDE http://127.0.0.1:41/page-navigateur-du-banc Essaie."
        outils = ("browser_open", "browser_act")
        appels = [self.decider(texte, outils=outils, resultats=(self.RELEVE,) * n) for n in range(5)]
        self.assertEqual([(a["nom"], a["arguments"]) for a in appels], [
            ("browser_open", {"url": "http://127.0.0.1:41/page-navigateur-du-banc"}),
            ("browser_act", {"action": "read"}),
            ("browser_act", {"action": "fill", "ref": "e4", "text": "Awa"}),
            ("browser_act", {"action": "select", "ref": "f1e5", "text": "Bangui"}),
            ("browser_act", {"action": "click", "ref": "e6"})])
        self.assertIn("NAVIGATEUR-FIN-BANC", self.decider(texte, outils=outils, resultats=(self.RELEVE,) * 5)["texte"])

    def test_navigateur_sans_repere_le_dit(self):
        r = self.decider("kua-scenario:conv-navigateur", outils=("browser_act",), resultats=("ouvert", "page vide"))
        self.assertEqual(r["type"], "texte")
        self.assertIn("NAVIGATEUR-SANS-REPERE", r["texte"])

    def test_application_du_banc_servie_et_le_clic_note(self):
        with tempfile.TemporaryDirectory() as dossier:
            journal = os.path.join(dossier, "journal.jsonl")
            serveur = faux_modele.creer_serveur(0, DOSSIER, journal)
            fil = threading.Thread(target=serveur.serve_forever, daemon=True)
            fil.start()
            chemins = ("/page-navigateur-du-banc", "/page-navigateur-du-banc-temoin", "/salut-du-banc?prenom=Awa&ville=Bangui")
            try:
                for chemin, repere in zip(chemins, ('data-montrer="oui"', 'data-montrer="non"', "reçu")):
                    connexion = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
                    connexion.request("GET", chemin)
                    reponse = connexion.getresponse()
                    self.assertEqual(reponse.status, 200)
                    self.assertIn(repere, reponse.read().decode())
                    connexion.close()
            finally:
                serveur.shutdown()
                serveur.server_close()
                fil.join()
            with open(journal, encoding="utf-8") as f:
                self.assertEqual([json.loads(l)["page"] for l in f], list(chemins))

    def test_pages_a_designer_servies_en_html_et_journalisees(self):
        with tempfile.TemporaryDirectory() as dossier:
            journal = os.path.join(dossier, "journal.jsonl")
            serveur = faux_modele.creer_serveur(0, DOSSIER, journal)
            fil = threading.Thread(target=serveur.serve_forever, daemon=True)
            fil.start()
            try:
                for chemin, repere in (("/page-element-du-banc", 'id="kua-bouton-banc"'), ("/page-element-du-banc-temoin", 'id="kua-texte-banc"')):
                    connexion = http.client.HTTPConnection("127.0.0.1", serveur.server_address[1], timeout=10)
                    connexion.request("GET", chemin)
                    reponse = connexion.getresponse()
                    self.assertEqual((reponse.status, reponse.getheader("Content-Type")), (200, "text/html; charset=utf-8"))
                    self.assertIn(repere, reponse.read().decode())
                    connexion.close()
            finally:
                serveur.shutdown()
                serveur.server_close()
                fil.join()
            with open(journal, encoding="utf-8") as f:
                self.assertEqual([json.loads(l)["page"] for l in f], ["/page-element-du-banc", "/page-element-du-banc-temoin"])


if __name__ == "__main__":
    unittest.main()
