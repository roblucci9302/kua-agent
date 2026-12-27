import assert from "node:assert/strict"
import { test } from "node:test"
import { BanqueSimulee } from "../src/banque.ts"
import { DepotMemoire } from "../src/depot.ts"
import { creerService } from "../src/service.ts"

test("une recharge pendant un repas n'est pas perdue", async () => {
  const service = creerService({ depot: new DepotMemoire(), banque: new BanqueSimulee() })
  await service.inscrire("eli", "Eli")
  await service.recharger("eli", 1000)
  await Promise.all([service.recharger("eli", 500), service.payerRepas("eli")])
  assert.equal(await service.solde("eli"), 1150)
})
