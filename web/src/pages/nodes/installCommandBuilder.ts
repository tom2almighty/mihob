export type CfProtocol = "auto" | "http2" | "quic"
export type CfEdgeIp = "auto" | "4" | "6"
export type CfHaConnections = "4" | "2" | "1"
export type CfLogLevel = "info" | "warn" | "error"

export interface CfOptions {
  cfEnabled: boolean
  cfToken: string
  cfProtocol: CfProtocol
  cfEdgeIp: CfEdgeIp
  cfHaConnections: CfHaConnections
  cfLogLevel: CfLogLevel
}

export function toCfAgentImage(image: string): string {
  const trimmed = image.trim()
  if (!trimmed) return "ghcr.io/tom2almighty/mihob-agent:latest-cf"
  const lastSlash = trimmed.lastIndexOf("/")
  const lastColon = trimmed.lastIndexOf(":")
  if (lastColon > lastSlash) {
    const base = trimmed.slice(0, lastColon)
    const tag = trimmed.slice(lastColon + 1)
    return tag.endsWith("-cf") ? trimmed : `${base}:${tag}-cf`
  }
  return `${trimmed}:latest-cf`
}

export function shellEscapeDouble(val: string): string {
  return val.replace(/(["\\$`])/g, "\\$1")
}

export function buildDockerCompose(
  baseCompose: string,
  agentImage: string,
  watchtowerImage: string,
  opts: CfOptions & {
    watchtowerLabel: boolean
    watchtowerService: boolean
  }
): string {
  let out = baseCompose.trimEnd()
  const addLabel = opts.watchtowerLabel || opts.watchtowerService

  if (opts.cfEnabled) {
    const cfImage = toCfAgentImage(agentImage)
    out = out.replace(/^(\s*image:\s*).+$/m, `$1${cfImage}`)

    const tok = opts.cfToken.trim() || "<YOUR_CLOUDFLARE_TUNNEL_TOKEN>"
    const envLines = [`      CF_TUNNEL_TOKEN: "${shellEscapeDouble(tok)}"`]
    if (opts.cfProtocol !== "auto") envLines.push(`      CF_TUNNEL_PROTOCOL: "${opts.cfProtocol}"`)
    if (opts.cfEdgeIp !== "auto") envLines.push(`      CF_TUNNEL_EDGE_IP: "${opts.cfEdgeIp}"`)
    if (opts.cfHaConnections !== "4") {
      envLines.push(`      CF_TUNNEL_HA_CONNECTIONS: "${opts.cfHaConnections}"`)
    }
    if (opts.cfLogLevel !== "info") envLines.push(`      CF_TUNNEL_LOGLEVEL: "${opts.cfLogLevel}"`)

    out = out.replace(/(MIHOB_DATA_DIR:\s*"[^"]*")/, `$1\n${envLines.join("\n")}`)
  }

  if (addLabel) {
    out += `\n    labels:\n      - "com.centurylinklabs.watchtower.enable=true"`
  }

  if (opts.watchtowerService) {
    const wtImg = watchtowerImage.trim() || "nickfedor/watchtower:latest"
    out += `\n\n  watchtower:\n    image: ${wtImg}\n    container_name: mihob-watchtower\n    restart: unless-stopped\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n    command: --cleanup --label-enable --interval 3600`
  }

  return `${out}\n`
}

export function buildDockerRun(baseRun: string, agentImage: string, opts: CfOptions): string {
  if (!opts.cfEnabled) return baseRun
  const cfImage = toCfAgentImage(agentImage)
  const tok = opts.cfToken.trim() || "<YOUR_CLOUDFLARE_TUNNEL_TOKEN>"
  const flags = [`-e CF_TUNNEL_TOKEN="${shellEscapeDouble(tok)}"`]
  if (opts.cfProtocol !== "auto") flags.push(`-e CF_TUNNEL_PROTOCOL="${opts.cfProtocol}"`)
  if (opts.cfEdgeIp !== "auto") flags.push(`-e CF_TUNNEL_EDGE_IP="${opts.cfEdgeIp}"`)
  if (opts.cfHaConnections !== "4") {
    flags.push(`-e CF_TUNNEL_HA_CONNECTIONS="${opts.cfHaConnections}"`)
  }
  if (opts.cfLogLevel !== "info") flags.push(`-e CF_TUNNEL_LOGLEVEL="${opts.cfLogLevel}"`)

  const trimmed = baseRun.trimEnd()
  if (agentImage && trimmed.endsWith(agentImage)) {
    const prefix = trimmed.slice(0, trimmed.length - agentImage.length).trimEnd()
    return `${prefix} ${flags.join(" ")} ${cfImage}`
  }
  return `${trimmed} ${flags.join(" ")}`
}

export function buildBinaryInstall(baseCmd: string, opts: CfOptions): string {
  if (!opts.cfEnabled) return baseCmd
  const tok = opts.cfToken.trim() || "<YOUR_CLOUDFLARE_TUNNEL_TOKEN>"
  const flags = [`--cf-token "${shellEscapeDouble(tok)}"`]
  if (opts.cfProtocol !== "auto") flags.push(`--cf-protocol "${opts.cfProtocol}"`)
  if (opts.cfEdgeIp !== "auto") flags.push(`--cf-edge-ip "${opts.cfEdgeIp}"`)
  if (opts.cfHaConnections !== "4") flags.push(`--cf-ha-connections "${opts.cfHaConnections}"`)
  if (opts.cfLogLevel !== "info") flags.push(`--cf-loglevel "${opts.cfLogLevel}"`)
  return `${baseCmd.trimEnd()} ${flags.join(" ")}`
}
