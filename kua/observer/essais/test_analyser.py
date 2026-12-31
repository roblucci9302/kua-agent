"""Essais de kua/observer/analyser.py, sans réseau : captures fabriquées octet par octet.

Lancement : python3 -I kua/observer/essais/test_analyser.py
"""

import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

import analyser  # noqa: E402

KUA = "10.0.0.5"
DNS = "10.0.0.1"


# ---------- fabrication des paquets ----------

def ipv4(texte):
    return bytes(int(x) for x in texte.split("."))


def ipv6(texte):
    import ipaddress
    return ipaddress.IPv6Address(texte).packed


def nom_dns(nom):
    sortie = b""
    for etiquette in nom.split("."):
        sortie += bytes([len(etiquette)]) + etiquette.encode()
    return sortie + b"\x00"


def dns_question(nom, ident=1):
    return struct.pack("!HHHHHH", ident, 0x0100, 1, 0, 0, 0) + nom_dns(nom) + struct.pack("!HH", 1, 1)


def dns_reponse(nom, ips, cname=None, ident=1):
    """Réponse : question, puis éventuellement un CNAME, puis des A (compression de nom)."""
    reponses = []
    cible = 0x0C  # pointeur vers le nom de la question
    corps = nom_dns(nom) + struct.pack("!HH", 1, 1)
    if cname:
        rdata = nom_dns(cname)
        reponses.append(struct.pack("!HHHIH", 0xC000 | cible, 5, 1, 60, len(rdata)) + rdata)
        # le CNAME commence après l'en-tête (12), la question, l'en-tête de RR (12)
        cible = 12 + len(corps) + 12
    for ip in ips:
        reponses.append(struct.pack("!HHHIH", 0xC000 | cible, 1, 1, 60, 4) + ipv4(ip))
    entete = struct.pack("!HHHHHH", ident, 0x8180, 1, len(reponses), 0, 0)
    return entete + corps + b"".join(reponses)


def udp(sport, dport, charge):
    return struct.pack("!HHHH", sport, dport, 8 + len(charge), 0) + charge


def tcp(sport, dport, seq, drapeaux, charge=b""):
    return struct.pack("!HHIIBBHHH", sport, dport, seq, 0, 5 << 4, drapeaux, 65535, 0, 0) + charge


SYN, ACK, PSH = 0x02, 0x10, 0x08


def paquet_ipv4(src, dst, proto, segment):
    entete = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(segment), 0, 0, 64, proto, 0, ipv4(src), ipv4(dst))
    return entete + segment


def paquet_ipv6(src, dst, proto, segment):
    return struct.pack("!IHBB16s16s", 6 << 28, len(segment), proto, 64, ipv6(src), ipv6(dst)) + segment


def ethernet(ip, v6=False):
    return b"\x02" * 6 + b"\x04" * 6 + struct.pack("!H", 0x86DD if v6 else 0x0800) + ip


def null_bsd(ip, v6=False):
    # DLT_NULL : famille d'adresse dans l'ordre de l'hôte de capture (petit-boutiste ici)
    return struct.pack("<I", 30 if v6 else 2) + ip


def client_hello(sni, bourrage=0):
    """ClientHello TLS 1.3 ; `bourrage` octets d'extension padding AVANT le SNI."""
    extensions = b""
    if bourrage:
        extensions += struct.pack("!HH", 21, bourrage) + b"\x00" * bourrage
    nom = sni.encode()
    liste = struct.pack("!BH", 0, len(nom)) + nom
    extensions += struct.pack("!HHH", 0, len(liste) + 2, len(liste)) + liste
    corps = (b"\x03\x03" + b"\x11" * 32 + b"\x00" + struct.pack("!H", 2) + b"\x13\x01" + b"\x01\x00"
             + struct.pack("!H", len(extensions)) + extensions)
    poignee = b"\x01" + struct.pack("!I", len(corps))[1:] + corps
    return b"\x16\x03\x01" + struct.pack("!H", len(poignee)) + poignee


def pcap(paquets, lien=1):
    sortie = struct.pack("<IHHiIII", 0xA1B2C3D4, 2, 4, 0, 0, 65535, lien)
    for i, donnees in enumerate(paquets):
        sortie += struct.pack("<IIII", 1000 + i, 0, len(donnees), len(donnees)) + donnees
    return sortie


def pcapng(paquets, lien=1):
    def bloc(type_bloc, corps):
        corps += b"\x00" * (-len(corps) % 4)
        longueur = 12 + len(corps)
        return struct.pack("<II", type_bloc, longueur) + corps + struct.pack("<I", longueur)

    sortie = bloc(0x0A0D0D0A, struct.pack("<IHHq", 0x1A2B3C4D, 1, 0, -1))
    sortie += bloc(1, struct.pack("<HHI", lien, 0, 65535))
    for i, donnees in enumerate(paquets):
        sortie += bloc(6, struct.pack("<IIIII", 0, 0, i, len(donnees), len(donnees)) + donnees)
    return sortie


def ecrire(dossier, nom, contenu):
    chemin = os.path.join(dossier, nom)
    with open(chemin, "wb") as f:
        f.write(contenu)
    return chemin


def seance_type():
    """DNS (question + réponse avec CNAME), SYN vers l'IP résolue, ClientHello coupé en deux
    segments dont le second arrive en premier, un SYN vers une IP jamais nommée."""
    hello = client_hello("api.exemple.com", bourrage=1800)
    coupe = 1400
    return [
        ethernet(paquet_ipv4(KUA, DNS, 17, udp(50000, 53, dns_question("api.exemple.com")))),
        ethernet(paquet_ipv4(DNS, KUA, 17, udp(53, 50000, dns_reponse(
            "api.exemple.com", ["93.184.216.34"], cname="bord.cdn.exemple.net")))),
        ethernet(paquet_ipv4(KUA, "93.184.216.34", 6, tcp(51000, 443, 1000, SYN))),
        ethernet(paquet_ipv4(KUA, "93.184.216.34", 6, tcp(51000, 443, 1001 + coupe, ACK | PSH, hello[coupe:]))),
        ethernet(paquet_ipv4(KUA, "93.184.216.34", 6, tcp(51000, 443, 1001, ACK | PSH, hello[:coupe]))),
        ethernet(paquet_ipv4(KUA, "198.51.100.7", 6, tcp(52000, 8443, 5000, SYN))),
        # SYN+ACK en retour : ce n'est pas une connexion sortante
        ethernet(paquet_ipv4("203.0.113.9", KUA, 6, tcp(443, 53000, 7000, SYN | ACK))),
    ]


class LectureDesCaptures(unittest.TestCase):
    def setUp(self):
        self.dossier = tempfile.mkdtemp()

    def test_pcap_ethernet_seance_type(self):
        releve = analyser.analyser_captures([ecrire(self.dossier, "a.pcap", pcap(seance_type()))])
        self.assertEqual(releve.questions_dns, {"api.exemple.com"})
        self.assertEqual(releve.sni, {"api.exemple.com"})
        self.assertIn("api.exemple.com", releve.noms_par_ip["93.184.216.34"])
        self.assertEqual(releve.syn, {("93.184.216.34", 443), ("198.51.100.7", 8443)})

    def test_sni_avant_la_coupure_dans_un_seul_segment(self):
        hello = client_hello("Simple.Exemple.ORG")
        paquets = [ethernet(paquet_ipv4(KUA, "192.0.2.10", 6, tcp(51001, 443, 1, ACK | PSH, hello)))]
        releve = analyser.analyser_captures([ecrire(self.dossier, "b.pcap", pcap(paquets))])
        self.assertEqual(releve.sni, {"simple.exemple.org"})

    def test_lien_null_et_ipv6(self):
        paquets = [
            null_bsd(paquet_ipv4(KUA, DNS, 17, udp(50001, 53, dns_question("utun.exemple.com")))),
            null_bsd(paquet_ipv6("2001:db8::5", "2001:db8::443", 6, tcp(51002, 443, 9, SYN)), v6=True),
        ]
        releve = analyser.analyser_captures([ecrire(self.dossier, "c.pcap", pcap(paquets, lien=0))])
        self.assertEqual(releve.questions_dns, {"utun.exemple.com"})
        self.assertEqual(releve.syn, {("2001:db8::443", 443)})

    def test_pcapng(self):
        releve = analyser.analyser_captures([ecrire(self.dossier, "d.pcapng", pcapng(seance_type()))])
        self.assertEqual(releve.sni, {"api.exemple.com"})

    def test_paquet_tronque_ignore_sans_planter(self):
        bon = ethernet(paquet_ipv4(KUA, DNS, 17, udp(50002, 53, dns_question("ok.exemple.com"))))
        tronque = bon[:30]
        dns_casse = ethernet(paquet_ipv4(KUA, DNS, 17, udp(50003, 53, b"\x00\x01\x01\x00\x00\x05")))
        releve = analyser.analyser_captures([ecrire(self.dossier, "e.pcap", pcap([tronque, dns_casse, bon]))])
        self.assertEqual(releve.questions_dns, {"ok.exemple.com"})

    def test_fichier_qui_nest_pas_une_capture(self):
        chemin = ecrire(self.dossier, "f.pcap", b"pas une capture du tout")
        with self.assertRaises(analyser.CaptureIllisible):
            analyser.analyser_captures([chemin])

    def test_capture_vide_valide(self):
        releve = analyser.analyser_captures([ecrire(self.dossier, "g.pcap", pcap([]))])
        self.assertEqual(releve.questions_dns, set())


# ---------- captures avec le programme de chaque paquet (pktap de macOS) ----------

SORTANT, ENTRANT = 2, 1


def apple(paquets):
    """pcapng tel que l'écrit le tcpdump de macOS sur pktap (relevé sur un Mac de GitHub) : un bloc « processus »
    (0x80000001 : pid, nom) avant le premier paquet qui le cite ; sur chaque paquet, l'option 0x8001 (son programme),
    0x8003 (le programme pour qui il travaille) et 2 (sens). `paquets` : (octets, programme, pour_qui ou None, sens)."""
    def bloc(type_bloc, corps):
        corps += b"\x00" * (-len(corps) % 4)
        longueur = 12 + len(corps)
        return struct.pack("<II", type_bloc, longueur) + corps + struct.pack("<I", longueur)

    def option(code, valeur):
        return struct.pack("<HH", code, len(valeur)) + valeur + b"\x00" * (-len(valeur) % 4)

    sortie = bloc(0x0A0D0D0A, struct.pack("<IHHq", 0x1A2B3C4D, 1, 0, -1))
    sortie += bloc(1, struct.pack("<HHI", 1, 0, 65535))
    rangs = {}

    def rang(programme):
        nonlocal sortie
        if programme not in rangs:
            rangs[programme] = len(rangs)
            sortie += bloc(0x80000001, struct.pack("<I", programme[0]) + option(2, programme[1].encode()) + option(0, b""))
        return rangs[programme]

    for donnees, programme, pour_qui, sens in paquets:
        options = b""
        if programme is not None:
            options += option(0x8001, struct.pack("<I", rang(programme)))
        if pour_qui is not None:
            options += option(0x8003, struct.pack("<I", rang(pour_qui)))
        options += option(2, struct.pack("<I", sens)) + option(0, b"")
        corps = struct.pack("<IIIII", 0, 0, 0, len(donnees), len(donnees)) + donnees + b"\x00" * (-len(donnees) % 4)
        sortie += bloc(6, corps + options)
    return sortie


HOTE_KUA = (501, "Kua Helper")
MOTEUR = (502, "kua")
DNS_MAC = (300, "mDNSResponder")
BOUTIQUE = (310, "storekitagent")
DEBUT, FIN = (900, "curl"), (901, "curl")


def question(nom, programme=DNS_MAC, pour_qui=None, port=50000):
    return (ethernet(paquet_ipv4(KUA, DNS, 17, udp(port, 53, dns_question(nom)))), programme, pour_qui, SORTANT)


def reponse(nom, ip, port=50000):
    return (ethernet(paquet_ipv4(DNS, KUA, 17, udp(53, port, dns_reponse(nom, [ip])))), DNS_MAC, None, ENTRANT)


def joint(programme, ip, sni=None, port=52000, pour_qui=None):
    """SYN sortant puis, si `sni`, son ClientHello."""
    paquets = [(ethernet(paquet_ipv4(KUA, ip, 6, tcp(port, 443, 99, SYN))), programme, pour_qui, SORTANT)]
    if sni:
        paquets.append((ethernet(paquet_ipv4(KUA, ip, 6, tcp(port, 443, 100, ACK | PSH, client_hello(sni)))),
                        programme, pour_qui, SORTANT))
    return paquets


def sentinelles(debut=True, fin=True):
    return (joint(DEBUT, "203.0.113.1", "example.org", port=40001) if debut else []) + (
        joint(FIN, "203.0.113.1", "example.org", port=40002) if fin else [])


APP = "/x/Kua.app"
# pid -> commande, comme echantillonneur.py les relève : 501 est l'éditeur, 502 le moteur, 503 une commande de l'agent.
COMMANDES_KUA = {
    501: APP + "/Contents/Frameworks/Kua Helper.app/Contents/MacOS/Kua Helper --type=utility",
    502: APP + "/Contents/Resources/app/extensions/kua.agent/bin/kua serve --port 0",
    503: "/bin/bash -c curl",
    504: APP + "/Contents/Resources/app/extensions/kua.agent/bin/kua run --model banc/banc-modele x",
}
CATEGORIES = {0: "hors", 1: "macos", 300: "macos", 310: "macos", 502: "marque"}
AUCUNE_PERTE = "tcpdump: listening on pktap,en0\n10 packets captured\n10 packets received by filter\n0 packets dropped by kernel\n"
RESOLVEURS = f"resolver #1\n  nameserver[0] : {DNS}\n  if_index : 11 (en0)\n"


class Verdict(unittest.TestCase):
    REQUISES = "kua_lance bonjour_marqueur"

    def jouer(self, paquets, kua=(501, 502, 503), categories=None, verifications=None, capture=None,
              journal=AUCUNE_PERTE, resolveurs=RESOLVEURS):
        d = tempfile.mkdtemp()
        seance = ecrire(d, "seance.pcapng", capture if capture is not None else apple(paquets))
        processus = ecrire(d, "processus.tsv", "".join(f"{p}\t1\t0.0\t{COMMANDES_KUA[p]}\n" for p in kua).encode())
        connus = ecrire(d, "vus.txt", "".join(f"{p}\t{c}\n" for p, c in (categories or CATEGORIES).items()).encode())
        if verifications is None:
            verifications = [("kua_lance", "ok"), ("bonjour_marqueur", "ok")]
        verifs = ecrire(d, "verifications.tsv", "".join(f"{n}\t{e}\tx\n" for n, e in verifications).encode())
        pertes = ecrire(d, "tcpdump.log", journal.encode())
        dns = ecrire(d, "resolveurs.txt", resolveurs.encode())
        sortie = os.path.join(d, "resultats")
        code = analyser.main(["--seance", seance, "--application", APP, "--processus", processus, "--vus", connus,
                              "--sentinelles", "900,901", "--verifications", verifs, "--requises", self.REQUISES,
                              "--journal-capture", pertes, "--resolveurs", dns, "--sortie", sortie])

        def lire(nom):
            with open(os.path.join(sortie, nom)) as f:
                return f.read()

        return code, lire

    def test_rien_d_autre_joint_les_sites_de_macos_ne_sont_pas_a_kua(self):
        code, lire = self.jouer(sentinelles() + [question("bag.itunes.apple.com"),
                                                 reponse("bag.itunes.apple.com", "203.0.113.9")]
                                + joint(BOUTIQUE, "203.0.113.9", "bag.itunes.apple.com"))
        self.assertEqual(code, 0)
        self.assertEqual(lire("domaines-kua.txt"), "")
        self.assertIn("RIEN D'AUTRE", lire("verdict.txt"))
        ligne = [l for l in lire("domaines-seance-bruts.txt").splitlines() if l.startswith("bag.itunes")][0].split("\t")
        self.assertEqual((ligne[3], ligne[4], ligne[5]), ("non", "mDNSResponder,storekitagent", "non"))

    def test_site_inattendu_nomme_avec_son_programme(self):
        code, lire = self.jouer(sentinelles() + joint(MOTEUR, "203.0.113.20", "api.kilo.ai"))
        self.assertEqual(code, 1)
        self.assertIn("INATTENDU : api.kilo.ai, par kua", lire("verdict.txt"))
        self.assertEqual(lire("domaines-kua.txt"), "api.kilo.ai\n")

    def test_le_moteur_lance_a_la_main_par_l_outil_est_juge_comme_kua(self):
        # Né de l'outil, il a pu être vu « hors » avant de devenir le moteur : sa place parmi ceux de Kua l'emporte.
        code, lire = self.jouer(sentinelles() + joint((504, "kua"), "203.0.113.20", "us.i.posthog.com"),
                                kua=(501, 502, 503, 504), categories={**CATEGORIES, 504: "hors"})
        self.assertEqual(code, 1)
        self.assertIn("INATTENDU : us.i.posthog.com, par kua", lire("verdict.txt"))

    def test_un_site_de_kua_aussi_joint_par_macos_n_est_pas_excuse(self):
        code, lire = self.jouer(sentinelles() + joint(BOUTIQUE, "203.0.113.9", "github.com", port=52001)
                                + joint(HOTE_KUA, "203.0.113.9", "github.com", port=52002))
        self.assertEqual(code, 1)
        self.assertIn("github.com, par Kua Helper", lire("verdict.txt"))

    def test_nom_demande_par_macos_pour_kua(self):
        code, lire = self.jouer(sentinelles() + [question("events.example.net", pour_qui=HOTE_KUA)])
        self.assertEqual(code, 1)
        self.assertIn("events.example.net, par Kua Helper", lire("verdict.txt"))

    def test_un_programme_sans_nom_ne_laisse_pas_de_trou_dans_la_liste(self):
        code, lire = self.jouer(sentinelles() + joint((502, ""), "203.0.113.20", "api.kilo.ai", pour_qui=HOTE_KUA))
        self.assertEqual(code, 1)
        self.assertIn("INATTENDU : api.kilo.ai, par Kua Helper\n", lire("verdict.txt"))

    def test_adresse_sans_nom(self):
        code, lire = self.jouer(sentinelles() + joint(MOTEUR, "198.51.100.7"))
        self.assertEqual(code, 1)
        self.assertIn("198.51.100.7, par kua", lire("verdict.txt"))

    def test_sites_gardes_par_le_porteur_permis_et_listes(self):
        code, lire = self.jouer(sentinelles() + joint(HOTE_KUA, "203.0.113.30", "open-vsx.org")
                                + joint(HOTE_KUA, "203.0.113.31", "raw.githubusercontent.com", port=52001))
        self.assertEqual(code, 0)
        self.assertEqual(lire("domaines-kua.txt"), "open-vsx.org\nraw.githubusercontent.com\n")
        self.assertIn("open-vsx.org", lire("verdict.txt"))
        self.assertIn("pendant cette séance", lire("verdict.txt"))

    def test_site_garde_joint_par_le_moteur_ou_une_commande_de_l_agent(self):
        for programme in (MOTEUR, (503, "curl")):
            code, lire = self.jouer(sentinelles() + joint(programme, "203.0.113.31", "raw.githubusercontent.com"))
            self.assertEqual(code, 1)
            self.assertIn(f"INATTENDU : raw.githubusercontent.com, par {programme[1]}", lire("verdict.txt"))

    def test_site_garde_joint_aussi_par_un_programme_inconnu(self):
        code, _ = self.jouer(sentinelles() + joint(HOTE_KUA, "203.0.113.30", "open-vsx.org", port=52001)
                             + joint((777, "x"), "203.0.113.30", "open-vsx.org", port=52002))
        self.assertEqual(code, 2)

    def test_programme_vu_mais_non_rattache_jamais_vert(self):
        code, lire = self.jouer(sentinelles() + joint((600, "curl"), "203.0.113.40", "example.com"),
                                categories={**CATEGORIES, 600: "autre"})
        self.assertEqual(code, 2)
        self.assertIn("example.com, par curl", lire("verdict.txt"))

    def test_aucun_programme_reconnu_par_la_variable_de_seance(self):
        self.assertEqual(self.jouer(sentinelles(), categories={0: "hors", 300: "macos"})[0], 2)

    def test_port_53_hors_des_resolveurs_de_la_machine(self):
        paquet = (ethernet(paquet_ipv4(KUA, "198.51.100.53", 17, udp(50100, 53, b"ceci n'est pas du DNS"))),
                  MOTEUR, None, SORTANT)
        code, lire = self.jouer(sentinelles() + [paquet])
        self.assertEqual(code, 1)
        self.assertIn("INATTENDU : 198.51.100.53, par kua", lire("verdict.txt"))

    def test_dns_illisible_de_kua_vers_un_resolveur(self):
        paquet = (ethernet(paquet_ipv4(KUA, DNS, 17, udp(50100, 53, struct.pack("!HHHHHH", 1, 0x0100, 3, 0, 0, 0)))),
                  MOTEUR, None, SORTANT)
        code, lire = self.jouer(sentinelles() + [paquet])
        self.assertEqual(code, 2)
        self.assertIn("dns illisible", lire("verdict.txt"))

    def test_resolveurs_inconnus(self):
        self.assertEqual(self.jouer(sentinelles(), resolveurs="")[0], 2)

    def test_paquets_perdus_par_la_capture(self):
        code, lire = self.jouer(sentinelles(), journal=AUCUNE_PERTE.replace("0 packets dropped", "1594 packets dropped"))
        self.assertEqual(code, 2)
        self.assertIn("1594", lire("verdict.txt"))

    def test_ligne_des_pertes_absente(self):
        self.assertEqual(self.jouer(sentinelles(), journal="tcpdump: listening on pktap,en0\n")[0], 2)

    def test_paquet_ignore_d_un_programme_de_kua(self):
        def icmp(programme):
            return [(ethernet(paquet_ipv4(KUA, "198.51.100.9", 1, b"\x08\x00" + b"\x00" * 6)), programme, None, SORTANT)]

        code, lire = self.jouer(sentinelles() + icmp(MOTEUR))
        self.assertEqual(code, 2)
        self.assertIn("protocole 1", lire("verdict.txt"))
        code, lire = self.jouer(sentinelles() + icmp(BOUTIQUE))
        self.assertEqual(code, 0)
        self.assertIn("protocole 1 : 1", lire("verdict.txt"))

    def test_origine_de_chaque_site_pour_le_controle_des_familles(self):
        _, lire = self.jouer(sentinelles() + joint(BOUTIQUE, "203.0.113.9", "a.exemple.com")
                             + joint((1000, "Runner"), "203.0.113.8", "b.exemple.com", port=52001),
                             categories={**CATEGORIES, 1000: "hors"})
        lignes = {l.split("\t")[0]: l.split("\t") for l in lire("domaines-seance-bruts.txt").splitlines()}
        self.assertEqual(lignes["a.exemple.com"][6], "macos")
        self.assertEqual(lignes["b.exemple.com"][6], "hors")

    def test_programme_jamais_releve_pas_pu_verifier(self):
        code, lire = self.jouer(sentinelles() + joint((777, "git-remote-https"), "203.0.113.40", "github.com"))
        self.assertEqual(code, 2)
        self.assertIn("PAS PU VÉRIFIER", lire("verdict.txt"))
        self.assertIn("github.com, par git-remote-https", lire("verdict.txt"))

    def test_capture_vide_jamais_vert(self):
        self.assertEqual(self.jouer([])[0], 2)

    def test_sentinelle_de_fin_absente(self):
        self.assertEqual(self.jouer(sentinelles(fin=False))[0], 2)

    def test_capture_sans_programme(self):
        self.assertEqual(self.jouer([], capture=pcap(seance_type()))[0], 2)

    def test_capture_illisible(self):
        self.assertEqual(self.jouer([], capture=b"ceci n'est pas une capture, mais assez long")[0], 2)

    def test_agent_muet_jamais_vert(self):
        code, lire = self.jouer(sentinelles(), verifications=[("kua_lance", "ok"), ("bonjour_marqueur", "echec")])
        self.assertEqual(code, 2)
        self.assertIn("bonjour_marqueur", lire("verdict.txt"))

    def test_verification_absente_jamais_vert(self):
        self.assertEqual(self.jouer(sentinelles(), verifications=[("kua_lance", "ok")])[0], 2)

    def test_kua_jamais_releve(self):
        self.assertEqual(self.jouer(sentinelles(), kua=())[0], 2)

    def test_inattendu_l_emporte_sur_pas_pu_verifier(self):
        code, _ = self.jouer(joint(MOTEUR, "203.0.113.20", "api.kilo.ai"), verifications=[])
        self.assertEqual(code, 1)

    def test_voit_le_programme_dans_une_capture(self):
        d = tempfile.mkdtemp()
        capture = ecrire(d, "c.pcapng", apple(sentinelles(fin=False)))
        self.assertEqual(analyser.main(["--voit", "900", "--seance", capture]), 0)
        self.assertEqual(analyser.main(["--voit", "901", "--seance", capture]), 1)


if __name__ == "__main__":
    unittest.main()
