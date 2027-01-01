import type { Role } from '../../lib/data/db'

export const ROLE: Record<Role, string> = { admin: 'Admin', editor: 'Editor', viewer: 'Viewer' }
export const CAN: Record<Role, string> = {
  admin: 'can edit songs and manage members',
  editor: 'can add, edit and delete songs',
  viewer: 'can view and transpose songs',
}
