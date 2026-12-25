import type { PermissionRequest } from "../types/messages"

export function upsertPermission(list: PermissionRequest[], permission: PermissionRequest) {
  const idx = list.findIndex((item) => item.id === permission.id)
  if (idx === -1) return [...list, permission]
  // kua_change: M12a, recovery resends pending requests; an identical one must not rebuild the card and lose a click
  if (JSON.stringify(list[idx]) === JSON.stringify(permission)) return list
  const next = list.slice()
  next[idx] = permission
  return next
}

export function removeSessionPermissions(list: PermissionRequest[], sessionID: string) {
  return list.filter((item) => item.sessionID !== sessionID)
}
