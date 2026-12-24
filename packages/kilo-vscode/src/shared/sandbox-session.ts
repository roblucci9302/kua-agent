import type { KiloClient } from "@kilocode/sdk/v2/client"
import type { SandboxPreference } from "../services/sandbox-preference"
import { bacParDefaut } from "../kua/bac-defaut" // kua_change: M12a

export const SANDBOX_METADATA_KEY = "kilocode.sandbox"

export function sandboxMetadata(enabled: boolean, metadata?: Record<string, unknown>) {
  return {
    ...metadata,
    [SANDBOX_METADATA_KEY]: {
      enabled,
      version: 0,
    },
  }
}

// kua_change: M12a, on a Mac the sandbox is on unless the user turned it off
export async function sandboxDefault(
  preference: SandboxPreference | undefined,
  client: KiloClient,
  directory: string,
  parDefaut = bacParDefaut(),
) {
  await preference?.wait()
  const explicit = preference?.explicit()
  if (explicit !== undefined) return explicit
  const { data } = await client.config.get({ directory }, { throwOnError: true })
  return data.sandbox?.enabled ?? parDefaut // kua_change: M12a
}

export async function sandboxSessionMetadata(
  preference: SandboxPreference | undefined,
  client: KiloClient,
  directory: string,
  metadata?: Record<string, unknown>,
) {
  return sandboxMetadata(await sandboxDefault(preference, client, directory), metadata)
}
