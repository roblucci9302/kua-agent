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


class Lsof(unittest.TestCase):
    def test_ips_distantes_et_processus(self):
        dossier = tempfile.mkdtemp()
        chemin = os.path.join(dossier, "lsof.tsv")
        with open(chemin, "w") as f:
            f.write("1000.0\t42\tkilo\tTCP\t10.0.0.5:51000->93.184.216.34:443 (ESTABLISHED)\n")
            f.write("1001.0\t43\tKua Helper\tTCP\t[2001:db8::5]:51002->[2001:db8::443]:443 (SYN_SENT)\n")
            f.write("1001.0\t43\tKua Helper\tTCP\t127.0.0.1:51003->127.0.0.1:8080 (ESTABLISHED)\n")
            f.write("1002.0\t44\tkilo\tTCP\t*:4096 (LISTEN)\n")
            f.write("ligne cassee\n")
        kua = analyser.lire_lsof(chemin)
        self.assertEqual(kua["93.184.216.34"], {"kilo"})
        self.assertEqual(kua["2001:db8::443"], {"Kua Helper"})
        self.assertNotIn("127.0.0.1", kua)


class Resultats(unittest.TestCase):
    def test_temoin_retire_et_fichiers_produits(self):
        dossier = tempfile.mkdtemp()
        temoin = ecrire(dossier, "temoin-en0.pcap", pcap([
            ethernet(paquet_ipv4(KUA, DNS, 17, udp(50010, 53, dns_question("bruit.github.com")))),
            ethernet(paquet_ipv4(KUA, "198.51.100.7", 6, tcp(52010, 8443, 1, SYN))),
        ]))
        seance = ecrire(dossier, "seance-en0.pcap", pcap(seance_type() + [
            ethernet(paquet_ipv4(KUA, DNS, 17, udp(50011, 53, dns_question("BRUIT.github.com")))),
            ethernet(paquet_ipv4(KUA, DNS, 17, udp(50012, 53, dns_question("1.0.0.10.in-addr.arpa")))),
        ]))
        lsof = os.path.join(dossier, "lsof.tsv")
        with open(lsof, "w") as f:
            f.write("1000.0\t42\tkilo\tTCP\t10.0.0.5:51000->93.184.216.34:443 (ESTABLISHED)\n")
        sortie = os.path.join(dossier, "resultats")
        code = analyser.main(["--temoin", temoin, "--seance", seance, "--lsof", lsof, "--sortie", sortie])
        self.assertEqual(code, 0)

        def lire(nom):
            with open(os.path.join(sortie, nom)) as f:
                return f.read()

        self.assertEqual(lire("domaines-kua.txt"), "api.exemple.com\n")
        self.assertIn("bruit.github.com", lire("temoin.txt"))
        bruts = lire("domaines-seance-bruts.txt")
        ligne_api = [l for l in bruts.splitlines() if l.startswith("api.exemple.com\t")][0]
        self.assertIn("dns,sni", ligne_api)
        self.assertIn("93.184.216.34", ligne_api)
        self.assertIn("\toui\t", ligne_api)  # attribué à Kua par lsof
        self.assertIn("1.0.0.10.in-addr.arpa", bruts)
        ip_sans_nom = lire("ip-sans-nom.txt")
        self.assertIn("198.51.100.7", ip_sans_nom)
        self.assertNotIn("93.184.216.34", ip_sans_nom)

    def test_aucune_capture_de_seance_est_un_echec(self):
        dossier = tempfile.mkdtemp()
        temoin = ecrire(dossier, "temoin.pcap", pcap([]))
        sortie = os.path.join(dossier, "resultats")
        code = analyser.main(["--temoin", temoin, "--seance", os.path.join(dossier, "absent.pcap"),
                              "--sortie", sortie])
        self.assertNotEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
