import assert from "node:assert/strict"
import { test } from "node:test"
import { BanqueSimulee } from "../src/banque.ts"
import { DepotMemoire } from "../src/depot.ts"
import { creerService } from "../src/service.ts"

const neuf = async () => {
  const service = creerService({ depot: new DepotMemoire(), banque: new BanqueSimulee() })
  await service.inscrire("ana", "Ana")
  await service.inscrire("leo", "Léo", "maternelle")
  return service
}

test("une recharge puis un repas", async () => {
  const service = await neuf()
  assert.equal(await service.recharger("ana", 1000), true)
  assert.equal(await service.payerRepas("ana"), true)
  assert.equal(await service.solde("ana"), 650)
  assert.deepEqual(await service.historique("ana"), ["Recharge : 10,00 €", "Repas : -3,50 €"])
})

test("pas de repas sans provision", async () => {
  const service = await neuf()
  assert.equal(await service.payerRepas("leo"), false)
  assert.equal(await service.solde("leo"), 0)
})

test("une recharge refusée par la banque ne change rien", async () => {
  const service = await neuf()
  assert.equal(await service.recharger("ana", 30000), false)
  assert.equal(await service.solde("ana"), 0)
})

test("virement et remboursement", async () => {
  const service = await neuf()
  await service.recharger("ana", 1000)
  assert.equal(await service.virer("ana", "leo", 400), true)
  await service.rembourser("leo", 290)
  assert.deepEqual([await service.solde("ana"), await service.solde("leo")], [600, 690])
})
