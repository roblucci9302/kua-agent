"""Essais de kua/observer/temoin_detache.py : « temoin-fini » n'apparaît que si example.com a vraiment répondu. Sans ce
fichier, la séance ne valide pas « temoin_execute » et sort « pas pu vérifier ». Aucun site n'est joint : curl lit ses
réglages dans un dossier à nous, qui le mènent à un serveur local.

Lancement : python3 -I kua/observer/essais/test_temoin_detache.py
"""

import http.server
import os
import ssl
import subprocess
import sys
import tempfile
import threading
import unittest

TEMOIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "temoin_detache.py")


class Bonjour(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"bonjour")

    def log_message(self, *_):
        pass


class Detache(unittest.TestCase):
    def setUp(self):
        temporaire = tempfile.TemporaryDirectory()
        self.addCleanup(temporaire.cleanup)
        self.dossier = temporaire.name
        self.certificat = os.path.join(self.dossier, "essai.crt")
        cle = os.path.join(self.dossier, "essai.key")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=example.com",
                        "-addext", "subjectAltName=DNS:example.com", "-keyout", cle, "-out", self.certificat],
                       check=True, capture_output=True)
        contexte = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        contexte.load_cert_chain(self.certificat, cle)
        self.serveur = http.server.HTTPServer(("127.0.0.1", 0), Bonjour)
        self.serveur.socket = contexte.wrap_socket(self.serveur.socket, server_side=True)
        threading.Thread(target=self.serveur.serve_forever, daemon=True).start()
        self.addCleanup(self.serveur.server_close)
        self.addCleanup(self.serveur.shutdown)

    def jouer(self, reglages):
        """Lance le témoin et attend la fin de l'enfant détaché ; rend vrai s'il a posé « temoin-fini »."""
        port = self.serveur.server_address[1]
        with open(os.path.join(self.dossier, ".curlrc"), "w") as f:
            f.write(f'noproxy = "*"\nconnect-to = "example.com:443:127.0.0.1:{port}"\n{reglages}')
        # L'enfant garde l'autre bout ouvert : la lecture finit quand il finit, sans durée devinée.
        lecture, ecriture = os.pipe()
        subprocess.run([sys.executable, "-I", os.path.abspath(TEMOIN)], cwd=self.dossier, pass_fds=(ecriture,), check=True,
                       env={"PATH": os.environ["PATH"], "HOME": self.dossier, "CURL_HOME": self.dossier})
        os.close(ecriture)
        with os.fdopen(lecture, "rb") as f:
            f.read()
        return os.path.exists(os.path.join(self.dossier, "temoin-fini"))

    def test_le_site_repond_le_temoin_est_alle_au_bout(self):
        self.assertTrue(self.jouer(f'cacert = "{self.certificat}"\n'))

    def test_curl_echoue_rien_ne_dit_que_le_temoin_est_alle_au_bout(self):
        self.assertFalse(self.jouer(""))  # le certificat du serveur local n'est reconnu par personne


if __name__ == "__main__":
    unittest.main()
