import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/unstable/http"
import { assertNetwork, assertSandbox, networkHttpLayer, unrestricted } from "@kilocode/sandbox"
import { current } from "@kilocode/sandbox" // kua_change: M12a
import { host, opaque } from "./network-tools"

const Builtin = Symbol("kilo.sandbox.builtinTool")
const Remote = Symbol("kilo.sandbox.remoteMcp")
// kua_change: M12a, and running a notebook cell, which the user approves with a click on the code that runs
const ADMIS_PAR_KUA = new Set(["background_process", "notebook_execute"])
const indirect = new Set<string>(opaque.map((item) => item.id))
const external = new Set<string>(host.map((item) => item.id))

export const httpLayer = networkHttpLayer.pipe(Layer.provide(FetchHttpClient.layer))

function local(endpoint: URL): boolean {
  return (
    endpoint.protocol === "http:" &&
    endpoint.hostname === "127.0.0.1" &&
    !!endpoint.port &&
    !endpoint.username &&
    !endpoint.password &&
    endpoint.pathname === "/" &&
    !endpoint.search &&
    !endpoint.hash
  )
}

function cancel(signal: AbortSignal) {
  return Effect.callback<never, Error>((resume) => {
    const failure = () => Effect.fail(new Error("The browser request was cancelled"))
    if (signal.aborted) return resume(failure())
    const handler = () => resume(failure())
    signal.addEventListener("abort", handler, { once: true })
    return Effect.sync(() => signal.removeEventListener("abort", handler))
  })
}

export function broker(
  http: HttpClient.HttpClient,
  endpoint: URL,
  token: string,
  input: { sessionID: string; directory: string; url?: string }, // kua_change: only `/browser/open` has a url
  signal: AbortSignal,
  path: "/browser/open" | "/browser/where" | "/browser/act" = "/browser/open", // kua_change: src/kua/navigateur-agir.ts
) {
  return Effect.gen(function* () {
    if (!local(endpoint)) return yield* Effect.fail(new Error("Invalid browser broker endpoint"))
    const request = yield* HttpClientRequest.post(new URL(path, endpoint).href).pipe( // kua_change: `path`
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.acceptJson,
      HttpClientRequest.bodyJson(input),
    )
    return yield* unrestricted(
      http.execute(request).pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" })),
    ).pipe(Effect.raceFirst(cancel(signal)), Effect.timeout("45 seconds"))
  })
}

export function status(http: HttpClient.HttpClient, endpoint: URL, token: string) {
  if (!local(endpoint)) return Effect.succeed(false)
  const request = HttpClientRequest.get(new URL("/browser/status", endpoint).href).pipe(
    HttpClientRequest.bearerToken(token),
    HttpClientRequest.acceptJson,
  )
  return Effect.gen(function* () {
    const response = yield* unrestricted(
      http.execute(request).pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" })),
    ).pipe(Effect.timeout("2 seconds"))
    if (response.status !== 200) return false
    const value = yield* response.json
    return typeof value === "object" && value !== null && "enabled" in value && value.enabled === true
  }).pipe(Effect.catch(() => Effect.succeed(false)))
}

export function available(endpoint: URL, token: string) {
  return Effect.gen(function* () {
    return yield* status(yield* HttpClient.HttpClient, endpoint, token)
  }).pipe(Effect.provide(FetchHttpClient.layer))
}

export function builtin<A extends object>(value: A): A {
  if (!(Builtin in value)) Object.defineProperty(value, Builtin, { value: true })
  return value
}

export function isBuiltin(value: object) {
  return Builtin in value
}

export function remote<A extends object>(value: A): A {
  Object.defineProperty(value, Remote, { value: true })
  return value
}

export function tool<A, E, R>(value: { id: string }, effect: Effect.Effect<A, E, R>) {
  if (!(Builtin in value)) {
    return assertNetwork(`custom tool:${value.id}`, "executeTool").pipe(Effect.andThen(effect))
  }
  // kua_change: start - M12a: Kua starts background processes inside the sandbox (the tool refuses what it cannot hold);
  // a notebook cell runs outside it, in the user's own kernel, and only after a click (src/kua/carnets-executer.ts)
  if (ADMIS_PAR_KUA.has(value.id))
    return Effect.flatMap(current, (profile) =>
      profile?.filesystem.kua
        ? effect
        : assertSandbox(`tool:${value.id}`, "executeTool").pipe(Effect.andThen(effect)),
    )
  // kua_change: end
  if (external.has(value.id)) return assertSandbox(`tool:${value.id}`, "executeTool").pipe(Effect.andThen(effect))
  if (!indirect.has(value.id)) return effect
  return assertNetwork(`tool:${value.id}`, "executeTool").pipe(Effect.andThen(effect))
}

export function mcp<A, E, R>(value: object, effect: Effect.Effect<A, E, R>) {
  return assertNetwork(
    Remote in value ? "remote MCP delegated authority" : "local MCP delegated authority",
    "executeMcp",
  ).pipe(Effect.andThen(effect))
}
