import { create } from 'zustand'
import type { ShowToast, Toast } from './contracts'

export const INFO_TOAST_MS = 4000

interface Shown extends Toast {
  id: string
}

export const useToasts = create<{ toasts: Shown[] }>(() => ({ toasts: [] }))

export function dismissToast(id: string) {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}

export const showToast: ShowToast = (toast) => {
  const id = crypto.randomUUID()
  useToasts.setState((s) => ({ toasts: [...s.toasts, { ...toast, id }] }))
  if (toast.tone === 'info' && !toast.action) setTimeout(() => dismissToast(id), INFO_TOAST_MS)
}
