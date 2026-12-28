// kua_change start - M12b-3a
/** Le moteur pose lui-même cette clé dans ses variables, et l'y relit seul : héritée, elle ne va à aucun programme. */
export function sansCleHeritee(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { AICORE_SERVICE_KEY: cle, ...reste } = env
  return cle === process.env.AICORE_SERVICE_KEY ? reste : env
}
// kua_change end

export function model(extra?: NodeJS.ProcessEnv | null): Record<string, string> {
  const env = Object.fromEntries(
    // kua_change: M12b-3a, `sansCleHeritee` : celle que l'utilisateur écrit pour son programme lui arrive
    Object.entries({ ...sansCleHeritee(process.env), ...(extra ?? {}) }).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  )
  delete env.KILO_SERVER_PASSWORD
  delete env.KILO_SERVER_USERNAME
  delete env.KILO_BROWSER_BROKER_URL
  delete env.KILO_BROWSER_BROKER_TOKEN
  delete env.KILO_CONFIG
  delete env.KILO_CONFIG_CONTENT
  delete env.KILO_CONFIG_DIR
  // kua_change start - les commandes de l'agent ne voient rien de l'accès à notre serveur (M4b-1)
  // ni de l'identité de la machine, ni de la console d'une organisation (M12b-3a)
  delete env.KILO_MACHINE_ID
  delete env.KILO_CONSOLE_TOKEN
  // ni du vérificateur de code que Kua lance de lui-même (M12b-3c)
  for (const nom of Object.keys(env)) if (/^KUA_(JETON|PASSERELLE|TSSERVER)/i.test(nom)) delete env[nom]
  // kua_change end
  return env
}
