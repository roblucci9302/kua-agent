import type { ReglesKua } from "./kua" // kua_change: M12a

export type PathKind = "literal" | "subtree"

export interface PathRule {
  readonly path: string
  readonly kind: PathKind
}

export interface FilesystemProfile {
  readonly allowWrite: ReadonlyArray<PathRule>
  readonly denyWrite: ReadonlyArray<PathRule>
  readonly denyNames: ReadonlyArray<string>
  readonly temporaryDirectory?: string | undefined
  // kua_change: start - M12a: what is never read, and Kua's own write rules (kua.ts). Optional here so that Kilo's
  // profiles stay valid; `SealedProfile`, which every Kua profile is, requires `denyRead`.
  readonly denyRead?: ReadonlyArray<PathRule> | undefined
  readonly kua?: ReglesKua | undefined
  // kua_change: end
}

export interface NetworkProfile {
  readonly mode: "allow" | "deny" | "proxy"
  readonly allowedHosts: ReadonlyArray<string>
}

export interface EnvironmentProfile {
  readonly deny: ReadonlyArray<string>
  readonly set: Readonly<Record<string, string>>
}

export interface Profile {
  readonly filesystem: FilesystemProfile
  readonly network: NetworkProfile
  readonly environment: EnvironmentProfile
}
