// Squelette : écoute et répond 501.
import http from "node:http"
import type { AddressInfo } from "node:net"

const serveur = http.createServer((_requete, reponse) => reponse.writeHead(501).end())
serveur.listen(0, "127.0.0.1", () => {
  process.stdout.write(`passerelle sur 127.0.0.1:${(serveur.address() as AddressInfo).port}\n`)
})
