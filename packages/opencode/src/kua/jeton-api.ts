// kua_change: route propre à Kua (M4b-1) : l'extension remet le jeton d'accès au moteur, après son démarrage.
// Déclarée dans RootHttpApi, qui porte `Authorization` et n'a besoin d'aucun projet ; mot de passe exigé même si le
// serveur du moteur n'en a pas (REQUIRED_AUTH_PATHS). Le corps n'est pas décrit par un schéma : le refus d'un schéma
// recopie la valeur fautive dans la réponse et dans le journal, et ce serait le jeton. Absente du SDK généré.
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiError, HttpApiGroup, OpenApi } from "effect/unstable/httpapi"

export const CHEMIN_JETON = "/kua/jeton"

export const JetonApi = HttpApi.make("kua").add(
  HttpApiGroup.make("kua").add(
    HttpApiEndpoint.put("jeton", CHEMIN_JETON, {
      success: Schema.Boolean,
      error: HttpApiError.BadRequest,
    }).annotateMerge(OpenApi.annotations({ identifier: "kua.jeton", exclude: true })),
  ),
)
