export type { Profile } from "./profile"
export type { PathRule } from "./profile" // kua_change: M12a
export type { DepotCommun, Racine, ReglesKua, Remede, Rouvert, SealedProfile } from "./kua" // kua_change: M12a
export { illisible, indeplacable, interdit, plier, reseauFiltre } from "./kua" // kua_change: M12a, M12c-2
export { current } from "./context" // kua_change: M12a, the background processes start in the same sandbox
export { canonicalize, canonicalizeEntry } from "./path" // kua_change: M12a
export { confine } from "./backend" // kua_change: M12a
export { assertWrite, enabled, run, unrestricted } from "./context"
export { decorateFileSystem, ensureDirectory } from "./filesystem"
export { assertNetwork, assertSandbox, decorateHttpClient, httpLayer as networkHttpLayer } from "./network"
export { batchMutations, mutate, withRunner, type Runner as MutationRunner } from "./mutation"
export type { Request as MutationRequest } from "./mutation-protocol"
export { backendSupport, prepareCommand } from "./backend"
export { isPublicAddress, normalizeDestinations, parseDestination } from "./destination"
export { CurrentProxyFactory, startProxy, type ProxyFactory, type ProxyResolver } from "./proxy"
export { CurrentProxy, currentProxy, type ProxyRuntime } from "./proxy" // kua_change: M12c-2, a background process outlives the tool
