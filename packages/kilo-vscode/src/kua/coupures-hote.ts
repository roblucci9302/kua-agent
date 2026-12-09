// kua : premier import de extension.ts. Les modules de Kilo lisent leurs adresses à leur
// chargement ; ce module doit donc être évalué avant eux (voir couperAdressesDuProcessus).
import { couperAdressesDuProcessus } from "./coupures"

couperAdressesDuProcessus(process.env)
