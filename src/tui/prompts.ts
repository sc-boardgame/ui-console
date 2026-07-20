// Thin wrappers over @inquirer/prompts: every prompt suspends the shared Printer (so
// live SSE lines queue instead of tearing the prompt) and maps Ctrl-C to a CANCEL
// sentinel instead of an exception tearing down the whole REPL.

import { checkbox as iCheckbox, confirm as iConfirm, input as iInput, select as iSelect } from '@inquirer/prompts'
import type { Printer } from './printer.js'

export const CANCEL: unique symbol = Symbol('cancel')
export type Cancelable<T> = T | typeof CANCEL

let printer: Printer | null = null

export function setPromptPrinter(p: Printer | null): void {
  printer = p
}

export interface Choice<T> {
  name: string
  value: T
  description?: string
}

async function guarded<T>(run: () => Promise<T>): Promise<Cancelable<T>> {
  printer?.suspend()
  try {
    return await run()
  } catch (err) {
    if (err instanceof Error && err.name === 'ExitPromptError') return CANCEL
    throw err
  } finally {
    printer?.resume()
  }
}

export function select<T>(message: string, choices: Choice<T>[], pageSize = 15): Promise<Cancelable<T>> {
  return guarded(() => iSelect<T>({ message, choices, pageSize, loop: false }))
}

export function checkbox<T>(
  message: string,
  choices: { name: string; value: T; checked?: boolean }[],
  pageSize = 15,
): Promise<Cancelable<T[]>> {
  return guarded(() => iCheckbox<T>({ message, choices, pageSize, loop: false }))
}

export function input(message: string, defaultValue?: string): Promise<Cancelable<string>> {
  return guarded(() => iInput({ message, default: defaultValue }))
}

export function confirm(message: string, defaultValue = true): Promise<Cancelable<boolean>> {
  return guarded(() => iConfirm({ message, default: defaultValue }))
}
