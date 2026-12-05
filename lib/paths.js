/**
 * Where the policy document lives.
 *
 * Kept separate from the store so the resolution order is testable without a
 * Host: it is a pure function of the config, an environment snapshot, and the
 * user's home directory.
 */

/** Directory name under the profile. */
export const DATA_DIR = '.session-capability-toggle'

/**
 * Resolve the directory that should hold `policies.json`.
 *
 * The Host process does not reliably expose `DSH_PROFILE_DIR` even while the
 * shells it spawns carry it, so the last resort is `~/.dsh/profiles/<profile>` —
 * the same convention other Host plugins use. Returns null when nothing can be
 * resolved, which leaves the store in memory only.
 *
 * @param {{ dir?: unknown } | undefined} config
 * @param {Record<string, string | undefined>} env
 * @param {string | undefined} homeDirectory result of `os.homedir()`
 * @returns {string | null}
 */
export function resolveDataDir(config, env, homeDirectory) {
  if (config !== null && typeof config === 'object' && typeof config.dir === 'string' && config.dir !== '') {
    return config.dir
  }

  const profile = typeof env?.DSH_PROFILE === 'string' && env.DSH_PROFILE !== '' ? env.DSH_PROFILE : 'desktop'

  const profileDir = env?.DSH_PROFILE_DIR
  if (typeof profileDir === 'string' && profileDir !== '') {
    return joinPath(profileDir, DATA_DIR)
  }

  const home = env?.DSH_HOME
  if (typeof home === 'string' && home !== '') {
    return joinPath(home, 'profiles', profile, DATA_DIR)
  }

  if (typeof homeDirectory === 'string' && homeDirectory !== '') {
    return joinPath(homeDirectory, '.dsh', 'profiles', profile, DATA_DIR)
  }

  return null
}

/** Join with the separator already present in `base`, POSIX- or Windows-style. */
function joinPath(base, ...parts) {
  const separator = base.includes('\\') ? '\\' : '/'
  const trimmed = base.replace(/[\\/]+$/u, '')
  return [trimmed, ...parts].join(separator)
}
