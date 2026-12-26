export function model(extra?: NodeJS.ProcessEnv | null): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries({ ...process.env, ...(extra ?? {}) }).filter(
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
  // Le moteur y pose lui-même la clé enregistrée pour ce fournisseur, et l'y relit seul.
  delete env.AICORE_SERVICE_KEY
  for (const nom of Object.keys(env)) if (/^KUA_(JETON|PASSERELLE)/i.test(nom)) delete env[nom]
  // kua_change end
  return env
}
